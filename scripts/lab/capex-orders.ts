/**
 * ECO-13 feasibility prototype (not part of the game). Investment spending leaves
 * the country today. How large would it be as orders for domestic construction,
 * steel and electronics, compared with what those sectors can still produce?
 *
 *   npx tsx scripts/lab/capex-orders.ts [weeks] [seeds]
 */
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { getBalance } from '../../src/engine/config/versions';
import { createGame, resolveTurn } from '../../src/engine/turn';

const [weeks = 104, seeds = 2] = process.argv.slice(2).map(Number);
const balance = getBalance('world01');
/** Assumed split of a unit of investment spending. */
const SPLIT = { construction: 0.5, steel: 0.25, electronics: 0.25 };

for (let seed = 1; seed <= seeds; seed++) {
  let s = createGame({ scenarioId: CAREER_SCENARIO, seed: `capex-${seed}`, turns: null });
  const need: Record<string, number[]> = {};
  const made: Record<string, number[]> = {};
  for (let week = 1; week <= weeks; week++) {
    s = resolveTurn(s, []);
    const capex = s.ledger.filter((t) => t.turn === week && t.reason === 'capex').reduce((a, t) => a + t.amount, 0);
    for (const [sector, share] of Object.entries(SPLIT)) {
      const report = s.sectorReports.at(-1)![sector];
      (need[sector] ??= []).push((capex * share) / balance.sectors[sector].basePrice);
      (made[sector] ??= []).push(report.produced / 1e6);
    }
  }
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  console.log(`seed ${seed}`);
  for (const sector of Object.keys(SPLIT)) {
    const peak = Math.max(...need[sector]);
    console.log(
      `  ${sector}: zamówienia średnio ${mean(need[sector]).toFixed(1)} jedn./tydz. (szczyt ${peak.toFixed(1)}) wobec produkcji ${mean(made[sector]).toFixed(1)} — ${((100 * mean(need[sector])) / mean(made[sector])).toFixed(0)}% (szczyt ${((100 * peak) / mean(made[sector])).toFixed(0)}%)`,
    );
  }
}
