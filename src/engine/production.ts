/**
 * Pure physical solver for one week: who plans, buys, produces and pays what.
 * It mutates nothing, so the turn resolver, the AI forecasts and the player's
 * "what if" tool all use exactly the same economics.
 *
 * Two passes:
 *  1. Demand pass (downstream -> upstream): each sector's plan follows from the
 *     orders it receives, its capacity and the cash of its firms.
 *  2. Supply pass (upstream -> downstream): output is limited by inputs actually
 *     delivered; shortages are shared proportionally, households first for
 *     essential goods.
 */
import { productionOrder } from './world/graph';
import type { Balance } from './config/balance';
import { worldOf } from './config/world';
import type { FinalDemand } from './demand';
import {
  allocateProportional,
  costOf,
  inputNeeded,
  outputFrom,
  sum,
  toQty,
  valueOf,
  waterFill,
} from './resources';
import {
  type AccountId,
  type BySector,
  type Cents,
  type FirmId,
  type LimitingFactor,
  type Qty,
  type SectorId,
} from './types';

export interface FirmInput {
  id: FirmId;
  sector: SectorId;
  /** Usable capacity this week (after outages and owner limits). */
  capacity: Qty;
  cash: Cents;
  arrears: Cents;
  stock: Partial<BySector<Qty>>;
  /** Holding cost of the stock carried into this week. */
  storageDue: Cents;
  /** Multiplier of the labour cost (events); 1 when absent. */
  wageFactor?: number;
  /** Cash set aside this week for a repair bill, ahead of overheads. */
  reserved?: Cents;
  /** The company's own wage, recipe and fixed costs; the sector's when absent. */
  tech?: Technology;
  /** Storable inputs to buy beyond this week's needs, if cash and supply allow. */
  restock?: Partial<BySector<Qty>>;
}

export interface Technology {
  wage: Cents;
  recipe: Partial<BySector<number>>;
  fixedCost: Cents;
}

export interface MarketSnapshot {
  balance: Balance;
  /** Last week's orders per sector: what make-to-stock producers plan against. */
  expected?: Partial<BySector<Qty>>;
  prices: BySector<Cents>;
  firms: FirmInput[];
  demand: FinalDemand;
  householdCash: Cents;
  externalCash: Cents;
  storageEnabled: boolean;
}

export interface FirmPlan {
  planned: Qty;
  output: Qty;
  limiting: LimitingFactor;
  orders: Partial<BySector<Qty>>;
  received: Partial<BySector<Qty>>;
  /** Inputs used up in production. */
  consumed: Partial<BySector<Qty>>;
  /** Perishable inputs delivered but unusable. */
  wasted: Partial<BySector<Qty>>;
  /** Output sold from this week's production and from stock. */
  sold: Qty;
  wages: Cents;
  arrearsPaid: Cents;
  fixedPaid: Cents;
  fixedUnpaid: Cents;
  storagePaid: Cents;
  storageUnpaid: Cents;
}

export interface GoodsFlow {
  buyer: AccountId;
  seller: FirmId;
  sector: SectorId;
  qty: Qty;
  amount: Cents;
}

export interface SectorFlow {
  desired: Qty;
  produced: Qty;
  delivered: Qty;
  offered: Qty;
  imported?: Qty;
  importPrice?: Cents;
}

export interface Solution {
  firms: Record<FirmId, FirmPlan>;
  flows: GoodsFlow[];
  sectors: BySector<SectorFlow>;
}

const recipeEntries = (balance: Balance, sector: SectorId, tech?: Technology): [SectorId, number][] =>
  Object.entries(tech?.recipe ?? balance.sectors[sector].recipe) as [SectorId, number][];

/** Labour cost per unit of output, after any event. */
export function wageOf(balance: Balance, sector: SectorId, wageFactor = 1, tech?: Technology): Cents {
  const wage = tech?.wage ?? balance.sectors[sector].wage;
  return wageFactor === 1 ? wage : Math.round(wage * wageFactor);
}

export function unitVariableCost(
  balance: Balance,
  sector: SectorId,
  prices: BySector<Cents>,
  wageFactor = 1,
  tech?: Technology,
): Cents {
  return recipeEntries(balance, sector, tech).reduce(
    (total, [input, perMille]) => total + Math.ceil((prices[input] * perMille) / 1000),
    wageOf(balance, sector, wageFactor, tech),
  );
}

