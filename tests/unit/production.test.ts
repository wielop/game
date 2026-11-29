import { FIRMS, SECTOR_IDS } from '../classic';
import { describe, expect, it } from 'vitest';
import { CLASSIC, deriveBalance } from '../../src/engine/config/balance';

import { scenarioConfig } from '../../src/engine/config/scenarios';
import { finalDemand, type FinalDemand } from '../../src/engine/demand';
import { solveProduction, workingCapital, type MarketSnapshot } from '../../src/engine/production';
import { inputNeeded, sum, toQty, toUnits, valueOf } from '../../src/engine/resources';
import { type BySector } from '../../src/engine/types';

const prices = Object.fromEntries(SECTOR_IDS.map((s) => [s, CLASSIC.sectors[s].basePrice])) as BySector<number>;
const reference = scenarioConfig('reference-baseline');

function snapshot(patch: Partial<MarketSnapshot> = {}): MarketSnapshot {
  return {
    balance: CLASSIC,
    prices,
    firms: FIRMS.map((f) => ({
      id: f.id, sector: f.sector, capacity: toQty(f.capacity), cash: 1e10, arrears: 0, stock: {}, storageDue: 0,
    })),
    demand: finalDemand(CLASSIC, prices, reference),
    householdCash: 1e11,
    externalCash: 1e11,
    storageEnabled: false,
    ...patch,
  };
}

/** Every delivered unit comes from output or stock, and recipes are respected. */
function assertPhysics(input: MarketSnapshot) {
  const result = solveProduction(input);
  for (const sector of SECTOR_IDS) {
    const flows = result.flows.filter((f) => f.sector === sector);
    const producers = input.firms.filter((f) => f.sector === sector);
    for (const firm of producers) {
      const plan = result.firms[firm.id];
      const supply = plan.output + (firm.stock[sector] ?? 0);
      expect(sum(flows.filter((f) => f.seller === firm.id).map((f) => f.qty))).toBe(plan.sold);
      expect(plan.sold).toBeLessThanOrEqual(supply);
      expect(plan.output).toBeLessThanOrEqual(firm.capacity);
    }
    expect(sum(flows.map((f) => f.qty))).toBe(result.sectors[sector].delivered);
    expect(result.sectors[sector].delivered).toBeLessThanOrEqual(result.sectors[sector].desired);
  }
  for (const firm of input.firms) {
    const plan = result.firms[firm.id];
    for (const [input_, perMille] of Object.entries(CLASSIC.sectors[firm.sector].recipe) as [string, number][]) {
      const s = input_ as keyof BySector<number>;
      const available = (firm.stock[s] ?? 0) + (plan.received[s] ?? 0);
      expect(plan.consumed[s] ?? 0).toBeLessThanOrEqual(available);
      expect(plan.consumed[s] ?? 0).toBeGreaterThanOrEqual(inputNeeded(plan.output, perMille) - 0);
    }
    const spend =
      sum(result.flows.filter((f) => f.buyer === firm.id).map((f) => f.amount)) +
      plan.wages + plan.fixedPaid + plan.arrearsPaid;
    expect(spend).toBeLessThanOrEqual(firm.cash);
  }
  const bought = sum(result.flows.filter((f) => f.buyer === 'households').map((f) => f.amount));
  expect(bought).toBeLessThanOrEqual(input.householdCash);
  return result;
}

