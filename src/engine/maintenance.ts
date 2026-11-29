/**
 * Physical upkeep. Three separate things:
 *  - book depreciation: accounting only (companies/valuation never pay it),
 *  - wear: loss of technical condition from age and use,
 *  - maintenance: real money paid to the external economy that restores condition.
 *
 * Condition is an integer in parts per million (FULL = as new).
 */
import type { Balance } from './config/balance';
import { firmConfig } from './config/world';
import { clamp, toQty } from './resources';
import type { Cents, FirmId, MaintenanceLevel, Qty } from './types';

export const FULL_CONDITION = 1_000_000;

/** Value of the infrastructure as new; also the opening book PPE. */
export function replacementValue(balance: Balance, firmId: FirmId): Cents {
  const config = firmConfig(firmId);
  return Math.round(
    balance.accounting.ppeMultiple * config.capacity * balance.sectors[config.sector].basePrice,
  );
}

/** Money needed to restore `points` (ppm) of condition. */
export function restoreCost(balance: Balance, firmId: FirmId, points: number): Cents {
  const { costFactor, sectorCost } = balance.maintenance;
  const factor = costFactor * (sectorCost[firmConfig(firmId).sector] ?? 1);
  return Math.ceil((points * factor * replacementValue(balance, firmId)) / FULL_CONDITION);
}

/** Condition lost in a week with the given output. */
export function weeklyWear(balance: Balance, firmId: FirmId, output: Qty): number {
  if (!balance.maintenance.enabled) return 0;
  const { agingWear, usageWear } = balance.maintenance;
  const nominal = toQty(firmConfig(firmId).capacity);
  return Math.round((agingWear + (usageWear * output) / nominal) * FULL_CONDITION);
}

/** Share of nominal capacity available at a condition, in ppm. */
export function capacityFactor(balance: Balance, condition: number): number {
  const m = balance.maintenance;
  if (!m.enabled) return FULL_CONDITION;
  const shortfall = Math.max(0, m.fullPerformance * FULL_CONDITION - condition);
  return Math.round(
    clamp(FULL_CONDITION - m.capacityPenalty * shortfall, m.minCapacityFactor * FULL_CONDITION, FULL_CONDITION),
  );
}

export interface MaintenanceResult {
  wear: number;
  spend: Cents;
  /** Condition after wear and repair. */
  condition: number;
  /** What keeping the condition unchanged would have cost. */
  required: Cents;
}

/** One week: wear first, then as much of the chosen level as the cash allows. */
export function maintenanceStep(
  balance: Balance,
  firmId: FirmId,
  condition: number,
  output: Qty,
  level: MaintenanceLevel,
  cash: Cents,
): MaintenanceResult {
  if (!balance.maintenance.enabled) return { wear: 0, spend: 0, condition, required: 0 };
  const wear = Math.min(condition, weeklyWear(balance, firmId, output));
  const worn = condition - wear;
  const required = restoreCost(balance, firmId, wear);
  const target = Math.min(FULL_CONDITION - worn, Math.round(wear * balance.maintenance.levels[level]));
  const full = restoreCost(balance, firmId, target);
  const spend = Math.max(0, Math.min(full, cash));
  const gained =
    full === 0 || spend === full ? target : Math.floor((target * spend) / full);
  return { wear, spend, condition: worn + gained, required };
}

/** Choice of a board without a controlling owner. */
export function autonomousLevel(
  balance: Balance,
  condition: number,
  cash: Cents,
  reserve: Cents,
): MaintenanceLevel {
  const m = balance.maintenance;
  if (cash < m.reducedWhenCashBelow * reserve) return 'reduced';
  return condition < m.intensiveBelow * FULL_CONDITION ? 'intensive' : 'standard';
}