/** Inputs and wages of one week at the given output, without using stock. */
export function workingCapital(
  balance: Balance,
  sector: SectorId,
  output: Qty,
  prices: BySector<Cents>,
  wageFactor = 1,
  tech?: Technology,
): Cents {
  return costOf(output, unitVariableCost(balance, sector, prices, wageFactor, tech));
}

/** Cash needed to buy missing inputs and pay wages for `output`. */
function cashNeeded(balance: Balance, firm: FirmInput, output: Qty, prices: BySector<Cents>): Cents {
  let total = costOf(output, wageOf(balance, firm.sector, firm.wageFactor, firm.tech));
  for (const [input, perMille] of recipeEntries(balance, firm.sector, firm.tech)) {
    const buy = Math.max(0, inputNeeded(output, perMille) - (firm.stock[input] ?? 0));
    total += costOf(buy, prices[input]);
  }
  return total;
}

function affordableOutput(
  balance: Balance,
  firm: FirmInput,
  cash: Cents,
  limit: Qty,
  prices: BySector<Cents>,
): Qty {
  if (cashNeeded(balance, firm, limit, prices) <= cash) return limit;
  let low = 0;
  let high = limit;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (cashNeeded(balance, firm, mid, prices) <= cash) low = mid;
    else high = mid - 1;
  }
  return low;
}

function affordableDemand(
  demand: Partial<BySector<Qty>>,
  cash: Cents,
  prices: BySector<Cents>,
): Partial<BySector<Qty>> {
  // Rounded up: payments are rounded per seller and must never exceed the cash.
  const sectors = Object.keys(prices);
  const cost = sectors.reduce((total, s) => total + costOf(demand[s] ?? 0, prices[s]), 0);
  if (cost <= cash) return demand;
  const result: Partial<BySector<Qty>> = {};
  for (const s of sectors) {
    const qty = demand[s];
    if (qty) result[s] = Math.floor((qty * cash) / cost);
  }
  return result;
}

