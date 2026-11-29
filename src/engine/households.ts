/**
 * Household demand from income (WORLD-01). Households spend most of their recent
 * wages and a small part of savings above a cushion. Lower wages therefore mean
 * fewer orders instead of an ever emptier account; nothing is ever given to them.
 */
import type { Balance } from './config/balance';
import { pow } from './math';
import { clamp } from './resources';
import type { Cents, GameState } from './types';

type Rules = NonNullable<Balance['households']>;

/** What households are willing to spend in a week. */
export function spendingBudget(rules: Rules, income: Cents, cash: Cents): Cents {
  return Math.round(rules.propensity * income + rules.draw * Math.max(0, cash - rules.buffer * income));
}

/** Multipliers of household orders, per `households:sector`. */
export function incomeFactors(balance: Balance, state: Pick<GameState, 'households' | 'accounts'>): Record<string, number> {
  const rules = balance.households;
  if (!rules || !state.households) return {};
  const budget = spendingBudget(rules, state.households.income, state.accounts.households);
  const ratio = clamp(budget / Math.max(1, state.households.baseline), ...rules.bounds);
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
