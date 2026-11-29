/**
 * Weekly price rule.
 *
 *  shortage (delivered < desired):  pressure = desired / delivered - 1
 *  overhang (offered > desired):    pressure = desired / offered  - 1   (discount)
 *  otherwise:                       pressure = 0
 *
 * Idle capacity is NOT supply: only goods actually produced or held in stock
 * count as offered. Where producers keep a planned safety stock, that stock is
 * not a glut: the discount starts above `desired x (1 + safetyStock)`.
 */
import type { Balance } from './config/balance';
import { exp } from './math';
import { clamp } from './resources';
import type { SectorFlow } from './production';
import type { Cents, SectorId } from './types';

export function marketPressure(
  pricing: Balance['pricing'],
  flow: Pick<SectorFlow, 'desired' | 'delivered' | 'offered'>,
  safetyStock = 0,
): number {
  const { pressureMin, pressureMax, supplyFloor, tolerance } = pricing;
  const { desired, delivered, offered } = flow;
  let pressure = 0;
  if (desired - delivered > tolerance) pressure = desired / Math.max(delivered, supplyFloor) - 1;
  else {
    const normal = desired * (1 + safetyStock);
    if (offered - normal > tolerance) pressure = normal / offered - 1;
  }
  return clamp(pressure, pressureMin, pressureMax);
}

/** Safety stock regarded as normal supply in a sector. */
export function safetyStock(balance: Balance, sector: SectorId): number {
  return balance.stock.makeToStock && balance.sectors[sector].storable ? balance.stock.buffer : 0;
}

export function nextQuote(
  pricing: Balance['pricing'],
  oldPrice: Cents,
  basePrice: Cents,
  pressure: number,
): Cents {
  const { sensitivity, smoothing, minStep, maxStep } = pricing;
  const target = basePrice * exp(sensitivity * pressure);
  const smoothed = oldPrice + smoothing * (target - oldPrice);
  return Math.round(clamp(smoothed, minStep * oldPrice, maxStep * oldPrice));
}
