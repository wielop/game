/**
 * FIN-07: the week of the market in claims. A sale moves the price from the buyer
 * to the owner and the right to be paid the other way, in one step; the debtor's
 * agreement stays as it was. Binding purchase offers hold their money in escrow.
 *
 * Offers refer to a balance: when the debtor repays, the price falls in proportion
 * and never rises; full repayment, a worse payment status or a change of owner
 * lapses the offer, which then has to be made again.
 */
import type { Balance } from '../config/balance';
import { BANKS } from '../config/finance';
import { balanceOf } from '../config/versions';
import { INVESTOR_NAMES, worldOf } from '../config/world';
import { shuffled } from '../capital/order';
import { claimDue, syncContracts } from '../contracts/books';
import { syncDebt } from '../finance/books';
import { creditContext, partyName } from '../finance/settle';
import type { CreditContext } from '../finance/credit';
import { transfer } from '../ledger';
import { profile } from '../corp/profile';
import type {
  AccountId, Cents, DebtBid, DebtListing, GameState, InvestorId, NewsItem, Order, ReceivableLot, ReceivableStatus,
} from '../types';
import { claimProvision, claimStatus, dueWeek, openReceivables, receivableOf, type Receivable } from './books';
import { isDebtOrder, type DebtOrder } from './orders';
import { buyerError, factorQuote, ownsClaim, priceRange, tradable } from './rules';

export interface DebtResult {
  ok: boolean;
  note: string;
  amount?: Cents;
}

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;

export const KIND_NAMES: Record<Receivable['kind'], string> = {
  loan: 'kredyt', invoice: 'faktura', refund: 'zwrot przedpłaty', penalty: 'kara umowna', idle: 'opłata kontraktowa',
};

export function debtNews(
  news: NewsItem[], turn: number, key: string, title: string, body: string, parties: AccountId[],
  importance: 1 | 2 | 3 = 1, warning = false,
): void {
  news.push({
    id: `debt-${turn}-${key}`, turn: turn + 1, kind: warning ? 'warning' : 'fact', category: 'company', title, body,
    firmIds: [...new Set(parties)].filter((id) => !INVESTOR_NAMES[id] && !(BANKS as string[]).includes(id)),
    importance: parties.includes('player') ? 3 : importance, causeId: key,
  });
}

/** The state in the shape the shared appraisal and rules read. */
export const debtView = (draft: GameState, economy?: CreditContext['economy']) => ({
  ...creditContext(draft, economy ?? (draft.world ? { phase: draft.world.cycle.published.phase, since: draft.world.cycle.published.week } : undefined)),
  debt: draft.debt,
});

function refundBid(draft: GameState, bid: DebtBid): void {
  if (bid.escrow > 0) transfer(draft, { turn: draft.turn, from: 'escrow', to: bid.bidder, amount: bid.escrow, reason: 'refund', ref: bid.id });
  bid.escrow = 0;
}

export function closeBid(draft: GameState, bid: DebtBid, status: DebtBid['status'], note: string): void {
  refundBid(draft, bid);
  bid.status = status;
  bid.note = note;
}

export function closeListing(listing: DebtListing, status: DebtListing['status'], note: string): void {
  listing.status = status;
  listing.note = note;
}

const WORSE: Record<ReceivableStatus, number> = { current: 0, late: 1, defaulted: 2, paid: 3 };

