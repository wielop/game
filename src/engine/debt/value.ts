/**
 * FIN-07: what a claim may be worth. One appraisal from public figures for the
 * player, the competitors, the banks and company boards: what is owed and when,
 * what the debtor earns and owes, how it has paid, and what secures it. The three
 * scenarios and their weights are a model estimate, not measured statistics, and
 * nothing here knows the future.
 */
import type { Balance } from '../config/balance';
import { worldOf } from '../config/world';
import { instalment, loansOf, owed, weeklyInterest, weeklyService } from '../finance/books';
import { assessCredit, collateralValue, type CreditContext } from '../finance/credit';
import { sharesOf } from '../shares';
import { profile } from '../corp/profile';
import { clamp, sum } from '../resources';
import type { AccountId, Cents } from '../types';
import { dueWeek, hasOverdue, receivableOf, type Receivable } from './books';

export interface Flow {
  /** Weeks from now; 0 = this week. */
  week: number;
  amount: Cents;
}

export interface Scenario {
  key: 'full' | 'partial' | 'adverse';
  label: string;
  /** Model weight, 0..1; the three add up to one. */
  weight: number;
  flows: Flow[];
  recovered: Cents;
  /** Discounted to today. */
  value: Cents;
}

export interface Appraisal {
  receivable: Receivable;
  /** Contractual payments from now on. */
  schedule: Flow[];
  scenarios: Scenario[];
  /** Weighted discounted value and weighted money expected back. */
  value: Cents;
  expected: Cents;
  /** Weighted average week in which the expected money arrives. */
  weeks: number;
  /** 0 = safest, 1 = riskiest. */
  risk: number;
  collateralValue: Cents;
  debtor: { cash: Cents; flow: Cents; otherService: Cents; arrears: Cents; overdue: boolean };
}

const LABELS = { full: 'Pełna lub prawie pełna spłata', partial: 'Częściowy odzysk', adverse: 'Scenariusz niekorzystny' } as const;

/** Present value of flows at the yearly rate of the common valuation. */
function present(flows: Flow[], yearly: number): Cents {
  const step = 1 / (1 + yearly / 52);
  let total = 0;
  let factor = 1;
  let at = 0;
  for (const f of [...flows].sort((a, b) => a.week - b.week)) {
    while (at < f.week) {
      factor *= step;
      at++;
    }
    total += f.amount * factor;
  }
  return Math.round(total);
}

/** The payments the agreement asks for from this week on. */
export function scheduleOf(r: Receivable, turn: number): Flow[] {
  if (r.claim) return r.owed > 0 ? [{ week: Math.max(0, dueWeek(r.claim) - turn), amount: r.owed }] : [];
  const loan = r.loan!;
  if (loan.status === 'defaulted') return [{ week: 0, amount: owed(loan) }];
  const flows: Flow[] = [];
  const copy = { ...loan };
  let arrears = loan.accrued + loan.overdue;
  copy.outstanding -= loan.overdue;
  copy.overdue = 0;
  for (let week = 0; copy.outstanding > 0 && week < 160; week++) {
    const at = turn + week;
    const interest = weeklyInterest(copy.outstanding, copy.rate);
    // The last instalment collects whatever is left.
    const principal = at >= copy.maturity ? copy.outstanding : instalment(copy, at);
    copy.outstanding -= principal;
    flows.push({ week, amount: interest + principal + arrears });
    arrears = 0;
  }
  if (arrears > 0) flows.push({ week: 0, amount: arrears });
  return flows;
}

/** Cash, stressed weekly earnings and other debt service of whoever owes. */
function debtorFacts(balance: Balance, view: CreditContext, r: Receivable): Appraisal['debtor'] {
  const id: AccountId = r.debtor;
  const firm = view.firms[id];
  const cash = view.accounts[id] ?? 0;
  const own = r.loan ? weeklyInterest(r.loan.outstanding, r.loan.rate) + Math.ceil(r.loan.principal / Math.max(1, r.loan.term - r.loan.grace)) : 0;
  const otherService = Math.max(0, weeklyService(view, id) - own);
  const overdue = hasOverdue(view.contracts, id, view.turn) || loansOf(view, id).some((l) => l.id !== r.id && l.status !== 'active');
  if (firm) {
    const values = view.valuationHistory[view.valuationHistory.length - 1][id];
    const recent = firm.reports.slice(-8);
    const earned = recent.length ? Math.round(sum(recent.map((x) => x.ebitda)) / recent.length) : values.normalizedEbitda;
    return {
      cash, otherService, overdue, arrears: firm.arrears,
      flow: Math.max(0, Math.round(Math.min(values.normalizedEbitda, earned) * balance.finance!.stress) - otherService),
    };
  }
  // An investor or a building site: dividends of what it holds.
  let income = 0;
  const values = view.valuationHistory[view.valuationHistory.length - 1];
  for (const { id: firmId } of worldOf(balance).firms) {
    const shares = view.shares[firmId]?.[id] ?? 0;
    if (!shares) continue;
    const reports = view.firms[firmId].reports.slice(-13);
    const paid = reports.length ? (shares * sum(reports.map((x) => x.dividends))) / reports.length / sharesOf(balance, view.firms[firmId]) : 0;
    income += Math.max(paid, (0.4 * shares * Math.max(0, values[firmId].normalizedEbitda)) / sharesOf(balance, view.firms[firmId]) / 2);
  }
  return { cash, otherService, overdue, arrears: 0, flow: Math.max(0, Math.round(income * balance.finance!.stress) - otherService) };
}

