/** Turns published news into assumptions. Uses nothing but the public feed. */
import type { Balance } from '../config/balance';
import { threats } from '../domino/outlook';
import type { ShockAssumption } from '../forecast';
import { clamp } from '../resources';
import type { FirmId, NewsItem } from '../types';
import type { PublicView } from '../view';
import type { Personality } from './personalities';

/** Average trust of the competitors in an elevated warning. */
const TYPICAL_TRUST = 0.55;

export interface Belief extends ShockAssumption {
  firmId?: FirmId;
  probability: number;
  status: 'warning' | 'active';
  /** Living economy: what the assumption is about. */
  label?: string;
}

/** Signals acted upon at once; the rest are too weak to matter. */
const SIGNALS_CONSIDERED = 4;

/**
 * Living economy: the published signals, believed more or less according to
 * character. Events in progress are already part of every projection.
 */
export function signalBeliefs(balance: Balance, view: PublicView, p: Personality): Belief[] {
  const trust = clamp(p.trust.elevated / TYPICAL_TRUST, 0, 1.3);
  return threats(balance, view)
    .sort((a, b) => b.probability - a.probability)
    .slice(0, SIGNALS_CONSIDERED)
    .map((t) => ({
      firmId: t.firmId,
      firms: t.firms ?? t.concerned,
      capacityLoss: t.capacityLoss,
      demand: t.demand,
      wageFactor: t.wageFactor,
      startIn: t.startIn,
      duration: t.duration,
      probability: Math.min(0.95, t.probability * trust),
      status: 'warning',
      label: t.label,
    }));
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
