/**
 * ECO-13A: the orders of investment projects. Pure functions on companies, used
 * by the turn resolver, the AI forecasts and the screens. Money moves elsewhere:
 * the solver decides what is delivered and the turn pays for it on delivery.
 */
import type { Balance } from '../config/balance';
import { EQUIPMENT, recipeKind, type InvestmentRules, type Shares, type Supplier } from '../config/investment';
import { worldOf } from '../config/world';
import type { FirmDef } from '../config/worldTypes';
import { QTY_SCALE, valueOf } from '../resources';
import type { AccountId, BySector, Cents, FirmId, FirmState, InvestmentOrder, InvestmentRequest, Project, ProjectType, Qty } from '../types';
import { profile } from './profile';
import { completeProject, isOpen, openProject } from './projects';

const rulesOf = (balance: Balance): InvestmentRules => balance.investment!;

/** What a project of this company consists of, per-mille of its quote. */
export function projectRecipe(balance: Balance, id: FirmId, type: ProjectType): Shares {
  return recipeFor(balance, worldOf(balance).firm(id), type);
}

/** The same for a company that is not in the world yet (WORLD-02: one being built). */
export function recipeFor(balance: Balance, config: Pick<FirmDef, 'sector' | 'assetFactor'>, type: ProjectType): Shares {
  const rules = rulesOf(balance);
  const kind = recipeKind(type);
  const shares: Shares = { ...(rules.sectorRecipes[config.sector]?.[kind] ?? rules.recipes[kind]) };
  const move = (from: Supplier, to: Supplier, amount: number) => {
    const moved = Math.min(amount, shares[from] ?? 0);
    if (moved <= 0) return;
    shares[from] = shares[from]! - moved;
    shares[to] = (shares[to] ?? 0) + moved;
  };
  if (type === 'expansion-l') move('construction', EQUIPMENT, rules.largeExpansionEquipment);
  if (config.assetFactor !== undefined && config.assetFactor > 1) move('steel', 'electronics', rules.modernElectronics);
  if (rules.domesticShare < 1) {
    for (const supplier of Object.keys(shares) as Supplier[]) {
      if (supplier !== EQUIPMENT) move(supplier, EQUIPMENT, Math.round(shares[supplier]! * (1 - rules.domesticShare)));
    }
  }
  return shares;
}

export const referencePrice = (balance: Balance, supplier: Supplier, prices: BySector<Cents>): Cents =>
  supplier === EQUIPMENT ? rulesOf(balance).equipment.price : prices[supplier];

/** The orders a new project places, priced at today's quotes. */
export function createOrders(balance: Balance, project: Project, prices: BySector<Cents>, recipe?: Shares): void {
  const rules = rulesOf(balance);
  const span = deliveryWeeks(balance, project);
  const shares = recipe ?? projectRecipe(balance, project.firmId, project.type);
  project.budget = Math.round(project.cost * (1 + rules.contingency));
  project.raises = 0;
  project.orders = (Object.entries(shares) as [Supplier, number][])
    .filter(([, perMille]) => perMille > 0)
    .map(([supplier, perMille]): InvestmentOrder => {
      const price = referencePrice(balance, supplier, prices);
      const value = Math.round((project.cost * perMille) / 1000);
      const lead = supplier === EQUIPMENT ? rules.equipment.lead : 1;
      return {
        id: `${project.id}/${supplier}`,
        projectId: project.id,
        buyer: project.firmId,
        supplier,
        required: Math.max(1, Math.floor((value * QTY_SCALE) / price)),
        delivered: 0,
        imported: 0,
        refPrice: price,
        maxPrice: Math.round(price * rules.priceTolerance),
        budget: Math.round(value * (1 + rules.contingency)),
        spent: 0,
        start: project.started + lead,
        due: project.started + Math.max(span, lead),
        status: 'pending',
        deliveries: [],
      };
    });
}

export const deliveryWeeks = (balance: Balance, project: Pick<Project, 'weeks'>): number =>
  Math.max(1, Math.round((project.weeks - 1) * rulesOf(balance).spread));

/** Orders are complete within a rounding remainder. */
export const isFilled = (o: Pick<InvestmentOrder, 'required' | 'delivered'>): boolean =>
  o.required - o.delivered <= Math.max(1000, Math.floor(o.required / 500));

/** Units due this week: one tranche, a little more when late; never the whole backlog. */
export function dueNow(balance: Balance, project: Project, order: InvestmentOrder): { qty: Qty; late: boolean } {
  if (isFilled(order)) return { qty: 0, late: false };
  const span = deliveryWeeks(balance, project);
  const tranche = Math.ceil(order.required / span);
  const week = project.progress + 1;
  const scheduled = Math.min(order.required, tranche * week);
  const behind = scheduled - order.delivered;
  if (behind <= 0) return { qty: 0, late: false };
  return {
    qty: Math.min(order.required - order.delivered, behind, Math.ceil(tranche * rulesOf(balance).catchUp)),
    late: behind >= tranche * (rulesOf(balance).lateWeeks + 1) || week > span + rulesOf(balance).lateWeeks,
  };
}

