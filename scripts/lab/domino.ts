/**
 * How alive is the economy? Careers without a player (the three competitors trade)
 * measured for events, production, demand, prices, recovery, collapse, stagnation,
 * market liquidity, save size and speed.
 *
 *   npx tsx scripts/lab/domino.ts --configs 'bal01,dom01,calm={"preset":"calm"}' \
 *        --weeks 156 --seeds 24 [--prefix tune] [--name report]
 */
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { getBalance } from '../../src/engine/config/versions';
import { FIRMS, firmConfig } from '../../src/engine/config/world';
import { serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { SECTOR_IDS, type GameState } from '../../src/engine/types';
import { register } from './configs';
import { mean, quantile } from './metrics';

export interface DominoRecord {
  weeks: number;
  events: Record<string, number>;
  /** Announced weeks from start to end, per event. */
  durations: number[];
  systemic: number;
  severe: number;
  signals: number;
  signalHits: Record<string, [number, number]>;
  warned: [number, number];
  delayedRepairs: number;
  /** Weekly total output relative to the median of the first 26 weeks. */
  outputMean: number;
  outputSd: number;
  weeksBelow90: number;
  weeksAbove105: number;
  demandSd: number;
  /** Mean absolute weekly change of goods prices and of share prices. */
  goodsMove: number;
  shareMove: number;
  shortageWeeks: number;
  /** Shortages (sector-weeks) by root cause. */
  shortageCauses: { event: number; owner: number; wear: number; other: number };
  /** Output limit changes by owners per year. */
  limitChanges: number;
  idleWeeks: number;
  recoveries: number[];
  unrecovered: number;
  collapsed: boolean;
  /** No event and flat output throughout the last 52 weeks. */
  static: boolean;
  soldOutFirms: number;
  firstSoldOut: number | null;
  noTradeShare: number;
  trades: number;
  bankruptLike: number;
  saveMB: number;
  msPerTurn: number;
  investorReturn: number;
}

const sd = (v: number[]) => Math.sqrt(mean(v.map((x) => (x - mean(v)) ** 2)));

function play(version: string, seed: string, weeks: number, dynamic: boolean): DominoRecord {
  let state: GameState = createGame({
    scenarioId: dynamic ? 'living-economy' : 'energy-crisis',
    seed,
    balanceVersion: version,
    turns: null,
  });
  const balance = getBalance(version);
  const output: number[] = [];
  const demand: number[] = [];
  const goods: number[] = [];
  const shares: number[] = [];
  const events: Record<string, number> = {};
  const durations: number[] = [];
  const open = new Map<string, number>();
  const major: number[] = [];
  const signals: { week: number; key: string; level: number }[] = [];
  const started = new Map<string, number[]>();
  const quiet: boolean[] = [];
  let shortageWeeks = 0;
  const causes = { event: 0, owner: 0, wear: 0, other: 0 };
  const limits: Record<string, number> = {};
  let limitChanges = 0;
  let idleWeeks = 0;
  let delayed = 0;
  let firstSoldOut: number | null = null;
  let noTrade = 0;
  let trades = 0;
  let time = 0;
  const nominal = FIRMS.reduce((a, f) => a + f.capacity, 0);
  const starving: number[] = FIRMS.map(() => 0);

  for (let week = 1; week <= weeks; week++) {
    const before = performance.now();
    state = resolveTurn(state, []);
    time += performance.now() - before;
    const reports = FIRMS.map((f) => state.firms[f.id].reports.at(-1)!);
    output.push(reports.reduce((a, r) => a + r.output / 1e6, 0) / nominal);
    FIRMS.forEach((f, i) => {
      starving[i] = reports[i].output / 1e6 < 0.2 * firmConfig(f.id).capacity ? starving[i] + 1 : 0;
    });
    const sectors = state.sectorReports.at(-1)!;
    demand.push(mean(SECTOR_IDS.flatMap((s) => Object.values(sectors[s].finalDemand ?? { external: 1 }))));
    const short = SECTOR_IDS.filter((s) => sectors[s].desired - sectors[s].delivered > 1000).length;
    if (short > 0) shortageWeeks++;
    for (const s of SECTOR_IDS) {
      const r = sectors[s];
      if (r.desired - r.delivered <= 1000) continue;
      if (r.chain[0]?.startsWith('Właściciel')) causes.owner++;
      else if (r.causes[0]?.startsWith('wear')) causes.wear++;
      else if (r.causes.length > 0) causes.event++;
      else causes.other++;
    }
    for (const { id } of FIRMS) {
      if ((limits[id] ?? 100) !== state.firms[id].policy.outputLimitPct) limitChanges++;
      limits[id] = state.firms[id].policy.outputLimitPct;
    }
    if (reports.some((r) => r.output < 0.7 * r.capacity)) idleWeeks++;
    const [p0, p1] = state.priceHistory.slice(-2);
    goods.push(mean(SECTOR_IDS.map((s) => Math.abs(p1[s] / p0[s] - 1))));
    const [v0, v1] = state.valuationHistory.slice(-2);
    shares.push(mean(FIRMS.map((f) => (v0[f.id].price > 0 ? Math.abs(v1[f.id].price / v0[f.id].price - 1) : 0))));
    const volume = Object.values(state.volumeHistory.at(-1)!).reduce((a, b) => a + b, 0);
    if (volume === 0) noTrade++;
    trades += volume;
    if (firstSoldOut === null && FIRMS.some((f) => !state.shares[f.id].marketFund)) firstSoldOut = week;
    for (const n of state.news) {
      if (n.turn !== state.turn) continue;
      if (n.signal) signals.push({ week, key: `${n.signal.type}:${n.signal.target}`, level: n.signal.level });
      const e = n.event;
      if (!e) continue;
      if (e.phase === 'active') {
        events[e.type] = (events[e.type] ?? 0) + 1;
        open.set(e.shockId, e.start);
        if (e.severity === 'severe' || e.type === 'systemic-crisis') major.push(e.start);
      } else if (e.phase === 'delayed') delayed++;
      else if (e.phase === 'resolved') durations.push(week - e.start + 1);
    }
    for (const shock of state.world?.shocks ?? []) {
      if (shock.created !== week) continue;
      const key = `${shock.type}:${shock.target}`;
      started.set(key, [...(started.get(key) ?? []), week]);
    }
    quiet.push(!(state.world?.shocks.some((s) => s.active) ?? false));
  }

  const usual = quantile(output.slice(0, Math.min(26, weeks)), 0.5);
  const relative = output.map((o) => o / usual);
  // Recovery: weeks until output returns to 97% of its level before a severe event.
  const recoveries: number[] = [];
  let unrecovered = 0;
  for (const start of major) {
    if (start < 9) continue;
    const level = mean(output.slice(start - 9, start - 1));
    const dip = output.slice(start - 1, start + 11).findIndex((o) => o < 0.97 * level);
    if (dip < 0) continue;
    const from = start - 1 + dip;
    const back = output.slice(from).findIndex((o) => o >= 0.97 * level);
    if (back >= 0) recoveries.push(back);
    else if (weeks - from > 26) unrecovered++;
  }
  const levels = Object.fromEntries(
    (balance.dynamics?.levels ?? []).map((level, i) => {
      const mine = signals.filter((s) => s.level === i);
      return [level.name, [mine.filter((s) => started.get(s.key)?.includes(s.week)).length, mine.length] as [number, number]];
    }),
  );
  const marked = new Set(signals.map((s) => `${s.key}@${s.week}`));
  const all = [...started].flatMap(([key, ws]) => ws.map((w) => `${key}@${w}`));
  const tail = relative.slice(-52);
  const tailStart = Math.max(0, weeks - 26);
  return {
    weeks,
    events,
    durations,
    systemic: events['systemic-crisis'] ?? 0,
    severe: major.length,
    signals: signals.length,
    signalHits: levels,
    warned: [all.filter((k) => marked.has(k)).length, all.length],
    delayedRepairs: delayed,
    outputMean: mean(relative),
    outputSd: sd(relative),
    weeksBelow90: relative.filter((o) => o < 0.9).length / weeks,
    weeksAbove105: relative.filter((o) => o > 1.05).length / weeks,
    demandSd: sd(demand),
    goodsMove: mean(goods),
    shareMove: mean(shares),
    shortageWeeks: shortageWeeks / weeks,
    shortageCauses: causes,
    limitChanges: (limitChanges / weeks) * 52,
    idleWeeks: idleWeeks / weeks,
    recoveries,
    unrecovered,
    collapsed: weeks >= 52 && (mean(relative.slice(tailStart)) < 0.7 || starving.some((s) => s >= 26)),
    static: weeks >= 104 && sd(tail) < 0.015 && quiet.slice(-52).every(Boolean),
    soldOutFirms: FIRMS.filter((f) => !state.shares[f.id].marketFund).length,
    firstSoldOut,
    noTradeShare: noTrade / weeks,
    trades: trades / weeks,
    bankruptLike: FIRMS.filter((f) => state.firms[f.id].arrears > 0 && state.accounts[f.id] === 0).length,
    saveMB: serializeSave({ state, pending: [] }).length / 1e6,
    msPerTurn: time / weeks,
    investorReturn: mean(
      ['kane', 'voss', 'crowe'].map(
        (id) => state.wealthHistory.at(-1)!.values[id as 'kane'].realizable / balance.accounts.investor - 1,
      ),
    ),
  };
}

const args = process.argv.slice(2);
const options = (name: string) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
const option = (name: string, fallback: string) => options(name)[0] ?? fallback;

function table(labels: string[], results: Record<string, DominoRecord[]>): string {
  const f = (v: number, digits = 2) => (Number.isFinite(v) ? v.toFixed(digits) : '—');
  const pct = (v: number) => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '—');
  const total = (r: DominoRecord) => Object.values(r.events).reduce((a, b) => a + b, 0);
  const perYear = (r: DominoRecord, n: number) => (n / r.weeks) * 52;
  const rows: [string, (g: DominoRecord[]) => string][] = [
    ['zdarzeń na rok', (g) => f(mean(g.map((r) => perYear(r, total(r)))))],
    ['w tym awarii na rok', (g) => f(mean(g.map((r) => perYear(r, r.events.failure ?? 0))))],
    ['ciężkich/systemowych na rok', (g) => f(mean(g.map((r) => perYear(r, r.severe))))],
    ['kryzysów systemowych na 10 lat', (g) => f(mean(g.map((r) => perYear(r, r.systemic) * 10)))],
    ['długość zdarzenia: mediana / p90 / maks.', (g) => { const d = g.flatMap((r) => r.durations); return d.length ? `${quantile(d, 0.5)} / ${quantile(d, 0.9)} / ${Math.max(...d)}` : '—'; }],
    ['sygnałów na rok', (g) => f(mean(g.map((r) => perYear(r, r.signals))), 1)],
    ['zdarzenia z ostrzeżeniem', (g) => pct(g.reduce((a, r) => a + r.warned[0], 0) / g.reduce((a, r) => a + r.warned[1], 0))],
    ['trafność sygnałów (poziomy)', (g) => Object.keys(g[0].signalHits).map((k) => `${k} ${pct(g.reduce((a, r) => a + r.signalHits[k][0], 0) / g.reduce((a, r) => a + r.signalHits[k][1], 0))}`).join(', ') || '—'],
    ['naprawy opóźnione na rok', (g) => f(mean(g.map((r) => perYear(r, r.delayedRepairs))))],
    ['produkcja średnio (start = 100%)', (g) => pct(mean(g.map((r) => r.outputMean)))],
    ['zmienność produkcji (odch. std)', (g) => pct(mean(g.map((r) => r.outputSd)))],
    ['tygodnie z produkcją < 90%', (g) => pct(mean(g.map((r) => r.weeksBelow90)))],
    ['tygodnie z produkcją > 105%', (g) => pct(mean(g.map((r) => r.weeksAbove105)))],
    ['zmienność popytu końcowego', (g) => pct(mean(g.map((r) => r.demandSd)))],
    ['śr. tyg. zmiana cen towarów', (g) => pct(mean(g.map((r) => r.goodsMove)))],
    ['śr. tyg. zmiana kursów', (g) => pct(mean(g.map((r) => r.shareMove)))],
    ['tygodnie z niedoborem', (g) => pct(mean(g.map((r) => r.shortageWeeks)))],
    ['przyczyny niedoborów: zdarzenia / limit właściciela / zużycie / inne', (g) => { const total = (k: 'event' | 'owner' | 'wear' | 'other') => g.reduce((a, r) => a + r.shortageCauses[k], 0); const all = total('event') + total('owner') + total('wear') + total('other'); return all ? (['event', 'owner', 'wear', 'other'] as const).map((k) => pct(total(k) / all)).join(' / ') : '—'; }],
    ['zmiany limitu produkcji na rok', (g) => f(mean(g.map((r) => r.limitChanges)), 1)],
    ['tygodnie z niewykorzystanymi mocami (<70%)', (g) => pct(mean(g.map((r) => r.idleWeeks)))],
    ['odbudowa po ciężkim zdarzeniu: mediana / p90 tyg.', (g) => { const d = g.flatMap((r) => r.recoveries); return d.length ? `${quantile(d, 0.5)} / ${quantile(d, 0.9)} (n=${d.length}, nieodbudowane ${g.reduce((a, r) => a + r.unrecovered, 0)})` : '—'; }],
    ['gry z trwałym załamaniem', (g) => pct(g.filter((r) => r.collapsed).length / g.length)],
    ['gry statyczne w ostatnim roku', (g) => (g[0].weeks >= 104 ? pct(g.filter((r) => r.static).length / g.length) : '—')],
    ['spółki bez wolnych udziałów na końcu', (g) => f(mean(g.map((r) => r.soldOutFirms)), 1)],
    ['pierwsza spółka wykupiona (mediana tydz.)', (g) => { const d = g.flatMap((r) => (r.firstSoldOut === null ? [] : [r.firstSoldOut])); return d.length ? `${quantile(d, 0.5)} (w ${d.length}/${g.length} grach)` : 'nigdy'; }],
    ['tygodnie bez żadnej transakcji', (g) => pct(mean(g.map((r) => r.noTradeShare)))],
    ['obrót: udziałów na tydzień', (g) => f(mean(g.map((r) => r.trades)), 1)],
    ['spółki niewypłacalne na końcu', (g) => f(mean(g.map((r) => r.bankruptLike)))],
    ['zwrot rywali (średnio)', (g) => pct(mean(g.map((r) => r.investorReturn)))],
    ['zapis MB: średnio / maks.', (g) => `${f(mean(g.map((r) => r.saveMB)))} / ${f(Math.max(...g.map((r) => r.saveMB)))}`],
    ['ms na turę', (g) => f(mean(g.map((r) => r.msPerTurn)), 0)],
  ];
  return [
    `| Miara | ${labels.join(' | ')} |`,
    `|---|${labels.map(() => '---').join('|')}|`,
    ...rows.map(([name, value]) => `| ${name} | ${labels.map((l) => value(results[l])).join(' | ')} |`),
  ].join('\n');
}

