/** FIN-05: whether proposed terms are allowed, the same for the player and every board. */
import type { Balance } from '../config/balance';
import { worldOf } from '../config/world';
import { profile } from '../corp/profile';
import { creditRefusal, tradeLimit } from '../debt/books';
import { exposureOf } from '../debt/exposure';
import { toQty, valueOf } from '../resources';
import type { AccountId, BySector, Cents, ContractState, ContractTerms, FirmId, GameState } from '../types';
import { committedOf, contractsOf, isRunning, plannedCapacity, priceAt, related, weeklyNeed } from './books';

export interface TermsContext {
  accounts: Record<AccountId, Cents>;
  shares: GameState['shares'];
  firms: GameState['firms'];
  prices: BySector<Cents>;
  turn: number;
  contracts?: ContractState;
  finance?: GameState['finance'];
}

export const contractValue = (terms: ContractTerms, prices: BySector<Cents>): Cents =>
  valueOf(terms.weekly * terms.weeks, priceAt(terms, prices));

export const prepaymentOf = (terms: ContractTerms, prices: BySector<Cents>): Cents =>
  Math.round(terms.prepay * contractValue(terms, prices));

const within = (v: number, low: number, high: number) => Number.isFinite(v) && v >= low - 1e-9 && v <= high + 1e-9;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;

/**
 * The first reason against the terms, or undefined. `amends` is the contract being
 * renegotiated; `held` is money already set aside for this offer.
 */