export function appraiseReceivable(balance: Balance, view: CreditContext, r: Receivable): Appraisal {
  const rules = balance.debt!;
  const debtor = debtorFacts(balance, view, r);
  const due = r.owed;
  const schedule = scheduleOf(r, view.turn);
  const collateral = r.collateral.length ? collateralValue(balance, view, r.collateral) : 0;
  const base = assessCredit(
    balance, view,
    { borrower: r.debtor, amount: Math.max(1, due), term: 52, purpose: 'working', collateral: r.collateral }, 'player',
  ).risk;
  const firm = view.firms[r.debtor];
  const spare = Math.max(0, debtor.cash - (firm ? 2 * profile(balance, firm).fixedCost : 0));
  const horizon = Math.max(4, Math.min(52, (schedule.at(-1)?.week ?? 0) + 4));
  /** What the debtor could pay over the coming months from cash and earnings. */
  const capacity = spare + debtor.flow * Math.min(26, horizon);
  const soon = schedule.filter((f) => f.week < 26).reduce((a, f) => a + f.amount, 0);
  const covered = capacity / Math.max(1, soon);
  const late = r.status === 'late' ? 1 : 0;
  const failed = r.status === 'defaulted' ? 1 : 0;
  // An invoice due within weeks is exposed to less than a year of troubles.
  const short = clamp(0.35 + 0.65 * ((schedule.at(-1)?.week ?? 0) / 52), 0.35, 1);
  const risk = clamp(
    base * short + 0.25 * late + 0.45 * failed + (debtor.overdue ? 0.15 : 0) + (debtor.arrears > 0 ? 0.1 : 0) + 0.2 * clamp(1 - covered, 0, 1),
    0, 1,
  );
  let full = clamp(1 - 0.75 * risk - 0.25 * late - 0.5 * failed - 0.2 * clamp(1 - covered, 0, 1) - 0.02, 0.02, 0.97);
  let adverse = clamp(0.02 + 0.45 * risk * risk + 0.25 * failed, 0.02, 0.9);
  if (full + adverse > 0.98) {
    const over = full + adverse - 0.98;
    full = Math.max(0.01, full - over / 2);
    adverse = 0.98 - full;
  }
  // A partial recovery is by definition short of the whole.
  const partialTotal = Math.min(Math.round(0.85 * due), Math.round(0.6 * capacity + 0.6 * collateral));
  const spread = (total: Cents, from: number, to: number): Flow[] => {
    const weeks = to - from + 1;
    return Array.from({ length: weeks }, (_, i) => ({
      week: from + i, amount: Math.floor(total / weeks) + (i === weeks - 1 ? total - Math.floor(total / weeks) * weeks : 0),
    })).filter((f) => f.amount > 0);
  };
  const fullFlows = failed
    ? spread(due, 2, 27)
    : schedule.map((f) => ({ week: f.week + 4 * late, amount: f.amount }));
  const fromShares = Math.min(partialTotal, Math.round(0.85 * collateral));
  const partialFlows = [
    ...(fromShares > 0 ? [{ week: 8, amount: fromShares }] : []),
    ...spread(partialTotal - fromShares, 4, 29),
  ];
  // The adverse case assumes the pledged shares lose much of their value just when they are needed.
  const left = Math.min(Math.round(0.5 * due), Math.round(0.35 * collateral * (1 - rules.enforcementCost) + 0.05 * Math.min(due, spare)));
  const adverseFlows = left > 0 ? [{ week: 26, amount: left }] : [];
  const build = (key: Scenario['key'], weight: number, flows: Flow[]): Scenario => ({
    key, label: LABELS[key], weight, flows, recovered: sum(flows.map((f) => f.amount)), value: present(flows, rules.discount),
  });
  const scenarios = [build('full', full, fullFlows), build('partial', 1 - full - adverse, partialFlows), build('adverse', adverse, adverseFlows)];
  const value = Math.round(sum(scenarios.map((s) => s.weight * s.value)));
  const expected = Math.round(sum(scenarios.map((s) => s.weight * s.recovered)));
  const timed = sum(scenarios.map((s) => s.weight * sum(s.flows.map((f) => f.amount * (f.week + 1)))));
  return {
    receivable: r, schedule, scenarios, value, expected, weeks: Math.max(1, Math.round(timed / Math.max(1, expected))),
    risk, collateralValue: collateral, debtor,
  };
}

export function appraise(balance: Balance, view: CreditContext, id: string): Appraisal | undefined {
  const r = receivableOf(view, id);
  return r && r.owed > 0 ? appraiseReceivable(balance, view, r) : undefined;
}

export interface Return {
  /** Expected money back less the price, and the loss if the adverse case happens. */
  profit: Cents;
  loss: Cents;
  /** Simple yearly return of the expected case. */
  yearly: number;
}

export function returnAt(a: Appraisal, price: Cents): Return {
  const profit = a.expected - price;
  return {
    profit,
    loss: Math.max(0, price - a.scenarios[2].recovered),
    yearly: price > 0 ? (profit / price) * (52 / Math.max(1, a.weeks)) : 0,
  };
}
