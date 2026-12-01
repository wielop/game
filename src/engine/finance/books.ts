/**
 * FIN-01: what is owed to whom. Every loan is one record, so a claim and its debt
 * can never differ; every deposit is the saver's claim and the bank's debt.
 */
import { BANKS } from '../config/finance';
import { claimDue } from '../contracts/books';
import { carrying } from '../debt/lot';
import type { AccountId, BankBooks, Cents, ContractState, Deposit, FinanceState, FirmId, GameState, Loan, Valuation } from '../types';

export type FinanceView = {
  accounts: Record<AccountId, Cents>;
  shares: Record<FirmId, Record<AccountId, number>>;
  valuationHistory: Record<FirmId, Valuation>[];
  finance?: FinanceState;
  /** FIN-07: contract debts held by banks and investors. */
  contracts?: ContractState;
};

export const emptyFinance = (equity: Record<string, Cents>): FinanceState => ({
  loans: [], deposits: [], applications: [], offers: [], seq: 0,
  banks: Object.fromEntries(
    BANKS.map((id): [string, BankBooks] => [id, { openingEquity: equity[id], interestReceived: 0, depositInterest: 0, costs: 0, losses: 0, recovered: 0 }]),
  ),
});

/** Loans on which something is still owed. */
export const isOpen = (loan: Loan): boolean => loan.status !== 'repaid' && loan.status !== 'closed';
export const owed = (loan: Loan): Cents => (isOpen(loan) ? loan.outstanding + loan.accrued : 0);
/** What the claim is worth to the lender: what is owed less the loss set aside, and for a bought claim at most its cost. */
export const claimValue = (loan: Loan): Cents => carrying(owed(loan), loan.provision, loan.lot, loan.accrued);

/** FIN-07: contract debts an account holds, at what it carries them at. */
const contractClaims = (state: Pick<FinanceView, 'contracts'>, owner: AccountId): Cents =>
  (state.contracts?.claims ?? []).reduce((a, c) => a + (c.creditor === owner && claimDue(c) > 0 ? carrying(claimDue(c), c.provision ?? 0, c.lot) : 0), 0);

export const loansOf = (state: Pick<GameState, 'finance'>, borrower: AccountId): Loan[] =>
  (state.finance?.loans ?? []).filter((l) => l.borrower === borrower && isOpen(l));
export const claimsOf = (state: Pick<GameState, 'finance'>, lender: AccountId): Loan[] =>
  (state.finance?.loans ?? []).filter((l) => l.lender === lender && isOpen(l));
export const debtOf = (state: Pick<GameState, 'finance'>, borrower: AccountId): Cents =>
  loansOf(state, borrower).reduce((a, l) => a + owed(l), 0);
export const openDeposits = (state: Pick<GameState, 'finance'>, filter: { owner?: AccountId; bank?: AccountId }): Deposit[] =>
  (state.finance?.deposits ?? []).filter(
    (d) => d.status !== 'paid' && (filter.owner === undefined || d.owner === filter.owner) && (filter.bank === undefined || d.bank === filter.bank),
  );

/** Principal due in a week (after the grace weeks), apart from what is already overdue. */
export function instalment(loan: Loan, turn: number): Cents {
  const left = loan.outstanding - loan.overdue;
  if (!isOpen(loan) || left <= 0 || turn <= loan.made + loan.grace) return 0;
  if (turn >= loan.maturity) return left;
  return Math.min(left, Math.ceil(loan.principal / Math.max(1, loan.term - loan.grace)));
}

export const weeklyInterest = (amount: Cents, rate: number): Cents => Math.round((amount * rate) / 52);

/** Interest and principal an ordinary coming week asks of a borrower. */
export function weeklyService(state: Pick<GameState, 'finance'>, borrower: AccountId): Cents {
  return loansOf(state, borrower).reduce(
    (a, l) => a + weeklyInterest(l.outstanding, l.rate) + Math.min(l.outstanding, Math.ceil(l.principal / Math.max(1, l.term - l.grace))),
    0,
  );
}

