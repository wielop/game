/**
 * Investments of a company: what is possible, what it costs, the payment
 * schedule and what completion changes. Money only moves through the turn.
 */
import type { Balance } from '../config/balance';
import { cashReserve } from '../dividends';
import { FULL_CONDITION, restoreCost } from '../maintenance';
import type {
  BySector,
  Cents,
  FirmState,
  FirmUpgrades,
  InvestorId,
  Project,
  ProjectType,
  SectorId,
} from '../types';
import { profile } from './profile';

export const PROJECT_TYPES: ProjectType[] = [
  'expansion-s',
  'expansion-m',
  'expansion-l',
  'automation',
  'efficiency',
  'overhaul',
  'warehouse',
];

export const emptyUpgrades = (): FirmUpgrades => ({
  expansion: 0,
  automation: 0,
  efficiency: 0,
  warehouse: 0,
  capex: 0,
  inProgress: 0,
  projects: [],
});

export const isOpen = (p: Project): boolean => p.status !== 'completed' && p.status !== 'cancelled';

export const openProject = (firm: Pick<FirmState, 'corp'>): Project | undefined => firm.corp?.projects.find(isOpen);

/** Money still to be paid on open projects: not free for dividends. */
export const committedCapex = (firm: Pick<FirmState, 'corp'>): Cents =>
  (firm.corp?.projects ?? []).filter(isOpen).reduce((a, p) => a + stillToPay(p), 0);

/** Expected remaining cost of one project, within what has been approved. */
export function stillToPay(p: Project): Cents {
  if (!p.orders) return p.cost - p.paid;
  const left = p.orders.reduce((a, o) => a + Math.floor((Math.max(0, o.required - o.delivered) * o.refPrice) / 1_000_000), 0);
  return Math.max(0, Math.min(left, p.budget! - p.paid));
}

type Plant = Pick<FirmState, 'id' | 'corp' | 'condition'>;

/** Why a project cannot be ordered now, or its price. */
export function quoteProject(
  balance: Balance,
  firm: Plant,
  type: ProjectType,
): { cost: Cents; weeks: number } | { reason: string } {
  const rules = balance.corp;
  if (!rules) return { reason: 'Ta kariera nie ma inwestycji.' };
  if (openProject(firm)) return { reason: 'Spółka realizuje już projekt.' };
  const rule = rules.projects[type];
  const plant = profile(balance, firm);
  const upgrades = firm.corp ?? emptyUpgrades();
  const inputs = Object.entries(plant.recipe) as [SectorId, number][];
  const price = (s: SectorId) => balance.sectors[s].basePrice;
  let cost = 0;
  if (rule.expansion !== undefined) {
    const existing = upgrades.expansion / 1000;
    if (existing + rule.expansion > rules.maxExpansion + 1e-9) {
      return { reason: `Rozbudowa łącznie najwyżej o ${rules.maxExpansion * 100}%.` };
    }
    const base = profile(balance, firm.id).replacement;
    cost = base * rule.expansion * rules.buildCost[plant.sector] * (1 + rules.crowding * existing);
  } else if (type === 'automation' || type === 'efficiency') {
    const level = upgrades[type];
    const { saving, weeksOfSaving } = rules[type];
    if (level >= saving.length) return { reason: 'Osiągnięto granicę technologiczną.' };
    const weekly =
      type === 'automation'
        ? plant.wage * plant.units
        : inputs.reduce((a, [s, perMille]) => a + (perMille / 1000) * price(s) * plant.units, 0);
    if (weekly <= 0) return { reason: 'Spółka nie zużywa zasobów, które można oszczędzać.' };
    cost = weekly * saving[level] * weeksOfSaving[level];
  } else if (type === 'overhaul') {
    if (firm.condition >= rules.overhaul.availableBelow * FULL_CONDITION) {
      return { reason: `Remont ma sens poniżej ${Math.round(rules.overhaul.availableBelow * 100)}% stanu technicznego.` };
    }
    cost = restoreCost(balance, firm, FULL_CONDITION - firm.condition) * rules.overhaul.priceShare;
  } else {
    const storable = inputs.filter(([s]) => balance.sectors[s].storable);
    if (storable.length === 0) return { reason: 'Spółka nie zużywa surowców, które można magazynować.' };
    if (upgrades.warehouse >= rules.storage.maxLevel) return { reason: 'Magazyn ma już maksymalną wielkość.' };
    cost = storable.reduce((a, [s, perMille]) => a + (perMille / 1000) * price(s) * plant.units, 0) * rules.storage.costWeeks;
  }
  return { cost: Math.max(100, Math.round(cost)), weeks: rule.weeks };
}

