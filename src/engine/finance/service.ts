/**
 * FIN-01: what a week does to credit and savings. Interest is charged and due
 * principal paid from the borrower's own cash; what cannot be paid stays owed.
 * Loans unpaid too long are in default: pledged shares pass to the lender at a
 * cautious value, and nothing else is forgiven or invented. Banks pay savers from
 * the cash they really have.
 */
import type { Balance } from '../config/balance';
import { BANKS } from '../config/finance';
import { firmConfig } from '../config/world';
import { moveShares, holding } from '../exchange';
import { transfer } from '../ledger';
import { receive } from '../debt/lot';
import { allocateProportional, sum } from '../resources';
import type { AccountId, Cents, FirmId, GameState, Loan, NewsItem } from '../types';
import { bankSheet, instalment, isOpen, owed, syncDebt, weeklyInterest, weeklyService } from './books';
import { collateralValue, type CreditContext } from './credit';
import { closeIfPaid, creditContext, financeNews, partyName, payLoan } from './settle';

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;

/** One week of one loan, paid from at most `available`. Returns the interest charged. */
function serviceLoan(balance: Balance, state: GameState, loan: Loan, available: Cents, news: NewsItem[]): { charged: Cents; paid: Cents } {
  const turn = state.turn;
  if (!isOpen(loan) || loan.made >= turn) return { charged: 0, paid: 0 };
  // A loan in default stops charging interest; the whole of it is due.
  const charged = loan.status === 'defaulted' ? 0 : weeklyInterest(loan.outstanding, loan.rate);
  loan.accrued += charged;
  loan.overdue = loan.status === 'defaulted' ? loan.outstanding : Math.min(loan.outstanding, loan.overdue + instalment(loan, turn));
  const due = loan.accrued + loan.overdue;
  const result = payLoan(state, loan, Math.max(0, Math.min(due, available)));
  const unpaid = loan.accrued + loan.overdue;
  loan.missed = unpaid > 0 ? loan.missed + 1 : 0;
  closeIfPaid(loan, turn);
  if (isOpen(loan) && loan.status !== 'defaulted') {
    if (loan.missed >= balance.finance!.defaultAfter) {
      loan.status = 'defaulted';
      loan.overdue = loan.outstanding;
      financeNews(news, turn, `default-${loan.id}`, `Niewykonany kredyt: ${partyName(loan.borrower)}`,
        `${loan.missed} tygodni bez pełnej spłaty. Całe zadłużenie (${money(owed(loan))}) jest wymagalne; zabezpieczenia podlegają egzekucji.`, [loan.lender, loan.borrower], true);
    } else if (loan.missed > 0) {
      if (loan.status === 'active') {
        financeNews(news, turn, `late-${loan.id}`, `Zaległa rata: ${partyName(loan.borrower)}`,
          `Nie zapłacono ${money(unpaid)} należnych: ${partyName(loan.lender)}. Po ${balance.finance!.defaultAfter} takich tygodniach kredyt będzie niewykonany.`, [loan.lender, loan.borrower], true);
      }
      loan.status = 'late';
    } else loan.status = 'active';
  }
  return { charged, paid: result.interest + result.principal };
}

/** Debt service of one company, before upkeep, investments and dividends. Returns the interest charged. */
export function serviceFirm(balance: Balance, state: GameState, firmId: FirmId, available: Cents, news: NewsItem[]): Cents {
  let left = available;
  let interest = 0;
  for (const loan of state.finance!.loans) {
    if (loan.borrower !== firmId) continue;
    const result = serviceLoan(balance, state, loan, left, news);
    left -= result.paid;
    interest += result.charged;
  }
  return interest;
}

/** Borrowed money a company has put to use is free again for ordinary purposes. */
export function useProceeds(state: GameState, firmId: FirmId, invested: Cents): void {
  let left = invested;
  for (const loan of state.finance!.loans) {
    if (loan.borrower !== firmId || !isOpen(loan) || loan.unspent <= 0) continue;
    // FIN-07: rescue money is followed payment by payment.
    if (loan.purpose === 'rescue') continue;
    const used = loan.purpose === 'investment' ? Math.min(loan.unspent, left) : Math.min(loan.unspent, Math.ceil(loan.principal / 13));
    loan.unspent -= used;
    if (loan.purpose === 'investment') left -= used;
  }
}

/** What a company must keep before paying dividends, and whether it may pay any. */
export function covenant(balance: Balance, state: Pick<GameState, 'finance'>, firmId: FirmId): { keep: Cents; blocked: boolean } {
  let keep = 0;
  let blocked = false;
  for (const loan of state.finance?.loans ?? []) {
    if (loan.borrower !== firmId || !isOpen(loan)) continue;
    keep += loan.unspent;
    if (loan.status !== 'active') blocked = true;
  }
  return { keep: keep + balance.finance!.covenantWeeks * weeklyService(state, firmId), blocked };
}

