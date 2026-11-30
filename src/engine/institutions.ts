/**
 * ECO-13B: shareholders that are not investors — the market maker, the household
 * savings fund and foreign owners. They hold real shares and real cash, never
 * control a company and never receive money without a reason in the books.
 *
 * Income of an institution is what it has actually received: dividends, profit
 * distributions and gains on shares it has sold (against their average cost). A
 * rise in valuation is not income and cannot be paid out.
 */
import type { Balance } from './config/balance';
import { worldOf } from './config/world';
import { BANK_NAMES, BANKS, type BankId } from './config/finance';
import type { SavingsRules } from './config/savings';
import { transfer } from './ledger';
import { clamp } from './resources';
import { shareScale } from './shares';
import { fundQuotes, type FundContext } from './capital/fund';
import { fundAnswersTender, type FundSituation } from './capital/tender';
import type { AccountId, Cents, FirmId, GameState, Institution, StandingOffer, Tender, Valuation } from './types';

export const INSTITUTIONS = ['marketFund', 'savingsFund', 'external'] as const;

/** Shareholders that are not investors; banks hold shares only after enforcing collateral. */
export const isInstitution = (id: AccountId): boolean => (INSTITUTIONS as readonly string[]).includes(id) || (BANKS as string[]).includes(id);

export const INSTITUTION_NAMES: Record<(typeof INSTITUTIONS)[number], string> = {
  marketFund: 'Fundusz rynku',
  savingsFund: 'Fundusz oszczędnościowy',
  external: 'Właściciele zagraniczni',
};

/** Under ECO-13B the market fund is only a market maker, and says so. */
export const institutionName = (balance: Balance, id: AccountId): string =>
  id === 'marketFund' && balance.savings
    ? 'Animator rynku'
    : INSTITUTION_NAMES[id as (typeof INSTITUTIONS)[number]] ?? BANK_NAMES[id as BankId] ?? id;

/** Institutions that trade and negotiate in this configuration. */
export const holdersOf = (balance: Balance): AccountId[] =>
  balance.savings ? [...INSTITUTIONS, ...(balance.finance ? BANKS : [])] : ['marketFund'];

/** Opening shares of one company out of 100. */
export function openingBook(balance: Balance): Record<AccountId, number> {
  const total = balance.market.sharesPerFirm;
  if (!balance.savings) return { marketFund: total };
  const { savingsFund, foreign } = balance.savings.opening;
  const book: Record<AccountId, number> = {};
  if (total - savingsFund - foreign > 0) book.marketFund = total - savingsFund - foreign;
  if (savingsFund > 0) book.savingsFund = savingsFund;
  if (foreign > 0) book.external = foreign;
  return book;
}

const emptyBooks = (): Institution => ({ basis: {}, income: 0, dividends: 0, gains: 0, paid: 0, returned: 0 });

/** Books of the maker and the savings fund, valued at the opening valuation. */
export function openInstitutions(
  shares: GameState['shares'],
  values: Record<FirmId, Valuation>,
): NonNullable<GameState['institutions']> {
  const books = { marketFund: emptyBooks(), savingsFund: emptyBooks() };
  for (const [firmId, book] of Object.entries(shares)) {
    for (const holder of ['marketFund', 'savingsFund'] as const) {
      const n = book[holder] ?? 0;
      if (n > 0) books[holder].basis[firmId] = { shares: n, cost: n * values[firmId].price };
    }
  }
  return books;
}

/**
 * Books every payment of the week to the maker and the savings fund: dividends and
 * gains become income, purchases and sales move the cost of what is held.
 */
