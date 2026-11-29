/**
 * One validation path for humans and AI. Orders reserve cash and shares against
 * the opening position of the week.
 */
import { getBalance } from './config/versions';
import { FIRMS } from './config/world';
import { buyCost, sellProceeds } from './exchange';
import {
  MAINTENANCE_LEVELS,
  OUTPUT_LIMITS,
  type AccountId,
  type Cents,
  type FirmId,
  type InvestorId,
  type Order,
  type Valuation,
  type FirmPolicy,
} from './types';

export interface OrderContext {
  balanceVersion: string;
  accounts: Record<AccountId, Cents>;
  shares: Record<FirmId, Record<AccountId, number>>;
  firms: Record<FirmId, { controller: InvestorId | null; policy: FirmPolicy }>;
  valuationHistory: Record<FirmId, Valuation>[];
}

export interface OrderPreview {
  order: Order;
  /** Positive number of cents paid (buy) or received (sell). */
  amount: Cents;
}

export interface OrderCheck {
  ok: boolean;
  errors: string[];
  previews: OrderPreview[];
  /** Cash expected after all trades settle. */
  cashAfter: Cents;
}

const dividendPolicies = new Set(['retain', 'standard', 'maximize']);

export function checkOrders(context: OrderContext, investorId: InvestorId, orders: Order[]): OrderCheck {
  const errors: string[] = [];
  const previews: OrderPreview[] = [];
  const cash = context.accounts[investorId] ?? 0;
  const balance = getBalance(context.balanceVersion);
  const quotes = context.valuationHistory[context.valuationHistory.length - 1];
  let spend = 0;
  let income = 0;

  if (orders.length > balance.rules.actionsPerTurn) {
    errors.push(`Można wykonać najwyżej ${balance.rules.actionsPerTurn} działania w tygodniu.`);
  }
  const seen = new Set<string>();
  for (const order of orders) {
    const name = FIRMS.find((f) => f.id === order.firmId)?.name;
    if (!name) {
      errors.push('Nieznana spółka.');
      continue;
    }
    // Trading and managing are different actions; each can be ordered once per firm.
    const key = `${order.type === 'policy' ? 'policy' : 'trade'}:${order.firmId}`;
    if (seen.has(key)) {
      errors.push(`${name}: w jednym tygodniu możliwe jest jedno zlecenie tego rodzaju.`);
      continue;
    }
    seen.add(key);

    if (order.type === 'policy') {
      const firm = context.firms[order.firmId];
      if (firm.controller !== investorId) {
        errors.push(`${name}: zarządzać może tylko właściciel co najmniej ${balance.market.controlThreshold} udziałów.`);
      } else if (
        !dividendPolicies.has(order.dividend) ||
        !OUTPUT_LIMITS.includes(order.outputLimitPct) ||
        !MAINTENANCE_LEVELS.includes(order.maintenance) ||
        (!balance.maintenance.enabled && order.maintenance !== 'standard')
      ) {
        errors.push(`${name}: niedozwolone ustawienie zarządu.`);
      } else if (
        firm.policy.dividend === order.dividend &&
        firm.policy.outputLimitPct === order.outputLimitPct &&
        firm.policy.maintenance === order.maintenance
      ) {
        errors.push(`${name}: ta polityka już obowiązuje.`);
      }
      previews.push({ order, amount: 0 });
      continue;
    }

    if (!Number.isInteger(order.shares) || order.shares < 1 || order.shares > balance.market.sharesPerFirm) {
      errors.push(`${name}: liczba udziałów musi być liczbą całkowitą od 1 do ${balance.market.sharesPerFirm}.`);
      continue;
    }
    const price = quotes[order.firmId].price;
    if (order.type === 'buy') {
      const available = context.shares[order.firmId].marketFund ?? 0;
      if (order.shares > available) {
        errors.push(`${name}: fundusz rynku ma tylko ${available} udziałów.`);
      }
      const amount = buyCost(balance.market, price, order.shares);
      if (amount <= 0) errors.push(`${name}: udziały nie mają wartości rynkowej.`);
      spend += amount;
      previews.push({ order, amount });
    } else {
      const owned = context.shares[order.firmId][investorId] ?? 0;
      if (order.shares > owned) errors.push(`${name}: posiadasz tylko ${owned} udziałów.`);
      const amount = sellProceeds(balance.market, price, order.shares);
      income += amount;
      previews.push({ order, amount });
    }
  }
  const fundCash = context.accounts.marketFund;
  if (income > fundCash) errors.push('Fundusz rynku nie ma gotówki na tak dużą sprzedaż.');
  if (spend > cash + income) {
    errors.push('Brakuje gotówki: zakupy przekraczają stan konta powiększony o planowane sprzedaże.');
  }
  return { ok: errors.length === 0, errors, previews, cashAfter: cash + income - spend };
}