/** A venture given up repays its lenders first; what it cannot pay is in default at once. */
export function settleAbandoned(balance: Balance, state: GameState, ventureId: FirmId): void {
  for (const loan of state.finance?.loans ?? []) {
    if (loan.borrower !== ventureId || !isOpen(loan)) continue;
    payLoan(state, loan, owed(loan));
    closeIfPaid(loan, state.turn);
    if (isOpen(loan)) {
      loan.status = 'defaulted';
      loan.overdue = loan.outstanding;
      loan.missed = balance.finance!.defaultAfter;
    }
  }
}

export interface Foreclosure {
  loanId: string;
  firmId: FirmId;
  owner: AccountId;
  lender: AccountId;
  shares: number;
  /** Debt settled by the shares. */
  credit: Cents;
  /** FIN-07: value of the last share beyond the debt, paid back to the owner. */
  surplus?: Cents;
}

/** Passes pledged shares to the lender of every loan in default, as far as the debt goes. */
function enforce(balance: Balance, state: GameState, news: NewsItem[]): Foreclosure[] {
  const turn = state.turn;
  const values = state.valuationHistory[state.valuationHistory.length - 1];
  const taken: Foreclosure[] = [];
  for (const loan of state.finance!.loans) {
    if (loan.status !== 'defaulted' || !loan.collateral.length) continue;
    for (const pledge of loan.collateral) {
      const unit = Math.round((values[pledge.firmId]?.price ?? 0) * balance.finance!.recovery);
      const due = owed(loan);
      if (unit <= 0 || due <= 0) continue;
      let shares = Math.min(pledge.shares, holding(state, pledge.firmId, pledge.owner), Math.ceil(due / unit));
      if (shares <= 0) continue;
      // FIN-07: shares are whole. The lender pays back what the last one is worth beyond
      // the debt, or, without the cash, takes one share fewer and stays owed the rest.
      let surplus = balance.debt ? Math.max(0, shares * unit - due) : 0;
      if (surplus > state.accounts[loan.lender]) {
        shares -= 1;
        surplus = 0;
        if (shares <= 0) continue;
      }
      const credit = Math.min(due, shares * unit);
      if (surplus > 0) transfer(state, { turn, from: loan.lender, to: pledge.owner, amount: surplus, reason: 'surplus', ref: loan.id });
      moveShares(state, pledge.firmId, pledge.owner, loan.lender, shares);
      pledge.shares -= shares;
      const interest = Math.min(loan.accrued, credit);
      loan.accrued -= interest;
      loan.outstanding -= credit - interest;
      loan.overdue = loan.outstanding;
      loan.recovered += credit;
      if (loan.lot) receive(loan.lot, credit, interest);
      const books = state.finance!.banks[loan.lender];
      if (books) books.recovered += credit;
      // A company whose debt a guarantor's shares paid is richer by that much, without having earned it.
      const firm = state.firms[loan.borrower];
      if (firm) {
        firm.bookEquityBase += credit;
        for (const r of firm.reports) r.bookEquity += credit;
      }
      taken.push({ loanId: loan.id, firmId: pledge.firmId, owner: pledge.owner, lender: loan.lender, shares, credit, ...(surplus ? { surplus } : {}) });
      financeNews(news, turn, `enforce-${loan.id}-${pledge.firmId}`, `Egzekucja zabezpieczenia: ${shares} ud. ${firmConfig(pledge.firmId).name}`,
        `${partyName(loan.lender)} przejmuje udziały od: ${partyName(pledge.owner)}, zaliczając na dług ${money(credit)} (${Math.round(balance.finance!.recovery * 100)}% wyceny). ${surplus ? `Nadwyżkę wartości ${money(surplus)} dopłaca dotychczasowemu właścicielowi.` : 'Gotówka nie zmienia właściciela.'}`,
        [loan.lender, pledge.owner, pledge.firmId], true);
    }
    loan.collateral = loan.collateral.filter((p) => p.shares > 0);
    closeIfPaid(loan, turn);
  }
  return taken;
}

