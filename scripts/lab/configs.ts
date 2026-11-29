/**
 * Candidate configurations of the balance laboratory. They are experiments, not
 * published balances: the published ones live in src/engine/config.
 */
import { CLASSIC, deriveBalance, type Balance, type BalancePatch } from '../../src/engine/config/balance';
import { DOM01 } from '../../src/engine/config/dom01';
import { DYNAMICS_PRESETS } from '../../src/engine/config/dynamics';
import { hasBalance, registerBalance, getBalance } from '../../src/engine/config/versions';

export interface Experiment {
  multiple?: number;
  /** Maintenance cost factor; 0 = disabled. */
  upkeep?: number;
  /** Use the per-sector upkeep multipliers. */
  sectors?: boolean;
  floor?: 'book' | 'replacement';
  elasticity?: number;
  noise?: number;
  stock?: { buffer: number; holdingRate: number };
  aiScale?: number;
  aiHorizon?: number;
  /** Price impact per share beyond the free block (classic 0.005). */
  slippage?: number;
  capacityFloor?: number;
  capacityPenalty?: number;
  /** Living economy: a named dynamics variant. */
  preset?: keyof typeof DYNAMICS_PRESETS;
  /** false = no cash levy on investors (analysis of the design debt). */
  levy?: boolean;
  extra?: BalancePatch;
}

export const WEAR = { agingWear: 0.004, usageWear: 0.012 };

/**
 * Upkeep per sector so that, at factor 1, it takes roughly 40% of the opening
 * operating margin in energy and logistics and 30-35% elsewhere.
 */
export const SECTOR_UPKEEP = { energy: 4, ore: 1.2, logistics: 3, steel: 0.7, food: 1.8, construction: 0.6 };

export function build(name: string, e: Experiment, base: Balance = CLASSIC): Balance {
  const patch: BalancePatch = {};
  if (e.multiple !== undefined || e.floor) {
    patch.valuation = {
      ...(e.multiple !== undefined ? { ebitdaMultiple: e.multiple } : {}),
      ...(e.floor ? { floorBasis: e.floor } : {}),
    };
  }
  if (e.upkeep) {
    patch.maintenance = {
      enabled: true, ...WEAR, costFactor: e.upkeep, sectorCost: e.sectors ? SECTOR_UPKEEP : {},
      ...(e.capacityFloor !== undefined ? { minCapacityFactor: e.capacityFloor } : {}),
      ...(e.capacityPenalty !== undefined ? { capacityPenalty: e.capacityPenalty } : {}),
    };
  }
  if (e.preset) patch.dynamics = { ...base.dynamics!, ...DYNAMICS_PRESETS[e.preset] };
  if (e.levy === false) patch.circulation = { investors: { ...base.circulation.investors, rate: 0 } };
  if (e.slippage !== undefined) patch.market = { slippagePerShare: e.slippage };
  if (e.elasticity !== undefined) {
    const scale = (group: Partial<Record<string, number>>) =>
      Object.fromEntries(Object.entries(group).map(([k, v]) => [k, v! * e.elasticity!]));
    patch.elasticity = { households: scale(base.elasticity.households), external: scale(base.elasticity.external) };
  }
  if (e.noise !== undefined) patch.demandNoiseScale = e.noise / 0.04;
  if (e.stock) patch.stock = { makeToStock: true, ...e.stock };
  if (e.aiScale !== undefined || e.aiHorizon !== undefined) {
    patch.ai = {
      ...(e.aiScale !== undefined ? { returnScale: e.aiScale } : {}),
      ...(e.aiHorizon !== undefined ? { extraHorizon: e.aiHorizon } : {}),
    };
  }
  return deriveBalance(base, `lab:${name}`, name, { ...patch, ...e.extra });
}

/** Returns the registered version string for a published version or an experiment. */
export function register(spec: string): string {
  if (hasBalance(spec)) return getBalance(spec).version;
  const [name, json] = spec.split('=', 2);
  if (!json) throw new Error(`Unknown configuration: ${spec}`);
  const experiment = JSON.parse(spec.slice(name.length + 1)) as Experiment;
  const living = experiment.preset !== undefined || experiment.levy !== undefined;
  const balance = build(name, experiment, living ? DOM01 : CLASSIC);
  registerBalance(balance);
  return balance.version;
}
