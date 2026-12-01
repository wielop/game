/**
 * FIN-05: the week of a supply contract.
 *  - before production: offers are answered, new ones made, terminations carried out;
 *  - production: `contractDues` tells the solver what is owed;
 *  - after deliveries: payments, set-off of prepayments, penalties, endings;
 *  - after running costs: companies pay what they owe from contracts.
 */
import type { Balance } from '../config/balance';
import { worldOf } from '../config/world';
import { transfer } from '../ledger';
import { profile } from '../corp/profile';
import { receive } from '../debt/lot';
import { dueWeek, hasOverdue, tradeLimit } from '../debt/books';
import { exposureOf } from '../debt/exposure';
import { allocateProportional, toQty, valueOf } from '../resources';
import type { ContractDue, ContractOutcome } from '../production';
import type {
  BySector, Cents, ContractClaim, ContractOffer, ContractTerms, FirmId, GameState, NewsItem, Order, InvestorId, Shortfall, SupplyContract,
} from '../types';
import { claimDue, dueQty, isMaterial, isRunning, priceAt, remainingQty, weeklyValue } from './books';
import { isContractOrder } from './orders';
import { contractValue, prepaymentOf, termsError } from './terms';

export interface ContractResult {
  ok: boolean;
  note: string;
  amount?: Cents;
}

const nameOf = (balance: Balance, id: FirmId) => worldOf(balance).firm(id).name;
const units = (q: number) => (Math.round(q / 100_000) / 10).toString().replace('.', ',');

export function contractNews(
  draft: GameState,
  news: NewsItem[],
  contract: { id: string; seller: FirmId; buyer: FirmId },
  tag: string,
  title: string,
  body: string,
  importance: 1 | 2 | 3 = 2,
): void {
  news.push({
    id: `contract-${draft.turn}-${contract.id}-${tag}`, turn: draft.turn + 1, kind: 'fact', category: 'company', importance,
    firmIds: [contract.seller, contract.buyer], title, body, causeId: contract.id,
  });
}

const move = (draft: GameState, from: string, to: string, amount: Cents, reason: 'prepayment' | 'contractRefund' | 'penalty' | 'invoice', ref: string, firmId: FirmId) => {
  if (amount > 0) transfer(draft, { turn: draft.turn, from, to, amount, reason, ref, firmId });
};

/** Returns money held for a binding offer that will not become a contract. */
function release(draft: GameState, offer: ContractOffer): void {
  move(draft, 'escrow', offer.buyer, offer.escrow, 'prepayment', `${offer.id}-return`, offer.buyer);
  offer.escrow = 0;
}

export function closeOffer(draft: GameState, offer: ContractOffer, status: ContractOffer['status'], note: string): void {
  release(draft, offer);
  offer.status = status;
  offer.note = note;
}

/** Adds an offer; a binding one of a buyer sets the prepayment aside. */
export function makeOffer(
  balance: Balance,
  draft: GameState,
  offer: Pick<ContractOffer, 'from' | 'to' | 'seller' | 'buyer' | 'terms' | 'binding' | 'round' | 'amends'>,
): ContractOffer {
  const book = draft.contracts!;
  const made: ContractOffer = {
    id: `U${draft.turn}-${++book.seq}`, ...offer, escrow: 0, made: draft.turn,
    expires: draft.turn + balance.contracts!.offerWeeks, status: 'open',
  };
  if (made.amends === undefined) delete made.amends;
  book.offers.push(made);
  if (made.binding && made.from === made.buyer && !made.amends) {
    const amount = prepaymentOf(made.terms, draft.prices);
    if (amount > 0) {
      move(draft, made.buyer, 'escrow', amount, 'prepayment', made.id, made.buyer);
      made.escrow = amount;
    }
  }
  return made;
}

function refund(draft: GameState, c: SupplyContract): void {
  if (c.advance <= 0) return;
  addClaim(draft, c, c.seller, c.buyer, 'refund', c.advance);
  c.advance = 0;
}

