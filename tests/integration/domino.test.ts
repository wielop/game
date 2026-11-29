/** DOM-01: the living economy. */
import { beforeAll, describe, expect, it } from 'vitest';
import { deriveBalance, type Balance } from '../../src/engine/config/balance';
import { DOM01 } from '../../src/engine/config/dom01';
import { DYNAMICS, type DynamicsConfig } from '../../src/engine/config/dynamics';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { DEFAULT_BALANCE_VERSION, registerBalance } from '../../src/engine/config/versions';
import { FIRMS, firmConfig } from '../../src/engine/config/world';
import { assess, decide } from '../../src/engine/ai/decide';
import { PERSONALITIES } from '../../src/engine/ai/personalities';
import { chanceWithin, failureHazard, hazard } from '../../src/engine/domino/hazard';
import { activate, closeWeek, createWorld, envelope, weekEffects } from '../../src/engine/domino/world';
import { forecast } from '../../src/engine/forecast';
import { checkInvariants } from '../../src/engine/invariants';
import { totalMoney, transfer } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { toQty } from '../../src/engine/resources';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { INVESTOR_IDS, type FirmId, type GameState, type NewsItem, type Order, type Shock, type ShockType } from '../../src/engine/types';
import { publicView } from '../../src/engine/view';

/** The living economy with chosen dynamics, registered once. */
function variant(version: string, patch: Partial<DynamicsConfig>): Balance {
  const balance = deriveBalance(DOM01, version, version, { dynamics: { ...DYNAMICS, ...patch } });
  registerBalance(balance);
  return balance;
}

/** No random events and a flat business cycle: only what a test injects happens. */
const flat = { households: 1, external: 1 };
const QUIET = variant('test-quiet', {
  hazardScale: 0,
  cycle: { ...DYNAMICS.cycle, jitter: 0, target: { expansion: flat, slowdown: flat, recession: flat, recovery: flat } },
});

const start = (seed = 'domino', balanceVersion = DEFAULT_BALANCE_VERSION) =>
  createGame({ scenarioId: CAREER_SCENARIO, seed, balanceVersion, turns: null });

const run = (state: GameState, weeks: number, orders: (s: GameState) => Order[] = () => []) => {
  let current = state;
  for (let i = 0; i < weeks; i++) current = resolveTurn(current, orders(current));
  return current;
};

function shock(type: ShockType, firmIds: FirmId[], extra: Partial<Shock> = {}): Shock {
  return {
    id: `${type}:${firmIds.join('+') || 'demand'}:test`,
    type,
    target: firmIds[0] ?? 'demand',
    firmIds,
    created: 0,
    start: 1,
    intensity: 0.5,
    severity: 'major',
    ramp: 0,
    plateau: 3,
    decay: 0,
    cause: 'test',
    active: false,
    ...extra,
  };
}

const inject = (state: GameState, ...shocks: Shock[]): GameState => {
  const copy = JSON.parse(JSON.stringify(state)) as GameState;
  copy.world!.shocks.push(...shocks);
  return copy;
};

const lastReport = (s: GameState, id: FirmId) => s.firms[id].reports.at(-1)!;

describe('determinism', () => {
  const WEEKS = 80;
  let a: GameState;
  beforeAll(() => {
    a = run(start('same'), WEEKS);
  }, 60_000);

  it('gives the same career for the same seed and another for another seed', () => {
    expect(hashState(run(start('same'), WEEKS))).toBe(hashState(a));
    const b = run(start('other'), WEEKS);
    expect(hashState(b.world)).not.toBe(hashState(a.world));
    expect(hashState(b.news)).not.toBe(hashState(a.news));
  }, 60_000);

  it('continues identically after saving and loading', () => {
    const half = run(start('same'), 40);
    const loaded = deserializeSave(serializeSave({ state: half, pending: [] })).state;
    expect(hashState(run(loaded, WEEKS - 40))).toBe(hashState(a));
  }, 60_000);

  it('is not shifted by looking: views, forecasts and rival previews change nothing', () => {
    const half = run(start('same'), 40);
    const before = hashState(half);
    const view = publicView(half);
    forecast(view, { horizon: 12 });
    decide(view, 'voss', half.aiMemory.voss, 'preview');
    assess(view, PERSONALITIES.crowe);
    expect(hashState(half)).toBe(before);
    expect(hashState(run(half, WEEKS - 40))).toBe(hashState(a));
  }, 60_000);

  it('does not let the economy events depend on what the player trades', () => {
    // Share trading moves no goods: the same events happen with an active player.
    const busy = run(start('same'), 30, (s) =>
      s.shares.nord.marketFund > 0 && s.accounts.player > 2_000_000 ? [{ type: 'buy', firmId: 'nord', shares: 1 }] : [],
    );
    const idle = run(start('same'), 30);
    expect(busy.news.filter((n) => n.event).map((n) => n.id)).toEqual(idle.news.filter((n) => n.event).map((n) => n.id));
  }, 60_000);
});

