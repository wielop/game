import { describe, expect, it } from 'vitest';
import { decide } from '../../src/engine/ai/decide';
import { CLASSIC } from '../../src/engine/config/balance';
import { FIRMS } from '../../src/engine/config/world';
import { SCENARIOS } from '../../src/engine/config/scenarios';
import { checkInvariants, InvariantError } from '../../src/engine/invariants';
import { totalMoney } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { rngFor } from '../../src/engine/random';
import { investorWealth, ranking } from '../../src/engine/scoring';
import { deserializeSave, hashState, SaveError, serializeSave } from '../../src/engine/serialization';
import { positionResults, tradingCost } from '../../src/engine/summary';
import { sellProceeds } from '../../src/engine/exchange';
import { OrderError, resolveTurn, StaleTurnError } from '../../src/engine/turn';
import { toQty } from '../../src/engine/resources';
import { INVESTOR_IDS, type GameState, type Order } from '../../src/engine/types';
import { publicView } from '../../src/engine/view';
import { copy, newGame, playUntil } from '../helpers';

/** Random but valid player orders, derived from the seed. */
function randomOrders(state: GameState): Order[] {
  const rng = rngFor(state.seed, 'test-player', state.turn);
  const orders: Order[] = [];
  for (let i = 0; i < 8 && orders.length < 3; i++) {
    const firm = FIRMS[Math.floor(rng() * FIRMS.length)];
    const owned = state.shares[firm.id].player ?? 0;
    let order: Order;
    if (state.firms[firm.id].controller === 'player' && rng() < 0.7) {
      order = { type: 'policy', firmId: firm.id, dividend: rng() < 0.5 ? 'maximize' : 'retain', outputLimitPct: rng() < 0.5 ? 50 : 75, maintenance: 'standard' };
    } else if (owned > 0 && rng() < 0.3) {
      order = { type: 'sell', firmId: firm.id, shares: 1 + Math.floor(rng() * owned) };
    } else {
      order = { type: 'buy', firmId: firm.id, shares: 1 + Math.floor(rng() * (rng() < 0.2 ? 55 : 8)) };
    }
    if (checkOrders(state, 'player', [...orders, order]).ok) orders.push(order);
  }
  return orders;
}

function playRandom(seed: string): GameState {
  let state = newGame(seed);
  while (state.status === 'playing') state = resolveTurn(state, randomOrders(state));
  return state;
}

describe('full 12 week game', () => {
  const state = playRandom('full');

  it('runs to the end and finishes', () => {
    expect(state.status).toBe('finished');
    expect(state.sectorReports).toHaveLength(12);
    expect(state.wealthHistory).toHaveLength(13);
    expect(() => resolveTurn(state, [])).toThrow(StaleTurnError);
  });

  it('keeps every invariant across 40 random games (money, shares, books, no NaN)', () => {
    for (let i = 0; i < 40; i++) {
      const game = playRandom(`stress-${i}`);
      checkInvariants(game);
      expect(totalMoney(game.accounts)).toBe(totalMoney(game.openingAccounts));
    }
  }, 120_000);

  it('is deterministic: same seed and orders give the same state hash', () => {
    expect(hashState(playRandom('full'))).toBe(hashState(state));
  });

  it('a different seed gives a different game', () => {
    const a = playUntil(8, {}, 'alpha');
    const b = playUntil(8, {}, 'beta');
    expect(hashState({ ...a, seed: '' })).not.toBe(hashState({ ...b, seed: '' }));
  });

  it('every ledger entry has payer, payee, reason, reference and turn', () => {
    for (const tx of state.ledger) {
      expect(tx.from && tx.to && tx.reason && tx.ref).toBeTruthy();
      expect(tx.turn).toBeGreaterThanOrEqual(1);
    }
  });

  it('position results reconcile with the investor cash flow', () => {
    for (const id of INVESTOR_IDS) {
      const rows = positionResults(state, id);
      const profit = rows.reduce((t, r) => t + r.profit, 0);
      expect(investorWealth(state, id).realizable - CLASSIC.accounts.investor).toBe(profit);
    }
  });
});

