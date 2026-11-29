/**
 * The living economy's engine state: business cycle, events in preparation and in
 * progress. Every draw comes from its own stream keyed by seed, purpose, week and
 * target, so nothing a viewer does can shift the future.
 */
import { worldOf } from '../config/world';
import type { Balance } from '../config/balance';
import type { DynamicsConfig, ShockRule } from '../config/dynamics';

import { replacementValue } from '../maintenance';
import { rngFor, type Rng } from '../random';
import { clamp } from '../resources';
import {
  type ActiveEvent,
  type Cents,
  type CyclePhase,
  type FirmId,
  type FirmState,
  type NewsItem,
  type Severity,
  type Shock,
  type ShockType,
  type WorldState,
} from '../types';
import { concernedFirms, cycleNews, eventNews, shockLabel, signalNews } from './bulletins';
import { failureHazard } from './hazard';

const between = (rng: Rng, [low, high]: [number, number]) => low + (high - low) * rng();
const weeks = (rng: Rng, [low, high]: [number, number]) => low + Math.floor(rng() * (high - low + 1));

function pick<T>(rng: Rng, items: T[], weight: (item: T) => number): T {
  let draw = rng() * items.reduce((a, i) => a + weight(i), 0);
  for (const item of items) {
    draw -= weight(item);
    if (draw <= 0) return item;
  }
  return items[items.length - 1];
}

const config = (balance: Balance): DynamicsConfig => {
  if (!balance.dynamics) throw new Error(`Balance ${balance.version} has no dynamics`);
  return balance.dynamics;
};

export function createWorld(
  balance: Balance,
  seed: string,
  baseline: WorldState['baseline'],
): WorldState {
  const { cycle } = config(balance);
  const rng = rngFor(seed, 'cycle-start');
  const phase = pick(rng, ['expansion', 'slowdown', 'recovery'] as CyclePhase[], (p) =>
    p === 'expansion' ? 0.5 : p === 'slowdown' ? 0.2 : 0.3,
  );
  return {
    cycle: {
      phase,
      weeks: Math.floor(rng() * cycle.minWeeks[phase]),
      index: { ...cycle.target[phase] },
      published: { phase, week: 0 },
    },
    shocks: [],
    lastEnd: {},
    quietUntil: 0,
    lastSystemic: 0,
    ...(balance.growth ? { trend: 1 } : {}),
    baseline,
  };
}

/** Share of the full effect an event has in a given week. */
export function envelope(shock: Pick<Shock, 'type' | 'start' | 'ramp' | 'plateau' | 'decay'>, week: number): number {
  const age = week - shock.start;
  if (age < 0) return 0;
  if (shock.type === 'failure') return 1;
  if (age < shock.ramp) return (age + 1) / (shock.ramp + 1);
  if (age < shock.ramp + shock.plateau) return 1;
  const fading = age - shock.ramp - shock.plateau;
  return fading < shock.decay ? 1 - (fading + 1) / (shock.decay + 1) : 0;
}

export interface Cause {
  id: string;
  name: string;
}

export interface WeekEffects {
  capacity: Partial<Record<FirmId, number>>;
  wage: Partial<Record<FirmId, number>>;
  demand: Partial<Record<string, number>>;
  capacityCauses: Partial<Record<FirmId, Cause[]>>;
  demandCauses: Partial<Record<string, Cause[]>>;
}

export function weekEffects(balance: Balance, world: WorldState, week: number): WeekEffects {
  const dynamics = config(balance);
  const effects: WeekEffects = { capacity: {}, wage: {}, demand: {}, capacityCauses: {}, demandCauses: {} };
  for (const shock of world.shocks) {
    if (!shock.active) continue;
    const strength = shock.intensity * envelope(shock, week);
    if (strength <= 0) continue;
    const cause = { id: shock.id, name: shockLabel(balance, shock.type, shock.firmIds) };
    const rule = shock.type === 'failure' ? undefined : dynamics.shocks[shock.type];
    if (!rule || rule.effect === 'capacity') {
      for (const id of shock.firmIds) {
        effects.capacity[id] = (effects.capacity[id] ?? 1) * (1 - strength);
        (effects.capacityCauses[id] ??= []).push(cause);
      }
    } else if (rule.effect === 'wage') {
      for (const id of shock.firmIds) effects.wage[id] = (effects.wage[id] ?? 1) * (1 + rule.direction * strength);
    } else {
      for (const key of rule.demand!) {
        effects.demand[key] = (effects.demand[key] ?? 1) * (1 + rule.direction * strength);
        (effects.demandCauses[key] ??= []).push(cause);
      }
    }
  }
  for (const id of Object.keys(effects.capacity)) {
    effects.capacity[id] = Math.max(dynamics.minEventCapacity, effects.capacity[id]!);
  }
  // The business cycle moves external orders for heavy goods and household spending.
  const { index } = world.cycle;
  const keys = dynamics.cycle.keys ?? ['external:construction', 'external:steel', 'households:energy', 'households:logistics', 'households:food'];
  for (const key of keys) {
    const level = key.startsWith('external') ? index.external : index.households;
    const sensitivity = dynamics.cycle.sensitivity?.[key];
    const base = sensitivity === undefined ? level : 1 + (level - 1) * sensitivity;
    effects.demand[key] = clamp(base * (effects.demand[key] ?? 1), ...dynamics.demandBounds);
  }
  if (balance.growth && world.trend !== undefined) {
    for (const sector of Object.keys(balance.finalDemand.external)) {
      const key = `external:${sector}`;
      effects.demand[key] = clamp(world.trend * (effects.demand[key] ?? 1), ...dynamics.demandBounds);
    }
  }
  return effects;
}