function addClaim(draft: GameState, c: SupplyContract, debtor: FirmId, creditor: FirmId, kind: ContractClaim['kind'], amount: Cents, due?: number): void {
  if (amount <= 0) return;
  const book = draft.contracts!;
  const existing = book.claims.find((x) => x.contractId === c.id && x.debtor === debtor && x.kind === kind && x.since === draft.turn);
  if (existing) existing.amount += amount;
  else book.claims.push({ id: `${c.id}-${kind}-${++book.seq}`, contractId: c.id, debtor, creditor, kind, amount, paid: 0, since: draft.turn, ...(due ? { due } : {}) });
}

export function endContract(draft: GameState, c: SupplyContract, status: 'completed' | 'terminated', note: string): void {
  refund(draft, c);
  c.status = status;
  c.closed = draft.turn;
  c.note = note;
  c.backlog = 0;
  delete c.withheld;
}

/** What leaving a running contract alone costs: nothing between related companies or after repeated failures. */
export function exitFee(balance: Balance, c: SupplyContract, party: FirmId, prices: BySector<Cents>, turn: number): Cents {
  const rules = balance.contracts!;
  const otherStrikes = party === c.seller ? c.buyerStrikes : c.sellerStrikes;
  if (otherStrikes >= rules.strikes || !c.penalty) return 0;
  const weeks = Math.min(rules.penaltyWeeks, Math.max(1, Math.ceil(remainingQty(c, turn) / c.weekly)));
  return Math.round(c.penalty * weeks * weeklyValue(c, prices));
}

export function terminate(balance: Balance, draft: GameState, c: SupplyContract, party: FirmId, news: NewsItem[]): Cents {
  const fee = exitFee(balance, c, party, draft.prices, draft.turn);
  const other = party === c.seller ? c.buyer : c.seller;
  addClaim(draft, c, party, other, 'penalty', fee);
  c.penaltiesCharged += fee;
  endContract(draft, c, 'terminated', fee ? `Rozwiązany przez ${nameOf(balance, party)} z opłatą za rozwiązanie.` : `Rozwiązany przez ${nameOf(balance, party)} bez opłat.`);
  contractNews(draft, news, c, 'end', `Kontrakt rozwiązany: ${nameOf(balance, c.seller)} → ${nameOf(balance, c.buyer)}`,
    `${c.note} Niewykorzystana przedpłata podlega zwrotowi.`);
  return fee;
}

