/**
 * Score = realizable wealth: cash plus what the market would pay today for every
 * holding sold as a single block. Paper wealth is shown separately.
 */
import { ventureEscrow } from './ventures';
import { worldOf } from './config/world';
import { fundQuotes } from './capital/fund';
import { savingsQuotes } from './institutions';
import { financePosition } from './finance/books';
import { bidEscrow } from './debt/books';
import { balanceOf } from './config/versions';

import { holding, sellProceeds } from './exchange';
import { type GameState, type InvestorId, type WealthEntry, type WealthSnapshot } from './types';

type ScoringState = Pick<GameState, 'accounts' | 'shares' | 'valuationHistory' | 'balanceVersion' | 'tenders' | 'firms' | 'ventures' | 'companies' | 'finance' | 'turn' | 'contracts' | 'debt'>;

export function investorWealth(state: ScoringState, investorId: InvestorId): WealthEntry {
  const balance = balanceOf(state);
  const { market } = balance;
  const quotes = state.valuationHistory[state.valuationHistory.length - 1];
  // Money set aside for an open bid still belongs to the bidder.
  const reserved = (state.tenders ?? []).filter((t) => t.status === 'open' && t.bidder === investorId).reduce((a, t) => a + t.escrow, 0);
  // The same goes for money in an open founding round.
  const founding = (state.ventures ?? []).filter((v) => v.founder === investorId).reduce((a, v) => a + ventureEscrow(v), 0);
  const cash = (state.accounts[investorId] ?? 0) + reserved + founding + bidEscrow(state.debt, investorId);
  if (balance.exchange) {
    // Estimated net worth at fundamental prices ranks; selling is shown separately.
    let paper = cash;
    let realizable = cash;
    let fundCash = Math.max(0, state.accounts.marketFund - balance.exchange.fund.reserve);
    let savingsCash = balance.savings ? Math.max(0, state.accounts.savingsFund - balance.savings.reserve) : 0;
    for (const firm of worldOf(balance).firms) {
      const shares = holding(state, firm.id, investorId);
      if (shares === 0) continue;
      paper += quotes[firm.id].price * shares;
      // Only what the market fund bids today counts, from one common purse.
      let left = shares;
      for (const bid of fundQuotes(balance, state, firm.id).bids) {
        const sold = Math.min(left, bid.shares, Math.floor(fundCash / bid.price));
        realizable += sold * bid.price;
        fundCash -= sold * bid.price;
        left -= sold;
      }
      for (const bid of savingsQuotes(balance, state, firm.id).bids) {
        const sold = Math.min(left, bid.shares, Math.floor(savingsCash / bid.price));
        realizable += sold * bid.price;
        savingsCash -= sold * bid.price;
        left -= sold;
      }
    }
    // Shares of companies still being built count at the money in them; nobody bids for them.
    for (const venture of state.ventures ?? []) {
      if (venture.status === 'building') paper += (quotes[venture.id]?.price ?? 0) * holding(state, venture.id, investorId);
    }
    // FIN-01: savings and claims count at what they are worth, debts in full. Only
    // cash and sellable shares are liquid, so savings and claims are not "realizable".
    const position = financePosition(state, investorId);
    paper += position.savings + position.claims - position.debt;
    realizable -= position.debt;
    return { cash, realizable, paper, score: paper };
  }
  let realizable = cash;
  let paper = cash;
  for (const firm of worldOf(balance).firms) {
    const shares = holding(state, firm.id, investorId);
    if (shares === 0) continue;
    realizable += sellProceeds(market, quotes[firm.id].price, shares);
    paper += quotes[firm.id].price * shares;
  }
  return { cash, realizable, paper };
}

export function wealthSnapshot(state: ScoringState, week: number): WealthSnapshot {
  const values = {} as WealthSnapshot['values'];
  // Savings due are judged as of the week the snapshot closes.
  for (const id of worldOf(balanceOf(state)).investorIds) values[id] = investorWealth(state, id);
  return { week, values };
}

export interface RankingRow extends WealthEntry {
  investorId: InvestorId;
  place: number;
}

/** The measure that decides the ranking. */
export const scoreOf = (entry: WealthEntry): number => entry.score ?? entry.realizable;

/** Ties share a place. */
export function ranking(snapshot: WealthSnapshot, investors: InvestorId[]): RankingRow[] {
  const sorted = investors
    .map((investorId) => ({ investorId, ...snapshot.values[investorId] }))
    .sort((a, b) => scoreOf(b) - scoreOf(a) || a.investorId.localeCompare(b.investorId));
  return sorted.map((row) => ({
    ...row,
    place: 1 + sorted.filter((other) => scoreOf(other) > scoreOf(row)).length,
  }));
}
