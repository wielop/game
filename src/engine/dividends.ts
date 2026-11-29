/**
 * Dividends come only from cash above a working-capital reserve, never while a
 * firm owes arrears, and always pro rata to every holder (no siphoning).
 */
import type { Balance } from './config/balance';
import { firmConfig } from './config/world';
import { restoreCost, weeklyWear } from './maintenance';
import { unitVariableCost, workingCapital } from './production';
import { toQty, valueOf } from './resources';
import type { BySector, Cents, DividendPolicy, FirmId, Qty } from './types';

export function cashReserve(balance: Balance, firmId: FirmId, prices: BySector<Cents>): Cents {
  const config = firmConfig(firmId);
  const full = toQty(config.capacity);
  const weekly =
    balance.sectors[config.sector].fixedCost +
    valueOf(full, unitVariableCost(balance, config.sector, prices)) +
    restoreCost(balance, firmId, weeklyWear(balance, firmId, full));
  return balance.dividends.reserveWeeks * weekly;
}

/** Cash maintenance may use: everything, or what is left above the working capital. */
export function upkeepBudget(
  balance: Balance,
  firmId: FirmId,
  cash: Cents,
  capacity: Qty,
  prices: BySector<Cents>,
): Cents {
  if (!balance.rules.protectWorkingCapital) return cash;
  const keep = workingCapital(balance, firmConfig(firmId).sector, capacity, prices);
  return Math.max(0, cash - keep);
}

/** Dividend per share in cents (the total paid is this times the share count). */
export function dividendPerShare(
  balance: Balance,
  firmId: FirmId,
  cash: Cents,
  arrears: Cents,
  prices: BySector<Cents>,
  policy: DividendPolicy,
): Cents {
  if (arrears > 0) return 0;
  const excess = Math.max(0, cash - cashReserve(balance, firmId, prices));
  const total = Math.floor(excess * balance.dividends.payout[policy]);
  return Math.floor(total / balance.market.sharesPerFirm);
}
