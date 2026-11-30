/**
 * The scripted 0.1.8 careers behind golden-v018.json. The fixture was generated
 * by running this file against the engine of the v0.1.8 tag; never regenerate it
 * from newer code.
 */
import { checkOrders } from '../src/engine/orders';
import { rngFor } from '../src/engine/random';
import { hashState } from '../src/engine/serialization';
import { createGame, resolveTurn } from '../src/engine/turn';
import type { GameState, Order, ProjectType } from '../src/engine/types';
import { ventureId } from '../src/engine/ventures';

export const startV018 = (seed: string): GameState =>
  createGame({ scenarioId: 'expanded-economy', seed, turns: null, balanceVersion: 'world02' });

function script(state: GameState): Order[] {
  const rng = rngFor(state.seed, 'golden-v018', state.turn);
  const ids = Object.keys(state.firms);
  const out: Order[] = [];
  const add = (order: Order) => {
    if (checkOrders(state, 'player', [...out, order]).ok) out.push(order);
  };
  if (state.turn === 2) {
    add({ type: 'found', name: 'Złota Spiżarnia', sector: 'retail', size: 'small', plan: 'standard', shares: 55, minShares: 85, mandate: 'growth',
      firmId: ventureId(state.turn, 'player', 'retail', 'Złota Spiżarnia', 'small', 'standard') });
  }
  if (state.turn === 4) {
    const price = Math.round(state.valuationHistory.at(-1)!.evergreen.price * 1.2);
    add({ type: 'tender', firmId: 'evergreen', price, minShares: 10, shares: 20, requireControl: false });
  }
  for (const id of ids) {
    if (state.firms[id].controller === 'player' && rng() < 0.3) {
      add({ type: 'project', firmId: id, project: (['automation', 'efficiency', 'warehouse'] as ProjectType[])[Math.floor(rng() * 3)] });
    }
  }
  for (let i = 0; i < 6 && out.length < 5; i++) {
    const firm = ids[Math.floor(rng() * ids.length)];
    const value = state.valuationHistory.at(-1)![firm].price;
    add({ type: 'buy', firmId: firm, shares: 1 + Math.floor(rng() * 6), limit: Math.round(value * 1.15) });
  }
  return out;
}

export function playV018(start: GameState): GameState {
  let state = start;
  while (state.turn <= 30) state = resolveTurn(state, script(state));
  return state;
}

export const printV018 = (s: GameState) => ({
  ledger: hashState(s.ledger), wealth: hashState(s.wealthHistory), prices: hashState(s.priceHistory),
  quotes: hashState(s.valuationHistory.map((v) => Object.values(v).map((x) => x.price))),
  decisions: hashState(s.decisions), world: hashState(s.world), accounts: hashState(s.accounts),
  firms: hashState(Object.values(s.firms).map((f) => [f.condition, f.arrears, f.controller, f.corp])),
  economy: hashState(s.economy), shares: hashState(s.shares),
  ventures: hashState([s.ventures, s.companies, s.tenders, s.offerings]),
  offers: hashState(Object.values(s.firms).map((f) => [f.offer, f.policy])),
});