if (args[0] === '--worker') {
  const job = JSON.parse(args[1]) as { config: string; weeks: number; seed: string };
  const version = register(job.config);
  const dynamic = getBalance(version).dynamics !== undefined;
  process.stdout.write(JSON.stringify(play(version, job.seed, job.weeks, dynamic)));
} else {
  const configs = options('configs').flatMap((c) => c.split(';'));
  if (configs.length === 0) configs.push('dom01');
  const weeks = Number(option('weeks', '156'));
  const seeds = Number(option('seeds', '12'));
  const prefix = option('prefix', 'tune');
  const name = option('name', `domino-${weeks}`);
  const labels = configs.map((c) => c.split('=')[0]);
  const jobs = configs.flatMap((config) => Array.from({ length: seeds }, (_, i) => ({ config, weeks, seed: `${prefix}-${i}` })));
  const results: Record<string, DominoRecord[]> = {};
  const started = performance.now();
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(Number(option('workers', '6')), availableParallelism()) }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        const record = await new Promise<DominoRecord>((resolve, reject) =>
          execFile(
            process.execPath,
            ['--import', 'tsx', fileURLToPath(import.meta.url), '--worker', JSON.stringify(job)],
            { maxBuffer: 64 * 1024 * 1024 },
            (error, stdout, stderr) => (error ? reject(new Error(`${job.config}/${job.seed}: ${stderr || error.message}`)) : resolve(JSON.parse(stdout))),
          ),
        );
        (results[job.config.split('=')[0]] ??= []).push(record);
      }
    }),
  );
  const report = `${weeks} tygodni, ${seeds} wspólnych seedów „${prefix}-*”, ${((performance.now() - started) / 1000).toFixed(0)} s.\n\n${table(labels, results)}\n`;
  const directory = new URL('../../reports/lab/', import.meta.url);
  mkdirSync(directory, { recursive: true });
  writeFileSync(new URL(`${name}.md`, directory), report);
  writeFileSync(new URL(`${name}.json`, directory), JSON.stringify({ configs, results }));
  console.log(report);
}
