/** Fundamental valuation: depends on accounts and results only, never on trades. */
import { BALANCE } from './config/balance';
import { inventoryValue } from './companies';
import { sum } from './resources';
import type { Cents, FirmState, Valuation } from './types';

export function normalizedEbitda(history: Cents[]): Cents {
  const recent = history.slice(-BALANCE.valuation.ebitdaWindow);
  if (recent.length === 0) return 0;
  return Math.round(sum(recent) / recent.length);
}

export function valueFirm(
  firm: Pick<FirmState, 'ppe' | 'arrears' | 'inventory' | 'ebitdaHistory'>,
  cash: Cents,
): Valuation {
  const { ebitdaMultiple, ppeFloor, inventoryHaircut } = BALANCE.valuation;
  const ebitda = normalizedEbitda(firm.ebitdaHistory);
  const floor = Math.round(ppeFloor * firm.ppe);
  const earnings = ebitdaMultiple * Math.max(0, ebitda);
  const enterpriseValue = Math.max(floor, earnings);
  // Eligible receivables are zero until contracts and credit exist (M2).
  const equity = Math.max(
    0,
    enterpriseValue + cash + Math.round(inventoryHaircut * inventoryValue(firm.inventory)) - firm.arrears,
  );
  return {
    normalizedEbitda: ebitda,
    enterpriseValue,
    equity,
    price: Math.round(equity / BALANCE.market.sharesPerFirm),
    atAssetFloor: floor >= earnings,
  };
}
