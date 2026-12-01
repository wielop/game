/**
 * FIN-07: what a company in trouble needs money for, from its public books. Rescue
 * finance exists only where such a need exists; it gives its lender no control and
 * no priority.
 */
import { claimDue } from '../contracts/books';
import { profile } from '../corp/profile';
import { isOpen as openProject } from '../corp/projects';
import type { CreditContext } from '../finance/credit';
import { loansOf } from '../finance/books';
import type { Balance } from '../config/balance';
import type { Cents, FirmId } from '../types';
import { dueWeek } from './books';

export interface RescueNeed {
  items: { key: 'arrears' | 'claims' | 'loans' | 'repairs' | 'operations' | 'project'; label: string; amount: Cents }[];
  total: Cents;
}

/** Weeks of running costs a company needs in hand to work normally. */
const RUNNING_WEEKS = 3;

export function rescueNeed(balance: Balance, view: CreditContext, firmId: FirmId): RescueNeed {
  const firm = view.firms[firmId];
  const items: RescueNeed['items'] = [];
  const add = (key: RescueNeed['items'][number]['key'], label: string, amount: Cents) => {
    if (amount > 0) items.push({ key, label, amount });
  };
  if (!firm) return { items, total: 0 };
  const cash = view.accounts[firmId] ?? 0;
  add('arrears', 'zaległe koszty', firm.arrears);
  add('claims', 'przeterminowane faktury i roszczenia',
    (view.contracts?.claims ?? []).reduce((a, c) => a + (c.debtor === firmId && view.turn > dueWeek(c) ? claimDue(c) : 0), 0));
  add('loans', 'zaległe raty kredytów',
    loansOf(view, firmId).reduce((a, l) => a + (l.status === 'late' ? l.accrued + l.overdue : 0), 0));
  const repair = firm.repairDue ?? 0;
  if (repair > cash) add('repairs', 'naprawa infrastruktury', repair - cash);
  // Wages, inputs and fixed costs actually paid lately, or the fixed costs of an idle plant.
  const recent = firm.reports.slice(-8);
  const weekly = Math.max(
    profile(balance, firm).fixedCost,
    recent.length ? Math.round(recent.reduce((a, r) => a + r.wages + r.inputCost + r.fixedCosts, 0) / recent.length) : 0,
  );
  // Only a plant that has really been idle for lack of money needs money to restart.
  const starved = recent.slice(-4).filter((r) => r.limiting === 'cash').length >= 2;
  if (starved && cash < RUNNING_WEEKS * weekly) add('operations', 'surowce i płace na wznowienie pracy', RUNNING_WEEKS * weekly - cash);
  const project = firm.corp?.projects.find((p) => openProject(p));
  if (project && (project.delay === 'cash' || project.delay === 'budget')) {
    add('project', 'dokończenie rozpoczętego projektu', Math.max(0, (project.budget ?? project.cost) - project.paid - cash));
  }
  return { items, total: items.reduce((a, i) => a + i.amount, 0) };
}

/** Weekly cash flow a restored company can be expected to earn, from its own history. */
export function restoredFlow(firm: { ebitdaHistory: Cents[] }, normalized: Cents): Cents {
  const history = firm.ebitdaHistory.slice(-52);
  const average = history.length ? Math.round(history.reduce((a, v) => a + v, 0) / history.length) : 0;
  return Math.max(0, normalized, average);
}
