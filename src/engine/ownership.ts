import type { AccountId, InvestorId } from './types';

/** Majority holder among investors. The market fund never exercises control. */
export function controllerOf(
  book: Record<AccountId, number>,
  threshold: number,
  investors: InvestorId[],
): InvestorId | null {
  return investors.find((id) => (book[id] ?? 0) >= threshold) ?? null;
}