/** Turns an open offer into a contract (or a change of one). The terms are checked again. */
export function acceptOffer(balance: Balance, draft: GameState, offer: ContractOffer, news: NewsItem[]): ContractResult {
  const book = draft.contracts!;
  // What a binding offer holds already counts; the other side must still be able to perform.
  const error = termsError(balance, draft as never, offer.seller, offer.buyer, offer.terms, { amends: offer.amends, held: offer.escrow, offerId: offer.id });
  if (error) {
    closeOffer(draft, offer, 'rejected', error);
    return { ok: false, note: error };
  }
  const t: ContractTerms = offer.terms;
  if (offer.amends) {
    const c = book.contracts.find((x) => x.id === offer.amends && isRunning(x));
    if (!c) {
      closeOffer(draft, offer, 'rejected', 'Kontrakt został już zamknięty.');
      return { ok: false, note: offer.note! };
    }
    closeOffer(draft, offer, 'accepted', 'Zmiana przyjęta.');
    if (t.weeks === 0) {
      endContract(draft, c, 'terminated', 'Rozwiązany za zgodą obu stron.');
      contractNews(draft, news, c, 'amend', `Kontrakt rozwiązany za porozumieniem: ${nameOf(balance, c.seller)} → ${nameOf(balance, c.buyer)}`, 'Strony zakończyły umowę bez kar.');
      return { ok: true, note: 'Kontrakt rozwiązany za porozumieniem stron.' };
    }
    Object.assign(c, { weekly: t.weekly, pricing: t.pricing, penalty: t.penalty, idleFee: t.idleFee, reserved: t.reserved });
    if (balance.debt) {
      if (t.credit) c.credit = t.credit;
      else delete c.credit;
    }
    c.end = Math.max(draft.turn, c.start) + t.weeks - 1;
    c.weeks = c.end - c.start + 1;
    c.note = `Warunki zmienione w tygodniu ${draft.turn}.`;
    contractNews(draft, news, c, 'amend', `Renegocjacja: ${nameOf(balance, c.seller)} → ${nameOf(balance, c.buyer)}`, 'Strony zmieniły warunki dostaw. Rozliczone dostawy bez zmian.', 1);
    return { ok: true, note: 'Nowe warunki obowiązują od tego tygodnia.' };
  }
  const prepayment = offer.escrow || prepaymentOf(t, draft.prices);
  const contract: SupplyContract = {
    ...t, id: `K${draft.turn}-${++book.seq}`, seller: offer.seller, buyer: offer.buyer, signed: draft.turn,
    start: draft.turn + t.delay, end: draft.turn + t.delay + t.weeks - 1, value: contractValue(t, draft.prices),
    status: 'active', delivered: 0, billed: 0, paid: 0, advance: 0, prepaid: 0, backlog: 0, sellerShort: 0, buyerShort: 0,
    sellerStrikes: 0, buyerStrikes: 0, penaltiesCharged: 0, history: [],
  };
  const paid = offer.escrow || Math.min(prepayment, draft.accounts[offer.buyer]);
  if (paid > 0) move(draft, offer.escrow ? 'escrow' : offer.buyer, offer.seller, paid, 'prepayment', contract.id, offer.buyer);
  offer.escrow = 0;
  contract.advance = paid;
  contract.prepaid = paid;
  book.contracts.push(contract);
  offer.status = 'accepted';
  offer.note = `Zawarto kontrakt ${contract.id}.`;
  const sectorCapacity = worldOf(balance).firms
    .filter((f) => f.sector === contract.product)
    .reduce((a, f) => a + toQty(profile(balance, draft.firms[f.id]).units), 0);
  const volume = book.contracts.filter((c) => c.product === contract.product && isRunning(c)).reduce((a, c) => a + c.weekly, 0);
  for (const level of [0.25, 0.4, 0.55]) {
    if (volume / sectorCapacity >= level && (volume - contract.weekly) / sectorCapacity < level) {
      news.push({
        id: `contract-share-${draft.turn}-${contract.id}-${level}`, turn: draft.turn + 1, kind: 'fact', category: 'market', importance: level > 0.3 ? 3 : 2, firmIds: [],
        title: `Coraz mniej wolnej podaży: ${worldOf(balance).sectors.find((x) => x.id === contract.product)!.name}`,
        body: `Umowy obejmują już ponad ${Math.round(level * 100)}% mocy branży; na rynku otwartym zostaje mniej.`,
      });
    }
  }
  const material = isMaterial(balance, draft, contract);
  contractNews(draft, news, contract, 'sign',
    `Nowy kontrakt: ${nameOf(balance, contract.seller)} → ${nameOf(balance, contract.buyer)}`,
    material
      ? `${units(contract.weekly)} jedn. tygodniowo przez ${contract.weeks} tyg., cena ${contract.pricing.type === 'fixed' ? 'stała' : 'indeksowana'}${contract.reserved ? ', z rezerwacją mocy' : ''}.`
      : 'Szczegóły umowy znają tylko strony.',
    material ? 2 : 1);
  return { ok: true, note: offer.note, amount: paid };
}

