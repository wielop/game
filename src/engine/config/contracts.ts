/**
 * FIN-05: long-term supply contracts between companies. A contract is a binding
 * promise of weekly quantities at a fixed or indexed price; the production solver
 * serves it before the open market.
 */
export interface ContractRules {
  terms: number[];
  /** First delivery this many weeks after acceptance, at most. */
  maxDelay: number;
  /** Weeks an offer waits for an answer and rounds of counter offers. */
  offerWeeks: number;
  maxCounters: number;
  /** Fixed prices and index multipliers must stay within these multiples of the reference price. */
  priceBand: [number, number];
  indexBand: [number, number];
  /** Between related companies only indexed prices close to the market. */
  relatedBand: [number, number];
  /** An investor holding this share of both companies, or running one and holding it of the other, makes them related. */
  relatedShare: number;
  /** Largest prepayment as a share of the contract value. */
  maxPrepay: number;
  /** Largest penalty share of undelivered value; the total is capped at this many weeks of it. */
  maxPenalty: number;
  penaltyWeeks: number;
  /** Largest fee on reserved volume not taken. */
  maxIdleFee: number;
  /** All contracts of a seller, and its reserved ones, as a share of capacity. */
  maxCommitted: number;
  maxReserved: number;
  /** A week counts as failed when less than this share of what was due arrived. */
  strikeShare: number;
  strikes: number;
  /** Weeks after the end in which missed storable goods are still delivered. */
  makeupWeeks: number;
  /** Open contracts a company may be party to. */
  maxPerFirm: number;
  /** Boards look for contracts once in this many weeks. */
  reviewEvery: number;
}

export const CONTRACTS: ContractRules = {
  terms: [4, 13, 26, 52],
  maxDelay: 4,
  offerWeeks: 2,
  maxCounters: 3,
  priceBand: [0.7, 1.4],
  indexBand: [0.85, 1.15],
  relatedBand: [0.97, 1.03],
  relatedShare: 0.1,
  maxPrepay: 0.4,
  maxPenalty: 0.25,
  penaltyWeeks: 8,
  maxIdleFee: 0.3,
  maxCommitted: 0.85,
  maxReserved: 0.5,
  strikeShare: 0.8,
  strikes: 4,
  makeupWeeks: 4,
  maxPerFirm: 6,
  reviewEvery: 6,
};
