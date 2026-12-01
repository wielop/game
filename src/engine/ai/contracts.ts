/**
 * FIN-05: how company boards negotiate supply contracts. A board acts for a
 * company without an owner, for a competitor's company in the owner's character,
 * and for the player's company only when asked to. Offers, checks and acceptance
 * are the ones the player uses; nothing is accepted without a reason.
 */
import type { Balance } from '../config/balance';
import { worldOf } from '../config/world';
import { EQUIPMENT } from '../config/investment';
import { profile } from '../corp/profile';
import { isOpen as openProject } from '../corp/projects';
import { clamp, toQty } from '../resources';
import type { ContractOffer, ContractTerms, FirmId, FirmState, GameState, NewsItem, SectorId } from '../types';
import { committedOf, contractsOf, isRunning, plannedCapacity, related, weeklyNeed } from '../contracts/books';
import { priceOutlook, valueTerms, type MarketContext } from '../contracts/assess';
import { acceptOffer, closeOffer, makeOffer, terminate } from '../contracts/settle';
import { prepaymentOf, termsError } from '../contracts/terms';

export interface ContractStyle {
  /** Share of an input a company wants under contract. */
  cover: number;
  weeks: number;
  /** How readily it fixes a price: the price rise that makes it choose fixed. */
  fixedAt: number;
  /** Prepayment offered to a supplier short of cash. */
  prepay: number;
  /** Books capacity when the goods are scarce. */
  reserve: boolean;
  /** Lowest score it accepts. */
  threshold: number;
  /** Signs between its own companies first. */
  integrate: boolean;
  /** FIN-07: weeks of deferred payment it asks for as a buyer even when it has cash. */
  credit: number;
}

const NEUTRAL: ContractStyle = { cover: 0.35, weeks: 13, fixedAt: 0.04, prepay: 0.15, reserve: false, threshold: -0.004, integrate: false, credit: 0 };

export const CONTRACT_STYLES: Record<string, Partial<ContractStyle>> = {
  // Secures strategic supply and books it away from rivals, paying for it.
  kane: { cover: 0.6, weeks: 26, reserve: true, threshold: -0.025 },
  // The industrialist contracts what growth needs.
  hale: { cover: 0.55, weeks: 26, threshold: -0.01 },
  // Negotiator and integrator.
  mercer: { cover: 0.5, integrate: true, threshold: -0.008, credit: 4 },
  // Chooses fixed or indexed by the price outlook and drives a hard bargain.
  voss: { cover: 0.4, fixedAt: 0.015, threshold: 0.004 },
  // Pays in advance where money is needed.
  crowe: { cover: 0.4, prepay: 0.3, threshold: 0 },
  sterling: { cover: 0.3, weeks: 13, threshold: 0.002 },
  wolfe: { cover: 0.25, weeks: 4, fixedAt: 0.01, credit: 4 },
  brandt: { cover: 0.45, weeks: 52, fixedAt: 0.02 },
  lindqvist: { cover: 0.4, weeks: 26 },
  raman: { cover: 0.5, integrate: true },
  reyes: { cover: 0.45, reserve: true, credit: 2 },
  falk: { cover: 0.25, threshold: 0.006 },
  zielinski: { cover: 0.45 },
  duval: { cover: 0.4, integrate: true },
  cross: { cover: 0.3, weeks: 4, credit: 2 },
};

export const styleOf = (controller: string | null): ContractStyle => ({ ...NEUTRAL, ...(controller ? CONTRACT_STYLES[controller] : {}) });

/** Whether the board may negotiate for the company. */
export const boardNegotiates = (firm: { controller: string | null; contractsDelegated?: boolean }): boolean =>
  firm.controller !== 'player' || firm.contractsDelegated === true;

/** Only what is published about the cycle reaches a board. */
const context = (draft: GameState): MarketContext => ({ ...draft, phase: draft.world?.cycle.published.phase });

/** Share of capacity used over the last eight weeks. */
function utilisationOf(firm: FirmState): number {
  const lately = firm.reports.slice(-8);
  const capacity = lately.reduce((a, r) => a + r.capacity, 0);
  return capacity > 0 ? lately.reduce((a, r) => a + r.output, 0) / capacity : 0.8;
}

/** A company short of cash: for its running costs, or for a project that waits for money. */
function needsMoney(balance: Balance, draft: GameState, firmId: FirmId): boolean {
  const firm = draft.firms[firmId];
  if (firm.reports.length === 0) return false;
  const waiting = firm.corp?.saving !== undefined && firm.corp.saving !== false;
  return waiting || draft.accounts[firmId] < 8 * profile(balance, firm).fixedCost;
}

