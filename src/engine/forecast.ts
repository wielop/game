/**
 * "What if" projection on public data, used by the AI and by the player's
 * analysis tool. It runs the real economic rules forward under an ASSUMED
 * capacity shock, without demand noise and without anyone's future orders.
 */
import { BALANCE, firmConfig } from './config/balance';
import { firmResult } from './companies';
import { finalDemand } from './demand';
import { dividendPerShare } from './dividends';
import { marketPressure, nextQuote } from './market';
import { solveProduction, type SectorFlow } from './production';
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
import { valueFirm } from './valuation';
import type { PublicView } from './view';

export interface ShockAssumption {
  firmId: FirmId;
  /** Share of capacity lost, 0..1. */
  capacityLoss: number;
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
}

export function forecast(view: PublicView, options: ForecastOptions): Forecast {
  const firms: FirmState[] = BALANCE.firms.map(({ id }) => {
    const firm = view.firms[id];
    return {
      ...firm,
      policy: options.policies?.[id] ?? firm.policy,
      inventory: { ...firm.inventory },
      ebitdaHistory: firm.ebitdaHistory.slice(-BALANCE.valuation.ebitdaWindow),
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

  for (let week = 0; week < options.horizon; week++) {
    const capacity: Record<FirmId, Qty> = {};
    for (const firm of firms) {
      let units = toQty(firmConfig(firm.id).capacity);
      for (const shock of options.shocks ?? []) {
        if (shock.firmId === firm.id && week >= shock.startIn && week < shock.startIn + shock.duration) {
          units = Math.round(units * (1 - shock.capacityLoss));
        }
      }
      capacity[firm.id] = Math.floor((units * firm.policy.outputLimitPct) / 100);
    }
    const solution = solveProduction(
      buildSnapshot({
        firms,
        accounts,
        prices,
        capacity,
        demand: finalDemand(prices, { elasticityEnabled: view.rules.elasticityEnabled, demandNoise: 0 }),
        storageEnabled: view.rules.storageEnabled,
      }),
    );
    for (const flow of solution.flows) {
      accounts[flow.buyer] -= flow.amount;
      accounts[flow.seller] += flow.amount;
    }
    for (const firm of firms) {
      const plan = solution.firms[firm.id];
      const result = firmResult(firm, plan, solution.flows, view.rules.storageEnabled);
      const outgoing = plan.wages + plan.fixedPaid + plan.arrearsPaid;
      accounts[firm.id] -= outgoing;
      accounts.households += plan.wages;
      accounts.external += plan.fixedPaid + plan.arrearsPaid;
      firm.inventory = result.inventory;
      firm.arrears += plan.fixedUnpaid - plan.arrearsPaid;
      firm.ppe -= Math.round(firm.ppe * BALANCE.accounting.depreciationRate);
      firm.ebitdaHistory = [...firm.ebitdaHistory, result.ebitda].slice(-BALANCE.valuation.ebitdaWindow);
      series[firm.id].ebitda.push(result.ebitda);
      series[firm.id].output.push(plan.output);
      if (view.rules.dividendsEnabled) {
        const policy = firm.controller ? firm.policy.dividend : 'standard';
        const perShare = dividendPerShare(firm.id, accounts[firm.id], firm.arrears, prices, policy);
        dividends[firm.id] += perShare;
        accounts[firm.id] -= perShare * BALANCE.market.sharesPerFirm;
      }
    }
    const next = {} as BySector<Cents>;
    const report = {} as Forecast['sectors'][number];
    for (const s of SECTOR_IDS) {
      const flow = solution.sectors[s];
      next[s] = nextQuote(prices[s], BALANCE.sectors[s].basePrice, marketPressure(flow));
      report[s] = { ...flow, price: prices[s], nextPrice: next[s] };
    }
    sectors.push(report);
    prices = next;
  }

  const current = view.valuationHistory[view.valuationHistory.length - 1];
  const result: Record<FirmId, FirmForecast> = {};
  for (const firm of firms) {
    const price = valueFirm(firm, accounts[firm.id]).price;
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
