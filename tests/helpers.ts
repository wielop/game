import { CLASSIC } from '../src/engine/config/balance';
import { createGame, resolveTurn } from '../src/engine/turn';
import type { GameState, Order } from '../src/engine/types';

/** The suites written for game 0.1.0 stay pinned to its balance, whatever the default is. */
export const newGame = (seed = 'test', balanceVersion = CLASSIC.version): GameState =>
  createGame({ scenarioId: 'energy-crisis', seed, balanceVersion });

/** Plays until the opening of `week` with the given player orders per week. */
export function playUntil(
  week: number,
  orders: Record<number, Order[]> = {},
  seed = 'test',
  balanceVersion = CLASSIC.version,
): GameState {
  let state = newGame(seed, balanceVersion);
  while (state.turn < week && state.status === 'playing') state = resolveTurn(state, orders[state.turn] ?? []);
  return state;
}

export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
