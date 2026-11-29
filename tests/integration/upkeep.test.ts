/** The economy with maintenance and make-to-stock switched on. */
import { describe, expect, it } from 'vitest';
import { investorAttribution, marketAttribution } from '../../src/engine/analysis';
import { CLASSIC, deriveBalance } from '../../src/engine/config/balance';
import { getBalance, registerBalance } from '../../src/engine/config/versions';
import { FIRMS } from '../../src/engine/config/world';
import { checkInvariants } from '../../src/engine/invariants';
import { totalMoney } from '../../src/engine/ledger';
import { FULL_CONDITION, restoreCost } from '../../src/engine/maintenance';
import { rngFor } from '../../src/engine/random';
import { sum } from '../../src/engine/resources';
import { investorWealth } from '../../src/engine/scoring';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { checkOrders } from '../../src/engine/orders';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { INVESTOR_IDS, MAINTENANCE_LEVELS, type GameState, type Order } from '../../src/engine/types';

const upkeep = deriveBalance(CLASSIC, 'test:full', 'test', {
  maintenance: { enabled: true, agingWear: 0.004, usageWear: 0.012, costFactor: 1.5 },
  valuation: { ebitdaMultiple: 40, floorBasis: 'replacement' },
  stock: { makeToStock: true, buffer: 0.05, holdingRate: 0.01 },
});
registerBalance(upkeep);

const start = (seed: string) => createGame({ scenarioId: 'energy-crisis', seed, balanceVersion: upkeep.version });

function randomOrders(state: GameState): Order[] {
  const rng = rngFor(state.seed, 'upkeep-test', state.turn);
  const orders: Order[] = [];
  for (let i = 0; i < 10 && orders.length < 3; i++) {
    const firm = FIRMS[Math.floor(rng() * FIRMS.length)];
    const owned = state.shares[firm.id].player ?? 0;
    const order: Order =
      state.firms[firm.id].controller === 'player' && rng() < 0.8
        ? { type: 'policy', firmId: firm.id, dividend: rng() < 0.5 ? 'maximize' : 'retain', outputLimitPct: 100, maintenance: MAINTENANCE_LEVELS[Math.floor(rng() * 4)] }
        : owned > 0 && rng() < 0.3
          ? { type: 'sell', firmId: firm.id, shares: 1 + Math.floor(rng() * owned) }
          : { type: 'buy', firmId: firm.id, shares: 1 + Math.floor(rng() * (rng() < 0.3 ? 55 : 8)) };
    if (checkOrders(state, 'player', [...orders, order]).ok) orders.push(order);
  }
  return orders;
}

function play(seed: string, turns = 12): GameState {
  let state = createGame({ scenarioId: 'energy-crisis', seed, balanceVersion: upkeep.version, turns });
  while (state.status === 'playing') state = resolveTurn(state, randomOrders(state));
  return state;
}

describe('maintenance and storage in play', () => {
  const state = play('upkeep');
  const payments = (reason: string) => state.ledger.filter((t) => t.reason === reason);

  it('pays maintenance to a real receiver, through the ledger, once per firm and week', () => {
    const paid = payments('maintenance');
    expect(paid.length).toBeGreaterThan(50);
    expect(paid.every((t) => t.to === 'external' && t.from === t.firmId && t.amount > 0)).toBe(true);
    expect(new Set(paid.map((t) => `${t.turn}:${t.from}`)).size).toBe(paid.length);
    for (const f of FIRMS) {
      for (const r of state.firms[f.id].reports) {
        const booked = sum(paid.filter((t) => t.from === f.id && t.turn === r.turn).map((t) => t.amount));
        expect(booked).toBe(r.maintenance);
      }
    }
  });
  it('charges maintenance and storage in the result exactly once, apart from depreciation', () => {
    for (const f of FIRMS) {
      for (const r of state.firms[f.id].reports) {
        expect(r.ebitda).toBe(r.revenue - r.inputCost - r.wages - r.waste - r.fixedCosts - r.storageCost - r.maintenance);
        expect(r.netIncome).toBe(r.ebitda - r.depreciation);
      }
    }
  });
  it('storage payments match the booked holding costs', () => {
    const booked = sum(FIRMS.flatMap((f) => state.firms[f.id].reports.map((r) => r.storageCost)));
    expect(booked).toBeGreaterThan(0);
    expect(sum(payments('storage').map((t) => t.amount))).toBeLessThanOrEqual(booked);
  });
  it('keeps money, shares, stock and books intact over 30 random games', () => {
    for (let i = 0; i < 30; i++) {
      const game = play(`upkeep-${i}`);
      checkInvariants(game);
      expect(totalMoney(game.accounts)).toBe(totalMoney(game.openingAccounts));
    }
  }, 120_000);
  it('survives a 52 week run', () => {
    const game = play('long', 52);
    expect(game.sectorReports).toHaveLength(52);
    checkInvariants(game);
  });
  it('is deterministic', () => expect(hashState(play('upkeep'))).toBe(hashState(state)));
  it('saves, reloads, continues identically and restarts clean', () => {
    let a = start('save');
    for (let i = 0; i < 5; i++) a = resolveTurn(a, randomOrders(a));
    const b = deserializeSave(serializeSave({ state: a, pending: [] })).state;
    expect(b.balanceVersion).toBe(upkeep.version);
    expect(hashState(resolveTurn(b, randomOrders(b)))).toBe(hashState(resolveTurn(a, randomOrders(a))));
    const fresh = start('save');
    expect(Object.values(fresh.firms).every((f) => f.condition === FULL_CONDITION && f.reports.length === 0)).toBe(true);
  });
});

