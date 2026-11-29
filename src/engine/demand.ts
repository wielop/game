/** Final (non-industrial) demand. Industrial demand is derived from recipes. */
import type { Balance } from './config/balance';
import type { ScenarioConfig } from './config/scenarios';
import { pow } from './math';
import { rngFor } from './random';
import { clamp, toQty } from './resources';
import { worldOf } from './config/world';
import type { BySector, Cents, Qty, SectorId } from './types';

export interface FinalDemand {
  households: Partial<BySector<Qty>>;
  external: Partial<BySector<Qty>>;
}

export function elasticityMultiplier(
  bounds: Pick<Balance['elasticity'], 'minMultiplier' | 'maxMultiplier'>,
  price: Cents,
  basePrice: Cents,
  elasticity: number,
): number {
  if (elasticity === 0) return 1;
  const { minMultiplier, maxMultiplier } = bounds;
  return clamp(pow(price / basePrice, -elasticity), minMultiplier, maxMultiplier);
}

/**
 * Demand for one week. `noiseSeed` is omitted for forecasts: nobody can know the
 * seeded variation of a future week.
 */
export function finalDemand(
  balance: Balance,
  prices: BySector<Cents>,
  scenario: Pick<ScenarioConfig, 'elasticityEnabled' | 'demandNoise'>,
  noise?: { seed: string; turn: number },
  /** Business cycle and events, per `buyer:sector`. */
  factors: Partial<Record<string, number>> = {},
): FinalDemand {
  const result: FinalDemand = { households: {}, external: {} };
  for (const buyer of ['households', 'external'] as const) {
    for (const sector of worldOf(balance).sectorIds) {
      const units = balance.finalDemand[buyer][sector];
      if (!units) continue;
      const elasticity = scenario.elasticityEnabled ? (balance.elasticity[buyer][sector] ?? 0) : 0;
      let multiplier = elasticityMultiplier(
        balance.elasticity,
        prices[sector],
        balance.sectors[sector].basePrice,
        elasticity,
      );
      const amplitude = scenario.demandNoise * balance.demandNoiseScale * (balance.demandNoiseBySector?.[sector] ?? 1);
      if (noise && amplitude > 0) {
        multiplier *= noiseMultiplier(noise.seed, noise.turn, buyer, sector, amplitude);
      }
      multiplier *= factors[`${buyer}:${sector}`] ?? 1;
      result[buyer][sector] = toQty(units * multiplier);
    }
  }
  return result;
}

function noiseMultiplier(
  seed: string,
  turn: number,
  buyer: string,
  sector: SectorId,
  amplitude: number,
): number {
  const draw = rngFor(seed, 'demand', turn, buyer, sector)();
  return 1 + amplitude * (2 * draw - 1);
}
