/**
 * The scripted 0.1.7 careers behind golden-v017.json. The fixture was generated
 * by running this file against the engine of the v0.1.7 tag; never regenerate it
 * from newer code.
 */
import { checkOrders } from '../src/engine/orders';
import { rngFor } from '../src/engine/random';
import { hashState } from '../src/engine/serialization';
import { createGame, resolveTurn } from '../src/engine/turn';
import type { GameState, Order, ProjectType } from '../src/engine/types';

export const startV017 = (seed: string): GameState =>
  createGame({ scenarioId: 'expanded-economy', seed, turns: null, balanceVersion: 'corp02' });

function script(state: GameState): Order[] {
  const rng = rngFor(state.seed, 'golden-v017', state.turn);
  const ids = Object.keys(state.firms);
  const out: Order[] = [];
  const add = (order: Order) => {
    if (checkOrders(state, 'player', [...out, order]).ok) out.push(order);
  };
  for (const id of ids) {
    if (state.firms[id].controller === 'player' && rng() < 0.3) {
      add({ type: 'project', firmId: id, project: (['automation', 'efficiency', 'warehouse'] as ProjectType[])[Math.floor(rng() * 3)] });
    }
  }
  for (let i = 0; i < 6 && out.length < 5; i++) {
    const firm = i < 2 ? 'crownref' : ids[Math.floor(rng() * ids.length)];
    const value = state.valuationHistory.at(-1)![firm].price;
    add({ type: 'buy', firmId: firm, shares: 1 + Math.floor(rng() * (firm === 'crownref' ? 25 : 6)), limit: Math.round(value * 1.15) });
  }
  return out;
}

export function playV017(start: GameState): GameState {
  let state = start;
  while (state.turn <= 30) state = resolveTurn(state, script(state));
  return state;
}

export const printV017 = (s: GameState) => ({
  ledger: hashState(s.ledger), wealth: hashState(s.wealthHistory), prices: hashState(s.priceHistory),
  quotes: hashState(s.valuationHistory.map((v) => Object.values(v).map((x) => x.price))),
  decisions: hashState(s.decisions), world: hashState(s.world), accounts: hashState(s.accounts),
  firms: hashState(Object.values(s.firms).map((f) => [f.condition, f.arrears, f.controller, f.corp])),
  economy: hashState(s.economy),
  offers: hashState(Object.values(s.firms).map((f) => [f.offer, f.policy])),
});
