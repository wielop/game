/** The game is a career without a time limit. */
import { beforeAll, describe, expect, it } from 'vitest';
import { investorAttribution } from '../../src/engine/analysis';
import { BAL01 } from '../../src/engine/config/bal01';
import { CLASSIC } from '../../src/engine/config/balance';
import { DOM01 } from '../../src/engine/config/dom01';
import { DEFAULT_BALANCE_VERSION } from '../../src/engine/config/versions';
import { FIRMS } from '../../src/engine/config/world';
import { checkInvariants } from '../../src/engine/invariants';
import { totalMoney } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { rngFor } from '../../src/engine/random';
import { sum } from '../../src/engine/resources';
import { CAREER_HISTORY_WEEKS } from '../../src/engine/retention';
import { investorWealth } from '../../src/engine/scoring';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { positionResults } from '../../src/engine/summary';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { INVESTOR_IDS, type GameState, type Order } from '../../src/engine/types';

/** These suites cover the economy of 0.1.2, whatever the default balance is. */
const start = (seed: string) => createGame({ scenarioId: 'energy-crisis', seed, turns: null, balanceVersion: DOM01.version });

function randomOrders(state: GameState): Order[] {
  const rng = rngFor(state.seed, 'career-player', state.turn);
  const orders: Order[] = [];
  for (let i = 0; i < 6 && orders.length < 3; i++) {
    const firm = FIRMS[Math.floor(rng() * FIRMS.length)];
    const owned = state.shares[firm.id].player ?? 0;
    const order: Order =
      owned > 0 && rng() < 0.4
        ? { type: 'sell', firmId: firm.id, shares: 1 + Math.floor(rng() * owned) }
        : { type: 'buy', firmId: firm.id, shares: 1 + Math.floor(rng() * 10) };
    if (checkOrders(state, 'player', [...orders, order]).ok) orders.push(order);
  }
  return orders;
}

const production = (s: GameState) => FIRMS.map((f) => s.firms[f.id].reports.at(-1)!.output);

describe('career', () => {
  const WEEKS = 400;
  let state: GameState;
  const sizes: number[] = [];
  const early = { output: 0, external: 0 };

  beforeAll(() => {
    state = start('career');
    while (state.turn <= WEEKS) {
      state = resolveTurn(state, randomOrders(state));
      if (state.turn === 21) early.output = sum(production(state));
      if (state.turn % 100 === 0) sizes.push(serializeSave({ state, pending: [] }).length);
    }
  }, 120_000);

  it('is the default kind of new game and never ends', () => {
    expect(DEFAULT_BALANCE_VERSION).toBe('corp01');
    expect(state.turns).toBeNull();
    expect(state.status).toBe('playing');
    expect(state.turn).toBe(WEEKS + 1);
  });

  it('keeps the money pool closed and the books provable', () => {
    checkInvariants(state);
    expect(totalMoney(state.accounts)).toBe(totalMoney(state.openingAccounts));
  });

  it('does not run the economy dry: money circulates back to the external account', () => {
    expect(state.accounts.external).toBeGreaterThan(300_000_000);
    expect(sum(production(state))).toBeGreaterThan(early.output * 0.9);
    const returns = state.ledger.filter((t) => t.reason === 'circulation');
    expect(returns.length).toBeGreaterThan(0);
    expect(returns.every((t) => t.to === 'external' && t.amount > 0)).toBe(true);
    for (const f of FIRMS) {
      expect(state.firms[f.id].arrears).toBe(0);
      expect(state.firms[f.id].ppe).toBeGreaterThan(0);
    }
  });

  it('keeps one year of detail, so the state and the save stop growing', () => {
    const first = state.turn - CAREER_HISTORY_WEEKS;
    expect(Math.min(...state.ledger.map((t) => t.turn))).toBeGreaterThanOrEqual(first);
    expect(state.valuationHistory).toHaveLength(CAREER_HISTORY_WEEKS + 2 - 1);
    expect(state.priceHistory).toHaveLength(state.valuationHistory.length);
    expect(state.historyStart + state.valuationHistory.length - 1).toBe(WEEKS);
    expect(state.sectorReports).toHaveLength(CAREER_HISTORY_WEEKS);
    expect(state.firms.nord.reports).toHaveLength(CAREER_HISTORY_WEEKS);
    expect(sizes.at(-1)!).toBeLessThan(3_000_000);
    expect(sizes.at(-1)!).toBeLessThan(sizes[1] * 1.2);
  });

  it('keeps lifetime results exact after old history is gone', () => {
    for (const id of INVESTOR_IDS) {
      const change = investorWealth(state, id).realizable - BAL01.accounts.investor;
      const parts = investorAttribution(state, id);
      expect(parts.total).toBe(change);
      expect(sum(positionResults(state, id).map((p) => p.profit)) + parts.levy).toBe(change);
    }
  });

  it('saves, reloads and continues identically', () => {
    const loaded = deserializeSave(serializeSave({ state, pending: [] })).state;
    expect(hashState(resolveTurn(loaded, randomOrders(loaded)))).toBe(hashState(resolveTurn(state, randomOrders(state))));
  });
});

