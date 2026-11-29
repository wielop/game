/**
 * Weekly price rule.
 *
 *  shortage (delivered < desired):  pressure = desired / delivered - 1
 *  overhang (offered > desired):    pressure = desired / offered  - 1   (discount)
 *  otherwise:                       pressure = 0
 *
 * Idle capacity is NOT supply: firms produce to order, so only goods actually
 * produced or held in stock count as offered.
 */
import { BALANCE } from './config/balance';
import { exp } from './math';
import { clamp } from './resources';
import type { SectorFlow } from './production';
import type { Cents } from './types';

export function marketPressure(flow: Pick<SectorFlow, 'desired' | 'delivered' | 'offered'>): number {
  const { pressureMin, pressureMax, supplyFloor, tolerance } = BALANCE.pricing;
  const { desired, delivered, offered } = flow;
  let pressure = 0;
  if (desired - delivered > tolerance) pressure = desired / Math.max(delivered, supplyFloor) - 1;
  else if (offered - desired > tolerance) pressure = desired / offered - 1;
  return clamp(pressure, pressureMin, pressureMax);
}

export function nextQuote(oldPrice: Cents, basePrice: Cents, pressure: number): Cents {
  const { sensitivity, smoothing, minStep, maxStep } = BALANCE.pricing;
  const target = basePrice * exp(sensitivity * pressure);
  const smoothed = oldPrice + smoothing * (target - oldPrice);
  return Math.round(clamp(smoothed, minStep * oldPrice, maxStep * oldPrice));
}