describe('hidden future', () => {
  let state: GameState;
  beforeAll(() => {
    state = run(start('secret'), 30);
    // A decided but not yet started event.
    state = inject(state, shock('mine-problem', ['titan'], { start: state.turn + 2, id: 'hidden-event' }));
  }, 60_000);

  it('keeps the world, the seed and events that have not started out of the public view', () => {
    const view = publicView(state);
    const text = JSON.stringify(view);
    expect(view).not.toHaveProperty('world');
    expect(view).not.toHaveProperty('seed');
    expect(text).not.toContain('hidden-event');
    expect(view.events!.every((e) => e.start < state.turn)).toBe(true);
    for (const key of ['hazard', 'plateau', 'lastEnd', 'quietUntil', 'baseline']) expect(text).not.toContain(`"${key}"`);
  });

  it('gives rivals no way to react to it', () => {
    const without = JSON.parse(JSON.stringify(state)) as GameState;
    without.world!.shocks = without.world!.shocks.filter((s) => s.start < without.turn);
    expect(publicView(without)).toEqual(publicView(state));
    const rivals = (s: GameState) => resolveTurn(s, []).decisions.filter((d) => d.turn === s.turn);
    expect(rivals(without)).toEqual(rivals(state));
  });

  it('publishes true signals and false alarms in the same shape', () => {
    let s = start('shapes');
    const signals: NewsItem[] = [];
    for (let i = 0; i < 120; i++) {
      s = resolveTurn(s, []);
      signals.push(...s.news.filter((n) => n.signal && n.turn === s.turn));
    }
    expect(signals.length).toBeGreaterThan(5);
    const shape = (n: NewsItem) => [Object.keys(n).sort(), Object.keys(n.signal!).sort(), n.id.split('-')[0]].join('|');
    expect(new Set(signals.map(shape)).size).toBe(1);
  }, 60_000);
});

describe('signals', () => {
  /** Runs only the event generator over many weeks with unchanged companies. */
  function history(seeds: number, weeks: number) {
    const signals: { week: number; key: string; level: number }[] = [];
    const starts = new Map<string, number[]>();
    for (let seed = 0; seed < seeds; seed++) {
      const game = start(`calibration-${seed}`);
      const world = createWorld(DOM01, game.seed, game.world!.baseline);
      for (let week = 1; week <= weeks; week++) {
        activate(DOM01, game.seed, world, game.firms, week);
        // Repairs are paid at once so that plants become eligible again.
        for (const s of world.shocks) if (s.active && s.repair) s.repair.paid = s.repair.cost;
        const news = closeWeek(DOM01, game.seed, world, game.firms, week, { shortages: 0, ...world.baseline });
        for (const n of news) {
          if (n.signal) signals.push({ week, key: `${seed}:${n.signal.type}:${n.signal.target}`, level: n.signal.level });
        }
        for (const s of world.shocks) {
          if (s.created !== week) continue;
          const key = `${seed}:${s.type}:${s.target}`;
          starts.set(key, [...(starts.get(key) ?? []), week]);
        }
      }
    }
    return { signals, starts };
  }

  it('come true about as often as stated, and both true and false ones exist', () => {
    const { signals, starts } = history(60, 600);
    DOM01.dynamics!.levels.forEach((level, i) => {
      const mine = signals.filter((s) => s.level === i);
      // A true signal is published in the very week its event is set in motion.
      const hits = mine.filter((s) => starts.get(s.key)?.includes(s.week)).length;
      expect(mine.length).toBeGreaterThan(100);
      expect(Math.abs(hits / mine.length - level.precision)).toBeLessThan(0.07);
    });
  }, 60_000);

  it('leave some events without any warning', () => {
    const { signals, starts } = history(10, 600);
    const warned = new Set(signals.map((s) => `${s.key}@${s.week}`));
    const events = [...starts].flatMap(([key, weeks]) => weeks.map((w) => `${key}@${w}`));
    const share = events.filter((e) => warned.has(e)).length / events.length;
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.8);
  }, 60_000);
});

