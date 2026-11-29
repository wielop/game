/** Identity of the simulated world: who exists. Tunable numbers live in balance.ts. */
import type { SectorId, SystemAccountId } from '../types';

export interface FirmConfig {
  id: string;
  name: string;
  sector: SectorId;
  /** Nominal weekly capacity in whole units. */
  capacity: number;
}

export const FIRMS: FirmConfig[] = [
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
];

/** Production order. Every input of a sector appears earlier in this list. */
export const PRODUCTION_ORDER: SectorId[] = ['energy', 'ore', 'logistics', 'steel', 'food', 'construction'];

/** Households receive these goods before industry in a shortage. */
export const ESSENTIAL_SECTORS: SectorId[] = ['energy', 'logistics'];

export const SECTOR_NAMES: Record<SectorId, string> = {
  energy: 'Energetyka',
  ore: 'Wydobycie',
  logistics: 'Logistyka',
  steel: 'Hutnictwo',
  food: 'Żywność',
  construction: 'Budownictwo',
};

export const ACCOUNT_NAMES: Record<SystemAccountId, string> = {
  households: 'Gospodarstwa domowe',
  external: 'Rynek zewnętrzny',
  government: 'Sektor publiczny',
  marketFund: 'Fundusz rynku',
  unionBank: 'Union Bank',
  sterlingCapital: 'Sterling Capital',
};

export function firmConfig(firmId: string): FirmConfig {
  const found = FIRMS.find((f) => f.id === firmId);
  if (!found) throw new Error(`Unknown firm: ${firmId}`);
  return found;
}
