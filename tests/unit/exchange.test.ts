import { INVESTOR_IDS } from '../classic';
import { describe, expect, it } from 'vitest';
import { buyCost, holding, marginalPrice, sellProceeds, settleTrades } from '../../src/engine/exchange';
import { CLASSIC } from '../../src/engine/config/balance';
import { checkInvariants } from '../../src/engine/invariants';
import { checkOrders } from '../../src/engine/orders';
import { controllerOf } from '../../src/engine/ownership';
import { sum } from '../../src/engine/resources';
import type { Order } from '../../src/engine/types';
import { copy, newGame } from '../helpers';

const buy = (firmId: string, shares: number): Order => ({ type: 'buy', firmId, shares });
const sell = (firmId: string, shares: number): Order => ({ type: 'sell', firmId, shares });

describe('quotes', () => {
  it('applies a ±2% half spread and 0.5% per share beyond five', () => {
    expect(marginalPrice(CLASSIC.market, 100_000, 1, 'buy')).toBe(102_000);
    expect(marginalPrice(CLASSIC.market, 100_000, 5, 'buy')).toBe(102_000);
    expect(marginalPrice(CLASSIC.market, 100_000, 6, 'buy')).toBe(102_500);
    expect(marginalPrice(CLASSIC.market, 100_000, 15, 'sell')).toBe(93_000);
    expect(buyCost(CLASSIC.market, 100_000, 6)).toBe(5 * 102_000 + 102_500);
  });
  it('a round trip always loses money', () => {
    for (const n of [1, 5, 6, 20, 51, 100]) expect(sellProceeds(CLASSIC.market, 654_321, n)).toBeLessThan(buyCost(CLASSIC.market, 654_321, n));
  });
  it('even a full-company sale has a positive price', () => {
    expect(marginalPrice(CLASSIC.market, 100_000, 100, 'sell')).toBeGreaterThan(0);
  });
});

describe('order validation', () => {
  const state = newGame();
  const check = (orders: Order[], patch = state) => checkOrders(patch, 'player', orders);

  it('accepts a valid purchase and reports the cost', () => {
    const result = check([buy('nord', 5)]);
    expect(result.ok).toBe(true);
    expect(result.previews[0].amount).toBe(buyCost(CLASSIC.market, state.valuationHistory[0].nord.price, 5));
    expect(result.cashAfter).toBe(state.accounts.player - result.previews[0].amount);
  });
  it.each<[string, Order[]]>([
    ['more than three actions', [buy('nord', 1), buy('volta', 1), buy('titan', 1), buy('terra', 1)]],
    ['double click (same firm twice)', [buy('nord', 1), buy('nord', 1)]],
    ['buy and sell the same firm', [buy('nord', 1), sell('nord', 1)]],
    ['zero shares', [buy('nord', 0)]],
    ['fractional shares', [buy('nord', 1.5)]],
    ['NaN shares', [buy('nord', Number.NaN)]],
    ['selling what you do not own', [sell('nord', 1)]],
    ['not enough cash', [buy('nord', 60)]],
    ['unknown firm', [buy('acme', 1)]],
    ['managing without control', [{ type: 'policy', firmId: 'nord', dividend: 'maximize', outputLimitPct: 100, maintenance: 'standard' }]],
  ])('rejects %s', (_name, orders) => expect(check(orders).ok).toBe(false));

  it('rejects the combined cost of orders that are affordable one by one', () => {
    expect(check([buy('nord', 22)]).ok).toBe(true);
    expect(check([buy('nord', 22), buy('volta', 22)]).ok).toBe(false);
  });
  it('rejects shares the fund does not have', () => {
    const s = copy(state);
    s.shares.terra = { marketFund: 3, kane: 97 };
    expect(check([buy('terra', 4)], s).ok).toBe(false);
    expect(check([buy('terra', 3)], s).ok).toBe(true);
  });
  it('lets same-week sale proceeds fund a purchase', () => {
    const s = copy(state);
    s.accounts.player = 0;
    s.shares.nord = { marketFund: 90, player: 10 };
    expect(check([sell('nord', 10), buy('titan', 5)], s).ok).toBe(true);
    expect(check([buy('titan', 5)], s).ok).toBe(false);
  });
});

