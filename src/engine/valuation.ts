/** Fundamental valuation: depends on accounts and results only, never on trades. */
import type { Balance } from './config/balance';
import { inventoryValue } from './companies';
import { FULL_CONDITION, replacementValue, restoreCost } from './maintenance';
import { sum } from './resources';
import type { Cents, FirmState, Valuation } from './types';

export function normalizedEbitda(history: Cents[], window: number): Cents {
  const recent = history.slice(-window);
  if (recent.length === 0) return 0;
  return Math.round(sum(recent) / recent.length);
}

export function valueFirm(
  balance: Balance,
  firm: Pick<FirmState, 'id' | 'ppe' | 'arrears' | 'inventory' | 'ebitdaHistory' | 'condition' | 'repairDue'>,
  cash: Cents,
): Valuation {
  const { ebitdaWindow, ebitdaMultiple, ppeFloor, floorBasis, inventoryHaircut } = balance.valuation;
  const ebitda = normalizedEbitda(firm.ebitdaHistory, ebitdaWindow);
  const assets = floorBasis === 'book' ? firm.ppe : replacementValue(balance, firm.id);
  const floorValue = Math.round(ppeFloor * assets);
  const earningsValue = ebitdaMultiple * Math.max(0, ebitda);
  const enterpriseValue = Math.max(floorValue, earningsValue);
  const inventory = Math.round(inventoryHaircut * inventoryValue(firm.inventory));
  // Neglected upkeep and unpaid repair bills are both owed before shareholders.
  const backlog =
    (balance.maintenance.enabled ? restoreCost(balance, firm.id, FULL_CONDITION - firm.condition) : 0) +
    (firm.repairDue ?? 0);
  // Eligible receivables are zero until contracts and credit exist (M2).
  const equity = Math.max(0, enterpriseValue + cash + inventory - firm.arrears - backlog);
  return {
    normalizedEbitda: ebitda,
    earningsValue,
    floorValue,
    enterpriseValue,
    cash,
    inventoryValue: inventory,
    arrears: firm.arrears,
    backlog,
    equity,
    price: Math.round(equity / balance.market.sharesPerFirm),
    atAssetFloor: floorValue >= earningsValue,
  };
}
