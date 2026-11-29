/**
 * How the engine scales. Worlds of 24, 100 or 200 companies are built from the
 * 48-company roster (demand and system money scaled with them); they are
 * technical tests, not playable worlds.
 *
 *   npx tsx scripts/lab/perf.ts <12|24|48|100|200> [weeks]
 *   npx tsx scripts/lab/perf.ts profile [weeks]      # costliest functions, 48 companies
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveBalance } from '../../src/engine/config/balance';
import { registerWorld, worldOf } from '../../src/engine/config/world';
import { WORLD48 } from '../../src/engine/config/world48';
import { getBalance, registerBalance } from '../../src/engine/config/versions';
import { deserializeSave, serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { BySector, Cents } from '../../src/engine/types';

/** A balance with `count` companies, or a published one. */
function worldWith(count: number): { version: string; scenario: string } {
  if (count === 12) return { version: 'corp01', scenario: 'living-economy' };
  if (count === 48) return { version: process.env.BALANCE ?? 'world02', scenario: 'expanded-economy' };
  // Synthetic worlds follow the rules of the given balance (today's by default).
  const rules = getBalance(process.env.BALANCE ?? 'world02');
  const scale = count / 48;
  const firms =
    count < 48
      ? // Half the companies per sector, each twice as large: the same economy.
        WORLD48.firms
          .filter((_, i) => i % 4 < count / 12)
          .map((f) => ({ ...f, capacity: f.capacity / (count / 48), fixedCost: f.fixedCost! / (count / 48), cash: f.cash! / (count / 48) }))
      : Array.from({ length: count }, (_, i) => {
          const base = WORLD48.firms[i % 48];
          const copy = Math.floor(i / 48);
          return copy === 0 ? base : { ...base, id: `${base.id}-${copy}`, name: `${base.name} ${copy + 1}` };
        });
  const id = `synthetic-${count}`;
  registerWorld({ ...WORLD48, id, firms });
  const demandScale = count < 48 ? 1 : scale;
  const grow = (group: Partial<BySector<number>>) =>
    Object.fromEntries(Object.entries(group).map(([s, v]) => [s, v! * demandScale]));
  const money = (cents: Cents) => Math.round(cents * demandScale);
  const system = rules.accounts.system;
  registerBalance(
    deriveBalance(rules, id, id, {
      worldId: id,
      finalDemand: { households: grow(rules.finalDemand.households), external: grow(rules.finalDemand.external) },
      accounts: {
        investor: rules.accounts.investor,
        system: { ...system, households: money(system.households), external: money(system.external), marketFund: money(system.marketFund) },
      },
      circulation: {
        households: { ...rules.circulation.households, above: money(rules.circulation.households.above) },
        marketFund: { ...rules.circulation.marketFund, above: money(rules.circulation.marketFund.above) },
      },
      rules: { actionsPerTurn: Math.max(150, 3 * count) },
    }),
  );
  return { version: id, scenario: 'expanded-economy' };
}

function measure(count: number, weeks: number) {
  const { version, scenario } = worldWith(count);
  let state = createGame({ scenarioId: scenario, seed: 'perf', balanceVersion: version, turns: null });
  const times: number[] = [];
  let heap = 0;
  for (let i = 0; i < weeks; i++) {
    const started = performance.now();
    state = resolveTurn(state, []);
    times.push(performance.now() - started);
    heap = Math.max(heap, process.memoryUsage().heapUsed);
  }
  let at = performance.now();
  const text = serializeSave({ state, pending: [] });
  const saving = performance.now() - at;
  at = performance.now();
  deserializeSave(text);
  const loading = performance.now() - at;
  const sorted = [...times].sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  return {
    companies: worldOf(getBalance(version)).firms.length,
    weeks,
    mean: Math.round(times.reduce((a, b) => a + b, 0) / times.length),
    median: Math.round(q(0.5)),
    p95: Math.round(q(0.95)),
    heapMB: Math.round(heap / 1e6),
    saveMB: +(text.length / 1e6).toFixed(2),
    saveMs: Math.round(saving),
    loadMs: Math.round(loading),
  };
}

const [what = '48', weeksArg = '60'] = process.argv.slice(2);
const weeks = Number(weeksArg);
if (what === 'profile') {
  const directory = mkdtempSync(join(tmpdir(), 'cw-prof-'));
  execFileSync(process.execPath, ['--cpu-prof', `--cpu-prof-dir=${directory}`, '--import', 'tsx', fileURLToPath(import.meta.url), '48', String(weeks)]);
  const self = new Map<string, number>();
  let total = 0;
  for (const file of readdirSync(directory)) {
    const profile = JSON.parse(readFileSync(join(directory, file), 'utf8')) as {
      nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number } }[];
      samples: number[];
      timeDeltas: number[];
    };
    const names = new Map(
      profile.nodes.map((n) => [n.id, `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.split('/').slice(-2).join('/')}`]),
    );
    profile.samples.forEach((id, i) => {
      const dt = profile.timeDeltas[i] ?? 0;
      const name = names.get(id)!;
      if (name.startsWith('(idle)')) return;
      total += dt;
      self.set(name, (self.get(name) ?? 0) + dt);
    });
  }
  console.log('| Funkcja | udział czasu własnego |\n|---|---|');
  for (const [name, time] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
    console.log(`| ${name} | ${((time / total) * 100).toFixed(1)}% |`);
  }
} else {
  console.log(JSON.stringify(measure(Number(what), weeks)));
}
