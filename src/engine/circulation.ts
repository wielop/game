/**
 * Money circulation. A closed money pool with a one-way flow would freeze: the
 * external account pays for demand while dividends pile up elsewhere. Idle cash
 * above a threshold is therefore sent back, as an ordinary recorded payment.
 */
import type { Balance } from './config/balance';
import type { Cents } from './types';

export function levyOn(rule: { above: Cents; rate: number }, cash: Cents): Cents {
  return Math.max(0, Math.floor((cash - rule.above) * rule.rate));
}

export function firmLevy(balance: Balance, cash: Cents, reserve: Cents): Cents {
  if (!balance.circulation.enabled) return 0;
  const { aboveReserves, rate } = balance.circulation.firms;
  return levyOn({ above: aboveReserves * reserve, rate }, cash);
}

/** Book depreciation of one week, never below the residual value. */
export function depreciationOf(balance: Balance, ppe: Cents, replacement: Cents): Cents {
  const { depreciationRate, residualShare } = balance.accounting;
  const floor = Math.round(residualShare * replacement);
  return Math.max(0, Math.min(Math.round(ppe * depreciationRate), ppe - floor));
}
