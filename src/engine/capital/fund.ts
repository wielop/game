/**
 * The market fund as a limited market maker. Its quotes follow from public data
 * only and are binding for the week: a ladder of asks from the shares it really
 * holds and of bids from the cash it can spare.
 */
import { worldOf } from '../config/world';
import type { Balance } from '../config/balance';

import type { AccountId, Cents, FirmId, GameState, MarketState, StandingOffer, Valuation } from '../types';
import { shareScale } from '../shares';
import { fundAsk } from './tender';
import type { Answer } from './settle';

export interface Quote {
  shares: number;
  price: Cents;
}

export interface FundQuotes {
  /** Cheapest first. */
  asks: Quote[];
  /** Highest first. */
  bids: Quote[];
}

export interface FundContext {
  accounts: Record<AccountId, Cents>;
  shares: Record<FirmId, Record<AccountId, number>>;
  valuationHistory: Record<FirmId, Valuation>[];
  market?: MarketState;
  firms?: GameState['firms'] | Record<FirmId, { id: FirmId; issued?: number }>;
}

/** Shares and cash the fund has promised in standing offers. */
export function fundPromises(state: Pick<FundContext, 'market'>, firmId?: FirmId, holder: AccountId = 'marketFund'): { shares: number; cash: Cents } {
  let shares = 0;
  let cash = 0;
  for (const offer of state.market?.offers ?? []) {
    if (offer.from !== holder) continue;
    if (offer.side === 'buy') cash += offer.shares * offer.price;
    else if (offer.firmId === firmId) shares += offer.shares;
  }
  return { shares, cash };
}

/** What the fund asks per share for a negotiated block of this size: a certain sale. */
export const fundBlockPrice = (value: Cents, shares: number): Cents => Math.round(value * (1.1 + 0.002 * shares));

/**
 * The fund's answer to a negotiated block (CORP-01). It sells only what it holds
 * and buys only from spare cash and room, and wants a better price than on the
 * auction the larger the block is.
 */
export function fundAnswer(balance: Balance, state: FundContext, offer: StandingOffer): Answer {
  // ECO-13B: the savings fund negotiates by the same rules, from its own shares and cash.
  const holder = offer.to === 'savingsFund' && balance.savings ? 'savingsFund' : 'marketFund';
  const savings = holder === 'savingsFund' ? balance.savings! : undefined;
  const rules = savings
    ? { reserve: savings.reserve, maxHolding: savings.invest.maxHolding }
    : balance.exchange!.fund;
  const value = state.valuationHistory[state.valuationHistory.length - 1][offer.firmId].price;
  const held = state.shares[offer.firmId][holder] ?? 0;
  const promised = fundPromises(state, offer.firmId, holder);
  const money = (c: Cents) => `${Math.round(c / 100)} $`;
  if (state.firms && (state.firms[offer.firmId] as { listed?: boolean }).listed === false) {
    return { decision: 'reject', note: 'fundusz nie handluje udziałami spółek niepublicznych.' };
  }
  if (offer.side === 'buy') {
    if (offer.shares > held - promised.shares) return { decision: 'reject', note: `fundusz ma tylko ${held - promised.shares} udziałów.` };
    const wanted = balance.ventures
      ? fundAsk(balance, state, offer.firmId, offer.shares, offer.from, holder)
      : fundBlockPrice(value, offer.shares);
    if (offer.price >= wanted) return { decision: 'accept', note: 'sprzedaje pakiet.' };
    return offer.price >= 0.9 * wanted
      ? { decision: 'counter', price: wanted, note: `Za pakiet tej wielkości chce ${money(wanted)} za udział.` }
      : { decision: 'reject', note: 'cena za niska jak na tak duży pakiet.' };
  }
  const spare = state.accounts[holder] - rules.reserve - promised.cash;
  const scale = shareScale(balance, state.firms?.[offer.firmId]);
  if (held + offer.shares > rules.maxHolding * scale) return { decision: 'reject', note: 'nie ma miejsca na tyle udziałów.' };
  const willing = Math.round(value * (0.92 - 0.001 * offer.shares));
  if (offer.shares * Math.min(offer.price, willing) > spare) return { decision: 'reject', note: 'nie ma wolnej gotówki.' };
  if (offer.price <= willing) return { decision: 'accept', note: 'kupuje pakiet.' };
  return offer.price <= 1.1 * willing
    ? { decision: 'counter', price: willing, note: `Zapłaci najwyżej ${money(willing)} za udział.` }
    : { decision: 'reject', note: 'cena za wysoka.' };
}

export function fundQuotes(balance: Balance, state: FundContext, firmId: FirmId): FundQuotes {
  const rules = balance.exchange!.fund;
  const value = state.valuationHistory[state.valuationHistory.length - 1][firmId].price;
  const result: FundQuotes = { asks: [], bids: [] };
  // The fund quotes only listed companies.
  if (value <= 0 || state.firms?.[firmId] && (state.firms[firmId] as { listed?: boolean }).listed === false) return result;
  const held = state.shares[firmId].marketFund ?? 0;
  const promised = fundPromises(state, firmId);
  let stock = held - promised.shares;
  // Quote sizes are set for companies of 100 shares.
  const scale = shareScale(balance, state.firms?.[firmId]);
  for (const offset of rules.offsets) {
    const shares = Math.min(Math.round(rules.askSize * scale), stock);
    if (shares <= 0) break;
    result.asks.push({ shares, price: Math.round(value * (1 + offset)) });
    stock -= shares;
  }
  // Spare cash is split evenly, so quotes for all companies can be honoured at once.
  let budget = Math.floor(Math.max(0, state.accounts.marketFund - rules.reserve - promised.cash) / worldOf(balance).firms.length);
  let room = Math.max(0, Math.round(rules.maxHolding * scale) - held);
  for (const offset of rules.offsets) {
    const price = Math.round(value * (1 - offset));
    const shares = Math.min(Math.round(rules.bidSize * scale), room, Math.floor(budget / Math.max(1, price)));
    if (shares <= 0) break;
    result.bids.push({ shares, price });
    budget -= shares * price;
    room -= shares;
  }
  return result;
}