export function bookInstitutions(state: GameState, turn: number): void {
  const books = state.institutions;
  if (!books) return;
  for (const t of state.ledger) {
    if (t.turn !== turn) continue;
    for (const holder of ['marketFund', 'savingsFund'] as const) {
      const own = books[holder];
      if (t.to === holder && t.reason === 'dividend') {
        own.income += t.amount;
        own.dividends += t.amount;
      } else if (t.firmId && t.shares && t.to === holder && (t.reason === 'sharePurchase' || t.reason === 'shareSale')) {
        // The money came in for shares that left.
        const held = (own.basis[t.firmId] ??= { shares: 0, cost: 0 });
        const sold = Math.min(t.shares, held.shares);
        const cost = sold === held.shares ? held.cost : Math.floor((held.cost * sold) / Math.max(1, held.shares));
        held.shares -= sold;
        held.cost -= cost;
        own.income += t.amount - cost;
        own.gains += t.amount - cost;
        if (held.shares === 0) delete own.basis[t.firmId];
      } else if (t.firmId && t.shares && t.from === holder && (t.reason === 'sharePurchase' || t.reason === 'shareSale' || t.reason === 'issue')) {
        const held = (own.basis[t.firmId] ??= { shares: 0, cost: 0 });
        held.shares += t.shares;
        held.cost += t.amount;
      }
    }
  }
}

/**
 * Payments of a distribution week. The maker passes capital above its target to
 * its owners (the savings fund and foreign holders, in the proportion of their
 * opening stakes); the savings fund pays households part of its realised income
 * and returns part of the money it holds beyond its liquidity target.
 */
export function distribute(balance: Balance, state: GameState, turn: number): void {
  const rules = balance.savings;
  const books = state.institutions;
  if (!rules || !books || turn % rules.payEvery !== 0) return;
  const pay = (from: AccountId, to: AccountId, amount: Cents, reason: 'distribution' | 'redemption') => {
    if (amount > 0) transfer(state, { turn, from, to, amount, reason, ref: `T${turn}-${reason}-${from}-${to}` });
  };

  const maker = books.marketFund;
  const excess = Math.max(0, state.accounts.marketFund - rules.maker.target);
  const amount = Math.floor(rules.maker.release * excess);
  if (amount > 0) {
    const earned = Math.min(amount, Math.max(0, maker.income));
    maker.income -= earned;
    maker.paid += earned;
    maker.returned += amount - earned;
    const { savingsFund, foreign } = rules.opening;
    const stake = savingsFund + foreign > 0 ? savingsFund / (savingsFund + foreign) : 1;
    for (const [part, reason] of [[earned, 'distribution'], [amount - earned, 'redemption']] as const) {
      const home = Math.round(part * stake);
      pay('marketFund', 'savingsFund', home, reason);
      pay('marketFund', 'external', part - home, reason);
      if (reason === 'distribution') {
        books.savingsFund.income += home;
        books.savingsFund.dividends += home;
      }
    }
  }

  const fund = books.savingsFund;
  const free = Math.max(0, state.accounts.savingsFund - rules.reserve);
  const due = Math.floor(rules.payout * Math.max(0, fund.income));
  const paid = Math.min(due, free);
  if (due > 0) {
    // The part of the income that was handled leaves the account of income: paid now or kept for reinvestment.
    fund.income -= paid === due ? fund.income : Math.floor(paid / rules.payout);
    pay('savingsFund', 'households', paid, 'distribution');
    fund.paid += paid;
  }
  const release = Math.floor(rules.release * Math.max(0, state.accounts.savingsFund - rules.liquidity));
  pay('savingsFund', 'households', release, 'redemption');
  fund.returned += release;
}

export interface Quote {
  shares: number;
  price: Cents;
}

type Context = {
  accounts: Record<AccountId, Cents>;
  shares: Record<FirmId, Record<AccountId, number>>;
  valuationHistory: Record<FirmId, Valuation>[];
  firms?: Record<FirmId, { id: FirmId; issued?: number; listed?: boolean }> | GameState['firms'];
  market?: { offers: StandingOffer[] };
};

/** Companies the savings fund wants to reinvest in: the best earners for their price. */
const wanted = new WeakMap<object, Set<FirmId>>();
function favourites(balance: Balance, state: Context, rules: SavingsRules): Set<FirmId> {
  const values = state.valuationHistory[state.valuationHistory.length - 1];
  let known = wanted.get(values);
  if (!known) {
    const yieldOf = (id: FirmId) => values[id].normalizedEbitda / Math.max(1, values[id].equity);
    known = new Set(
      worldOf(balance).firmIds
        .filter((id) => values[id]?.price > 0 && values[id].normalizedEbitda > 0 && (state.firms?.[id] as { listed?: boolean } | undefined)?.listed !== false)
        .sort((a, b) => yieldOf(b) - yieldOf(a) || a.localeCompare(b))
        .slice(0, rules.invest.companies),
    );
    wanted.set(values, known);
  }
  return known;
}

