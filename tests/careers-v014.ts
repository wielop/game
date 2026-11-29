/**
 * The scripted 0.1.4 careers behind golden-v014.json. The fixture was generated
 * by running this file against the engine of the v0.1.4 tag; never regenerate it
 * from newer code.
 */
import { checkOrders } from '../src/engine/orders';
import { rngFor } from '../src/engine/random';
import { hashState } from '../src/engine/serialization';
import { createGame, resolveTurn } from '../src/engine/turn';
import type { GameState, Order, ProjectType } from '../src/engine/types';

const FIRM_IDS = ['nord', 'volta', 'titan', 'terra', 'global', 'meridian', 'atlas', 'nova', 'greenfield', 'agro', 'metro', 'horizon'];

export const startV014 = (seed: string): GameState =>
  createGame({ scenarioId: 'living-economy', seed, turns: null, balanceVersion: 'corp01' });

function script(state: GameState): Order[] {
  const rng = rngFor(state.seed, 'golden-v014', state.turn);
  const out: Order[] = [];
  const add = (order: Order) => {
    if (checkOrders(state, 'player', [...out, order]).ok) out.push(order);
  };
  for (const id of FIRM_IDS) {
    if (state.firms[id].controller === 'player' && rng() < 0.2) {
      add({ type: 'project', firmId: id, project: (['automation', 'efficiency', 'storage'] as ProjectType[])[Math.floor(rng() * 3)] });
    }
  }
  for (let i = 0; i < 6 && out.length < 5; i++) {
    const firm = i < 2 ? 'terra' : FIRM_IDS[Math.floor(rng() * FIRM_IDS.length)];
    const owned = state.shares[firm].player ?? 0;
    const value = state.valuationHistory.at(-1)![firm].price;
    add(
      owned > 0 && firm !== 'terra' && rng() < 0.4
        ? { type: 'sell', firmId: firm, shares: 1 + Math.floor(rng() * owned), limit: Math.round(value * 0.95) }
        : { type: 'buy', firmId: firm, shares: 1 + Math.floor(rng() * (firm === 'terra' ? 25 : 7)), limit: Math.round(value * 1.15) },
    );
  }
  return out;
}

export function playV014(start: GameState): GameState {
  let state = start;
  while (state.turn <= 80) state = resolveTurn(state, script(state));
  return state;
}

export const printV014 = (s: GameState) => ({
  ledger: hashState(s.ledger), wealth: hashState(s.wealthHistory), prices: hashState(s.priceHistory),
  quotes: hashState(s.valuationHistory.map((v) => Object.values(v).map((x) => x.price))),
  decisions: hashState(s.decisions), world: hashState(s.world), accounts: hashState(s.accounts),
  firms: hashState(Object.values(s.firms).map((f) => [f.condition, f.arrears, f.controller, f.corp])),
});
