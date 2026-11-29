import { createGame, resolveTurn } from '../src/engine/turn';
import type { GameState, Order } from '../src/engine/types';

export const newGame = (seed = 'test'): GameState => createGame({ scenarioId: 'energy-crisis', seed });

/** Plays until the opening of `week` with the given player orders per week. */
export function playUntil(week: number, orders: Record<number, Order[]> = {}, seed = 'test'): GameState {
  let state = newGame(seed);
  while (state.turn < week && state.status === 'playing') state = resolveTurn(state, orders[state.turn] ?? []);
  return state;
}

export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
