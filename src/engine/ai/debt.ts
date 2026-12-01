/**
 * FIN-07: how company boards and competitors use the market in claims — through
 * the same rules, prices and appraisal as the player. Nobody sells every invoice
 * and nobody buys to make the market look busy.
 */
import type { Balance } from '../config/balance';
import { worldOf } from '../config/world';
import { profile } from '../corp/profile';
import { claimDue } from '../contracts/books';
import { bidEscrow, dueWeek, fromClaim, fromLoan, hasOverdue, openReceivables, receivableOf, type Receivable } from '../debt/books';
import { rescueNeed } from '../debt/rescue';
import { buyerError, factorQuote, priceRange, tradable } from '../debt/rules';
import { addListing, answerBid, debtView, sellClaim } from '../debt/settle';
import { appraiseReceivable, returnAt, type Appraisal } from '../debt/value';
import { claimsOf, claimValue } from '../finance/books';
import { assessCredit, bestBank } from '../finance/credit';
import type { Cents, FirmId, GameState, InvestorId, NewsItem, Order, SectorId } from '../types';
import type { PublicView } from '../view';
import type { Assessment } from './decide';
import type { Personality } from './personalities';

/** Whether the board may sell the company's claims and answer offers for them. */
export const boardSells = (firm: { controller: string | null; factoringDelegated?: boolean }): boolean =>
  firm.controller !== 'player' || firm.factoringDelegated === true;

/** Why money now is worth a discount to a company. */
function cashNeed(balance: Balance, draft: GameState, firmId: FirmId): 'urgent' | 'useful' | undefined {
  const firm = draft.firms[firmId];
  const cash = draft.accounts[firmId];
  if (firm.arrears > 0 || hasOverdue(draft.contracts, firmId, draft.turn) || (firm.repairDue ?? 0) > cash) return 'urgent';
  if (firm.reports.length >= 4 && (cash < 6 * profile(balance, firm).fixedCost || firm.corp?.saving)) return 'useful';
  return undefined;
}

/** The week of every board that manages its claims. */
export function boardDebt(balance: Balance, draft: GameState, news: NewsItem[]): void {
  const turn = draft.turn;
  const book = draft.debt!;
  for (const bid of [...book.bids]) {
    if (bid.status !== 'open' || bid.made >= turn) continue;
    const r = receivableOf(draft, bid.receivableId);
    const firm = r && draft.firms[r.creditor];
    if (!r || !firm || !boardSells(firm)) continue;
    const view = debtView(draft);
    const fair = appraiseReceivable(balance, view, r).value;
    const need = cashNeed(balance, draft, r.creditor);
    const range = priceRange(balance, view, r);
    const wanted = Math.min(range.high, Math.max(range.low, Math.round(fair * (need ? 0.95 : 1.03))));
    if (bid.price >= wanted) answerBid(balance, draft, bid, 'accept', undefined, news);
    else if (bid.price >= 0.75 * fair) answerBid(balance, draft, bid, 'counter', wanted, news);
    else answerBid(balance, draft, bid, 'reject', undefined, news);
  }
  const held = new Map<FirmId, Receivable[]>();
  for (const c of draft.contracts!.claims) {
    if (claimDue(c) <= 0 || !draft.firms[c.creditor] || c.since >= turn) continue;
    const list = held.get(c.creditor) ?? [];
    list.push(fromClaim(c, turn));
    held.set(c.creditor, list);
  }
  for (const [firmId, claims] of held) {
    if (!boardSells(draft.firms[firmId])) continue;
    const need = cashNeed(balance, draft, firmId);
    if (!need) continue;
    const listed = new Set(book.listings.filter((l) => l.status === 'open' && l.seller === firmId).map((l) => l.receivableId));
    // One sale a week, the largest claim that makes sense.
    for (const r of claims.sort((a, b) => b.owed - a.owed || a.id.localeCompare(b.id))) {
      if (r.kind === 'invoice' && r.status === 'current') {
        // Not worth selling what arrives next week anyway.
        if (r.maturity - turn < 2 || r.owed < balance.debt!.factorMinimum) continue;
        const view = debtView(draft);
        const quotes = balance.debt!.factors
          .map((bank) => ({ bank, quote: factorQuote(balance, view, r, bank) }))
          .flatMap((x) => ('reason' in x.quote ? [] : [{ bank: x.bank, ...x.quote }]))
          .sort((a, b) => b.price - a.price || a.bank.localeCompare(b.bank));
        const best = quotes[0];
        if (need === 'urgent' && best && best.discount <= 0.12) {
          sellClaim(draft, r.id, best.bank, best.price, news);
          break;
        }
        if (listed.has(r.id)) continue;
        // Offered to investors at the bank's price; a bank takes it a week later.
        const fair = appraiseReceivable(balance, view, r).value;
        const price = Math.min(r.owed, Math.max(priceRange(balance, view, r).low, best?.price ?? fair));
        if (price < 0.88 * r.owed) continue;
        addListing(balance, draft, r, price);
        break;
      }
      // A long overdue claim is sold for what it is worth, if anyone will have it.
      if (r.status === 'defaulted' && turn - r.maturity >= 8 && !listed.has(r.id) && r.owed >= balance.debt!.factorMinimum) {
        const view = debtView(draft);
        const range = priceRange(balance, view, r);
        const price = Math.min(range.high, Math.max(range.low, appraiseReceivable(balance, view, r).value));
        if (price < 10_000) continue;
        addListing(balance, draft, r, price);
        break;
      }
    }
  }
}

