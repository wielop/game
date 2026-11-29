/**
 * Does neglect pay? One company at a time is forced to a maintenance level (with
 * maximum dividends) for the whole run; everything else stays autonomous.
 *
 *   npx tsx scripts/lab/maintenance.ts <config> <weeks> <seeds> [prefix] [firm,firm]
 */
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { getBalance } from '../../src/engine/config/versions';
import { FIRMS, firmConfig } from '../../src/engine/config/world';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { MaintenanceLevel } from '../../src/engine/types';
import { register } from './configs';
import { mean } from './metrics';

interface Job {
  config: string;
  weeks: number;
  seed: string;
  firms: string[];
  level: MaintenanceLevel;
}
interface Result {
  /** Dividends plus final price, relative to the opening price. */
  holder: number;
  /** Same for every other company: who gains from the owner's choice. */
  others: number;
  upkeep: number;
  repairs: number;
  failures: number;
  output: number;
  condition: number;
}

function play(job: Job): Result {
  const version = register(job.config);
  const balance = getBalance(version);
  let state = createGame({ scenarioId: 'living-economy', seed: job.seed, balanceVersion: version, turns: null });
  const opening = state.valuationHistory[0];
  const paid: Record<string, number> = Object.fromEntries(FIRMS.map((f) => [f.id, 0]));
  let upkeep = 0;
  let repairs = 0;
  let failures = 0;
  let output = 0;
  for (let week = 1; week <= job.weeks; week++) {
    for (const id of job.firms) {
      state.firms[id].controller = 'player';
      state.firms[id].policy = { dividend: 'maximize', outputLimitPct: 100, maintenance: job.level };
    }
    state = resolveTurn(state, []);
    for (const { id } of FIRMS) paid[id] += state.firms[id].reports.at(-1)!.dividends / balance.market.sharesPerFirm;
    for (const id of job.firms) {
      const r = state.firms[id].reports.at(-1)!;
      upkeep += r.maintenance;
      repairs += r.repairs ?? 0;
      output += r.output / 1e6 / firmConfig(id).capacity / job.weeks / job.firms.length;
    }
    failures += state.news.filter((n) => n.turn === state.turn && n.event?.type === 'failure' && n.event.phase === 'active' && job.firms.includes(n.event.firmIds[0])).length;
  }
  const value = (ids: string[]) =>
    mean(ids.map((id) => (paid[id] + state.valuationHistory.at(-1)![id].price) / opening[id].price - 1));
  return {
    holder: value(job.firms),
    others: value(FIRMS.map((f) => f.id).filter((id) => !job.firms.includes(id))),
    upkeep: upkeep / 100,
    repairs: repairs / 100,
    failures,
    output,
    condition: mean(job.firms.map((id) => state.firms[id].condition / 1e6)),
  };
}

const [spec = 'dom01', weeksArg = '156', seedsArg = '10', prefix = 'tune', groupsArg = 'nord,terra,global,atlas,greenfield,metro,terra+titan'] =
  process.argv.slice(2);

if (spec === '--worker') {
  process.stdout.write(JSON.stringify(play(JSON.parse(weeksArg) as Job)));
} else {
  const groups = groupsArg.split(',').map((g) => g.split('+'));
  const levels: MaintenanceLevel[] = ['none', 'reduced', 'standard', 'intensive'];
  const jobs: Job[] = groups.flatMap((firms) =>
    levels.flatMap((level) =>
      Array.from({ length: Number(seedsArg) }, (_, i) => ({ config: spec, weeks: Number(weeksArg), seed: `${prefix}-${i}`, firms, level })),
    ),
  );
  const results: (Job & Result)[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(6, availableParallelism()) }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        const result = await new Promise<Result>((resolve, reject) =>
          execFile(
            process.execPath,
            ['--import', 'tsx', fileURLToPath(import.meta.url), '--worker', JSON.stringify(job)],
            (error, stdout, stderr) => (error ? reject(new Error(stderr || error.message)) : resolve(JSON.parse(stdout))),
          ),
        );
        results.push({ ...job, ...result });
      }
    }),
  );
  const pct = (v: number) => `${(v * 100).toFixed(0)}%`;
  const lines = [
    `Konfiguracja ${spec.split('=')[0]}, ${weeksArg} tygodni, ${seedsArg} wspólnych seedów „${prefix}-*”.`,
    '',
    '| Spółka (pod przymusem) | Konserwacja | Udziałowiec: dywidendy + kurs | Pozostałe spółki | Lepsze niż standard (seedy) | Awarie | Naprawy $ | Konserwacja $ | Produkcja / moce | Stan końcowy |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const firms of groups) {
    const of = (level: MaintenanceLevel) =>
      results.filter((r) => r.level === level && r.firms.join('+') === firms.join('+')).sort((a, b) => a.seed.localeCompare(b.seed));
    const standard = of('standard');
    for (const level of levels) {
      const g = of(level);
      const wins = g.filter((r, i) => r.holder > standard[i].holder + 1e-9).length;
      lines.push(
        `| ${firms.join(' + ')} | ${level} | ${pct(mean(g.map((r) => r.holder)))} | ${pct(mean(g.map((r) => r.others)))} | ${level === 'standard' ? '—' : `${wins}/${g.length}`} | ${mean(g.map((r) => r.failures)).toFixed(1)} | ${Math.round(mean(g.map((r) => r.repairs)))} | ${Math.round(mean(g.map((r) => r.upkeep)))} | ${pct(mean(g.map((r) => r.output)))} | ${pct(mean(g.map((r) => r.condition)))} |`,
      );
    }
  }
  const report = `${lines.join('\n')}\n`;
  mkdirSync(new URL('../../reports/lab/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../../reports/lab/maintenance-${spec.split('=')[0]}-${prefix}-${weeksArg}.md`, import.meta.url), report);
  console.log(report);
}
