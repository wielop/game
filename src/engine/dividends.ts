/**
 * Dividends come only from cash above a working-capital reserve and above money
 * already committed, never while a firm owes arrears, and always pro rata to
 * every holder (no siphoning).
 */
import type { Balance } from './config/balance';
import { sharesOf } from './shares';
import { profile, type FirmRef } from './corp/profile';
import { restoreCost, weeklyWear } from './maintenance';
import { unitVariableCost, workingCapital } from './production';
import { toQty, valueOf } from './resources';
import type { BySector, Cents, DividendPolicy, Qty } from './types';

export function cashReserve(balance: Balance, firm: FirmRef, prices: BySector<Cents>): Cents {
  const plant = profile(balance, firm);
  const full = toQty(plant.units);
  const weekly =
    plant.fixedCost +
    valueOf(full, unitVariableCost(balance, plant.sector, prices, 1, plant)) +
    restoreCost(balance, firm, weeklyWear(balance, firm, full));
  return balance.dividends.reserveWeeks * weekly;
}

/** Cash maintenance may use: everything, or what is left above the working capital. */
export function upkeepBudget(
  balance: Balance,
  firm: FirmRef,
  cash: Cents,
  capacity: Qty,
  prices: BySector<Cents>,
): Cents {
  if (!balance.rules.protectWorkingCapital) return cash;
  const plant = profile(balance, firm);
  const keep = workingCapital(balance, plant.sector, capacity, prices, 1, plant);
  return Math.max(0, cash - keep);
}

/** Dividend per share in cents (the total paid is this times the share count). */
export function dividendPerShare(
  balance: Balance,
  firm: FirmRef,
  cash: Cents,
  arrears: Cents,
  prices: BySector<Cents>,
  policy: DividendPolicy,
  /** Unpaid investment instalments: this cash is not free. */
  committed: Cents = 0,
): Cents {
  if (arrears > 0) return 0;
  const excess = Math.max(0, cash - cashReserve(balance, firm, prices) - committed);
  const total = Math.floor(excess * balance.dividends.payout[policy]);
  return Math.floor(total / sharesOf(balance, typeof firm === 'string' ? undefined : (firm as { issued?: number })));
}