const percentPrice = (terms: ContractTerms, factor: number): ContractTerms => ({
  ...terms,
  pricing: terms.pricing.type === 'fixed'
    ? { type: 'fixed', price: Math.round(terms.pricing.price * factor) }
    : { type: 'indexed', multiplier: Math.round(terms.pricing.multiplier * factor * 1000) / 1000 },
});

/**
 * FIN-07: how long a buyer asks to wait with payment: four weeks when it is short
 * of money or saving for a project, two when its cash covers little beyond the
 * month's bills, otherwise what its character asks.
 */
function wantedCredit(balance: Balance, draft: GameState, buyer: FirmId, style: ContractStyle): number {
  const firm = draft.firms[buyer];
  if (!balance.debt || firm.reports.length < 4) return 0;
  if (needsMoney(balance, draft, buyer)) return 4;
  return draft.accounts[buyer] < 16 * profile(balance, firm).fixedCost ? Math.max(2, style.credit) : style.credit;
}

/** Terms with deferred payment and the price that pays the seller for waiting, if allowed. */
function onCredit(balance: Balance, draft: GameState, seller: FirmId, buyer: FirmId, terms: ContractTerms, weeks: number): ContractTerms | undefined {
  if (!weeks || terms.prepay || !terms.penalty) return undefined;
  const result = percentPrice({ ...terms, credit: weeks }, 1 + 0.0025 * weeks);
  return termsError(balance, draft, seller, buyer, result) ? undefined : result;
}

/** Answers one offer addressed to a company run by its board. */
function answer(balance: Balance, draft: GameState, offer: ContractOffer, news: NewsItem[]): void {
  const firm = draft.firms[offer.to];
  const style = styleOf(firm.controller);
  const side = offer.to === offer.seller ? 'seller' : 'buyer';
  const refuse = (note: string) => closeOffer(draft, offer, 'rejected', note);
  const value = valueTerms(balance, context(draft), side, offer.seller, offer.buyer, offer.terms, offer.amends);
  if (offer.amends) {
    const old = draft.contracts!.contracts.find((c) => c.id === offer.amends);
    if (!old) return refuse('Kontrakt już nie obowiązuje.');
    const kept = valueTerms(balance, context(draft), side, offer.seller, offer.buyer, { ...old, prepay: 0 }, old.id);
    const better = offer.terms.weeks === 0 ? kept.score < -0.015 : !value.refuse && value.score >= kept.score - 0.003;
    if (better) acceptOffer(balance, draft, offer, news);
    else refuse('Zmiana jest dla nas gorsza od obecnej umowy.');
    return;
  }
  const threshold = style.threshold - (side === 'buyer' && offer.terms.reserved ? 0.005 : 0);
  if (value.refuse) return refuse(`Odrzucone: ${value.refuse}.`);
  // A buyer takes no more than its policy wants under contract.
  if (side === 'buyer') {
    const need = weeklyNeed(balance, draft.firms[offer.buyer], offer.terms.product);
    const have = contractsOf(draft.contracts, offer.buyer)
      .filter((c) => c.buyer === offer.buyer && c.product === offer.terms.product && isRunning(c))
      .reduce((a, c) => a + c.weekly, 0);
    if (have + offer.terms.weekly > (need.production + need.projects) * Math.min(0.85, style.cover + 0.25)) {
      return refuse('Odrzucone: wystarczająca część dostaw jest już zabezpieczona.');
    }
  }
  if (value.score >= threshold) {
    acceptOffer(balance, draft, offer, news);
    return;
  }
  const gap = threshold - value.score + 0.003;
  if (offer.round < balance.contracts!.maxCounters && gap <= 0.1) {
    // The seller asks more, the buyer offers less.
    const counter = percentPrice(offer.terms, side === 'seller' ? 1 + gap : 1 - gap);
    if (!termsError(balance, draft, offer.seller, offer.buyer, counter)) {
      closeOffer(draft, offer, 'countered', 'Złożyliśmy kontrpropozycję.');
      makeOffer(balance, draft, { from: offer.to, to: offer.from, seller: offer.seller, buyer: offer.buyer, terms: counter, binding: false, round: offer.round + 1 });
      return;
    }
  }
  refuse('Odrzucone: warunki są zbyt niekorzystne wobec rynku.');
}

