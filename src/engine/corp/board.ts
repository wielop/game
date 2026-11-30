/**
 * Investment reviews of a company board, used by autonomous companies and by
 * owners who delegate. The estimate is deliberately simple and uses published
 * figures only; the same numbers are shown to the player.
 */
import type { Balance } from '../config/balance';
import { worldOf } from '../config/world';
import { EQUIPMENT } from '../config/investment';
import { backlog, projectRecipe } from './supply';
import { FULL_CONDITION, capacityFactor, restoreCost, weeklyWear } from '../maintenance';
import { cashReserve } from '../dividends';
import { unitVariableCost } from '../production';
import { toQty, toUnits } from '../resources';
import type { BySector, Cents, FirmId, MandateType, PricingPolicy, ProjectType, SectorId, SourcingPolicy } from '../types';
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
    let room = now.unmet + Math.max(0, now.utilisation - 0.95) * plant.units * 2;
    if (balance.investment) {
      // Order books count only in part: projects end. Capacity others are already building counts against.
      room += orderRoom(balance, view, plant.sector) * balance.investment.backlogWeight;
      room = Math.max(0, room - plannedUnits(balance, view, plant.sector, id));
    }
    let price = margin;
    if (balance.competition) {
      // A plant that is full while asking no more than its rivals can take some of their customers,
      // at a somewhat lower price: more supply pushes it down.
      const world = worldOf(balance);
      const peers = world.firms.filter((f) => f.sector === plant.sector && f.id !== id);
      const own = view.firms[id].offer ?? view.prices[plant.sector];
      const rivals = peers.reduce((a, f) => a + toUnits(view.firms[f.id].reports.at(-1)?.sold ?? 0), 0);
      const asked = peers.reduce((a, f) => a + (view.firms[f.id].offer ?? view.prices[plant.sector]), 0) / Math.max(1, peers.length);
      if (now.utilisation > 0.9 && own <= asked) room += rivals * 0.08;
      price = margin + (own - view.prices[plant.sector]) - Math.round(0.02 * view.prices[plant.sector]);
    }
    benefit = Math.min(grown.units - plant.units, room) * Math.max(0, price) - carry;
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

/**
 * Weeks the busiest supplier of a project would need for its open investment
 * orders with the output it has to spare (at least a twentieth of capacity).
 */
export function supplierQueue(balance: Balance, view: PublicView, id: FirmId, type: ProjectType): number {
  const world = worldOf(balance);
  const books = backlog(balance, world.firmIds.map((f) => view.firms[f]));
  return Math.max(
    0,
    ...Object.keys(projectRecipe(balance, id, type)).map((supplier) => {
      const open = books[supplier as SectorId]?.open ?? 0;
      let spare = 0;
      if (supplier === EQUIPMENT) spare = toQty(balance.investment!.equipment.units);
      else {
        for (const f of world.firms.filter((x) => x.sector === supplier)) {
          const last = view.firms[f.id].reports.at(-1);
          spare += last ? Math.max(last.capacity - last.output, last.capacity / 20) : toQty(f.capacity / 10);
        }
      }
      return spare > 0 ? open / spare : 0;
    }),
  );
}

/** Weekly units open investment orders ask of a sector, beyond what its idle capacity covers. */
export function orderRoom(balance: Balance, view: PublicView, sector: SectorId): number {
  const world = worldOf(balance);
  const open = toUnits(backlog(balance, world.firmIds.map((id) => view.firms[id]))[sector]?.weekly ?? 0);
  const idle = world.firms
    .filter((f) => f.sector === sector)
    .reduce((a, f) => {
      const last = view.firms[f.id].reports.at(-1);
      return a + (last ? toUnits(last.capacity - last.output) : 0);
    }, 0);
  return Math.max(0, open - idle * 0.5);
}

