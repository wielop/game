/**
 * FIN-07: a controlled stress test, applied by hand: a quarter of the companies
 * lose almost all their cash and gain old unpaid costs. A normal career never does
 * this; its results are reported apart.
 */
import { worldOf } from '../../src/engine/config/world';
import { balanceOf } from '../../src/engine/config/versions';
import { transfer } from '../../src/engine/ledger';
import type { GameState } from '../../src/engine/types';

export function stress(s: GameState): void {
  for (const id of worldOf(balanceOf(s)).firmIds.filter((_, i) => i % 4 === 0)) {
    const firm = s.firms[id];
    const cash = Math.round(s.accounts[id] * 0.97);
    if (cash > 0) transfer(s, { turn: s.turn, from: id, to: 'external', amount: cash, reason: 'fixedCosts', ref: `shock-${id}`, firmId: id });
    const arrears = 2_000_000;
    firm.arrears += arrears;
    firm.bookEquityBase -= cash + arrears;
    for (const r of firm.reports) r.bookEquity -= cash + arrears;
  }
}