describe('production solver', () => {
  it('derives industrial demand from final demand and recipes', () => {
    const r = assertPhysics(snapshot());
    const desired = SECTOR_IDS.map((s) => toUnits(r.sectors[s].desired));
    [121.13, 27, 56.1, 27, 52, 19].forEach((units, i) => expect(desired[i]).toBeCloseTo(units, 4));
  });

  it('zero energy production stops the whole chain, households get nothing', () => {
    const input = snapshot();
    input.firms.filter((f) => f.sector === 'energy').forEach((f) => (f.capacity = 0));
    const r = assertPhysics(input);
    for (const sector of SECTOR_IDS) expect(r.sectors[sector].produced).toBe(0);
    expect(r.flows).toEqual([]);
  });

  it('zero demand means zero output and only fixed costs', () => {
    const r = assertPhysics(snapshot({ demand: { households: {}, external: {} } }));
    for (const sector of SECTOR_IDS) expect(r.sectors[sector].produced).toBe(0);
    for (const plan of Object.values(r.firms)) {
      expect(plan.wages).toBe(0);
      expect(plan.fixedPaid).toBeGreaterThan(0);
    }
  });

  it('households have priority for energy in a shortage', () => {
    const input = snapshot();
    input.firms.filter((f) => f.sector === 'energy').forEach((f) => (f.capacity = toQty(15)));
    const r = assertPhysics(input);
    const toHouseholds = sum(r.flows.filter((f) => f.sector === 'energy' && f.buyer === 'households').map((f) => f.qty));
    expect(toHouseholds).toBe(toQty(20));
  });

  it('failure of a key supplier limits customers and records why', () => {
    const input = snapshot();
    input.firms.filter((f) => f.sector === 'ore').forEach((f) => (f.capacity = 0));
    const r = assertPhysics(input);
    expect(r.sectors.steel.produced).toBe(0);
    expect(r.sectors.construction.produced).toBe(0);
    expect(r.firms.atlas.limiting).toBe('ore');
    expect(r.sectors.food.produced).toBe(toQty(52));
  });

  it('a firm without cash cannot buy inputs and accrues unpaid fixed costs', () => {
    const input = snapshot();
    const atlas = input.firms.find((f) => f.id === 'atlas')!;
    atlas.cash = 100_000;
    const r = assertPhysics(input);
    expect(r.firms.atlas.output).toBe(0);
    expect(r.firms.atlas.fixedPaid).toBe(100_000);
    expect(r.firms.atlas.fixedUnpaid).toBe(CLASSIC.sectors.steel.fixedCost - 100_000);
    expect(r.firms.atlas.limiting).toBe('cash');
    // The healthy rival picks up what it can.
    expect(r.firms.nova.output).toBe(toQty(16));
  });

  it('partial cash scales output down instead of creating debt', () => {
    const input = snapshot();
    const atlas = input.firms.find((f) => f.id === 'atlas')!;
    atlas.cash = CLASSIC.sectors.steel.fixedCost + valueOf(toQty(5), 520_000);
    const r = assertPhysics(input);
    expect(toUnits(r.firms.atlas.output)).toBeCloseTo(5, 3);
    expect(r.firms.atlas.fixedUnpaid).toBe(0);
  });

  it('buyers without money get no goods', () => {
    const r = assertPhysics(snapshot({ householdCash: 0, externalCash: 0 }));
    expect(r.flows).toEqual([]);
  });

  it('does not produce at a loss', () => {
    const input = snapshot({ prices: { ...prices, construction: 100_000 } });
    const r = assertPhysics(input);
    expect(r.sectors.construction.produced).toBe(0);
    expect(r.firms.metro.limiting).toBe('margin');
  });

  it('uses stored inputs before ordering new ones', () => {
    const input = snapshot({ storageEnabled: true });
    const atlas = input.firms.find((f) => f.id === 'atlas')!;
    atlas.stock = { ore: toQty(100) };
    const r = assertPhysics(input);
    expect(r.firms.atlas.orders.ore).toBeUndefined();
    expect(r.firms.atlas.consumed.ore).toBeGreaterThan(0);
  });

  it('sells existing stock before producing more', () => {
    const input = snapshot({ storageEnabled: true, demand: { households: { food: toQty(10) }, external: {} } as FinalDemand });
    input.firms.find((f) => f.id === 'greenfield')!.stock = { food: toQty(30) };
    const r = assertPhysics(input);
    expect(r.sectors.food.produced).toBe(0);
    expect(r.sectors.food.offered).toBe(toQty(30));
    expect(r.sectors.food.delivered).toBe(toQty(10));
  });

  it('holds under random stress', () => {
    let seed = 1;
    const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    for (let i = 0; i < 300; i++) {
      const input = snapshot({ storageEnabled: i % 2 === 0, householdCash: Math.floor(rnd() * 3e7), externalCash: Math.floor(rnd() * 5e7) });
      for (const firm of input.firms) {
        firm.capacity = Math.floor(rnd() * toQty(80));
        firm.cash = Math.floor(rnd() ** 3 * 3e7);
        firm.arrears = rnd() < 0.2 ? Math.floor(rnd() * 1e6) : 0;
        if (i % 2 === 0 && rnd() < 0.3) firm.stock = { ore: Math.floor(rnd() * toQty(5)), steel: Math.floor(rnd() * toQty(5)) };
      }
      assertPhysics(input);
    }
  });
});

describe('protected working capital (BAL-01)', () => {
  const protect = deriveBalance(CLASSIC, 'test:protect', 'test', { rules: { protectWorkingCapital: true } });

  it('pays overheads and arrears only above one week of production costs', () => {
    const input = snapshot({ balance: protect });
    const atlas = input.firms.find((f) => f.id === 'atlas')!;
    atlas.cash = workingCapital(protect, 'steel', atlas.capacity, prices);
    atlas.arrears = 50_000_000;
    const r = solveProduction(input);
    expect(r.firms.atlas.output).toBeGreaterThan(0);
    expect(r.firms.atlas.arrearsPaid).toBe(0);
    expect(r.firms.atlas.fixedPaid).toBe(0);
    expect(r.firms.atlas.fixedUnpaid).toBe(CLASSIC.sectors.steel.fixedCost);
  });
  it('in 0.1.0 the same firm hands its last cent to creditors and stops', () => {
    const input = snapshot();
    const atlas = input.firms.find((f) => f.id === 'atlas')!;
    atlas.cash = workingCapital(CLASSIC, 'steel', atlas.capacity, prices);
    atlas.arrears = 50_000_000;
    expect(solveProduction(input).firms.atlas.output).toBe(0);
  });
  it('changes nothing for a firm with money to spare', () => {
    const rich = solveProduction(snapshot({ balance: protect }));
    expect(rich).toEqual(solveProduction(snapshot()));
  });
  it('never spends more than a poor household holds, to the cent', () => {
    for (let cash = 5_000_000; cash < 5_000_400; cash++) {
      const r = solveProduction(snapshot({ householdCash: cash }));
      expect(sum(r.flows.filter((f) => f.buyer === 'households').map((f) => f.amount))).toBeLessThanOrEqual(cash);
    }
  });
});
