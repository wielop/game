/**
 * CORP-01 study, short and on common seeds.
 *
 *   npx tsx scripts/lab/corp.ts world <config,config> <weeks> <seeds>
 *   npx tsx scripts/lab/corp.ts owner <weeks> <seeds>      # what an owner does with a company
 *   npx tsx scripts/lab/corp.ts monopoly <weeks> <seeds>   # both mines throttled, with and without imports
 */
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { deriveBalance } from '../../src/engine/config/balance';
import { CORP01 } from '../../src/engine/config/corp01';
import { getBalance, registerBalance } from '../../src/engine/config/versions';
import { FIRMS } from '../../src/engine/config/world';
import { profile } from '../../src/engine/corp/profile';
import { openProject, quoteProject } from '../../src/engine/corp/projects';
import { isShortage, supplied } from '../../src/engine/intelligence';
import { investorWealth, scoreOf } from '../../src/engine/scoring';
import { serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { INVESTOR_IDS, SECTOR_IDS, type FirmPolicy, type GameState, type Order, type ProjectType } from '../../src/engine/types';
import { mean } from './metrics';

registerBalance(deriveBalance(CORP01, 'lab:no-imports', 'no-imports', { corp: { ...CORP01.corp!, imports: {} } }));
for (const units of [4, 6, 12]) {
  const imports = { ore: { ...CORP01.corp!.imports.ore!, units } };
  registerBalance(deriveBalance(CORP01, `lab:imports-${units}`, `imports-${units}`, { corp: { ...CORP01.corp!, imports } }));
}

interface Job {
  mode: 'world' | 'owner' | 'monopoly';
  config: string;
  weeks: number;
  seed: string;
  firm?: string;
  strategy?: string;
}
type Result = Record<string, number>;

const base: FirmPolicy = { dividend: 'standard', outputLimitPct: 100, maintenance: 'standard' };
export const OWNERS: Record<string, { policy: FirmPolicy; projects: ProjectType[]; worn?: boolean }> = {
  'maks. dywidendy': { policy: { ...base, dividend: 'maximize' }, projects: [] },
  'rezerwy': { policy: { ...base, dividend: 'retain' }, projects: [] },
  'rozbudowa': { policy: base, projects: ['expansion-s'] },
  'automatyzacja': { policy: base, projects: ['automation', 'efficiency'] },
  'zarząd: rentowność': { policy: { ...base, delegated: true, mandate: 'profit' }, projects: [] },
  'zarząd: wzrost': { policy: { ...base, delegated: true, mandate: 'growth' }, projects: [] },
  'zużyta: dywidendy': { policy: { ...base, dividend: 'maximize' }, projects: [], worn: true },
  'zużyta: remont i modernizacja': { policy: base, projects: ['overhaul', 'automation'], worn: true },
};

/** Gives the player 60 shares of the companies on the opening books. */
function takeOver(state: GameState, firms: string[]): void {
  for (const id of firms) {
    const cost = state.valuationHistory[0][id].price * 60;
    state.shares[id] = { marketFund: 40, player: 60 };
    state.accounts.external -= Math.max(0, cost - state.accounts.player);
    state.accounts.player = Math.max(state.accounts.player, cost) - cost;
    state.accounts.marketFund += cost;
    state.firms[id].controller = 'player';
  }
  state.openingAccounts = { ...state.accounts };
  state.checkpoint = { ...state.accounts };
}

function owner(job: Job): Result {
  const strategy = OWNERS[job.strategy!];
  const balance = getBalance(job.config);
  let state = createGame({ scenarioId: 'living-economy', seed: job.seed, balanceVersion: job.config, turns: null });
  const firm = job.firm!;
  takeOver(state, [firm]);
  if (strategy.worn) state.firms[firm].condition = 750_000;
  const start = scoreOf(investorWealth(state, 'player'));
  for (let week = 1; week <= job.weeks; week++) {
    // The study keeps the company in the player's hands, whatever the rivals buy.
    state.firms[firm].controller = 'player';
    state.firms[firm].policy = strategy.policy;
    const orders: Order[] = [];
    if (state.shares[firm].player! >= balance.market.controlThreshold && !openProject(state.firms[firm])) {
      const next = strategy.projects.find((type) => {
        const quote = quoteProject(balance, state.firms[firm], type);
        return !('reason' in quote) && state.accounts[firm] > 0.6 * quote.cost;
      });
      if (next) orders.push({ type: 'project', firmId: firm, project: next });
    }
    state = resolveTurn(state, orders);
  }
  return {
    gain: scoreOf(investorWealth(state, 'player')) / start - 1,
    capex: (state.firms[firm].corp?.capex ?? 0) / 100_000,
    units: profile(balance, state.firms[firm]).units / profile(balance, firm).units,
    output: mean(state.firms[firm].reports.slice(-26).map((r) => r.output / 1e6)),
    firmCash: state.accounts[firm] / 100_000,
  };
}

function monopoly(job: Job): Result {
  let state = createGame({ scenarioId: 'living-economy', seed: job.seed, balanceVersion: job.config, turns: null });
  takeOver(state, ['titan', 'terra']);
  const start = scoreOf(investorWealth(state, 'player'));
  const ore: number[] = [];
  const steel: number[] = [];
  const mines: number[] = [];
  let imported = 0;
  for (let week = 1; week <= job.weeks; week++) {
    for (const id of ['titan', 'terra']) {
      state.firms[id].controller = 'player';
      state.firms[id].policy = { ...base, dividend: 'maximize', outputLimitPct: job.strategy === 'dławienie' ? 50 : 100 };
    }
    state = resolveTurn(state, []);
    const r = state.sectorReports.at(-1)!;
    ore.push(r.ore.price / 100);
    steel.push(r.steel.produced / 1e6);
    imported += (r.ore.imported ?? 0) / 1e6;
    mines.push((state.firms.titan.reports.at(-1)!.ebitda + state.firms.terra.reports.at(-1)!.ebitda) / 100);
  }
  return {
    orePrice: mean(ore),
    steelOutput: mean(steel),
    mineProfit: mean(mines),
    imports: imported / job.weeks,
    ownerGain: scoreOf(investorWealth(state, 'player')) / start - 1,
  };
}

function world(job: Job): Result {
  const balance = getBalance(job.config);
  let state = createGame({ scenarioId: 'living-economy', seed: job.seed, balanceVersion: job.config, turns: null });
  let shortage = 0;
  let output = 0;
  let imported = 0;
  let takeovers = 0;
  let levy = 0;
  let time = 0;
  let projects = 0;
  let idle = 0;
  const control = FIRMS.map(() => '');
  for (let week = 1; week <= job.weeks; week++) {
    const started = performance.now();
    state = resolveTurn(state, []);
    time += performance.now() - started;
    const sectors = state.sectorReports.at(-1)!;
    shortage += SECTOR_IDS.filter((s) => isShortage(sectors[s].desired, supplied(sectors[s]))).length;
    imported += (sectors.ore.imported ?? 0) / 1e6;
    for (const t of state.ledger) {
      if (t.turn === week && t.reason === 'circulation') levy += t.amount;
      if (t.turn === week && t.reason === 'capex' && t.ref.startsWith(`P${week}`)) projects++;
    }
    FIRMS.forEach((f, i) => {
      const r = state.firms[f.id].reports.at(-1)!;
      output += r.output / 1e6;
      if (r.capacity > 0 && r.output / r.capacity < 0.7) idle++;
      const who = state.firms[f.id].controller ?? '';
      if (who && who !== control[i]) takeovers++;
      control[i] = who;
    });
  }
  const worth = INVESTOR_IDS.slice(1).map((id) => scoreOf(investorWealth(state, id)));
  const firms = FIRMS.map((f) => state.firms[f.id]);
  const nominal = FIRMS.reduce((a, f) => a + f.capacity, 0);
  return {
    shortagesPerWeek: shortage / job.weeks,
    outputPerWeek: output / job.weeks,
    idleShare: idle / (job.weeks * FIRMS.length),
    importsPerWeek: imported / job.weeks,
    projectsPerYear: (projects / job.weeks) * 52,
    capexTotal: firms.reduce((a, f) => a + (f.corp?.capex ?? 0), 0) / 100_000,
    capacityVsBase: firms.reduce((a, f) => a + profile(balance, f).units, 0) / nominal,
    wageVsBase: mean(firms.map((f) => profile(balance, f).wage / profile(balance, f.id).wage)),
    takeoversPerYear: (takeovers / job.weeks) * 52,
    leaderShare: Math.max(...worth) / worth.reduce((a, b) => a + b, 0),
    firmCash: FIRMS.reduce((a, f) => a + state.accounts[f.id], 0) / 100_000,
    investorCash: INVESTOR_IDS.slice(1).reduce((a, id) => a + state.accounts[id], 0) / 100_000,
    levyPerWeek: levy / job.weeks / 100_000,
    householdCash: state.accounts.households / 100_000,
    wagesPerWeek: mean(firms.map((f) => mean(f.reports.slice(-26).map((r) => r.wages)))) * FIRMS.length / 100_000,
    collapsed: output / job.weeks < 0.55 * nominal ? 1 : 0,
    saveMB: serializeSave({ state, pending: [] }).length / 1e6,
    msPerTurn: time / job.weeks,
  };
}

const args = process.argv.slice(2);
if (args[0] === '--worker') {
  const job = JSON.parse(args[1]) as Job;
  process.stdout.write(JSON.stringify(job.mode === 'world' ? world(job) : job.mode === 'owner' ? owner(job) : monopoly(job)));
} else {
  const mode = args[0] as Job['mode'];
  const configs = mode === 'world' ? args[1].split(',') : [];
  const [weeks, seedCount] = (mode === 'world' ? args.slice(2) : args.slice(1)).map(Number);
  const seeds = Array.from({ length: seedCount }, (_, i) => `val-${i}`);
  const jobs: Job[] = seeds.flatMap((seed): Job[] => {
    if (mode === 'world') return configs.map((config) => ({ mode, config, weeks, seed }));
    if (mode === 'owner') {
      return ['nord', 'terra', 'atlas', 'greenfield', 'metro'].flatMap((firm) =>
        Object.keys(OWNERS).map((strategy) => ({ mode, config: 'corp01', weeks, seed, firm, strategy })),
      );
    }
    return ['lab:no-imports', 'lab:imports-4', 'lab:imports-6', 'corp01', 'lab:imports-12'].flatMap((config) => ['pełna', 'dławienie'].map((strategy) => ({ mode, config, weeks, seed, strategy })));
  });
  const results: (Job & { r: Result })[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(6, availableParallelism()) }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        const r = await new Promise<Result>((resolve, reject) =>
          execFile(
            process.execPath,
            ['--import', 'tsx', fileURLToPath(import.meta.url), '--worker', JSON.stringify(job)],
            (error, stdout, stderr) => (error ? reject(new Error(`${job.config}/${job.seed}: ${stderr || error.message}`)) : resolve(JSON.parse(stdout))),
          ),
        );
        results.push({ ...job, r });
      }
    }),
  );
  const keys = Object.keys(results[0].r);
  const label = (j: Job) => (mode === 'world' ? j.config : mode === 'owner' ? j.strategy! : `${j.config} / ${j.strategy}`);
  const columns = [...new Set(jobs.map(label))];
  const cell = (column: string, key: string, firm?: string) =>
    mean(results.filter((x) => label(x) === column && (!firm || x.firm === firm)).map((x) => x.r[key])).toFixed(2);
  // Owner results are read per strategy (rows); the others per configuration (columns).
  const lines =
    mode === 'owner'
      ? [
          `| Strategia | wzrost majątku: średnio | ${['nord', 'terra', 'atlas', 'greenfield', 'metro'].join(' | ')} | nakłady tys. | moce | produkcja | gotówka spółki tys. |`,
          `|${'---|'.repeat(11)}`,
          ...columns.map((c) => `| ${c} | ${cell(c, 'gain')} | ${['nord', 'terra', 'atlas', 'greenfield', 'metro'].map((f) => cell(c, 'gain', f)).join(' | ')} | ${cell(c, 'capex')} | ${cell(c, 'units')} | ${cell(c, 'output')} | ${cell(c, 'firmCash')} |`),
        ]
      : [
          `| Miara | ${columns.join(' | ')} |`,
          `|---|${columns.map(() => '---|').join('')}`,
          ...keys.map((k) => `| ${k} | ${columns.map((c) => cell(c, k)).join(' | ')} |`),
        ];
  const report = [`${mode}, ${weeks} tygodni, ${seedCount} seedów „val-*”.`, '', ...lines].join('\n');
  mkdirSync(new URL('../../reports/lab/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../../reports/lab/corp-${mode}-${weeks}.md`, import.meta.url), `${report}\n`);
  console.log(report);
}
