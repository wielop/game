/**
 * Balance laboratory.
 *
 *   npm run sim:balance -- --configs 0.1.0,<version> --seeds 100 [--prefix balance]
 *        [--strategies hold,random] [--turns 52] [--name report]
 *
 * An experiment can be given inline: --config 'm40={"multiple":40,"upkeep":1}'
 * (repeatable). Identical seeds are used for every configuration. Games run in
 * parallel worker processes. Writes reports/lab/<name>.json and .md.
 */
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { runScenario } from '../../src/engine/turn';
import { LIVING_STRATEGIES, playerOrders, STRATEGIES } from '../strategies';
import { register } from './configs';
import { record, type GameRecord } from './metrics';
import { renderReport } from './report';

const args = process.argv.slice(2);
const options = (name: string) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
const option = (name: string, fallback: string) => options(name)[0] ?? fallback;

export interface Job {
  config: string;
  strategy: string;
  turns: number;
  seeds: number;
  prefix: string;
  scenario: string;
}

if (args[0] === '--worker') {
  const job = JSON.parse(args[1]) as Job;
  const balanceVersion = register(job.config);
  const records: GameRecord[] = Array.from({ length: job.seeds }, (_, i) =>
    record(
      runScenario({ scenarioId: job.scenario, seed: `${job.prefix}-${i}`, balanceVersion, turns: job.turns }, playerOrders(job.strategy)),
    ),
  );
  process.stdout.write(JSON.stringify(records));
} else {
  const configs = [...(options('configs')[0]?.split(',') ?? []), ...options('config')];
  if (configs.length === 0) configs.push('0.1.0');
  const scenario = option('scenario', 'energy-crisis');
  const strategies =
    options('strategies')[0]?.split(',') ??
    Object.keys(STRATEGIES).filter((s) => scenario === 'living-economy' || !(s in LIVING_STRATEGIES));
  const turns = Number(option('turns', '12'));
  const seeds = Number(option('seeds', '100'));
  const prefix = option('prefix', 'balance');
  const name = option('name', 'latest');
  const jobs: Job[] = configs.flatMap((config) =>
    strategies.map((strategy) => ({ config, strategy, turns, seeds, prefix, scenario })),
  );
  const results: Record<string, Record<string, GameRecord[]>> = {};
  const started = performance.now();
  let next = 0;
  const run = (job: Job) =>
    new Promise<GameRecord[]>((resolve, reject) => {
      execFile(
        process.execPath,
        ['--import', 'tsx', fileURLToPath(import.meta.url), '--worker', JSON.stringify(job)],
        { maxBuffer: 256 * 1024 * 1024 },
        (error, stdout, stderr) => (error ? reject(new Error(`${job.config}/${job.strategy}: ${stderr || error.message}`)) : resolve(JSON.parse(stdout))),
      );
    });
  const workers = Math.min(Number(option('workers', '6')), availableParallelism());
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        const label = job.config.split('=')[0];
        (results[label] ??= {})[job.strategy] = await run(job);
      }
    }),
  );
  const labels = configs.map((c) => c.split('=')[0]);
  const header = `Scenariusz ${scenario}, ${turns} tygodni, ${seeds} seedów „${prefix}-*”, ${jobs.length * seeds} gier, ${((performance.now() - started) / 1000).toFixed(0)} s.`;
  const report = renderReport(header, labels, strategies, results);
  const directory = new URL('../../reports/lab/', import.meta.url);
  mkdirSync(directory, { recursive: true });
  writeFileSync(new URL(`${name}.md`, directory), report);
  writeFileSync(new URL(`${name}.json`, directory), JSON.stringify({ header, configs, results }));
  console.log(report);
}
