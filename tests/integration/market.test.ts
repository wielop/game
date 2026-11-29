/** MKT-01: the capital market. */
import { beforeAll, describe, expect, it } from 'vitest';
import { runAuction, type AuctionOrder } from '../../src/engine/capital/auction';
import { fundQuotes } from '../../src/engine/capital/fund';
import { MKT01 } from '../../src/engine/config/mkt01';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { FIRMS } from '../../src/engine/config/world';
import { checkInvariants } from '../../src/engine/invariants';
import { totalMoney } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { rngFor } from '../../src/engine/random';
import { sum } from '../../src/engine/resources';
import { investorWealth, scoreOf } from '../../src/engine/scoring';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { INVESTOR_IDS, type GameState, type InvestorId, type Order } from '../../src/engine/types';
import { sustainableEbitda, valueFirm } from '../../src/engine/valuation';

/** The market suite runs on the balance of 0.1.3; CORP-01 has its own tests. */
const start = (seed = 'market', balanceVersion = MKT01.version) =>
  createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null, balanceVersion });
const value = (s: GameState, firm: string) => s.valuationHistory.at(-1)![firm].price;
const at = (s: GameState, firm: string, factor: number) => Math.round(value(s, firm) * factor);
const mine = (s: GameState, who: InvestorId = 'player') => s.decisions.filter((d) => d.turn === s.turn - 1 && d.investorId === who);

/** Gives an investor cash and shares without breaking the books (opening position). */
function arrange(state: GameState, shares: Record<string, Partial<Record<string, number>>>, cash: Partial<Record<string, number>> = {}) {
  for (const [firm, book] of Object.entries(shares)) {
    state.shares[firm] = book as Record<string, number>;
  }
  for (const [id, amount] of Object.entries(cash)) {
    const delta = amount! - state.accounts[id];
    state.accounts[id] += delta;
    state.accounts.government -= delta;
  }
  state.openingAccounts = { ...state.accounts };
  state.checkpoint = { ...state.accounts };
  state.wealthHistory = state.wealthHistory.slice(0, 1);
  return state;
}

const order = (ref: string, shares: number, limit: number): AuctionOrder => ({ ref, owner: ref, shares, limit });
const rng = () => rngFor('auction-test', 1);

describe('weekly auction', () => {
  it('picks one price that trades the most and respects every limit', () => {
    const r = runAuction([order('a', 10, 120), order('b', 10, 100)], [order('c', 8, 90), order('d', 8, 110)], 100, rng());
    expect(r.volume).toBe(10);
    expect(r.price).toBeGreaterThanOrEqual(110);
    expect(r.price).toBeLessThanOrEqual(120);
    expect(r.filled).toEqual({ a: 10, c: 8, d: 2 });
  });

  it('does nothing without buyers, sellers or crossing limits', () => {
    expect(runAuction([], [order('c', 5, 90)], 100, rng()).volume).toBe(0);
    expect(runAuction([order('a', 5, 90)], [], 100, rng()).volume).toBe(0);
    expect(runAuction([order('a', 5, 80)], [order('c', 5, 90)], 100, rng()).price).toBeUndefined();
  });

  it('serves better limits first and shares a level pro rata, whatever the input order', () => {
    const bids = [order('a', 10, 100), order('b', 10, 100), order('c', 4, 130)];
    const asks = [order('s', 11, 95)];
    const first = runAuction(bids, asks, 100, rng());
    const again = runAuction([...bids].reverse(), asks, 100, rng());
    expect(first.filled).toEqual(again.filled);
    expect(first.filled.c).toBe(4);
    expect(first.filled.a + first.filled.b).toBe(7);
    expect(Math.abs(first.filled.a - first.filled.b)).toBe(1);
    expect(sum(first.matches.map((m) => m.shares))).toBe(11);
  });
});