export interface DebtStyle {
  /** Share of idle cash put into claims and the largest share of wealth held in them. */
  appetite: number;
  maxShare: number;
  /** Expected yearly return asked and the largest risk accepted. */
  minReturn: number;
  maxRisk: number;
  /** What it looks at. */
  invoices: boolean;
  performing: boolean;
  troubled: boolean;
  /** Names its own price. */
  bids: boolean;
  /** Wants debts secured on companies of the preferred sectors. */
  strategic?: boolean;
  /** Compares claims with what shares promise. */
  compares?: boolean;
}

const NONE: DebtStyle = { appetite: 0, maxShare: 0, minReturn: 1, maxRisk: 0, invoices: false, performing: false, troubled: false, bids: false };

export const DEBT_STYLES: Record<string, Partial<DebtStyle>> = {
  // Looks for neglected and troubled claims and reads the pledges.
  crowe: { appetite: 0.6, maxShare: 0.35, minReturn: 0.35, maxRisk: 0.95, troubled: true, performing: true, invoices: true, bids: true },
  // Regular payers and safe invoices.
  sterling: { appetite: 0.6, maxShare: 0.3, minReturn: 0.14, maxRisk: 0.45, performing: true, invoices: true },
  mercer: { appetite: 0.45, maxShare: 0.2, minReturn: 0.25, maxRisk: 0.6, performing: true, invoices: true, bids: true },
  kane: { appetite: 0.3, maxShare: 0.2, minReturn: 0.15, maxRisk: 0.9, troubled: true, performing: true, bids: true, strategic: true },
  voss: { appetite: 0.3, maxShare: 0.25, minReturn: 0.2, maxRisk: 0.6, performing: true, invoices: true, troubled: true, compares: true },
  brandt: { appetite: 0.65, maxShare: 0.3, minReturn: 0.13, maxRisk: 0.45, performing: true, invoices: true },
  lindqvist: { appetite: 0.5, maxShare: 0.25, minReturn: 0.18, maxRisk: 0.5, performing: true, invoices: true },
  falk: { appetite: 0.2, maxShare: 0.12, minReturn: 0.18, maxRisk: 0.3, invoices: true },
  hale: { appetite: 0.1, maxShare: 0.08, minReturn: 0.22, maxRisk: 0.4, invoices: true },
  raman: { appetite: 0.1, maxShare: 0.08, minReturn: 0.22, maxRisk: 0.4, invoices: true },
  zielinski: { appetite: 0.15, maxShare: 0.1, minReturn: 0.22, maxRisk: 0.45, invoices: true, performing: true },
  duval: { appetite: 0.15, maxShare: 0.1, minReturn: 0.24, maxRisk: 0.45, invoices: true },
};

export const debtStyle = (id: string): DebtStyle => ({ ...NONE, ...DEBT_STYLES[id] });

type Add = (order: Order, reason: string) => boolean;

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;
const percent = (v: number) => `${Math.round(v * 100)}%`;
/** Smallest claim worth the work. */
const SMALL = 150_000;
/** How many claims an investor studies in one week. */
const LOOKS = 24;

