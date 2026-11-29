import { describe, expect, it } from 'vitest';
import { exp, ln, pow } from '../../src/engine/math';

describe('portable math', () => {
  it('matches the native functions over the ranges the economy uses', () => {
    for (let x = -3; x <= 3; x += 0.0137) expect(Math.abs(exp(x) / Math.exp(x) - 1)).toBeLessThan(1e-13);
    for (let x = 0.01; x < 200; x *= 1.07) expect(Math.abs(ln(x) - Math.log(x))).toBeLessThan(1e-13);
    expect(pow(1.37, -0.9)).toBeCloseTo(Math.pow(1.37, -0.9), 13);
    expect(exp(0)).toBe(1);
    expect(pow(1, -0.25)).toBe(1);
  });
  it('refuses impossible input instead of returning NaN', () => {
    expect(() => ln(0)).toThrow(RangeError);
    expect(() => ln(-1)).toThrow(RangeError);
  });
});