/** Brings open offers in line with the claims; with `expire`, lapses those past their term. */
export function refreshOffers(draft: GameState, expire = false): void {
  const book = draft.debt!;
  const reason = (r: Receivable | undefined, statusAt: ReceivableStatus): string | undefined =>
    !r || r.owed <= 0 ? 'Dług został spłacony.' : WORSE[r.status] > WORSE[statusAt] ? 'Stan obsługi długu się pogorszył — ofertę trzeba złożyć ponownie.' : undefined;
  for (const l of book.listings) {
    if (l.status !== 'open') continue;
    const r = receivableOf(draft, l.receivableId);
    const why = reason(r, l.statusAt) ?? (r!.creditor !== l.seller ? 'Wierzytelność zmieniła właściciela.' : undefined);
    if (why) closeListing(l, 'expired', why);
    else if (expire && draft.turn > l.expires) closeListing(l, 'expired', 'Termin oferty minął.');
    else if (r!.owed < l.owedAt) {
      l.price = Math.max(1, Math.floor((l.price * r!.owed) / l.owedAt));
      l.owedAt = r!.owed;
    }
  }
  for (const b of book.bids) {
    if (b.status !== 'open') continue;
    const r = receivableOf(draft, b.receivableId);
    const why = reason(r, b.statusAt) ?? (r!.creditor === b.bidder ? 'Jesteś już właścicielem.' : undefined);
    if (why) closeBid(draft, b, 'expired', why);
    else if (expire && draft.turn > b.expires) closeBid(draft, b, 'expired', 'Termin oferty minął; pieniądze wróciły.');
    else if (r!.owed < b.owedAt) {
      const price = Math.max(1, Math.floor((b.price * r!.owed) / b.owedAt));
      const back = b.escrow - price;
      if (back > 0) transfer(draft, { turn: draft.turn, from: 'escrow', to: b.bidder, amount: back, reason: 'refund', ref: b.id });
      b.escrow = price;
      b.price = price;
      b.owedAt = r!.owed;
    }
  }
}

/** Transfers a whole claim against its price. The caller has checked who may do it. */
export function sellClaim(draft: GameState, id: string, buyer: AccountId, price: Cents, news: NewsItem[]): DebtResult {
  const r = receivableOf(draft, id);
  if (!r || r.owed <= 0) return { ok: false, note: 'Wierzytelność została już spłacona.' };
  if (draft.accounts[buyer] < price) return { ok: false, note: 'Kupującemu brakuje gotówki.' };
  const book = draft.debt!;
  const turn = draft.turn;
  const seller = r.creditor;
  transfer(draft, { turn, from: buyer, to: seller, amount: price, reason: 'receivable', ref: r.id, ...(draft.firms[seller] ? { firmId: seller } : {}) });
  const lot: ReceivableLot = {
    originator: r.originator, cost: price, basis: price, face: r.owed, interestBought: r.interest, since: turn, received: 0, gain: 0,
    history: [...(r.lot?.history ?? []), { turn, from: seller, to: buyer, price, owed: r.owed }].slice(-8),
  };
  if (r.loan) {
    r.loan.lender = buyer;
    r.loan.lot = lot;
  } else {
    r.claim!.provision ??= claimProvision(r.claim!, turn);
    r.claim!.creditor = buyer;
    r.claim!.lot = lot;
  }
  const bank = draft.finance!.banks[seller];
  if (bank) bank.saleResult = (bank.saleResult ?? 0) + price - r.value;
  for (const l of book.listings) {
    if (l.status === 'open' && l.receivableId === id) closeListing(l, l.price === price ? 'sold' : 'expired', 'Wierzytelność sprzedana.');
  }
  for (const b of book.bids) if (b.status === 'open' && b.receivableId === id) closeBid(draft, b, 'rejected', 'Wierzytelność sprzedana komu innemu.');
  book.seq += 1;
  book.trades.push({
    id: `T${turn}-${book.seq}`, turn, receivableId: id, kind: r.kind, debtor: r.debtor, seller, buyer, price, owed: r.owed,
    carrying: r.value, status: r.status, secured: r.collateral.length > 0,
  });
  book.totals.trades += 1;
  book.totals.volume += price;
  book.totals.owed += r.owed;
  if (r.kind === 'invoice' && draft.firms[seller]) book.totals.factored += price;
  syncDebt(draft);
  syncContracts(draft);
  const what = r.kind === 'invoice' ? 'faktury' : r.kind === 'loan' ? 'kredytu' : 'roszczenia';
  debtNews(news, turn, `sale-${book.seq}`,
    `${partyName(seller)} sprzedaje wierzytelność: ${what} ${partyName(r.debtor)}`,
    `Nowym wierzycielem jest ${partyName(buyer)}: ${money(r.owed)} za ${money(price)}${r.collateral.length ? ', z prawem do zastawionych udziałów' : ''}. Warunki dla dłużnika bez zmian; kolejne płatności trafiają do nowego wierzyciela.`,
    [seller, buyer, r.debtor], price >= balanceOf(draft).debt!.notable || bank ? 2 : 1);
  return { ok: true, note: `Wierzytelność przeszła na: ${partyName(buyer)} za ${money(price)}.`, amount: price };
}

