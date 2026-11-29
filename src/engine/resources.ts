/** Fixed-point quantities and exact integer allocation helpers. */
import type { Cents, Qty } from './types';

export const QTY_SCALE = 1_000_000;

export const toQty = (units: number): Qty => Math.round(units * QTY_SCALE);
export const toUnits = (qty: Qty): number => qty / QTY_SCALE;

/** Value of a quantity at a unit price, rounded down to whole cents. */
export function valueOf(qty: Qty, unitPrice: Cents): Cents {
  return Math.floor((qty * unitPrice) / QTY_SCALE);
}

/** Same, rounded up: used to reserve cash so that nothing is ever free. */
export function costOf(qty: Qty, unitPrice: Cents): Cents {
  return Math.ceil((qty * unitPrice) / QTY_SCALE);
}

/** Input needed to make `output` units, rounded up. */
export const inputNeeded = (output: Qty, perMille: number): Qty => Math.ceil((output * perMille) / 1000);

/** Largest output supported by `available` input. */
export const outputFrom = (available: Qty, perMille: number): Qty => Math.floor((available * 1000) / perMille);

/**
 * Splits the integer `total` proportionally to integer weights using the largest
 * remainder method. The parts always sum to `total` (or 0 when all weights are 0).
 */
export function allocateProportional(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const parts = exact.map(Math.floor);
  let rest = total - parts.reduce((a, b) => a + b, 0);
  const order = exact
    .map((value, i) => ({ i, frac: value - parts[i] }))
    .filter((e) => weights[e.i] > 0)
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; rest > 0; k = (k + 1) % order.length) {
    parts[order[k].i] += 1;
    rest -= 1;
  }
  return parts;
}

/**
 * Proportional allocation where no part may exceed its limit; the overflow is
 * redistributed among the others.
 */
export function waterFill(total: number, weights: number[], limits: number[]): number[] {
  const result = weights.map(() => 0);
  let remaining = Math.min(
    total,
    limits.reduce((a, limit, i) => a + (weights[i] > 0 ? limit : 0), 0),
  );
  const open = new Set(weights.map((_, i) => i).filter((i) => weights[i] > 0 && limits[i] > 0));
  while (remaining > 0 && open.size > 0) {
    const ids = [...open];
    const parts = allocateProportional(
      remaining,
      ids.map((i) => weights[i]),
    );
    const capped = ids.filter((i, k) => result[i] + parts[k] >= limits[i]);
    if (capped.length === 0) {
      ids.forEach((i, k) => (result[i] += parts[k]));
      break;
    }
    for (const i of capped) {
      remaining -= limits[i] - result[i];
      result[i] = limits[i];
      open.delete(i);
    }
  }
  return result;
}

export function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