describe('failure risk', () => {
  const rule = DOM01.dynamics!.failure;
  const normal = { condition: 0.98, utilisation: 0.85, upkeepRatio: 1, recentFailures: 0 };

  it('rises with wear, use, neglect and earlier failures, and never becomes certain', () => {
    const base = hazard(rule, 'energy', normal);
    expect(hazard(rule, 'energy', { ...normal, condition: 0.75 })).toBeGreaterThan(base * 1.5);
    expect(hazard(rule, 'energy', { ...normal, utilisation: 0.3 })).toBeLessThan(base);
    expect(hazard(rule, 'energy', { ...normal, upkeepRatio: 0.2 })).toBeGreaterThan(base);
    expect(hazard(rule, 'energy', { ...normal, upkeepRatio: 1.5 })).toBeLessThan(base);
    expect(hazard(rule, 'energy', { ...normal, recentFailures: 2 })).toBeGreaterThan(base);
    expect(hazard(rule, 'ore', normal)).toBeGreaterThan(hazard(rule, 'construction', normal));
    // A perfectly kept plant can still fail; a ruined one is not bound to.
    expect(hazard(rule, 'energy', { ...normal, condition: 1, upkeepRatio: 2 })).toBeGreaterThan(0);
    expect(hazard(rule, 'energy', { condition: 0.05, utilisation: 1, upkeepRatio: 0, recentFailures: 3 })).toBeLessThanOrEqual(rule.maxHazard);
    expect(rule.maxHazard).toBeLessThan(0.5);
    expect(chanceWithin(0.1, 3)).toBeCloseTo(0.271, 6);
  });

  it('produces more failures in neglected plants on the same seeds', () => {
    const count = (condition: number) => {
      let failures = 0;
      for (let seed = 0; seed < 20; seed++) {
        const game = start(`neglect-${seed}`);
        const world = createWorld(DOM01, game.seed, game.world!.baseline);
        for (const f of Object.values(game.firms)) f.condition = condition;
        for (let week = 1; week <= 200; week++) {
          activate(DOM01, game.seed, world, game.firms, week);
          for (const s of world.shocks) if (s.active && s.repair) s.repair.paid = s.repair.cost;
          failures += world.shocks.filter((s) => s.type === 'failure' && s.created === week - 1).length;
          closeWeek(DOM01, game.seed, world, game.firms, week, { shortages: 0, ...world.baseline });
        }
      }
      return failures;
    };
    const kept = count(1_000_000);
    expect(kept).toBeGreaterThan(0);
    expect(count(750_000)).toBeGreaterThan(kept * 1.5);
  }, 60_000);

  it('uses only public facts, so investors can estimate it', () => {
    const state = run(start('risk', QUIET.version), 3);
    const view = publicView(state);
    for (const { id } of FIRMS) {
      expect(failureHazard(DOM01, view.firms[id], view.turn - 1)).toBe(failureHazard(DOM01, state.firms[id], state.turn - 1));
    }
  });
});

