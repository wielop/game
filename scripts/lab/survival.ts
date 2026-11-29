/**
 * Career survival: do firms die for good, does output hold, does neglect pay?
 *
 *   npx tsx scripts/lab/survival.ts <minCapacityFactor> [weeks] [seeds]
 *
 * Variants are derived from BAL-01, changing only the capacity floor of worn plants.
 */
import { BAL01 } from '../../src/engine/config/bal01';
import { deriveBalance } from '../../src/engine/config/balance';
import { registerBalance } from '../../src/engine/config/versions';
import { FIRMS } from '../../src/engine/config/world';
import { sum } from '../../src/engine/resources';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { playerOrders } from '../strategies';
import { mean, quantile } from './metrics';

const [floorArg = '0.25', weeksArg = '520', seedsArg = '4'] = process.argv.slice(2);
const balance = deriveBalance(BAL01, `bal01+floor${floorArg}`, 'x', {
  maintenance: { ...BAL01.maintenance, minCapacityFactor: Number(floorArg) },
});
registerBalance(balance);
const version = balance.version;
const weeks = Number(weeksArg);

for (const strategy of ['hold', 'random', 'control', 'neglect', 'monopolist', 'diversified']) {
  const runs = Array.from({ length: Number(seedsArg) }, (_, i) => {
    let state = createGame({ scenarioId: 'energy-crisis', seed: `career-${i}`, balanceVersion: version, turns: null });
    const play = playerOrders(strategy);
    const dead: Record<string, number> = {};
    let early = 0;
    let wealth52 = 0;
    while (state.turn <= weeks) {
      state = resolveTurn(state, play(state));
      for (const f of FIRMS) {
        const r = state.firms[f.id].reports.at(-1)!;
        dead[f.id] = r.output < (f.capacity * 1e6) / 20 ? (dead[f.id] ?? 0) + 1 : 0;
      }
      if (state.turn === 53) {
        early = sum(FIRMS.map((f) => state.firms[f.id].reports.at(-1)!.output));
        wealth52 = state.wealthHistory.at(-1)!.values.player.realizable / balance.accounts.investor - 1;
      }
    }
    return {
      dead: Object.values(dead).filter((n) => n > 52).length,
      output: sum(FIRMS.map((f) => state.firms[f.id].reports.at(-1)!.output)) / early,
      external: state.accounts.external / 100_000,
      free: FIRMS.filter((f) => state.shares[f.id].marketFund).length,
      wealth52,
      wealth: state.wealthHistory.at(-1)!.values.player.realizable / 100_000,
    };
  });
  console.log(
    `${strategy.padEnd(12)} martwe spółki: ${mean(runs.map((r) => r.dead)).toFixed(2)} | produkcja tydz.${weeks}/tydz.52: ${(mean(runs.map((r) => r.output)) * 100).toFixed(0)}% (min ${(Math.min(...runs.map((r) => r.output)) * 100).toFixed(0)}%) | rynek zewn. min ${Math.min(...runs.map((r) => r.external)).toFixed(0)}k | spółki z wolnymi udziałami ${mean(runs.map((r) => r.free)).toFixed(1)} | gracz po 52 tyg. mediana ${(quantile(runs.map((r) => r.wealth52), 0.5) * 100).toFixed(0)}% | majątek na końcu ${mean(runs.map((r) => r.wealth)).toFixed(0)}k`,
  );
}
