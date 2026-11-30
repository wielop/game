/**
 * ECO-13B: what one account owns and owes, kept apart: free cash, money set aside,
 * financial assets, real assets, claims and debts. Equity is what remains.
 *
 * FIN-01 adds loans here: a loan is a receivable of the lender and a liability of
 * the borrower, its payments are ledger transfers settled in `turn.ts` before
 * dividends. Today nobody lends, so `receivables` is always zero.
 */
import { balanceOf } from './config/versions';
import { worldOf } from './config/world';
import { inventoryValue } from './companies';
import { holding } from './exchange';
import { ventureEscrow } from './ventures';
import type { AccountId, Cents, GameState } from './types';

export interface BalanceSheet {
  /** Cash in the account that nothing has a claim on. */
  free: Cents;
  /** Cash promised to open offers, and money held in escrow for bids and founding rounds. */
  reserved: Cents;
  /** Shares at their fundamental valuation. */
  financial: Cents;
  /** Plant, construction and stock of a company. */
  real: Cents;
  receivables: Cents;
  liabilities: Cents;
  equity: Cents;
}

type SheetState = Pick<GameState, 'accounts' | 'shares' | 'valuationHistory' | 'balanceVersion' | 'firms' | 'tenders' | 'ventures' | 'companies' | 'market'>;

export function balanceSheet(state: SheetState, id: AccountId): BalanceSheet {
  const balance = balanceOf(state);
  const values = state.valuationHistory[state.valuationHistory.length - 1];
  const cash = state.accounts[id] ?? 0;
  const promised = (state.market?.offers ?? [])
    .filter((o) => o.from === id && o.side === 'buy')
    .reduce((a, o) => a + o.shares * o.price, 0);
  const escrow =
    (state.tenders ?? []).filter((t) => t.status === 'open' && t.bidder === id).reduce((a, t) => a + t.escrow, 0) +
    (state.ventures ?? []).filter((v) => v.founder === id).reduce((a, v) => a + ventureEscrow(v), 0);
  let financial = 0;
  for (const firm of worldOf(balance).firms) financial += holding(state, firm.id, id) * values[firm.id].price;
  for (const venture of state.ventures ?? []) {
    if (venture.status === 'building') financial += holding(state, venture.id, id) * (values[venture.id]?.price ?? 0);
  }
  const firm = state.firms[id];
  const real = firm ? firm.ppe + (firm.corp?.inProgress ?? 0) + inventoryValue(firm.inventory) : 0;
  const liabilities = firm ? firm.arrears + (firm.repairDue ?? 0) : 0;
  const reserved = Math.min(cash, promised) + escrow;
  const free = cash - Math.min(cash, promised);
  return { free, reserved, financial, real, receivables: 0, liabilities, equity: free + reserved + financial + real - liabilities };
}
