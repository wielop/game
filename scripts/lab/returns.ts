/**
 * D-39: where eight-week returns on shares come from, and whether opening
 * valuations are low. One career without player orders.
 *
 *   npx tsx scripts/lab/returns.ts [weeks] [seed] [balance]
 */
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { sharesOf } from '../../src/engine/shares';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { Valuation } from '../../src/engine/types';

const [weeks = '104', seed = '1', version = 'fin05'] = process.argv.slice(2);
let s = createGame({ scenarioId: CAREER_SCENARIO, seed: `ret-${seed}`, balanceVersion: version, turns: null });
const ids = worldOf(balanceOf(s)).firmIds;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const opening = { ...s.valuationHistory[0] };
const earned: Record<string, number[]> = {};
let from: Record<string, Valuation> = opening;
let dividends: Record<string, number> = {};
let trades: Record<string, number> = {};
console.log('window | total = dividends + earnings value + assets floor + company cash + stock, debts, other | median total | trade price vs valuation');
for (let week = 1; week <= Number(weeks); week++) {
  s = resolveTurn(s, []);
  for (const id of ids) {
    const r = s.firms[id].reports.at(-1)!;
    (earned[id] ??= []).push(r.ebitda);
    dividends[id] = (dividends[id] ?? 0) + r.dividends / sharesOf(balanceOf(s), s.firms[id]);
  }
  for (const t of s.market!.trades) if (t.turn === week) trades[t.firmId] = t.amount / t.shares;
  if (week % 8) continue;
  const to = s.valuationHistory.at(-1)!;
  const rows = ids.filter((id) => from[id].equity > 0).map((id) => {
    const a = from[id];
    const b = to[id];
    const paid = (dividends[id] ?? 0) * sharesOf(balanceOf(s), s.firms[id]);
    // The enterprise value is the larger of earnings and assets; split its change by which binds.
    const earnings = (b.atAssetFloor ? a.enterpriseValue : b.enterpriseValue) - a.enterpriseValue;
    const floor = b.atAssetFloor ? b.enterpriseValue - a.enterpriseValue : 0;
    const cash = b.cash - a.cash;
    const rest = b.equity - a.equity - earnings - floor - cash;
    return {
      total: (b.equity - a.equity + paid) / a.equity,
      dividends: paid / a.equity, earnings: earnings / a.equity, floor: floor / a.equity, cash: cash / a.equity, rest: rest / a.equity,
      premium: trades[id] ? trades[id] / Math.max(1, b.price) - 1 : undefined,
    };
  });
  const pct = (v: number) => (100 * v).toFixed(1);
  const premiums = rows.flatMap((r) => (r.premium === undefined ? [] : [r.premium]));
  console.log(
    `${week - 7}-${week} | ${pct(mean(rows.map((r) => r.total)))} = ${pct(mean(rows.map((r) => r.dividends)))} + ${pct(mean(rows.map((r) => r.earnings)))} + ${pct(mean(rows.map((r) => r.floor)))} + ${pct(mean(rows.map((r) => r.cash)))} + ${pct(mean(rows.map((r) => r.rest)))}` +
      ` | ${pct(median(rows.map((r) => r.total)))} | ${premiums.length ? `${pct(median(premiums))} (${premiums.length})` : '—'}`,
  );
  from = to;
  dividends = {};
  trades = {};
}
const ratio = ids.map((id) => mean(earned[id].slice(8, 52)) / Math.max(1, opening[id].normalizedEbitda));
console.log('weekly operating result of weeks 9-52 over the opening estimate: median', median(ratio).toFixed(2), 'firms above 1:', ratio.filter((r) => r > 1).length, 'of', ratio.length);
console.log('opening valuations at the asset floor:', ids.filter((id) => opening[id].atAssetFloor).length, '; median opening value/earnings multiple', median(ids.map((id) => opening[id].equity / Math.max(1, opening[id].normalizedEbitda))).toFixed(0), '; at the end', median(ids.map((id) => s.valuationHistory.at(-1)![id].equity / Math.max(1, s.valuationHistory.at(-1)![id].normalizedEbitda))).toFixed(0));