describe('orders and reservations', () => {
  const state = () => arrange(start('reserve'), { nord: { marketFund: 80, player: 20 } }, { player: 20_000_000 });
  const check = (s: GameState, ...orders: Order[]) => checkOrders(s, 'player', orders);

  it('needs limits inside the band', () => {
    const s = state();
    expect(check(s, { type: 'buy', firmId: 'nord', shares: 1 }).ok).toBe(false);
    expect(check(s, { type: 'buy', firmId: 'nord', shares: 1, limit: at(s, 'nord', 3) }).ok).toBe(false);
    expect(check(s, { type: 'buy', firmId: 'nord', shares: 1, limit: at(s, 'nord', 1) }).ok).toBe(true);
  });

  it('allows any number of trades but never reserves the same money or shares twice', () => {
    const s = state();
    const many: Order[] = FIRMS.map((f) => ({ type: 'buy', firmId: f.id, shares: 1, limit: at(s, f.id, 1) }));
    expect(check(s, ...many.slice(0, 6)).ok).toBe(true);
    const sellAll: Order = { type: 'sell', firmId: 'nord', shares: 20, limit: at(s, 'nord', 1) };
    const offer: Order = { type: 'offer', firmId: 'nord', side: 'sell', counterparty: 'kane', shares: 1, price: at(s, 'nord', 1) };
    expect(check(s, sellAll).ok).toBe(true);
    expect(check(s, sellAll, offer).ok).toBe(false);
    // Unsettled sales fund nothing.
    const big: Order = { type: 'buy', firmId: 'volta', shares: 90, limit: at(s, 'volta', 1.5) };
    expect(check(s, sellAll, big).ok).toBe(false);
    expect(check(s, sellAll, { ...sellAll, type: 'buy' } as Order).ok).toBe(false);
  });

  it('refuses trading with oneself, selling what is not owned and answers to unknown offers', () => {
    const s = state();
    expect(check(s, { type: 'offer', firmId: 'nord', side: 'buy', counterparty: 'player', shares: 1, price: at(s, 'nord', 1) }).ok).toBe(false);
    expect(check(s, { type: 'sell', firmId: 'volta', shares: 1, limit: at(s, 'volta', 1) }).ok).toBe(false);
    expect(check(s, { type: 'reply', firmId: 'nord', offerId: 'nope', accept: true }).ok).toBe(false);
  });

  it('does not limit management together with trading', () => {
    const s = arrange(start('manage'), { terra: { marketFund: 40, player: 60 } }, { player: 20_000_000 });
    s.firms.terra.controller = 'player';
    const orders: Order[] = [
      { type: 'policy', firmId: 'terra', dividend: 'maximize', outputLimitPct: 100, maintenance: 'standard' },
      ...FIRMS.slice(0, 4).map((f): Order => ({ type: 'buy', firmId: f.id, shares: 1, limit: at(s, f.id, 1) })),
    ];
    expect(checkOrders(s, 'player', orders).ok).toBe(true);
  });
});

