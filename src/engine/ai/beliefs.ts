/** Turns published news into assumptions. Uses nothing but the public feed. */
import type { ShockAssumption } from '../forecast';
import type { FirmId, NewsItem } from '../types';
import type { Personality } from './personalities';

export interface Belief extends ShockAssumption {
  probability: number;
  status: 'warning' | 'active';
}

export function beliefs(news: readonly NewsItem[], turn: number, p: Personality): Belief[] {
  const byFirm = new Map<FirmId, NewsItem[]>();
  for (const item of news) {
    const firmId = item.risk?.firmId ?? item.outage?.firmId;
    if (!firmId || item.turn > turn) continue;
    byFirm.set(firmId, [...(byFirm.get(firmId) ?? []), item]);
  }
  const result: Belief[] = [];
  for (const [firmId, items] of byFirm) {
    const sorted = [...items].sort((a, b) => a.turn - b.turn);
    const latest = sorted[sorted.length - 1];
    if (latest.outage) {
      if (latest.outage.status === 'resolved') continue;
      // A failure reported at the opening of week N happened in week N-1.
      const started = sorted.find((n) => n.outage?.status === 'active')?.turn ?? latest.turn;
      const elapsed = turn - started + 1;
      const duration =
        latest.outage.status === 'ending' ? 1 : Math.max(1, p.assumedDuration - elapsed);
      result.push({
        firmId,
        capacityLoss: latest.outage.capacityLoss,
        startIn: 0,
        duration,
        probability: 1,
        status: 'active',
      });
    } else if (latest.risk && turn - latest.turn <= 2) {
      const fading = 1 - 0.35 * (turn - latest.turn);
      result.push({
        firmId,
        capacityLoss: p.assumedLoss,
        startIn: latest.risk.level === 'low' ? 1 : 0,
        duration: p.assumedDuration,
        probability: p.trust[latest.risk.level] * fading,
        status: 'warning',
      });
    }
  }
  return result;
}