/** Events whose first week has come. A failure may still be averted by upkeep. */
export function activate(
  balance: Balance,
  seed: string,
  world: WorldState,
  firms: Record<FirmId, FirmState>,
  week: number,
): void {
  const dynamics = config(balance);
  world.shocks = world.shocks.filter((shock) => {
    if (shock.active || shock.start > week) return true;
    shock.active = true;
    if (shock.type === 'failure') {
      const firm = firms[shock.firmIds[0]];
      // Better condition since the problem began lowers the chance that it strikes.
      const keep = shock.hazard ? Math.min(1, failureHazard(balance, firm, week) / shock.hazard) : 1;
      if (rngFor(seed, 'avert', shock.id)() > keep) return false;
      const cost = Math.round(shock.intensity * dynamics.failure.repairCost * replacementValue(balance, firm));
      shock.repair = { cost, paid: 0, weeks: shock.plateau, delayed: false };
      firm.repairDue = (firm.repairDue ?? 0) + cost;
      firm.failures = [...(firm.failures ?? []).filter((w) => w > week - 104), week];
    }
    if (shock.severity === 'severe') world.quietUntil = Math.max(world.quietUntil, week + dynamics.quietWeeks);
    return true;
  });
}

/** This week's planned instalment of a firm's repair bills. */
export function repairInstalment(world: WorldState, firmId: FirmId): Cents {
  let total = 0;
  for (const shock of world.shocks) {
    if (!shock.active || !shock.repair || shock.firmIds[0] !== firmId) continue;
    const { cost, paid, weeks: planned } = shock.repair;
    total += Math.min(cost - paid, Math.ceil(cost / planned));
  }
  return total;
}

/** Books up to `available` cents against the firm's repair bills and returns the amount. */
export function payRepairs(world: WorldState, firmId: FirmId, available: Cents): Cents {
  let left = Math.min(available, repairInstalment(world, firmId));
  const total = left;
  for (const shock of world.shocks) {
    if (!shock.active || !shock.repair || shock.firmIds[0] !== firmId) continue;
    const { cost, paid, weeks: planned } = shock.repair;
    const amount = Math.min(left, cost - paid, Math.ceil(cost / planned));
    shock.repair.paid += amount;
    left -= amount;
  }
  return total - left;
}

/**
 * What investors know about events in progress. Events that have not started and
 * everything about the future stay in the engine.
 */
export function publicEvents(balance: Balance, world: WorldState, turn: number): ActiveEvent[] {
  return world.shocks
    .filter((s) => s.active && s.start < turn)
    .map((s) => ({
      shockId: s.id,
      type: s.type,
      target: s.target,
      firmIds: concernedFirms(balance, s.type, s.firmIds),
      start: s.start,
      intensity: s.intensity,
      severity: s.severity,
      repair: s.repair ? { cost: s.repair.cost, weeks: s.repair.weeks } : undefined,
      endingAnnounced: s.announcedEnding === true,
      delayed: s.repair?.delayed === true,
    }));
}

export interface Indicators {
  shortages: number;
  ebitda: Cents;
  householdCash: Cents;
}

