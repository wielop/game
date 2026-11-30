/** End-of-game (and mid-game) analysis derived from the ledger and history. */
import { sharesOf } from './shares';
import { balanceOf } from './config/versions';
import { firmConfig } from './config/world';
import { holding, sellProceeds } from './exchange';
import { isTrade, type Cents, type DecisionRecord, type FirmId, type GameState, type InvestorId } from './types';

export interface PositionResult {
  firmId: FirmId;
  invested: Cents;
  sales: Cents;
  dividends: Cents;
  shares: number;
  /** Liquidation value of the shares still held. */
  value: Cents;
  profit: Cents;
}

/** Lifetime result per company: money out, money back and what is still held. */
export function positionResults(state: GameState, investorId: InvestorId): PositionResult[] {
  const { market } = balanceOf(state);
  const quotes = state.valuationHistory[state.valuationHistory.length - 1];
  return Object.entries(state.totals[investorId].positions)
    .map(([firmId, totals]) => {
      const shares = holding(state, firmId, investorId);
      const value = shares > 0 ? sellProceeds(market, quotes[firmId]?.price ?? 0, shares) : 0;
      return {
        firmId,
        ...totals,
        shares,
        value,
        profit: totals.sales + totals.dividends + value - totals.invested,
      };
    })
    .sort((a, b) => b.profit - a.profit);
}

export interface TradeReview {
  decision: DecisionRecord;
  /** Average price per share actually paid or received. */
  unitPrice: Cents;
  /** Fundamental price now. */
  priceNow: Cents;
  /** Price change since the trade, signed so that positive = good decision. */
  edge: number;
}

export function tradeReviews(state: GameState, investorId: InvestorId): TradeReview[] {
  const quotes = state.valuationHistory[state.valuationHistory.length - 1];
  return state.decisions
    .filter((d) => d.investorId === investorId && isTrade(d.order) && (d.filledShares ?? 0) > 0)
    .map((decision) => {
      const unitPrice = Math.round(decision.amount! / decision.filledShares!);
      const priceNow = quotes[decision.order.firmId].price;
      // Dividends per share collected by a holder since the week of the trade.
      const paid = state.firms[decision.order.firmId].reports
        .filter((r) => r.turn >= decision.turn)
        .reduce((total, r) => total + r.dividends / sharesOf(balanceOf(state), state.firms[decision.order.firmId]), 0);
      const change = unitPrice > 0 ? (priceNow + paid) / unitPrice - 1 : 0;
      return { decision, unitPrice, priceNow, edge: decision.order.type === 'buy' ? change : -change };
    });
}

/**
 * Realizable wealth lost to spread and price impact by one week's trades, valued
 * at the quotes they settled on. Negative = cost.
 */
export function tradingCost(state: GameState, investorId: InvestorId, week: number): Cents {
  const { market } = balanceOf(state);
  const quotes = state.valuationHistory[week - 1 - state.historyStart];
  let result = 0;
  if (state.market) {
    // Capital market: price paid or received against the valuation of that week.
    for (const t of state.market.trades) {
      if (t.turn !== week || (t.buyer !== investorId && t.seller !== investorId)) continue;
      const gap = t.shares * quotes[t.firmId].price - t.amount;
      result += t.buyer === investorId ? gap : -gap;
    }
    return result;
  }
  for (const d of state.decisions) {
    if (d.turn !== week || d.investorId !== investorId || !isTrade(d.order) || !d.filledShares) continue;
    const firmId = d.order.firmId;
    // Today's holding minus everything traded since gives the holding after that week.
    const later = state.decisions
      .filter((o) => o.turn > week && o.investorId === investorId && o.order.firmId === firmId && isTrade(o.order))
      .reduce((n, o) => n + (o.order.type === 'buy' ? 1 : -1) * (o.filledShares ?? 0), 0);
    const after = holding(state, firmId, investorId) - later;
    const bought = d.order.type === 'buy';
    const before = after - (bought ? d.filledShares : -d.filledShares);
    const price = quotes[firmId].price;
    result +=
      sellProceeds(market, price, after) -
      sellProceeds(market, price, before) +
      (bought ? -d.amount! : d.amount!);
  }
  return result;
}

export interface CompetitorImpact {
  turn: number;
  text: string;
}

export function competitorImpact(state: GameState, names: Record<InvestorId, string>): CompetitorImpact[] {
  const result: CompetitorImpact[] = [];
  for (const d of state.decisions) {
    // Savings and some loan orders concern no company, so a name is read only where one is meant.
    const name = () => firmConfig(d.order.firmId).name;
    if (d.investorId === 'player') {
      if (!state.market && d.order.type === 'buy' && (d.filledShares ?? 0) < d.order.shares) {
        const rivals = state.decisions.filter(
          (o) =>
            o.turn === d.turn &&
            o.investorId !== 'player' &&
            o.order.type === 'buy' &&
            o.order.firmId === d.order.firmId,
        );
        result.push({
          turn: d.turn,
          text: `Zlecenie kupna ${d.order.shares} ud. ${name()} zrealizowano w ${d.filledShares} ud. O te same udziały walczyli: ${rivals.map((r) => names[r.investorId]).join(', ') || '—'}.`,
        });
      }
    } else if (d.order.type === 'policy' && d.order.outputLimitPct < 100) {
      result.push({ turn: d.turn, text: `Decyzja: ${names[d.investorId]} — produkcja ${name()} ograniczona do ${d.order.outputLimitPct}%.` });
    }
  }
  for (const n of state.news) {
    if (n.category === 'ownership' && !n.title.startsWith('Przejmujesz')) {
      result.push({ turn: n.turn - 1, text: n.title });
    }
  }
  return result.sort((a, b) => a.turn - b.turn);
}
