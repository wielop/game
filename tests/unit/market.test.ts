import { describe, expect, it } from 'vitest';
import { CLASSIC } from '../../src/engine/config/balance';
import { elasticityMultiplier } from '../../src/engine/demand';
import { marketPressure, nextQuote } from '../../src/engine/market';
import { toQty } from '../../src/engine/resources';

const flow = (desired: number, delivered: number, offered = delivered) => ({
  desired: toQty(desired), delivered: toQty(delivered), offered: toQty(offered),
});

describe('price rule', () => {
  it('balanced market has no pressure', () => expect(marketPressure(CLASSIC.pricing, flow(10, 10))).toBe(0));
  it('shortage uses delivered volume and is capped at 2', () => {
    expect(marketPressure(CLASSIC.pricing, flow(12, 10))).toBeCloseTo(0.2, 9);
    expect(marketPressure(CLASSIC.pricing, flow(12, 0))).toBe(2);
  });
  it('overhang uses offered volume and is floored at -0.5', () => {
    expect(marketPressure(CLASSIC.pricing, flow(8, 8, 10))).toBeCloseTo(-0.2, 9);
    expect(marketPressure(CLASSIC.pricing, flow(1, 1, 100))).toBe(-0.5);
    expect(marketPressure(CLASSIC.pricing, flow(0, 0, 5))).toBe(-0.5);
  });
  it('zero demand and zero supply is neutral', () => expect(marketPressure(CLASSIC.pricing, flow(0, 0))).toBe(0));
  it('one step is limited to -20% / +30%', () => {
    expect(nextQuote(CLASSIC.pricing, 100_000, 100_000, 2)).toBe(130_000);
    expect(nextQuote(CLASSIC.pricing, 1_000_000, 100_000, -0.5)).toBe(800_000);
  });
  it('returns to the base price after a shock', () => {
    let price = 130_000;
    for (let i = 0; i < 30; i++) price = nextQuote(CLASSIC.pricing, price, 100_000, 0);
    expect(price).toBe(100_000);
  });
  it('cannot spiral beyond the target of maximum pressure', () => {
    let price = 100_000;
    for (let i = 0; i < 100; i++) price = nextQuote(CLASSIC.pricing, price, 100_000, 2);
    expect(price).toBeLessThanOrEqual(Math.ceil(100_000 * Math.exp(0.7 * 2)));
  });
});

describe('demand elasticity', () => {
  it('is neutral at the base price and bounded', () => {
    expect(elasticityMultiplier(CLASSIC.elasticity, 100, 100, 0.9)).toBe(1);
    expect(elasticityMultiplier(CLASSIC.elasticity, 10_000, 100, 0.9)).toBe(CLASSIC.elasticity.minMultiplier);
    expect(elasticityMultiplier(CLASSIC.elasticity, 1, 100, 0.9)).toBe(CLASSIC.elasticity.maxMultiplier);
  });
});