export function addListing(balance: Balance, draft: GameState, r: Receivable, price: Cents, to?: AccountId): DebtListing {
  const book = draft.debt!;
  for (const l of book.listings) if (l.status === 'open' && l.receivableId === r.id) closeListing(l, 'withdrawn', 'Zastąpiona nową ofertą.');
  book.seq += 1;
  const listing: DebtListing = {
    id: `S${draft.turn}-${book.seq}`, receivableId: r.id, seller: r.creditor, price, owedAt: r.owed, statusAt: r.status,
    made: draft.turn, expires: draft.turn + balance.debt!.listingWeeks, status: 'open', ...(to ? { to } : {}),
  };
  book.listings.push(listing);
  return listing;
}

export function addBid(balance: Balance, draft: GameState, r: Receivable, bidder: AccountId, price: Cents): DebtBid {
  const book = draft.debt!;
  for (const b of book.bids) if (b.status === 'open' && b.receivableId === r.id && b.bidder === bidder) closeBid(draft, b, 'withdrawn', 'Zastąpiona nową ofertą.');
  book.seq += 1;
  const bid: DebtBid = {
    id: `B${draft.turn}-${book.seq}`, receivableId: r.id, bidder, price, escrow: price, owedAt: r.owed, statusAt: r.status,
    made: draft.turn, expires: draft.turn + balance.debt!.bidWeeks, status: 'open',
  };
  transfer(draft, { turn: draft.turn, from: bidder, to: 'escrow', amount: price, reason: 'escrow', ref: bid.id });
  book.bids.push(bid);
  return bid;
}

/** The owner's answer to a purchase offer. */
export function answerBid(balance: Balance, draft: GameState, bid: DebtBid, answer: 'accept' | 'reject' | 'counter', price: Cents | undefined, news: NewsItem[]): DebtResult {
  const r = receivableOf(draft, bid.receivableId)!;
  if (answer === 'reject') {
    closeBid(draft, bid, 'rejected', 'Odrzucona przez właściciela.');
    return { ok: true, note: 'Oferta odrzucona; pieniądze wróciły do oferenta.' };
  }
  const view = debtView(draft);
  const range = priceRange(balance, view, r);
  if (answer === 'counter') {
    if (price === undefined || price < range.low || price > range.high) return { ok: false, note: 'Cena kontroferty poza dopuszczalnym zakresem.' };
    closeBid(draft, bid, 'countered', `Kontroferta: ${money(price)}.`);
    addListing(balance, draft, r, price, bid.bidder);
    return { ok: true, note: `Kontroferta ${money(price)} czeka na odpowiedź.` };
  }
  const blocked = buyerError(balance, view, r, bid.bidder) ?? (bid.price < range.low ? `Cena poniżej minimum dla sprzedającej spółki (${money(range.low)}).` : undefined);
  if (blocked) {
    closeBid(draft, bid, 'rejected', blocked);
    return { ok: false, note: blocked };
  }
  const price_ = bid.price;
  refundBid(draft, bid);
  bid.status = 'accepted';
  bid.note = 'Przyjęta.';
  return sellClaim(draft, r.id, bid.bidder, price_, news);
}