/**
 * What the savings fund offers on the exchange this week: patient asks above the
 * valuation, and bids at about the valuation for the companies it favours, from
 * the cash it holds beyond its reserve.
 */
export function savingsQuotes(balance: Balance, state: Context, firmId: FirmId): { asks: Quote[]; bids: Quote[] } {
  const rules = balance.savings;
  const result: { asks: Quote[]; bids: Quote[] } = { asks: [], bids: [] };
  if (!rules) return result;
  const firm = state.firms?.[firmId] as { issued?: number; listed?: boolean } | undefined;
  const value = state.valuationHistory[state.valuationHistory.length - 1][firmId]?.price ?? 0;
  if (value <= 0 || firm?.listed === false) return result;
  const scale = shareScale(balance, firm);
  const held = state.shares[firmId].savingsFund ?? 0;
  const offers = (state.market?.offers ?? []).filter((o) => o.from === 'savingsFund');
  const promisedShares = offers.filter((o) => o.side === 'sell' && o.firmId === firmId).reduce((a, o) => a + o.shares, 0);
  const promisedCash = offers.filter((o) => o.side === 'buy').reduce((a, o) => a + o.shares * o.price, 0);
  const price = Math.round(value * (1 - rules.invest.discount));
  const room = Math.round(rules.invest.maxHolding * scale) - held;
  if (room > 0 && favourites(balance, state, rules).has(firmId)) {
    const budget = Math.floor(Math.max(0, state.accounts.savingsFund - rules.reserve - promisedCash) / rules.invest.companies);
    const shares = Math.min(Math.round(rules.invest.shares * scale), room, Math.floor(budget / price));
    if (shares > 0) result.bids.push({ shares, price });
  }
  if (!result.bids.length) {
    const spare = held - promisedShares - Math.round(rules.sell.keep * scale);
    const shares = Math.min(Math.round(rules.sell.shares * scale), spare);
    if (shares > 0) result.asks.push({ shares, price: Math.round(value * (1 + rules.sell.premium)) });
  }
  return result;
}

/** Weight of the cycle of foreign demand: what foreigners plan to spend this week over the opening exports. */
export function exportFactor(balance: Balance, state: Pick<GameState, 'accounts' | 'external'>): number | undefined {
  const rules = balance.foreign;
  const known = state.external;
  if (!rules || !known) return undefined;
  const reserves = Math.max(0, state.accounts.external - rules.buffer * known.income);
  const budget = known.income + rules.draw * reserves;
  return Math.round(clamp(budget / Math.max(1, known.baseline), ...rules.bounds) * 1e6) / 1e6;
}

/** Offers of the maker and the savings fund together, best price first (for display and tools). */
export function publicQuotes(balance: Balance, state: Context & FundContext, firmId: FirmId): { asks: Quote[]; bids: Quote[] } {
  const maker = fundQuotes(balance, state, firmId);
  const saved = savingsQuotes(balance, state, firmId);
  return {
    asks: [...maker.asks, ...saved.asks].sort((a, b) => a.price - b.price),
    bids: [...maker.bids, ...saved.bids].sort((a, b) => b.price - a.price),
  };
}

/**
 * The lowest bid price (in steps of 1% of the valuation, up to 160%) at which the
 * institutions together would hand over `need` shares, by their public rules.
 */
export function institutionalBid(
  balance: Balance,
  state: FundSituation,
  firmId: FirmId,
  need: number,
  buyer: AccountId,
): { price: Cents; offered: number } | undefined {
  const value = state.valuationHistory[state.valuationHistory.length - 1][firmId].price;
  const holders = holdersOf(balance);
  if (need <= 0 || value <= 0 || holders.reduce((a, h) => a + (state.shares[firmId][h] ?? 0), 0) < need) return undefined;
  for (let percent = 100; percent <= 160; percent++) {
    const price = Math.round((value * percent) / 100);
    const offered = holders.reduce(
      (a, holder) => a + fundAnswersTender(balance, state, { firmId, bidder: buyer, price, maxShares: need } as Tender, holder),
      0,
    );
    if (offered >= need) return { price, offered };
  }
  return undefined;
}
