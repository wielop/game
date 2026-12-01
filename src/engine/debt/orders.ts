/** FIN-07: validation of orders about claims, the same for the player and the computer. */
import { balanceOf } from '../config/versions';
import type { CreditContext } from '../finance/credit';
import type { OrderContext } from '../orders';
import type { Cents, InvestorId, Order } from '../types';
import { receivableOf } from './books';
import { buyerError, factorQuote, ownsClaim, priceRange, tradable } from './rules';

export type DebtOrder = Extract<Order, { type: 'debt-sell' | 'debt-withdraw' | 'debt-buy' | 'debt-bid' | 'debt-answer' | 'debt-factor' | 'debt-delegate' }>;

const TYPES = new Set(['debt-sell', 'debt-withdraw', 'debt-buy', 'debt-bid', 'debt-answer', 'debt-factor', 'debt-delegate']);
export const isDebtOrder = (order: Order): order is DebtOrder => TYPES.has(order.type);

export const debtKey = (order: DebtOrder): string =>
  order.type === 'debt-sell' || order.type === 'debt-factor' ? `debt-sell:${order.receivableId}`
  : order.type === 'debt-withdraw' ? `debt-withdraw:${order.offerId}`
  : order.type === 'debt-buy' ? `debt-buy:${order.listingId}`
  : order.type === 'debt-bid' ? `debt-bid:${order.receivableId}`
  : order.type === 'debt-answer' ? `debt-answer:${order.bidId}`
  : `debt-delegate:${order.firmId}`;

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;

export function checkDebtOrder(context: OrderContext, investorId: InvestorId, order: DebtOrder): { key: string; error?: string; cash: Cents } {
  const balance = balanceOf(context);
  const book = context.debt;
  const key = debtKey(order);
  const no = (error: string) => ({ key, error, cash: 0 });
  const ok = (cash: Cents = 0) => ({ key, cash });
  if (!balance.debt || !book) return no('Handel wierzytelnościami działa tylko w nowszej karierze.');
  const view = context as unknown as CreditContext;
  if (order.type === 'debt-delegate') {
    return context.firms[order.firmId]?.controller === investorId ? ok() : no('O należnościach spółki decyduje ten, kto ją kontroluje.');
  }
  if (order.type === 'debt-withdraw') {
    const listing = book.listings.find((l) => l.id === order.offerId && l.status === 'open');
    const r = listing && receivableOf(view, listing.receivableId);
    if (r && ownsClaim(view, investorId, r)) return ok();
    return book.bids.some((b) => b.id === order.offerId && b.status === 'open' && b.bidder === investorId) ? ok() : no('Tej oferty nie można wycofać.');
  }
  if (order.type === 'debt-answer') {
    const bid = book.bids.find((b) => b.id === order.bidId && b.status === 'open');
    const r = bid && receivableOf(view, bid.receivableId);
    if (!bid || !r || bid.made >= context.turn) return no('Na tę ofertę nie można teraz odpowiedzieć.');
    if (!ownsClaim(view, investorId, r)) return no('Na ofertę odpowiada właściciel wierzytelności.');
    if (order.answer === 'reject') return ok();
    const range = priceRange(balance, view, r);
    if (order.answer === 'counter') {
      return order.price !== undefined && Number.isSafeInteger(order.price) && order.price >= range.low && order.price <= range.high
        ? ok() : no(`Kontroferta musi mieścić się między ${money(range.low)} a ${money(range.high)}.`);
    }
    if (bid.price < range.low) return no(`Spółka nie może sprzedać poniżej ${money(range.low)} (ochrona udziałowców).`);
    const blocked = buyerError(balance, view, r, bid.bidder);
    return blocked ? no(blocked) : ok();
  }
  if (order.type === 'debt-buy') {
    const listing = book.listings.find((l) => l.id === order.listingId && l.status === 'open');
    const r = listing && receivableOf(view, listing.receivableId);
    if (!listing || !r || listing.made >= context.turn) return no('Ta oferta sprzedaży nie jest teraz dostępna.');
    if (listing.to && listing.to !== investorId) return no('Ta oferta jest skierowana do kogo innego.');
    const blocked = buyerError(balance, view, r, investorId);
    return blocked ? no(blocked) : ok(listing.price);
  }
  const r = receivableOf(view, order.receivableId);
  const early = tradable(r, context.turn);
  if (early) return no(early);
  if (order.type === 'debt-bid') {
    const blocked = buyerError(balance, view, r!, investorId);
    if (blocked) return no(blocked);
    const high = Math.round(r!.owed * balance.debt.maxPremium);
    return Number.isSafeInteger(order.price) && order.price > 0 && order.price <= high ? ok(order.price) : no(`Oferta musi wynosić od 1 $ do ${money(high)}.`);
  }
  if (!ownsClaim(view, investorId, r!)) return no('Sprzedaje tylko właściciel wierzytelności.');
  if (order.type === 'debt-factor') {
    const quote = factorQuote(balance, view, r!, order.bank);
    return 'reason' in quote ? no(quote.reason) : ok();
  }
  const range = priceRange(balance, view, r!);
  return Number.isSafeInteger(order.price) && order.price >= range.low && order.price <= range.high
    ? ok() : no(`Cena musi mieścić się między ${money(range.low)} a ${money(range.high)}.`);
}
