/**
 * BAL-01 (game 0.1.1). Rationale, experiments and measured effects:
 * docs/BALANCE_01.md. Frozen once published; derive a new version to change it.
 */
import { CLASSIC, deriveBalance } from './balance';

export const BAL01 = deriveBalance(CLASSIC, 'bal01', 'BAL-01', {
  // Firms priced at 50 weeks of earnings instead of 16.
  valuation: { ebitdaMultiple: 50, floorBasis: 'replacement' },
  maintenance: {
    enabled: true,
    agingWear: 0.004,
    usageWear: 0.012,
    costFactor: 1,
    // Upkeep takes roughly 40% of the opening operating margin in energy and
    // logistics and 30-35% elsewhere, so no sector is structurally loss-making.
    sectorCost: { energy: 4, ore: 1.2, logistics: 3, steel: 0.7, food: 1.8, construction: 0.6 },
    capacityPenalty: 3,
    // A worn plant keeps half of its capacity. Lower floors let one neglected
    // supplier starve the whole economy for good (see docs/BALANCE_01.md).
    minCapacityFactor: 0.5,
  },
  // Book value stops at 40% of replacement: maintained assets do not vanish.
  accounting: { residualShare: 0.4 },
  // A career has no end, so idle money has to return to the economy that pays for demand.
  circulation: {
    enabled: true,
    households: { above: 750_000_00, rate: 1 },
    marketFund: { above: 3_000_000_00, rate: 1 },
    investors: { above: 1_000_000_00, rate: 0.05 },
    firms: { aboveReserves: 5, rate: 0.05 },
  },
  // Without bankruptcy (M2) a firm that spent its last cent on overheads stayed dead.
  rules: { protectWorkingCapital: true },
  // AI calibration: returns are about a third of the classic ones, patience longer.
  ai: { returnScale: 0.064, extraHorizon: 4 },
});
