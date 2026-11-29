/**
 * Events change physical parameters only (capacity, later demand or credit).
 * Prices, results and valuations follow from the economy itself.
 */
import { firmConfig } from './config/balance';
import type { ScenarioConfig } from './config/scenarios';
import { toQty } from './resources';
import type { FirmId, NewsItem, OutputLimit, Qty } from './types';

export function activeEvents(scenario: ScenarioConfig, turn: number) {
  return scenario.events.filter((e) => turn >= e.startTurn && turn <= e.endTurn);
}

export function usableCapacity(
  firmId: FirmId,
  outputLimitPct: OutputLimit,
  scenario: ScenarioConfig,
  turn: number,
): Qty {
  let capacity = toQty(firmConfig(firmId).capacity);
  for (const event of activeEvents(scenario, turn)) {
    if (event.firmId === firmId) capacity = Math.round(capacity * (1 - event.capacityLoss));
  }
  return Math.floor((capacity * outputLimitPct) / 100);
}

/** News that becomes public when the given week opens. */
export function scriptedNews(scenario: ScenarioConfig, turn: number): NewsItem[] {
  return [...scenario.openingNews, ...scenario.events.flatMap((e) => e.news)]
    .filter((n) => n.turn === turn)
    .map((n) => ({ ...n }));
}