describe('neglect', () => {
  const buy: Order = { type: 'buy', firmId: 'terra', shares: 51 };
  const policy = (maintenance: 'none' | 'standard'): Order => ({ type: 'policy', firmId: 'terra', dividend: 'retain', outputLimitPct: 100, maintenance });
  /** Buys control in week 1, sets the policy in week 2 and plays to the given week. */
  const run = (level: 'none' | 'standard', weeks: number) => {
    let state = resolveTurn(start('neglect'), [buy]);
    state = resolveTurn(state, [policy(level)]);
    while (state.turn <= weeks) state = resolveTurn(state, []);
    expect(state.firms.terra.controller).toBe('player');
    return state;
  };
  const kept = run('standard', 3);
  const skipped = run('none', 3);

  it('keeps cash but loses condition', () => {
    expect(skipped.accounts.terra).toBeGreaterThan(kept.accounts.terra);
    expect(skipped.firms.terra.condition).toBeLessThan(kept.firms.terra.condition);
  });
  it('does not pump the valuation: the saved cash is offset by the repair bill', () => {
    const a = kept.valuationHistory.at(-1)!.terra;
    const b = skipped.valuationHistory.at(-1)!.terra;
    expect(b.normalizedEbitda).toBe(a.normalizedEbitda);
    expect(b.backlog).toBeGreaterThan(0);
    expect(Math.abs(b.equity - a.equity)).toBeLessThanOrEqual(restoreCost(upkeep, 'terra', 100));
  });
});

describe('autonomous boards', () => {
  it('maintain uncontrolled firms and keep them as new while they can pay', () => {
    let state = start('auto');
    while (state.status === 'playing') state = resolveTurn(state, []);
    for (const f of FIRMS) {
      if (!state.firms[f.id].controller) expect(state.firms[f.id].condition).toBeGreaterThan(900_000);
    }
  });
});

describe('make-to-stock', () => {
  it('can leave unsold goods and push a price below its base', () => {
    let below = false;
    for (let i = 0; i < 5; i++) {
      const game = play(`stock-${i}`);
      below ||= game.priceHistory.some((p) =>
        (['ore', 'steel', 'food'] as const).some((s) => p[s] < getBalance(game.balanceVersion).sectors[s].basePrice),
      );
    }
    expect(below).toBe(true);
  });
});

describe('attribution', () => {
  it.each([[CLASSIC.version], [upkeep.version]])('explains every investor result to the cent (%s)', (version) => {
    for (let i = 0; i < 6; i++) {
      let state = createGame({ scenarioId: 'energy-crisis', seed: `attr-${i}`, balanceVersion: version });
      while (state.status === 'playing') {
        const orders = randomOrders(state).map((o) => (o.type === 'policy' && version === CLASSIC.version ? { ...o, maintenance: 'standard' as const } : o));
        state = resolveTurn(state, checkOrders(state, 'player', orders).ok ? orders : []);
      }
      for (const id of INVESTOR_IDS) {
        const a = investorAttribution(state, id);
        expect(a.total).toBe(investorWealth(state, id).realizable - getBalance(version).accounts.investor);
      }
    }
  });
  it('sums the market parts to the change of all equity', () => {
    const state = play('market-attr');
    const { startValue, dividends: _paid, ...parts } = marketAttribution(state);
    const end = sum(FIRMS.map((f) => state.valuationHistory.at(-1)![f.id].equity));
    expect(sum(Object.values(parts))).toBe(end - startValue);
  });
});
