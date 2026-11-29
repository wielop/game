/**
 * Investment reviews of a company board, used by autonomous companies and by
 * owners who delegate. The estimate is deliberately simple and uses published
 * figures only; the same numbers are shown to the player.
 */
import type { Balance } from '../config/balance';
import { FULL_CONDITION, capacityFactor, restoreCost, weeklyWear } from '../maintenance';
import { cashReserve } from '../dividends';
import { unitVariableCost } from '../production';
import { toQty, toUnits } from '../resources';
import type { Cents, FirmId, MandateType, ProjectType, SectorId } from '../types';
import type { PublicView } from '../view';
import { profile } from './profile';
import { emptyUpgrades, openProject, PROJECT_TYPES, quoteProject } from './projects';

export interface Estimate {
  type: ProjectType;
  cost: Cents;
  weeks: number;
  /** Expected extra operating result per week; may be negative. */
  benefit: Cents;
  /** Weeks of benefit that repay the cost; undefined when it never does. */
  payback?: number;
}

interface Recent {
  utilisation: number;
  output: number;
  /** Unmet orders of the sector in units per week. */
  unmet: number;
  /** Weeks of the last eight in which inputs limited production. */
  starved: number;
}

export function recentFigures(balance: Balance, view: PublicView, id: FirmId): Recent {
  const reports = view.firms[id].reports.slice(-8);
  const plant = profile(balance, view.firms[id]);
  const n = Math.max(1, reports.length);
  const sector = view.sectorReports.slice(-8);
  const unmet =
    sector.reduce((a, week) => {
      const flow = week[plant.sector];
      return a + Math.max(0, flow.desired - flow.delivered - (flow.imported ?? 0));
    }, 0) / Math.max(1, sector.length);
  return {
    utilisation: reports.reduce((a, r) => a + (r.capacity > 0 ? r.output / r.capacity : 0), 0) / n,
    output: reports.length ? toUnits(reports.reduce((a, r) => a + r.output, 0) / n) : plant.units * 0.85,
    unmet: toUnits(unmet),
    starved: reports.filter((r) => r.limiting in balance.sectors).length,
  };
}

/** What a project would add per week at today's prices and the recent level of business. */
export function estimateProject(
  balance: Balance,
  view: PublicView,
  id: FirmId,
  type: ProjectType,
): Estimate | { type: ProjectType; reason: string } {
  const firm = view.firms[id];
  const quote = quoteProject(balance, firm, type);
  if ('reason' in quote) return { type, reason: quote.reason };
  const plant = profile(balance, firm);
  const rules = balance.corp!;
  const upgrades = firm.corp ?? emptyUpgrades();
  const now = recentFigures(balance, view, id);
  const after = { ...upgrades };
  const rule = rules.projects[type];
  if (rule.expansion !== undefined) after.expansion += Math.round(rule.expansion * 1000);
  else if (type === 'automation' || type === 'efficiency' || type === 'warehouse') after[type] += 1;
  const grown = profile(balance, { id, corp: after });
  const margin = view.prices[plant.sector] - unitVariableCost(balance, plant.sector, view.prices, 1, plant);
  const upkeep = (ref: { id: FirmId; corp: typeof after }) =>
    restoreCost(balance, ref, weeklyWear(balance, ref, toQty(now.output)));
  const carry = grown.fixedCost - plant.fixedCost + upkeep({ id, corp: after }) - upkeep({ id, corp: upgrades });
  let benefit = 0;
  if (rule.expansion !== undefined) {
    // Only orders that nobody serves today, or a plant already running flat out.
    const room = now.unmet + Math.max(0, now.utilisation - 0.95) * plant.units * 2;
    benefit = Math.min(grown.units - plant.units, room) * Math.max(0, margin) - carry;
  } else if (type === 'automation') {
    benefit = (plant.wage - grown.wage) * now.output - carry;
  } else if (type === 'efficiency') {
    const saved = (Object.entries(plant.recipe) as [SectorId, number][]).reduce(
      (a, [s, perMille]) => a + ((perMille - (grown.recipe[s] ?? 0)) / 1000) * view.prices[s],
      0,
    );
    benefit = saved * now.output - carry;
  } else if (type === 'overhaul') {
    const lost = 1 - capacityFactor(balance, firm.condition) / FULL_CONDITION;
    benefit =
      lost * plant.units * now.utilisation * Math.max(0, margin) +
      // The cheaper price against restoring the same condition through upkeep.
      (restoreCost(balance, firm, FULL_CONDITION - firm.condition) - quote.cost) / 26;
  } else {
    benefit = (now.starved / 8) * 0.25 * now.output * Math.max(0, margin) - carry;
  }
  benefit = Math.round(benefit);
  return {
    type,
    cost: quote.cost,
    weeks: quote.weeks,
    benefit,
    payback: benefit > 0 ? Math.ceil(quote.cost / benefit) : undefined,
  };
}

const MANDATE_PROJECTS: Record<MandateType, ProjectType[]> = {
  growth: ['expansion-s', 'expansion-m', 'expansion-l', 'automation', 'efficiency', 'overhaul'],
  profit: ['automation', 'efficiency', 'expansion-s', 'overhaul'],
  safety: ['overhaul', 'warehouse', 'automation'],
  dividends: ['overhaul'],
};

/** Strategy a board without an owner follows. */
export function autonomousMandate(balance: Balance, view: PublicView, id: FirmId): MandateType {
  const now = recentFigures(balance, view, id);
  if (view.firms[id].condition < 0.85 * FULL_CONDITION || now.starved >= 3) return 'safety';
  return now.unmet > 0.05 * profile(balance, view.firms[id]).units ? 'growth' : 'profit';
}

export interface BoardPlan {
  start?: Estimate;
  /** A worthwhile project the company cannot pay for yet. */
  saving: boolean;
}

export function planBoard(balance: Balance, view: PublicView, id: FirmId, mandate: MandateType): BoardPlan {
  const firm = view.firms[id];
  if (openProject(firm) || (firm.repairDue ?? 0) > 0 || firm.arrears > 0) return { saving: false };
  const rules = balance.corp!.boards;
  const now = recentFigures(balance, view, id);
  const downturn = view.economy?.phase === 'recession' || view.economy?.phase === 'slowdown';
  const candidates = PROJECT_TYPES.filter((type) => MANDATE_PROJECTS[mandate].includes(type)).flatMap((type) => {
    const expansion = balance.corp!.projects[type].expansion !== undefined;
    // No expansion into a downturn, an idle plant or while the owner holds output back.
    if (expansion && (downturn || firm.policy.outputLimitPct < 100 || now.utilisation < rules.busy)) return [];
    if (type === 'overhaul' && firm.condition > 0.85 * FULL_CONDITION) return [];
    const estimate = estimateProject(balance, view, id, type);
    if ('reason' in estimate || estimate.payback === undefined || estimate.payback > rules.maxPayback[mandate]) return [];
    return [estimate];
  });
  const best = candidates.sort((a, b) => a.payback! - b.payback!)[0];
  if (!best) return { saving: false };
  const excess = view.accounts[id] - cashReserve(balance, firm, view.prices) / balance.dividends.reserveWeeks;
  return excess >= rules.cashCover * best.cost ? { start: best, saving: false } : { saving: true };
}
