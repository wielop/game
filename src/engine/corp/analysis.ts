/**
 * "Is it worth it?": the same company with and without a finished project, run
 * through the real production rules under three openly stated demand levels.
 * A projection, never a promise.
 */
import { getBalance } from '../config/versions';
import { FULL_CONDITION } from '../maintenance';
import { forecast } from '../forecast';
import { toUnits } from '../resources';
import type { Cents, FirmId, ProjectType } from '../types';
import type { PublicView } from '../view';
import { profile, type Profile } from './profile';
import { dueAfter, emptyUpgrades, quoteProject } from './projects';

export const SCENARIOS = [
  { id: 'low', name: 'Ostrożny', demand: 0.9, note: 'popyt końcowy −10%' },
  { id: 'base', name: 'Bazowy', demand: 1, note: 'popyt jak teraz' },
  { id: 'high', name: 'Optymistyczny', demand: 1.1, note: 'popyt końcowy +10%' },
] as const;

export interface ScenarioOutcome {
  name: string;
  note: string;
  /** Weekly change of operating result and of output against doing nothing. */
  benefit: Cents;
  extraOutput: number;
  payback?: number;
}

export interface Analysis {
  cost: Cents;
  weeks: number;
  payments: { week: number; amount: Cents }[];
  cashNow: Cents;
  cashAfterStart: Cents;
  before: Profile;
  after: Profile;
  scenarios: ScenarioOutcome[];
}

const HORIZON = 6;

export function analyseProject(view: PublicView, firmId: FirmId, type: ProjectType): Analysis | { reason: string } {
  const balance = getBalance(view.balanceVersion);
  const firm = view.firms[firmId];
  const quote = quoteProject(balance, firm, type);
  if ('reason' in quote) return quote;
  const upgrades = { ...(firm.corp ?? emptyUpgrades()) };
  const rule = balance.corp!.projects[type];
  let condition = firm.condition;
  let policy = firm.policy;
  if (rule.expansion !== undefined) upgrades.expansion += Math.round(rule.expansion * 1000);
  else if (type === 'overhaul') condition = FULL_CONDITION;
  else if (type === 'automation' || type === 'efficiency' || type === 'warehouse') upgrades[type] += 1;
  if (type === 'warehouse') policy = { ...policy, stockWeeks: balance.corp!.storage.baseWeeks + balance.corp!.storage.weeksPerLevel };
  const changed: PublicView = { ...view, firms: { ...view.firms, [firmId]: { ...firm, corp: upgrades, condition, policy } } };

  const scenarios = SCENARIOS.map((s) => {
    const options = { horizon: HORIZON, demandScale: s.demand };
    const base = forecast(view, options).firms[firmId];
    const done = forecast(changed, options).firms[firmId];
    const mean = (v: number[]) => v.slice(1).reduce((a, b) => a + b, 0) / (v.length - 1);
    const benefit = Math.round(mean(done.ebitda) - mean(base.ebitda));
    return {
      name: s.name,
      note: s.note,
      benefit,
      extraOutput: toUnits(mean(done.output) - mean(base.output)),
      payback: benefit > 0 ? Math.ceil(quote.cost / benefit) : undefined,
    };
  });
  const payments = Array.from({ length: quote.weeks + 1 }, (_, done) => ({
    week: view.turn + done,
    amount: dueAfter(balance, quote, done) - (done === 0 ? 0 : dueAfter(balance, quote, done - 1)),
  })).filter((p) => p.amount > 0);
  return {
    ...quote,
    payments,
    cashNow: view.accounts[firmId],
    cashAfterStart: view.accounts[firmId] - payments[0].amount,
    before: profile(balance, firm),
    after: profile(balance, { id: firmId, corp: upgrades }),
    scenarios,
  };
}
