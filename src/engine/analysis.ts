/**
 * Where did the money come from? Exact decomposition of an investor's change in
 * realizable wealth, and of the whole market's value creation.
 *
 *   change = dividends - charge on idle cash
 *          + holdings x (change of: firm cash, earnings value, asset floor,
 *                        inventory, maintenance backlog, arrears, rounding)
 *          - spread and price impact paid on trades
 *          - spread and price impact of selling today
 */
import type { Balance } from './config/balance';
import { getBalance, worldFor } from './config/versions';
import { holding, sellProceeds } from './exchange';
import { sum } from './resources';
import type {
  AttributionParts,
  Cents,
  FirmId,
  GameState,
  InvestorId,
  InvestorTotals,
  Valuation,
  ValueParts,
} from './types';

export interface Attribution extends AttributionParts {
  dividends: Cents;
  total: Cents;
}

const emptyParts = (): ValueParts => ({
  firmCash: 0, earnings: 0, assets: 0, inventory: 0, upkeep: 0, arrears: 0, other: 0,
});

export const emptyTotals = (): InvestorTotals => ({
  positions: {},
  parts: { ...emptyParts(), spread: 0, slippage: 0, levy: 0 },
});

/** Everything one investor did and earned in one week. */
export interface InvestorWeek {
  /** Valuations before the week (trade quotes) and after it. */
  before: Record<FirmId, Valuation>;
  after: Record<FirmId, Valuation>;
  /** Holdings once the week's trades were settled. */
  held: Record<FirmId, number>;
  trades: { firmId: FirmId; side: 'buy' | 'sell'; shares: number; amount: Cents }[];
  dividends: { firmId: FirmId; amount: Cents }[];
  levy: Cents;
}

/** Adds one week to an investor's lifetime totals. */
export function accumulate(market: Balance['market'], totals: InvestorTotals, week: InvestorWeek): void {
  const position = (id: FirmId) => (totals.positions[id] ??= { invested: 0, sales: 0, dividends: 0 });
  const { parts } = totals;
  for (const trade of week.trades) {
    const price = week.before[trade.firmId].price;
    const buying = trade.side === 'buy';
    if (buying) position(trade.firmId).invested += trade.amount;
    else position(trade.firmId).sales += trade.amount;
    const cost = buying ? trade.amount - price * trade.shares : price * trade.shares - trade.amount;
    const spread = Math.min(cost, Math.round(price * market.halfSpread) * trade.shares);
    parts.spread -= spread;
    parts.slippage -= cost - spread;
  }
  for (const payment of week.dividends) position(payment.firmId).dividends += payment.amount;
  parts.levy -= week.levy;
  for (const id of Object.keys(week.after)) {
    const shares = week.held[id] ?? 0;
    if (shares === 0) continue;
    const change = equityChange(week.before[id], week.after[id]);
    // Price change times shares; the rounding of the price goes to `other`.
    const priceMove = (week.after[id].price - week.before[id].price) * shares;
    let explained = 0;
    for (const key of Object.keys(change) as (keyof ValueParts)[]) {
      if (key === 'other') continue;
      const value = Math.round((change[key] * shares) / market.sharesPerFirm);
      parts[key] += value;
      explained += value;
    }
    parts.other += priceMove - explained;
  }
}

/** Change of one firm's equity between two valuations, split by cause. */
export function equityChange(before: Valuation, after: Valuation): ValueParts {
  // Enterprise value is max(floor, earnings): first move earnings, then the floor.
  const withNewEarnings = Math.max(before.floorValue, after.earningsValue);
  const parts: ValueParts = {
    firmCash: after.cash - before.cash,
    earnings: withNewEarnings - before.enterpriseValue,
    assets: after.enterpriseValue - withNewEarnings,
    inventory: after.inventoryValue - before.inventoryValue,
    upkeep: before.backlog - after.backlog,
    arrears: before.arrears - after.arrears,
    other: 0,
  };
  const explained = sum(Object.values(parts));
  parts.other = after.equity - before.equity - explained;
  return parts;
}

export function investorAttribution(state: GameState, investorId: InvestorId): Attribution {
  const { market } = getBalance(state.balanceVersion);
  const totals = state.totals[investorId];
  const result: Attribution = {
    ...totals.parts,
    dividends: sum(Object.values(totals.positions).map((p) => p.dividends)),
    total: 0,
  };
  // The score assumes everything is sold today.
  const quotes = state.valuationHistory[state.valuationHistory.length - 1];
  for (const { id } of worldFor(state.balanceVersion).firms) {
    const shares = holding(state, id, investorId);
    if (shares === 0) continue;
    const cost = quotes[id].price * shares - sellProceeds(market, quotes[id].price, shares);
    const spread = Math.min(cost, Math.round(quotes[id].price * market.halfSpread) * shares);
    result.spread -= spread;
    result.slippage -= cost - spread;
  }
  const { total: _ignored, ...components } = result;
  result.total = sum(Object.values(components));
  return result;
}

/** All shares of all firms over the retained history: what was created and how it was priced. */
export function marketAttribution(state: GameState): ValueParts & { dividends: Cents; startValue: Cents } {
  const first = state.valuationHistory[0];
  const total = { ...emptyParts(), dividends: 0, startValue: sum(Object.values(first).map((v) => v.equity)) };
  for (let week = 1; week < state.valuationHistory.length; week++) {
    for (const id of Object.keys(first)) {
      const parts = equityChange(state.valuationHistory[week - 1][id], state.valuationHistory[week][id]);
      for (const key of Object.keys(parts) as (keyof ValueParts)[]) total[key] += parts[key];
    }
  }
  total.dividends = sum(state.ledger.filter((t) => t.reason === 'dividend').map((t) => t.amount));
  return total;
}