/** Player and computer orders about contracts, before the week's production. */
export function settleContracts(
  balance: Balance,
  draft: GameState,
  intents: { investorId: InvestorId; order: Order }[],
): { outcomes: Map<object, ContractResult>; news: NewsItem[] } {
  const outcomes = new Map<object, ContractResult>();
  const news: NewsItem[] = [];
  const book = draft.contracts!;
  for (const intent of intents) {
    const order = intent.order;
    if (!isContractOrder(order)) continue;
    const done = (ok: boolean, note: string, amount?: Cents) => outcomes.set(intent, { ok, note, ...(amount ? { amount } : {}) });
    const firm = draft.firms[order.firmId];
    // Authority is judged again: control may have changed with this week's trades.
    if (firm.controller !== intent.investorId) {
      done(false, 'Utrata kontroli nad spółką.');
      continue;
    }
    if (order.type === 'contract-delegate') {
      if (order.on) firm.contractsDelegated = true;
      else delete firm.contractsDelegated;
      done(true, order.on ? 'Zarząd negocjuje standardowe umowy.' : 'Umowy zatwierdzasz sam.');
    } else if (order.type === 'contract-offer') {
      const [seller, buyer] = order.side === 'sell' ? [order.firmId, order.counterparty] : [order.counterparty, order.firmId];
      const error = termsError(balance, draft as never, seller, buyer, order.terms, { amends: order.amends });
      if (error) done(false, error);
      else {
        makeOffer(balance, draft, { from: order.firmId, to: order.counterparty, seller, buyer, terms: order.terms, binding: order.binding, round: 0, amends: order.amends });
        done(true, `Propozycja wysłana do ${nameOf(balance, order.counterparty)}; odpowiedź za tydzień.`);
      }
    } else if (order.type === 'contract-reply') {
      const offer = book.offers.find((o) => o.id === order.offerId && o.status === 'open');
      if (!offer) done(false, 'Oferta nie jest już aktualna.');
      else if (order.answer === 'reject') {
        closeOffer(draft, offer, 'rejected', 'Odrzucona.');
        done(true, 'Oferta odrzucona.');
      } else if (order.answer === 'counter') {
        const error = termsError(balance, draft as never, offer.seller, offer.buyer, order.terms!, { amends: offer.amends });
        if (error) done(false, error);
        else {
          closeOffer(draft, offer, 'countered', 'Złożono kontrpropozycję.');
          makeOffer(balance, draft, { from: offer.to, to: offer.from, seller: offer.seller, buyer: offer.buyer, terms: order.terms!, binding: false, round: offer.round + 1, amends: offer.amends });
          done(true, 'Kontrpropozycja wysłana.');
        }
      } else {
        const result = acceptOffer(balance, draft, offer, news);
        done(result.ok, result.note, result.amount);
      }
    } else {
      const c = book.contracts.find((x) => x.id === order.contractId && isRunning(x));
      if (!c) done(false, 'Kontrakt nie jest już aktywny.');
      else if (order.action === 'terminate') {
        const fee = terminate(balance, draft, c, order.firmId, news);
        done(true, c.note!, fee);
      } else {
        if (order.action === 'withhold') c.withheld = true;
        else delete c.withheld;
        c.status = c.withheld ? 'suspended' : 'active';
        done(true, c.withheld ? 'Dostawy wstrzymane — to niewykonanie umowy z karami.' : 'Dostawy wznowione.');
      }
    }
  }
  return { outcomes, news };
}

/** Offers nobody answered in time lapse; money held for them returns. */
export function expireOffers(draft: GameState): void {
  for (const offer of draft.contracts!.offers) {
    if (offer.status === 'open' && (draft.turn >= offer.expires || !draft.firms[offer.seller] || !draft.firms[offer.buyer])) {
      closeOffer(draft, offer, 'expired', 'Termin odpowiedzi minął.');
    }
  }
}

/**
 * FIN-07: buyers who may not take delivery on credit this week: those with an
 * overdue debt, and those whose unpaid invoices already exceed their limit.
 */
export function suspendedCredit(balance: Balance, draft: GameState): Set<FirmId> {
  const result = new Set<FirmId>();
  if (!balance.debt) return result;
  for (const firm of Object.values(draft.firms)) {
    if (
      hasOverdue(draft.contracts, firm.id, draft.turn) ||
      exposureOf(draft.contracts, firm.id, 'debtor') > 1.25 * tradeLimit(balance, firm, 'buyer')
    ) result.add(firm.id);
  }
  return result;
}