function stepCycle(balance: Balance, seed: string, world: WorldState, week: number, measured: Indicators): void {
  const { cycle: rule } = config(balance);
  const cycle = world.cycle;
  const rng = rngFor(seed, 'cycle', week);
  cycle.weeks += 1;
  if (cycle.weeks >= rule.minWeeks[cycle.phase]) {
    const weakEconomy =
      measured.householdCash < 0.9 * world.baseline.householdCash || measured.ebitda < 0.85 * world.baseline.ebitda;
    let leave = rule.leave[cycle.phase];
    if (cycle.phase === 'expansion' && (measured.shortages >= 2 || weakEconomy)) leave *= rule.overheating;
    if (cycle.phase === 'recovery' && measured.ebitda > world.baseline.ebitda) leave *= rule.overheating;
    if (rng() < leave) {
      const options = Object.keys(rule.next[cycle.phase]) as CyclePhase[];
      cycle.phase = pick(rng, options, (next) => {
        const weight = rule.next[cycle.phase][next]!;
        return next === 'recession' && weakEconomy ? weight * rule.weakness : weight;
      });
      cycle.weeks = 0;
      cycle.publish = { phase: cycle.phase, week: week + rule.publicationLag };
    }
  }
  for (const side of ['households', 'external'] as const) {
    const target = rule.target[cycle.phase][side];
    cycle.index[side] += rule.smoothing * (target - cycle.index[side]) + rule.jitter * (2 * rng() - 1);
    cycle.index[side] = Math.round(clamp(cycle.index[side], 0.6, 1.35) * 1e6) / 1e6;
  }
}

interface Target {
  key: string;
  firmIds: FirmId[];
}

function targetsOf(balance: Balance, rule: ShockRule): Target[] {
  const ofSector = worldOf(balance).firms.filter((f) => f.sector === rule.sector).map((f) => f.id);
  if (rule.scope === 'firm') return ofSector.map((id) => ({ key: id, firmIds: [id] }));
  if (rule.scope === 'sector') return [{ key: rule.sector!, firmIds: ofSector }];
  return [{ key: rule.demand!.join('+'), firmIds: [] }];
}

/**
 * Sets new events in motion and publishes signals. For every threat the false
 * alarm rate follows from the real hazard and the stated precision, so the
 * published odds stay calibrated.
 */
function schedule(
  balance: Balance,
  seed: string,
  world: WorldState,
  firms: Record<FirmId, FirmState>,
  week: number,
): NewsItem[] {
  const dynamics = config(balance);
  const news: NewsItem[] = [];
  const quiet = week < world.quietUntil ? dynamics.quietFactor : 1;
  const busy = new Set(world.shocks.map((s) => `${s.type}:${s.target}`));
  const demandBusy = new Set(
    world.shocks.flatMap((s) => (s.type === 'failure' ? [] : (dynamics.shocks[s.type].demand ?? []))),
  );
  const cooling = (key: string, cooldown: number) =>
    world.lastEnd[key] !== undefined && week - world.lastEnd[key] < cooldown;

  const falseAlarm = (type: ShockType, target: Target, trueRate: number) => {
    const rng = rngFor(seed, 'false', week, type, target.key);
    const rates = dynamics.levels.map((l) => (trueRate * l.share * (1 - l.precision)) / l.precision);
    const total = rates.reduce((a, b) => a + b, 0);
    if (rng() >= total) return;
    const level = pick(rng, rates.map((_, i) => i), (i) => rates[i]);
    news.push(signalNews(balance, week, type, target.key, target.firmIds, level));
  };
  const signalLevel = (rng: Rng) => pick(rng, dynamics.levels.map((_, i) => i), (i) => dynamics.levels[i].share);

  const failure = dynamics.failure;
  for (const { id } of worldOf(balance).firms) {
    const key = `failure:${id}`;
    if (busy.has(key) || cooling(key, failure.cooldown)) continue;
    const chance = failureHazard(balance, firms[id], week) * quiet;
    const rng = rngFor(seed, 'failure', week, id);
    const target = { key: id, firmIds: [id] };
    if (rng() >= chance) {
      falseAlarm('failure', target, chance * failure.signalChance);
      continue;
    }
    const severity = pick(rng, failure.severities, (s) => s.weight);
    const start = week + 1 + weeks(rng, failure.lead);
    const loss = Math.min(0.85, between(rng, severity.loss) * dynamics.intensityScale);
    const worn = firms[id].condition < 900_000;
    world.shocks.push({
      id: `failure:${id}:${week}`,
      type: 'failure',
      target: id,
      firmIds: [id],
      created: week,
      start,
      intensity: Math.round(loss * 100) / 100,
      severity: severity.name,
      ramp: 0,
      plateau: weeks(rng, severity.weeks),
      decay: 0,
      cause: worn ? 'zużyta infrastruktura' : rng() < 0.5 ? 'usterka mimo bieżącej konserwacji' : 'przeciążenie instalacji',
      active: false,
      hazard: failureHazard(balance, firms[id], week),
    });
    if (rng() < failure.signalChance) news.push(signalNews(balance, week, 'failure', id, [id], signalLevel(rng)));
  }

  let running = world.shocks.filter((s) => s.type !== 'failure').length;
  for (const [type, rule] of Object.entries(dynamics.shocks) as [Exclude<ShockType, 'failure'>, ShockRule][]) {
    const systemic = type === 'systemic-crisis';
    if (systemic && week - world.lastSystemic < dynamics.systemicSpacing) continue;
    for (const target of targetsOf(balance, rule)) {
      const key = `${type}:${target.key}`;
      if (busy.has(key) || cooling(key, rule.cooldown)) continue;
      if (!systemic && (running >= dynamics.maxConcurrent || rule.demand?.some((k) => demandBusy.has(k)))) continue;
      const chance = Math.min(0.2, rule.weeklyHazard * (rule.phase[world.cycle.phase] ?? 1) * dynamics.hazardScale) * quiet;
      const rng = rngFor(seed, 'shock', week, type, target.key);
      if (rng() >= chance) {
        falseAlarm(type, target, chance * rule.signalChance);
        continue;
      }
      const strength = rng();
      const intensity = Math.min(
        0.75,
        (rule.intensity[0] + (rule.intensity[1] - rule.intensity[0]) * strength) * dynamics.intensityScale,
      );
      const severity: Severity = systemic ? 'severe' : strength > 0.75 ? 'major' : 'minor';
      const start = week + 1 + weeks(rng, rule.lead);
      world.shocks.push({
        id: `${type}:${target.key}:${week}`,
        type,
        target: target.key,
        firmIds: target.firmIds,
        created: week,
        start,
        intensity: Math.round(intensity * 100) / 100,
        severity,
        ramp: rule.ramp,
        plateau: weeks(rng, rule.plateau),
        decay: rule.decay,
        cause: rule.causes[Math.floor(rng() * rule.causes.length)],
        active: false,
      });
      if (systemic) world.lastSystemic = week;
      else running += 1;
      rule.demand?.forEach((k) => demandBusy.add(k));
      if (rng() < rule.signalChance) news.push(signalNews(balance, week, type, target.key, target.firmIds, signalLevel(rng)));
    }
  }
  return news;
}