/** Orders about claims and rescues. Returns the cash they set aside this week. */
export function planDebt(
  balance: Balance,
  view: PublicView,
  investorId: InvestorId,
  p: Personality,
  assessment: Assessment,
  funds: { cash: Cents; reserve: Cents; wealth: Cents; committed: Cents },
  add: Add,
): Cents {
  if (!balance.debt || !view.debt || !view.finance) return 0;
  const key = p.like ?? investorId;
  const style = debtStyle(key);
  const world = worldOf(balance);
  const index = world.investorIds.indexOf(investorId);
  const turn = view.turn;
  const book = view.debt;
  const mine = openReceivables(view).filter((r) => r.creditor === investorId);
  const need = funds.cash < funds.reserve * 0.6;
  const debtorFirm = (r: Receivable) => (view.firms[r.debtor] ? r.debtor : '');
  let used = 0;

  // Offers for its own claims.
  for (const bid of book.bids) {
    if (bid.status !== 'open' || bid.made >= turn) continue;
    const r = mine.find((x) => x.id === bid.receivableId);
    if (!r) continue;
    const value = appraiseReceivable(balance, view, r).value;
    const range = priceRange(balance, view, r);
    const accept = bid.price >= value * (need ? 0.92 : 1.08);
    const counter = Math.min(range.high, Math.max(range.low, Math.round(value * (need ? 1 : 1.12))));
    const answer = accept ? 'accept' : bid.price >= 0.8 * value ? 'counter' : 'reject';
    add(
      { type: 'debt-answer', firmId: debtorFirm(r), bidId: bid.id, answer, ...(answer === 'counter' ? { price: counter } : {}) },
      accept ? `Sprzedaje wierzytelność za ${money(bid.price)}: tyle jest dziś dla niego warta.` : answer === 'counter' ? `Żąda ${money(counter)} za wierzytelność.` : 'Oferta za wierzytelność wyraźnie za niska.',
    );
  }
  // Short of cash: offers its largest claim.
  if (need && (turn + index) % 3 === 0) {
    const r = mine
      .filter((x) => !tradable(x, turn) && x.owed >= SMALL && !book.listings.some((l) => l.status === 'open' && l.receivableId === x.id))
      .sort((a, b) => b.owed - a.owed || a.id.localeCompare(b.id))[0];
    if (r) {
      const range = priceRange(balance, view, r);
      const price = Math.min(range.high, Math.max(range.low, appraiseReceivable(balance, view, r).value));
      if (price >= SMALL / 2) add({ type: 'debt-sell', firmId: debtorFirm(r), receivableId: r.id, price }, `Potrzebuje gotówki: wystawia wierzytelność za ${money(price)}.`);
    }
  }

  // Companies it runs that are in trouble look for rescue money.
  if ((turn + index) % 4 === 0) {
    for (const f of world.firms) {
      const firm = view.firms[f.id];
      if (firm.controller !== investorId) continue;
      const wanted = rescueNeed(balance, view, f.id);
      if (wanted.total < 500_000 || view.finance.applications.some((a) => a.borrower === f.id && a.status === 'open')) continue;
      if (view.finance.loans.some((l) => l.borrower === f.id && l.purpose === 'rescue' && l.status !== 'repaid' && l.status !== 'closed')) continue;
      const request = { borrower: f.id, amount: wanted.total, term: 52, purpose: 'rescue' as const, collateral: [] };
      const decision = assessCredit(balance, view, request, 'player');
      const amount = Math.min(wanted.total, Math.floor(decision.max / 10_000) * 10_000);
      if (amount < 500_000) continue;
      const tried = view.finance.applications.some((a) => a.borrower === f.id && a.status === 'expired' && turn - a.made <= 12);
      const bank = bestBank(balance, view, { ...request, amount });
      if (tried && bank) add({ type: 'borrow', firmId: f.id, lender: bank.bank, ...request, amount }, `Ratuje ${f.name} kredytem ${money(amount)}.`);
      else if (decision.risk < 1.5) {
        const maxRate = Math.min(balance.finance!.rateBand[1], Math.round((decision.rate + 0.08) * 100) / 100);
        add({ type: 'apply', firmId: f.id, maxRate, ...request, amount }, `Szuka finansowania ratunkowego ${money(amount)} dla ${f.name}.`);
      }
      break;
    }
  }

  if (!style.appetite || (turn + index) % 2 !== 0) return used;
  const invested = claimsOf(view, investorId).reduce((a, l) => a + claimValue(l), 0) + mine.filter((r) => r.claim).reduce((a, r) => a + r.value, 0) + bidEscrow(book, investorId);
  const idle = Math.max(0, funds.cash - funds.reserve * 0.5 - funds.committed);
  let budget = Math.min(Math.floor(idle * style.appetite), Math.round(funds.wealth * style.maxShare) - invested);
  if (budget < SMALL) return used;
  let hurdle = style.minReturn;
  if (style.compares) {
    // The best shares of its own forecast set the bar a claim has to clear.
    const best = Object.values(assessment.outlook).map((o) => o.expected).sort((a, b) => b - a).slice(0, 5);
    const yearly = (best.reduce((a, v) => a + v, 0) / Math.max(1, best.length)) * (52 / assessment.horizon);
    hurdle = Math.max(hurdle, Math.min(0.8, yearly * 0.5));
  }
  const suits = (r: Receivable) =>
    (r.kind === 'invoice' && r.status === 'current' ? style.invoices : r.status === 'current' ? style.performing : style.troubled) &&
    (!style.strategic || r.collateral.some((c) => p.preferredSectors.includes(world.firm(c.firmId).sector as SectorId)));
  const good = (a: Appraisal, price: Cents) => {
    const gain = returnAt(a, price);
    return a.risk <= style.maxRisk && gain.yearly >= hurdle ? gain.yearly : undefined;
  };

  const offers = book.listings
    .filter((l) => l.status === 'open' && l.made < turn && (!l.to || l.to === investorId) && l.price >= SMALL / 2 && l.price <= budget)
    .flatMap((l) => {
      const r = receivableOf(view, l.receivableId);
      return r && suits(r) && !buyerError(balance, view, r, investorId) ? [{ l, r }] : [];
    })
    .slice(-LOOKS)
    .flatMap(({ l, r }) => {
      const a = appraiseReceivable(balance, view, r);
      const score = good(a, l.price);
      return score === undefined ? [] : [{ l, r, a, score: score - a.risk }];
    })
    .sort((a, b) => b.score - a.score || a.l.id.localeCompare(b.l.id));
  const pick = offers[0];
  if (pick) {
    const gain = returnAt(pick.a, pick.l.price);
    if (add({ type: 'debt-buy', firmId: debtorFirm(pick.r), listingId: pick.l.id },
      `Kupuje wierzytelność za ${money(pick.l.price)} (do zapłaty ${money(pick.r.owed)}): szacunek modelowy ${percent(gain.yearly)} rocznie przy ryzyku ${percent(pick.a.risk)}.`)) {
      budget -= pick.l.price;
      used += pick.l.price;
    }
  }
  // Names its own price for claims nobody offers at one it likes.
  if (style.bids && budget >= SMALL && (turn + index) % 4 === 0) {
    const candidates = [
      ...(view.finance.loans.filter((l) => l.status !== 'repaid' && l.status !== 'closed' && l.made < turn).map(fromLoan)),
      ...(view.contracts?.claims ?? []).filter((c) => claimDue(c) > 0 && c.since < turn && turn > dueWeek(c)).map((c) => fromClaim(c, turn)),
    ]
      .filter((r) => r.owed >= SMALL && r.creditor !== investorId && suits(r) &&
        // Sound claims are asked about only when offered or held by a bank looking for liquidity.
        (r.status !== 'current' || book.listings.some((l) => l.status === 'open' && l.receivableId === r.id)) &&
        !book.bids.some((b) => b.receivableId === r.id && b.bidder === investorId && (b.status === 'open' || turn - b.made < 8)) &&
        !buyerError(balance, view, r, investorId))
      .sort((a, b) => b.owed - a.owed || a.id.localeCompare(b.id))
      .slice(0, LOOKS);
    for (const r of candidates) {
      const a = appraiseReceivable(balance, view, r);
      const price = Math.round(a.value * (key === 'mercer' ? 0.85 : 0.92));
      if (price < SMALL / 2 || price > budget || good(a, price) === undefined) continue;
      if (add({ type: 'debt-bid', firmId: debtorFirm(r), receivableId: r.id, price },
        `Proponuje ${money(price)} za wierzytelność z saldem ${money(r.owed)}${r.collateral.length ? ' zabezpieczoną udziałami' : ''}.`)) {
        used += price;
        break;
      }
    }
  }
  return used;
}