/** What the solver must serve this week; the price is taken from the opening of the week. */
export function contractDues(contracts: SupplyContract[], turn: number, prices: BySector<Cents>, cashOnly?: Set<FirmId>): ContractDue[] {
  const dues: ContractDue[] = [];
  for (const c of contracts) {
    const qty = dueQty(c, turn);
    if (qty <= 0) continue;
    dues.push({
      id: c.id, seller: c.seller, buyer: c.buyer, sector: c.product, qty, price: priceAt(c, prices),
      reserved: c.reserved, advance: c.advance, remaining: Math.max(qty, remainingQty(c, turn)), withheld: c.withheld === true,
      ...(c.credit && !cashOnly?.has(c.buyer) ? { credit: true } : {}),
    });
  }
  return dues.sort((a, b) => (a.reserved === b.reserved ? (a.id < b.id ? -1 : 1) : a.reserved ? -1 : 1));
}

/**
 * Books what the solver delivered: moves the cash part, sets prepayments off,
 * charges penalties and idle fees and ends contracts that ran out.
 */
export function bookDeliveries(
  balance: Balance,
  draft: GameState,
  outcomes: ContractOutcome[],
  dues: ContractDue[],
  /** Reference prices of the opening of the week. */
  prices: BySector<Cents>,
  failed: Set<FirmId>,
  news: NewsItem[],
): void {
  const rules = balance.contracts!;
  const turn = draft.turn;
  for (const c of draft.contracts!.contracts) {
    if (!isRunning(c)) continue;
    const due = dues.find((d) => d.id === c.id);
    if (due) {
      const o = outcomes.find((x) => x.id === c.id)!;
      c.delivered += o.delivered;
      c.billed += o.amount;
      c.paid += o.amount - o.offset - (o.deferred ?? 0);
      c.advance -= o.offset;
      // FIN-07: what was delivered on credit becomes an invoice, due after the agreed weeks.
      if (o.deferred) addClaim(draft, c, c.buyer, c.seller, 'invoice', o.deferred, turn + c.credit!);
      const storable = balance.sectors[c.product].storable;
      const regular = turn <= c.end ? c.weekly : 0;
      const madeUp = Math.max(0, Math.min(c.backlog, o.delivered - Math.min(regular, o.delivered)));
      c.backlog -= madeUp;
      if (storable && turn <= c.end) c.backlog += Math.min(o.sellerShort, regular);
      c.sellerShort += o.sellerShort;
      c.buyerShort += o.buyerShort;
      const cap = Math.round(c.penalty * rules.penaltyWeeks * valueOf(c.weekly, due.price));
      const charge = (debtor: FirmId, creditor: FirmId, rate: number, qty: number, kind: 'penalty' | 'idle') => {
        let amount = Math.round(rate * valueOf(qty, due.price));
        if (kind === 'penalty') amount = Math.max(0, Math.min(amount, cap - c.penaltiesCharged));
        if (amount <= 0) return;
        if (kind === 'penalty') c.penaltiesCharged += amount;
        addClaim(draft, c, debtor, creditor, kind, amount);
      };
      charge(c.seller, c.buyer, c.penalty, o.sellerShort, 'penalty');
      if (o.buyerReason === 'buyer-cash') charge(c.buyer, c.seller, c.penalty, o.buyerShort, 'penalty');
      else if (o.buyerShort > 0) charge(c.buyer, c.seller, c.idleFee, o.buyerShort, 'idle');
      let reason: Shortfall = 'none';
      if (o.sellerShort > 0) reason = c.withheld ? 'withheld' : failed.has(c.seller) ? 'failure' : (o.sellerReason ?? 'capacity');
      else if (o.buyerShort > 0) reason = o.buyerReason ?? 'buyer-need';
      c.history.push({ turn, due: due.qty, delivered: o.delivered, price: due.price, market: prices[c.product], amount: o.amount, reason });
      if (c.history.length > 13) c.history.splice(0, c.history.length - 13);
      const sellerFailed = o.sellerShort > due.qty * (1 - rules.strikeShare);
      const buyerFailed = o.buyerReason === 'buyer-cash' && o.buyerShort > due.qty * (1 - rules.strikeShare);
      c.sellerStrikes = sellerFailed ? c.sellerStrikes + 1 : 0;
      c.buyerStrikes = buyerFailed ? c.buyerStrikes + 1 : 0;
      c.status = c.withheld ? 'suspended' : c.sellerStrikes || c.buyerStrikes ? 'breached' : 'active';
      if (c.sellerStrikes === 1) {
        contractNews(draft, news, c, 'short', `${nameOf(balance, c.seller)} nie dostarcza pełnej ilości`,
          `${nameOf(balance, c.buyer)} dostał ${units(o.delivered)} z ${units(due.qty)} jedn. Brakującą ilość może kupić na rynku.`);
      }
      if (c.buyerStrikes === 1) {
        contractNews(draft, news, c, 'nopay', `${nameOf(balance, c.buyer)} nie płaci za dostawy z kontraktu`, 'Zabrakło gotówki na część należnej dostawy.');
      }
    }
    if (c.sellerStrikes >= rules.strikes * 2 || c.buyerStrikes >= rules.strikes * 2) {
      endContract(draft, c, 'terminated', 'Rozwiązany po powtarzającym się niewykonaniu.');
      contractNews(draft, news, c, 'broken', `Kontrakt upadł: ${nameOf(balance, c.seller)} → ${nameOf(balance, c.buyer)}`, c.note!, 3);
    } else if (turn >= c.end && (c.backlog === 0 || turn >= c.end + rules.makeupWeeks)) {
      endContract(draft, c, 'completed', c.sellerShort || c.buyerShort ? 'Zakończony, wykonany częściowo.' : 'Wykonany w całości.');
    }
  }
}

