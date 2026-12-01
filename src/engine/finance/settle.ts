/**
 * FIN-01: the finance orders of a week — repayments, savings, bank loans, public
 * applications, private offers and their acceptance — and the requests boards of
 * ownerless companies make. Every loan moves exactly its principal from the
 * lender's account to the borrower's.
 */
import type { Balance } from '../config/balance';
import { BANK_NAMES, BANKS, type BankId } from '../config/finance';
import { firmConfig, INVESTOR_NAMES } from '../config/world';
import { shuffled } from '../capital/order';
import { holding } from '../exchange';
import { receive, writeOff } from '../debt/lot';
import { transfer } from '../ledger';
import type {
  AccountId, Cents, Deposit, FirmId, GameState, InvestorId, Loan, LoanApplication, LoanPurpose, NewsItem, Order, Pledge,
} from '../types';
import { bankSheet, isOpen, owed, pledged, syncDebt } from './books';
import { assessCredit, bestBank, depositRate, depositRoom, graceFor, type CreditContext } from './credit';

type Intents = { investorId: InvestorId; order: Order }[];
export interface FinanceOutcome {
  ok: boolean;
  note: string;
  amount: Cents;
}

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;
const percent = (v: number) => `${(Math.round(v * 1000) / 10).toLocaleString('pl-PL')}%`;

export function partyName(id: AccountId): string {
  if ((BANKS as string[]).includes(id)) return BANK_NAMES[id as BankId];
  if (INVESTOR_NAMES[id]) return INVESTOR_NAMES[id];
  try {
    return firmConfig(id).name;
  } catch {
    return id;
  }
}

export function financeNews(news: NewsItem[], turn: number, key: string, title: string, body: string, parties: AccountId[], warning = false): void {
  news.push({
    id: `fin-${turn}-${key}`, turn: turn + 1, kind: warning ? 'warning' : 'fact', category: 'company', title, body,
    firmIds: parties.filter((id) => !INVESTOR_NAMES[id] && !(BANKS as string[]).includes(id)),
    importance: parties.includes('player') ? 3 : warning ? 2 : 1,
  });
}

/** The engine's current state in the shape the public assessment reads; prices are those of the opening. */
export function creditContext(state: GameState, economy?: CreditContext['economy']): CreditContext {
  return {
    balanceVersion: state.balanceVersion, turn: state.turn, accounts: state.accounts, shares: state.shares, firms: state.firms,
    valuationHistory: state.valuationHistory, ventures: state.ventures, companies: state.companies, finance: state.finance, economy,
    contracts: state.contracts,
  };
}

/**
 * Shares promised elsewhere cannot be pledged: earlier pledges, offers still
 * standing (this week's auction may have created one) and open share offerings.
 */
export const freeShares = (state: GameState, owner: AccountId, firmId: FirmId): number =>
  holding(state, firmId, owner) -
  pledged(state, owner, firmId) -
  (state.market?.offers ?? []).filter((o) => o.from === owner && o.side === 'sell' && o.firmId === firmId).reduce((a, o) => a + o.shares, 0) -
  (state.offerings ?? []).filter((o) => o.status === 'open' && o.by === owner && o.firmId === firmId).reduce((a, o) => a + o.secondaryShares, 0);

/** Pledges that are still free to give. */
export const pledgesFree = (state: GameState, collateral: Pledge[]): boolean =>
  collateral.every((p) => p.shares > 0 && freeShares(state, p.owner, p.firmId) >= p.shares);

