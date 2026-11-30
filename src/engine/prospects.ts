/**
 * FIN-01 (D-38): the outlook of every company from the projection competitors use,
 * with typical trust in published signals and without anybody's error of judgement.
 * It sees only public data; it knows no future event and nobody's hidden orders.
 */
import { assess } from './ai/decide';
import type { Personality } from './ai/personalities';
import { balanceOf } from './config/versions';
import { worldOf } from './config/world';
import { recentFigures } from './corp/board';
import { chanceWithin, failureHazard } from './domino/hazard';
import { forecast } from './forecast';
import { FULL_CONDITION } from './maintenance';
import { sum } from './resources';
import type { Cents, FirmId } from './types';
import type { PublicView } from './view';

export interface Prospect {
  firmId: FirmId;
  value: Cents;
  /** Sustainable weekly operating result today and the average the projection expects. */
  earnings: Cents;
  expectedEarnings: Cents;
  /** Expected weekly earnings over the value of the whole company. */
  profitability: number;
  /** Change of price and dividends over the horizon, ordinary and with published risks. */
  expectedReturn: number;
  downside: number;
  /** Orders of the sector at the end of the horizon against the latest week. */
  demandChange: number;
  utilisation: number;
  debt: Cents;
  debtShare: number;
  failureRisk: number;
  /** Last traded price against the valuation: what buying costs, apart from the outlook. */
  premium: number;
  good: string[];
  bad: string[];
}

/** A reader of the figures with no taste of its own. */
const NEUTRAL: Personality = {
  name: 'Model', title: '', description: '', goal: '', horizon: 8,
  trust: { low: 0.35, elevated: 0.65 }, assumedLoss: 0.5, assumedDuration: 3, forecastError: 0, secondOrder: true,
  reserve: 0, defensiveReserve: 0, maxPosition: 1, preferredSectors: [], seeksControl: false, buySizes: [], buyThreshold: 0, sellThreshold: 0, hurdle: 0,
  weights: { ret: 1, strategic: 0, synergy: 0, dip: 0, risk: 1, liquidity: 0, concentration: 0, cost: 0 },
};

const percent = (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`;

export function prospects(view: PublicView): { horizon: number; list: Prospect[] } {
  const balance = balanceOf(view);
  const assessment = assess(view, NEUTRAL);
  const calm = forecast(view, { horizon: assessment.horizon });
  const values = view.valuationHistory[view.valuationHistory.length - 1];
  const latest = view.sectorReports.at(-1);
  const end = calm.sectors.at(-1)!;
  const world = worldOf(balance);
  const list = world.firms.map((f): Prospect => {
    const firm = view.firms[f.id];
    const value = values[f.id];
    const outlook = assessment.outlook[f.id];
    const series = calm.firms[f.id].ebitda;
    const expectedEarnings = Math.round(sum(series) / Math.max(1, series.length));
    const demandChange = latest && latest[f.sector].desired > 0 ? end[f.sector].desired / latest[f.sector].desired - 1 : 0;
    const utilisation = firm.reports.length ? recentFigures(balance, view, f.id).utilisation : 0;
    const debt = firm.debt ?? 0;
    const debtShare = value.enterpriseValue > 0 ? debt / value.enterpriseValue : 0;
    const failureRisk = view.events ? chanceWithin(failureHazard(balance, firm, view.turn - 1), assessment.horizon) : 0;
    const profitability = value.equity > 0 ? expectedEarnings / value.equity : 0;
    const last = view.market?.last[f.id];
    const good: string[] = [];
    const bad: string[] = [];
    if (value.normalizedEbitda > 0 && expectedEarnings > value.normalizedEbitda * 1.08) good.push(`prognoza zysku wyższa niż trwały zysk (${percent(expectedEarnings / value.normalizedEbitda - 1)})`);
    if (expectedEarnings < value.normalizedEbitda * 0.92) bad.push(`prognoza zysku niższa niż trwały zysk (${percent(expectedEarnings / Math.max(1, value.normalizedEbitda) - 1)})`);
    if (demandChange > 0.03) good.push(`rosnące zamówienia w branży (${percent(demandChange)})`);
    if (demandChange < -0.03) bad.push(`malejące zamówienia w branży (${percent(demandChange)})`);
    if (utilisation > 0.92) good.push('zakład pracuje prawie na pełnych mocach');
    if (firm.reports.length && utilisation < 0.7) bad.push('niewykorzystane moce');
    if (firm.condition < 0.85 * FULL_CONDITION) bad.push('zużyta infrastruktura');
    if (failureRisk > 0.15) bad.push(`ryzyko awarii w horyzoncie ok. ${Math.round(failureRisk * 100)}%`);
    if (firm.arrears > 0) bad.push('zaległości płatnicze');
    if (debtShare > 0.25) bad.push(`wysoki dług (${Math.round(debtShare * 100)}% wartości)`);
    if (firm.corp?.projects.some((x) => x.closed === undefined)) good.push('inwestycja w toku');
    if (outlook.cause?.label) (outlook.expected < outlook.calm ? bad : good).push(outlook.cause.label.toLowerCase());
    return {
      firmId: f.id, value: value.price, earnings: value.normalizedEbitda, expectedEarnings, profitability,
      expectedReturn: outlook.expected, downside: outlook.downside, demandChange, utilisation, debt, debtShare, failureRisk,
      premium: last && value.price > 0 ? last.price / value.price - 1 : 0, good, bad,
    };
  });
  return { horizon: assessment.horizon, list };
}