describe('trading between investors', () => {
  /** The fund holds nothing of any company; rivals own everything. */
  const emptied = () => {
    const s = start('no-fund');
    const books = Object.fromEntries(FIRMS.map((f) => [f.id, { kane: 34, voss: 33, crowe: 33 }]));
    return arrange(s, books, { player: 30_000_000 });
  };

  it('opens a market in the career', () => {
    expect(start().market).toBeDefined();
  });

  it('lets the player buy from a willing investor when the fund has nothing, and rivals trade among themselves', () => {
    let s = emptied();
    expect(fundQuotes(MKT01, s, 'nord').asks).toHaveLength(0);
    for (let i = 0; i < 30; i++) {
      s = resolveTurn(s, FIRMS.slice(0, 3).flatMap((f): Order[] =>
        s.accounts.player > 5_000_000 ? [{ type: 'buy', firmId: f.id, shares: 2, limit: at(s, f.id, 1.3) }] : [],
      ).filter((_o, i, all) => checkOrders(s, 'player', all.slice(0, i + 1)).ok));
      checkInvariants(s);
    }
    const trades = s.market!.trades;
    expect(trades.some((t) => t.buyer === 'player' && t.seller !== 'marketFund')).toBe(true);
    expect(trades.some((t) => t.buyer !== 'player' && t.seller !== 'player' && t.buyer !== 'marketFund' && t.seller !== 'marketFund')).toBe(true);
    for (const t of trades) expect(t.buyer).not.toBe(t.seller);
  }, 60_000);

  it('reports why an order was not filled and keeps the money', () => {
    const s = emptied();
    const next = resolveTurn(s, [{ type: 'buy', firmId: 'nord', shares: 5, limit: at(s, 'nord', 0.6) }]);
    const record = mine(next)[0];
    expect(record.status).toBe('unfilled');
    expect(record.note).toBeTruthy();
    expect(next.ledger.filter((t) => t.reason === 'sharePurchase' && t.from === 'player')).toHaveLength(0);
  });

  it('never moves the quote on a tiny trade and keeps the last quote without trades', () => {
    const s = arrange(start('tiny'), {}, { player: 30_000_000 });
    const quote = s.market!.quote.nord;
    const next = resolveTurn(s, [{ type: 'buy', firmId: 'nord', shares: 1, limit: at(s, 'nord', 1.55) }]);
    const volume = next.volumeHistory.at(-1)!.nord;
    if (volume < 3) expect(next.market!.quote.nord.price).toBe(quote.price);
    else expect(next.market!.quote.nord.price).toBeLessThanOrEqual(Math.ceil(quote.price * 1.15));
    // Net worth ignores what was paid: overpaying never raises the score.
    const paid = next.ledger.filter((t) => t.reason === 'sharePurchase' && t.from === 'player');
    const wealth = investorWealth(next, 'player');
    const holdings = sum(FIRMS.map((f) => (next.shares[f.id].player ?? 0) * value(next, f.id)));
    expect(scoreOf(wealth)).toBe(next.accounts.player + holdings);
    expect(paid.length).toBeLessThanOrEqual(1);
  });
});

describe('block offers and control', () => {
  const setup = (seed = 'blocks') =>
    arrange(start(seed), { terra: { marketFund: 0, player: 20, voss: 80 } }, { player: 60_000_000, voss: 5_000_000 });

  it('moves control from another investor when the price is high enough', () => {
    const s = setup();
    const next = resolveTurn(s, [{ type: 'offer', firmId: 'terra', side: 'buy', counterparty: 'voss', shares: 40, price: at(s, 'terra', 2) }]);
    expect(mine(next)[0].status).toBe('accepted');
    expect(next.firms.terra.controller).toBe('player');
    expect(next.market!.trades.some((t) => t.kind === 'block' && t.shares === 40 && t.seller === 'voss')).toBe(true);
    // The block trade does not set the exchange price.
    expect(next.market!.last.terra?.price).not.toBe(at(s, 'terra', 2));
    checkInvariants(next);
  });

  it('refuses a poor price and counters a near one; the counter can be accepted a week later', () => {
    const s = setup();
    const offer = (factor: number): Order => ({ type: 'offer', firmId: 'terra', side: 'buy', counterparty: 'voss', shares: 40, price: at(s, 'terra', factor) });
    expect(mine(resolveTurn(s, [offer(0.4)]))[0].status).toBe('rejected');
    let countered: GameState | undefined;
    for (let factor = 0.9; factor < 1.6 && !countered; factor += 0.05) {
      const next = resolveTurn(s, [offer(factor)]);
      if (mine(next)[0].status === 'countered') countered = next;
    }
    expect(countered).toBeDefined();
    const counter = countered!.market!.offers.find((o) => o.to === 'player')!;
    expect(counter.from).toBe('voss');
    const done = resolveTurn(countered!, [{ type: 'reply', firmId: 'terra', offerId: counter.id, accept: true }]);
    expect(mine(done)[0].status).toBe('accepted');
    expect(done.shares.terra.player).toBe(60);
    expect(done.market!.offers.some((o) => o.id === counter.id)).toBe(false);
  });

  it('cancels a management order of an owner who sells the control block', () => {
    const s = arrange(start('lose'), { terra: { marketFund: 0, player: 60, kane: 40 } }, { kane: 60_000_000 });
    s.firms.terra.controller = 'player';
    const next = resolveTurn(s, [
      { type: 'policy', firmId: 'terra', dividend: 'maximize', outputLimitPct: 75, maintenance: 'standard' },
      { type: 'offer', firmId: 'terra', side: 'sell', counterparty: 'kane', shares: 30, price: at(s, 'terra', 0.5) },
    ]);
    expect(next.shares.terra.player).toBe(30);
    expect(mine(next).find((d) => d.order.type === 'policy')!.cancelled).toBeTruthy();
  });
});

