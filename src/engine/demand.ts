/** Final (non-industrial) demand. Industrial demand is derived from recipes. */
import { BALANCE } from './config/balance';
import type { ScenarioConfig } from './config/scenarios';
import { pow } from './math';
import { rngFor } from './random';
import { clamp, toQty } from './resources';
import { SECTOR_IDS, type BySector, type Cents, type Qty, type SectorId } from './types';

export interface FinalDemand {
  households: Partial<BySector<Qty>>;
  external: Partial<BySector<Qty>>;
}

export function elasticityMultiplier(price: Cents, basePrice: Cents, elasticity: number): number {
  if (elasticity === 0) return 1;
  const { minMultiplier, maxMultiplier } = BALANCE.elasticity;
  return clamp(pow(price / basePrice, -elasticity), minMultiplier, maxMultiplier);
}

/**
 * Demand for one week. `noiseSeed` is omitted for forecasts: nobody can know the
 * seeded variation of a future week.
 */
export function finalDemand(
  prices: BySector<Cents>,
  scenario: Pick<ScenarioConfig, 'elasticityEnabled' | 'demandNoise'>,
  noise?: { seed: string; turn: number },
): FinalDemand {
  const result: FinalDemand = { households: {}, external: {} };
  for (const buyer of ['households', 'external'] as const) {
    for (const sector of SECTOR_IDS) {
      const units = BALANCE.finalDemand[buyer][sector];
      if (!units) continue;
      const elasticity = scenario.elasticityEnabled ? (BALANCE.elasticity[buyer][sector] ?? 0) : 0;
      let multiplier = elasticityMultiplier(prices[sector], BALANCE.sectors[sector].basePrice, elasticity);
      if (noise && scenario.demandNoise > 0) {
        multiplier *= noiseMultiplier(noise.seed, noise.turn, buyer, sector, scenario.demandNoise);
      }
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