export function termsError(
  balance: Balance,
  context: TermsContext,
  seller: FirmId,
  buyer: FirmId,
  terms: ContractTerms,
  options: { amends?: string; held?: Cents; offerId?: string } = {},
): string | undefined {
  const rules = balance.contracts;
  const book = context.contracts;
  if (!rules || !book) return 'Kontrakty działają tylko w nowszej karierze.';
  const s = context.firms[seller];
  const b = context.firms[buyer];
  if (!s || !b || seller === buyer) return 'Kontrakt zawierają dwie różne działające spółki.';
  const world = worldOf(balance);
  const name = (id: FirmId) => world.firm(id).name;
  const old = options.amends ? book.contracts.find((c) => c.id === options.amends) : undefined;
  if (options.amends) {
    if (!old || !isRunning(old) || old.seller !== seller || old.buyer !== buyer) return 'Tego kontraktu nie można już zmienić.';
    // Zero weeks: both sides end the contract without penalty.
    if (terms.weeks === 0) return undefined;
    if (terms.product !== old.product) return 'Zmiana towaru wymaga nowego kontraktu.';
    if (terms.prepay !== 0) return 'Nowa przedpłata wymaga nowego kontraktu.';
  }
  if (profile(balance, s).sector !== terms.product) return `${name(seller)} nie wytwarza tego towaru.`;
  const need = weeklyNeed(balance, b, terms.product);
  if (need.production + need.projects === 0) return `${name(buyer)} nie zużywa tego towaru ani nie zamawia go do inwestycji.`;
  if (!Number.isSafeInteger(terms.weekly) || terms.weekly < toQty(0.1)) return 'Podaj ilość tygodniową (co najmniej 0,1 jedn.).';
  if (options.amends ? !(Number.isInteger(terms.weeks) && terms.weeks >= 1 && terms.weeks <= Math.max(...rules.terms)) : !rules.terms.includes(terms.weeks)) {
    return `Dostępne okresy: ${rules.terms.join(', ')} tygodni.`;
  }
  if (!Number.isInteger(terms.delay) || terms.delay < 1 || terms.delay > rules.maxDelay) return `Pierwsza dostawa za 1–${rules.maxDelay} tygodnie.`;
  const limit = Math.ceil((need.production + need.projects) * 1.2);
  const bought = contractsOf(book, buyer)
    .filter((c) => c.buyer === buyer && c.product === terms.product && isRunning(c) && c.id !== options.amends)
    .reduce((a, c) => a + c.weekly, 0);
  if (terms.weekly + bought > limit) return `${name(buyer)}: kontrakty przekroczyłyby potrzeby (najwyżej ${Math.max(0, limit - bought) / toQty(1)} jedn. tygodniowo).`;
  const capacity = plannedCapacity(balance, s);
  const committed = committedOf(book, seller, context.turn, options.amends, false, options.offerId);
  if (terms.weekly + committed > capacity * rules.maxCommitted) {
    return `${name(seller)}: za mało wolnych mocy — można zakontraktować jeszcze ${Math.max(0, Math.floor(capacity * rules.maxCommitted - committed)) / toQty(1)} jedn.`;
  }
  if (terms.reserved && terms.weekly + committedOf(book, seller, context.turn, options.amends, true, options.offerId) > capacity * rules.maxReserved) {
    return `${name(seller)}: zarezerwować można najwyżej ${pct(rules.maxReserved)} mocy.`;
  }
  const open = (id: FirmId) => contractsOf(book, id).filter((c) => isRunning(c) && c.id !== options.amends).length;
  if (!options.amends && (open(seller) >= rules.maxPerFirm || open(buyer) >= rules.maxPerFirm)) {
    return `Spółka może być stroną najwyżej ${rules.maxPerFirm} kontraktów naraz.`;
  }
  const reference = context.prices[terms.product];
  const kin = related(balance, context, seller, buyer);
  if (terms.pricing.type === 'fixed') {
    if (kin) return 'Spółki powiązane właścicielsko rozliczają się wyłącznie po cenie indeksowanej do rynku.';
    const [low, high] = rules.priceBand;
    if (!Number.isSafeInteger(terms.pricing.price) || !within(terms.pricing.price, Math.floor(reference * low), Math.ceil(reference * high))) {
      return `Cena stała musi mieścić się między ${pct(low)} a ${pct(high)} ceny referencyjnej.`;
    }
  } else {
    const [low, high] = kin ? rules.relatedBand : rules.indexBand;
    if (!within(terms.pricing.multiplier, low, high)) return `Mnożnik ceny referencyjnej: od ${pct(low)} do ${pct(high)}${kin ? ' (spółki powiązane)' : ''}.`;
  }
  if (!within(terms.prepay, 0, rules.maxPrepay)) return `Przedpłata najwyżej ${pct(rules.maxPrepay)} wartości.`;
  if (!within(terms.idleFee, 0, rules.maxIdleFee)) return `Opłata za nieodebraną ilość najwyżej ${pct(rules.maxIdleFee)}.`;
  if (kin) {
    if (terms.prepay || terms.penalty || terms.idleFee) return 'Między spółkami powiązanymi nie ma przedpłat, kar ani opłat — chroni to pozostałych udziałowców.';
  } else {
    if (!within(terms.penalty, 0.05, rules.maxPenalty)) return `Kara umowna od 5% do ${pct(rules.maxPenalty)} wartości niewykonanej.`;
    // Exclusivity is never free: the seller is paid for holding capacity.
    if (terms.reserved && (terms.idleFee < 0.1 || (priceAt(terms, context.prices) < reference && terms.prepay < 0.1))) {
      return 'Rezerwacja mocy wymaga opłaty co najmniej 10% za nieodebraną ilość oraz ceny nie niższej niż rynkowa albo przedpłaty od 10%.';
    }
  }
  if (terms.credit) {
    const credit = balance.debt;
    if (!credit) return 'Odroczone płatności działają tylko w nowszej karierze.';
    if (!credit.creditTerms.includes(terms.credit)) return `Termin płatności: od razu albo za ${credit.creditTerms.join(', ')} tygodnie.`;
    if (terms.prepay) return 'Przedpłata i odroczona płatność wykluczają się.';
    if (kin) return 'Spółki powiązane właścicielsko płacą przy dostawie — dług między nimi przenosiłby majątek.';
    const refusal = creditRefusal(context as Parameters<typeof creditRefusal>[0], buyer);
    if (refusal) return `Kredyt kupiecki niedostępny: ${refusal}.`;
    const added = valueOf(terms.weekly * Math.min(terms.credit, terms.weeks), priceAt(terms, context.prices));
    for (const [firm, side, role] of [[b, 'buyer', 'debtor'], [s, 'seller', 'creditor']] as const) {
      const limit = tradeLimit(balance, firm, side);
      const used = exposureOf(book, firm.id, role, context.prices, context.turn, options.amends);
      if (used + added > limit) {
        return `${name(firm.id)}: limit kredytu kupieckiego (${money(limit)}, czyli ${side === 'buyer' ? credit.buyerLimitWeeks : credit.sellerLimitWeeks} tygodnie przychodów) pozwala jeszcze na ${money(Math.max(0, limit - used))}.`;
      }
    }
  }
  const prepayment = prepaymentOf(terms, context.prices) - (options.held ?? 0);
  if (prepayment > context.accounts[buyer]) return `${name(buyer)}: brakuje gotówki na przedpłatę.`;
  return undefined;
}
