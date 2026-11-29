/**
 * Stress test for permanent insolvency: the player neglects or throttles the
 * companies they control, over many seeds.
 *
 *   npx tsx scripts/lab/zombies.ts <minCapacityFactor> [weeks] [seeds]
 */
import { BAL01 } from '../../src/engine/config/bal01';
import { deriveBalance } from '../../src/engine/config/balance';
import { registerBalance } from '../../src/engine/config/versions';
import { FIRMS } from '../../src/engine/config/world';
import { checkOrders } from '../../src/engine/orders';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { GameState, Order } from '../../src/engine/types';

const [floorArg = '0.5', weeksArg = '260', seedsArg = '6'] = process.argv.slice(2);
const balance = deriveBalance(BAL01, `bal01~floor${floorArg}`, 'x', {
  maintenance: { ...BAL01.maintenance, minCapacityFactor: Number(floorArg) },
});
registerBalance(balance);

/** Takes control of the two targets and then abuses them. */
function abuse(state: GameState, targets: string[], limit: 100 | 50): Order[] {
  const orders: Order[] = [];
  for (const id of targets) {
    const firm = state.firms[id];
    const owned = state.shares[id].player ?? 0;
    const wanted: Order | undefined =
      firm.controller !== 'player'
        ? { type: 'buy', firmId: id, shares: Math.max(1, Math.min(26, 51 - owned, state.shares[id].marketFund ?? 0)) }
        : firm.policy.maintenance !== 'none' || firm.policy.outputLimitPct !== limit
          ? { type: 'policy', firmId: id, dividend: 'maximize', outputLimitPct: limit, maintenance: 'none' }
          : undefined;
    if (wanted && checkOrders(state, 'player', [...orders, wanted]).ok) orders.push(wanted);
  }
  return orders;
}

for (const [name, targets, limit] of [
  ['zaniedbanie rudy', ['terra', 'titan'], 100],
  ['zaniedbanie + limit rudy', ['terra', 'titan'], 50],
  ['zaniedbanie hut', ['nova', 'atlas'], 100],
] as const) {
  let dead = 0;
  let worst = 1;
  for (let i = 0; i < Number(seedsArg); i++) {
    const seed = i === 0 ? 'neglect-career' : `zombie-${i}`;
    let state = createGame({ scenarioId: 'energy-crisis', seed, balanceVersion: balance.version, turns: null });
    let early = 0;
    while (state.turn <= Number(weeksArg)) {
      state = resolveTurn(state, abuse(state, [...targets], limit));
      if (state.turn === 21) early = FIRMS.reduce((a, f) => a + state.firms[f.id].reports.at(-1)!.output, 0);
    }
    dead += FIRMS.filter((f) => state.firms[f.id].reports.slice(-26).every((r) => r.output === 0)).length;
    worst = Math.min(worst, FIRMS.reduce((a, f) => a + state.firms[f.id].reports.at(-1)!.output, 0) / early);
  }
  console.log(`próg ${floorArg} | ${name}: spółki bez produkcji przez 26 tyg.: ${dead} (w ${seedsArg} grach) | najgorsza produkcja gospodarki: ${(worst * 100).toFixed(0)}% poziomu z tyg. 20`);
}
