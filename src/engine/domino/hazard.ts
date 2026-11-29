/**
 * Failure risk of a plant. The inputs are public (reports, condition, announced
 * failures), so the engine, the rivals and the player's screens use one formula.
 */
import type { Balance } from '../config/balance';
import type { FailureRule } from '../config/dynamics';
import { worldOf } from '../config/world';
import { profile } from '../corp/profile';
import { FULL_CONDITION, restoreCost, weeklyWear } from '../maintenance';
import { clamp, toQty } from '../resources';
import type { FirmState, SectorId } from '../types';

export interface HazardInputs {
  /** 0..1 */
  condition: number;
  /** Output relative to nominal capacity, 0..1. */
  utilisation: number;
  /** Upkeep paid relative to upkeep required over the last 12 weeks. */
  upkeepRatio: number;
  /** Failures in the last year. */
  recentFailures: number;
}

export function hazard(rule: FailureRule, sector: SectorId, inputs: HazardInputs): number {
  const worn = Math.max(0, 1 - inputs.condition) * 10;
  const upkeep =
    inputs.upkeepRatio < rule.neglectBelow
      ? rule.neglectFactor
      : inputs.upkeepRatio > rule.careAbove
        ? rule.careFactor
        : 1;
  const weekly =
    rule.base *
    rule.sector[sector] *
    (1 + rule.linear * worn + rule.square * worn * worn) *
    (rule.idle + rule.perUse * clamp(inputs.utilisation, 0, 1)) *
    upkeep *
    (1 + rule.perFailure * Math.min(3, inputs.recentFailures));
  return Math.min(rule.maxHazard, weekly);
}

export function hazardInputs(
  balance: Balance,
  firm: Pick<FirmState, 'id' | 'condition' | 'reports' | 'failures' | 'corp'>,
  week: number,
): HazardInputs {
  const nominal = toQty(profile(balance, firm).units);
  const recent = firm.reports.slice(-12);
  let paid = 0;
  let required = 0;
  for (const r of recent) {
    paid += r.maintenance;
    required += restoreCost(balance, firm, weeklyWear(balance, firm, r.output));
  }
  const last = recent[recent.length - 1];
  return {
    condition: firm.condition / FULL_CONDITION,
    utilisation: last ? last.output / nominal : 0.85,
    upkeepRatio: required > 0 ? paid / required : 1,
    recentFailures: (firm.failures ?? []).filter((w) => w > week - 52).length,
  };
}

/** Weekly chance of a failure being set in motion, including the configured scale. */
export function failureHazard(
  balance: Balance,
  firm: Pick<FirmState, 'id' | 'condition' | 'reports' | 'failures' | 'corp'>,
  week: number,
): number {
  const dynamics = balance.dynamics;
  if (!dynamics) return 0;
  const sector = worldOf(balance).firm(firm.id).sector;
  return Math.min(
    dynamics.failure.maxHazard,
    dynamics.hazardScale * hazard(dynamics.failure, sector, hazardInputs(balance, firm, week)),
  );
}

export const chanceWithin = (weekly: number, weeks: number): number => {
  let none = 1;
  for (let i = 0; i < weeks; i++) none *= 1 - weekly;
  return 1 - none;
};
