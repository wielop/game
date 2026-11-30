/**
 * ECO-13B: in what order competing claims of one week are settled. Alphabetical
 * order of identifiers favoured investors whose names come early; careers with
 * parity draw the order from the seed instead.
 */
import type { Balance } from '../config/balance';
import { rngFor } from '../random';

export function inTurnOrder<T extends { id: string }>(balance: Balance, seed: string, key: string, turn: number, items: T[]): T[] {
  const sorted = [...items].sort((a, b) => a.id.localeCompare(b.id));
  if (!balance.parity) return sorted;
  return sorted
    .map((item) => ({ item, ticket: rngFor(seed, key, turn, item.id)() }))
    .sort((a, b) => a.ticket - b.ticket)
    .map((x) => x.item);
}

/** The same for the rows of one allocation, whose leftovers go to the earlier rows. */
export function shuffled<T>(balance: Balance, seed: string, key: string, turn: number, items: T[], name: (item: T) => string): T[] {
  if (!balance.parity) return items;
  return inTurnOrder(balance, seed, key, turn, items.map((item) => ({ id: name(item), item }))).map((x) => x.item);
}
