/** The production graph: order of the sectors and validation of a world. */
import type { Balance } from '../config/balance';
import { worldOf } from '../config/world';

export class WorldError extends Error {
  override name = 'WorldError';
}

/**
 * Sectors ordered so that every input comes earlier. Among ready sectors the
 * order of the world definition decides. Throws on cycles and missing sectors.
 */
export function topologicalOrder(sectorIds: string[], inputs: (sector: string) => string[]): string[] {
  for (const s of sectorIds) {
    const missing = inputs(s).filter((i) => !sectorIds.includes(i));
    if (missing.length) throw new WorldError(`Receptura sektora „${s}” wymaga nieistniejących sektorów: ${missing.join(', ')}.`);
  }
  const order: string[] = [];
  const done = new Set<string>();
  while (order.length < sectorIds.length) {
    const next = sectorIds.find((s) => !done.has(s) && inputs(s).every((i) => done.has(i)));
    if (!next) {
      const stuck = sectorIds.filter((s) => !done.has(s));
      throw new WorldError(`Cykl w grafie produkcji (w jednym tygodniu niedozwolony) wśród sektorów: ${stuck.join(', ')}.`);
    }
    order.push(next);
    done.add(next);
  }
  return order;
}

const cache = new WeakMap<Balance, string[]>();

export function productionOrder(balance: Balance): string[] {
  let order = cache.get(balance);
  if (!order) {
    order = topologicalOrder(worldOf(balance).sectorIds, (s) => Object.keys(balance.sectors[s].recipe));
    cache.set(balance, order);
  }
  return order;
}

/** Every problem of a world and its balance, in words; empty when it is sound. */
export function validateWorld(balance: Balance): string[] {
  const world = worldOf(balance);
  const errors: string[] = [];
  const twice = (ids: string[], what: string) => {
    const repeated = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (repeated.length) errors.push(`Powtórzone identyfikatory (${what}): ${repeated.join(', ')}.`);
  };
  twice(world.sectorIds, 'sektory');
  twice(world.firmIds, 'spółki');
  twice(world.investorIds, 'inwestorzy');
  if (world.investorIds[0] !== 'player') errors.push('Pierwszym inwestorem musi być gracz.');
  for (const s of world.sectorIds) {
    if (!balance.sectors[s]) errors.push(`Brak parametrów sektora „${s}”.`);
    else if (balance.sectors[s].basePrice <= 0) errors.push(`Sektor „${s}” ma niedodatnią cenę bazową.`);
    if (!world.firms.some((f) => f.sector === s)) errors.push(`Sektor „${s}” nie ma producenta.`);
  }
  for (const f of world.firms) {
    if (!world.sectorIds.includes(f.sector)) errors.push(`Spółka „${f.id}” należy do nieznanego sektora „${f.sector}”.`);
    if (!(f.capacity > 0)) errors.push(`Spółka „${f.id}” nie ma mocy.`);
  }
  for (const buyer of ['households', 'external'] as const) {
    for (const s of Object.keys(balance.finalDemand[buyer])) {
      if (!world.sectorIds.includes(s)) errors.push(`Popyt (${buyer}) na nieznany sektor „${s}”.`);
    }
  }
  if (errors.length === 0) {
    try {
      productionOrder(balance);
    } catch (error) {
      errors.push((error as Error).message);
    }
  }
  return errors;
}
