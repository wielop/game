/** WORLD-01: world definitions, the production graph and the economy of 48 companies. */
import { beforeAll, describe, expect, it } from 'vitest';
import { deriveBalance } from '../../src/engine/config/balance';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { DEFAULT_BALANCE_VERSION, getBalance, registerBalance, worldFor } from '../../src/engine/config/versions';
import { WORLD01 } from '../../src/engine/config/world01';
import { CLASSIC_WORLD } from '../../src/engine/config/world';
import { profile } from '../../src/engine/corp/profile';
import { openProject } from '../../src/engine/corp/projects';
import { forecast } from '../../src/engine/forecast';
import { incomeFactors } from '../../src/engine/households';
import { checkInvariants } from '../../src/engine/invariants';
import { totalMoney, transfer } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { GameState, Order } from '../../src/engine/types';
import { publicView } from '../../src/engine/view';
import { productionOrder, topologicalOrder, validateWorld, WorldError } from '../../src/engine/world/graph';

const world = worldFor(WORLD01.version);
const start = (seed = 'world') => createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null, balanceVersion: 'world02' });

describe('world definitions', () => {
  it('describe 48 working companies in 12 sectors with fifteen competitors', () => {
    expect(DEFAULT_BALANCE_VERSION).toBe('eco13b');
    expect(world.firms).toHaveLength(48);
    expect(world.sectors).toHaveLength(12);
    expect(world.investors).toHaveLength(16);
    for (const s of world.sectorIds) expect(world.firms.filter((f) => f.sector === s)).toHaveLength(4);
    expect(new Set(world.firms.map((f) => f.name)).size).toBe(48);
    expect(validateWorld(WORLD01)).toEqual([]);
    for (const version of ['0.1.0', 'bal01', 'dom01', 'mkt01', 'corp01']) {
      expect(worldFor(version).id).toBe(CLASSIC_WORLD.id);
    }
  });

  it('derive the production order from the recipes', () => {
    expect(productionOrder(getBalance('corp01'))).toEqual(['energy', 'ore', 'logistics', 'steel', 'food', 'construction']);
    const order = productionOrder(WORLD01);
    for (const s of order) {
      for (const input of Object.keys(WORLD01.sectors[s].recipe)) expect(order.indexOf(input)).toBeLessThan(order.indexOf(s));
    }
  });

  it('report cycles, missing sectors and broken definitions in words', () => {
    expect(() => topologicalOrder(['a', 'b'], (s) => (s === 'a' ? ['b'] : ['a']))).toThrow(WorldError);
    expect(() => topologicalOrder(['a', 'b'], (s) => (s === 'a' ? ['b'] : ['a']))).toThrow(/Cykl/);
    expect(() => topologicalOrder(['a'], () => ['ghost'])).toThrow(/nieistniejących/);
    const cyclic = deriveBalance(WORLD01, 'world-cycle', 'cycle', {
      sectors: { ...WORLD01.sectors, energy: { ...WORLD01.sectors.energy, recipe: { retail: 100 } } },
    });
    registerBalance(cyclic);
    expect(validateWorld(cyclic).join(' ')).toMatch(/Cykl/);
    expect(() => createGame({ scenarioId: CAREER_SCENARIO, seed: 'x', turns: null, balanceVersion: cyclic.version })).toThrow(RangeError);
  });

  it('give companies of one sector different sizes, costs and value', () => {
    const state = start();
    for (const s of world.sectorIds) {
      const firms = world.firms.filter((f) => f.sector === s);
      expect(new Set(firms.map((f) => f.capacity)).size).toBe(4);
      expect(new Set(firms.map((f) => profile(WORLD01, f.id).wage)).size).toBeGreaterThan(1);
    }
    const values = world.firms.map((f) => state.valuationHistory[0][f.id].equity / 100);
    expect(values.filter((v) => v < 300_000).length).toBeGreaterThanOrEqual(8);
    expect(values.filter((v) => v >= 300_000 && v < 1_000_000).length).toBeGreaterThanOrEqual(15);
    expect(values.filter((v) => v >= 1_000_000).length).toBeGreaterThanOrEqual(5);
    // A newcomer can take over some small companies outright with the opening capital.
    expect(values.filter((v) => v * 0.51 * 1.2 <= 250_000).length).toBeGreaterThanOrEqual(10);
  });
});

