/**
 * Keeps a game without an end bounded: detail older than the retention window is
 * dropped. Money stays provable (the dropped transactions are folded into the
 * checkpoint balances) and lifetime results live in `totals`.
 */
import { balanceOf } from './config/versions';
import type { GameState } from './types';

/** Weeks kept in detail by a career game. */
export const CAREER_HISTORY_WEEKS = 52;

export function compact(state: GameState): void {
  const window = state.historyWeeks;
  if (window === null) return;
  /** Oldest week whose detail is kept. */
  const first = state.turn - window;
  const shortest = balanceOf(state).history?.ledgerWeeks ?? window;
  if (state.turn - shortest <= 1) return;

  const history = balanceOf(state).history;
  const ledgerFirst = Math.max(first, state.turn - (history?.ledgerWeeks ?? window));
  const cut = state.ledger.findIndex((t) => t.turn >= ledgerFirst);
  if (cut > 0) {
    for (const t of state.ledger.slice(0, cut)) {
      state.checkpoint[t.from] -= t.amount;
      state.checkpoint[t.to] += t.amount;
    }
    state.ledger = state.ledger.slice(cut);
  }
  for (const firm of Object.values(state.firms)) {
    if (firm.corp) firm.corp.projects = firm.corp.projects.filter((p) => p.closed === undefined || p.closed >= first);
    const old = firm.reports.filter((r) => r.turn < first);
    if (old.length > 0) {
      firm.bookEquityBase = old[old.length - 1].bookEquity;
      firm.reports = firm.reports.slice(old.length);
    }
    firm.ebitdaHistory = firm.ebitdaHistory.slice(-Math.max(8, window));
  }
  // The quote that closed the week before the window is needed to judge its first week.
  const drop = first - 1 - state.historyStart;
  if (drop > 0) {
    state.valuationHistory = state.valuationHistory.slice(drop);
    state.priceHistory = state.priceHistory.slice(drop);
    state.historyStart += drop;
  }
  state.sectorReports = state.sectorReports.filter((r) => r.energy.turn >= first);
  state.volumeHistory = state.volumeHistory.slice(-window);
  if (state.offerings) state.offerings = state.offerings.filter((o) => o.status === 'open' || o.made >= first);
  if (state.ventures) state.ventures = state.ventures.filter((v) => v.closed === undefined || v.closed >= first);
  if (state.tenders) state.tenders = state.tenders.filter((t) => t.status === 'open' || t.made >= first);
  if (state.economy) state.economy = state.economy.slice(-3 * window);
  if (state.finance) {
    const f = state.finance;
    // Closed agreements leave after the window; open ones stay however old.
    f.loans = f.loans.filter((l) => l.closed === undefined || l.closed >= first);
    f.deposits = f.deposits.filter((d) => d.closed === undefined || d.closed >= first);
    f.applications = f.applications.filter((a) => a.status === 'open' || a.made >= state.turn - 13);
    f.offers = f.offers.filter((o) => o.status === 'offered' || o.made >= state.turn - 13);
  }
  if (state.debt) {
    const book = state.debt;
    book.listings = book.listings.filter((l) => l.status === 'open' || l.made >= state.turn - 13);
    book.bids = book.bids.filter((b) => b.status === 'open' || b.made >= state.turn - 13);
    book.trades = book.trades.filter((t) => t.turn >= first);
    // Paid invoices are many: a quarter is enough, bought claims stay a year.
    state.contracts!.claims = state.contracts!.claims.filter(
      (c) => c.paid < c.amount || (c.lot ? c.since >= first : c.kind !== 'invoice' || (c.due ?? c.since) >= state.turn - 13),
    );
  }
  if (state.contracts) {
    const book = state.contracts;
    book.offers = book.offers.filter((o) => o.status === 'open' || o.made >= state.turn - 13);
    // Settled contracts stay for three windows, then only their totals; debts stay however old.
    const keep = first - 2 * window;
    const owed = new Set(book.claims.filter((c) => c.paid < c.amount).map((c) => c.contractId));
    const gone = book.contracts.filter((c) => c.closed !== undefined && c.closed < keep && !owed.has(c.id));
    if (gone.length) {
      const a = (book.archive ??= { completed: 0, terminated: 0, billed: 0, penalties: 0, short: 0 });
      for (const c of gone) {
        a[c.status === 'completed' ? 'completed' : 'terminated'] += 1;
        a.billed += c.billed;
        a.penalties += c.penaltiesCharged;
        a.short += c.sellerShort + c.buyerShort;
      }
      const ids = new Set(gone.map((c) => c.id));
      book.contracts = book.contracts.filter((c) => !ids.has(c.id));
      book.claims = book.claims.filter((c) => !ids.has(c.contractId));
    }
    for (const c of book.contracts) if (c.closed !== undefined && c.closed < first) c.history = [];
  }
  const decisionFirst = Math.max(first, state.turn - (history?.decisionWeeks ?? window));
  state.decisions = state.decisions.filter((d) => d.turn >= decisionFirst);
  state.news = state.news.filter((n) => n.turn >= first);
  if (state.market) state.market.trades = state.market.trades.filter((t) => t.turn >= first);
  state.wealthHistory = state.wealthHistory.filter((w) => w.week >= first - 1);
}
