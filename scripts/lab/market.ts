/**
 * Capital market study, short and on common seeds.
 *
 *   npx tsx scripts/lab/market.ts world <config,config> <weeks> <seeds> [prefix]
 *   npx tsx scripts/lab/market.ts dividends <config,config> <weeks> <seeds> [prefix]
 */
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { getBalance } from '../../src/engine/config/versions';
import { FIRMS } from '../../src/engine/config/world';
import { buyCost } from '../../src/engine/exchange';
import { investorWealth, scoreOf } from '../../src/engine/scoring';
import { serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { INVESTOR_IDS, isTrade, type DividendPolicy } from '../../src/engine/types';
import { mean, quantile } from './metrics';

interface Job {
  mode: 'world' | 'dividends';
  config: string;
  weeks: number;
  seed: string;
  firm?: string;
  policy?: DividendPolicy;
}
type Result = Record<string, number>;

function world(job: Job): Result {
  const balance = getBalance(job.config);
  let state = createGame({ scenarioId: 'living-economy', seed: job.seed, balanceVersion: job.config, turns: null });
  let quiet = 0;
  let volume = 0;
  let between = 0;
  let blocks = 0;
  let orders = 0;
  let unfilled = 0;
  let takeovers = 0;
  let time = 0;
  const gaps: number[] = [];
  const ages: number[] = [];
  const control = FIRMS.map(() => '');
  for (let week = 1; week <= job.weeks; week++) {
    const started = performance.now();
    state = resolveTurn(state, []);
    time += performance.now() - started;
    const traded = Object.values(state.volumeHistory.at(-1)!).reduce((a, b) => a + b, 0);
    volume += traded;
    if (traded === 0) quiet++;
    for (const t of state.market?.trades.filter((x) => x.turn === week) ?? []) {
      if (t.buyer !== 'marketFund' && t.seller !== 'marketFund') between += t.shares;
      if (t.kind === 'block') blocks++;
      else gaps.push(Math.abs(t.price / state.valuationHistory.at(-2)![t.firmId].price - 1));
    }
    for (const d of state.decisions) {
      if (d.turn !== week || !isTrade(d.order)) continue;
      orders++;
      if ((d.filledShares ?? 0) === 0) unfilled++;
    }
    FIRMS.forEach((f, i) => {
      const owner = state.firms[f.id].controller ?? '';
      if (owner && owner !== control[i]) takeovers++;
      control[i] = owner;
      if (state.market) ages.push(week - (state.market.last[f.id]?.turn ?? 0));
    });
  }
  const values = state.valuationHistory.at(-1)!;
  const worth = INVESTOR_IDS.slice(1).map((id) => scoreOf(investorWealth(state, id)));
  return {
    quietShare: quiet / job.weeks,
    volume: volume / job.weeks,
    betweenShare: volume ? between / volume : 0,
    blocksPerYear: (blocks / job.weeks) * 52,
    unfilledShare: orders ? unfilled / orders : 0,
    gap: gaps.length ? mean(gaps) : 0,
    quoteAge: ages.length ? quantile(ages, 0.9) : 0,
    takeoversPerYear: (takeovers / job.weeks) * 52,
    controlCost: quantile(FIRMS.map((f) => buyCost(balance.market, values[f.id].price, 51) / 100_000), 0.5),
    fundShares: FIRMS.reduce((a, f) => a + (state.shares[f.id].marketFund ?? 0), 0),
    investorCash: mean(INVESTOR_IDS.slice(1).map((id, i) => state.accounts[id] / Math.max(1, worth[i]))),
    leaderShare: Math.max(...worth) / worth.reduce((a, b) => a + b, 0),
    rivalReturn: mean(worth.map((w) => w / balance.accounts.investor - 1)),
    saveMB: serializeSave({ state, pending: [] }).length / 1e6,
    msPerTurn: time / job.weeks,
  };
}

/** An owner with 60 shares of one company from the start, paying out all or nothing. */
function dividends(job: Job): Result {
  const balance = getBalance(job.config);
  let state = createGame({ scenarioId: 'living-economy', seed: job.seed, balanceVersion: job.config, turns: null });
  const firm = job.firm!;
  const cost = state.valuationHistory[0][firm].price * 60;
  state.shares[firm] = { marketFund: 40, player: 60 };
  state.accounts.external -= cost - state.accounts.player > 0 ? cost - state.accounts.player : 0;
  state.accounts.player = Math.max(state.accounts.player, cost);
  state.accounts.player -= cost;
  state.accounts.marketFund += cost;
  state.openingAccounts = { ...state.accounts };
  state.checkpoint = { ...state.accounts };
  state.firms[firm].controller = 'player';
  const start = investorWealth(state, 'player');
  for (let week = 1; week <= job.weeks; week++) {
    state.firms[firm].controller = 'player';
    state.firms[firm].policy = { dividend: job.policy!, outputLimitPct: 100, maintenance: 'standard' };
    state = resolveTurn(state, []);
  }
  const end = investorWealth(state, 'player');
  return {
    score: scoreOf(end) / scoreOf(start) - 1,
    realizable: end.realizable / start.realizable - 1,
    income: (state.accounts.player - Math.max(0, balance.accounts.investor - cost)) / cost,
  };
}

const [mode = 'world', configsArg = 'dom01,mkt01', weeksArg = '156', seedsArg = '8', prefix = 'val'] = process.argv.slice(2);
if (mode === '--worker') {
  const job = JSON.parse(configsArg) as Job;
  process.stdout.write(JSON.stringify(job.mode === 'world' ? world(job) : dividends(job)));
} else {
  const configs = configsArg.split(',');
  const seeds = Array.from({ length: Number(seedsArg) }, (_, i) => `${prefix}-${i}`);
  const base = configs.flatMap((config) => seeds.map((seed) => ({ mode: mode as Job['mode'], config, weeks: Number(weeksArg), seed })));
  const jobs: Job[] =
    mode === 'world'
      ? base
      : base.flatMap((j) => ['nord', 'terra', 'atlas', 'greenfield'].flatMap((firm) => (['retain', 'maximize'] as const).map((policy) => ({ ...j, firm, policy }))));
  const results: (Job & { r: Result })[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(6, availableParallelism()) }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        const r = await new Promise<Result>((resolve, reject) =>
          execFile(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--worker', JSON.stringify(job)],
            (error, stdout, stderr) => (error ? reject(new Error(`${job.config}/${job.seed}: ${stderr || error.message}`)) : resolve(JSON.parse(stdout)))),
        );
        results.push({ ...job, r });
      }
    }),
  );
  const keys = Object.keys(results[0].r);
  const columns = mode === 'world' ? configs : configs.flatMap((c) => [`${c} retain`, `${c} maximize`]);
  const group = (column: string) => {
    const [config, policy] = column.split(' ');
    return results.filter((x) => x.config === config && (!policy || x.policy === policy));
  };
  const report = [
    `${mode}, ${weeksArg} tygodni, ${seedsArg} seedów „${prefix}-*”.`,
    '',
    `| Miara | ${columns.join(' | ')} |`,
    `|---|${columns.map(() => '---').join('|')}|`,
    ...keys.map((k) => `| ${k} | ${columns.map((c) => mean(group(c).map((x) => x.r[k])).toFixed(3)).join(' | ')} |`),
  ].join('\n');
  mkdirSync(new URL('../../reports/lab/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../../reports/lab/market-${mode}-${weeksArg}.md`, import.meta.url), `${report}\n`);
  console.log(report);
}
