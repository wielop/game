/**
 * The market fund as a limited market maker. Its quotes follow from public data
 * only and are binding for the week: a ladder of asks from the shares it really
 * holds and of bids from the cash it can spare.
 */
import type { Balance } from '../config/balance';
import { FIRMS } from '../config/world';
import type { AccountId, Cents, FirmId, Valuation } from '../types';

export interface Quote {
  shares: number;
  price: Cents;
}

export interface FundQuotes {
  /** Cheapest first. */
  asks: Quote[];
  /** Highest first. */
  bids: Quote[];
}

export interface FundContext {
  accounts: Record<AccountId, Cents>;
  shares: Record<FirmId, Record<AccountId, number>>;
  valuationHistory: Record<FirmId, Valuation>[];
}

export function fundQuotes(balance: Balance, state: FundContext, firmId: FirmId): FundQuotes {
  const rules = balance.exchange!.fund;
  const value = state.valuationHistory[state.valuationHistory.length - 1][firmId].price;
  const result: FundQuotes = { asks: [], bids: [] };
  if (value <= 0) return result;
  const held = state.shares[firmId].marketFund ?? 0;
  let stock = held;
  for (const offset of rules.offsets) {
    const shares = Math.min(rules.askSize, stock);
    if (shares <= 0) break;
    result.asks.push({ shares, price: Math.round(value * (1 + offset)) });
    stock -= shares;
  }
  // Spare cash is split evenly, so quotes for all companies can be honoured at once.
  let budget = Math.floor(Math.max(0, state.accounts.marketFund - rules.reserve) / FIRMS.length);
  let room = Math.max(0, rules.maxHolding - held);
  for (const offset of rules.offsets) {
    const price = Math.round(value * (1 - offset));
    const shares = Math.min(rules.bidSize, room, Math.floor(budget / Math.max(1, price)));
    if (shares <= 0) break;
    result.bids.push({ shares, price });
    budget -= shares * price;
    room -= shares;
  }
  return result;
}