/** The final cost expected at today's prices. */
export function forecastCost(balance: Balance, project: Project, prices: BySector<Cents>): Cents {
  return (project.orders ?? []).reduce(
    (total, o) => total + o.spent + valueOf(Math.max(0, o.required - o.delivered), referencePrice(balance, o.supplier, prices)),
    0,
  );
}

/**
 * Requests of one week, for projects ordered before it. `investable` is the cash
 * a company may use for investments; it also never exceeds the approved budget.
 */
export function weeklyRequests(
  balance: Balance,
  firms: FirmState[],
  turn: number,
  investable: (firm: FirmState) => Cents,
): { requests: InvestmentRequest[]; budgets: Record<AccountId, Cents> } {
  const requests: InvestmentRequest[] = [];
  const budgets: Record<AccountId, Cents> = {};
  for (const firm of firms) {
    const project = openProject(firm);
    if (!project?.orders || project.held || project.started >= turn) continue;
    for (const order of project.orders) {
      if (turn < order.start) continue;
      const { qty, late } = dueNow(balance, project, order);
      if (qty <= 0) continue;
      requests.push({ order: order.id, buyer: firm.id, supplier: order.supplier, qty, late, maxPrice: order.maxPrice });
    }
    budgets[firm.id] = Math.max(0, Math.min(investable(firm), project.budget! - project.paid));
  }
  return { requests, budgets };
}

export interface Delivery {
  order: string;
  /** Domestic producer, or `external`. */
  from: AccountId;
  qty: Qty;
  amount: Cents;
}

export type ProjectOutcome = 'started' | 'paid' | 'paused' | 'delayed' | 'overrun' | 'completed' | 'raised';

export interface SupplyStep {
  project: Project;
  event: ProjectOutcome;
  amount: Cents;
}

/**
 * Books the week's deliveries of one company, moves the schedule on and finishes
 * the project once everything has arrived and the time has passed.
 */
export function settleSupply(
  balance: Balance,
  firm: FirmState,
  deliveries: Delivery[],
  requests: InvestmentRequest[],
  available: Cents,
  prices: BySector<Cents>,
  turn: number,
): SupplyStep[] {
  const project = openProject(firm);
  if (!project?.orders || project.held || project.started >= turn) return [];
  const steps: SupplyStep[] = [];
  let paid = 0;
  const opening = project.paid === 0;
  const lateBefore = project.delay === 'supply';
  let short = false;
  for (const order of project.orders) {
    const mine = deliveries.filter((d) => d.order === order.id);
    for (const d of mine) {
      order.delivered = Math.min(order.required, order.delivered + d.qty);
      order.spent += d.amount;
      if (d.from === 'external') order.imported += d.qty;
      paid += d.amount;
      order.deliveries.push({ turn, from: d.from, qty: d.qty, amount: d.amount });
    }
    order.deliveries = order.deliveries.slice(-8);
    const asked = requests.find((r) => r.order === order.id);
    const got = mine.reduce((a, d) => a + d.qty, 0);
    const missing = asked !== undefined && got < asked.qty * 0.95;
    if (isFilled(order)) {
      order.status = 'filled';
      delete order.delay;
    } else if (asked && (missing || asked.late)) {
      order.status = asked.late ? 'delayed' : order.delivered > 0 ? 'partial' : 'pending';
      order.delay = prices[order.supplier] > order.maxPrice ? 'price' : 'supply';
      if (asked.late) short = true;
    } else {
      order.status = order.delivered > 0 ? 'partial' : 'pending';
      delete order.delay;
    }
  }
  project.paid += paid;
  firm.corp!.capex += paid;
  firm.corp!.inProgress += paid;

  // The schedule runs unless nothing at all can be bought for lack of money.
  const left = project.budget! - project.paid;
  const remaining = forecastCost(balance, project, prices) - project.paid;
  const broke = requests.some((r) => r.buyer === firm.id) && paid === 0;
  const noBudget = remaining > left && left < Math.round(project.cost / Math.max(1, deliveryWeeks(balance, project)));
  const noCash = broke && available < Math.round(project.cost / Math.max(1, deliveryWeeks(balance, project)) / 4);
  const before = project.delay;
  if (noBudget) project.delay = 'budget';
  else if (noCash) project.delay = 'cash';
  else if (short) project.delay = 'supply';
  else delete project.delay;
  const blocked = project.delay === 'budget' || project.delay === 'cash';
  if (!blocked && turn >= project.orders.reduce((a, o) => Math.min(a, o.start), Number.MAX_SAFE_INTEGER)) {
    project.progress = Math.min(project.weeks, project.progress + 1);
  }
  project.status = blocked ? 'paused' : 'active';
  const overrun = remaining > left;
  if (overrun && !project.overrun) steps.push({ project, event: 'overrun', amount: remaining - left });
  project.overrun = overrun;

  if (project.progress >= project.weeks && project.orders.every(isFilled)) {
    completeProject(balance, firm, project, turn);
    delete project.delay;
    steps.push({ project, event: 'completed', amount: paid });
  } else if (blocked && before !== project.delay) {
    steps.push({ project, event: 'paused', amount: 0 });
  } else if (project.delay === 'supply' && !lateBefore) {
    steps.push({ project, event: 'delayed', amount: 0 });
  } else if (opening && paid > 0) {
    steps.push({ project, event: 'started', amount: paid });
  } else if (paid > 0) {
    steps.push({ project, event: 'paid', amount: paid });
  }
  return steps;
}

