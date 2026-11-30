/**
 * "What if" projection on public data, used by the AI and by the player's
 * analysis tool. It runs the real economic rules forward under an ASSUMED
 * capacity shock, without demand noise and without anyone's future orders.
 */
import { sharesOf } from './shares';
import { worldOf } from './config/world';
import { balanceOf } from './config/versions';

import { firmResult } from './companies';
import { finalDemand } from './demand';
import { observedConditions } from './domino/outlook';
import { cashReserve, dividendPerShare, upkeepBudget } from './dividends';
import { depreciationOf, firmLevy } from './circulation';
import { autonomousLevel, capacityFactor, FULL_CONDITION, maintenanceStep, replacementValue } from './maintenance';
import { marketPressure, nextQuote, safetyStock } from './market';
import { solveProduction, workingCapital, type SectorFlow } from './production';
import { toQty } from './resources';
import { contractDues } from './contracts/settle';
import { buildSnapshot, weekOffers } from './snapshot';
import { sourcesOf } from './rivalry';
import {
  type BySector,
  type Cents,
  type FirmId,
  type FirmPolicy,
  type FirmState,
  type Qty,
} from './types';
import { disruptionWeeks, lostEarnings } from './capital/outlook';
import { profile } from './corp/profile';
import { committedCapex, investableCash, worksFactor } from './corp/projects';
import { copyProjects, settleSupply, weeklyRequests, type Delivery } from './corp/supply';
import { sustainableEbitda, valueFirm } from './valuation';
import type { PublicView } from './view';

export interface ShockAssumption {
  firmId?: FirmId;
  /** Several companies, for sector-wide assumptions. */
  firms?: FirmId[];
  /** Share of capacity lost, 0..1. */
  capacityLoss?: number;
  /** Multipliers of end demand per `buyer:sector`. */
  demand?: Partial<Record<string, number>>;
  /** Multiplier of the labour cost of the companies. */
  wageFactor?: number;
  /** Weeks from now: 0 = the week being decided. */
  startIn: number;
  duration: number;
}

export interface FirmForecast {
  ebitda: Cents[];
  output: Qty[];
  /** Projected fundamental share price at the end of the horizon. */
  price: Cents;
  /** Dividends per share collected along the way. */
  dividends: Cents;
  /** Change of price plus dividends relative to today's fundamental price. */
  totalReturn: number;
}

export interface Forecast {
  horizon: number;
  sectors: BySector<SectorFlow & { price: Cents; nextPrice: Cents }>[];
  firms: Record<FirmId, FirmForecast>;
}

export interface ForecastOptions {
  horizon: number;
  shocks?: ShockAssumption[];
  policies?: Record<FirmId, FirmPolicy>;
  /**
   * Living economy: 'normal' ignores what is going on today (events, demand), for
   * lasting decisions that must not swing with every disturbance.
   */
  conditions?: 'observed' | 'normal';
  /** Multiplies all end demand (scenarios of an analysis). */
  demandScale?: number;
}

function scaled(
  factors: Partial<Record<string, number>>,
  sectors: string[],
  scale = 1,
): Partial<Record<string, number>> {
  if (scale === 1) return factors;
  const result = { ...factors };
  for (const buyer of ['households', 'external']) {
    for (const sector of sectors) result[`${buyer}:${sector}`] = (result[`${buyer}:${sector}`] ?? 1) * scale;
  }
  return result;
}

/**
 * One view and one set of assumptions give one result, however many investors
 * ask: results are kept for as long as the view lives. Callers must not modify
 * what they receive. The key holds only what changes the projection.
 */
const shared = new WeakMap<PublicView, Map<string, Forecast>>();

const physical = (shocks: ShockAssumption[] = []) =>
  shocks.map((s) => [s.firmId, s.firms, s.capacityLoss, s.demand, s.wageFactor, s.startIn, s.duration]);

export function forecast(view: PublicView, options: ForecastOptions): Forecast {
  const key = JSON.stringify([options.horizon, physical(options.shocks), options.policies, options.conditions, options.demandScale]);
  let known = shared.get(view);
  if (!known) shared.set(view, (known = new Map()));
  let result = known.get(key);
  if (!result) known.set(key, (result = project(view, options)));
  return result;
}