/** Savings earn interest; due ones are paid from the cash the bank has, shared in proportion if short. */
function serviceDeposits(state: GameState, news: NewsItem[]): void {
  const turn = state.turn;
  const finance = state.finance!;
  for (const d of finance.deposits) {
    if (d.status !== 'active' || d.made >= turn) continue;
    const interest = weeklyInterest(d.amount, d.rate);
    d.accrued += interest;
    finance.banks[d.bank].depositInterest += interest;
  }
  for (const bank of BANKS) {
    const due = finance.deposits.filter((d) => d.bank === bank && d.status !== 'paid' && turn >= d.maturity);
    if (!due.length) continue;
    const total = sum(due.map((d) => d.amount + d.accrued));
    const cash = Math.min(total, state.accounts[bank]);
    const parts = cash >= total ? due.map((d) => d.amount + d.accrued) : allocateProportional(cash, due.map((d) => d.amount + d.accrued));
    due.forEach((d, i) => {
      const interest = Math.min(d.accrued, parts[i]);
      const principal = Math.min(d.amount, parts[i] - interest);
      if (interest > 0) transfer(state, { turn, from: bank, to: d.owner, amount: interest, reason: 'interest', ref: d.id });
      if (principal > 0) transfer(state, { turn, from: bank, to: d.owner, amount: principal, reason: 'withdrawal', ref: d.id });
      d.accrued -= interest;
      d.amount -= principal;
      d.received += interest;
      if (d.amount === 0 && d.accrued === 0) {
        d.status = 'paid';
        d.closed = turn;
      } else if (d.status === 'active') {
        d.status = 'waiting';
        financeNews(news, turn, `wait-${d.id}`, `${partyName(bank)} nie wypłaca całej lokaty`,
          `Należne ${money(d.amount + d.accrued)} dla: ${partyName(d.owner)} czeka na spłaty kredytów.`, [d.owner, bank], true);
      }
    });
  }
}

/** Expected losses set aside by lenders, from the state of each loan. */
function provision(balance: Balance, view: CreditContext, loan: Loan): Cents {
  const amount = owed(loan);
  if (loan.status === 'active') return Math.round(0.01 * amount);
  const unsecured = Math.max(0, amount - Math.round(0.8 * collateralValue(balance, view, loan.collateral)));
  return loan.status === 'late' ? Math.round(Math.max(0.05 * amount, 0.5 * unsecured)) : Math.max(Math.round(0.1 * amount), unsecured);
}

/**
 * The end of the week for investors and building sites, enforcement, savings, bank
 * costs and provisions. Companies have already serviced their debt.
 */
export function closeFinance(
  balance: Balance,
  state: GameState,
  economy: CreditContext['economy'],
): { news: NewsItem[]; foreclosures: Foreclosure[] } {
  const finance = state.finance!;
  const turn = state.turn;
  const news: NewsItem[] = [];
  // Investors and ventures pay from their whole cash.
  for (const loan of finance.loans) {
    if (state.firms[loan.borrower]) continue;
    serviceLoan(balance, state, loan, state.accounts[loan.borrower] ?? 0, news);
  }
  const foreclosures = enforce(balance, state, news);
  serviceDeposits(state, news);
  for (const bank of BANKS) {
    const running = balance.finance!.banks[bank];
    const book = sum(finance.loans.filter((l) => l.lender === bank && isOpen(l)).map((l) => l.outstanding));
    const cost = Math.min(running.cost + Math.round(running.costOfLoans * book), state.accounts[bank]);
    if (cost > 0) {
      transfer(state, { turn, from: bank, to: 'households', amount: cost, reason: 'services', ref: `T${turn}-costs-${bank}` });
      finance.banks[bank].costs += cost;
    }
  }
  const view = creditContext(state, economy);
  for (const loan of finance.loans) if (isOpen(loan)) loan.provision = provision(balance, view, loan);
  for (const bank of BANKS) {
    const sheet = bankSheet({ ...state, turn }, bank);
    finance.banks[bank].losses = sum(finance.loans.filter((l) => l.lender === bank && l.status === 'defaulted').map((l) => l.provision));
    const insolvent = sheet.equity < 0;
    if (insolvent && !finance.banks[bank].insolvent) {
      financeNews(news, turn, `insolvent-${bank}`, `${partyName(bank)} jest niewypłacalny`,
        'Aktywa nie pokrywają zobowiązań wobec oszczędzających. Nie ma nowych kredytów ani lokat, a nikt nie dokłada pieniędzy.', [bank, 'player'], true);
    }
    if (insolvent) finance.banks[bank].insolvent = true;
    else delete finance.banks[bank].insolvent;
  }
  // A warning when the player's pledges no longer cover a debt comfortably.
  for (const loan of finance.loans) {
    if (loan.borrower !== 'player' || !isOpen(loan) || !loan.collateral.length || turn % 4 !== 0) continue;
    const value = collateralValue(balance, view, loan.collateral);
    if (value < owed(loan)) {
      financeNews(news, turn, `margin-${loan.id}`, 'Wartość zabezpieczenia spadła poniżej długu',
        `Ostrożna wartość zastawu to ${money(value)} przy długu ${money(owed(loan))}. Egzekucja grozi tylko przy braku spłaty, ale nowy kredyt będzie trudniejszy.`, ['player'], true);
    }
  }
  syncDebt(state);
  return { news, foreclosures };
}