/** After the week is settled: endings, news, the cycle and what comes next. */
export function closeWeek(
  balance: Balance,
  seed: string,
  world: WorldState,
  firms: Record<FirmId, FirmState>,
  week: number,
  measured: Indicators,
): NewsItem[] {
  const news: NewsItem[] = [];
  world.shocks = world.shocks.filter((shock) => {
    if (!shock.active) return true;
    const age = week - shock.start + 1;
    if (shock.start === week) news.push(eventNews(balance, week, shock, 'active'));
    const repair = shock.repair;
    const over = repair
      ? repair.paid >= repair.cost && age >= repair.weeks
      : age >= shock.ramp + shock.plateau + shock.decay;
    if (over) {
      news.push(eventNews(balance, week, shock, 'resolved'));
      world.lastEnd[`${shock.type}:${shock.target}`] = week;
      return false;
    }
    if (repair && age >= repair.weeks && repair.paid < repair.cost && !repair.delayed) {
      repair.delayed = true;
      news.push(eventNews(balance, week, shock, 'delayed'));
    }
    if (!shock.announcedEnding && shock.start !== week) {
      const remaining = repair ? repair.weeks - age : shock.ramp + shock.plateau - age;
      // Forecasts of an ending are sometimes premature.
      const premature = !repair && rngFor(seed, 'premature', shock.id, week)() < 0.02;
      const near = repair ? repair.paid >= 0.7 * repair.cost && remaining <= 1 && !repair.delayed : remaining <= 1;
      if (near || premature) {
        shock.announcedEnding = true;
        news.push(eventNews(balance, week, shock, 'ending'));
      }
    }
    return true;
  });
  stepCycle(balance, seed, world, week, measured);
  const growth = balance.growth;
  if (growth && world.trend !== undefined) {
    const noise = growth.noise * (2 * rngFor(seed, 'trend', week)() - 1);
    const next = world.trend + growth.drift[world.cycle.phase] + growth.reversion * (1 - world.trend) + noise;
    world.trend = Math.round(clamp(next, ...growth.bounds) * 1e6) / 1e6;
  }
  const publish = world.cycle.publish;
  if (publish && publish.week <= week + 1) {
    news.push(cycleNews(week, publish.phase));
    world.cycle.published = { phase: publish.phase, week: week + 1 };
    delete world.cycle.publish;
  }
  news.push(...schedule(balance, seed, world, firms, week));
  return news;
}

/** Signals already possible when the first week opens. */
export function openingSignals(
  balance: Balance,
  seed: string,
  world: WorldState,
  firms: Record<FirmId, FirmState>,
): NewsItem[] {
  return schedule(balance, seed, world, firms, 0);
}