export function solveProduction(snapshot: MarketSnapshot): Solution {
  const { balance, prices, firms } = snapshot;
  const households = affordableDemand(snapshot.demand.households, snapshot.householdCash, prices);
  const external = affordableDemand(snapshot.demand.external, snapshot.externalCash, prices);

  const plans: Record<FirmId, FirmPlan> = {};
  const limits: Record<FirmId, { qty: Qty; reason: LimitingFactor }> = {};

  // Obligations come before production.
  for (const firm of firms) {
    const fixedCost = firm.tech?.fixedCost ?? balance.sectors[firm.sector].fixedCost;
    const keep = workingCapital(balance, firm.sector, firm.capacity, prices, firm.wageFactor, firm.tech);
    const free = Math.max(0, firm.cash - keep - (firm.reserved ?? 0));
    const forBills = balance.rules.protectWorkingCapital ? free : firm.cash;
    const arrearsPaid = Math.min(forBills, firm.arrears);
    const fixedPaid = Math.min(forBills - arrearsPaid, fixedCost);
    const storagePaid = Math.min(forBills - arrearsPaid - fixedPaid, firm.storageDue);
    const cashLeft = firm.cash - arrearsPaid - fixedPaid - storagePaid;

    const profitable =
      prices[firm.sector] > unitVariableCost(balance, firm.sector, prices, firm.wageFactor, firm.tech);
    const affordable = profitable ? affordableOutput(balance, firm, cashLeft, firm.capacity, prices) : 0;
    limits[firm.id] = {
      qty: affordable,
      reason: !profitable ? 'margin' : affordable < firm.capacity ? 'cash' : 'capacity',
    };
    plans[firm.id] = {
      planned: 0,
      output: 0,
      limiting: 'demand',
      orders: {},
      received: {},
      consumed: {},
      wasted: {},
      sold: 0,
      wages: 0,
      arrearsPaid,
      fixedPaid,
      fixedUnpaid: fixedCost - fixedPaid,
      storagePaid,
      storageUnpaid: firm.storageDue - storagePaid,
    };
  }

  const sectors = {} as BySector<SectorFlow>;
  const order = productionOrder(balance);
  const essentials = new Set(worldOf(balance).sectors.filter((s) => s.essential).map((s) => s.id));
  /** Top-ups of input stock, paid only from cash left after this week's plan. */
  const restock: Record<FirmId, Partial<BySector<Qty>>> = {};

  // Pass 1: derive demand from final targets and recipes.
  for (const sector of [...order].reverse()) {
    const producers = firms.filter((f) => f.sector === sector);
    const desired =
      (households[sector] ?? 0) +
      (external[sector] ?? 0) +
      sum(firms.map((f) => (plans[f.id].orders[sector] ?? 0) + (restock[f.id]?.[sector] ?? 0)));
    sectors[sector] = { desired, produced: 0, delivered: 0, offered: 0 };

    const stock = sum(producers.map((f) => f.stock[sector] ?? 0));
    // Make-to-stock producers of storable goods plan on expected, not actual, orders.
    const speculative =
      balance.stock.makeToStock && snapshot.storageEnabled && balance.sectors[sector].storable;
    const target = speculative
      ? Math.round((snapshot.expected?.[sector] ?? desired) * (1 + balance.stock.buffer))
      : desired;
    const needed = Math.max(0, target - stock);
    const planned = waterFill(
      needed,
      producers.map((f) => f.capacity),
      producers.map((f) => limits[f.id].qty),
    );
    producers.forEach((firm, i) => {
      const plan = plans[firm.id];
      plan.planned = planned[i];
      const atLimit = planned[i] >= limits[firm.id].qty && sum(planned) < needed;
      plan.limiting = atLimit || limits[firm.id].reason === 'margin' ? limits[firm.id].reason : 'demand';
      let spare = firm.cash - plan.fixedPaid - plan.arrearsPaid - plan.storagePaid - (firm.reserved ?? 0);
      spare -= cashNeeded(balance, firm, planned[i], prices);
      for (const [input, perMille] of recipeEntries(balance, sector, firm.tech)) {
        const need = inputNeeded(planned[i], perMille);
        const buy = Math.max(0, need - (firm.stock[input] ?? 0));
        if (buy > 0) plan.orders[input] = buy;
        const target = firm.restock?.[input] ?? 0;
        if (target > 0) {
          const left = Math.max(0, (firm.stock[input] ?? 0) - need);
          const wanted = Math.min(Math.max(0, target - left), Math.floor((Math.max(0, spare) * 1_000_000) / Math.max(1, prices[input])));
          if (wanted > 0) {
            (restock[firm.id] ??= {})[input] = wanted;
            spare -= costOf(wanted, prices[input]);
          }
        }
      }
    });
  }

  // Pass 2: produce and deliver, upstream first.
  const flows: GoodsFlow[] = [];
  for (const sector of order) {
    const producers = firms.filter((f) => f.sector === sector);
    for (const firm of producers) {
      const plan = plans[firm.id];
      let output = plan.planned;
      for (const [input, perMille] of recipeEntries(balance, sector, firm.tech)) {
        const available = (firm.stock[input] ?? 0) + (plan.received[input] ?? 0);
        const possible = outputFrom(available, perMille);
        if (possible < output) {
          output = possible;
          plan.limiting = input;
        }
      }
      plan.output = output;
      plan.wages = valueOf(output, wageOf(balance, sector, firm.wageFactor, firm.tech));
      for (const [input, perMille] of recipeEntries(balance, sector, firm.tech)) {
        const available = (firm.stock[input] ?? 0) + (plan.received[input] ?? 0);
        const used = Math.min(available, inputNeeded(output, perMille));
        if (used > 0) plan.consumed[input] = used;
        const perishable = !snapshot.storageEnabled || !balance.sectors[input].storable;
        if (perishable && available - used > 0) plan.wasted[input] = available - used;
      }
    }

    const supply = producers.map((f) => plans[f.id].output + (f.stock[sector] ?? 0));
    const offered = sum(supply);

    interface Request {
      buyer: AccountId;
      qty: Qty;
      priority: boolean;
    }
    // Goods from abroad: bought first when cheaper than the domestic quote, otherwise
    // only to cover what domestic producers cannot. Buyers need the cash and a margin.
    const foreign = balance.corp?.imports[sector];
    const importPrice = foreign ? Math.round(balance.sectors[sector].basePrice * foreign.markup) : 0;
    let importLeft = foreign ? toQty(foreign.units) : 0;
    let imported = 0;
    const bought: Record<AccountId, Qty> = {};
    const importFor = (buyers: { firm: FirmInput; qty: Qty }[]) => {
      const eligible = buyers.filter(({ firm, qty }) => {
        const dearer = { ...prices, [sector]: Math.max(importPrice, prices[sector]) };
        return qty > 0 && prices[firm.sector] > unitVariableCost(balance, firm.sector, dearer, firm.wageFactor, firm.tech);
      });
      if (eligible.length === 0 || importLeft <= 0) return;
      const wanted = eligible.map(({ firm, qty }) => {
        const plan = plans[firm.id];
        const committed =
          plan.fixedPaid + plan.arrearsPaid + plan.storagePaid +
          cashNeeded(balance, firm, plan.planned, prices) + (firm.reserved ?? 0);
        // The part replaced by imports is no longer bought at home.
        const spare = Math.max(0, firm.cash - committed);
        const extra = Math.max(0, importPrice - prices[sector]);
        const affordable = extra === 0 ? qty : Math.min(qty, Math.floor((spare * 1_000_000) / extra));
        return affordable;
      });
      const total = sum(wanted);
      const parts = total <= importLeft ? wanted : allocateProportional(importLeft, wanted);
      eligible.forEach(({ firm }, i) => {
        const qty = parts[i];
        if (qty <= 0) return;
        importLeft -= qty;
        imported += qty;
        bought[firm.id] = (bought[firm.id] ?? 0) + qty;
        plans[firm.id].received[sector] = (plans[firm.id].received[sector] ?? 0) + qty;
        flows.push({ buyer: firm.id, seller: 'external', sector, qty, amount: valueOf(qty, importPrice) });
      });
    };
    const industry = () =>
      firms
        .map((f) => ({
          firm: f,
          qty: (plans[f.id].orders[sector] ?? 0) + (restock[f.id]?.[sector] ?? 0) - (plans[f.id].received[sector] ?? 0),
        }))
        .filter((b) => b.qty > 0);
    if (foreign && importPrice < prices[sector]) importFor(industry());

    const essential = essentials.has(sector);
    const requests: Request[] = [
      { buyer: 'households', qty: households[sector] ?? 0, priority: essential },
      ...firms.map((f) => ({
        buyer: f.id,
        qty: (plans[f.id].orders[sector] ?? 0) + (restock[f.id]?.[sector] ?? 0) - (bought[f.id] ?? 0),
        priority: false,
      })),
      { buyer: 'external', qty: external[sector] ?? 0, priority: false },
    ].filter((r) => r.qty > 0);

    let available = offered;
    const granted = new Map<AccountId, Qty>();
    for (const group of [requests.filter((r) => r.priority), requests.filter((r) => !r.priority)]) {
      const wanted = group.map((r) => r.qty);
      const total = sum(wanted);
      const parts = total <= available ? wanted : allocateProportional(available, wanted);
      group.forEach((r, i) => granted.set(r.buyer, parts[i]));
      available -= sum(parts);
    }

    // Each sale is attributed to producers in proportion to their remaining supply.
    const remaining = [...supply];
    for (const request of requests) {
      const qty = granted.get(request.buyer) ?? 0;
      if (qty <= 0) continue;
      const split = allocateProportional(qty, remaining);
      split.forEach((part, i) => {
        if (part <= 0) return;
        remaining[i] -= part;
        const seller = producers[i].id;
        plans[seller].sold += part;
        flows.push({ buyer: request.buyer, seller, sector, qty: part, amount: valueOf(part, prices[sector]) });
      });
      if (plans[request.buyer]) {
        plans[request.buyer].received[sector] = (bought[request.buyer] ?? 0) + qty;
      }
    }
    if (foreign && importPrice >= prices[sector]) importFor(industry());

    sectors[sector].produced = sum(producers.map((f) => plans[f.id].output));
    sectors[sector].offered = offered;
    sectors[sector].delivered = offered - sum(remaining);
    if (foreign) {
      sectors[sector].imported = imported;
      sectors[sector].importPrice = importPrice;
    }
  }

  return { firms: plans, flows, sectors };
}
