/**
 * Health of the large world over years: output, households, firms, competitors.
 *
 *   npx tsx scripts/lab/world.ts [weeks] [seeds] [balance]
 */
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { getBalance, worldFor } from '../../src/engine/config/versions';
import { profile } from '../../src/engine/corp/profile';
import { checkInvariants } from '../../src/engine/invariants';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { GameState, SectorReport } from '../../src/engine/types';

const [weeks = '156', seeds = '3', version = 'world01'] = process.argv.slice(2);
const balance = getBalance(version);
const world = worldFor(version);
const base = balance.sectors;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

for (let seed = 1; seed <= Number(seeds); seed++) {
  let s: GameState = createGame({ scenarioId: CAREER_SCENARIO, seed: `health-${seed}`, balanceVersion: version, turns: null });
  const startUnits = world.firmIds.reduce((a, id) => a + profile(balance, s.firms[id]).units, 0);
  let first = 0;
  let window: { output: number; use: number; orders: number; met: number; imports: number; levy: number; trades: number; n: number };
  const empty = () => ({ output: 0, use: 0, orders: 0, met: 0, imports: 0, levy: 0, trades: 0, n: 0 });
  window = empty();
  console.log(`seed ${seed}`);
  for (let week = 1; week <= Number(weeks); week++) {
    s = resolveTurn(s, []);
    // Output valued at base prices, so sectors with different units can be added.
    let output = 0, capacity = 0;
    for (const sector of world.sectorIds) {
      const report: SectorReport = s.sectorReports.at(-1)![sector];
      output += (report.produced / 1e6) * base[sector].basePrice;
      window.orders += (report.desired / 1e6) * base[sector].basePrice;
      window.met += ((report.delivered + (report.imported ?? 0)) / 1e6) * base[sector].basePrice;
      window.imports += ((report.imported ?? 0) / 1e6) * base[sector].basePrice;
    }
    for (const id of world.firmIds) {
      const r = s.firms[id].reports.at(-1)!;
      capacity += (r.capacity / 1e6) * base[world.firm(id).sector].basePrice;
      window.levy += r.levy;
    }
    if (week === 1) first = output;
    window.output += output;
    window.use += output / capacity;
    window.trades += s.market!.trades.filter((t) => t.turn === week).length;
    window.n++;
    if (week % 26 && week !== Number(weeks)) continue;
    checkInvariants(s);
    const values = s.valuationHistory.at(-1)!;
    const owners = new Map<string, number>();
    for (const id of world.firmIds) {
      const c = s.firms[id].controller;
      if (c) owners.set(c, (owners.get(c) ?? 0) + 1);
    }
    const margins = world.firmIds.map((id) => values[id].normalizedEbitda / Math.max(1, values[id].equity));
    console.log(JSON.stringify({
      week,
      output: Math.round((100 * window.output) / window.n / first),
      use: Math.round((100 * window.use) / window.n),
      supplied: Math.round((100 * window.met) / window.orders),
      imports: +((100 * window.imports) / window.met).toFixed(1),
      hhCash: Math.round(s.accounts.households / 1e5),
      hhIncome: Math.round((s.households?.income ?? 0) / 1e5),
      capacity: Math.round((100 * world.firmIds.reduce((a, id) => a + profile(balance, s.firms[id]).units, 0)) / startUnits),
      yieldMed: +(100 * median(margins)).toFixed(2),
      loss: margins.filter((m) => m <= 0).length,
      arrears: world.firmIds.filter((id) => s.firms[id].arrears > 0).length,
      idle: world.firmIds.filter((id) => s.firms[id].reports.at(-1)!.output === 0).length,
      projects: world.firmIds.reduce((a, id) => a + (s.firms[id].corp?.projects.length ?? 0), 0),
      controlled: [...owners.values()].reduce((a, b) => a + b, 0),
      owners: owners.size,
      topOwner: Math.max(0, ...owners.values()),
      trades: Math.round(window.trades / window.n),
      levyPerWeek: Math.round(window.levy / window.n / 100),
      cycle: s.world?.cycle.phase,
    }));
    window = empty();
  }
}
