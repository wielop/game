import { describe, expect, it } from 'vitest';
import { createRng, hashString, rngFor } from '../../src/engine/random';
import { allocateProportional, inputNeeded, outputFrom, sum, valueOf, waterFill } from '../../src/engine/resources';

describe('deterministic random', () => {
  it('same key gives the same stream, different keys differ', () => {
    const take = (key: string) => Array.from({ length: 5 }, rngFor(key, 'demand', 1));
    expect(take('a')).toEqual(take('a'));
    expect(take('a')).not.toEqual(take('b'));
    expect(hashString('x')).toBe(hashString('x'));
  });
  it('stays in [0, 1)', () => {
    const rng = createRng(7);
    for (let i = 0; i < 10_000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('integer allocation', () => {
  it('never creates or loses a unit (random cases)', () => {
    const rng = createRng(1);
    for (let i = 0; i < 2000; i++) {
      const weights = Array.from({ length: 1 + Math.floor(rng() * 6) }, () => Math.floor(rng() * 1e7));
      const total = Math.floor(rng() * 1e8);
      const parts = allocateProportional(total, weights);
      expect(sum(parts)).toBe(sum(weights) > 0 ? total : 0);
      parts.forEach((p) => expect(Number.isInteger(p) && p >= 0).toBe(true));
    }
  });
  it('water filling respects limits and redistributes the overflow', () => {
    expect(waterFill(100, [1, 1], [10, 200])).toEqual([10, 90]);
    expect(waterFill(100, [1, 1], [10, 20])).toEqual([10, 20]);
    expect(waterFill(100, [0, 1], [50, 200])).toEqual([0, 100]);
    expect(waterFill(0, [1, 1], [5, 5])).toEqual([0, 0]);
    const rng = createRng(2);
    for (let i = 0; i < 2000; i++) {
      const weights = [rng(), rng(), rng()].map((v) => Math.floor(v * 1e6));
      const limits = [rng(), rng(), rng()].map((v) => Math.floor(v * 1e6));
      const total = Math.floor(rng() * 3e6);
      const parts = waterFill(total, weights, limits);
      parts.forEach((p, k) => expect(p).toBeLessThanOrEqual(limits[k]));
      const reachable = sum(limits.filter((_, k) => weights[k] > 0));
      expect(sum(parts)).toBe(Math.min(total, reachable));
    }
  });
  it('recipe rounding never allows output from missing input', () => {
    const rng = createRng(3);
    for (let i = 0; i < 5000; i++) {
      const perMille = [300, 400, 500, 1000][i % 4];
      const available = Math.floor(rng() * 1e8);
      expect(inputNeeded(outputFrom(available, perMille), perMille)).toBeLessThanOrEqual(available);
    }
  });
  it('rounds payments down to whole cents', () => {
    expect(valueOf(1_500_000, 333)).toBe(499);
  });
});
