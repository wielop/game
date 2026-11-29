/**
 * "What if" projection on public data, used by the AI and by the player's
 * analysis tool. It runs the real economic rules forward under an ASSUMED
 * capacity shock, without demand noise and without anyone's future orders.
 */
import { getBalance } from './config/versions';
import { FIRMS, firmConfig } from './config/world';
import { firmResult } from './companies';
import { finalDemand } from './demand';
import { observedConditions } from './domino/outlook';
import { cashReserve, dividendPerShare, upkeepBudget } from './dividends';
import { depreciationOf, firmLevy } from './circulation';
import { autonomousLevel, capacityFactor, FULL_CONDITION, maintenanceStep, replacementValue } from './maintenance';
import { marketPressure, nextQuote, safetyStock } from './market';
import { solveProduction, workingCapital, type SectorFlow } from './production';
import { toQty } from './resources';
import { buildSnapshot } from './snapshot';
import {
  SECTOR_IDS,
  type BySector,
  type Cents,
  type FirmId,
  type FirmPolicy,
  type FirmState,
  type Qty,
} from './types';
import { disruptionWeeks, lostEarnings } from './capital/outlook';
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
}

export function forecast(view: PublicView, options: ForecastOptions): Forecast {
  const balance = getBalance(view.balanceVersion);
  const firms: FirmState[] = FIRMS.map(({ id }) => {
    const firm = view.firms[id];
    return {
      ...firm,
      policy: options.policies?.[id] ?? firm.policy,
      inventory: { ...firm.inventory },
      ebitdaHistory: firm.ebitdaHistory.slice(-(balance.valuation.forward?.longWindow ?? balance.valuation.ebitdaWindow)),
    };
  });
  const accounts = { ...view.accounts };
  let prices = view.prices;
  const dividends: Record<FirmId, Cents> = {};
  const series: Record<FirmId, { ebitda: Cents[]; output: Qty[] }> = {};
  for (const f of firms) {
    dividends[f.id] = 0;
    series[f.id] = { ebitda: [], output: [] };
  }
  const sectors: Forecast['sectors'] = [];
  // In the living economy the projection starts from the conditions observed today.
  const observed =
    view.events && options.conditions !== 'normal' ? observedConditions(balance, view) : undefined;
  const shocks = [...(observed?.shocks ?? []), ...(options.shocks ?? [])];
  const concerns = (shock: ShockAssumption, id: FirmId) => shock.firmId === id || shock.firms?.includes(id) === true;
  const last = view.sectorReports[view.sectorReports.length - 1];
  let expected: Partial<BySector<Qty>> | undefined = last
    ? (Object.fromEntries(SECTOR_IDS.map((s) => [s, last[s].desired])) as BySector<Qty>)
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
      let units = toQty(firmConfig(firm.id).capacity);
      const factor = capacityFactor(balance, firm.condition);
      if (factor < FULL_CONDITION) units = Math.floor((units * factor) / FULL_CONDITION);
      for (const shock of running) {
        if (!concerns(shock, firm.id)) continue;
        if (shock.capacityLoss) units = Math.round(units * (1 - shock.capacityLoss));
        if (shock.wageFactor) wageFactor[firm.id] = (wageFactor[firm.id] ?? 1) * shock.wageFactor;
      }
      capacity[firm.id] = Math.floor((units * firm.policy.outputLimitPct) / 100);
    }
    const solution = solveProduction(
      buildSnapshot({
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
          demandFactors,
        ),
        wageFactor,
        storageEnabled: view.rules.storageEnabled,
      }),
    );
    for (const flow of solution.flows) {
      accounts[flow.buyer] -= flow.amount;
      accounts[flow.seller] += flow.amount;
    }
    for (const firm of firms) {
      const plan = solution.firms[firm.id];
      const result = firmResult(balance, firm, plan, solution.flows, view.rules.storageEnabled);
      const upkeepAndRent = plan.fixedPaid + plan.arrearsPaid + plan.storagePaid;
      accounts[firm.id] -= plan.wages + upkeepAndRent;
      accounts.households += plan.wages;
      accounts.external += upkeepAndRent;
      firm.inventory = result.inventory;
      firm.arrears += plan.fixedUnpaid + plan.storageUnpaid - plan.arrearsPaid;
      const instalment = observed?.instalments[firm.id];
      if (instalment && (firm.repairDue ?? 0) > 0) {
        const keep = workingCapital(balance, firmConfig(firm.id).sector, capacity[firm.id], prices);
        const paid = Math.min(firm.repairDue!, instalment, Math.max(0, accounts[firm.id] - keep));
        accounts[firm.id] -= paid;
        accounts.external += paid;
        firm.repairDue! -= paid;
      }
      const level = firm.controller
        ? firm.policy.maintenance
        : autonomousLevel(balance, firm.condition, accounts[firm.id], cashReserve(balance, firm.id, prices));
      const upkeep = maintenanceStep(
        balance,
        firm.id,
        firm.condition,
        plan.output,
        level,
        upkeepBudget(balance, firm.id, accounts[firm.id], capacity[firm.id], prices),
      );
      accounts[firm.id] -= upkeep.spend;
      accounts.external += upkeep.spend;
      firm.condition = upkeep.condition;
      firm.ppe -= depreciationOf(balance, firm.ppe, replacementValue(balance, firm.id));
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
        const perShare = dividendPerShare(balance, firm.id, accounts[firm.id], owed, prices, policy);
        dividends[firm.id] += perShare;
        accounts[firm.id] -= perShare * balance.market.sharesPerFirm;
      }
    }
    for (const firm of firms) {
      const levy = firmLevy(balance, accounts[firm.id], cashReserve(balance, firm.id, prices));
      accounts[firm.id] -= levy;
      accounts.external += levy;
    }
    const next = {} as BySector<Cents>;
    const report = {} as Forecast['sectors'][number];
    for (const s of SECTOR_IDS) {
      const flow = solution.sectors[s];
      next[s] = nextQuote(balance.pricing, prices[s], balance.sectors[s].basePrice, marketPressure(balance.pricing, flow, safetyStock(balance, s)));
      report[s] = { ...flow, price: prices[s], nextPrice: next[s] };
    }
    sectors.push(report);
    prices = next;
    expected = Object.fromEntries(SECTOR_IDS.map((s) => [s, solution.sectors[s].desired])) as BySector<Qty>;
  }

  const current = view.valuationHistory[view.valuationHistory.length - 1];
  const result: Record<FirmId, FirmForecast> = {};
  for (const firm of firms) {
    // Disruptions that outlast the horizon still cost earnings.
    const beyond = Math.max(0, disruptionWeeks(shocks, firm.id) - options.horizon);
    const price = valueFirm(balance, firm, accounts[firm.id], {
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