describe('dividends and valuation', () => {
  it('pays holders after settlement and lowers company value by what leaves it', () => {
    const s = start('dividends');
    const next = resolveTurn(s, []);
    for (const { id } of FIRMS) {
      const report = next.firms[id].reports.at(-1)!;
      const paid = sum(next.ledger.filter((t) => t.reason === 'dividend' && t.firmId === id).map((t) => t.amount));
      expect(paid).toBe(report.dividends);
      const without = valueFirm(MKT01, next.firms[id], next.accounts[id] + report.dividends);
      const withIt = valueFirm(MKT01, next.firms[id], next.accounts[id]);
      expect(without.equity - withIt.equity).toBe(report.dividends);
    }
  });

  it('does not price one windfall week or one disrupted week as the future', () => {
    const steady = Array.from({ length: 30 }, () => 10_000);
    expect(sustainableEbitda(MKT01, [...steady, 100_000])).toBeLessThan(35_000);
    expect(sustainableEbitda(MKT01, [...steady, 0])).toBeGreaterThan(7_000);
  });
});

describe('long play with random valid orders', () => {
  const WEEKS = 200;
  const play = (seed: string) => {
    let s = start(seed);
    while (s.turn <= WEEKS) {
      const random = rngFor(seed, 'random-market', s.turn);
      const orders: Order[] = [];
      for (let i = 0; i < 12; i++) {
        const firm = FIRMS[Math.floor(random() * FIRMS.length)].id;
        const owned = s.shares[firm].player ?? 0;
        const pick = random();
        const rival = INVESTOR_IDS[1 + Math.floor(random() * 3)];
        const standing = s.market!.offers.find((o) => o.to === 'player');
        const candidate: Order =
          pick < 0.1 && standing
            ? { type: 'reply', firmId: standing.firmId, offerId: standing.id, accept: random() < 0.6 }
            : pick < 0.25
              ? { type: 'offer', firmId: firm, side: owned > 0 && random() < 0.5 ? 'sell' : 'buy', counterparty: rival, shares: 1 + Math.floor(random() * 20), price: at(s, firm, 0.7 + random()) }
              : owned > 0 && pick < 0.6
                ? { type: 'sell', firmId: firm, shares: 1 + Math.floor(random() * owned), limit: at(s, firm, 0.8 + 0.4 * random()) }
                : { type: 'buy', firmId: firm, shares: 1 + Math.floor(random() * 12), limit: at(s, firm, 0.9 + 0.4 * random()) };
        if (checkOrders(s, 'player', [...orders, candidate]).ok) orders.push(candidate);
      }
      s = resolveTurn(s, orders);
    }
    return s;
  };
  let state: GameState;
  beforeAll(() => {
    state = play('random-a');
  }, 120_000);

  it('keeps money and shares, never trades with itself and keeps trading', () => {
    checkInvariants(state);
    expect(totalMoney(state.accounts)).toBe(totalMoney(state.openingAccounts));
    for (const t of state.market!.trades) {
      expect(t.buyer).not.toBe(t.seller);
      expect(t.amount).toBe(t.shares * t.price);
    }
    expect(state.market!.trades.some((t) => t.turn > WEEKS - 20)).toBe(true);
    expect(serializeSave({ state, pending: [] }).length).toBeLessThan(2_800_000);
  });

  it('is deterministic and survives saving and loading', () => {
    expect(hashState(play('random-a'))).toBe(hashState(state));
    const loaded = deserializeSave(serializeSave({ state, pending: [] })).state;
    expect(hashState(resolveTurn(loaded, []))).toBe(hashState(resolveTurn(state, [])));
  }, 120_000);

  it('leaves the previous state untouched when a week fails', () => {
    const before = hashState(state);
    expect(() => resolveTurn(state, [{ type: 'buy', firmId: 'nord', shares: 500, limit: 1 }])).toThrow();
    expect(hashState(state)).toBe(before);
  });
});
