/**
 * Every economic parameter, grouped into versioned balance configurations.
 * A game stores the version it was started with and keeps playing by it.
 *
 * Rules: never edit a published configuration. Derive a new one with a new
 * version and record the change with a before/after comparison in docs/.
 */
import type { VentureRules } from './ventures';
import type { CompetitionRules } from '../competition';
import type { InvestmentRules } from './investment';
import type { ContractRules } from './contracts';
import type { DebtRules } from './debt';
import type { FinanceRules } from './finance';
import type { CapitalIncomeRules, ConsumerImportRules, ForeignRules, SavingsRules, ServiceRules } from './savings';
import type { BySector, Cents, CyclePhase, DividendPolicy, MaintenanceLevel, SystemAccountId } from '../types';
import type { CorpConfig } from './corp';
import type { DynamicsConfig } from './dynamics';

export interface SectorConfig {
  basePrice: Cents;
  wage: Cents;
  fixedCost: Cents;
  /** Input requirement per unit of output, per-mille. */
  recipe: Partial<BySector<number>>;
  storable: boolean;
  openingCash: Cents;
}

export interface Balance {
  version: string;
  label: string;
  /** World definition; absent = the classic world of 12 companies. */
  worldId?: string;
  sectors: BySector<SectorConfig>;
  /** Weekly end demand at base prices, whole units. */
  finalDemand: { households: Partial<BySector<number>>; external: Partial<BySector<number>> };
  elasticity: {
    households: Partial<BySector<number>>;
    external: Partial<BySector<number>>;
    minMultiplier: number;
    maxMultiplier: number;
  };
  /** Multiplies the demand noise of the scenario. */
  demandNoiseScale: number;
  /** Further noise multiplier per sector (durable goods are bought unevenly). */
  demandNoiseBySector?: Partial<BySector<number>>;
  /** WORLD-01: household orders follow income and savings. */
  households?: {
    propensity: number;
    draw: number;
    buffer: number;
    smoothing: number;
    incomeElasticity: Partial<BySector<number>>;
    bounds: [number, number];
    /** ECO-13B: income from savings, planned with besides wages. */
    capital?: CapitalIncomeRules;
    /** ECO-13B: spending abroad. */
    imports?: ConsumerImportRules;
  };
  /** FIN-05: supply contracts; absent = only the open market. */
  contracts?: ContractRules;
  /** FIN-07: trade in claims, deferred payment, factoring and rescue finance. */
  debt?: DebtRules;
  /** FIN-01: banks, savings, loans and collateral; absent = no credit. */
  finance?: FinanceRules;
  /** ECO-13B: market maker, household savings fund and foreign owners; absent = one market fund. */
  savings?: SavingsRules;
  /** ECO-13B: running costs partly bought at home; absent = all abroad. */
  services?: ServiceRules;
  /** ECO-13B: exports limited by what foreigners earn and hold. */
  foreign?: ForeignRules;
  /** ECO-13B: no rule of the engine depends on whether an owner is the player. */
  parity?: boolean;
  /** WORLD-01: slow, bounded trend of export orders. */
  growth?: {
    drift: Record<CyclePhase, number>;
    reversion: number;
    noise: number;
    bounds: [number, number];
  };
  /** Shorter windows for the bulkiest history of a large world. */
  history?: { ledgerWeeks: number; decisionWeeks: number };
  /** WORLD-02: take-over bids, new companies, share issues; absent = a fixed world of 100-share companies. */
  ventures?: VentureRules;
  /** CORP-02: own offer prices and competition for buyers; absent = one price per sector. */
  competition?: CompetitionRules;
  /** ECO-13A: projects buy real goods on delivery; absent = money leaves the country. */
  investment?: InvestmentRules;
  pricing: {
    pressureMin: number;
    pressureMax: number;
    sensitivity: number;
    smoothing: number;
    minStep: number;
    maxStep: number;
    /** Denominator floor (0.01 unit) in micro-units. */
    supplyFloor: number;
    /** Imbalances below this (0.001 unit) are rounding noise. */
    tolerance: number;
  };
  accounting: {
    /** Opening PPE (= replacement value) = multiple * capacity * base price. */
    ppeMultiple: number;
    /** Book depreciation per week of PPE at the start of the week. Not a cash cost. */
    depreciationRate: number;
    /** Book PPE is never written down below this share of the replacement value. */
    residualShare: number;
  };
  /**
   * Keeps money moving in a game without an end: a share of idle cash above a
   * threshold goes back to the external economy every week. Nothing is created.
   */
  circulation: {
    enabled: boolean;
    households: { above: Cents; rate: number };
    marketFund: { above: Cents; rate: number };
    investors: { above: Cents; rate: number };
    /** Firms: the threshold is this many working-capital reserves. */
    firms: { aboveReserves: number; rate: number };
  };
  valuation: {
    ebitdaWindow: number;
    ebitdaMultiple: number;
    ppeFloor: number;
    /** `book`: depreciated PPE. `replacement`: replacement value (wear enters via the maintenance backlog). */
    floorBasis: 'book' | 'replacement';
    inventoryHaircut: number;
    /** MKT-01: earnings estimate from public data instead of the short average alone. */
    forward?: {
      longWindow: number;
      recentWeight: number;
      /** Share of the best and of the worst weeks left out of the long average. */
      trim: number;
      outlook: Record<CyclePhase, number>;
    };
  };
  /** MKT-01: capital market between investors; absent in earlier configurations. */
  exchange?: {
    fund: { offsets: number[]; askSize: number; bidSize: number; reserve: Cents; maxHolding: number };
    limitBand: [number, number];
    offerBand: [number, number];
    quickMargin: number;
    quoteMinShares: number;
    quoteMaxStep: number;
    staleAfter: number;
  };
  market: {
    halfSpread: number;
    /** Marginal price impact for every share beyond `freeShares`. */
    slippagePerShare: number;
    freeShares: number;
    sharesPerFirm: number;
    controlThreshold: number;
  };
  dividends: {
    /** Cash kept back: this many weeks of full-capacity operating costs. */
    reserveWeeks: number;
    /** Share of excess cash paid out weekly, per policy. */
    payout: Record<DividendPolicy, number>;
  };
  /** Physical upkeep of infrastructure. Condition 1 = as new. */
  maintenance: {
    enabled: boolean;
    /** Condition lost every week regardless of use. */
    agingWear: number;
    /** Additional condition lost in a week at full nominal output. */
    usageWear: number;
    /** Restoring condition by 1.0 costs this multiple of the replacement value. */
    costFactor: number;
    /** Further multiplier per sector: upkeep is not proportional to asset value everywhere. */
    sectorCost: Partial<BySector<number>>;
    /** Share of the weekly wear each level pays for (above 1 works off the backlog). */
    levels: Record<MaintenanceLevel, number>;
    /** Capacity is full at or above this condition. */
    fullPerformance: number;
    /** Capacity share lost per unit of condition below `fullPerformance`. */
    capacityPenalty: number;
    minCapacityFactor: number;
    /** Autonomous boards. */
    intensiveBelow: number;
    reducedWhenCashBelow: number;
  };
  /** Make-to-stock production of storable goods. */
  stock: {
    makeToStock: boolean;
    /** Safety stock on top of last week's orders. */
    buffer: number;
    /** Weekly holding cost per stored unit, share of the base price. */
    holdingRate: number;
  };
  accounts: { investor: Cents; system: Record<SystemAccountId, Cents> };
  rules: {
    actionsPerTurn: number;
    /**
     * Overheads, arrears, storage and upkeep are paid only from cash above one
     * week of production costs, so an insolvent firm can still work its way out.
     */
    protectWorkingCapital: boolean;
    /**
     * A management decision takes effect only if its author still holds control
     * after the week's trades.
     */
    policyNeedsControlAfterTrades?: boolean;
  };
  /** CORP-01: investments, storage and imports; absent in earlier configurations. */
  corp?: CorpConfig;
  /** Living economy (DOM-01); absent in earlier configurations. */
  dynamics?: DynamicsConfig;
  /** Calibration of AI judgement; not an economic rule. */
  ai: {
    /** A return of this size over the horizon counts as fully attractive. */
    returnScale: number;
    extraHorizon: number;
    /** All rivals look the same distance ahead, so they can share projections. */
    sharedHorizon?: number;
    /** Share of companies a competitor follows closely; others need a better case. */
    watch?: { share: number; penalty: number };
  };
}