describe('career settings', () => {
  it('is deterministic', () => {
    const run = () => {
      let s = start('same');
      for (let i = 0; i < 70; i++) s = resolveTurn(s, randomOrders(s));
      return hashState(s);
    };
    expect(run()).toBe(run());
  });
  it('dropping history changes nothing that happens', () => {
    let windowed = start('window');
    let full = createGame({ scenarioId: 'energy-crisis', seed: 'window', turns: null, historyWeeks: null, balanceVersion: DOM01.version });
    for (let i = 0; i < 80; i++) {
      windowed = resolveTurn(windowed, randomOrders(windowed));
      full = resolveTurn(full, randomOrders(full));
    }
    expect(windowed.accounts).toEqual(full.accounts);
    expect(windowed.totals).toEqual(full.totals);
    expect(windowed.wealthHistory.at(-1)).toEqual(full.wealthHistory.at(-1));
  });
  it('is refused for a balance without money circulation', () => {
    expect(() => createGame({ scenarioId: 'energy-crisis', seed: 'x', turns: null, balanceVersion: CLASSIC.version })).toThrow(RangeError);
  });
  it.each([0, -1, 1.5, Number.NaN])('rejects a length of %s', (turns) => {
    expect(() => createGame({ scenarioId: 'energy-crisis', seed: 'x', turns })).toThrow(RangeError);
  });
});

describe('a career survives its owners', () => {
  it('neglect cannot kill a company, let alone the economy', () => {
    let state = createGame({ scenarioId: 'energy-crisis', seed: 'neglect-career', turns: null, balanceVersion: DOM01.version });
    while (state.turn <= 260) {
      const orders: Order[] = [];
      for (const id of ['terra', 'titan']) {
        const firm = state.firms[id];
        const owned = state.shares[id].player ?? 0;
        const wanted: Order | undefined =
          firm.controller !== 'player'
            ? { type: 'buy', firmId: id, shares: Math.max(1, Math.min(26, 51 - owned, state.shares[id].marketFund ?? 0)) }
            : firm.policy.maintenance !== 'none'
              ? { type: 'policy', firmId: id, dividend: 'maximize', outputLimitPct: 100, maintenance: 'none' }
              : undefined;
        if (wanted && checkOrders(state, 'player', [...orders, wanted]).ok) orders.push(wanted);
      }
      state = resolveTurn(state, orders);
    }
    expect(state.firms.terra.condition).toBeLessThan(700_000);
    for (const f of FIRMS) {
      expect(state.firms[f.id].reports.slice(-26).some((r) => r.output > 0), f.id).toBe(true);
    }
    checkInvariants(state);
  }, 60_000);
  it('survives several long runs: nobody sells more than the market fund can pay', () => {
    for (let i = 0; i < 3; i++) {
      let state = start(`survive-${i}`);
      while (state.turn <= 200) state = resolveTurn(state, randomOrders(state));
      checkInvariants(state);
    }
  }, 120_000);
});

describe('published balances stay frozen', () => {
  it('have the recorded fingerprints', () => {
    expect([hashState(CLASSIC), hashState(BAL01)]).toMatchSnapshot();
  });
});
