/**
 * Events change physical parameters only (capacity, later demand or credit).
 * Prices, results and valuations follow from the economy itself.
 */
import type { Balance } from './config/balance';
import type { ScenarioConfig } from './config/scenarios';
import { profile } from './corp/profile';
import { capacityFactor, FULL_CONDITION } from './maintenance';
import { toQty } from './resources';
import type { FirmId, FirmState, NewsItem, OutputLimit, Qty } from './types';

export function activeEvents(scenario: ScenarioConfig, turn: number) {
  return scenario.events.filter((e) => turn >= e.startTurn && turn <= e.endTurn);
}

/** Capacity left after wear, active events and the owner's limit. */
export function usableCapacity(
  balance: Balance,
  firm: { id: FirmId; condition: number; outputLimitPct: OutputLimit; corp?: FirmState['corp'] },
  scenario: ScenarioConfig,
  turn: number,
): Qty {
  let capacity = toQty(profile(balance, firm).units);
  const factor = capacityFactor(balance, firm.condition);
  if (factor < FULL_CONDITION) capacity = Math.floor((capacity * factor) / FULL_CONDITION);
  for (const event of activeEvents(scenario, turn)) {
    if (event.firmId === firm.id) capacity = Math.round(capacity * (1 - event.capacityLoss));
  }
  return Math.floor((capacity * firm.outputLimitPct) / 100);
}

/** News that becomes public when the given week opens. */
export function scriptedNews(scenario: ScenarioConfig, turn: number): NewsItem[] {
  return [...scenario.openingNews, ...scenario.events.flatMap((e) => e.news)]
    .filter((n) => n.turn === turn)
    .map((n) => ({ ...n }));
}
