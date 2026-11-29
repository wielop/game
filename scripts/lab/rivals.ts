/**
 * How many competitors and how much starting capital suit the large world.
 *
 *   npx tsx scripts/lab/rivals.ts <rivals> <capital in $> [weeks] [seeds]
 */
import { deriveBalance } from '../../src/engine/config/balance';
import { scenarioConfig, CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { WORLD01 } from '../../src/engine/config/world01';
import { WORLD48 } from '../../src/engine/config/world48';
import { registerWorld } from '../../src/engine/config/world';
import { registerBalance } from '../../src/engine/config/versions';
import { checkInvariants } from '../../src/engine/invariants';
import { createGame, resolveTurn } from '../../src/engine/turn';

const [rivals = 12, capital = 250_000, weeks = 40, seeds = 2] = process.argv.slice(2).map(Number);
const investors = WORLD48.investors.slice(0, rivals + 1);
const id = `rivals-${rivals}-${capital}`;
registerWorld({ ...WORLD48, id, investors });
registerBalance(deriveBalance(WORLD01, id, id, { worldId: id, accounts: { ...WORLD01.accounts, investor: capital * 100 } }));
scenarioConfig(CAREER_SCENARIO).investors = investors.map((i) => i.id);

const sums = { controlled: 0, owners: 0, empty: 0, fundShare: 0, buyable: 0, trades: 0, premium: 0, arrears: 0, ms: 0, richest: 0, poorest: 0 };
for (let seed = 1; seed <= seeds; seed++) {
  let s = createGame({ scenarioId: CAREER_SCENARIO, seed: `rivals-${seed}`, balanceVersion: id, turns: null });
  const started = performance.now();
  for (let i = 0; i < weeks; i++) s = resolveTurn(s, []);
  sums.ms += (performance.now() - started) / weeks;
  checkInvariants(s);
  const firms = Object.keys(s.firms);
  const owned = investors.slice(1).map((i) => firms.filter((f) => s.firms[f].controller === i.id).length);
  sums.controlled += owned.reduce((a, b) => a + b, 0);
  sums.owners += owned.filter((n) => n > 0).length / rivals;
  sums.fundShare += firms.reduce((a, f) => a + (s.shares[f].marketFund ?? 0), 0) / (firms.length * 100);
  // Companies a newcomer with the starting capital could still take from the fund.
  sums.buyable += firms.filter((f) => !s.firms[f].controller && (s.shares[f].marketFund ?? 0) >= 51 && 51 * s.valuationHistory.at(-1)![f].price * 1.2 <= capital * 100).length;
  sums.trades += s.market!.trades.filter((t) => t.turn > weeks - 10).length / 10;
  const prices = firms.flatMap((f) => (s.market!.last[f] ? [s.market!.last[f].price / s.valuationHistory.at(-1)![f].price] : []));
  sums.premium += prices.sort((a, b) => a - b)[prices.length >> 1];
  sums.arrears += firms.filter((f) => s.firms[f].arrears > 0).length;
  const wealth = investors.slice(1).map((i) => s.wealthHistory.at(-1)!.values[i.id]).map((w) => (w.score ?? w.realizable) / 100);
  sums.richest += Math.max(...wealth) / capital;
  sums.poorest += Math.min(...wealth) / capital;
}
const avg = Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, +(v / seeds).toFixed(2)]));
console.log(JSON.stringify({ rivals, capital, weeks, ...avg }));