export function createLoan(
  state: GameState,
  terms: { lender: AccountId; borrower: AccountId; amount: Cents; rate: number; term: number; purpose: LoanPurpose; collateral: Pledge[] },
  news: NewsItem[],
): Loan {
  const finance = state.finance!;
  const turn = state.turn;
  const venture = state.ventures?.find((v) => v.id === terms.borrower && v.status === 'building');
  const grace = graceFor(terms.purpose, terms.term, venture);
  finance.seq += 1;
  const loan: Loan = {
    id: `L${turn}-${finance.seq}`,
    lender: terms.lender,
    borrower: terms.borrower,
    purpose: terms.purpose,
    principal: terms.amount,
    outstanding: terms.amount,
    rate: terms.rate,
    term: terms.term,
    grace,
    made: turn,
    maturity: turn + terms.term,
    collateral: terms.collateral.map((p) => ({ ...p })),
    accrued: 0,
    overdue: 0,
    missed: 0,
    status: 'active',
    // A company's borrowed money is not free money until it has been put to use.
    unspent: state.firms[terms.borrower] || venture ? terms.amount : 0,
    provision: Math.round(0.01 * terms.amount),
    paidPrincipal: 0,
    paidInterest: 0,
    recovered: 0,
    history: [],
  };
  transfer(state, { turn, from: terms.lender, to: terms.borrower, amount: terms.amount, reason: 'loan', ref: loan.id, ...(state.firms[terms.borrower] ? { firmId: terms.borrower } : {}) });
  finance.loans.push(loan);
  if (venture?.project) {
    venture.project.budget! += terms.amount;
    venture.project.overrun = false;
    delete venture.project.delay;
  }
  syncDebt(state);
  financeNews(news, turn, loan.id, `Kredyt: ${partyName(loan.borrower)} pożycza ${money(loan.principal)}`,
    `Kredytodawca: ${partyName(loan.lender)}. Oprocentowanie ${percent(loan.rate)} rocznie, ${loan.term} tyg.${grace ? `, przez ${grace} tyg. tylko odsetki` : ''}${loan.collateral.length ? `, zastaw: ${loan.collateral.map((p) => `${p.shares} ud. ${firmConfig(p.firmId).name}`).join(', ')}` : ', bez zastawu'}.`,
    [loan.lender, loan.borrower]);
  return loan;
}

/** Pays down a loan out of the borrower's account: interest first, then principal. */
export function payLoan(state: GameState, loan: Loan, amount: Cents): { interest: Cents; principal: Cents } {
  const turn = state.turn;
  const available = Math.max(0, Math.min(amount, state.accounts[loan.borrower]));
  const interest = Math.min(loan.accrued, available);
  const principal = Math.min(loan.outstanding, available - interest);
  const extra = state.firms[loan.borrower] ? { firmId: loan.borrower } : {};
  if (interest > 0) transfer(state, { turn, from: loan.borrower, to: loan.lender, amount: interest, reason: 'interest', ref: loan.id, ...extra });
  if (principal > 0) transfer(state, { turn, from: loan.borrower, to: loan.lender, amount: principal, reason: 'repayment', ref: loan.id, ...extra });
  loan.accrued -= interest;
  loan.outstanding -= principal;
  loan.overdue = Math.max(0, loan.overdue - principal);
  loan.paidInterest += interest;
  loan.paidPrincipal += principal;
  loan.unspent = Math.min(loan.unspent, loan.outstanding);
  // FIN-07: a bought loan returns its cost first in proportion; the rest is the owner's result.
  if (loan.lot) receive(loan.lot, interest + principal, interest);
  if (interest + principal > 0) {
    const entry = loan.history.at(-1);
    if (entry?.turn === turn) {
      entry.interest += interest;
      entry.principal += principal;
    } else loan.history = [...loan.history, { turn, principal, interest }].slice(-13);
  }
  const books = state.finance!.banks[loan.lender];
  if (books) books.interestReceived += interest;
  return { interest, principal };
}

export function closeIfPaid(loan: Loan, turn: number): void {
  if (!isOpen(loan) || owed(loan) > 0) return;
  loan.status = loan.recovered > 0 ? 'closed' : 'repaid';
  loan.closed = turn;
  loan.overdue = 0;
  loan.provision = 0;
  loan.unspent = 0;
  loan.collateral = [];
  if (loan.lot) writeOff(loan.lot);
}

