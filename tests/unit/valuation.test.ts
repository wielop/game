import { describe, expect, it } from 'vitest';
import { investorWealth } from '../../src/engine/scoring';
import { sellProceeds } from '../../src/engine/exchange';
import { dividendPerShare, cashReserve } from '../../src/engine/dividends';
import { valueFirm } from '../../src/engine/valuation';
import { CLASSIC } from '../../src/engine/config/balance';
import { newGame } from '../helpers';

const firm = (patch = {}) => ({ id: 'nord', condition: 1_000_000, ppe: 10_000_000, arrears: 0, inventory: {}, ebitdaHistory: [1_000_000, 1_000_000, 1_000_000, 1_000_000], ...patch });

describe('valuation', () => {
  it('uses 16x average weekly EBITDA plus cash, divided by 100', () => {
    const v = valueFirm(CLASSIC, firm(), 2_000_000);
    expect(v.enterpriseValue).toBe(16_000_000);
    expect(v.equity).toBe(18_000_000);
    expect(v.price).toBe(180_000);
    expect(v.atAssetFloor).toBe(false);
  });
  it('only the last four weeks count', () => {
    expect(valueFirm(CLASSIC, firm({ ebitdaHistory: [9e8, 100, 100, 100, 100] }), 0).normalizedEbitda).toBe(100);
  });
  it('loss-making firms are worth their asset floor', () => {
    const v = valueFirm(CLASSIC, firm({ ebitdaHistory: [-5, -5, -5, -5] }), 0);
    expect(v.enterpriseValue).toBe(5_500_000);
    expect(v.atAssetFloor).toBe(true);
  });
  it('counts 70% of inventory, subtracts debts and never goes below zero', () => {
    expect(valueFirm(CLASSIC, firm({ inventory: { ore: { qty: 1, cost: 1000 } } }), 0).equity).toBe(16_000_700);
    expect(valueFirm(CLASSIC, firm({ arrears: 99e9 }), 0).equity).toBe(0);
  });
});

describe('net worth', () => {
  it('realizable value is cash plus liquidation proceeds, paper value uses fundamentals', () => {
    const s = newGame();
    s.shares.nord = { marketFund: 70, player: 30 };
    const price = s.valuationHistory[0].nord.price;
    const w = investorWealth(s, 'player');
    expect(w.paper).toBe(s.accounts.player + 30 * price);
    expect(w.realizable).toBe(s.accounts.player + sellProceeds(CLASSIC.market, price, 30));
    expect(w.realizable).toBeLessThan(w.paper);
  });
});

describe('dividends', () => {
  const prices = newGame().prices;
  const reserve = cashReserve(CLASSIC, 'nord', prices);
  it('come only from cash above the working capital reserve', () => {
    expect(dividendPerShare(CLASSIC, 'nord', reserve, 0, prices, 'maximize')).toBe(0);
    expect(dividendPerShare(CLASSIC, 'nord', reserve + 1_000_000, 0, prices, 'maximize')).toBe(10_000);
    expect(dividendPerShare(CLASSIC, 'nord', reserve + 1_000_000, 0, prices, 'standard')).toBe(2_500);
    expect(dividendPerShare(CLASSIC, 'nord', reserve + 1_000_000, 0, prices, 'retain')).toBe(0);
  });
  it('are blocked while the firm owes arrears', () => {
    expect(dividendPerShare(CLASSIC, 'nord', reserve * 10, 1, prices, 'maximize')).toBe(0);
  });
});
