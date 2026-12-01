/**
 * FIN-07: one view of every claim that can be traded. There is no second record:
 * a claim is the loan or the contract debt itself, and its current owner is the
 * record's lender or creditor.
 */
import type { Balance } from '../config/balance';
import { BANKS } from '../config/finance';
import { claimDue } from '../contracts/books';
import { claimValue, isOpen, owed } from '../finance/books';
import type {
  AccountId, Cents, ContractClaim, ContractState, DebtState, FinanceState, FirmId, GameState, Loan, Pledge, ReceivableLot, ReceivableStatus,
} from '../types';
import { carrying } from './lot';

export const emptyDebt = (): DebtState => ({
  listings: [], bids: [], trades: [], seq: 0, totals: { trades: 0, volume: 0, owed: 0, factored: 0 }, watch: {},
});

export type ReceivableKind = 'loan' | ContractClaim['kind'];

export interface Receivable {
  id: string;
  kind: ReceivableKind;
  originator: AccountId;
  creditor: AccountId;
  debtor: AccountId;
  /** Loan id or contract id the claim arose from. */
  source: string;
  made: number;
  /** Amount at the start, principal left and interest due. */
  initial: Cents;
  principal: Cents;
  interest: Cents;
  owed: Cents;
  paid: Cents;
  rate: number;
  /** Week of the last payment due. */
  maturity: number;
  collateral: Pledge[];
  status: ReceivableStatus;
  /** Loss set aside and what the owner carries the claim at. */
  provision: Cents;
  value: Cents;
  lot?: ReceivableLot;
  loan?: Loan;
  claim?: ContractClaim;
}

type Books = { finance?: FinanceState; contracts?: ContractState; turn: number };

/** Week in which a contract debt falls due. */
export const dueWeek = (c: ContractClaim): number => c.due ?? c.since;

/** Weeks after which an unpaid claim counts as defaulted. */
const DEFAULT_AFTER = 4;

export function claimStatus(c: ContractClaim, turn: number): ReceivableStatus {
  if (claimDue(c) <= 0) return 'paid';
  const late = turn - dueWeek(c);
  return late <= 0 ? 'current' : late < DEFAULT_AFTER ? 'late' : 'defaulted';
}

/** Loss set aside on a contract debt, by the same steps as an unsecured loan. */
export function claimProvision(c: ContractClaim, turn: number): Cents {
  const due = claimDue(c);
  const status = claimStatus(c, turn);
  return status === 'current' ? Math.round(0.01 * due) : status === 'late' ? Math.round(0.5 * due) : status === 'defaulted' ? due : 0;
}

export const claimCarrying = (c: ContractClaim): Cents => carrying(claimDue(c), c.provision ?? 0, c.lot);

export function fromLoan(l: Loan): Receivable {
  return {
    id: l.id, kind: 'loan', originator: l.lot?.originator ?? l.lender, creditor: l.lender, debtor: l.borrower, source: l.id,
    made: l.made, initial: l.principal, principal: l.outstanding, interest: l.accrued, owed: owed(l),
    paid: l.paidPrincipal + l.paidInterest + l.recovered, rate: l.rate, maturity: l.maturity, collateral: l.collateral,
    status: !isOpen(l) ? 'paid' : l.status === 'late' ? 'late' : l.status === 'defaulted' ? 'defaulted' : 'current',
    provision: l.provision, value: isOpen(l) ? claimValue(l) : 0, ...(l.lot ? { lot: l.lot } : {}), loan: l,
  };
}

export function fromClaim(c: ContractClaim, turn: number): Receivable {
  return {
    id: c.id, kind: c.kind, originator: c.lot?.originator ?? c.creditor, creditor: c.creditor, debtor: c.debtor, source: c.contractId,
    made: c.since, initial: c.amount, principal: claimDue(c), interest: 0, owed: claimDue(c), paid: c.paid, rate: 0,
    maturity: dueWeek(c), collateral: [], status: claimStatus(c, turn), provision: c.provision ?? 0, value: claimCarrying(c),
    ...(c.lot ? { lot: c.lot } : {}), claim: c,
  };
}

/** Every claim with something still owed. */
export function openReceivables(state: Books): Receivable[] {
  return [
    ...(state.finance?.loans ?? []).filter((l) => isOpen(l) && owed(l) > 0).map(fromLoan),
    ...(state.contracts?.claims ?? []).filter((c) => claimDue(c) > 0).map((c) => fromClaim(c, state.turn)),
  ];
}

/** Any claim still on record, paid ones included. */
export function receivableOf(state: Books, id: string): Receivable | undefined {
  const loan = state.finance?.loans.find((l) => l.id === id);
  if (loan) return fromLoan(loan);
  const claim = state.contracts?.claims.find((c) => c.id === id);
  return claim ? fromClaim(claim, state.turn) : undefined;
}

/** Value of the contract debts an account holds. */
export const heldClaims = (book: ContractState | undefined, owner: AccountId): Cents =>
  (book?.claims ?? []).reduce((a, c) => a + (c.creditor === owner ? claimCarrying(c) : 0), 0);

/** Money set aside for open purchase offers of an account. */
export const bidEscrow = (debt: DebtState | undefined, bidder?: AccountId): Cents =>
  (debt?.bids ?? []).reduce((a, b) => a + (b.status === 'open' && (bidder === undefined || b.bidder === bidder) ? b.escrow : 0), 0);

export const isFactor = (id: AccountId): boolean => (BANKS as string[]).includes(id);

/** Average weekly revenue of a company over its latest eight reports. */
export function weeklyRevenue(firm: { reports: { revenue: Cents }[] }): Cents {
  const recent = firm.reports.slice(-8);
  return recent.length ? Math.round(recent.reduce((a, r) => a + r.revenue, 0) / recent.length) : 0;
}

/** Whether a company owes anything past its due week. */
export const hasOverdue = (book: ContractState | undefined, debtor: FirmId, turn: number): boolean =>
  (book?.claims ?? []).some((c) => c.debtor === debtor && claimDue(c) > 0 && turn > dueWeek(c));

/** Invoices a company must still pay that are not due yet. */
export const payableSoon = (book: ContractState | undefined, debtor: FirmId): Cents =>
  (book?.claims ?? []).reduce((a, c) => a + (c.debtor === debtor && c.kind === 'invoice' ? claimDue(c) : 0), 0);

/** Why a company cannot be given time to pay, if it cannot. */
export function creditRefusal(
  state: Pick<GameState, 'firms' | 'contracts' | 'finance' | 'turn'>,
  buyer: FirmId,
): string | undefined {
  if ((state.firms[buyer]?.arrears ?? 0) > 0) return 'odbiorca zalega z płatnościami';
  if (hasOverdue(state.contracts, buyer, state.turn)) return 'odbiorca ma przeterminowane zobowiązania';
  if ((state.finance?.loans ?? []).some((l) => l.borrower === buyer && (l.status === 'late' || l.status === 'defaulted'))) {
    return 'odbiorca ma zaległy kredyt';
  }
  return undefined;
}

/** Trade credit a company may owe and may grant. */
export const tradeLimit = (balance: Balance, firm: { reports: { revenue: Cents }[] }, side: 'buyer' | 'seller'): Cents =>
  (side === 'buyer' ? balance.debt!.buyerLimitWeeks : balance.debt!.sellerLimitWeeks) * weeklyRevenue(firm);
