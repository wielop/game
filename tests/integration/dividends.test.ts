/** Playtest 001: who gets a dividend, when a board decision applies, what it does to value. */
import { describe, expect, it } from 'vitest';
import { CLASSIC } from '../../src/engine/config/balance';
import { BAL01 } from '../../src/engine/config/bal01';
import { FIRMS } from '../../src/engine/config/world';
import { cashReserve } from '../../src/engine/dividends';
import { sum } from '../../src/engine/resources';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { DividendPolicy, GameState, Order } from '../../src/engine/types';

const buy = (shares: number): Order => ({ type: 'buy', firmId: 'terra', shares });
const sell = (shares: number): Order => ({ type: 'sell', firmId: 'terra', shares });
const policy = (dividend: DividendPolicy): Order => ({ type: 'policy', firmId: 'terra', dividend, outputLimitPct: 100, maintenance: 'standard' });

function play(balanceVersion: string, script: Record<number, Order[]>, weeks: number, seed = 'dividends'): GameState {
  let state = createGame({ scenarioId: 'energy-crisis', seed, balanceVersion, turns: 52 });
  while (state.turn <= weeks) state = resolveTurn(state, script[state.turn] ?? []);
  return state;
}

/** Shares held by every owner after the trades of a week, rebuilt from the ledger. */
function holdingsAfter(state: GameState, firmId: string, week: number): Record<string, number> {
  const book: Record<string, number> = { marketFund: 100 };
  for (const t of state.ledger) {
    if (t.turn > week || t.firmId !== firmId || (t.reason !== 'sharePurchase' && t.reason !== 'shareSale')) continue;
    const [from, to] = t.reason === 'sharePurchase' ? ['marketFund', t.from] : [t.to, 'marketFund'];
    book[from] -= t.shares!;
    book[to] = (book[to] ?? 0) + t.shares!;
  }
  return Object.fromEntries(Object.entries(book).filter(([, n]) => n > 0));
}

const paid = (state: GameState, week: number, firmId = 'terra') =>
  state.ledger.filter((t) => t.reason === 'dividend' && t.turn === week && t.firmId === firmId);

describe.each([CLASSIC.version, BAL01.version])('dividend settlement (%s)', (version) => {
  const state = play(version, { 1: [buy(26)], 2: [buy(25)], 3: [policy('maximize')], 6: [sell(30)] }, 20);

  it('pays every holder the same amount per share, the market fund included', () => {
    let checked = 0;
    for (const { id } of FIRMS) {
      for (const report of state.firms[id].reports) {
        const payments = paid(state, report.turn, id);
        expect(sum(payments.map((t) => t.amount))).toBe(report.dividends);
        if (report.dividends === 0) continue;
        const perShare = report.dividends / 100;
        expect(Number.isInteger(perShare)).toBe(true);
        const owners = holdingsAfter(state, id, report.turn);
        expect(Object.fromEntries(payments.map((t) => [t.to, t.amount]))).toEqual(
          Object.fromEntries(Object.entries(owners).map(([owner, n]) => [owner, n * perShare])),
        );
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('never pays out the working capital reserve', () => {
    for (const { id } of FIRMS) {
      state.firms[id].reports.forEach((report, i) => {
        if (report.dividends > 0) {
          expect(report.cash).toBeGreaterThanOrEqual(cashReserve(state.balanceVersion === BAL01.version ? BAL01 : CLASSIC, id, state.priceHistory[i]));
        }
      });
    }
  });

  it('lowers the fundamental value by exactly the cash paid, earnings untouched', () => {
    const base = { 1: [buy(51)] };
    const kept = play(version, { ...base, 2: [policy('retain')] }, 2);
    const emptied = play(version, { ...base, 2: [policy('maximize')] }, 2);
    const a = kept.valuationHistory.at(-1)!.terra;
    const b = emptied.valuationHistory.at(-1)!.terra;
    expect(b.enterpriseValue).toBe(a.enterpriseValue);
    expect(a.equity - b.equity).toBe(emptied.firms.terra.reports[1].dividends - kept.firms.terra.reports[1].dividends);
  });
});

describe('control and the timing of board decisions', () => {
  // Week 1 buys control, week 3 declares the maximum and sells the whole stake in the same week.
  const state = play(BAL01.version, { 1: [buy(51)], 2: [policy('retain')], 3: [policy('maximize'), sell(51)] }, 4);

  it('applies a decision of the board in office at the start of the week, even if it sells that week', () => {
    expect(paid(state, 3).length).toBeGreaterThan(0);
    expect(sum(paid(state, 3).map((t) => t.amount))).toBeGreaterThan(sum(paid(state, 2).map((t) => t.amount)));
  });
  it('pays the holders after the trades: the seller receives nothing that week', () => {
    expect(paid(state, 3).some((t) => t.to === 'player')).toBe(false);
  });
  it('removes the decision with the control: the next week runs on the autonomous policy', () => {
    expect(state.firms.terra.controller).toBeNull();
    expect(state.firms.terra.policy.dividend).toBe('standard');
  });
  it('gives a buyer the dividend of the week of purchase, without a free round trip', () => {
    const bought = play(BAL01.version, { 1: [{ type: 'buy', firmId: 'nord', shares: 10 }] }, 1);
    const received = sum(paid(bought, 1, 'nord').filter((t) => t.to === 'player').map((t) => t.amount));
    const cost = bought.decisions.find((d) => d.investorId === 'player')!.amount!;
    const left = bought.wealthHistory.at(-1)!.values.player;
    expect(received).toBeGreaterThan(0);
    // Buying just before a payment and counting both cannot beat the money put in.
    expect(left.realizable - 25_000_000).toBeLessThan(received);
    expect(cost).toBeGreaterThan(received);
  });
});
