/** Registry of worlds and lookups. Numbers of the economy live in the balance. */
import type { SystemAccountId } from '../types';
import { WORLD48 } from './world48';
import type { FirmDef, InvestorDef, SectorDef, WorldDefinition } from './worldTypes';

export type { FirmDef, InvestorDef, SectorDef, WorldDefinition };

/** The world of versions 0.1.0 to 0.1.4: 12 companies, 6 sectors, 3 competitors. */
export const CLASSIC_WORLD: WorldDefinition = {
  id: 'classic-12',
  version: 1,
  sectors: [
    { id: 'energy', name: 'Energetyka', genitive: 'energii', color: '#338ced', essential: true },
    { id: 'ore', name: 'Wydobycie', genitive: 'rudy', color: '#e76624' },
    { id: 'logistics', name: 'Logistyka', genitive: 'transportu', color: '#00a888', essential: true },
    { id: 'steel', name: 'Hutnictwo', genitive: 'stali', color: '#d28e05' },
    { id: 'food', name: 'Żywność', genitive: 'żywności', color: '#e24d8b' },
    { id: 'construction', name: 'Budownictwo', genitive: 'usług budowlanych', color: '#0aac23' },
  ],
  firms: [
    { id: 'nord', name: 'Nord Energy', sector: 'energy', capacity: 75 },
    { id: 'volta', name: 'Volta Power', sector: 'energy', capacity: 65 },
    { id: 'titan', name: 'Titan Mining', sector: 'ore', capacity: 20 },
    { id: 'terra', name: 'Terra Resources', sector: 'ore', capacity: 14 },
    { id: 'global', name: 'Global Transport', sector: 'logistics', capacity: 37 },
    { id: 'meridian', name: 'Meridian Logistics', sector: 'logistics', capacity: 30 },
    { id: 'atlas', name: 'Atlas Steel', sector: 'steel', capacity: 17 },
    { id: 'nova', name: 'Nova Metals', sector: 'steel', capacity: 16 },
    { id: 'greenfield', name: 'Greenfield', sector: 'food', capacity: 32 },
    { id: 'agro', name: 'Agro United', sector: 'food', capacity: 28 },
    { id: 'metro', name: 'Metro Construction', sector: 'construction', capacity: 13 },
    { id: 'horizon', name: 'Horizon Development', sector: 'construction', capacity: 11 },
  ],
  investors: [
    { id: 'player', name: 'Ty', color: '#338ced' },
    { id: 'kane', name: 'Marcus Kane', color: '#e76624' },
    { id: 'voss', name: 'Eleanor Voss', color: '#00a888' },
    { id: 'crowe', name: 'Victor Crowe', color: '#d28e05' },
  ],
};

export interface World extends WorldDefinition {
  sectorIds: string[];
  firmIds: string[];
  investorIds: string[];
  firm(id: string): FirmDef;
}

const worlds = new Map<string, World>();

export function registerWorld(definition: WorldDefinition): World {
  const known = worlds.get(definition.id);
  if (known) return known;
  const byId = new Map(definition.firms.map((f) => [f.id, f]));
  const world: World = {
    ...definition,
    sectorIds: definition.sectors.map((s) => s.id),
    firmIds: definition.firms.map((f) => f.id),
    investorIds: definition.investors.map((i) => i.id),
    firm(id) {
      const found = byId.get(id);
      if (!found) throw new Error(`Unknown firm ${id} in world ${definition.id}`);
      return found;
    },
  };
  worlds.set(definition.id, world);
  return world;
}

registerWorld(CLASSIC_WORLD);
registerWorld(WORLD48);

/** The world a balance configuration lives in. */
export function worldOf(balance: { worldId?: string }): World {
  const world = worlds.get(balance.worldId ?? CLASSIC_WORLD.id);
  if (!world) throw new Error(`Unknown world: ${balance.worldId}`);
  return world;
}

/** WORLD-02: companies still being built, so their names can be shown before they operate. */
const planned = new Map<string, Pick<FirmDef, 'id' | 'name' | 'sector'>>();

export function rememberCompany(company: Pick<FirmDef, 'id' | 'name' | 'sector'>): void {
  planned.set(company.id, company);
}

const all = <T>(pick: (w: World) => T[]): T[] => [...worlds.values()].flatMap(pick);

/**
 * Name and sector of a company, which are the same in every world that has it.
 * Capacity and every other number come from the balance's world (`profile`).
 */
export function firmConfig(firmId: string): Pick<FirmDef, 'id' | 'name' | 'sector'> {
  for (const world of worlds.values()) {
    if (world.firmIds.includes(firmId)) return world.firm(firmId);
  }
  const unbuilt = planned.get(firmId);
  if (unbuilt) return unbuilt;
  throw new Error(`Unknown firm: ${firmId}`);
}

/** Display names of every sector and investor of any world (identical where shared). */
export const sectorDef = (id: string): SectorDef => all((w) => w.sectors).find((s) => s.id === id)!;
export const investorDef = (id: string): InvestorDef | undefined => all((w) => w.investors).find((i) => i.id === id);

/** Display names across all worlds, for news and screens. */
const lookup = <T extends { id: string }, V>(items: T[], value: (item: T) => V): Record<string, V> =>
  Object.fromEntries(items.map((item) => [item.id, value(item)]));
export const SECTOR_NAMES: Record<string, string> = lookup(all((w) => w.sectors), (s) => s.name);
export const SECTOR_GENITIVE: Record<string, string> = lookup(all((w) => w.sectors), (s) => s.genitive);
export const INVESTOR_NAMES: Record<string, string> = lookup(all((w) => w.investors), (i) => i.name);
export const SECTOR_COLORS: Record<string, string> = lookup(all((w) => w.sectors), (s) => s.color);
export const INVESTOR_COLORS: Record<string, string> = lookup(all((w) => w.investors), (i) => i.color);

export const ACCOUNT_NAMES: Record<SystemAccountId, string> = {
  households: 'Gospodarstwa domowe',
  external: 'Rynek zewnętrzny',
  government: 'Sektor publiczny',
  marketFund: 'Fundusz rynku',
  unionBank: 'Union Bank',
  sterlingCapital: 'Sterling Capital',
};
