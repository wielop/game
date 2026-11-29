/**
 * MKT-01 (game 0.1.3): DOM-01 plus a capital market between investors and a
 * forward-looking fundamental valuation. Design: docs/MARKET_DESIGN.md.
 */
import { deriveBalance } from './balance';
import { DOM01 } from './dom01';

export const MKT01 = deriveBalance(DOM01, 'mkt01', 'MKT-01', {
  // Old formulas stay valid: with no spread or price impact, "selling today" equals the valuation.
  market: { halfSpread: 0, slippagePerShare: 0 },
  valuation: {
    ppeFloor: 0.3,
    forward: {
      longWindow: 26,
      recentWeight: 0.25,
      trim: 0.1,
      outlook: { expansion: 1.03, slowdown: 0.98, recession: 0.93, recovery: 1 },
    },
  },
  rules: { actionsPerTurn: 40 },
  exchange: {
    fund: {
      offsets: [0.03, 0.07, 0.12],
      askSize: 10,
      bidSize: 5,
      reserve: 500_000_00,
      maxHolding: 100,
    },
    /** Limits must lie within these multiples of the fundamental price. */
    limitBand: [0.5, 1.6],
    offerBand: [0.3, 3],
    quickMargin: 0.08,
    quoteMinShares: 3,
    quoteMaxStep: 0.15,
    staleAfter: 8,
  },
});
