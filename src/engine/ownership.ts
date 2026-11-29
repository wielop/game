import { BALANCE } from './config/balance';
import { INVESTOR_IDS, type AccountId, type InvestorId } from './types';

/** Majority holder among investors. The market fund never exercises control. */
export function controllerOf(book: Record<AccountId, number>): InvestorId | null {
  return INVESTOR_IDS.find((id) => (book[id] ?? 0) >= BALANCE.market.controlThreshold) ?? null;
}
