/**
 * FIN-01: how competitors use credit and savings — through the same orders, quotes
 * and checks as the player. Character decides how much debt they will carry, what
 * they save and whom they lend to; nobody borrows the most possible by default.
 */
import type { Balance } from '../config/balance';
import { BANKS } from '../config/finance';
import { worldOf } from '../config/world';
import { autonomousMandate, planBoard } from '../corp/board';
import { debtOf, loansOf, owed, pledged, weeklyService } from '../finance/books';
import { assessCredit, bestBank, depositRate, depositRoom, mostCredit, type CreditRequest } from '../finance/credit';
import { holding } from '../exchange';
import { sum } from '../resources';
import type { Cents, InvestorId, Order, Pledge } from '../types';
import type { PublicView } from '../view';
import type { Assessment } from './decide';
import type { Personality } from './personalities';

export interface CreditStyle {
  /** Debt aimed at, as a share of net worth. */
  leverage: number;
  /** Share of idle cash put into term savings. */
  save: number;
  /** Share of idle cash offered to applicants. */
  lend: number;
  /** Annual return over the loan rate that makes borrowing worth it. */
  margin: number;
  /** Borrows for the projects of controlled companies. */
  builds: boolean;
}

const NONE: CreditStyle = { leverage: 0.08, save: 0.1, lend: 0, margin: 0.25, builds: false };

export const CREDIT_STYLES: Record<string, CreditStyle> = {
  // Take-overs and strategic assets on credit.
  kane: { leverage: 0.3, save: 0, lend: 0, margin: 0.1, builds: true },
  // The industrialist borrows to build.
  hale: { leverage: 0.15, save: 0.1, lend: 0, margin: 0.2, builds: true },
  // Lends to troubled borrowers when rate and pledges pay for the risk.
  crowe: { leverage: 0.1, save: 0.15, lend: 0.5, margin: 0.2, builds: false },
  // Parks surpluses and lends cautiously; no debt of its own.
  sterling: { leverage: 0, save: 0.6, lend: 0.3, margin: 1, builds: false },
  wolfe: { leverage: 0.45, save: 0, lend: 0, margin: 0.05, builds: false },
  // Weighs the cost of money against the expected return.
  voss: { leverage: 0.2, save: 0.25, lend: 0.2, margin: 0.35, builds: false },
  mercer: { leverage: 0.15, save: 0.2, lend: 0.1, margin: 0.2, builds: true },
  cross: { leverage: 0.35, save: 0, lend: 0, margin: 0.1, builds: false },
  brandt: { leverage: 0, save: 0.5, lend: 0.2, margin: 1, builds: false },
  lindqvist: { leverage: 0.1, save: 0.2, lend: 0.3, margin: 0.3, builds: false },
  raman: { leverage: 0.2, save: 0.1, lend: 0, margin: 0.2, builds: true },
  reyes: { leverage: 0.25, save: 0, lend: 0, margin: 0.15, builds: true },
  falk: { leverage: 0.05, save: 0.4, lend: 0.1, margin: 0.5, builds: false },
  zielinski: { leverage: 0.15, save: 0.15, lend: 0, margin: 0.2, builds: true },
  duval: { leverage: 0.2, save: 0.1, lend: 0, margin: 0.2, builds: true },
};

type Add = (order: Order, reason: string) => boolean;

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;
const percent = (v: number) => `${Math.round(v * 100)}%`;
/** Smallest sum worth an agreement. */
const SMALL = 1_000_000;

/** Free holdings, largest first, until their value covers what a loan needs. */
function collateralFor(view: PublicView, investorId: InvestorId, wanted: Cents): Pledge[] {
  const values = view.valuationHistory[view.valuationHistory.length - 1];
  const free = Object.keys(view.firms)
    .map((firmId) => ({ firmId, shares: holding(view, firmId, investorId) - pledged(view, investorId, firmId) }))
    .filter((h) => h.shares > 0 && view.firms[h.firmId].listed !== false)
    .sort((a, b) => b.shares * values[b.firmId].price - a.shares * values[a.firmId].price || a.firmId.localeCompare(b.firmId));
  const result: Pledge[] = [];
  let covered = 0;
  for (const h of free) {
    if (covered >= wanted) break;
    const price = values[h.firmId].price;
    const shares = Math.min(h.shares, Math.ceil((wanted - covered) / Math.max(1, price)));
    result.push({ owner: investorId, firmId: h.firmId, shares });
    covered += shares * price;
  }
  return result;
}