const busy = (draft: GameState, from: FirmId, to: FirmId, product: SectorId): boolean =>
  draft.contracts!.offers.some(
    (o) => o.terms.product === product && ((o.from === from && o.to === to) || (o.from === to && o.to === from)) &&
      (o.status === 'open' || (o.status !== 'accepted' && o.made >= draft.turn - 10)),
  );

/** At most one new proposal of the company per review. */
function propose(balance: Balance, draft: GameState, firmId: FirmId): void {
  const rules = balance.contracts!;
  const firm = draft.firms[firmId];
  const style = styleOf(firm.controller);
  const book = draft.contracts!;
  if (firm.reports.length < 4 || firm.arrears > 0) return;
  if (contractsOf(book, firmId).filter(isRunning).length >= rules.maxPerFirm - 1) return;
  const world = worldOf(balance);
  const plant = profile(balance, firm);
  const ask = (seller: FirmId, buyer: FirmId, terms: ContractTerms): boolean => {
    const to = seller === firmId ? buyer : seller;
    if (busy(draft, firmId, to, terms.product) || termsError(balance, draft, seller, buyer, terms)) return false;
    const own = valueTerms(balance, context(draft), seller === firmId ? 'seller' : 'buyer', seller, buyer, terms);
    if (own.refuse || own.score < style.threshold) return false;
    makeOffer(balance, draft, { from: firmId, to, seller, buyer, terms, binding: false, round: 0 });
    return true;
  };
  const terms = (seller: FirmId, buyer: FirmId, product: SectorId, weekly: number, extra: Partial<ContractTerms> = {}): ContractTerms => {
    const kin = related(balance, draft, seller, buyer);
    const outlook = priceOutlook(context(draft), product);
    const reference = draft.prices[product];
    const asked = clamp((draft.firms[seller].offer ?? reference) / reference, 0.92, 1.08);
    const reserved = !kin && style.reserve && outlook.shortage > 0.03;
    const fixed = !kin && outlook.trend > style.fixedAt;
    return {
      product, weekly, weeks: style.weeks, delay: 1,
      pricing: fixed
        ? { type: 'fixed', price: Math.round(reference * asked * (1 + Math.min(0.03, outlook.trend / 2))) }
        : { type: 'indexed', multiplier: kin ? 1 : Math.round((reserved ? Math.max(1, asked) : asked) * 1000) / 1000 },
      prepay: 0, reserved, penalty: kin ? 0 : 0.1, idleFee: kin ? 0 : reserved ? 0.15 : 0.05, ...extra,
    };
  };
  const covered = (buyer: FirmId, product: SectorId) =>
    contractsOf(book, buyer).filter((c) => c.buyer === buyer && c.product === product && isRunning(c)).reduce((a, c) => a + c.weekly, 0);
  const free = (seller: FirmId) =>
    Math.floor(plannedCapacity(balance, draft.firms[seller]) * rules.maxCommitted) - committedOf(book, seller, draft.turn);
  const suppliers = (product: SectorId) =>
    world.firms
      .filter((f) => f.sector === product && f.id !== firmId && draft.firms[f.id].arrears === 0 && free(f.id) >= toQty(1))
      .map((f) => ({
        id: f.id,
        rank:
          (draft.firms[f.id].offer ?? draft.prices[product]) / draft.prices[product] -
          (style.integrate && firm.controller && draft.firms[f.id].controller === firm.controller ? 0.2 : 0),
      }))
      .sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id));

  // As a buyer: materials of an open investment first, then inputs worth securing.
  const wanted: { product: SectorId; weekly: number; weeks?: number }[] = [];
  const project = firm.corp?.projects.find((p) => openProject(p) && p.orders);
  for (const order of project?.orders ?? []) {
    if (order.supplier === EQUIPMENT) continue;
    const need = weeklyNeed(balance, firm, order.supplier);
    const weekly = need.projects - covered(firmId, order.supplier);
    if (weekly >= toQty(0.3) && need.projectOpen >= weekly * 4) wanted.push({ product: order.supplier, weekly, weeks: 4 });
  }
  for (const product of Object.keys(plant.recipe) as SectorId[]) {
    const need = weeklyNeed(balance, firm, product);
    const outlook = priceOutlook(context(draft), product);
    const lately = firm.reports.slice(-8);
    const lacked = lately.filter((r) => r.limiting === product).length;
    const running = utilisationOf(firm);
    // A reason is needed: scarcity, rising prices, or a character that likes certainty.
    if (outlook.shortage < 0.02 && outlook.trend < 0.02 && lacked === 0 && style.cover < 0.45) continue;
    // Cover what the company really uses, not what a full plant would.
    const used = need.production * running;
    const weekly = Math.floor(used * style.cover) - covered(firmId, product);
    if (weekly >= Math.max(toQty(0.5), used * 0.15)) wanted.push({ product, weekly });
  }
  for (const want of wanted) {
    for (const supplier of suppliers(want.product).slice(0, 3)) {
      const weekly = Math.min(want.weekly, free(supplier.id));
      if (weekly < toQty(0.3)) continue;
      const t = terms(supplier.id, firmId, want.product, weekly, want.weeks ? { weeks: want.weeks } : {});
      // Money in advance for a supplier that needs it, against a lower price.
      if (needsMoney(balance, draft, supplier.id) && t.penalty && prepaymentOf(t, draft.prices) * style.prepay < draft.accounts[firmId] * 0.25) {
        const paid = { ...t, prepay: style.prepay };
        if (paid.pricing.type === 'indexed') paid.pricing = { type: 'indexed', multiplier: Math.round((paid.pricing.multiplier - 0.12 * style.prepay) * 1000) / 1000 };
        if (ask(supplier.id, firmId, paid)) return;
      }
      const later = onCredit(balance, draft, supplier.id, firmId, t, wantedCredit(balance, draft, firmId, style));
      if (later && ask(supplier.id, firmId, later)) return;
      if (ask(supplier.id, firmId, t)) return;
    }
  }

  // As a seller: idle capacity looks for steady customers.
  const lately = firm.reports.slice(-8);
  const capacity = lately.reduce((a, r) => a + r.capacity, 0);
  const use = capacity > 0 ? lately.reduce((a, r) => a + r.output, 0) / capacity : 1;
  if (use > 0.8 || free(firmId) < toQty(1)) return;
  const buyers = world.firms
    .filter((f) => f.id !== firmId && draft.firms[f.id].arrears === 0)
    .map((f) => {
      const need = weeklyNeed(balance, draft.firms[f.id], plant.sector);
      return { id: f.id, open: need.production * utilisationOf(draft.firms[f.id]) * 0.5 + need.projects - covered(f.id, plant.sector) };
    })
    .filter((b) => b.open >= toQty(1))
    .sort((a, b) => b.open - a.open || a.id.localeCompare(b.id));
  for (const buyer of buyers.slice(0, 3)) {
    const weekly = Math.min(free(firmId), Math.floor(buyer.open * 0.7));
    if (weekly < toQty(1)) continue;
    const t = terms(firmId, buyer.id, plant.sector, weekly, { weeks: 13 });
    // A discount buys the steady order.
    if (t.pricing.type === 'indexed' && t.penalty) t.pricing = { type: 'indexed', multiplier: 0.97 };
    if (needsMoney(balance, draft, firmId) && t.penalty) {
      if (ask(firmId, buyer.id, { ...t, prepay: 0.2, pricing: { type: 'indexed', multiplier: 0.95 } })) return;
    }
    // A seller short of customers offers time to pay, if it can afford to wait.
    if (balance.debt && !needsMoney(balance, draft, firmId)) {
      const later = onCredit(balance, draft, firmId, buyer.id, t, 2);
      if (later && ask(firmId, buyer.id, later)) return;
    }
    if (ask(firmId, buyer.id, t)) return;
  }
}

/** The week of every board that negotiates: answers first, then new proposals. */
export function boardContracts(balance: Balance, draft: GameState, news: NewsItem[]): void {
  const book = draft.contracts!;
  const rules = balance.contracts!;
  // Only offers of earlier weeks: nobody answers what was proposed this very week.
  for (const offer of [...book.offers]) {
    if (offer.status !== 'open' || offer.made >= draft.turn) continue;
    if (draft.firms[offer.to] && boardNegotiates(draft.firms[offer.to])) answer(balance, draft, offer, news);
  }
  worldOf(balance).firms.forEach(({ id }, index) => {
    const firm = draft.firms[id];
    if (!boardNegotiates(firm)) return;
    // A partner that keeps failing is dropped; it costs nothing by then.
    for (const c of contractsOf(book, id)) {
      if (!isRunning(c)) continue;
      const other = c.seller === id ? c.buyerStrikes : c.sellerStrikes;
      if (other >= rules.strikes) terminate(balance, draft, c, id, news);
    }
    if ((draft.turn + index) % rules.reviewEvery === 0) propose(balance, draft, id);
  });
}
