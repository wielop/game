/**
 * Share market. The independent market fund is the only counterparty in M1.
 * Quotes come from fundamentals; the spread and price impact apply to the volume
 * of one investor in one firm in one week.
 */
import type { Balance } from './config/balance';
import { getBalance } from './config/versions';
import { transfer } from './ledger';
import { rngFor } from './random';
import { sum } from './resources';
import type { AccountId, Cents, FirmId, GameState, InvestorId, Order, TradeOrder } from './types';

/** Price of the k-th share (1-based) of a single weekly order. */
export function marginalPrice(market: Balance['market'], price: Cents, k: number, side: 'buy' | 'sell'): Cents {
  const { halfSpread, slippagePerShare, freeShares } = market;
  const impact = halfSpread + slippagePerShare * Math.max(0, k - freeShares);
  return Math.max(0, Math.round(price * (side === 'buy' ? 1 + impact : 1 - impact)));
}

function orderValue(market: Balance['market'], price: Cents, shares: number, side: 'buy' | 'sell'): Cents {
  let total = 0;
  for (let k = 1; k <= shares; k++) total += marginalPrice(market, price, k, side);
  return total;
}

export const buyCost = (market: Balance['market'], price: Cents, shares: number): Cents =>
  orderValue(market, price, shares, 'buy');
export const sellProceeds = (market: Balance['market'], price: Cents, shares: number): Cents =>
  orderValue(market, price, shares, 'sell');

export function holding(state: Pick<GameState, 'shares'>, firmId: FirmId, owner: AccountId): number {
  return state.shares[firmId][owner] ?? 0;
}

export function moveShares(state: GameState, firmId: FirmId, from: AccountId, to: AccountId, shares: number): void {
  const book = state.shares[firmId];
  if (!Number.isInteger(shares) || shares <= 0 || (book[from] ?? 0) < shares) {
    throw new Error(`Invalid share transfer of ${firmId}: ${shares} from ${from}`);
  }
  book[from] -= shares;
  if (book[from] === 0) delete book[from];
  book[to] = (book[to] ?? 0) + shares;
}

export interface Fill {
  investorId: InvestorId;
  order: Extract<Order, { type: 'buy' | 'sell' }>;
  shares: number;
  amount: Cents;
}

/** Largest quantity up to `wanted` whose price fits into `limit`. */
function fitting(market: Balance['market'], price: Cents, wanted: number, limit: Cents): number {
  let shares = wanted;
  while (shares > 0 && orderValue(market, price, shares, 'buy') > limit) shares--;
  return shares;
}

/**
 * Settles all trades of a week simultaneously: first every sale, then every
 * purchase. Excess demand is rationed pro rata; leftover single shares are drawn
 * by seed, so no participant is favoured by processing order.
 */
export function settleTrades(
  state: GameState,
  orders: { investorId: InvestorId; order: Order }[],
): Fill[] {
  const { market } = getBalance(state.balanceVersion);
  const quotes = state.valuationHistory[state.valuationHistory.length - 1];
  const fills: Fill[] = [];

  const trades = (side: 'buy' | 'sell') =>
    orders.flatMap(({ investorId, order }) =>
      order.type === side ? [{ investorId, order: order as TradeOrder, shares: order.shares }] : [],
    );

  const record = (
    investorId: InvestorId,
    order: Extract<Order, { type: 'buy' | 'sell' }>,
    shares: number,
  ) => {
    const price = quotes[order.firmId].price;
    const buying = order.type === 'buy';
    const amount = shares > 0 ? orderValue(market, price, shares, order.type) : 0;
    if (shares > 0 && amount > 0) {
      const ref = `T${state.turn}-${investorId}-${order.type}-${order.firmId}`;
      transfer(state, {
        turn: state.turn,
        from: buying ? investorId : 'marketFund',
        to: buying ? 'marketFund' : investorId,
        amount,
        reason: buying ? 'sharePurchase' : 'shareSale',
        ref,
        firmId: order.firmId,
        shares,
      });
      moveShares(
        state,
        order.firmId,
        buying ? 'marketFund' : investorId,
        buying ? investorId : 'marketFund',
        shares,
      );
    }
    fills.push({ investorId, order, shares: amount > 0 ? shares : 0, amount });
  };

  // Sales: if the fund cannot pay for everything, all sellers are scaled alike.
  const sales = trades('sell');
  const owed = sum(sales.map((s) => sellProceeds(market, quotes[s.order.firmId].price, s.shares)));
  const fundCash = state.accounts.marketFund;
  const scaled = sales.map((s) => (owed <= fundCash ? s.shares : Math.floor((s.shares * fundCash) / owed)));
  // A smaller block fetches a better price per share, so the scaled blocks can
  // still cost too much: then the largest block gives up shares until they fit.
  const cost = () =>
    sum(sales.map((s, i) => sellProceeds(market, quotes[s.order.firmId].price, scaled[i])));
  while (cost() > fundCash) {
    let largest = 0;
    for (let i = 1; i < sales.length; i++) {
      const ahead = scaled[i] - scaled[largest] || sales[largest].investorId.localeCompare(sales[i].investorId);
      if (ahead > 0) largest = i;
    }
    scaled[largest] -= 1;
  }
  sales.forEach((sale, i) => record(sale.investorId, sale.order, scaled[i]));

  const purchases = trades('buy');
  const firmIds = [...new Set(purchases.map((p) => p.order.firmId))];
  for (const firmId of firmIds) {
    // Canonical order, independent of the order in which decisions arrived.
    const group = purchases
      .filter((p) => p.order.firmId === firmId)
      .sort((a, b) => a.investorId.localeCompare(b.investorId));
    const available = holding(state, firmId, 'marketFund');
    const wanted = group.map((p) => p.shares);
    if (sum(wanted) > available) {
      const rng = rngFor(state.seed, 'ration', state.turn, firmId);
      const tickets = group.map(() => rng());
      const exact = wanted.map((w) => (available * w) / sum(wanted));
      const parts = exact.map(Math.floor);
      let rest = available - sum(parts);
      const order = group
        .map((_, i) => i)
        .sort((a, b) => exact[b] - parts[b] - (exact[a] - parts[a]) || tickets[a] - tickets[b]);
      for (let k = 0; rest > 0; k++, rest--) parts[order[k % order.length]] += 1;
      group.forEach((p, i) => (p.shares = Math.min(parts[i], wanted[i])));
    }
  }
  // Each buyer pays in the order of their own list, limited by cash on hand
  // (which only differs from the plan if one of their sales was scaled down).
  for (const buy of purchases) {
    const price = quotes[buy.order.firmId].price;
    const shares = fitting(market, price, buy.shares, state.accounts[buy.investorId]);
    record(buy.investorId, buy.order, shares);
  }

  return fills;
}