function project(view: PublicView, options: ForecastOptions): Forecast {
  const balance = balanceOf(view);
  const firms: FirmState[] = worldOf(balance).firms.map(({ id }) => {
    // Investment projects advance during the projection: work on copies.
    const firm = balance.investment ? copyProjects({ ...view.firms[id], corp: view.firms[id].corp && { ...view.firms[id].corp! } }) : view.firms[id];
    return {
      ...firm,
      policy: options.policies?.[id] ?? firm.policy,
      inventory: { ...firm.inventory },
      ebitdaHistory: firm.ebitdaHistory.slice(-(balance.valuation.forward?.longWindow ?? balance.valuation.ebitdaWindow)),
    };
  });
  const accounts = { ...view.accounts };
  /** A running cost: the domestic share is paid to households, the rest goes abroad. */
  const abroad = (amount: Cents, domestic = 0) => {
    const home = Math.floor(amount * domestic);
    accounts.households += home;
    accounts.external += amount - home;
  };
  let prices = view.prices;
  const dividends: Record<FirmId, Cents> = {};
  const series: Record<FirmId, { ebitda: Cents[]; output: Qty[] }> = {};
  for (const f of firms) {
    dividends[f.id] = 0;
    series[f.id] = { ebitda: [], output: [] };
  }
  const sectors: Forecast['sectors'] = [];
  // FIN-05: running contracts keep binding the projected weeks, as far as they are public.
  const contracts = view.contracts?.contracts.map((c) => ({ ...c }));
  // In the living economy the projection starts from the conditions observed today.
  const observed =
    view.events && options.conditions !== 'normal' ? observedConditions(balance, view) : undefined;
  const shocks = [...(observed?.shocks ?? []), ...(options.shocks ?? [])];
  const concerns = (shock: ShockAssumption, id: FirmId) => shock.firmId === id || shock.firms?.includes(id) === true;
  const last = view.sectorReports[view.sectorReports.length - 1];
  let expected: Partial<BySector<Qty>> | undefined = last
    ? (Object.fromEntries(worldOf(balance).sectorIds.map((s) => [s, last[s].desired])) as BySector<Qty>)
    : undefined;

  for (let week = 0; week < options.horizon; week++) {
    const capacity: Record<FirmId, Qty> = {};
    const running = shocks.filter((s) => week >= s.startIn && week < s.startIn + s.duration);
    const wageFactor: Partial<Record<FirmId, number>> = {};
    const demandFactors: Partial<Record<string, number>> = { ...observed?.demand };
    for (const shock of running) {
      for (const [key, factor] of Object.entries(shock.demand ?? {})) {
        demandFactors[key] = (demandFactors[key] ?? 1) * factor!;
      }
    }
    for (const firm of firms) {
      let units = toQty(profile(balance, firm).units);
      const factor = capacityFactor(balance, firm.condition);
      if (factor < FULL_CONDITION) units = Math.floor((units * factor) / FULL_CONDITION);
      for (const shock of running) {
        if (!concerns(shock, firm.id)) continue;
        if (shock.capacityLoss) units = Math.round(units * (1 - shock.capacityLoss));
        if (shock.wageFactor) wageFactor[firm.id] = (wageFactor[firm.id] ?? 1) * shock.wageFactor;
      }
      units = Math.floor(units * worksFactor(balance, firm));
      capacity[firm.id] = Math.floor((units * firm.policy.outputLimitPct) / 100);
    }
    const turn = view.turn + week;
    const investable = (firm: FirmState) => investableCash(balance, firm, accounts[firm.id], prices);
    const investment = balance.investment ? weeklyRequests(balance, firms, turn, investable) : undefined;
    const spare = investment ? Object.fromEntries(firms.map((f) => [f.id, investable(f)])) : {};
    const offers = balance.competition ? weekOffers(balance, firms, prices, wageFactor) : undefined;
    const dues = contracts ? contractDues(contracts, turn, prices) : undefined;
    const solution = solveProduction(
      buildSnapshot({
        contracts: dues,
        investment,
        offers,
        balance,
        expected,
        firms,
        accounts,
        prices,
        capacity,
        demand: finalDemand(
          balance,
          prices,
          { elasticityEnabled: view.rules.elasticityEnabled, demandNoise: 0 },
          undefined,
          scaled(demandFactors, worldOf(balance).sectorIds, options.demandScale),
        ),
        wageFactor,
        storageEnabled: view.rules.storageEnabled,
      }),
    );
    for (const o of solution.contracts ?? []) {
      const c = contracts!.find((x) => x.id === o.id)!;
      c.advance -= o.offset;
    }
    for (const flow of solution.flows) {
      accounts[flow.buyer] -= flow.amount - (flow.offset ?? 0);
      accounts[flow.seller] += flow.amount - (flow.offset ?? 0);
    }
    const deliveries: Record<FirmId, Delivery[]> = {};
    for (const flow of solution.flows) {
      if (flow.order) (deliveries[flow.buyer] ??= []).push({ order: flow.order, from: flow.seller, qty: flow.qty, amount: flow.amount });
    }
    for (const item of solution.equipment) {
      accounts[item.buyer] -= item.amount;
      accounts.external += item.amount;
      (deliveries[item.buyer] ??= []).push({ order: item.order, from: 'external', qty: item.qty, amount: item.amount });
    }
    for (const firm of firms) {
      const plan = solution.firms[firm.id];
      const result = firmResult(balance, firm, plan, solution.flows, view.rules.storageEnabled);
      const upkeepAndRent = plan.fixedPaid + plan.arrearsPaid + plan.storagePaid;
      accounts[firm.id] -= plan.wages + upkeepAndRent;
      accounts.households += plan.wages;
      abroad(plan.fixedPaid + plan.arrearsPaid, balance.services?.fixed);
      abroad(plan.storagePaid, balance.services?.storage);
      firm.inventory = result.inventory;
      if (offers) {
        // The next projected week prices from this one.
        firm.offer = offers[firm.id];
        firm.sources = sourcesOf(solution, firm.id);
        firm.reports = [
          ...firm.reports.slice(-7),
          { capacity: capacity[firm.id], planned: plan.planned, output: plan.output, requested: plan.requested } as FirmState['reports'][number],
        ];
      }
      if (investment) settleSupply(balance, firm, deliveries[firm.id] ?? [], investment.requests, spare[firm.id], prices, turn);
      firm.arrears += plan.fixedUnpaid + plan.storageUnpaid - plan.arrearsPaid;
      const instalment = observed?.instalments[firm.id];
      if (instalment && (firm.repairDue ?? 0) > 0) {
        const plant = profile(balance, firm);
        const keep = workingCapital(balance, plant.sector, capacity[firm.id], prices, 1, plant);
        const paid = Math.min(firm.repairDue!, instalment, Math.max(0, accounts[firm.id] - keep));
        accounts[firm.id] -= paid;
        abroad(paid, balance.services?.repair);
        firm.repairDue! -= paid;
      }
      const level = firm.controller
        ? firm.policy.maintenance
        : autonomousLevel(balance, firm.condition, accounts[firm.id], cashReserve(balance, firm, prices));
      const upkeep = maintenanceStep(
        balance,
        firm,
        firm.condition,
        plan.output,
        level,
        upkeepBudget(balance, firm, accounts[firm.id], capacity[firm.id], prices),
      );
      accounts[firm.id] -= upkeep.spend;
      abroad(upkeep.spend, balance.services?.maintenance);
      firm.condition = upkeep.condition;
      firm.ppe -= depreciationOf(balance, firm.ppe, replacementValue(balance, firm));
      const struck = running.some((shock) => shock.capacityLoss && concerns(shock, firm.id));
      // The forward model does not read a passing disruption as lasting earnings.
      const earned =
        balance.valuation.forward && struck
          ? sustainableEbitda(balance, firm.ebitdaHistory)
          : result.ebitda - upkeep.required;
      firm.ebitdaHistory = [...firm.ebitdaHistory, earned].slice(
        -(balance.valuation.forward?.longWindow ?? balance.valuation.ebitdaWindow),
      );
      series[firm.id].ebitda.push(result.ebitda - upkeep.spend);
      series[firm.id].output.push(plan.output);
      if (view.rules.dividendsEnabled) {
        const policy = firm.controller ? firm.policy.dividend : 'standard';
        const owed = firm.arrears + (firm.repairDue ?? 0);
        const perShare = dividendPerShare(balance, firm, accounts[firm.id], owed, prices, policy, committedCapex(firm));
        dividends[firm.id] += perShare;
        accounts[firm.id] -= perShare * sharesOf(balance, firm);
      }
    }
    for (const firm of firms) {
      const levy = firmLevy(balance, accounts[firm.id], cashReserve(balance, firm, prices) + committedCapex(firm));
      accounts[firm.id] -= levy;
      accounts.external += levy;
    }
    const next = {} as BySector<Cents>;
    const report = {} as Forecast['sectors'][number];
    for (const s of worldOf(balance).sectorIds) {
      const flow = solution.sectors[s];
      const relieved = flow.imported
        ? { desired: flow.desired, delivered: flow.delivered + flow.imported, offered: flow.offered + flow.imported }
        : flow;
      const quoted = nextQuote(balance.pricing, prices[s], balance.sectors[s].basePrice, marketPressure(balance.pricing, relieved, safetyStock(balance, s)));
      const follow = balance.competition?.referenceFollow ?? 0;
      next[s] = flow.average ? Math.round((1 - follow) * quoted + follow * flow.average) : quoted;
      report[s] = { ...flow, price: prices[s], nextPrice: next[s] };
    }
    sectors.push(report);
    prices = next;
    expected = Object.fromEntries(worldOf(balance).sectorIds.map((s) => [s, solution.sectors[s].desired])) as BySector<Qty>;
  }

  const current = view.valuationHistory[view.valuationHistory.length - 1];
  const result: Record<FirmId, FirmForecast> = {};
  for (const firm of firms) {
    // Disruptions that outlast the horizon still cost earnings.
    const beyond = Math.max(0, disruptionWeeks(shocks, firm.id) - options.horizon);
    const price = valueFirm(balance, firm, accounts[firm.id], {
      week: view.turn + options.horizon,
      phase: view.economy?.phase,
      lostEarnings: lostEarnings(balance, firm, series[firm.id].ebitda.at(-1) ?? 0, beyond),
    }).price;
    const base = current[firm.id].price;
    result[firm.id] = {
      ...series[firm.id],
      price,
      dividends: dividends[firm.id],
      totalReturn: base > 0 ? (price + dividends[firm.id] - base) / base : 0,
    };
  }
  return { horizon: options.horizon, sectors, firms: result };
}
