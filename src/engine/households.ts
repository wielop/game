/**
 * Household demand from income (WORLD-01). Households spend most of their recent
 * wages and a small part of savings above a cushion. Lower wages therefore mean
 * fewer orders instead of an ever emptier account; nothing is ever given to them.
 */
import type { Balance } from './config/balance';
import { pow } from './math';
import { priceIndex } from './economy';
import { clamp } from './resources';
import type { Cents, GameState } from './types';

type Rules = NonNullable<Balance['households']>;

/** What households are willing to spend in a week. */
export function spendingBudget(rules: Rules, income: Cents, cash: Cents, capital: Cents = 0): Cents {
  const cushion = rules.buffer * (income + capital);
  return Math.round(
    rules.propensity * income + (rules.capital?.propensity ?? 0) * capital + rules.draw * Math.max(0, cash - cushion),
  );
}

/**
 * How the planned budget divides: the multiple of ordinary domestic orders and the
 * money meant for goods from abroad (ECO-13B; zero in older configurations).
 */
export function spendingPlan(
  balance: Balance,
  state: Pick<GameState, 'households' | 'accounts'> & { prices?: GameState['prices'] },
): { ratio: number; abroad: Cents } | undefined {
  const rules = balance.households;
  if (!rules || !state.households) return undefined;
  const budget = spendingBudget(rules, state.households.income, state.accounts.households, state.households.capital);
  const base = Math.max(1, state.households.baseline);
  const planned = budget / base;
  const imports = rules.imports;
  if (!imports || !state.prices) return { ratio: clamp(planned, ...rules.bounds), abroad: 0 };
  const dearer = pow(priceIndex(balance, state.prices), imports.priceResponse);
  const share = clamp(imports.share * dearer, 0, 1);
  const ratio = clamp(planned > 1 ? 1 + (planned - 1) * (1 - share) : planned, ...rules.bounds);
  return { ratio, abroad: Math.max(0, Math.round((planned - ratio) * base)) };
}

/** Multipliers of household orders, per `households:sector`. */
export function incomeFactors(balance: Balance, state: Pick<GameState, 'households' | 'accounts'> & { prices?: GameState['prices'] }): Record<string, number> {
  const rules = balance.households;
  const plan = spendingPlan(balance, state);
  if (!rules || !plan) return {};
  const ratio = plan.ratio;
  // Elasticities decide what is given up first; together the orders follow the budget.
  const goods = Object.entries(balance.finalDemand.households).map(([sector, units]) => {
    const value = units! * balance.sectors[sector].basePrice;
    return { sector, value, response: pow(ratio, rules.incomeElasticity[sector] ?? 1) };
  });
  const total = goods.reduce((a, g) => a + g.value, 0);
  const scale = (ratio * total) / goods.reduce((a, g) => a + g.value * g.response, 0);
  return Object.fromEntries(
    goods.map((g) => [`households:${g.sector}`, Math.round(g.response * scale * 1e6) / 1e6]),
  );
}