describe('energy crisis', () => {
  const calm = playUntil(4);

  it('publishes signals in weeks 2 and 3 and nothing about the outcome before it happens', () => {
    for (const turn of [1, 2, 3, 4]) {
      const state = playUntil(turn);
      const visible = publicView(state).news;
      expect(visible.every((n) => n.turn <= turn && n.outage === undefined)).toBe(true);
      expect(visible.some((n) => n.id === 'nord-signal')).toBe(turn >= 2);
      expect(visible.some((n) => n.id === 'nord-report')).toBe(turn >= 3);
    }
  });

  it('cuts Nord Energy by 60% in weeks 4-6 and restores it in week 7', () => {
    const state = playUntil(9);
    const capacity = state.firms.nord.reports.map((r) => r.capacity);
    expect(capacity.slice(0, 8)).toEqual([75, 75, 75, 30, 30, 30, 75, 75].map(toQty));
  });

  it('creates a chain reaction through the economy with a traced cause', () => {
    const state = playUntil(5);
    const week = state.sectorReports[3];
    expect(calm.sectorReports.at(-1)!.steel.delivered).toBeGreaterThan(week.steel.delivered);
    expect(week.energy.causes).toEqual(['nord-outage']);
    expect(week.logistics.causes).toEqual(['nord-outage']);
    expect(week.steel.chain.slice(0, 2)).toEqual(['Awaria Nord Energy', 'niedobór energii']);
    expect(week.steel.chain.at(-1)).toBe('niedobór stali');
    expect(week.steel.chain.length).toBeGreaterThanOrEqual(3);
    expect(week.construction.causes).toEqual(['nord-outage']);
    expect(week.energy.nextPrice).toBeGreaterThan(week.energy.price);
  });

  it('the rival energy firm gains, the failed one loses value', () => {
    const before = playUntil(4).valuationHistory.at(-1)!;
    const after = playUntil(7).valuationHistory.at(-1)!;
    expect(after.nord.price).toBeLessThan(before.nord.price * 0.85);
    expect(after.volta.price).toBeGreaterThan(before.volta.price * 1.1);
  });
});

describe('control of a company', () => {
  const orders: Record<number, Order[]> = {
    1: [{ type: 'buy', firmId: 'terra', shares: 51 }],
    2: [{ type: 'policy', firmId: 'terra', dividend: 'maximize', outputLimitPct: 50, maintenance: 'standard' }],
  };

  it('starts the week after the majority is bought and unlocks management', () => {
    const state = playUntil(2, orders);
    expect(state.firms.terra.controller).toBe('player');
    expect(state.news.some((n) => n.title.includes('Przejmujesz kontrolę nad Terra'))).toBe(true);
  });

  it('policy changes real output and dividends are pro rata, never siphoned', () => {
    const state = playUntil(6, orders);
    const report = state.firms.terra.reports[1];
    expect(report.capacity).toBe(toQty(7));
    const week = state.ledger.find((t) => t.turn >= 2 && t.reason === 'dividend' && t.firmId === 'terra')!.turn;
    const paid = state.ledger.filter((t) => t.turn === week && t.reason === 'dividend' && t.firmId === 'terra');
    expect(paid.length).toBeGreaterThan(1);
    const perShare = new Set(paid.map((t) => t.amount / t.shares!));
    expect(perShare.size).toBe(1);
    expect(paid.reduce((n, t) => n + t.shares!, 0)).toBe(100);
  });

  it('cannot be used in the same week the shares are bought', () => {
    expect(() => resolveTurn(newGame(), [orders[1][0], orders[2][0]])).toThrow(OrderError);
  });

  it('reverts to autonomous management when the majority is sold', () => {
    const state = playUntil(4, { ...orders, 3: [{ type: 'sell', firmId: 'terra', shares: 10 }] });
    expect(state.firms.terra.controller).toBeNull();
    expect(state.firms.terra.policy).toEqual({ dividend: 'standard', outputLimitPct: 100, maintenance: 'standard' });
  });
});

describe('turn safety', () => {
  it('does not mutate the previous state', () => {
    const state = newGame();
    const before = hashState(state);
    resolveTurn(state, [{ type: 'buy', firmId: 'nord', shares: 5 }]);
    expect(hashState(state)).toBe(before);
  });
  it('rejects invalid player orders as a whole week', () => {
    const state = newGame();
    expect(() => resolveTurn(state, [{ type: 'buy', firmId: 'nord', shares: 5 }, { type: 'sell', firmId: 'volta', shares: 1 }])).toThrow(OrderError);
  });
  it('refuses to resolve the same week twice (double click)', () => {
    const first = resolveTurn(newGame(), [], { expectedTurn: 1 });
    expect(() => resolveTurn(first, [], { expectedTurn: 1 })).toThrow(StaleTurnError);
  });
  it('invariants catch invented money and shares', () => {
    const money = playUntil(3);
    money.accounts.player += 1;
    expect(() => checkInvariants(money)).toThrow(InvariantError);
    const shares = playUntil(3);
    shares.shares.nord.player = (shares.shares.nord.player ?? 0) + 1;
    expect(() => checkInvariants(shares)).toThrow(InvariantError);
    const nan = playUntil(3);
    nan.firms.nord.ppe = Number.NaN;
    expect(() => checkInvariants(nan)).toThrow(InvariantError);
  });
});

