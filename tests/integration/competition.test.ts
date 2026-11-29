/** CORP-02: own prices, choice of suppliers, market shares and price wars. */
import { describe, expect, it } from 'vitest';
import { attraction, chooserOf, COMPETITION, distribute, offerPrice, reliability, type Seller } from '../../src/engine/competition';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { DEFAULT_BALANCE_VERSION, getBalance, worldFor } from '../../src/engine/config/versions';
import { checkInvariants } from '../../src/engine/invariants';
import { totalMoney } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { GameState, Order, PricingPolicy } from '../../src/engine/types';

const world = worldFor('corp02');
// Food has spare capacity, so price moves customers; steel (STEEL) buys ore from named suppliers.
const FIRM = 'agro';
const sector = world.firm(FIRM).sector;
const STEEL = 'nova';

function owned(seed = 'market', firms = [FIRM]): GameState {
  // Pinned: from WORLD-02 the board overrides a policy unless its area is taken over.
  const s = createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null, balanceVersion: 'corp02' });
  for (const id of firms) {
    s.shares[id] = { player: 100 };
    s.firms[id].controller = 'player';
  }
  return s;
}
const policy = (pricing: PricingPolicy, extra: Partial<Order> = {}): Order =>
  ({ type: 'policy', firmId: FIRM, dividend: 'retain', outputLimitPct: 100, maintenance: 'standard', pricing, ...extra }) as Order;
const run = (s: GameState, weeks: number, orders: Order[] = []) => {
  for (let i = 0; i < weeks; i++) s = resolveTurn(s, i === 0 ? orders : []);
  return s;
};

describe('choosing a supplier', () => {
  const sellers: Seller[] = [
    { id: 'a', offer: 1000, capacity: 10_000_000, reliability: 1 },
    { id: 'b', offer: 1000, capacity: 10_000_000, reliability: 1 },
  ];
  const share = (list: Seller[], extra = {}) => {
    const w = attraction(COMPETITION, { ...chooserOf(COMPETITION, 'households'), ...extra }, list, 1000);
    return w[0] / (w[0] + w[1]);
  };

  it('moves gradually with price, clearly with a much better offer', () => {
    expect(share(sellers)).toBeCloseTo(0.5, 6);
    const slightly = share([{ ...sellers[0], offer: 990 }, sellers[1]]);
    expect(slightly).toBeGreaterThan(0.5);
    expect(slightly).toBeLessThan(0.55);
    expect(share([{ ...sellers[0], offer: 850 }, sellers[1]])).toBeGreaterThan(0.65);
    expect(share([{ ...sellers[0], reliability: 0.6 }, sellers[1]])).toBeLessThan(0.45);
    expect(share(sellers, { preferred: 'a' })).toBeGreaterThan(0.75);
    expect(share(sellers, { history: { a: 1 } })).toBeGreaterThan(0.55);
  });

  it('redirects what a seller cannot serve, within supply and cash', () => {
    const wallet = { cash: 1_000_000 };
    const parts = distribute([{ qty: 10_000_000, weights: [9, 1], wallet }], [3_000_000, 20_000_000], [1000, 1100]);
    expect(parts[0][0]).toBe(3_000_000);
    expect(parts[0][0] + parts[0][1]).toBeGreaterThan(9_990_000);
    const poor = { cash: 5001 };
    const some = distribute([{ qty: 10_000_000, weights: [1, 1], wallet: poor }], [10_000_000, 10_000_000], [1000, 1000]);
    expect(some[0][0] + some[0][1]).toBeLessThanOrEqual(5_000_000);
    expect(poor.cash).toBeGreaterThanOrEqual(0);
    const self = distribute([{ qty: 1_000_000, weights: [1, 1], wallet: { cash: 1e9 }, exclude: 0 }], [5_000_000, 5_000_000], [1000, 1000]);
    expect(self[0]).toEqual([0, 1_000_000]);
  });

  it('sets prices within bounds and does not blame idle companies', () => {
    const ref = 10_000;
    expect(offerPrice(COMPETITION, { pricing: 'manual', price: 100 }, ref, ref, 5000, 0.9)).toBe(5000);
    expect(offerPrice(COMPETITION, { pricing: 'share' }, ref, ref, 5000, 0.5)).toBeLessThan(ref);
    expect(offerPrice(COMPETITION, { pricing: 'margin' }, ref, ref, 5000, 0.95)).toBeGreaterThan(ref);
    expect(offerPrice(COMPETITION, { pricing: 'share' }, ref, ref, 9900, 0.5)).toBeGreaterThanOrEqual(9900);
    const idle = [{ planned: 0, output: 0, capacity: 10_000_000 }];
    expect(reliability(COMPETITION, idle as never, 10)).toBe(1);
  });
});

