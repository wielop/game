/**
 * ECO-13B: who pays whom. Runs one career without a player and adds up every
 * transaction of the books by group of accounts, with the balances of the groups
 * and the health of the economy along the way.
 *
 *   npx tsx scripts/lab/flows.ts <variant> [weeks] [seed] [out.json]
 *
 * Variants are listed in `variants.ts`.
 */
import { writeFileSync } from 'node:fs';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { economyWeek } from '../../src/engine/economy';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { EconomyWeek, GameState } from '../../src/engine/types';
import { variant } from './variants';

const [name = 'world02', weeksArg = '52', seed = '1', out] = process.argv.slice(2);
const weeks = Number(weeksArg);
const version = variant(name);

const SYSTEM: Record<string, string> = {
  households: 'gospodarstwa', external: 'zagranica', marketFund: 'animator', savingsFund: 'fundusz',
  escrow: 'depozyt', government: 'publiczny', unionBank: 'nieaktywne', sterlingCapital: 'nieaktywne',
};

let s: GameState = createGame({ scenarioId: CAREER_SCENARIO, seed: `eco13b-${seed}`, balanceVersion: version, turns: null });
const investors = new Set<string>(worldOf(balanceOf(s)).investorIds);
const group = (id: string) => SYSTEM[id] ?? (investors.has(id) ? 'inwestorzy' : 'spolki');

const balances = (state: GameState) => {
  const result: Record<string, number> = {};
  for (const [id, cash] of Object.entries(state.accounts)) result[group(id)] = (result[group(id)] ?? 0) + cash / 100;
  return result;
};

const flows: Record<string, number> = {};
const history: EconomyWeek[] = [];
const marks: Record<number, unknown> = {};
const counts = { tendersDone: 0, tendersFailed: 0, offeringsDone: 0, arrearsWeeks: 0, lossWeeks: 0, firmWeeks: 0, trades: 0, fundDry: 0, ms: 0 };
const mark = (week: number) => {
  const firms = Object.values(s.firms);
  const holders: Record<string, number> = {};
  for (const [id, book] of Object.entries(s.shares)) {
    if (!s.firms[id]) continue;
    const total = Object.values(book).reduce((a, n) => a + n, 0);
    for (const [owner, n] of Object.entries(book)) holders[group(owner)] = (holders[group(owner)] ?? 0) + n / total / firms.length;
  }
  const wealth = [...investors].filter((i) => i !== 'player').map((i) => (s.wealthHistory.at(-1)!.values[i].score ?? 0) / 100).sort((a, b) => a - b);
  const cash = [...investors].map((i) => s.accounts[i] / 100).sort((a, b) => b - a);
  const total = cash.reduce((a, b) => a + b, 0);
  marks[week] = {
    cash: balances(s),
    ownership: holders,
    companies: firms.length,
    controlled: firms.filter((f) => f.controller).length,
    arrears: firms.filter((f) => f.arrears > 0).length,
    losing: firms.filter((f) => (f.reports.at(-1)?.ebitda ?? 0) < 0).length,
    medianWealth: wealth[wealth.length >> 1],
    richest: wealth.at(-1),
    topCashShare: total > 0 ? cash[0] / total : 0,
    investorCash: total,
  };
};
mark(0);
for (let week = 1; week <= weeks; week++) {
  const at = performance.now();
  s = resolveTurn(s, []);
  counts.ms += performance.now() - at;
  for (let i = s.ledger.length - 1; i >= 0 && s.ledger[i].turn >= week; i--) {
    const t = s.ledger[i];
    if (t.turn !== week) continue;
    const key = `${group(t.from)}>${group(t.to)}:${t.reason}`;
    flows[key] = (flows[key] ?? 0) + t.amount / 100;
  }
  history.push(economyWeek(balanceOf(s), s, week));
  for (const t of s.tenders ?? []) {
    if (t.made === week - 1 && t.status === 'completed') counts.tendersDone++;
    if (t.made === week - 1 && t.status === 'failed') counts.tendersFailed++;
  }
  for (const o of s.offerings ?? []) if (o.made === week - 1 && o.status === 'completed') counts.offeringsDone++;
  for (const f of Object.values(s.firms)) {
    const r = f.reports.at(-1);
    if (!r || r.turn !== week) continue;
    counts.firmWeeks++;
    if (r.arrears > 0) counts.arrearsWeeks++;
    if (r.ebitda < 0) counts.lossWeeks++;
  }
  counts.trades += s.market!.trades.filter((t) => t.turn === week).reduce((a, t) => a + t.shares, 0);
  if (s.accounts.marketFund <= balanceOf(s).exchange!.fund.reserve) counts.fundDry++;
  if (week % 26 === 0 || week === weeks) mark(week);
}

const part = (from: number, to: number, f: (w: EconomyWeek) => number) => {
  const rows = history.slice(from, to);
  return rows.reduce((a, w) => a + f(w), 0) / Math.max(1, rows.length);
};
const n = Math.min(26, Math.floor(weeks / 2));
const index = (f: (w: EconomyWeek) => number) => (100 * part(weeks - n, weeks, f)) / part(1, 9, f);
const world = worldOf(balanceOf(s));
const result = {
  variant: name,
  weeks,
  seed,
  macro: {
    consumption: index((w) => w.realConsumption),
    // Without what households buy abroad.
    domesticConsumption: index((w) => w.realConsumption - Math.round((w.flows.consumerImports ?? 0) / (balanceOf(s).households?.imports?.markup ?? 1))),
    exports: index((w) => w.realExports),
    wages: index((w) => w.wages),
    income: index((w) => w.wages + (w.flows.serviceWages ?? 0) + (w.flows.capitalIncome ?? 0)),
    output: index((w) => w.grossOutput),
    prices: part(weeks - n, weeks, (w) => w.priceIndex),
    utilisation: 100 * part(weeks - n, weeks, (w) => w.utilisation),
    capacity: (100 * world.firmIds.reduce((a, id) => a + (s.firms[id].reports.at(-1)?.capacity ?? 0), 0)) /
      world.firmIds.reduce((a, id) => a + (s.firms[id].reports[0]?.capacity ?? 0), 0),
    wagesLevel: part(weeks - n, weeks, (w) => w.wages) / 100,
    consumptionLevel: part(weeks - n, weeks, (w) => w.realConsumption) / 100,
    newCompanies: (s.companies ?? []).length,
    controlled: Object.values(s.firms).filter((f) => f.controller).length,
    arrearsWeeks: (100 * counts.arrearsWeeks) / counts.firmWeeks,
    lossWeeks: (100 * counts.lossWeeks) / counts.firmWeeks,
    tradedShares: counts.trades / weeks,
    makerDry: (100 * counts.fundDry) / weeks,
    tenders: counts.tendersDone,
    tendersFailed: counts.tendersFailed,
    offerings: counts.offeringsDone,
    msPerWeek: counts.ms / weeks,
  },
  /** Average per week. */
  flows: Object.fromEntries(Object.entries(flows).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round(v / weeks)])),
  marks,
};
const text = JSON.stringify(result, null, 1);
if (out) writeFileSync(out, text);
else console.log(text);
