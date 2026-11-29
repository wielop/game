/**
 * All economic parameters. Source: CODEX_SPEC.md v0.1.
 * Any change must bump `version` and be recorded in docs/DECISION_LOG.md
 * together with a before/after comparison.
 */
import type { BySector, Cents, DividendPolicy, SectorId, SystemAccountId } from '../types';

export interface SectorConfig {
  name: string;
  basePrice: Cents;
  wage: Cents;
  fixedCost: Cents;
  /** Input requirement per unit of output, per-mille. */
  recipe: Partial<BySector<number>>;
  storable: boolean;
  openingCash: Cents;
}

export interface FirmConfig {
  id: string;
  name: string;
  sector: SectorId;
  /** Weekly capacity in whole units. */
  capacity: number;
}

const usd = (dollars: number): Cents => dollars * 100;

export const BALANCE = {
  version: '0.1.0',

  /** Production order. Every input of a sector appears earlier in this list. */
  productionOrder: ['energy', 'ore', 'logistics', 'steel', 'food', 'construction'] as SectorId[],

  /** Households receive these goods before industry in a shortage. */
  essentialSectors: ['energy', 'logistics'] as SectorId[],

  sectors: {
    energy: {
      name: 'Energetyka',
      basePrice: usd(1000),
      wage: usd(400),
      fixedCost: usd(8000),
      recipe: {},
      storable: false,
      openingCash: usd(140_000),
    },
    ore: {
      name: 'Wydobycie',
      basePrice: usd(2400),
      wage: usd(650),
      fixedCost: usd(5000),
      recipe: { energy: 1000 },
      storable: true,
      openingCash: usd(60_000),
    },
    logistics: {
      name: 'Logistyka',
      basePrice: usd(1800),
      wage: usd(600),
      fixedCost: usd(7000),
      recipe: { energy: 300 },
      storable: false,
      openingCash: usd(100_000),
    },
    steel: {
      name: 'Hutnictwo',
      basePrice: usd(6500),
      wage: usd(900),
      fixedCost: usd(9000),
      recipe: { ore: 1000, energy: 1000, logistics: 500 },
      storable: true,
      openingCash: usd(100_000),
    },
    food: {
      name: 'Żywność',
      basePrice: usd(2500),
      wage: usd(650),
      fixedCost: usd(7000),
      recipe: { energy: 400, logistics: 300 },
      storable: true,
      openingCash: usd(100_000),
    },
    construction: {
      name: 'Budownictwo',
      basePrice: usd(12_000),
      wage: usd(1100),
      fixedCost: usd(10_000),
      recipe: { steel: 1000, energy: 500, logistics: 1000 },
      storable: false,
      openingCash: usd(140_000),
    },
  } satisfies BySector<SectorConfig>,

  firms: [
    { id: 'nord', name: 'Nord Energy', sector: 'energy', capacity: 75 },
    { id: 'volta', name: 'Volta Power', sector: 'energy', capacity: 65 },
    { id: 'titan', name: 'Titan Mining', sector: 'ore', capacity: 20 },
    { id: 'terra', name: 'Terra Resources', sector: 'ore', capacity: 14 },
    { id: 'global', name: 'Global Transport', sector: 'logistics', capacity: 37 },
    { id: 'meridian', name: 'Meridian Logistics', sector: 'logistics', capacity: 30 },
    { id: 'atlas', name: 'Atlas Steel', sector: 'steel', capacity: 17 },
    { id: 'nova', name: 'Nova Metals', sector: 'steel', capacity: 16 },
    { id: 'greenfield', name: 'Greenfield', sector: 'food', capacity: 32 },
    { id: 'agro', name: 'Agro United', sector: 'food', capacity: 28 },
    { id: 'metro', name: 'Metro Construction', sector: 'construction', capacity: 13 },
    { id: 'horizon', name: 'Horizon Development', sector: 'construction', capacity: 11 },
  ] satisfies FirmConfig[],

  /** Weekly end demand at base prices, whole units. */
  finalDemand: {
    households: { energy: 20, logistics: 8, food: 52 } as Partial<BySector<number>>,
    external: { construction: 19, steel: 8 } as Partial<BySector<number>>,
  },

  elasticity: {
    households: { energy: 0.15, food: 0.25 } as Partial<BySector<number>>,
    external: { construction: 0.9, steel: 0.8 } as Partial<BySector<number>>,
    minMultiplier: 0.5,
    maxMultiplier: 1.5,
  },

  pricing: {
    pressureMin: -0.5,
    pressureMax: 2,
    sensitivity: 0.7,
    smoothing: 0.55,
    minStep: 0.8,
    maxStep: 1.3,
    /** Denominator floor (0.01 unit) in micro-units. */
    supplyFloor: 10_000,
    /** Imbalances below this (0.001 unit) are rounding noise. */
    tolerance: 1_000,
  },

  accounting: {
    /** Opening PPE = multiple * capacity * base price. */
    ppeMultiple: 2.5,
    depreciationRate: 0.02,
  },

  valuation: {
    ebitdaWindow: 4,
    ebitdaMultiple: 16,
    ppeFloor: 0.55,
    inventoryHaircut: 0.7,
  },

  market: {
    halfSpread: 0.02,
    /** Marginal price impact for every share beyond `freeShares`. */
    slippagePerShare: 0.005,
    freeShares: 5,
    sharesPerFirm: 100,
    controlThreshold: 51,
  },

  dividends: {
    /** Cash kept back: this many weeks of full-capacity operating costs. */
    reserveWeeks: 2,
    /** Share of excess cash paid out weekly, per policy. */
    payout: { retain: 0, standard: 0.25, maximize: 1 } as Record<DividendPolicy, number>,
  },

  accounts: {
    investor: usd(250_000),
    system: {
      households: usd(750_000),
      external: usd(12_000_000),
      government: usd(500_000),
      marketFund: usd(2_000_000),
      unionBank: usd(750_000),
      sterlingCapital: usd(750_000),
    } satisfies Record<SystemAccountId, Cents>,
  },

  rules: {
    actionsPerTurn: 3,
  },
};

export type Balance = typeof BALANCE;

export const ACCOUNT_NAMES: Record<SystemAccountId, string> = {
  households: 'Gospodarstwa domowe',
  external: 'Rynek zewnętrzny',
  government: 'Sektor publiczny',
  marketFund: 'Fundusz rynku',
  unionBank: 'Union Bank',
  sterlingCapital: 'Sterling Capital',
};

export function firmConfig(firmId: string): FirmConfig {
  const found = BALANCE.firms.find((f) => f.id === firmId);
  if (!found) throw new Error(`Unknown firm: ${firmId}`);
  return found;
}