/** Capacity other companies of the sector have under construction, in units per week. */
export function plannedUnits(balance: Balance, view: PublicView, sector: SectorId, except: FirmId): number {
  return worldOf(balance)
    .firms.filter((f) => f.sector === sector && f.id !== except)
    .reduce((a, f) => {
      const project = openProject(view.firms[f.id]);
      const added = project ? balance.corp!.projects[project.type].expansion : undefined;
      return a + (added ? added * f.capacity : 0);
    }, 0);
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
  /** FIN-01: the cash that project is short of. */
  gap?: Cents;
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
    // Suppliers booked far ahead: wait rather than join the queue.
    if (balance.investment && type !== 'overhaul' && supplierQueue(balance, view, id, type) > balance.investment.longestQueue) return [];
    return [estimate];
  });
  const best = candidates.sort((a, b) => a.payback! - b.payback!)[0];
  if (!best) return { saving: false };
  const excess = view.accounts[id] - cashReserve(balance, firm, view.prices) / balance.dividends.reserveWeeks;
  return excess >= rules.cashCover * best.cost
    ? { start: best, saving: false }
    : { saving: true, gap: Math.max(0, Math.round(rules.cashCover * best.cost - Math.max(0, excess))) };
}

export type MarketStyle = 'dominate' | 'expand' | 'turnaround' | 'income';

/**
 * CORP-02: how a company should price and buy, judged from its published results.
 * A price war that loses money or drains the cash is given up.
 */
export function marketStance(
  balance: Balance,
  view: PublicView,
  id: FirmId,
  style?: MarketStyle,
): { pricing: PricingPolicy; sourcing: SourcingPolicy; suppliers: Partial<BySector<FirmId>> } {
  const firm = view.firms[id];
  const recent = firm.reports.slice(-4);
  const mean = (value: (r: (typeof recent)[number]) => number) => recent.reduce((a, r) => a + value(r), 0) / Math.max(1, recent.length);
  const load = mean((r) => (r.capacity > 0 ? (r.requested ?? r.output) / r.capacity : 0));
  const losing = recent.length === 4 && mean((r) => r.ebitda) <= 0;
  const tight = view.accounts[id] < cashReserve(balance, firm, view.prices) / 2;
  const world = worldOf(balance);
  const sector = world.firm(id).sector;
  const peers = world.firms.filter((f) => f.sector === sector);
  // Share of the sector's capacity under the same owner.
  const held = firm.controller
    ? peers.filter((f) => view.firms[f.id].controller === firm.controller).reduce((a, f) => a + f.capacity, 0) /
      peers.reduce((a, f) => a + f.capacity, 0)
    : 0;
  let pricing: PricingPolicy = 'auto';
  if (losing || tight) pricing = 'auto';
  else if (style === 'dominate') pricing = held >= 0.5 ? 'margin' : load < 0.85 ? 'share' : 'auto';
  else if (style === 'expand') pricing = load < 0.88 ? 'share' : 'auto';
  else if (style === 'turnaround') pricing = load < 0.65 ? 'share' : 'margin';
  else if (style === 'income') pricing = load > 0.8 ? 'margin' : 'auto';
  else if (load < 0.6) pricing = 'share';
  else if (load > 0.97) pricing = 'margin';
  // Owners who integrate buy from their own companies when those serve the input.
  const suppliers: Partial<BySector<FirmId>> = {};
  if (firm.controller && (style === 'expand' || style === 'dominate')) {
    for (const input of Object.keys(profile(balance, firm).recipe)) {
      const own = world.firms.find((f) => f.sector === input && f.id !== id && view.firms[f.id].controller === firm.controller);
      if (own) suppliers[input as SectorId] = own.id;
    }
  }
  const sourcing: SourcingPolicy = Object.keys(suppliers).length
    ? 'preferred'
    : style === 'income' ? 'reliable' : style === 'turnaround' || style === 'dominate' || tight || losing ? 'cheapest' : 'balanced';
  return { pricing, sourcing, suppliers };
}
