/**
 * One validation path for humans and AI. Orders reserve cash and shares against
 * the opening position of the week.
 */
import { PRICING_POLICIES, SOURCING_POLICIES } from './competition';
import { getBalance } from './config/versions';
import { openProject, PROJECT_TYPES, quoteProject } from './corp/projects';
import { firmConfig, worldOf } from './config/world';
import { buyCost, sellProceeds } from './exchange';
import {
  type MarketState,
  MAINTENANCE_LEVELS,
  OUTPUT_LIMITS,
  type AccountId,
  type Cents,
  type FirmId,
  type InvestorId,
  type Order,
  type Valuation,
  type FirmState,
} from './types';

export interface OrderContext {
  balanceVersion: string;
  accounts: Record<AccountId, Cents>;
  shares: Record<FirmId, Record<AccountId, number>>;
  firms: Record<FirmId, Pick<FirmState, 'id' | 'controller' | 'policy' | 'corp' | 'condition'>>;
  valuationHistory: Record<FirmId, Valuation>[];
  market?: MarketState;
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
const MANDATES = new Set(['growth', 'profit', 'safety', 'dividends']);

/** Investment orders of an owner. */
function projectError(
  context: OrderContext,
  investorId: InvestorId,
  order: Extract<Order, { type: 'project' | 'project-control' }>,
): string | undefined {
  const balance = getBalance(context.balanceVersion);
  const name = firmConfig(order.firmId).name;
  const firm = context.firms[order.firmId];
  if (!balance.corp) return `${name}: inwestycje działają tylko w nowszej karierze.`;
  if (firm.controller !== investorId) {
    return `${name}: inwestycjami kieruje tylko właściciel co najmniej ${balance.market.controlThreshold} udziałów.`;
  }
  if (order.type === 'project') {
    if (!PROJECT_TYPES.includes(order.project)) return `${name}: nieznany projekt.`;
    const quote = quoteProject(balance, firm, order.project);
    return 'reason' in quote ? `${name}: ${quote.reason}` : undefined;
  }
  const project = openProject(firm);
  if (!project || project.id !== order.projectId) return `${name}: ten projekt nie jest już w toku.`;
  if (order.action === 'pause' && project.held) return `${name}: projekt jest już wstrzymany.`;
  if (order.action === 'resume' && !project.held) return `${name}: projekt nie jest wstrzymany przez właściciela.`;
  if (order.action === 'raise') {
    if (!project.orders) return `${name}: ten projekt ma stałą cenę.`;
    if ((project.raises ?? 0) >= balance.investment!.maxRaises) return `${name}: budżet powiększono już maksymalną liczbę razy.`;
    return undefined;
  }
  if (!['pause', 'resume', 'cancel'].includes(order.action)) return `${name}: nieznane polecenie.`;
  return undefined;
}

function policyError(
  context: OrderContext,
  investorId: InvestorId,
  order: Extract<Order, { type: 'policy' }>,
): string | undefined {
  const balance = getBalance(context.balanceVersion);
  const name = firmConfig(order.firmId).name;
  const firm = context.firms[order.firmId];
  if (firm.controller !== investorId) {
    return `${name}: zarządzać może tylko właściciel co najmniej ${balance.market.controlThreshold} udziałów.`;
  }
  if (
    !dividendPolicies.has(order.dividend) ||
    !OUTPUT_LIMITS.includes(order.outputLimitPct) ||
    !MAINTENANCE_LEVELS.includes(order.maintenance) ||
    (!balance.maintenance.enabled && order.maintenance !== 'standard')
  ) {
    return `${name}: niedozwolone ustawienie zarządu.`;
  }
  if (!balance.corp && (order.mandate !== undefined || order.delegated !== undefined || order.stockWeeks !== undefined)) {
    return `${name}: niedozwolone ustawienie zarządu.`;
  }
  if (
    (order.mandate !== undefined && !MANDATES.has(order.mandate)) ||
    (order.stockWeeks !== undefined && !(Number.isInteger(order.stockWeeks) && order.stockWeeks >= 0 && order.stockWeeks <= 5))
  ) {
    return `${name}: niedozwolone ustawienie zarządu.`;
  }
  const competes = order.pricing !== undefined || order.price !== undefined || order.sourcing !== undefined || order.suppliers !== undefined;
  if (competes) {
    if (!balance.competition) return `${name}: ceny i dostawcy działają tylko w nowszej karierze.`;
    if (
      (order.pricing !== undefined && !PRICING_POLICIES.includes(order.pricing)) ||
      (order.sourcing !== undefined && !SOURCING_POLICIES.includes(order.sourcing))
    ) {
      return `${name}: niedozwolone ustawienie zarządu.`;
    }
    if (order.price !== undefined && !(Number.isSafeInteger(order.price) && order.price > 0)) return `${name}: niepoprawna cena.`;
    if (order.pricing === 'manual' && order.price === undefined) return `${name}: podaj cenę.`;
    for (const [input, supplier] of Object.entries(order.suppliers ?? {})) {
      const world = worldOf(balance);
      if (supplier === order.firmId || !world.firmIds.includes(supplier!) || world.firm(supplier!).sector !== input) {
        return `${name}: niepoprawny dostawca.`;
      }
    }
  }
  if (
    firm.policy.dividend === order.dividend &&
    firm.policy.outputLimitPct === order.outputLimitPct &&
    firm.policy.maintenance === order.maintenance &&
    (order.mandate ?? firm.policy.mandate) === firm.policy.mandate &&
    (order.delegated ?? firm.policy.delegated ?? false) === (firm.policy.delegated ?? false) &&
    (order.stockWeeks ?? firm.policy.stockWeeks ?? 0) === (firm.policy.stockWeeks ?? 0) &&
    (order.pricing ?? firm.policy.pricing ?? 'auto') === (firm.policy.pricing ?? 'auto') &&
    (order.price ?? firm.policy.price) === firm.policy.price &&
    (order.sourcing ?? firm.policy.sourcing ?? 'balanced') === (firm.policy.sourcing ?? 'balanced') &&
    JSON.stringify(order.suppliers ?? firm.policy.suppliers ?? {}) === JSON.stringify(firm.policy.suppliers ?? {})
  ) {
    return `${name}: ta polityka już obowiązuje.`;
  }
  return undefined;
}

/**
 * Capital market: no limit on the number of orders. Every purchase reserves cash
 * at its limit and every sale reserves shares, including offers still standing;
 * nothing can be promised twice and unsettled sales fund nothing.
 */
function checkMarketOrders(context: OrderContext, investorId: InvestorId, orders: Order[]): OrderCheck {
  const balance = getBalance(context.balanceVersion);
  const rules = balance.exchange!;
  const quotes = context.valuationHistory[context.valuationHistory.length - 1];
  const cash = context.accounts[investorId] ?? 0;
  const errors: string[] = [];
  const previews: OrderPreview[] = [];
  const standing = context.market?.offers ?? [];
  const reservedShares: Record<string, number> = {};
  let reservedCash = 0;
  const reserve = (firmId: FirmId, side: 'buy' | 'sell', shares: number, price: Cents) => {
    if (side === 'buy') reservedCash += shares * price;
    else reservedShares[firmId] = (reservedShares[firmId] ?? 0) + shares;
  };
  // Offers made earlier and still open keep their reservation.
  for (const offer of standing) {
    if (offer.from === investorId) reserve(offer.firmId, offer.side, offer.shares, offer.price);
  }
  if (orders.length > balance.rules.actionsPerTurn) {
    errors.push(`Można złożyć najwyżej ${balance.rules.actionsPerTurn} zleceń w tygodniu.`);
  }
  const seen = new Set<string>();
  const once = (key: string, message: string) => {
    if (seen.has(key)) {
      errors.push(message);
      return false;
    }
    seen.add(key);
    return true;
  };
  const wholeShares = (n: number) => Number.isInteger(n) && n >= 1 && n <= balance.market.sharesPerFirm;
  const inBand = (price: Cents, firmId: FirmId, [low, high]: [number, number]) => {
    const value = Math.max(100, quotes[firmId].price);
    return Number.isSafeInteger(price) && price >= Math.floor(low * value) && price <= Math.ceil(high * value);
  };

  for (const order of orders) {
    const name = worldOf(balance).firms.find((f) => f.id === order.firmId)?.name;
    if (!name) {
      errors.push('Nieznana spółka.');
      continue;
    }
    let amount = 0;
    if (order.type === 'policy') {
      if (!once(`policy:${order.firmId}`, `${name}: jeden zestaw poleceń zarządu na tydzień.`)) continue;
      const error = policyError(context, investorId, order);
      if (error) errors.push(error);
    } else if (order.type === 'project' || order.type === 'project-control') {
      if (!once(`project:${order.firmId}`, `${name}: jedno polecenie inwestycyjne na tydzień.`)) continue;
      const error = projectError(context, investorId, order);
      if (error) errors.push(error);
    } else if (order.type === 'buy' || order.type === 'sell') {
      if (!once(`trade:${order.firmId}`, `${name}: jedno zlecenie giełdowe na spółkę w tygodniu (kupno albo sprzedaż).`)) continue;
      if (!wholeShares(order.shares)) errors.push(`${name}: liczba udziałów musi być liczbą całkowitą od 1 do ${balance.market.sharesPerFirm}.`);
      else if (order.limit === undefined || !inBand(order.limit, order.firmId, rules.limitBand)) {
        errors.push(`${name}: limit ceny musi mieścić się między ${rules.limitBand[0] * 100}% a ${rules.limitBand[1] * 100}% wyceny.`);
      } else {
        amount = order.shares * order.limit;
        reserve(order.firmId, order.type, order.shares, order.limit);
      }
    } else if (order.type === 'offer') {
      if (!once(`offer:${order.firmId}:${order.counterparty}`, `${name}: jedna oferta na kontrahenta i spółkę w tygodniu.`)) continue;
      if (order.counterparty === investorId) errors.push(`${name}: nie można handlować z samym sobą.`);
      else if (
        !(order.counterparty === 'marketFund' && balance.corp) &&
        !(worldOf(balance).investorIds as readonly string[]).includes(order.counterparty)
      ) {
        errors.push(`${name}: nieznany kontrahent.`);
      }
      else if (!wholeShares(order.shares)) errors.push(`${name}: niepoprawna liczba udziałów.`);
      else if (!inBand(order.price, order.firmId, rules.offerBand)) errors.push(`${name}: cena oferty poza dopuszczalnym zakresem.`);
      else {
        amount = order.shares * order.price;
        reserve(order.firmId, order.side, order.shares, order.price);
      }
    } else {
      if (!once(`reply:${order.offerId}`, `${name}: na ofertę można odpowiedzieć raz.`)) continue;
      const offer = standing.find((o) => o.id === order.offerId && o.to === investorId && o.firmId === order.firmId);
      if (!offer) errors.push(`${name}: ta oferta nie jest już aktualna.`);
      else if (order.accept) {
        amount = offer.shares * offer.price;
        // Accepting means taking the other side of the author's wish.
        reserve(order.firmId, offer.side === 'buy' ? 'sell' : 'buy', offer.shares, offer.price);
      }
    }
    previews.push({ order, amount });
  }
  for (const [firmId, shares] of Object.entries(reservedShares)) {
    const owned = context.shares[firmId][investorId] ?? 0;
    if (shares > owned) errors.push(`${firmConfig(firmId).name}: zlecenia i oferty obejmują ${shares} udziałów, a posiadasz ${owned}.`);
  }
  if (reservedCash > cash) {
    errors.push('Brakuje gotówki: zlecenia i oferty kupna rezerwują więcej niż masz na początku tygodnia.');
  }
  return { ok: errors.length === 0, errors, previews, cashAfter: cash - reservedCash };
}

export function checkOrders(context: OrderContext, investorId: InvestorId, orders: Order[]): OrderCheck {
  if (getBalance(context.balanceVersion).exchange) return checkMarketOrders(context, investorId, orders);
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
    const name = worldOf(balance).firms.find((f) => f.id === order.firmId)?.name;
    if (!name) {
      errors.push('Nieznana spółka.');
      continue;
    }
    if (order.type !== 'buy' && order.type !== 'sell' && order.type !== 'policy') {
      errors.push(`${name}: to działanie nie jest dostępne w tej karierze.`);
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
      const error = policyError(context, investorId, order);
      if (error) errors.push(error);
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
