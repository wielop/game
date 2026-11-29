import { describe, expect, it } from 'vitest';
import { CLASSIC, deriveBalance } from '../../src/engine/config/balance';
import { FIRMS } from '../../src/engine/config/world';
import {
  autonomousLevel,
  capacityFactor,
  FULL_CONDITION,
  maintenanceStep,
  replacementValue,
  restoreCost,
  weeklyWear,
} from '../../src/engine/maintenance';
import { toQty } from '../../src/engine/resources';
import { valueFirm } from '../../src/engine/valuation';

const balance = deriveBalance(CLASSIC, 'test:upkeep', 'test', {
  maintenance: { enabled: true, agingWear: 0.004, usageWear: 0.012, costFactor: 1.5 },
  valuation: { floorBasis: 'replacement' },
});
const full = toQty(75);

describe('wear', () => {
  it('has an age part and a use part', () => {
    expect(weeklyWear(balance, 'nord', 0)).toBe(4_000);
    expect(weeklyWear(balance, 'nord', full)).toBe(16_000);
    expect(weeklyWear(balance, 'nord', full / 2)).toBe(10_000);
  });
  it('does not exist when the balance has no maintenance', () => {
    expect(weeklyWear(CLASSIC, 'nord', full)).toBe(0);
    expect(maintenanceStep(CLASSIC, 'nord', FULL_CONDITION, full, 'standard', 1e9)).toEqual({
      wear: 0, spend: 0, condition: FULL_CONDITION, required: 0,
    });
  });
  it('costs cash in proportion to the replacement value', () => {
    expect(replacementValue(balance, 'nord')).toBe(18_750_000);
    expect(restoreCost(balance, 'nord', 10_000)).toBe(Math.ceil(0.01 * 1.5 * 18_750_000));
  });
});

describe('maintenance levels', () => {
  const step = (level: 'none' | 'reduced' | 'standard' | 'intensive', condition = 900_000, cash = 1e9) =>
    maintenanceStep(balance, 'nord', condition, full, level, cash);

  it('none lets the condition fall by the whole wear and costs nothing', () => {
    expect(step('none')).toMatchObject({ spend: 0, condition: 884_000 });
  });
  it('reduced repairs half, standard all of it', () => {
    expect(step('reduced').condition).toBe(892_000);
    expect(step('standard').condition).toBe(900_000);
    expect(step('standard').spend).toBe(step('standard').required);
  });
  it('intensive works off the backlog but never above new', () => {
    expect(step('intensive').condition).toBe(908_000);
    const nearlyNew = step('intensive', FULL_CONDITION);
    expect(nearlyNew.condition).toBe(FULL_CONDITION);
    expect(nearlyNew.spend).toBe(nearlyNew.required);
  });
  it('is limited by the cash available and never creates debt', () => {
    const poor = step('standard', 900_000, 1000);
    expect(poor.spend).toBe(1000);
    expect(poor.condition).toBeGreaterThan(884_000);
    expect(poor.condition).toBeLessThan(900_000);
    expect(step('standard', 900_000, 0)).toMatchObject({ spend: 0, condition: 884_000 });
  });
  it('keeps a standard-maintained asset exactly as new over a year', () => {
    let condition = FULL_CONDITION;
    for (let week = 0; week < 52; week++) {
      condition = maintenanceStep(balance, 'nord', condition, toQty(61.37), 'standard', 1e9).condition;
    }
    expect(condition).toBe(FULL_CONDITION);
  });
});

describe('capacity', () => {
  it('is full above the threshold, then falls, with a floor', () => {
    expect(capacityFactor(balance, FULL_CONDITION)).toBe(FULL_CONDITION);
    expect(capacityFactor(balance, 900_000)).toBe(FULL_CONDITION);
    expect(capacityFactor(balance, 800_000)).toBe(850_000);
    expect(capacityFactor(balance, 0)).toBe(500_000);
  });
});

describe('autonomous boards', () => {
  it('repair a worn asset and postpone upkeep only when short of cash', () => {
    expect(autonomousLevel(balance, FULL_CONDITION, 100, 100)).toBe('standard');
    expect(autonomousLevel(balance, 850_000, 100, 100)).toBe('intensive');
    expect(autonomousLevel(balance, 850_000, 40, 100)).toBe('reduced');
  });
});

describe('valuation with maintenance', () => {
  const firm = (condition: number) => ({
    id: 'nord', condition, ppe: 100, arrears: 0, inventory: {}, ebitdaHistory: [1e6, 1e6, 1e6, 1e6],
  });
  it('subtracts the cost of repairing the neglected condition exactly once', () => {
    const fresh = valueFirm(balance, firm(FULL_CONDITION), 0);
    const worn = valueFirm(balance, firm(800_000), 0);
    expect(worn.backlog).toBe(restoreCost(balance, 'nord', 200_000));
    expect(fresh.equity - worn.equity).toBe(worn.backlog);
  });
  it('can base the asset floor on replacement value, independent of book depreciation', () => {
    const v = valueFirm(balance, { ...firm(FULL_CONDITION), ebitdaHistory: [0] }, 0);
    expect(v.floorValue).toBe(Math.round(0.55 * replacementValue(balance, 'nord')));
    expect(valueFirm(CLASSIC, { ...firm(FULL_CONDITION), ebitdaHistory: [0] }, 0).floorValue).toBe(55);
  });
  it('knows every firm', () => {
    for (const f of FIRMS) expect(replacementValue(balance, f.id)).toBeGreaterThan(0);
  });
});