/** One more approval of money above the quote. */
export function raiseBudget(balance: Balance, project: Project): boolean {
  const rules = rulesOf(balance);
  if (project.budget === undefined || (project.raises ?? 0) >= rules.maxRaises) return false;
  project.budget += Math.round(project.cost * rules.raiseStep);
  project.raises = (project.raises ?? 0) + 1;
  return true;
}

/**
 * Cancelling a project with orders: delivered inputs the company itself uses go
 * partly back into stock, everything else is written off. Returns the loss.
 */
export function cancelSupply(balance: Balance, firm: FirmState, project: Project, turn: number): Cents {
  const rules = rulesOf(balance);
  const recipe = profile(balance, firm).recipe;
  let recovered = 0;
  for (const order of project.orders!) {
    const sector = order.supplier;
    if (sector !== EQUIPMENT && balance.sectors[sector].storable && recipe[sector] && order.delivered > 0) {
      const qty = Math.floor(order.delivered * rules.salvage);
      const cost = Math.floor(order.spent * rules.salvage);
      if (qty > 0) {
        const held = firm.inventory[sector] ?? { qty: 0, cost: 0 };
        firm.inventory[sector] = { qty: held.qty + qty, cost: held.cost + cost };
        recovered += cost;
      }
    }
    if (order.status !== 'filled') order.status = 'cancelled';
  }
  firm.corp!.inProgress -= project.paid;
  project.status = 'cancelled';
  project.closed = turn;
  delete project.delay;
  return project.paid - recovered;
}

/** Open demand of investment projects per supplier: the order books of the economy. */
export interface Backlog {
  /** Units still to deliver. */
  open: Qty;
  /** Units the schedules ask for in the coming week. */
  weekly: Qty;
  projects: number;
}

export function backlog(balance: Balance, firms: Iterable<Pick<FirmState, 'corp'>>): Partial<Record<Supplier, Backlog>> {
  const result: Partial<Record<Supplier, Backlog>> = {};
  for (const firm of firms) {
    for (const project of firm.corp?.projects ?? []) {
      if (!isOpen(project) || !project.orders) continue;
      for (const order of project.orders) {
        if (isFilled(order)) continue;
        const entry = (result[order.supplier] ??= { open: 0, weekly: 0, projects: 0 });
        entry.open += order.required - order.delivered;
        entry.weekly += project.held ? 0 : dueNow(balance, project, order).qty;
        entry.projects += 1;
      }
    }
  }
  return result;
}

/** A copy of a company that a forecast may advance without touching the original. */
export function copyProjects(firm: FirmState): FirmState {
  if (!firm.corp) return firm;
  return {
    ...firm,
    corp: {
      ...firm.corp,
      projects: firm.corp.projects.map((p) =>
        p.orders ? { ...p, orders: p.orders.map((o) => ({ ...o, deliveries: [] })) } : { ...p },
      ),
    },
  };
}

/** The three kinds of progress; none of them implies another. */
export function progressOf(project: Project): { money: number; goods: number; time: number } {
  const value = (qty: Qty, price: Cents) => (qty / QTY_SCALE) * price;
  const orders = project.orders ?? [];
  const needed = orders.reduce((a, o) => a + value(o.required, o.refPrice), 0);
  const arrived = orders.reduce((a, o) => a + value(Math.min(o.delivered, o.required), o.refPrice), 0);
  return {
    money: project.paid / Math.max(1, project.budget ?? project.cost),
    goods: needed > 0 ? arrived / needed : 0,
    time: project.progress / Math.max(1, project.weeks),
  };
}
