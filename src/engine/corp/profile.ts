/**
 * The economic parameters of a company as it is today. Identity (name, sector,
 * base capacity) never changes; completed investments change everything else.
 * Every module reads capacity, wage, recipe, fixed costs and asset value here.
 * Without investments (or in older balances) the values are the base ones.
 */
import type { Balance } from '../config/balance';
import { worldOf } from '../config/world';
import type { BySector, Cents, FirmId, FirmState, SectorId } from '../types';

export type FirmRef = FirmId | Pick<FirmState, 'id' | 'corp'>;

export interface Profile {
  id: FirmId;
  sector: SectorId;
  /** Nominal weekly capacity before wear, events and limits, in whole units. */
  units: number;
  baseUnits: number;
  /** Labour cost per unit of output. */
  wage: Cents;
  /** Inputs per unit of output, per-mille. */
  recipe: Partial<BySector<number>>;
  fixedCost: Cents;
  /** Value of the infrastructure as new. */
  replacement: Cents;
  /** Input storage in weeks of full-capacity use. */
  storageWeeks: number;
}

const kept = (steps: number[], level: number) => steps.slice(0, level).reduce((f, s) => f * (1 - s), 1);

export function baseReplacement(balance: Balance, id: FirmId): Cents {
  const config = worldOf(balance).firm(id);
  const plant = balance.accounting.ppeMultiple * config.capacity * balance.sectors[config.sector].basePrice;
  return Math.round(config.assetFactor === undefined ? plant : plant * config.assetFactor);
}

/**
 * A profile depends only on the balance, the company and its four upgrade levels,
 * so it is computed once for each combination. Callers must not change it.
 */
const profiles = new WeakMap<Balance, Map<string, Profile>>();

export function profile(balance: Balance, ref: FirmRef): Profile {
  const id = typeof ref === 'string' ? ref : ref.id;
  const u = typeof ref === 'string' ? undefined : ref.corp;
  let known = profiles.get(balance);
  if (!known) profiles.set(balance, (known = new Map()));
  const key = u ? `${id}|${u.expansion}|${u.automation}|${u.efficiency}|${u.warehouse}` : id;
  let result = known.get(key);
  if (!result) known.set(key, (result = build(balance, id, u)));
  return result;
}

function build(balance: Balance, id: FirmId, upgrades: FirmState['corp']): Profile {
  const config = worldOf(balance).firm(id);
  const sector = balance.sectors[config.sector];
  const base: Profile = {
    id,
    sector: config.sector,
    units: config.capacity,
    baseUnits: config.capacity,
    wage: config.wageFactor === undefined ? sector.wage : Math.round(sector.wage * config.wageFactor),
    recipe:
      config.inputFactor === undefined
        ? sector.recipe
        : Object.fromEntries(Object.entries(sector.recipe).map(([s, m]) => [s, Math.round(m! * config.inputFactor!)])),
    fixedCost: config.fixedCost ?? sector.fixedCost,
    replacement: baseReplacement(balance, id),
    storageWeeks: balance.corp?.storage.baseWeeks ?? 0,
  };
  const rules = balance.corp;
  if (!rules || !upgrades) return base;
  const grown = upgrades.expansion / 1000;
  const modern =
    rules.automation.upkeep * upgrades.automation + rules.efficiency.upkeep * upgrades.efficiency;
  const keptInputs = kept(rules.efficiency.saving, upgrades.efficiency);
  return {
    ...base,
    units: Math.round(config.capacity * (1 + grown) * 1000) / 1000,
    wage: Math.round(base.wage * kept(rules.automation.saving, upgrades.automation)),
    recipe:
      upgrades.efficiency > 0
        ? Object.fromEntries(Object.entries(base.recipe).map(([s, m]) => [s, Math.round(m! * keptInputs)]))
        : base.recipe,
    fixedCost: Math.round(base.fixedCost * (1 + rules.expandedFixed * grown + modern)),
    replacement: Math.round(base.replacement * (1 + grown + modern)),
    storageWeeks: rules.storage.baseWeeks + rules.storage.weeksPerLevel * upgrades.warehouse,
  };
}
