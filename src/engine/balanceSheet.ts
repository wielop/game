/**
 * ECO-13B: what one account owns and owes, kept apart: free cash, money set aside,
 * financial assets, real assets, claims and debts. Equity is what remains.
 *
 * FIN-01: a loan is a receivable of the lender and a liability of the borrower, a
 * deposit a receivable of the saver (and a debt of the bank, in `bankSheet`).
 */
import { balanceOf } from './config/versions';
import { worldOf } from './config/world';
import { inventoryValue } from './companies';
import { financePosition } from './finance/books';
import { bidEscrow } from './debt/books';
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

type SheetState = Pick<GameState, 'accounts' | 'shares' | 'valuationHistory' | 'balanceVersion' | 'firms' | 'tenders' | 'ventures' | 'companies' | 'market' | 'finance' | 'turn' | 'contracts' | 'debt'>;

export function balanceSheet(state: SheetState, id: AccountId): BalanceSheet {
  const balance = balanceOf(state);
  const values = state.valuationHistory[state.valuationHistory.length - 1];
  const cash = state.accounts[id] ?? 0;
  const promised = (state.market?.offers ?? [])
    .filter((o) => o.from === id && o.side === 'buy')
    .reduce((a, o) => a + o.shares * o.price, 0);
  const escrow =
    (state.tenders ?? []).filter((t) => t.status === 'open' && t.bidder === id).reduce((a, t) => a + t.escrow, 0) +
    (state.ventures ?? []).filter((v) => v.founder === id).reduce((a, v) => a + ventureEscrow(v), 0) +
    bidEscrow(state.debt, id);
  let financial = 0;
  for (const firm of worldOf(balance).firms) financial += holding(state, firm.id, id) * values[firm.id].price;
  for (const venture of state.ventures ?? []) {
    if (venture.status === 'building') financial += holding(state, venture.id, id) * (values[venture.id]?.price ?? 0);
  }
  const firm = state.firms[id];
  const real = firm ? firm.ppe + (firm.corp?.inProgress ?? 0) + inventoryValue(firm.inventory) : 0;
  const position = financePosition(state, id);
  // FIN-07: a company's prepayments, invoices and contract debts are on its sheet too.
  const trade = firm && state.debt ? { assets: firm.advances ?? 0, debts: firm.owed ?? 0 } : { assets: 0, debts: 0 };
  const liabilities = (firm ? firm.arrears + (firm.repairDue ?? 0) : 0) + position.debt + trade.debts;
  // Open private loan offers set money aside like offers for shares.
  const offered = (state.finance?.offers ?? []).filter((o) => o.status === 'offered' && o.lender === id).reduce((a, o) => a + o.amount, 0);
  const aside = Math.min(cash, promised + offered);
  const reserved = aside + escrow;
  const free = cash - aside;
  const receivables = position.savings + position.claims + trade.assets;
  return { free, reserved, financial, real, receivables, liabilities, equity: free + reserved + financial + real + receivables - liabilities };
}