describe('competing companies', () => {
  it('are the default and leave published balances alone', () => {
    expect(DEFAULT_BALANCE_VERSION).toBe('world02');
    expect(getBalance('eco13').competition).toBeUndefined();
    const s = owned();
    expect(checkOrders(s, 'player', [policy('manual')]).ok).toBe(false);
    expect(checkOrders(s, 'player', [policy('share', { suppliers: { ore: 'titan' } } as never)]).ok).toBe(true);
    expect(checkOrders(s, 'player', [policy('share', { suppliers: { ore: 'nord' } } as never)]).ok).toBe(false);
    const old = createGame({ scenarioId: CAREER_SCENARIO, seed: 'old', turns: null, balanceVersion: 'eco13' });
    old.firms[FIRM].controller = 'player';
    expect(checkOrders(old, 'player', [policy('share')]).ok).toBe(false);
  });

  it('win customers with a lower price, at a thinner margin, without creating demand', () => {
    const price = Math.round(owned().prices[sector] * 0.82);
    const cheap = run(owned(), 6, [policy('manual', { price } as never)]);
    const dear = run(owned(), 6, [policy('manual', { price: Math.round(cheap.prices[sector] * 1.2) } as never)]);
    const a = cheap.firms[FIRM].reports.at(-1)!;
    const b = dear.firms[FIRM].reports.at(-1)!;
    expect(a.share!).toBeGreaterThan(b.share! + 0.02);
    expect(a.requested!).toBeGreaterThan(b.requested!);
    expect(a.salePrice).toBeLessThan(b.salePrice);
    for (const s of [cheap, dear]) {
      const flow = s.sectorReports.at(-1)![sector];
      expect(flow.delivered).toBeLessThanOrEqual(flow.offered);
      expect(flow.delivered + (flow.imported ?? 0)).toBeLessThanOrEqual(flow.desired);
      const shares = world.firms.filter((f) => f.sector === sector).reduce((x, f) => x + s.firms[f.id].reports.at(-1)!.share!, 0);
      expect(shares).toBeLessThanOrEqual(1.001);
      expect(totalMoney(s.accounts)).toBe(totalMoney(s.openingAccounts));
      checkInvariants(s);
    }
  }, 60_000);

  it('may sell below cost by hand and lose real money', () => {
    const start = owned('war');
    const s = run(start, 6, [policy('manual', { price: Math.round(start.prices[sector] * 0.5) } as never)]);
    const report = s.firms[FIRM].reports.at(-1)!;
    expect(report.ebitda).toBeLessThan(0);
    expect(s.accounts[FIRM]).toBeGreaterThanOrEqual(0);
    checkInvariants(s);
  }, 60_000);

  it('buy from a preferred company of the same owner and pay it', () => {
    let s = owned('group', [STEEL, 'atlasmin']);
    const order = (extra: object) => ({ ...policy('auto', extra as never), firmId: STEEL }) as Order;
    const plain = run(s, 4, [order({ sourcing: 'balanced' })]);
    s = run(s, 4, [order({ sourcing: 'preferred', suppliers: { ore: 'atlasmin' } })]);
    const from = (g: GameState) => g.firms[STEEL].sources!.ore!.atlasmin ?? 0;
    expect(from(s)).toBeGreaterThan(from(plain) + 0.1);
    expect(s.ledger.some((t) => t.reason === 'goods' && t.from === STEEL && t.to === 'atlasmin' && t.amount > 0)).toBe(true);
    checkInvariants(s);
  }, 60_000);

  it('stay deterministic and survive saving', () => {
    const s = run(owned('save'), 8, [policy('share')]);
    const loaded = deserializeSave(serializeSave({ state: s, pending: [] })).state;
    expect(hashState(resolveTurn(loaded, []))).toBe(hashState(resolveTurn(s, [])));
    expect(Object.values(s.firms).some((f) => f.policy.pricing && f.policy.pricing !== 'auto')).toBe(true);
  }, 60_000);
});
