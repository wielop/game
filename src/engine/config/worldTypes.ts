/**
 * The immutable definition of a world: who exists. Economic parameters of the
 * sectors, demand, imports, events and the capital market belong to the balance
 * that names the world; together they define an economy.
 */
import type { SectorId, SystemAccountId } from '../types';

export interface SectorDef {
  id: SectorId;
  name: string;
  /** Polish genitive, for "shortage of ...". */
  genitive: string;
  color: string;
  /** Households receive these goods before industry in a shortage. */
  essential?: boolean;
}

export interface FirmDef {
  id: string;
  name: string;
  sector: SectorId;
  /** Nominal weekly capacity in whole units. */
  capacity: number;
  /** Differences from the sector's standard plant; absent = standard. */
  wageFactor?: number;
  inputFactor?: number;
  fixedCost?: number;
  assetFactor?: number;
  /** Opening technical condition, 0..1. */
  condition?: number;
  /** Opening cash in cents. */
  cash?: number;
  /** Plain description of the kind of company. */
  profile?: string;
}

export interface InvestorDef {
  id: string;
  name: string;
  color: string;
}

export interface WorldDefinition {
  id: string;
  version: number;
  sectors: SectorDef[];
  /** Order matters: it is the processing order of the engine. */
  firms: FirmDef[];
  /** The player first. */
  investors: InvestorDef[];
}

export type AccountNames = Record<SystemAccountId, string>;