/** Why an order of this week cannot be carried out any more, or its execution. */
function execute(balance: Balance, draft: GameState, investorId: InvestorId, order: DebtOrder, news: NewsItem[]): DebtResult {
  const book = draft.debt!;
  const no = (note: string): DebtResult => ({ ok: false, note });
  const view = debtView(draft);
  if (order.type === 'debt-delegate') {
    const firm = draft.firms[order.firmId];
    if (firm?.controller !== investorId) return no('Utrata kontroli nad spółką.');
    if (order.on) firm.factoringDelegated = true;
    else delete firm.factoringDelegated;
    return { ok: true, note: order.on ? 'Zarząd sam sprzedaje faktury i odpowiada na oferty.' : 'O należnościach decydujesz sam.' };
  }
  if (order.type === 'debt-withdraw') {
    const listing = book.listings.find((l) => l.id === order.offerId && l.status === 'open');
    if (listing) {
      const r = receivableOf(draft, listing.receivableId);
      if (!r || !ownsClaim(view, investorId, r)) return no('To nie jest Twoja oferta.');
      closeListing(listing, 'withdrawn', 'Wycofana przez sprzedającego.');
      return { ok: true, note: 'Oferta sprzedaży wycofana.' };
    }
    const bid = book.bids.find((b) => b.id === order.offerId && b.status === 'open' && b.bidder === investorId);
    if (!bid) return no('Tej oferty nie można już wycofać.');
    closeBid(draft, bid, 'withdrawn', 'Wycofana przez oferenta.');
    return { ok: true, note: 'Oferta zakupu wycofana; pieniądze wróciły.' };
  }
  if (order.type === 'debt-answer') {
    const bid = book.bids.find((b) => b.id === order.bidId && b.status === 'open');
    const r = bid && receivableOf(draft, bid.receivableId);
    if (!bid || !r) return no('Ta oferta zakupu nie jest już aktualna.');
    if (!ownsClaim(view, investorId, r)) return no('Na ofertę odpowiada właściciel wierzytelności.');
    return answerBid(balance, draft, bid, order.answer, order.price, news);
  }
  if (order.type === 'debt-buy') {
    const listing = book.listings.find((l) => l.id === order.listingId && l.status === 'open');
    const r = listing && receivableOf(draft, listing.receivableId);
    if (!listing || !r) return no('Ta oferta sprzedaży nie jest już aktualna.');
    if (listing.to && listing.to !== investorId) return no('Ta oferta jest skierowana do kogo innego.');
    const blocked = buyerError(balance, view, r, investorId);
    if (blocked) return no(blocked);
    return sellClaim(draft, r.id, investorId, listing.price, news);
  }
  const r = receivableOf(draft, order.receivableId);
  const early = tradable(r, draft.turn);
  if (early) return no(early);
  if (order.type === 'debt-bid') {
    const blocked = buyerError(balance, view, r!, investorId);
    if (blocked) return no(blocked);
    const price = Math.min(order.price, Math.round(r!.owed * balance.debt!.maxPremium));
    if (draft.accounts[investorId] < price) return no('Brakuje gotówki na wiążącą ofertę.');
    addBid(balance, draft, r!, investorId, price);
    return { ok: true, note: `Wiążąca oferta ${money(price)} złożona; pieniądze są zablokowane do odpowiedzi.`, amount: price };
  }
  if (!ownsClaim(view, investorId, r!)) return no('Sprzedaje tylko właściciel wierzytelności.');
  if (order.type === 'debt-factor') {
    const quote = factorQuote(balance, view, r!, order.bank);
    if ('reason' in quote) return no(`${partyName(order.bank)} odmawia: ${quote.reason}`);
    return sellClaim(draft, r!.id, order.bank, quote.price, news);
  }
  const range = priceRange(balance, view, r!);
  // A repayment of this week lowers the asked price in proportion.
  const price = Math.min(order.price, range.high);
  if (price < range.low) return no(`Cena poniżej minimum dla sprzedającej spółki (${money(range.low)}).`);
  addListing(balance, draft, r!, price);
  return { ok: true, note: `Wystawiona za ${money(price)}; kupujący mogą przyjąć ofertę od następnego tygodnia.`, amount: price };
}

