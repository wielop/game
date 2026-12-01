/**
 * One validation path for humans and AI. Orders reserve cash and shares against
 * the opening position of the week.
 */
import { planVenture, ventureId } from './ventures';
import { controlNeeded, sharesOf } from './shares';
import { PRICING_POLICIES, SOURCING_POLICIES } from './competition';
import { balanceOf } from './config/versions';
import { openProject, PROJECT_TYPES, quoteProject } from './corp/projects';
import { firmConfig, worldOf } from './config/world';
import { buyCost, sellProceeds } from './exchange';
import { isInstitution } from './institutions';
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
  type Tender,
  type Venture,
  type Offering,
  type BySector,
  type GameState,
  type FinanceState,
  type ContractState,
  type DebtState,
} from './types';
import { checkContractOrder, isContractOrder } from './contracts/orders';
import { checkFinanceOrder, isFinanceOrder } from './finance/orders';
import { checkDebtOrder, isDebtOrder } from './debt/orders';
import { pledged } from './finance/books';
import type { FirmDef } from './config/worldTypes';

export interface OrderContext {
  balanceVersion: string;
  accounts: Record<AccountId, Cents>;
  shares: Record<FirmId, Record<AccountId, number>>;
  firms: Record<FirmId, Pick<FirmState, 'id' | 'controller' | 'policy' | 'corp' | 'condition' | 'issued' | 'listed'>>;
  turn: number;
  valuationHistory: Record<FirmId, Valuation>[];
  tenders?: Tender[];
  market?: MarketState;
  ventures?: Venture[];
  offerings?: Offering[];
  /** Weeks of operating history per company. */
  reportWeeks?: Partial<Record<FirmId, number>>;
  companies?: FirmDef[];
  /** FIN-01: loans, savings and applications. */
  finance?: FinanceState;
  /** FIN-05: supply contracts and offers. */
  contracts?: ContractState;
  /** FIN-07: offers for claims. */
  debt?: DebtState;
  prices: BySector<Cents>;
  sectorReports: GameState['sectorReports'];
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
  const balance = balanceOf(context);
  const name = firmConfig(order.firmId).name;
  const firm = context.firms[order.firmId];
  if (!balance.corp) return `${name}: inwestycje działają tylko w nowszej karierze.`;
  if (firm.controller !== investorId) {
    return `${name}: inwestycjami kieruje tylko właściciel co najmniej ${controlNeeded(balance, firm)} udziałów.`;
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
  const balance = balanceOf(context);
  const name = firmConfig(order.firmId).name;
  const firm = context.firms[order.firmId];
  if (firm.controller !== investorId) {
    return `${name}: zarządzać może tylko właściciel co najmniej ${controlNeeded(balance, firm)} udziałów.`;
  }
  if (order.manual !== undefined && !balance.ventures) return `${name}: niedozwolone ustawienie zarządu.`;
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
    JSON.stringify(order.suppliers ?? firm.policy.suppliers ?? {}) === JSON.stringify(firm.policy.suppliers ?? {}) &&
    JSON.stringify(order.manual ?? firm.policy.manual ?? {}) === JSON.stringify(firm.policy.manual ?? {})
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
/** Operating weeks, read from the companies when the context carries them. */
const weeksOf = (context: OrderContext): Partial<Record<FirmId, number>> =>
  Object.fromEntries(Object.entries(context.firms as Record<FirmId, { reports?: unknown[] }>).map(([id, f]) => [id, f.reports?.length ?? 0]));

function offeringError(context: OrderContext, investorId: InvestorId, order: Extract<Order, { type: 'offering' }>): string | undefined {
  const balance = balanceOf(context);
  const name = firmConfig(order.firmId).name;
  if (!balance.ventures) return `${name}: emisje działają tylko w nowszej karierze.`;
  const rules = balance.ventures.offering;
  const firm = context.firms[order.firmId];
  if (!(order.listing ? mayList(context.shares[order.firmId], firm.controller, investorId) : firm.controller === investorId)) {
    return `${name}: ${order.listing ? 'debiut ogłasza właściciel kontrolujący, a bez niego największy udziałowiec' : 'emisję ogłasza tylko właściciel kontrolujący spółkę'}.`;
  }
  if (context.offerings?.some((o) => o.status === 'open' && o.firmId === order.firmId)) return `${name}: trwa już emisja tej spółki.`;
  const issued = sharesOf(balance, firm);
  const owned = context.shares[order.firmId][investorId] ?? 0;
  const { newShares, secondaryShares } = order;
  const total = newShares + secondaryShares;
  if (![newShares, secondaryShares].every((n) => Number.isInteger(n) && n >= 0) || total < 1) return `${name}: podaj liczbę oferowanych udziałów.`;
  if (newShares > Math.round(issued * rules.maxNewShares)) return `${name}: można wyemitować najwyżej ${Math.round(issued * rules.maxNewShares)} nowych udziałów.`;
  if (secondaryShares > owned) return `${name}: posiadasz tylko ${owned} udziałów.`;
  const isPrivate = firm.listed === false;
  if (!isPrivate && secondaryShares > 0) return `${name}: istniejące udziały spółki giełdowej sprzedajesz na rynku, nie w emisji.`;
  if (order.listing) {
    if (!isPrivate) return `${name}: spółka jest już notowana.`;
    const weeks = context.reportWeeks?.[order.firmId] ?? 0;
    if (weeks < rules.listingWeeks) return `${name}: debiut wymaga ${rules.listingWeeks} tygodni działalności (jest ${weeks}).`;
    if (total < Math.ceil(rules.listingFloat * (issued + newShares))) return `${name}: w ofercie publicznej musi być co najmniej ${Math.ceil(rules.listingFloat * (issued + newShares))} udziałów.`;
  }
  const value = context.valuationHistory[context.valuationHistory.length - 1][order.firmId].price;
  const [low, high] = order.listing ? rules.listingBand : rules.issueBand;
  if (!Number.isSafeInteger(order.price) || value <= 0 || order.price < Math.floor(low * value) || order.price > Math.ceil(high * value)) {
    return `${name}: cena musi mieścić się między ${Math.round(low * 100)}% a ${Math.round(high * 100)}% wyceny udziału.`;
  }
  if (!Number.isInteger(order.minShares) || order.minShares < 1 || order.minShares > total) return `${name}: minimum musi mieścić się między 1 a ${total}.`;
  return undefined;
}

/** Who may take a private company public: its controller, or else its largest investor. */
export function mayList(book: Record<AccountId, number>, controller: InvestorId | null, investorId: InvestorId): boolean {
  if (controller) return controller === investorId;
  const mine = book[investorId] ?? 0;
  return mine >= 10 && Object.entries(book).every(([id, n]) => isInstitution(id) || n <= mine);
}

type VentureOrder = Extract<Order, { type: 'found' | 'join' | 'venture' }>;

function ventureError(context: OrderContext, investorId: InvestorId, order: VentureOrder, all: Order[]): { error?: string; cost: Cents } {
  const balance = balanceOf(context);
  const rules = balance.ventures;
  const no = (error: string) => ({ error, cost: 0 });
  if (!rules) return no('Nowe spółki można zakładać tylko w nowszej karierze.');
  const ventures = context.ventures ?? [];
  if (order.type === 'found') {
    const name = order.name.trim();
    if (name.length < 3 || name.length > 30) return no('Nazwa spółki musi mieć od 3 do 30 znaków.');
    const taken = [...worldOf(balance).firms.map((f) => f.name), ...ventures.filter((v) => v.status !== 'abandoned').map((v) => v.def.name)];
    if (taken.some((t) => t.toLowerCase() === name.toLowerCase())) return no(`Nazwa „${name}” jest już zajęta.`);
    if (!worldOf(balance).sectorIds.includes(order.sector) || !rules.sizes[order.size] || !rules.plans[order.plan]) return no('Niepoprawny plan przedsięwzięcia.');
    if (!MANDATES.has(order.mandate)) return no('Niepoprawna strategia zarządu.');
    if (order.firmId !== ventureId(context.turn, investorId, order.sector, name, order.size, order.plan)) return no('Niepoprawny identyfikator przedsięwzięcia.');
    const open = ventures.filter((v) => v.status === 'raising' || v.status === 'building');
    if (all.filter((o) => o.type === 'found').length + open.filter((v) => v.founder === investorId).length > rules.limits.perFounder) {
      return no(`Można prowadzić najwyżej ${rules.limits.perFounder} przedsięwzięcia naraz.`);
    }
    if (open.length + (context.companies?.length ?? 0) >= rules.limits.companies) {
      return no(`Limit techniczny tej wersji gry: ${rules.limits.companies} nowych spółek.`);
    }
    if (!Number.isInteger(order.shares) || order.shares < rules.founderShares || order.shares > 100) return no(`Założyciel obejmuje od ${rules.founderShares} do 100 udziałów.`);
    if (!Number.isInteger(order.minShares) || order.minShares < Math.max(rules.minShares, order.shares) || order.minShares > 100) {
      return no(`Minimum rundy musi wynosić od ${Math.max(rules.minShares, order.shares)} do 100 udziałów.`);
    }
    const price = planVenture(balance, context, order.sector, order.size, order.plan).sharePrice;
    return { cost: order.shares * price };
  }
  const venture = ventures.find((v) => v.id === order.firmId);
  if (order.type === 'join') {
    if (!venture || venture.status !== 'raising' || venture.created >= context.turn || venture.founder === investorId) return no('Ta runda założycielska nie jest dla Ciebie otwarta.');
    if (!Number.isInteger(order.shares) || order.shares < 1 || order.shares > 100 - venture.founderShares) return no(`${venture.def.name}: można objąć od 1 do ${100 - venture.founderShares} udziałów.`);
    return { cost: order.shares * venture.sharePrice };
  }
  if (!venture || venture.status !== 'building') return no('To przedsięwzięcie nie jest w budowie.');
  const book = context.shares[venture.id] ?? {};
  const controls = (book[investorId] ?? 0) * 2 > venture.issued;
  const founderLeads = venture.founder === investorId && !Object.values(book).some((n) => n * 2 > venture.issued);
  if (!controls && !founderLeads) return no(`${venture.def.name}: budową kieruje większościowy udziałowiec, a bez niego założyciel.`);
  if (order.action === 'fund') {
    if (!Number.isInteger(order.shares) || order.shares! < 1 || order.shares! > 100) return no(`${venture.def.name}: dopłata to od 1 do 100 nowych udziałów.`);
    return { cost: order.shares! * venture.sharePrice };
  }
  return ['cancel', 'pause', 'resume'].includes(order.action) ? { cost: 0 } : no('Nieznane polecenie.');
}

function tenderError(context: OrderContext, investorId: InvestorId, order: Extract<Order, { type: 'tender' }>): string | undefined {
  const balance = balanceOf(context);
  const name = firmConfig(order.firmId).name;
  if (!balance.ventures) return `${name}: wezwania działają tylko w nowszej karierze.`;
  const firm = context.firms[order.firmId];
  const owned = context.shares[order.firmId][investorId] ?? 0;
  const free = sharesOf(balance, firm) - owned;
  const value = context.valuationHistory[context.valuationHistory.length - 1][order.firmId].price;
  const [low, high] = balance.ventures.tenderBand;
  if (!Number.isSafeInteger(order.price) || order.price < Math.floor(low * value) || order.price > Math.ceil(high * value) || order.price <= 0) {
    return `${name}: cena wezwania musi mieścić się między ${Math.round(low * 100)}% a ${Math.round(high * 100)}% wyceny.`;
  }
  if (!Number.isInteger(order.shares) || order.shares < 1 || order.shares > free) return `${name}: można skupić od 1 do ${free} udziałów.`;
  if (!Number.isInteger(order.minShares) || order.minShares < 1 || order.minShares > order.shares) return `${name}: minimum musi mieścić się między 1 a liczbą skupowanych udziałów.`;
  if (order.requireControl && owned + order.shares < controlNeeded(balance, firm)) return `${name}: nawet pełne wezwanie nie dałoby kontroli (potrzeba ${controlNeeded(balance, firm)} udziałów).`;
  if (context.tenders?.some((t) => t.status === 'open' && t.firmId === order.firmId && t.bidder === investorId)) return `${name}: masz już otwarte wezwanie na tę spółkę.`;
  return undefined;
}

function checkMarketOrders(context: OrderContext, investorId: InvestorId, orders: Order[]): OrderCheck {
  const balance = balanceOf(context);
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
  // Shares offered in an open offering stay promised to it.
  for (const offering of context.offerings ?? []) {
    if (offering.status === 'open' && offering.by === investorId && offering.secondaryShares > 0) {
      reservedShares[offering.firmId] = (reservedShares[offering.firmId] ?? 0) + offering.secondaryShares;
    }
  }
  // FIN-01: pledged shares cannot be promised to anyone, and open loan offers keep their money.
  for (const firm of worldOf(balance).firms) {
    const held = pledged(context, investorId, firm.id);
    if (held > 0) reservedShares[firm.id] = (reservedShares[firm.id] ?? 0) + held;
  }
  for (const offer of context.finance?.offers ?? []) {
    if (offer.status === 'offered' && offer.lender === investorId) reservedCash += offer.amount;
  }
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
  const wholeShares = (n: number, firmId: FirmId) => Number.isInteger(n) && n >= 1 && n <= sharesOf(balance, context.firms[firmId]);
  const inBand = (price: Cents, firmId: FirmId, [low, high]: [number, number]) => {
    const value = Math.max(100, quotes[firmId].price);
    return Number.isSafeInteger(price) && price >= Math.floor(low * value) && price <= Math.ceil(high * value);
  };

  for (const order of orders) {
    if (isFinanceOrder(order)) {
      const checked = checkFinanceOrder(context, investorId, order);
      if (!once(checked.key, 'To polecenie finansowe jest już w zleceniach.')) continue;
      if (checked.error) errors.push(checked.error);
      else {
        reservedCash += checked.cash;
        for (const p of checked.pledges) reserve(p.firmId, 'sell', p.shares, 0);
      }
      previews.push({ order, amount: checked.cash });
      continue;
    }
    if (isDebtOrder(order)) {
      const checked = checkDebtOrder(context, investorId, order);
      if (!once(checked.key, 'To polecenie w sprawie wierzytelności jest już w zleceniach.')) continue;
      if (checked.error) errors.push(checked.error);
      else reservedCash += checked.cash;
      previews.push({ order, amount: checked.cash });
      continue;
    }
    if (isContractOrder(order)) {
      const checked = checkContractOrder(context, investorId, order);
      if (!once(checked.key, 'To polecenie w sprawie kontraktu jest już w zleceniach.')) continue;
      if (checked.error) errors.push(checked.error);
      previews.push({ order, amount: 0 });
      continue;
    }
    if (order.type === 'found' || order.type === 'join' || order.type === 'venture') {
      if (!once(`venture:${order.firmId}`, 'Jedno polecenie na przedsięwzięcie w tygodniu.')) continue;
      const checked = ventureError(context, investorId, order, orders);
      if (checked.error) errors.push(checked.error);
      else reservedCash += checked.cost;
      previews.push({ order, amount: checked.cost });
      continue;
    }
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
      if (context.firms[order.firmId].listed === false) {
        errors.push(`${name}: spółka niepubliczna — udziały kupisz tylko ofertą pakietową lub wezwaniem.`);
        continue;
      }
      if (!wholeShares(order.shares, order.firmId)) errors.push(`${name}: liczba udziałów musi być liczbą całkowitą od 1 do ${sharesOf(balance, context.firms[order.firmId])}.`);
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
        !(order.counterparty === 'savingsFund' && balance.savings) &&
        !(worldOf(balance).investorIds as readonly string[]).includes(order.counterparty)
      ) {
        errors.push(`${name}: nieznany kontrahent.`);
      }
      else if (!wholeShares(order.shares, order.firmId)) errors.push(`${name}: niepoprawna liczba udziałów.`);
      else if (!inBand(order.price, order.firmId, rules.offerBand)) errors.push(`${name}: cena oferty poza dopuszczalnym zakresem.`);
      else {
        amount = order.shares * order.price;
        reserve(order.firmId, order.side, order.shares, order.price);
      }
    } else if (order.type === 'offering') {
      if (!once(`offering:${order.firmId}`, `${name}: jedna emisja na spółkę w tygodniu.`)) continue;
      const error = offeringError({ ...context, reportWeeks: context.reportWeeks ?? weeksOf(context) }, investorId, order);
      if (error) errors.push(error);
      // Shares of the seller are promised to the offering.
      else if (order.secondaryShares > 0) reserve(order.firmId, 'sell', order.secondaryShares, order.price);
    } else if (order.type === 'subscribe') {
      if (!once(`subscribe:${order.offeringId}`, `${name}: jeden zapis na emisję.`)) continue;
      const offering = context.offerings?.find((o) => o.id === order.offeringId && o.firmId === order.firmId && o.status === 'open');
      if (!offering || offering.made >= context.turn) errors.push(`${name}: ta emisja nie przyjmuje zapisów.`);
      else if (!Number.isInteger(order.shares) || order.shares < 1 || order.shares > offering.newShares + offering.secondaryShares) {
        errors.push(`${name}: można zapisać się na 1 do ${offering.newShares + offering.secondaryShares} udziałów.`);
      } else {
        amount = order.shares * offering.price;
        reservedCash += amount;
      }
    } else if (order.type === 'tender') {
      if (!once(`tender:${order.firmId}`, `${name}: jedno wezwanie na spółkę w tygodniu.`)) continue;
      const error = tenderError(context, investorId, order);
      if (error) errors.push(error);
      else {
        amount = order.shares * order.price;
        reservedCash += amount;
      }
    } else if (order.type === 'tender-reply') {
      if (!once(`tender-reply:${order.tenderId}`, `${name}: na wezwanie można odpowiedzieć raz.`)) continue;
      const tender = context.tenders?.find((t) => t.id === order.tenderId && t.firmId === order.firmId && t.status === 'open');
      if (!tender || tender.made >= context.turn || tender.bidder === investorId || (tender.holders && !tender.holders.includes(investorId))) {
        errors.push(`${name}: to wezwanie nie jest do Ciebie skierowane lub już wygasło.`);
      } else if (!wholeShares(order.shares, order.firmId)) errors.push(`${name}: niepoprawna liczba udziałów.`);
      else reserve(order.firmId, 'sell', order.shares, tender.price);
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
  if (balanceOf(context).exchange) return checkMarketOrders(context, investorId, orders);
  const errors: string[] = [];
  const previews: OrderPreview[] = [];
  const cash = context.accounts[investorId] ?? 0;
  const balance = balanceOf(context);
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