const usd = (dollars: number): Cents => dollars * 100;

/** CODEX_SPEC.md v0.1 as published in game version 0.1.0. Frozen. */
export const CLASSIC: Balance = {
  version: '0.1.0',
  label: 'Klasyczny 0.1.0',
  sectors: {
    energy: { basePrice: usd(1000), wage: usd(400), fixedCost: usd(8000), recipe: {}, storable: false, openingCash: usd(140_000) },
    ore: { basePrice: usd(2400), wage: usd(650), fixedCost: usd(5000), recipe: { energy: 1000 }, storable: true, openingCash: usd(60_000) },
    logistics: { basePrice: usd(1800), wage: usd(600), fixedCost: usd(7000), recipe: { energy: 300 }, storable: false, openingCash: usd(100_000) },
    steel: { basePrice: usd(6500), wage: usd(900), fixedCost: usd(9000), recipe: { ore: 1000, energy: 1000, logistics: 500 }, storable: true, openingCash: usd(100_000) },
    food: { basePrice: usd(2500), wage: usd(650), fixedCost: usd(7000), recipe: { energy: 400, logistics: 300 }, storable: true, openingCash: usd(100_000) },
    construction: { basePrice: usd(12_000), wage: usd(1100), fixedCost: usd(10_000), recipe: { steel: 1000, energy: 500, logistics: 1000 }, storable: false, openingCash: usd(140_000) },
  },
  finalDemand: {
    households: { energy: 20, logistics: 8, food: 52 },
    external: { construction: 19, steel: 8 },
  },
  elasticity: {
    households: { energy: 0.15, food: 0.25 },
    external: { construction: 0.9, steel: 0.8 },
    minMultiplier: 0.5,
    maxMultiplier: 1.5,
  },
  demandNoiseScale: 1,
  pricing: {
    pressureMin: -0.5,
    pressureMax: 2,
    sensitivity: 0.7,
    smoothing: 0.55,
    minStep: 0.8,
    maxStep: 1.3,
    supplyFloor: 10_000,
    tolerance: 1_000,
  },
  accounting: { ppeMultiple: 2.5, depreciationRate: 0.02, residualShare: 0 },
  circulation: {
    enabled: false,
    households: { above: 0, rate: 0 },
    marketFund: { above: 0, rate: 0 },
    investors: { above: 0, rate: 0 },
    firms: { aboveReserves: 0, rate: 0 },
  },
  valuation: { ebitdaWindow: 4, ebitdaMultiple: 16, ppeFloor: 0.55, floorBasis: 'book', inventoryHaircut: 0.7 },
  market: { halfSpread: 0.02, slippagePerShare: 0.005, freeShares: 5, sharesPerFirm: 100, controlThreshold: 51 },
  dividends: { reserveWeeks: 2, payout: { retain: 0, standard: 0.25, maximize: 1 } },
  maintenance: {
    enabled: false,
    agingWear: 0,
    usageWear: 0,
    costFactor: 1,
    sectorCost: {},
    levels: { none: 0, reduced: 0.5, standard: 1, intensive: 1.5 },
    fullPerformance: 0.9,
    capacityPenalty: 1.5,
    minCapacityFactor: 0.5,
    intensiveBelow: 0.92,
    reducedWhenCashBelow: 0.5,
  },
  stock: { makeToStock: false, buffer: 0, holdingRate: 0 },
  accounts: {
    investor: usd(250_000),
    system: {
      households: usd(750_000),
      external: usd(12_000_000),
      government: usd(500_000),
      marketFund: usd(2_000_000),
      unionBank: usd(750_000),
      sterlingCapital: usd(750_000),
    },
  },
  rules: { actionsPerTurn: 3, protectWorkingCapital: false },
  ai: { returnScale: 0.2, extraHorizon: 0 },
};

export type BalancePatch = {
  [K in keyof Balance]?: NonNullable<Balance[K]> extends object ? Partial<NonNullable<Balance[K]>> : Balance[K];
};

/**
 * A new configuration: groups listed in the patch are merged one level deep.
 */
export function deriveBalance(base: Balance, version: string, label: string, patch: BalancePatch): Balance {
  const result = JSON.parse(JSON.stringify(base)) as Balance;
  for (const [key, value] of Object.entries(patch) as [keyof Balance, unknown][]) {
    const current = result[key];
    (result as unknown as Record<string, unknown>)[key] =
      current && typeof current === 'object' ? { ...current, ...(value as object) } : value;
  }
  return { ...result, version, label };
}