/** Accepts a private offer if the lender still has the money and the pledges are free. */
function accept(state: GameState, offerId: string, news: NewsItem[]): Loan | string {
  const finance = state.finance!;
  const offer = finance.offers.find((o) => o.id === offerId && o.status === 'offered');
  const application = offer && finance.applications.find((a) => a.id === offer.applicationId && a.status === 'open');
  if (!offer || !application) return 'Ta oferta nie jest już aktualna.';
  if (state.accounts[offer.lender] < offer.amount) return 'Pożyczkodawca nie ma już tych pieniędzy.';
  if (!pledgesFree(state, application.collateral)) return 'Udziały obiecane jako zabezpieczenie nie są już wolne.';
  offer.status = 'accepted';
  application.status = 'funded';
  for (const other of finance.offers) {
    if (other.applicationId === application.id && other.status === 'offered') other.status = 'expired';
  }
  return createLoan(state, {
    lender: offer.lender, borrower: application.borrower, amount: offer.amount, rate: offer.rate, term: offer.term,
    purpose: application.purpose, collateral: application.collateral,
  }, news);
}

export function settleFinance(
  balance: Balance,
  state: GameState,
  economy: CreditContext['economy'],
  intents: Intents,
): { news: NewsItem[]; outcomes: Map<object, FinanceOutcome> } {
  const finance = state.finance!;
  const rules = balance.finance!;
  const turn = state.turn;
  const news: NewsItem[] = [];
  const outcomes = new Map<object, FinanceOutcome>();
  const done = (intent: object, ok: boolean, note: string, amount: Cents = 0) => outcomes.set(intent, { ok, note, amount });
  /** In an order drawn from the seed, so that nobody is served first because of a name. */
  const of = <T extends Order['type']>(type: T) =>
    shuffled(balance, state.seed, `finance-${type}`, turn, intents.map((x, n) => ({ ...x, n, intent: x })).filter((x) => x.order.type === type), (x) => `${x.investorId}:${x.n}`)
      .map((x) => ({ investorId: x.investorId, order: x.order as Extract<Order, { type: T }>, intent: x.intent }));

  for (const { order, intent } of of('repay')) {
    const loan = finance.loans.find((l) => l.id === order.loanId && isOpen(l));
    if (!loan) done(intent, false, 'Ten kredyt jest już zamknięty.');
    else {
      const paid = payLoan(state, loan, Math.min(order.amount, owed(loan)));
      closeIfPaid(loan, turn);
      done(intent, paid.interest + paid.principal > 0, paid.interest + paid.principal > 0 ? `Spłacono ${money(paid.principal)} kapitału i ${money(paid.interest)} odsetek.` : 'Brak gotówki na spłatę.', paid.interest + paid.principal);
    }
  }

  for (const { investorId, order, intent } of of('withdraw')) {
    const deposit = finance.deposits.find((d) => d.id === order.depositId && d.owner === investorId && d.status === 'active');
    if (!deposit) {
      done(intent, false, 'Ta lokata nie jest już aktywna.');
      continue;
    }
    // Early withdrawal only from money the bank has to spare, and without the interest.
    const sheet = bankSheet(state, deposit.bank);
    const spare = sheet.cash - rules.banks[deposit.bank as BankId].minCash - sheet.dueSoon + (deposit.maturity - turn <= 13 ? deposit.amount + deposit.accrued : 0);
    if (spare < deposit.amount) {
      done(intent, false, `${partyName(deposit.bank)} pożyczył te pieniądze i nie ma ich teraz do oddania przed terminem.`);
      continue;
    }
    transfer(state, { turn, from: deposit.bank, to: deposit.owner, amount: deposit.amount, reason: 'withdrawal', ref: deposit.id });
    deposit.status = 'paid';
    deposit.closed = turn;
    const forfeited = deposit.accrued;
    deposit.accrued = 0;
    done(intent, true, `Wypłacono kapitał przed terminem; przepadły odsetki ${money(forfeited)}.`, deposit.amount);
  }

  for (const { order, intent } of of('accept-loan')) {
    const result = accept(state, order.offerId, news);
    if (typeof result === 'string') done(intent, false, result);
    else done(intent, true, `Przyjęta pożyczka od: ${partyName(result.lender)}.`, result.principal);
  }
  // Boards take the best private offer if no bank is cheaper.
  for (const application of finance.applications.filter((a) => a.by === 'board' && a.status === 'open')) {
    const offers = finance.offers
      .filter((o) => o.applicationId === application.id && o.status === 'offered' && o.made < turn && o.rate <= application.maxRate)
      .sort((a, b) => a.rate - b.rate || b.amount - a.amount || a.id.localeCompare(b.id));
    if (offers[0]) accept(state, offers[0].id, news);
  }

  for (const { order, intent } of of('borrow')) {
    const request = { borrower: order.borrower, amount: order.amount, term: order.term, purpose: order.purpose, collateral: order.collateral };
    const decision = assessCredit(balance, creditContext(state, economy), request, order.lender);
    if (!decision.approved) done(intent, false, `${partyName(order.lender)} odmawia: ${decision.reasons.join('; ')}.`);
    else if (!pledgesFree(state, order.collateral)) done(intent, false, 'Udziały na zabezpieczenie nie są już wolne.');
    else {
      createLoan(state, { ...request, lender: order.lender, rate: decision.rate }, news);
      done(intent, true, `${partyName(order.lender)} udziela kredytu na ${percent(decision.rate)} rocznie.`, order.amount);
    }
  }

  for (const { investorId, order, intent } of of('deposit')) {
    const bank = order.bank as BankId;
    const view = creditContext(state, economy);
    if (state.accounts[investorId] < order.amount) done(intent, false, 'Brakuje gotówki na lokatę.');
    else if (order.amount > depositRoom(balance, view, bank)) {
      done(intent, false, `${partyName(bank)} przyjmie teraz najwyżej ${money(depositRoom(balance, view, bank))}: więcej nie ma komu pożyczyć.`);
    } else {
      const rate = depositRate(balance, view, bank, order.term);
      finance.seq += 1;
      const deposit: Deposit = {
        id: `D${turn}-${finance.seq}`, owner: investorId, bank, amount: order.amount, rate, term: order.term,
        made: turn, maturity: turn + order.term, accrued: 0, status: 'active', received: 0,
      };
      transfer(state, { turn, from: investorId, to: bank, amount: order.amount, reason: 'deposit', ref: deposit.id });
      finance.deposits.push(deposit);
      done(intent, true, `Lokata na ${percent(rate)} rocznie, ${order.term} tyg.`, order.amount);
    }
  }

  // Offers of last week that were not taken lapse; new ones and new applications appear.
  for (const offer of finance.offers) if (offer.status === 'offered' && offer.made < turn) offer.status = 'expired';
  for (const { investorId, order, intent } of of('lend')) {
    const application = finance.applications.find((a) => a.id === order.applicationId && a.status === 'open');
    if (!application) {
      done(intent, false, 'Wniosek jest już zamknięty.');
      continue;
    }
    finance.seq += 1;
    finance.offers.push({ id: `O${turn}-${finance.seq}`, applicationId: application.id, lender: investorId, amount: order.amount, rate: order.rate, term: application.term, made: turn, status: 'offered' });
    done(intent, true, 'Oferta czeka na decyzję pożyczkobiorcy w przyszłym tygodniu.', order.amount);
    if (application.borrower === 'player' || (state.firms[application.borrower]?.controller === 'player')) {
      financeNews(news, turn, `offer-${finance.seq}`, `Oferta pożyczki od: ${partyName(investorId)}`,
        `${money(order.amount)} na ${percent(order.rate)} rocznie dla ${partyName(application.borrower)}. Odpowiedz w „Finansowaniu” w tym tygodniu.`, ['player']);
    }
  }
  for (const application of finance.applications) {
    const waiting = finance.offers.some((o) => o.applicationId === application.id && o.status === 'offered');
    if (application.status === 'open' && application.expires <= turn && !waiting) application.status = 'expired';
  }
  for (const { order, investorId, intent } of of('apply')) {
    openApplication(state, rules.applicationWeeks, {
      borrower: order.borrower, by: investorId, amount: order.amount, term: order.term, purpose: order.purpose, maxRate: order.maxRate, collateral: order.collateral,
    });
    done(intent, true, 'Wniosek opublikowany; oferty mogą pojawić się od przyszłego tygodnia.', order.amount);
  }
  syncDebt(state);
  return { news, outcomes };
}

