/**
 * CORP-01: investments, storage and imports. Costs are set as multiples of the
 * weekly effect, so payback follows from how much a plant actually produces and
 * sells; nothing here promises a return.
 */
import type { MandateType, ProjectType, SectorId } from '../types';

export interface ProjectRule {
  name: string;
  weeks: number;
  /** Expansion: share of the base capacity added. */
  expansion?: number;
}

export interface CorpConfig {
  projects: Record<ProjectType, ProjectRule>;
  /** Price of one unit of expansion share, as a multiple of the base replacement value. */
  buildCost: Record<SectorId, number>;
  /** Further expansion gets dearer: cost multiplier 1 + this * existing expansion share. */
  crowding: number;
  maxExpansion: number;
  /** Share of fixed costs and replacement value that grows with each share of new capacity. */
  expandedFixed: number;
  /** Automation: labour saved by each successive level and its cost in weeks of full-capacity saving. */
  automation: { saving: number[]; weeksOfSaving: number[]; upkeep: number };
  efficiency: { saving: number[]; weeksOfSaving: number[]; upkeep: number };
  /** Overhaul: price relative to restoring the condition by upkeep, and capacity lost while working. */
  overhaul: { priceShare: number; capacityLoss: number; availableBelow: number };
  /** Input storage in weeks of full-capacity use; cost in weeks of input purchases. */
  storage: { baseWeeks: number; weeksPerLevel: number; maxLevel: number; costWeeks: number };
  /** Share paid at the start and at completion; the rest in equal weekly instalments. */
  schedule: { start: number; end: number };
  /** Share of money tied up in projects that the valuation recognises, and for how long after completion. */
  valuation: { credit: number; fadeWeeks: number };
  /** Foreign supply of some goods: weekly units and price relative to the base price (delivery included). */
  imports: Partial<Record<SectorId, { units: number; markup: number }>>;
  boards: {
    /** Weeks between investment reviews. */
    reviewEvery: number;
    /** Longest acceptable payback per mandate. */
    maxPayback: Record<MandateType, number>;
    /** Spare cash required to start, as a share of the project cost. */
    cashCover: number;
    /** Expansion only above this recent utilisation. */
    busy: number;
  };
}

export const CORP: CorpConfig = {
  projects: {
    'expansion-s': { name: 'Mała rozbudowa (+10% mocy)', weeks: 6, expansion: 0.1 },
    'expansion-m': { name: 'Średnia rozbudowa (+20% mocy)', weeks: 10, expansion: 0.2 },
    'expansion-l': { name: 'Duża rozbudowa (+35% mocy)', weeks: 16, expansion: 0.35 },
    automation: { name: 'Automatyzacja', weeks: 8 },
    efficiency: { name: 'Efektywność zasobowa', weeks: 8 },
    overhaul: { name: 'Generalny remont', weeks: 4 },
    warehouse: { name: 'Rozbudowa magazynu', weeks: 5 },
  },
  buildCost: { energy: 4, ore: 4, logistics: 4, steel: 2.2, food: 3.5, construction: 1.6 },
  crowding: 1,
  maxExpansion: 1,
  expandedFixed: 0.7,
  automation: { saving: [0.1, 0.07, 0.04], weeksOfSaving: [30, 45, 60], upkeep: 0.03 },
  efficiency: { saving: [0.06, 0.04, 0.02], weeksOfSaving: [30, 45, 60], upkeep: 0.02 },
  overhaul: { priceShare: 0.8, capacityLoss: 0.25, availableBelow: 0.92 },
  storage: { baseWeeks: 1, weeksPerLevel: 2, maxLevel: 2, costWeeks: 3 },
  schedule: { start: 0.25, end: 0.25 },
  valuation: { credit: 0.5, fadeWeeks: 26 },
  imports: { ore: { units: 8, markup: 1.35 } },
  boards: {
    reviewEvery: 4,
    maxPayback: { growth: 70, profit: 50, safety: 40, dividends: 20 },
    cashCover: 0.7,
    busy: 0.92,
  },
};

