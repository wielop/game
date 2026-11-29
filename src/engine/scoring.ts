/**
 * Score = realizable wealth: cash plus what the market would pay today for every
 * holding sold as a single block. Paper wealth is shown separately.
 */
import { getBalance } from './config/versions';
import { FIRMS } from './config/world';
import { holding, sellProceeds } from './exchange';
import { INVESTOR_IDS, type GameState, type InvestorId, type WealthEntry, type WealthSnapshot } from './types';

type ScoringState = Pick<GameState, 'accounts' | 'shares' | 'valuationHistory' | 'balanceVersion'>;

export function investorWealth(state: ScoringState, investorId: InvestorId): WealthEntry {
  const { market } = getBalance(state.balanceVersion);
  const quotes = state.valuationHistory[state.valuationHistory.length - 1];
  const cash = state.accounts[investorId] ?? 0;
  let realizable = cash;
  let paper = cash;
  for (const firm of FIRMS) {
    const shares = holding(state, firm.id, investorId);
    if (shares === 0) continue;
    realizable += sellProceeds(market, quotes[firm.id].price, shares);
    paper += quotes[firm.id].price * shares;
  }
  return { cash, realizable, paper };
}

export function wealthSnapshot(state: ScoringState, week: number): WealthSnapshot {
  const values = {} as WealthSnapshot['values'];
  for (const id of INVESTOR_IDS) values[id] = investorWealth(state, id);
  return { week, values };
}

export interface RankingRow extends WealthEntry {
  investorId: InvestorId;
  place: number;
}

/** Ties share a place. */
export function ranking(snapshot: WealthSnapshot, investors: InvestorId[]): RankingRow[] {
  const sorted = investors
    .map((investorId) => ({ investorId, ...snapshot.values[investorId] }))
    .sort((a, b) => b.realizable - a.realizable || a.investorId.localeCompare(b.investorId));
  return sorted.map((row) => ({
    ...row,
    place: 1 + sorted.filter((other) => other.realizable > row.realizable).length,
  }));
}
