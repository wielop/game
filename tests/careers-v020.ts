/**
 * The scripted 0.2.0 careers behind golden-v020.json. The fixture was generated
 * by running this file against the engine of the v0.2.0 tag; never regenerate it
 * from newer code.
 */
import { checkOrders } from '../src/engine/orders';
import { rngFor } from '../src/engine/random';
import { hashState } from '../src/engine/serialization';
import { createGame, resolveTurn } from '../src/engine/turn';
import type { GameState, Order, ProjectType } from '../src/engine/types';
import { ventureId } from '../src/engine/ventures';

export const startV020 = (seed: string): GameState =>
  createGame({ scenarioId: 'expanded-economy', seed, turns: null, balanceVersion: 'fin01' });

function script(state: GameState): Order[] {
  const rng = rngFor(state.seed, 'golden-v020', state.turn);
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
  if (state.turn % 6 === 3) add({ type: 'deposit', firmId: '', bank: 'unionBank', amount: 1_000_000, term: 13 });
  if (state.turn === 8) {
    const firmId = ids.find((id) => (state.shares[id].player ?? 0) >= 5);
    if (firmId) add({ type: 'borrow', firmId, borrower: 'player', lender: 'sterlingCapital', amount: 500_000, term: 52, purpose: 'shares', collateral: [{ owner: 'player', firmId, shares: state.shares[firmId].player }] });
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

export function playV020(start: GameState): GameState {
  let state = start;
  while (state.turn <= 30) state = resolveTurn(state, script(state));
  return state;
}

export const printV020 = (s: GameState) => ({
  ledger: hashState(s.ledger), wealth: hashState(s.wealthHistory), prices: hashState(s.priceHistory),
  quotes: hashState(s.valuationHistory.map((v) => Object.values(v).map((x) => x.price))),
  decisions: hashState(s.decisions), world: hashState(s.world), accounts: hashState(s.accounts),
  firms: hashState(Object.values(s.firms).map((f) => [f.condition, f.arrears, f.controller, f.corp])),
  economy: hashState(s.economy), shares: hashState(s.shares),
  ventures: hashState([s.ventures, s.companies, s.tenders, s.offerings]),
  offers: hashState(Object.values(s.firms).map((f) => [f.offer, f.policy])),
  institutions: hashState([s.institutions, s.households, s.external]),
  finance: hashState(s.finance),
});
