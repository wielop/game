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
import { attraction, chooserOf, distribute, type Chooser, type Seller } from './competition';
import { EQUIPMENT } from './config/investment';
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
  type InvestmentRequest,
  type LimitingFactor,
  type Qty,
  type SectorId,
  type SourcingPolicy,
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
  /** Cash this company may spend on investment orders this week. */
  investBudget?: Cents;
  /** Storable inputs to buy beyond this week's needs, if cash and supply allow. */
  restock?: Partial<BySector<Qty>>;
  /** CORP-02: own price, reliability, buying habits and whether the price was set by hand. */
  market?: {
    offer: Cents;
    reliability: number;
    manual: boolean;
    sourcing: SourcingPolicy;
    suppliers?: Partial<BySector<FirmId>>;
    history?: Partial<BySector<Partial<Record<FirmId, number>>>>;
  };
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
  /** ECO-13A: investment orders due this week, and what each buyer may spend on them. */
  investment?: InvestmentRequest[];
  investBudgets?: Record<AccountId, Cents>;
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
  /** CORP-02: demand directed at the company this week. */
  requested?: Qty;
}

export interface GoodsFlow {
  buyer: AccountId;
  seller: FirmId;
  sector: SectorId;
  qty: Qty;
  amount: Cents;
  /** Delivery of an investment order: capitalised by the buyer, never an input. */
  order?: string;
}

export interface SectorFlow {
  desired: Qty;
  produced: Qty;
  delivered: Qty;
  offered: Qty;
  imported?: Qty;
  importPrice?: Cents;
  invest?: { desired: Qty; delivered: Qty; imported: Qty };
  /** CORP-02: average price actually paid to domestic producers. */
  average?: Cents;
}

export interface Solution {
  firms: Record<FirmId, FirmPlan>;
  flows: GoodsFlow[];
  sectors: BySector<SectorFlow>;
  /** Specialist equipment bought abroad for investment orders. */
  equipment: { buyer: FirmId; order: string; qty: Qty; amount: Cents }[];
}