describe('failures and repairs', () => {
  const failure = shock('failure', ['nord'], { intensity: 0.6, severity: 'major', plateau: 4 });
  let history: GameState[];
  beforeAll(() => {
    let s = inject(start('repair', QUIET.version), { ...failure });
    history = [s];
    for (let i = 0; i < 8; i++) history.push((s = resolveTurn(s, [])));
  }, 60_000);

  it('cut capacity until repaired and then restore it', () => {
    const nominal = toQty(firmConfig('nord').capacity);
    expect(lastReport(history[1], 'nord').capacity).toBeLessThanOrEqual(Math.ceil(nominal * 0.4));
    expect(lastReport(history[8], 'nord').capacity).toBeGreaterThan(nominal * 0.95);
    expect(history[8].world!.shocks).toHaveLength(0);
    expect(history[8].news.some((n) => n.event?.phase === 'resolved' && n.event.type === 'failure')).toBe(true);
  });

  it('charge the full bill to the company, from its own money, exactly once', () => {
    const final = history.at(-1)!;
    const bill = final.news.find((n) => n.event?.phase === 'active')!.event!.repair!.cost;
    const paid = final.ledger.filter((t) => t.reason === 'repair');
    expect(bill).toBeGreaterThan(0);
    expect(paid.every((t) => t.from === 'nord' && t.to === 'external')).toBe(true);
    expect(paid.reduce((a, t) => a + t.amount, 0)).toBe(bill);
    expect(final.firms.nord.reports.reduce((a, r) => a + (r.repairs ?? 0), 0)).toBe(bill);
    expect(final.firms.nord.repairDue).toBe(0);
    expect(totalMoney(final.accounts)).toBe(totalMoney(final.openingAccounts));
    history.forEach(checkInvariants);
  });

  it('stop dividends while the bill is open and lower the valuation by what is owed', () => {
    for (const s of history.slice(1)) {
      if ((s.firms.nord.repairDue ?? 0) > 0) expect(lastReport(s, 'nord').dividends).toBe(0);
    }
    const first = history[1];
    expect(first.valuationHistory.at(-1)!.nord.backlog).toBeGreaterThanOrEqual(first.firms.nord.repairDue!);
  });

  it('are not forgotten by a company without money: it keeps working at reduced capacity and pays later', () => {
    const poor = start('poor', QUIET.version);
    const amount = poor.accounts.nord - 2_000_000;
    transfer(poor, { turn: 1, from: 'nord', to: 'external', amount, reason: 'fixedCosts', ref: 'test' });
    poor.firms.nord.bookEquityBase -= amount;
    let s = inject(poor, { ...failure, intensity: 0.75, plateau: 2 });
    let delayed = false;
    let weeks = 0;
    do {
      s = resolveTurn(s, []);
      checkInvariants(s);
      delayed ||= s.news.some((n) => n.event?.phase === 'delayed');
      expect(lastReport(s, 'nord').output).toBeGreaterThan(0);
      weeks++;
    } while (s.world!.shocks.length > 0 && weeks < 60);
    expect(delayed).toBe(true);
    expect(weeks).toBeGreaterThan(2);
    expect(s.world!.shocks).toHaveLength(0);
    expect(s.firms.nord.repairDue).toBe(0);
  }, 60_000);

  it('spread down the supply chain through real shortages', () => {
    const quiet = start('chain', QUIET.version);
    const hit = resolveTurn(
      inject(quiet, { ...failure, intensity: 0.8 }, shock('failure', ['volta'], { intensity: 0.8 })),
      [],
    );
    const calm = resolveTurn(quiet, []);
    const report = hit.sectorReports.at(-1)!;
    expect(report.energy.delivered).toBeLessThan(report.energy.desired);
    expect(report.energy.chain.join(' ')).toContain('Awaria');
    const downstream = ['ore', 'steel', 'construction'] as const;
    for (const sector of downstream) {
      expect(report[sector].delivered).toBeLessThan(calm.sectorReports.at(-1)![sector].delivered);
    }
    expect(report.steel.chain[0]).toContain('Awaria');
    expect(hit.prices.energy).toBeGreaterThan(calm.prices.energy);
  });
});