function openApplication(state: GameState, weeks: number, terms: Omit<LoanApplication, 'id' | 'made' | 'expires' | 'status'>): void {
  const finance = state.finance!;
  finance.seq += 1;
  finance.applications.push({ ...terms, id: `A${state.turn}-${finance.seq}`, made: state.turn, expires: state.turn + weeks, status: 'open' });
}

/**
 * The board of a company without an owner, at its review: when a worthwhile
 * project or overdue bills exceed the cash, it first asks in public; if nobody
 * lends by the next review, it goes to the cheapest bank. Returns whether a request
 * is now pending or money was borrowed.
 */
export function boardFinance(
  balance: Balance,
  state: GameState,
  economy: CreditContext['economy'],
  firmId: FirmId,
  need: { amount: Cents; purpose: LoanPurpose },
  news: NewsItem[],
): boolean {
  const finance = state.finance!;
  // FIN-07: a rescue may be sought while another loan is open, even one in arrears.
  const rescue = need.purpose === 'rescue';
  if (need.amount < 500_000 || finance.loans.some((l) => l.borrower === firmId && isOpen(l) && (!rescue || l.purpose === 'rescue' || l.status === 'defaulted'))) return false;
  if (finance.applications.some((a) => a.borrower === firmId && a.status === 'open')) return true;
  const view = creditContext(state, economy);
  const earlier = finance.applications.some((a) => a.borrower === firmId && a.status === 'expired' && state.turn - a.made <= 12);
  if (rescue) {
    // Ask in public for what restores the company, or for the larger part a lender could still expect back.
    for (const share of [1, 0.6]) {
      const request = { borrower: firmId, amount: Math.round(need.amount * share), term: 52, purpose: need.purpose, collateral: [] };
      const bank = bestBank(balance, view, request);
      if (earlier && bank) {
        createLoan(state, { ...request, lender: bank.bank, rate: bank.decision.rate }, news);
        return true;
      }
      const neutral = assessCredit(balance, view, request, 'player');
      if (!neutral.approved) continue;
      const maxRate = Math.min(balance.finance!.rateBand[1], Math.round((neutral.rate + 0.08) * 100) / 100);
      openApplication(state, balance.finance!.applicationWeeks, { ...request, by: 'board', maxRate });
      financeNews(news, state.turn, `rescue-${firmId}`, `${partyName(firmId)} szuka finansowania ratunkowego`,
        `Potrzebuje ${money(request.amount)} na przywrócenie działalności; zapłaci najwyżej ${percent(maxRate)} rocznie. Oferty w „Wierzytelnościach”.`, [firmId], true);
      return true;
    }
    return false;
  }
  // Ask only for what a bank would really lend: no invented requests.
  let amount = need.amount;
  let offer = bestBank(balance, view, { borrower: firmId, amount, term: 52, purpose: need.purpose, collateral: [] });
  if (!offer) {
    amount = Math.round(amount * 0.6);
    offer = bestBank(balance, view, { borrower: firmId, amount, term: 52, purpose: need.purpose, collateral: [] });
  }
  if (!offer) return false;
  if (earlier) createLoan(state, { lender: offer.bank, borrower: firmId, amount, rate: offer.decision.rate, term: 52, purpose: need.purpose, collateral: [] }, news);
  else {
    openApplication(state, balance.finance!.applicationWeeks, {
      borrower: firmId, by: 'board', amount, term: 52, purpose: need.purpose, maxRate: offer.decision.rate, collateral: [],
    });
  }
  return true;
}