describe('settlement', () => {
  const total = (book: Record<string, number>) => sum(Object.values(book));

  it('transfers shares and money between real owners', () => {
    const s = newGame();
    const cost = buyCost(CLASSIC.market, s.valuationHistory[0].titan.price, 7);
    settleTrades(s, [{ investorId: 'player', order: buy('titan', 7) }]);
    expect(s.shares.titan).toEqual({ marketFund: 93, player: 7 });
    expect(s.accounts.player).toBe(25_000_000 - cost);
    checkInvariants(s);
  });

  it('rations simultaneous purchases without regard to arrival order', () => {
    const base = newGame();
    base.shares.terra = { marketFund: 11, voss: 89 };
    const orders = [
      { investorId: 'player' as const, order: buy('terra', 10) },
      { investorId: 'kane' as const, order: buy('terra', 10) },
      { investorId: 'crowe' as const, order: buy('terra', 10) },
    ];
    const forward = copy(base);
    const backward = copy(base);
    settleTrades(forward, copy(orders));
    settleTrades(backward, copy(orders).reverse());
    expect(forward.shares.terra).toEqual(backward.shares.terra);
    expect(forward.accounts).toEqual(backward.accounts);
    expect(total(forward.shares.terra)).toBe(100);
    expect(holding(forward, 'terra', 'marketFund')).toBe(0);
    const got = ['player', 'kane', 'crowe'].map((id) => holding(forward, 'terra', id));
    expect(sum(got)).toBe(11);
    expect(Math.max(...got) - Math.min(...got)).toBeLessThanOrEqual(1);
  });

  it('the leftover share does not always go to the same side', () => {
    const winners = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const s = newGame(`ration-${i}`);
      s.shares.terra = { marketFund: 1, voss: 99 };
      settleTrades(s, [
        { investorId: 'player', order: buy('terra', 1) },
        { investorId: 'kane', order: buy('terra', 1) },
      ]);
      winners.add(holding(s, 'terra', 'player') === 1 ? 'player' : 'kane');
    }
    expect(winners.size).toBe(2);
  });

  it('scales sales down when the market fund runs out of cash', () => {
    const s = newGame();
    s.shares.nord = { marketFund: 60, player: 20, kane: 20 };
    s.accounts.government += s.accounts.marketFund - 5_000_000;
    s.openingAccounts = { ...s.accounts };
    s.accounts.marketFund = 5_000_000;
    s.openingAccounts.marketFund = 5_000_000;
    const fills = settleTrades(s, [
      { investorId: 'player', order: sell('nord', 20) },
      { investorId: 'kane', order: sell('nord', 20) },
    ]);
    expect(s.accounts.marketFund).toBeGreaterThanOrEqual(0);
    expect(fills[0].shares).toBeLessThan(20);
    expect(fills[0].shares).toBe(fills[1].shares);
    expect(total(s.shares.nord)).toBe(100);
  });

  it('never asks the market fund for more than it has, whatever its cash', () => {
    // Smaller blocks fetch a better unit price, so scaling by shares alone overshoots (a crash up to 0.1.1).
    for (let cash = 0; cash <= 30_000_000; cash += 137_000) {
      const s = newGame();
      s.shares.nord = { marketFund: 20, player: 40, kane: 40 };
      s.accounts.government += s.accounts.marketFund - cash;
      s.accounts.marketFund = cash;
      s.openingAccounts = { ...s.accounts };
      s.checkpoint = { ...s.accounts };
      settleTrades(s, [
        { investorId: 'player', order: sell('nord', 40) },
        { investorId: 'kane', order: sell('nord', 33) },
      ]);
      expect(s.accounts.marketFund).toBeGreaterThanOrEqual(0);
      expect(total(s.shares.nord)).toBe(100);
    }
  });
});

describe('control', () => {
  it('needs 51 shares and never goes to the market fund', () => {
    expect(controllerOf({ marketFund: 100 }, 51, INVESTOR_IDS)).toBeNull();
    expect(controllerOf({ marketFund: 50, player: 50 }, 51, INVESTOR_IDS)).toBeNull();
    expect(controllerOf({ marketFund: 49, player: 51 }, 51, INVESTOR_IDS)).toBe('player');
  });
});
