/**
 * How public information is turned into assumptions for projections. The player's
 * tools and the rivals use the same functions; neither sees the engine's world.
 */
import { worldOf } from '../config/world';
import type { Balance } from '../config/balance';
import type { ShockRule } from '../config/dynamics';
import type { ShockAssumption } from '../forecast';
import type { FirmRef } from '../corp/profile';
import { replacementValue } from '../maintenance';
import { type ActiveEvent, type Cents, type FirmId, type NewsItem, type SignalInfo, type ShockType } from '../types';
import type { PublicView } from '../view';
import { shockLabel } from './bulletins';

const middle = ([low, high]: [number, number]) => (low + high) / 2;

/** Typical total length of an event, from the published rules of the economy. */
function typicalWeeks(rule: ShockRule): number {
  return Math.round(rule.ramp + middle(rule.plateau) + rule.decay / 2);
}

/** The effect an event of this kind has, as an assumption for a projection. */
function effectOf(
  rule: ShockRule,
  firmIds: FirmId[],
  intensity: number,
): Pick<ShockAssumption, 'firms' | 'capacityLoss' | 'demand' | 'wageFactor'> {
  if (rule.effect === 'capacity') return { firms: firmIds, capacityLoss: intensity };
  if (rule.effect === 'wage') return { firms: firmIds, wageFactor: 1 + rule.direction * intensity };
  return {
    demand: Object.fromEntries(rule.demand!.map((key) => [key, 1 + rule.direction * intensity])),
  };
}

export interface Conditions {
  /** Capacity and cost effects of events in progress. */
  shocks: ShockAssumption[];
  /** End demand relative to normal, as measured last week. */
  demand: Partial<Record<string, number>>;
  instalments: Partial<Record<FirmId, Cents>>;
}

export function observedConditions(balance: Balance, view: PublicView): Conditions {
  const result: Conditions = { shocks: [], demand: {}, instalments: {} };
  const last = view.sectorReports[view.sectorReports.length - 1];
  if (last) {
    for (const sector of worldOf(balance).sectorIds) {
      for (const [buyer, ratio] of Object.entries(last[sector].finalDemand ?? {})) {
        result.demand[`${buyer}:${sector}`] = ratio;
      }
    }
  }
  const dynamics = balance.dynamics!;
  for (const event of view.events ?? []) {
    const elapsed = view.turn - event.start;
    if (event.type === 'failure') {
      const id = event.firmIds[0];
      const instalment = Math.ceil(event.repair!.cost / event.repair!.weeks);
      result.instalments[id] = (result.instalments[id] ?? 0) + instalment;
      const unpaid = Math.ceil((view.firms[id].repairDue ?? 0) / instalment);
      result.shocks.push({
        firmId: id,
        capacityLoss: event.intensity,
        startIn: 0,
        duration: Math.max(1, event.repair!.weeks - elapsed, unpaid),
      });
      continue;
    }
    const rule = dynamics.shocks[event.type];
    // Demand is already part of the measured orders.
    if (rule.effect === 'demand') continue;
    result.shocks.push({
      ...effectOf(rule, event.firmIds, event.intensity),
      startIn: 0,
      duration: event.endingAnnounced ? 1 : Math.max(2, typicalWeeks(rule) - elapsed),
    });
  }
  return result;
}

export interface Threat extends ShockAssumption {
  type: ShockType;
  target: string;
  /** Companies the signal names. */
  concerned: FirmId[];
  probability: number;
  label: string;
  published: number;
}

/** Signals still within their window and not yet overtaken by an event. */
export function openSignals(view: PublicView): { item: NewsItem; signal: SignalInfo; age: number }[] {
  const latest = new Map<string, { item: NewsItem; signal: SignalInfo; age: number }>();
  for (const item of view.news) {
    const signal = item.signal;
    if (!signal || item.turn > view.turn) continue;
    const age = view.turn - item.turn;
    if (age >= signal.window) continue;
    const key = `${signal.type}:${signal.target}`;
    if (view.events?.some((e: ActiveEvent) => `${e.type}:${e.target}` === key && e.start >= item.turn - 1)) continue;
    const known = latest.get(key);
    if (!known || known.item.turn < item.turn) latest.set(key, { item, signal, age });
  }
  return [...latest.values()];
}

/** What a signal would mean if it came true. */
export function threats(balance: Balance, view: PublicView): Threat[] {
  const dynamics = balance.dynamics!;
  return openSignals(view).map(({ item, signal, age }) => {
    // The longer nothing happens, the less of the published odds remains.
    const probability = signal.probability * (1 - age / signal.window);
    const base = {
      type: signal.type,
      target: signal.target,
      concerned: signal.firmIds,
      probability,
      label: shockLabel(balance, signal.type, signal.firmIds),
      published: item.turn,
    };
    if (signal.type === 'failure') {
      const loss = dynamics.failure.severities.reduce((a, s) => a + s.weight * middle(s.loss), 0);
      const weeks = Math.round(dynamics.failure.severities.reduce((a, s) => a + s.weight * middle(s.weeks), 0));
      return { ...base, firmId: signal.firmIds[0], capacityLoss: loss, startIn: 0, duration: weeks };
    }
    const rule = dynamics.shocks[signal.type];
    return {
      ...base,
      ...effectOf(rule, signal.firmIds, middle(rule.intensity)),
      startIn: 1,
      duration: typicalWeeks(rule),
    };
  });
}

/** Expected repair bill of one failure, for valuing the technical risk of a company. */
export function expectedRepairBill(balance: Balance, firm: FirmRef): Cents {
  const { severities, repairCost } = balance.dynamics!.failure;
  const loss = severities.reduce((a, s) => a + s.weight * middle(s.loss), 0);
  return Math.round(loss * repairCost * replacementValue(balance, firm));
}