/** The price buyers face on average: offers weighted by capacity. */
export function averageOffers(balance: Balance, prices: BySector<Cents>, firms: FirmInput[]): BySector<Cents> {
  const result = { ...prices };
  for (const sector of worldOf(balance).sectorIds) {
    let value = 0;
    let weight = 0;
    for (const f of firms) {
      if (f.sector !== sector || !f.market) continue;
      value += f.market.offer * Math.max(1, f.capacity);
      weight += Math.max(1, f.capacity);
    }
    if (weight > 0) result[sector] = Math.round(value / weight);
  }
  return result;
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
  const { balance, firms } = snapshot;
  const compete = balance.competition;
  /** The sector's reference price, and the price buyers expect to pay. */
  const reference = snapshot.prices;
  const prices = compete ? averageOffers(balance, reference, firms) : reference;
  const offerOf = (f: FirmInput): Cents => f.market?.offer ?? prices[f.sector];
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

    // An owner who set a price by hand may sell below cost, if the cash allows.
    const profitable =
      firm.market?.manual ||
      offerOf(firm) > unitVariableCost(balance, firm.sector, prices, firm.wageFactor, firm.tech);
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

  /**
   * Investment orders, limited to what each buyer can pay after a full week of
   * production. Essential household goods come first; investment then shares
   * scarce output with industry, households and exports in proportion.
   */
  const rules = balance.investment;
  interface Wanted {
    request: InvestmentRequest;
    /** Units that can be paid for at the domestic price. */
    home: Qty;
    got: Qty;
  }
  const wanted: Wanted[] = [];
  const purse: Record<FirmId, Cents> = {};
  const reserved: Record<FirmId, Cents> = {};
  if (rules && snapshot.investment) {
    for (const firm of firms) {
      const own = snapshot.investment.filter((r) => r.buyer === firm.id);
      if (own.length === 0) continue;
      const plan = plans[firm.id];
      const spare =
        firm.cash - plan.fixedPaid - plan.arrearsPaid - plan.storagePaid - (firm.reserved ?? 0) -
        workingCapital(balance, firm.sector, firm.capacity, prices, firm.wageFactor, firm.tech);
      let budget = Math.max(0, Math.min(firm.investBudget ?? 0, spare));
      reserved[firm.id] = budget;
      for (const request of own) {
        const price = request.supplier === EQUIPMENT ? rules.equipment.price : prices[request.supplier];
        // A few cents are kept back: sales are rounded seller by seller.
        const affordable = Math.max(0, Math.floor(((budget - 100) * 1_000_000) / price));
        const home = price > request.maxPrice ? 0 : Math.min(request.qty, affordable);
        budget -= costOf(home, price);
        wanted.push({ request, home, got: 0 });
      }
      purse[firm.id] = Math.max(0, budget);
    }
    // Buyers that do not produce (WORLD-02: building sites) spend their budget only.
    const producing = new Set(firms.map((f) => f.id));
    const outside = [...new Set(snapshot.investment.map((r) => r.buyer))].filter((id) => !producing.has(id));
    for (const buyer of outside) {
      let budget = snapshot.investBudgets?.[buyer] ?? 0;
      for (const request of snapshot.investment.filter((r) => r.buyer === buyer)) {
        const price = request.supplier === EQUIPMENT ? rules.equipment.price : prices[request.supplier];
        const affordable = Math.max(0, Math.floor(((budget - 100) * 1_000_000) / price));
        const home = price > request.maxPrice ? 0 : Math.min(request.qty, affordable);
        budget -= costOf(home, price);
        wanted.push({ request, home, got: 0 });
      }
      purse[buyer] = Math.max(0, budget);
    }
  }
  const equipment: Solution['equipment'] = [];

  const sectors = {} as BySector<SectorFlow>;
  const order = productionOrder(balance);
  const essentials = new Set(worldOf(balance).sectors.filter((s) => s.essential).map((s) => s.id));
  /** Top-ups of input stock, paid only from cash left after this week's plan. */
  const restock: Record<FirmId, Partial<BySector<Qty>>> = {};

  /** Demand each producer is expected to receive, per sector. */
  const requested: Partial<BySector<Qty[]>> = {};
  const sellersOf = (producers: FirmInput[]): Seller[] =>
    producers.map((f) => ({ id: f.id, offer: offerOf(f), capacity: f.capacity, reliability: f.market?.reliability ?? 1 }));
  const buyerOf = (f: FirmInput, sector: SectorId): Chooser => {
    const habit = compete!.sourcing[f.market?.sourcing ?? 'balanced'];
    return { ...habit, preferred: f.market?.suppliers?.[sector], history: f.market?.history?.[sector] };
  };

  // Pass 1: derive demand from final targets and recipes.
  for (const sector of [...order].reverse()) {
    const producers = firms.filter((f) => f.sector === sector);
    const invest = sum(wanted.filter((w) => w.request.supplier === sector).map((w) => w.home));
    const desired =
      invest +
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
    let planned: Qty[];
    if (compete) {
      // Each producer plans for the customers it expects to win.
      const sellers = sellersOf(producers);
      const demand = producers.map(() => 0);
      const ask = (qty: Qty, chooser: Chooser, exclude = -1) => {
        if (qty <= 0) return;
        const weights = attraction(compete, chooser, sellers, reference[sector]).map((w, i) => (i === exclude ? 0 : w));
        const total = weights.reduce((a, w) => a + w, 0);
        if (total > 0) weights.forEach((w, i) => (demand[i] += (qty * w) / total));
      };
      ask(households[sector] ?? 0, chooserOf(compete, 'households'));
      ask(external[sector] ?? 0, chooserOf(compete, 'external'));
      for (const f of firms) ask((plans[f.id].orders[sector] ?? 0) + (restock[f.id]?.[sector] ?? 0), buyerOf(f, sector));
      for (const w of wanted) {
        if (w.request.supplier === sector) ask(w.home, chooserOf(compete, 'investment'), producers.findIndex((f) => f.id === w.request.buyer));
      }
      requested[sector] = demand.map((d) => Math.round(d));
      const scale = desired > 0 ? target / desired : 0;
      const own = producers.map((f, i) => Math.max(0, Math.round(demand[i] * scale) - (f.stock[sector] ?? 0)));
      const caps = producers.map((f) => limits[f.id].qty);
      planned = own.map((n, i) => Math.min(n, caps[i]));
      // Orders a producer cannot take move to those with room, by their attraction.
      const spill = Math.max(0, Math.min(needed, sum(own)) - sum(planned));
      if (spill > 0) {
        const room = caps.map((c, i) => c - planned[i]);
        const extra = waterFill(spill, room.map((r, i) => (r > 0 ? Math.max(1, Math.round(demand[i])) : 0)), room);
        planned = planned.map((p, i) => p + extra[i]);
      }
    } else {
      planned = waterFill(
        needed,
        producers.map((f) => f.capacity),
        producers.map((f) => limits[f.id].qty),
      );
    }
    producers.forEach((firm, i) => {
      const plan = plans[firm.id];
      plan.planned = planned[i];
      const atLimit = planned[i] >= limits[firm.id].qty && sum(planned) < needed;
      plan.limiting = atLimit || limits[firm.id].reason === 'margin' ? limits[firm.id].reason : 'demand';
      let spare =
        firm.cash - plan.fixedPaid - plan.arrearsPaid - plan.storagePaid - (firm.reserved ?? 0) - (reserved[firm.id] ?? 0);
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

  /** Cash each buyer may still spend on goods: offers differ, so every sale is checked. */
  const wallets: Record<AccountId, { cash: Cents }> = {
    households: { cash: snapshot.householdCash },
    external: { cash: snapshot.externalCash },
  };
  if (compete) {
    for (const f of firms) {
      const plan = plans[f.id];
      wallets[f.id] = {
        cash: Math.max(
          0,
          f.cash - plan.fixedPaid - plan.arrearsPaid - plan.storagePaid - (f.reserved ?? 0) - (reserved[f.id] ?? 0) -
            costOf(plan.planned, wageOf(balance, f.sector, f.wageFactor, f.tech)),
        ),
      };
    }
  }

  // Pass 2: produce and deliver, upstream first.
  const flows: GoodsFlow[] = [];
  for (const sector of order) {
    const producers = firms.filter((f) => f.sector === sector);
    for (const firm of producers) {
      const plan = plans[firm.id];
      let output = plan.planned;
      const before = plan.limiting;
      for (const [input, perMille] of recipeEntries(balance, sector, firm.tech)) {
        const available = (firm.stock[input] ?? 0) + (plan.received[input] ?? 0);
        const possible = outputFrom(available, perMille);
        if (possible < output) {
          output = possible;
          plan.limiting = input;
        }
      }
      // WORLD-02: a sliver missing is not a shortage; the week is described by what else held it.
      const sliver = balance.ventures?.shortage;
      if (sliver !== undefined && plan.planned - output < plan.planned * sliver) plan.limiting = before;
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
      /** Present for an investment order. */
      wanted?: Wanted;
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
        return compete ? Math.min(affordable, Math.floor((Math.max(0, wallets[firm.id].cash - 1) * 1_000_000) / importPrice)) : affordable;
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
        if (compete) wallets[firm.id].cash -= costOf(qty, importPrice);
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
      ...wanted
        .filter((w) => w.request.supplier === sector)
        .map((w) => ({ buyer: w.request.buyer, qty: w.home, priority: false, wanted: w })),
    ].filter((r) => r.qty > 0);

    let available = offered;
    const granted = new Map<Request, Qty>();
    for (const group of [requests.filter((r) => r.priority), requests.filter((r) => !r.priority)]) {
      const asked = group.map((r) => r.qty);
      const total = sum(asked);
      const parts = total <= available ? asked : allocateProportional(available, asked);
      group.forEach((r, i) => granted.set(r, parts[i]));
      available -= sum(parts);
    }

    const remaining = [...supply];
    if (compete) {
      const sellers = sellersOf(producers).map((s, i) => ({ ...s, capacity: Math.max(s.capacity, supply[i]) }));
      const offers = sellers.map((s) => s.offer);
      // Essential household goods are served first, then everyone else together.
      for (const group of [requests.filter((r) => r.priority), requests.filter((r) => !r.priority)]) {
        const purchases = group.map((r) => {
          const firm = firms.find((f) => f.id === r.buyer);
          const chooser = r.wanted
            ? chooserOf(compete, 'investment')
            : firm
              ? buyerOf(firm, sector)
              : chooserOf(compete, r.buyer as 'households' | 'external');
          return {
            qty: granted.get(r) ?? 0,
            weights: attraction(compete, chooser, sellers, reference[sector]),
            // Investment orders spend their own purse, everything else the buyer's wallet.
            wallet: r.wanted ? { cash: (purse[r.buyer] ?? 0) + costOf(r.wanted.home, prices[sector]) } : wallets[r.buyer],
            exclude: r.wanted ? producers.findIndex((f) => f.id === r.buyer) : undefined,
          };
        });
        const parts = distribute(purchases, remaining, offers);
        group.forEach((request, b) => {
          let qty = 0;
          parts[b].forEach((part, i) => {
            if (part <= 0) return;
            remaining[i] -= part;
            qty += part;
            const seller = producers[i].id;
            plans[seller].sold += part;
            flows.push({
              buyer: request.buyer, seller, sector, qty: part, amount: valueOf(part, offers[i]),
              ...(request.wanted ? { order: request.wanted.request.order } : {}),
            });
          });
          if (request.wanted) {
            request.wanted.got = qty;
            purse[request.buyer] = purchases[b].wallet.cash - costOf(request.wanted.home - qty, prices[sector]);
          } else if (plans[request.buyer]) plans[request.buyer].received[sector] = (bought[request.buyer] ?? 0) + qty;
        });
      }
    }
    // Without competition each sale is shared by producers in proportion to their remaining supply.
    for (const request of compete ? [] : requests) {
      // Nobody sells an investment order to itself.
      const own = request.wanted ? producers.findIndex((f) => f.id === request.buyer) : -1;
      const from = own < 0 ? remaining : remaining.map((r, i) => (i === own ? 0 : r));
      const qty = request.wanted ? Math.min(granted.get(request) ?? 0, sum(from)) : (granted.get(request) ?? 0);
      if (qty <= 0) continue;
      if (request.wanted) request.wanted.got = qty;
      const split = allocateProportional(qty, from);
      split.forEach((part, i) => {
        if (part <= 0) return;
        remaining[i] -= part;
        const seller = producers[i].id;
        plans[seller].sold += part;
        flows.push({
          buyer: request.buyer, seller, sector, qty: part, amount: valueOf(part, prices[sector]),
          ...(request.wanted ? { order: request.wanted.request.order } : {}),
        });
      });
      if (plans[request.buyer] && !request.wanted) {
        plans[request.buyer].received[sector] = (bought[request.buyer] ?? 0) + qty;
      }
    }
    if (foreign && importPrice >= prices[sector]) importFor(industry());

    const homeInvest = wanted.filter((w) => w.request.supplier === sector);
    // Late or overpriced orders buy a limited amount abroad with what is left of the budget.
    const substitute = rules?.imports[sector];
    const askedHome = sum(homeInvest.map((w) => w.home));
    const unmetHome = askedHome - sum(homeInvest.map((w) => w.got));
    let investImported = 0;
    if (substitute && wanted.length > 0) {
      const price = Math.round(balance.sectors[sector].basePrice * substitute.markup);
      const eligible = wanted.filter(
        (w) => w.request.supplier === sector && (w.request.late || prices[sector] > w.request.maxPrice),
      );
      // Money set aside for goods that did not come is free again.
      const room = eligible.map((w) => {
        const buyer = w.request.buyer;
        const freed = costOf(w.home - w.got, prices[sector]);
        const money = (purse[buyer] ?? 0) + freed;
        return Math.min(w.request.qty - w.got, Math.max(0, Math.floor(((money - 100) * 1_000_000) / price)));
      });
      const total = sum(room);
      const limit = toQty(substitute.units);
      const parts = total <= limit ? room : allocateProportional(limit, room);
      eligible.forEach((w, k) => {
        const qty = parts[k];
        if (qty <= 0) return;
        const buyer = w.request.buyer;
        const money = (purse[buyer] ?? 0) + costOf(w.home - w.got, prices[sector]);
        const amount = valueOf(qty, price);
        if (amount > money - 100) return;
        purse[buyer] = money - costOf(qty, price);
        investImported += qty;
        flows.push({ buyer, seller: 'external', sector, qty, amount, order: w.request.order });
      });
    }

    sectors[sector].produced = sum(producers.map((f) => plans[f.id].output));
    sectors[sector].offered = offered;
    sectors[sector].delivered = offered - sum(remaining);
    if (compete) {
      let amount = 0;
      let qty = 0;
      for (const f of flows) {
        if (f.sector !== sector || f.seller === 'external') continue;
        amount += f.amount;
        qty += f.qty;
      }
      sectors[sector].average = qty > 0 ? Math.round((amount * 1_000_000) / qty) : prices[sector];
      producers.forEach((f, i) => (plans[f.id].requested = requested[sector]![i]));
    }
    if (foreign) {
      sectors[sector].imported = imported;
      sectors[sector].importPrice = importPrice;
    }
    if (rules) {
      const delivered = sum(homeInvest.map((w) => w.got));
      // An import bought because the home price was refused is part of the demand too.
      const beyond = Math.max(0, investImported - unmetHome);
      sectors[sector].desired += beyond;
      sectors[sector].invest = { desired: askedHome + beyond, delivered, imported: investImported };
      if (investImported > 0) {
        sectors[sector].imported = imported + investImported;
        sectors[sector].importPrice ??= Math.round(balance.sectors[sector].basePrice * substitute!.markup);
      }
    }
  }

  // Specialist equipment from abroad: a limited weekly supply for the whole economy.
  if (rules) {
    const asked = wanted.filter((w) => w.request.supplier === EQUIPMENT && w.home > 0);
    const limit = toQty(rules.equipment.units);
    const total = sum(asked.map((w) => w.home));
    const parts = total <= limit ? asked.map((w) => w.home) : allocateProportional(limit, asked.map((w) => w.home));
    asked.forEach((w, i) => {
      if (parts[i] <= 0) return;
      equipment.push({ buyer: w.request.buyer, order: w.request.order, qty: parts[i], amount: valueOf(parts[i], rules.equipment.price) });
    });
  }

  return { firms: plans, flows, sectors, equipment };
}
