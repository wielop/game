/** FIN-07: what rescue money was really spent on, from the payments of the week. */
import { isOpen } from '../finance/books';
import type { Cents, FirmId, GameState, RescueUse } from '../types';

export function recordRescueUse(
  state: GameState,
  firmId: FirmId,
  paid: { arrears: Cents; claims: Cents; repairs: Cents; operations: Cents },
): void {
  for (const loan of state.finance!.loans) {
    if (loan.borrower !== firmId || loan.purpose !== 'rescue' || !isOpen(loan) || loan.unspent <= 0) continue;
    const debt = state.ledger.reduce(
      (a, t) => a + (t.turn === state.turn && t.from === firmId && t.ref !== loan.id && (t.reason === 'repayment' || t.reason === 'interest') ? t.amount : 0),
      0,
    );
    const use: RescueUse = (loan.use ??= { arrears: 0, claims: 0, debt: 0, repairs: 0, operations: 0 });
    // The troubles it was borrowed for come first, ordinary running costs after them.
    for (const [key, amount] of [['arrears', paid.arrears], ['claims', paid.claims], ['debt', debt], ['repairs', paid.repairs], ['operations', paid.operations]] as const) {
      const part = Math.min(loan.unspent, amount);
      if (part <= 0) continue;
      use[key] += part;
      loan.unspent -= part;
    }
  }
}