describe('events change the economy, not share prices', () => {
  const quiet = () => start('effects', QUIET.version);
  const output = (s: GameState, ids: FirmId[]) => ids.reduce((a, id) => a + lastReport(s, id).output, 0);
  const calm = () => run(quiet(), 6);
  const withShock = (item: Shock) => run(inject(quiet(), item), 6);

  it('combines overlapping events once each and never below the floor', () => {
    const state = quiet();
    state.world!.shocks.push(
      shock('failure', ['titan'], { intensity: 0.5, active: true }),
      shock('mine-problem', ['titan'], { intensity: 0.4, active: true }),
    );
    const effects = weekEffects(QUIET, state.world!, 1);
    expect(effects.capacity.titan).toBeCloseTo(0.3, 6);
    expect(effects.capacityCauses.titan).toHaveLength(2);
    state.world!.shocks.push(shock('mine-problem', ['titan'], { intensity: 0.7, active: true, id: 'third' }));
    expect(weekEffects(QUIET, state.world!, 1).capacity.titan).toBe(QUIET.dynamics!.minEventCapacity);
  });

  it('build up and fade gradually', () => {
    const item = shock('construction-boom', [], { start: 10, ramp: 3, plateau: 2, decay: 3 });
    expect([9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map((w) => envelope(item, w))).toEqual([
      0, 0.25, 0.5, 0.75, 1, 1, 0.75, 0.5, 0.25, 0,
    ]);
  });

  it('lower orders, production and revenue when construction demand collapses', () => {
    const hit = withShock(shock('construction-bust', [], { plateau: 20, intensity: 0.4 }));
    const base = calm();
    const desired = (s: GameState) => s.sectorReports.at(-1)!.construction.desired;
    expect(desired(hit)).toBeLessThan(desired(base) * 0.85);
    expect(output(hit, ['metro', 'horizon'])).toBeLessThan(output(base, ['metro', 'horizon']));
    expect(lastReport(hit, 'metro').revenue + lastReport(hit, 'horizon').revenue).toBeLessThan(
      lastReport(base, 'metro').revenue + lastReport(base, 'horizon').revenue,
    );
    expect(hit.sectorReports.at(-1)!.construction.finalDemand!.external).toBeLessThan(0.7);
  });

  it('raise orders in a boom, while production stays limited by capacity', () => {
    const hit = withShock(shock('steel-export-boom', [], { plateau: 20, intensity: 0.45 }));
    const base = calm();
    expect(hit.sectorReports.at(-1)!.steel.desired).toBeGreaterThan(base.sectorReports.at(-1)!.steel.desired * 1.1);
    for (const id of ['atlas', 'nova'] as const) {
      expect(lastReport(hit, id).output).toBeLessThanOrEqual(lastReport(hit, id).capacity);
    }
  });

  it('lower the labour cost of food producers after a good harvest', () => {
    const hit = withShock(shock('good-harvest', ['greenfield', 'agro'], { plateau: 20, intensity: 0.3 }));
    const base = calm();
    const perUnit = (s: GameState) => lastReport(s, 'greenfield').wages / lastReport(s, 'greenfield').sold;
    expect(perUnit(hit)).toBeLessThan(perUnit(base) * 0.8);
  });

  it('never write a share price: valuations equal the engine formula applied to the books', () => {
    const state = run(start('prices'), 20);
    const forecasted = state.valuationHistory.at(-1)!;
    for (const { id } of FIRMS) {
      const v = forecasted[id];
      expect(v.equity).toBe(Math.max(0, v.enterpriseValue + v.cash + v.inventoryValue - v.arrears - v.backlog));
    }
  });
});

describe('recovery', () => {
  it('returns to ordinary production once events are over', () => {
    const quiet = start('recovery', QUIET.version);
    const calm = run(quiet, 30);
    const hit = run(
      inject(quiet, shock('failure', ['nord'], { intensity: 0.75 }), shock('systemic-crisis', [], { intensity: 0.35, plateau: 6, ramp: 2, decay: 3 })),
      30,
    );
    const total = (s: GameState) => FIRMS.reduce((a, f) => a + lastReport(s, f.id).output, 0);
    expect(total(hit)).toBeGreaterThan(total(calm) * 0.93);
    expect(hit.world!.shocks).toHaveLength(0);
  }, 60_000);
});

describe('authority over management decisions', () => {
  /** The player holds exactly the control block. */
  const owner = (balanceVersion: string) => {
    let state = createGame({ scenarioId: 'energy-crisis', seed: 'authority', balanceVersion, turns: null });
    state.accounts.player += 20_000_000;
    state.accounts.external -= 20_000_000;
    state.openingAccounts.player += 20_000_000;
    state.openingAccounts.external -= 20_000_000;
    state.checkpoint = { ...state.openingAccounts };
    state.shares.terra = { marketFund: 49, player: 51 };
    state.firms.terra.controller = 'player';
    return state;
  };
  const policy: Order = { type: 'policy', firmId: 'terra', dividend: 'maximize', outputLimitPct: 75, maintenance: 'standard' };

  it('is carried out by an owner who keeps control', () => {
    const next = resolveTurn(owner(DOM01.version), [policy]);
    expect(next.firms.terra.policy.outputLimitPct).toBe(75);
    expect(next.decisions.find((d) => d.investorId === 'player')!.cancelled).toBeUndefined();
  });

  it('is cancelled and reported when control is sold in the same week', () => {
    const next = resolveTurn(owner(DOM01.version), [policy, { type: 'sell', firmId: 'terra', shares: 5 }]);
    expect(next.decisions.find((d) => d.order.type === 'policy' && d.investorId === 'player')!.cancelled).toBeTruthy();
    expect(next.firms.terra.policy).toEqual({ dividend: 'standard', outputLimitPct: 100, maintenance: 'standard' });
    expect(next.news.some((n) => n.id.startsWith('cancelled-1-terra'))).toBe(true);
    expect(next.news.some((n) => n.id === 'policy-1-terra')).toBe(false);
  });

  it('starts for a new owner only in the following week', () => {
    const state = createGame({ scenarioId: 'energy-crisis', seed: 'authority', balanceVersion: DOM01.version, turns: null });
    expect(checkOrders(state, 'player', [{ type: 'buy', firmId: 'terra', shares: 51 }, policy]).ok).toBe(false);
  });

  it('is unchanged for careers on the earlier balance', () => {
    const next = resolveTurn(owner('bal01'), [policy, { type: 'sell', firmId: 'terra', shares: 5 }]);
    expect(next.decisions.find((d) => d.order.type === 'policy' && d.investorId === 'player')!.cancelled).toBeUndefined();
  });
});

describe('a long living career', () => {
  const WEEKS = 400;
  let state: GameState;
  const seen = new Set<string>();
  const eventsPerPeriod = [0, 0, 0, 0];
  const sizes: number[] = [];

  beforeAll(() => {
    state = start('long-living');
    while (state.turn <= WEEKS) {
      state = resolveTurn(state, []);
      for (const n of state.news) {
        if (n.turn === state.turn && n.event?.phase === 'active') {
          seen.add(n.event.type);
          eventsPerPeriod[Math.floor((state.turn - 2) / 100)]++;
        }
      }
      if (state.turn % 100 === 1) sizes.push(serializeSave({ state, pending: [] }).length);
    }
  }, 180_000);

  it('keeps producing new situations in every period', () => {
    for (const n of eventsPerPeriod) expect(n).toBeGreaterThan(5);
    expect(seen.size).toBeGreaterThanOrEqual(7);
    expect(seen.has('failure')).toBe(true);
  });

  it('stays solvent in its books, bounded in size and productive', () => {
    checkInvariants(state);
    expect(totalMoney(state.accounts)).toBe(totalMoney(state.openingAccounts));
    expect(Math.max(...sizes)).toBeLessThan(2_500_000);
    for (const { id } of FIRMS) expect(lastReport(state, id).output).toBeGreaterThan(0);
    expect(state.world!.shocks.length).toBeLessThan(12);
    expect(Object.keys(state.world!.lastEnd).length).toBeLessThan(80);
    for (const id of INVESTOR_IDS) expect(state.accounts[id]).toBeGreaterThanOrEqual(0);
  });
});