describe('competitors', () => {
  it('only produce legal orders, at most three, each with a reason', () => {
    for (let i = 0; i < 10; i++) {
      const state = playRandom(`ai-${i}`);
      const mine = state.decisions.filter((d) => d.investorId !== 'player');
      expect(mine.length).toBeGreaterThan(5);
      expect(mine.every((d) => d.reason && d.reason.length > 10)).toBe(true);
      for (let turn = 1; turn <= 12; turn++) {
        for (const id of ['kane', 'voss', 'crowe']) {
          expect(mine.filter((d) => d.turn === turn && d.investorId === id).length).toBeLessThanOrEqual(3);
        }
      }
    }
  }, 60_000);

  it('do not see the player orders of the same week', () => {
    const state = playUntil(3);
    const quiet = resolveTurn(state, []);
    const loud = resolveTurn(state, [{ type: 'buy', firmId: 'volta', shares: 25 }]);
    const ai = (s: GameState) => s.decisions.filter((d) => d.turn === 3 && d.investorId !== 'player').map((d) => [d.investorId, d.order, d.reason]);
    expect(ai(loud)).toEqual(ai(quiet));
  });

  it('cannot see the seed, the event schedule or unpublished news', () => {
    const state = playUntil(2);
    const view = publicView(state) as unknown as Record<string, unknown>;
    expect(view.seed).toBeUndefined();
    expect(view.aiMemory).toBeUndefined();
    expect(JSON.stringify(view.rules)).not.toContain('nord');
    expect(JSON.stringify(view)).not.toContain('nord-failure');
  });

  it('decide identically whatever the future holds', () => {
    const state = playUntil(3);
    const decideAll = (s: GameState) => ['kane', 'voss', 'crowe'].map((id) => decide(publicView(s), id as 'kane', s.aiMemory[id as 'kane'], 'fixed'));
    const original = decideAll(state);
    const event = SCENARIOS['energy-crisis'].events[0];
    const saved = copy(event);
    try {
      Object.assign(event, { firmId: 'volta', capacityLoss: 1, startTurn: 3, endTurn: 12 });
      expect(decideAll({ ...state, seed: 'another-future' })).toEqual(original);
    } finally {
      Object.assign(event, saved);
    }
  });

  it('do not mutate the state they look at', () => {
    const state = playUntil(5);
    const before = hashState(state);
    decide(publicView(state), 'voss', state.aiMemory.voss, 'x');
    expect(hashState(state)).toBe(before);
  });

  it('react to the warnings by cutting exposure to the endangered firm', () => {
    let sold = 0;
    for (let i = 0; i < 10; i++) {
      const state = playUntil(5, {}, `warn-${i}`);
      sold += state.decisions.filter((d) => d.order.type === 'sell' && d.order.firmId === 'nord' && d.turn <= 4).length;
    }
    expect(sold).toBeGreaterThan(0);
  }, 60_000);

  it('end up with different portfolios from each other', () => {
    const state = playUntil(4);
    const held = (id: string) => FIRMS.map((f) => state.shares[f.id][id] ?? 0).join(',');
    expect(new Set(['kane', 'voss', 'crowe'].map(held)).size).toBe(3);
  });
});

describe('trading cost', () => {
  it('equals the immediate loss of realizable wealth caused by the trades', () => {
    const state = playUntil(2, { 1: [{ type: 'buy', firmId: 'terra', shares: 20 }] });
    const price = state.valuationHistory[0].terra.price;
    const paid = state.decisions.find((d) => d.investorId === 'player')!.amount!;
    expect(tradingCost(state, 'player', 1)).toBe(sellProceeds(CLASSIC.market, price, 20) - paid);
    const later = playUntil(3, {
      1: [{ type: 'buy', firmId: 'terra', shares: 20 }],
      2: [{ type: 'sell', firmId: 'terra', shares: 8 }],
    });
    const quote = later.valuationHistory[1].terra.price;
    const got = later.decisions.find((d) => d.investorId === 'player' && d.turn === 2)!.amount!;
    expect(tradingCost(later, 'player', 2)).toBe(sellProceeds(CLASSIC.market, quote, 12) - sellProceeds(CLASSIC.market, quote, 20) + got);
  });
});

describe('ranking', () => {
  it('orders by realizable wealth and shares places on ties', () => {
    const rows = ranking(newGame().wealthHistory[0], ['player', 'kane', 'voss', 'crowe']);
    expect(rows.map((r) => r.place)).toEqual([1, 1, 1, 1]);
  });
});

describe('save and load', () => {
  const state = playUntil(6, { 1: [{ type: 'buy', firmId: 'volta', shares: 10 }] });
  const pending: Order[] = [{ type: 'sell', firmId: 'volta', shares: 3 }];

  it('restores state and pending orders exactly', () => {
    const loaded = deserializeSave(serializeSave({ state, pending }));
    expect(loaded.state).toEqual(copy(state));
    expect(loaded.pending).toEqual(pending);
  });
  it('a resumed game continues identically', () => {
    const loaded = deserializeSave(serializeSave({ state, pending }));
    expect(hashState(resolveTurn(loaded.state, loaded.pending))).toBe(hashState(resolveTurn(state, pending)));
  });
  it.each([
    ['garbage', 'not json'],
    ['other JSON', '{"a":1}'],
    ['edited money', serializeSave({ state, pending }).replace(`"player":${state.accounts.player}`, '"player":999999999')],
  ])('rejects %s', (_name, text) => expect(() => deserializeSave(text)).toThrow(SaveError));
  it('rejects saves from another balance version', () => {
    const old = { ...copy(state), balanceVersion: '0.0.1' };
    expect(() => deserializeSave(serializeSave({ state: old, pending }))).toThrow(SaveError);
  });
});