/** Orders about claims, after this week's credit and before contracts and production. */
export function settleDebt(
  balance: Balance,
  draft: GameState,
  intents: { investorId: InvestorId; order: Order }[],
): { outcomes: Map<object, DebtResult>; news: NewsItem[] } {
  const outcomes = new Map<object, DebtResult>();
  const news: NewsItem[] = [];
  refreshOffers(draft);
  const order: DebtOrder['type'][] = ['debt-delegate', 'debt-withdraw', 'debt-answer', 'debt-buy', 'debt-factor', 'debt-sell', 'debt-bid'];
  for (const type of order) {
    const own = intents.map((x, n) => ({ ...x, n, intent: x })).filter((x) => x.order.type === type);
    // Competing buyers are served in an order drawn from the seed.
    for (const x of shuffled(balance, draft.seed, type, draft.turn, own, (y) => `${y.investorId}:${y.n}`)) {
      if (isDebtOrder(x.order)) outcomes.set(x.intent, execute(balance, draft, x.investorId, x.order, news));
    }
  }
  return { outcomes, news };
}

/** After the week's payments: the loss set aside on each contract debt, and news of unpaid ones. */
export function provisionClaims(draft: GameState, news: NewsItem[]): void {
  const turn = draft.turn;
  for (const c of draft.contracts!.claims) {
    c.provision = claimProvision(c, turn + 1);
    if (claimDue(c) <= 0) continue;
    const late = turn + 1 - dueWeek(c);
    const status = claimStatus(c, turn + 1);
    const fresh = status === 'late' && late === 1;
    const failed = status === 'defaulted' && late === 4;
    if ((!fresh && !failed) || claimDue(c) < 50_000) continue;
    debtNews(news, turn, `unpaid-${c.id}`,
      failed ? `${partyName(c.debtor)}: należność niezapłacona od 4 tygodni` : `${partyName(c.debtor)} nie reguluje należności`,
      `Wierzyciel: ${partyName(c.creditor)}; zaległa kwota ${money(claimDue(c))} (${KIND_NAMES[c.kind]}).`,
      [c.debtor, c.creditor], claimDue(c) >= 1_000_000 ? 2 : 1, true);
  }
}

/** The end of the week: offers follow the claims, and the public learns of mounting trouble. */
export function closeDebt(balance: Balance, draft: GameState): NewsItem[] {
  const news: NewsItem[] = [];
  refreshOffers(draft, true);
  const turn = draft.turn - 1;
  if (turn % 4 !== 0) return news;
  const world = worldOf(balance);
  const overdue: Record<string, Cents> = {};
  const trapped: Record<string, Cents> = {};
  for (const r of openReceivables(draft)) {
    if (r.status === 'current' || !draft.firms[r.debtor]) continue;
    const sector = world.firm(r.debtor).sector;
    overdue[sector] = (overdue[sector] ?? 0) + r.owed;
    if (draft.firms[r.creditor]) trapped[r.creditor] = (trapped[r.creditor] ?? 0) + r.owed;
  }
  for (const sector of world.sectorIds) {
    const now = overdue[sector] ?? 0;
    const before = draft.debt!.watch[sector] ?? 0;
    if (now >= 2_000_000 && now >= 1.5 * before) {
      debtNews(news, turn, `sector-${sector}`, `Rosną przeterminowane długi: ${world.sectors.find((s) => s.id === sector)!.name}`,
        `Spółki tej branży zalegają z płatnościami na ${money(now)} (poprzednio ${money(before)}).`, [], 2, true);
    }
    if (now) draft.debt!.watch[sector] = now;
    else delete draft.debt!.watch[sector];
  }
  for (const [firmId, amount] of Object.entries(trapped)) {
    const firm = draft.firms[firmId];
    if (amount < 500_000 || draft.accounts[firmId] >= 3 * profile(balance, firm).fixedCost) continue;
    debtNews(news, turn, `liquidity-${firmId}`, `${partyName(firmId)} traci płynność przez niezapłacone należności`,
      `Odbiorcy są winni spółce ${money(amount)} po terminie, a w kasie zostało ${money(draft.accounts[firmId])}.`, [firmId], 2, true);
  }
  return news;
}
