/**
 * Dividends come only from cash above a working-capital reserve, never while a
 * firm owes arrears, and always pro rata to every holder (no siphoning).
 */
import { BALANCE, firmConfig } from './config/balance';
import { unitVariableCost } from './production';
import { toQty, valueOf } from './resources';
import type { BySector, Cents, DividendPolicy, FirmId } from './types';

export function cashReserve(firmId: FirmId, prices: BySector<Cents>): Cents {
  const config = firmConfig(firmId);
  const weekly =
    BALANCE.sectors[config.sector].fixedCost +
    valueOf(toQty(config.capacity), unitVariableCost(config.sector, prices));
  return BALANCE.dividends.reserveWeeks * weekly;
}

/** Dividend per share in cents (the total paid is 100 times this value). */
export function dividendPerShare(
  firmId: FirmId,
  cash: Cents,
  arrears: Cents,
  prices: BySector<Cents>,
  policy: DividendPolicy,
): Cents {
  if (arrears > 0) return 0;
  const excess = Math.max(0, cash - cashReserve(firmId, prices));
  const total = Math.floor(excess * BALANCE.dividends.payout[policy]);
  return Math.floor(total / BALANCE.market.sharesPerFirm);
}