export function createProject(
  firm: FirmState,
  type: ProjectType,
  quote: { cost: Cents; weeks: number },
  turn: number,
  orderedBy: InvestorId | 'board',
): Project {
  firm.corp ??= emptyUpgrades();
  const project: Project = {
    id: `P${turn}-${firm.id}-${type}`,
    firmId: firm.id,
    type,
    status: 'planned',
    started: turn,
    weeks: quote.weeks,
    progress: 0,
    cost: quote.cost,
    paid: 0,
    held: false,
    orderedBy,
  };
  firm.corp.projects.push(project);
  return project;
}

/** Total that must have been paid once `done` weeks of work are finished. */
export function dueAfter(balance: Balance, project: Pick<Project, 'cost' | 'weeks'>, done: number): Cents {
  const { start, end } = balance.corp!.schedule;
  if (done >= project.weeks) return project.cost;
  return Math.round(project.cost * (start + ((1 - start - end) * done) / project.weeks));
}

/** The next payment of a project: the opening share, then week by week. */
export function nextInstalment(balance: Balance, project: Project): Cents {
  const done = project.paid === 0 ? 0 : project.progress + 1;
  return dueAfter(balance, project, done) - project.paid;
}

/** Cash a project may use: what is left above one full week of running costs and open bills. */
export function investableCash(balance: Balance, firm: FirmState, cash: Cents, prices: BySector<Cents>): Cents {
  const keep = cashReserve(balance, firm, prices) / balance.dividends.reserveWeeks;
  return Math.max(0, Math.floor(cash - keep - (firm.repairDue ?? 0) - firm.arrears));
}

export type ProjectEvent = 'started' | 'paid' | 'paused' | 'completed' | 'cancelled' | 'held' | 'resumed' | 'delayed' | 'overrun' | 'raised';

export interface Step {
  project: Project;
  event: ProjectEvent;
  amount: Cents;
}

/**
 * One week of the open project: pays what is due if the company can afford it,
 * otherwise waits. The caller books `amount` in the ledger.
 */
export function advanceProject(balance: Balance, firm: FirmState, available: Cents, turn: number): Step | undefined {
  const project = openProject(firm);
  // Projects with orders are paid on delivery (see `supply.ts`).
  if (!project || project.held || project.orders) return undefined;
  const amount = nextInstalment(balance, project);
  if (amount > available) {
    const first = project.status !== 'paused';
    project.status = 'paused';
    return first ? { project, event: 'paused', amount: 0 } : undefined;
  }
  const opening = project.paid === 0;
  if (!opening) project.progress += 1;
  project.paid += amount;
  firm.corp!.capex += amount;
  firm.corp!.inProgress += amount;
  project.status = 'active';
  if (project.progress >= project.weeks) {
    completeProject(balance, firm, project, turn);
    return { project, event: 'completed', amount };
  }
  return { project, event: opening ? 'started' : 'paid', amount };
}

/** Finished work goes into service and starts to depreciate. */
export function completeProject(balance: Balance, firm: FirmState, project: Project, turn: number): void {
  const upgrades = firm.corp!;
  const rule = balance.corp!.projects[project.type];
  upgrades.inProgress -= project.paid;
  firm.ppe += project.paid;
  project.status = 'completed';
  project.closed = turn;
  if (rule.expansion !== undefined) upgrades.expansion += Math.round(rule.expansion * 1000);
  else if (project.type === 'overhaul') firm.condition = FULL_CONDITION;
  else if (project.type === 'automation' || project.type === 'efficiency' || project.type === 'warehouse') {
    upgrades[project.type] += 1;
  }
}

/** Cancelling writes the money already spent off; nothing is refunded. */
export function cancelProject(firm: FirmState, project: Project, turn: number): Cents {
  const lost = project.paid;
  firm.corp!.inProgress -= lost;
  project.status = 'cancelled';
  project.closed = turn;
  return lost;
}

/** Share of capacity available while an overhaul is under way. */
export function worksFactor(balance: Balance, firm: Pick<FirmState, 'corp'>): number {
  const project = openProject(firm);
  return project?.type === 'overhaul' && project.status === 'active' ? 1 - balance.corp!.overhaul.capacityLoss : 1;
}