/** Pays a company's overdue contract debts from `available` cash, oldest first. Returns what was paid. */
export function payClaims(draft: GameState, firmId: FirmId, available: Cents): Cents {
  let left = Math.max(0, Math.min(available, draft.accounts[firmId]));
  let total = 0;
  const pay = (claim: ContractClaim, amount: Cents) => {
    if (amount <= 0) return;
    move(draft, firmId, claim.creditor, amount, claim.kind === 'refund' ? 'contractRefund' : claim.kind === 'invoice' ? 'invoice' : 'penalty', claim.id, firmId);
    claim.paid += amount;
    if (claim.lot) receive(claim.lot, amount);
    if (claim.kind === 'invoice') {
      const contract = draft.contracts!.contracts.find((c) => c.id === claim.contractId);
      if (contract) contract.paid += amount;
    }
    left -= amount;
    total += amount;
  };
  if (!draft.debt) {
    for (const claim of draft.contracts!.claims) {
      if (claim.debtor !== firmId || left <= 0) continue;
      pay(claim, Math.min(left, claimDue(claim)));
    }
    return total;
  }
  // FIN-07: only what is due, oldest week first; debts of one week share the money in
  // proportion, whoever owns them now, so that a sale never changes the order.
  const due = draft.contracts!.claims.filter((c) => c.debtor === firmId && claimDue(c) > 0 && dueWeek(c) <= draft.turn);
  for (const week of [...new Set(due.map(dueWeek))].sort((a, b) => a - b)) {
    if (left <= 0) break;
    const group = due.filter((c) => dueWeek(c) === week).sort((a, b) => a.id.localeCompare(b.id));
    const asked = group.map(claimDue);
    const all = asked.reduce((a, v) => a + v, 0);
    const parts = all <= left ? asked : allocateProportional(left, asked);
    group.forEach((c, i) => pay(c, parts[i]));
  }
  return total;
}