/** Orders about credit and savings. Returns the cash they set aside this week. */
export function planCredit(
  balance: Balance,
  view: PublicView,
  investorId: InvestorId,
  p: Personality,
  assessment: Assessment,
  money_: { cash: Cents; reserve: Cents; wealth: Cents; committed: Cents },
  add: Add,
): Cents {
  const rules = balance.finance;
  const finance = view.finance;
  if (!rules || !finance) return 0;
  const style = CREDIT_STYLES[p.like ?? investorId] ?? NONE;
  const index = worldOf(balance).investorIds.indexOf(investorId);
  const due = (every: number) => (view.turn + index) % every === 0;
  const { cash, reserve, wealth } = money_;
  const service = weeklyService(view, investorId);
  const cushion = Math.max(reserve, 8 * service);
  let idle = Math.max(0, cash - cushion - money_.committed);
  let used = 0;
  const spend = (amount: Cents) => {
    used += amount;
    idle = Math.max(0, idle - amount);
  };

  // Pays down the dearest loan when money lies idle.
  const mine = loansOf(view, investorId).sort((a, b) => b.rate - a.rate || a.id.localeCompare(b.id));
  // Not a loan it has only just taken: the money was borrowed to be used.
  if (mine.length && view.turn - mine[0].made >= 26 && idle > 0.2 * wealth) {
    const amount = Math.min(owed(mine[0]), Math.floor(idle / 2));
    if (amount >= SMALL && add({ type: 'repay', firmId: mine[0].collateral[0]?.firmId ?? '', loanId: mine[0].id, amount }, `Spłaca przed terminem ${money(amount)} drogiego kredytu (${percent(mine[0].rate)} rocznie).`)) spend(amount);
  }

  // Offers for its own applications: accepted when no bank is clearly cheaper.
  for (const application of finance.applications.filter((a) => a.by === investorId && a.status === 'open')) {
    const offer = finance.offers
      .filter((o) => o.applicationId === application.id && o.status === 'offered' && o.made < view.turn)
      .sort((a, b) => a.rate - b.rate || a.id.localeCompare(b.id))[0];
    if (offer && offer.rate <= application.maxRate + 0.01) {
      add({ type: 'accept-loan', firmId: application.collateral[0]?.firmId ?? (view.firms[application.borrower] ? application.borrower : ''), offerId: offer.id }, `Przyjmuje pożyczkę na ${percent(offer.rate)} rocznie.`);
    }
  }

  /** First a public request; if it brought nothing, the bank. */
  const seek = (request: CreditRequest, bank: (typeof BANKS)[number], rate: number, why: string) => {
    if (finance.applications.some((a) => a.borrower === request.borrower && a.status === 'open')) return false;
    const tried = finance.applications.some((a) => a.borrower === request.borrower && a.status === 'expired' && view.turn - a.made <= 12);
    const firmId = request.collateral[0]?.firmId ?? (view.firms[request.borrower] ? request.borrower : '');
    return tried
      ? add({ type: 'borrow', firmId, lender: bank, ...request }, `${why} Bierze ${money(request.amount)} na ${percent(rate)} rocznie.`)
      : add({ type: 'apply', firmId, maxRate: Math.round(rate * 100) / 100 + 0.01, ...request }, `${why} Szuka ${money(request.amount)} najwyżej na ${percent(rate + 0.01)} rocznie.`);
  };

  // Projects of controlled companies that wait for money; the company borrows, not the owner.
  if (due(style.builds ? 4 : 13)) {
    for (const f of worldOf(balance).firms) {
      const firm = view.firms[f.id];
      if (firm.controller !== investorId || !firm.corp?.saving || loansOf(view, f.id).length) continue;
      const plan = planBoard(balance, view, f.id, firm.policy.mandate ?? autonomousMandate(balance, view, f.id));
      if (!plan.gap || plan.gap < SMALL / 2) continue;
      const request: CreditRequest = { borrower: f.id, amount: plan.gap, term: 52, purpose: 'investment', collateral: [] };
      const offer = bestBank(balance, view, request);
      if (offer && seek(request, offer.bank, offer.decision.rate, `Finansuje projekt ${f.name}.`)) break;
    }
  }

  // A building site short of money borrows against the owner's shares.
  for (const venture of view.ventures ?? []) {
    if (venture.status !== 'building' || venture.founder !== investorId || venture.project?.delay !== 'budget' || style.leverage <= 0) continue;
    const amount = 10 * venture.sharePrice;
    const request: CreditRequest = { borrower: venture.id, amount, term: 104, purpose: 'venture', collateral: collateralFor(view, investorId, 2 * amount) };
    const offer = bestBank(balance, view, request);
    if (offer) add({ type: 'borrow', firmId: venture.id, lender: offer.bank, ...request }, `Kredyt na dokończenie budowy ${venture.def.name}.`);
  }

  // Leverage: only when cash is scarce, the outlook beats the cost and the debt stays within character.
  const debt = debtOf(view, investorId);
  const target = Math.round(style.leverage * wealth) - debt;
  if (style.leverage > 0 && due(6) && target >= 2 * SMALL && cash < reserve + 0.12 * wealth && !mine.some((l) => l.status !== 'active')) {
    const best = Object.values(assessment.outlook).map((o) => o.expected).sort((a, b) => b - a).slice(0, 5);
    const yearly = (sum(best) / Math.max(1, best.length)) * (52 / assessment.horizon);
    // Enough pledges for the cautious bank to be able to compete.
    const collateral = collateralFor(view, investorId, Math.round(target * 3.5));
    const request: CreditRequest = { borrower: investorId, amount: target, term: 104, purpose: 'shares', collateral };
    const possible = collateral.length ? mostCredit(balance, view, request) : undefined;
    if (possible && yearly > possible.rate + style.margin) {
      const amount = Math.floor(Math.min(target, 0.8 * possible.amount) / 10_000) * 10_000;
      const cheapest = bestBank(balance, view, { ...request, amount });
      if (amount >= SMALL) {
        seek({ ...request, amount }, cheapest?.bank ?? possible.bank, cheapest?.decision.rate ?? possible.rate, `Zwiększa dźwignię: prognoza dla najlepszych spółek to ok. ${percent((yearly * assessment.horizon) / 52)} w ${assessment.horizon} tygodni.`);
      }
    }
  }

  // Private lending: neutral risk rules, a premium for its own trouble.
  if (style.lend > 0) {
    for (const application of finance.applications) {
      if (application.status !== 'open' || application.made >= view.turn || application.by === investorId) continue;
      const amount = Math.min(application.amount, Math.floor(idle * style.lend));
      if (amount < SMALL || amount < application.amount * 0.5) continue;
      const request: CreditRequest = { borrower: application.borrower, amount, term: application.term, purpose: application.purpose, collateral: application.collateral };
      const decision = assessCredit(balance, view, request, investorId);
      // The bargain hunter accepts more risk for a higher price.
      if (!decision.approved && !(p.weights.dip > 0.8 && decision.risk < 0.8 && decision.collateralValue > amount)) continue;
      const rate = Math.min(application.maxRate, Math.round((decision.rate + 0.01) * 200) / 200);
      if (rate < decision.rate - 0.06) continue;
      const firmId = view.firms[application.borrower] ? application.borrower : application.collateral[0]?.firmId ?? '';
      if (add({ type: 'lend', firmId, applicationId: application.id, amount, rate }, `Oferuje pożyczkę ${money(amount)} na ${percent(rate)} rocznie.`)) {
        spend(amount);
        break;
      }
    }
  }

  // Savings: a share of idle cash, and money the charge on idle cash would otherwise take.
  if (due(3)) {
    const levy = balance.circulation.enabled && balance.circulation.investors.rate > 0 ? Math.max(0, cash - used - balance.circulation.investors.above) : 0;
    const wanted = Math.floor(Math.max(style.save * idle, Math.min(levy, idle)) / 10_000) * 10_000;
    if (wanted >= SMALL) {
      const term = style.leverage > 0.1 ? 13 : 26;
      const choice = BANKS.map((bank) => ({ bank, rate: depositRate(balance, view, bank, term), room: depositRoom(balance, view, bank) }))
        .filter((c) => c.room >= SMALL)
        // A cautious saver wants a bank whose assets still cover its debts comfortably.
        .sort((a, b) => b.rate - a.rate || a.bank.localeCompare(b.bank))[0];
      if (choice) {
        const amount = Math.min(wanted, choice.room);
        if (add({ type: 'deposit', firmId: '', bank: choice.bank, amount, term }, `Lokuje ${money(amount)} na ${term} tyg. po ${percent(choice.rate)} rocznie.`)) spend(amount);
      }
    }
  }
  return used;
}