describe('the economy of 48 companies', () => {
  const WEEKS = 30;
  let state: GameState;
  let first: GameState;
  beforeAll(() => {
    state = start('economy');
    for (let i = 0; i < WEEKS; i++) {
      state = resolveTurn(state, []);
      if (i === 0) first = state;
    }
  }, 120_000);

  it('runs every sector and every company', () => {
    for (const s of world.sectorIds) {
      expect(first.sectorReports.at(-1)![s].produced).toBeGreaterThan(0);
      expect(first.sectorReports.at(-1)![s].delivered).toBeGreaterThan(0);
    }
    for (const f of world.firms) {
      expect(first.firms[f.id].reports.at(-1)!.revenue).toBeGreaterThan(0);
      expect(state.firms[f.id].reports.at(-1)!.output).toBeGreaterThan(0);
    }
  });

  it('keeps money, shares and books right', () => {
    checkInvariants(state);
    expect(totalMoney(state.accounts)).toBe(totalMoney(state.openingAccounts));
  });

  it('moves inputs between companies along the recipes', () => {
    const week = state.turn - 1;
    for (const t of state.ledger.filter((x) => x.turn === week && x.reason === 'goods' && world.firmIds.includes(x.from))) {
      expect(Object.keys(WORLD01.sectors[world.firm(t.from).sector].recipe)).toContain(t.sector);
    }
  });

  it('has competitors doing different things', () => {
    const buyers = new Set(state.market!.trades.map((t) => t.buyer));
    expect(world.investorIds.slice(1).filter((id) => buyers.has(id)).length).toBeGreaterThanOrEqual(11);
    // From WORLD-02 control comes through bids to shareholders, which is slower in the first months.
    expect(Object.values(state.firms).filter((f) => f.controller).length).toBeGreaterThan(0);
    const reasons = new Set(state.decisions.map((d) => d.investorId));
    expect(reasons.size).toBeGreaterThanOrEqual(11);
  });

  it('stays deterministic, keeps a short ledger and survives saving', () => {
    expect(new Set(state.ledger.map((t) => t.turn)).size).toBeLessThanOrEqual(6);
    const text = serializeSave({ state, pending: [] });
    expect(text.length).toBeLessThan(8_000_000);
    const loaded = deserializeSave(text).state;
    expect(hashState(resolveTurn(loaded, []))).toBe(hashState(resolveTurn(state, [])));
  }, 60_000);

  it('shares projections between investors without changing them', () => {
    const view = publicView(state);
    const a = forecast(view, { horizon: 8 });
    expect(forecast(view, { horizon: 8 })).toBe(a);
    expect(forecast(view, { horizon: 8, shocks: [{ firmId: 'nord', capacityLoss: 0.5, startIn: 0, duration: 2 }] })).not.toBe(a);
    expect(forecast(publicView(state), { horizon: 8 })).toEqual(a);
  });
});

describe('household demand', () => {
  it('follows income and savings, essentials less than durables, without handing out money', () => {
    const state = start('households');
    const base = incomeFactors(WORLD01, state);
    expect(base['households:food']).toBeCloseTo(1, 2);
    const poorer = incomeFactors(WORLD01, { ...state, households: { ...state.households!, income: state.households!.income * 0.85 } });
    expect(poorer['households:automotive']).toBeLessThan(poorer['households:food']);
    expect(poorer['households:food']).toBeLessThan(1.001);
    // Orders in money follow the budget as a whole.
    const spend = (f: Record<string, number>) =>
      Object.entries(WORLD01.finalDemand.households).reduce((a, [s, u]) => a + u! * WORLD01.sectors[s].basePrice * f[`households:${s}`], 0);
    expect(spend(poorer)).toBeLessThan(spend(base) * 0.93);
    const after = resolveTurn(state, []);
    expect(totalMoney(after.accounts)).toBe(totalMoney(after.openingAccounts));
    expect(after.households!.income).toBeGreaterThan(0);
  });
});

describe('player in the large world', () => {
  it('buys a small company, invests and receives dividends', () => {
    let s = start('small');
    const small = [...world.firms].sort((a, b) => s.valuationHistory[0][a.id].equity - s.valuationHistory[0][b.id].equity)[2];
    const offer: Order = { type: 'offer', firmId: small.id, side: 'buy', counterparty: 'marketFund', shares: 55, price: Math.round(s.valuationHistory[0][small.id].price * 1.25) };
    expect(checkOrders(s, 'player', [offer]).ok).toBe(true);
    s = resolveTurn(s, [offer]);
    expect(s.firms[small.id].controller).toBe('player');
    transfer(s, { turn: s.turn, from: 'external', to: small.id, amount: 20_000_000, reason: 'capex', ref: 'test' });
    s.firms[small.id].bookEquityBase += 20_000_000;
    for (const r of s.firms[small.id].reports) r.bookEquity += 20_000_000;
    const running = openProject(s.firms[small.id]);
    if (!running) s = resolveTurn(s, [{ type: 'project', firmId: small.id, project: 'automation' }]);
    for (let i = 0; i < 14; i++) s = resolveTurn(s, []);
    checkInvariants(s);
    expect(s.firms[small.id].corp!.capex).toBeGreaterThan(0);
    expect(s.ledger.some((t) => t.reason === 'dividend' && t.to === 'player')).toBe(true);
  }, 60_000);

  it('allows many orders, within the technical limit', () => {
    const s = start('orders');
    const orders: Order[] = world.firms.slice(0, 20).map((f) => ({ type: 'buy', firmId: f.id, shares: 1, limit: Math.round(s.valuationHistory[0][f.id].price * 1.1) }));
    expect(checkOrders(s, 'player', orders).ok).toBe(true);
  });
});