/** Shares an owner has pledged and may not sell. */
export function pledged(state: Pick<GameState, 'finance'>, owner: AccountId, firmId: FirmId): number {
  let total = 0;
  for (const loan of state.finance?.loans ?? []) {
    if (!isOpen(loan)) continue;
    for (const p of loan.collateral) if (p.owner === owner && p.firmId === firmId) total += p.shares;
  }
  return total;
}

export interface BankSheet {
  cash: Cents;
  loans: Cents;
  /** Loans with something overdue or in default, at what is owed. */
  troubled: Cents;
  receivableInterest: Cents;
  provisions: Cents;
  /** FIN-07: bought loans carried below what is owed beyond the provision; invoices held. */
  discount: Cents;
  invoices: Cents;
  shares: Cents;
  deposits: Cents;
  depositInterest: Cents;
  /** Deposits and interest due within 13 weeks, and whatever already waits. */
  dueSoon: Cents;
  equity: Cents;
}

export function bankSheet(state: FinanceView & { turn: number }, bank: AccountId): BankSheet {
  const values = state.valuationHistory[state.valuationHistory.length - 1];
  const claims = claimsOf(state, bank);
  const savings = openDeposits(state, { bank });
  const cash = state.accounts[bank] ?? 0;
  const loans = claims.reduce((a, l) => a + l.outstanding, 0);
  const receivableInterest = claims.reduce((a, l) => a + l.accrued, 0);
  const provisions = claims.reduce((a, l) => a + Math.min(l.provision, owed(l)), 0);
  const discount = claims.reduce((a, l) => a + (l.lot ? Math.max(0, owed(l) - l.provision) - claimValue(l) : 0), 0);
  const invoices = contractClaims(state, bank);
  let shares = 0;
  for (const [firmId, book] of Object.entries(state.shares)) shares += (book[bank] ?? 0) * (values[firmId]?.price ?? 0);
  const deposits = savings.reduce((a, d) => a + d.amount, 0);
  const depositInterest = savings.reduce((a, d) => a + d.accrued, 0);
  return {
    cash, loans, receivableInterest, provisions, discount, invoices, shares, deposits, depositInterest,
    troubled: claims.filter((l) => l.status !== 'active').reduce((a, l) => a + owed(l), 0),
    dueSoon: savings.filter((d) => d.maturity - state.turn <= 13).reduce((a, d) => a + d.amount + d.accrued, 0),
    equity: cash + loans + receivableInterest - provisions - discount + invoices + shares - deposits - depositInterest,
  };
}

/** Share of its debts to savers a bank's assets cover. */
function solvency(state: FinanceView & { turn: number }, bank: AccountId): number {
  const s = bankSheet(state, bank);
  const debts = s.deposits + s.depositInterest;
  return s.equity >= 0 || debts === 0 ? 1 : Math.max(0, (s.equity + debts) / debts);
}

export interface FinancePosition {
  /** Savings at what the bank can actually cover. */
  savings: Cents;
  /** Claims on borrowers after expected losses. */
  claims: Cents;
  debt: Cents;
}

export function financePosition(state: FinanceView & { turn: number }, id: AccountId): FinancePosition {
  if (!state.finance) return { savings: 0, claims: 0, debt: 0 };
  const savings = openDeposits(state, { owner: id }).reduce(
    (a, d) => a + Math.floor((d.amount + d.accrued) * solvency(state, d.bank)),
    0,
  );
  // A company's own contract debts and claims are carried on the company itself.
  const trade = state.shares[id] ? 0 : contractClaims(state, id);
  return { savings, claims: claimsOf(state, id).reduce((a, l) => a + claimValue(l), 0) + trade, debt: debtOf(state, id) };
}

export const financeNet = (state: FinanceView & { turn: number }, id: AccountId): Cents => {
  const p = financePosition(state, id);
  return p.savings + p.claims - p.debt;
};

/** Keeps `firm.debt`, which the books and the valuation read, equal to the loans. */
export function syncDebt(state: Pick<GameState, 'finance' | 'firms'>): void {
  if (!state.finance) return;
  const totals: Record<string, Cents> = {};
  for (const loan of state.finance.loans) totals[loan.borrower] = (totals[loan.borrower] ?? 0) + owed(loan);
  for (const firm of Object.values(state.firms)) {
    if (totals[firm.id]) firm.debt = totals[firm.id];
    else delete firm.debt;
  }
}
