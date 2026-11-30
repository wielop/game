/**
 * WORLD-02: take-over bids. A bid is announced one week with its money set aside,
 * answered by the shareholders and settled the next. Settlement is all or nothing:
 * either the conditions are met and everyone is paid at once, or the money goes back.
 */
import type { Balance } from '../config/balance';
import { firmConfig, INVESTOR_NAMES } from '../config/world';
import { holding, moveShares } from '../exchange';
import { holdersOf, institutionName, isInstitution } from '../institutions';
import { inTurnOrder } from './order';
import { transfer } from '../ledger';
import { rngFor } from '../random';
import { clamp, sum } from '../resources';
import { controlNeeded, sharesOf } from '../shares';
import type { AccountId, Cents, FirmId, GameState, InvestorId, NewsItem, Order, Tender, Valuation } from '../types';

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;
const who = (balance: Balance, id: AccountId) => (isInstitution(id) ? institutionName(balance, id) : INVESTOR_NAMES[id]);


export interface FundSituation {
  accounts: Record<AccountId, Cents>;
  shares: Record<FirmId, Record<AccountId, number>>;
  firms?: GameState['firms'] | Record<FirmId, { id: FirmId; issued?: number }>;
  valuationHistory: Record<FirmId, Valuation>[];
}

/**
 * What the market fund asks above the valuation to part with `shares` of a company:
 * more for a larger slice and for handing over control, less when it needs cash or
 * the company earns less than the typical one.
 */
export function fundPremium(
  balance: Balance,
  state: FundSituation,
  firmId: FirmId,
  shares: number,
  buyer: AccountId,
  /** ECO-13B: which institution is asked. */
  holder: AccountId = 'marketFund',
): number {
  const rules = balance.ventures!.fund;
  const firm = state.firms?.[firmId];
  const values = state.valuationHistory[state.valuationHistory.length - 1];
  const yieldOf = (v: Valuation) => v.normalizedEbitda / Math.max(1, v.equity);
  const yields = Object.values(values).map(yieldOf).sort((a, b) => a - b);
  const better = yieldOf(values[firmId]) - yields[Math.floor(yields.length / 2)];
  const before = state.shares[firmId][buyer] ?? 0;
  const control = controlNeeded(balance, firm);
  const takesControl = before < control && before + shares >= control;
  const needsCash = holder === 'marketFund' && state.accounts.marketFund < 2 * balance.exchange!.fund.reserve;
  return (
    (holder === 'marketFund' ? 0 : balance.savings!.patience) +
    rules.base +
    rules.size * (shares / sharesOf(balance, firm)) +
    (takesControl ? rules.control : 0) -
    (needsCash ? rules.needsCash : 0) +
    clamp(rules.yieldWeight * better, -rules.yieldLimit, rules.yieldLimit)
  );
}

export const fundAsk = (balance: Balance, state: FundSituation, firmId: FirmId, shares: number, buyer: AccountId, holder: AccountId = 'marketFund'): Cents =>
  Math.round(
    state.valuationHistory[state.valuationHistory.length - 1][firmId].price *
      (1 + fundPremium(balance, state, firmId, shares, buyer, holder)),
  );

/** The most shares an institution gives up in a bid at this price. */
export function fundAnswersTender(balance: Balance, state: FundSituation, tender: Tender, holder: AccountId = 'marketFund'): number {
  if (tender.holders && !tender.holders.includes(holder)) return 0;
  let shares = Math.min(state.shares[tender.firmId][holder] ?? 0, tender.maxShares);
  while (shares > 0 && fundAsk(balance, state, tender.firmId, shares, tender.bidder, holder) > tender.price) shares--;
  return shares;
}

/**
 * Settles every bid announced before this week. Shareholders' answers are this
 * week's `tender-reply` orders; the fund answers from the opening position.
 */
export function settleTenders(
  balance: Balance,
  state: GameState,
  intents: { investorId: InvestorId; order: Order }[],
): { news: NewsItem[]; trades: { investorId: InvestorId; side: 'buy' | 'sell'; firmId: FirmId; shares: number; amount: Cents }[] } {
  const turn = state.turn;
  const news: NewsItem[] = [];
  const trades: ReturnType<typeof settleTenders>['trades'] = [];
  const open = (state.tenders ?? []).filter((t) => t.status === 'open' && t.made < turn);
  // Institutions judge all bids on the position before any of them settles.
  const institutions = holdersOf(balance);
  const answers = new Map(open.map((t) => [t.id, institutions.map((holder) => fundAnswersTender(balance, state, t, holder))]));
  for (const tender of inTurnOrder(balance, state.seed, 'tender-order', turn, open)) {
    const firm = state.firms[tender.firmId];
    const offered: { holder: AccountId; offered: number }[] = [];
    institutions.forEach((holder, i) => {
      const shares = Math.min(answers.get(tender.id)![i], holding(state, tender.firmId, holder));
      if (shares > 0) offered.push({ holder, offered: shares });
    });
    for (const { investorId, order } of intents) {
      if (order.type !== 'tender-reply' || order.tenderId !== tender.id) continue;
      const shares = Math.min(order.shares, holding(state, tender.firmId, investorId));
      if (shares > 0) offered.push({ holder: investorId, offered: shares });
    }
    const total = sum(offered.map((o) => o.offered));
    const accepted = Math.min(total, tender.maxShares);
    const owned = holding(state, tender.firmId, tender.bidder);
    const control = controlNeeded(balance, firm);
    let reason: string | undefined;
    if (accepted < tender.minShares) reason = `zgłoszono ${total} udziałów przy wymaganych ${tender.minShares}`;
    else if (tender.requireControl && owned + accepted < control) reason = `nie dałoby kontroli (${owned + accepted} z ${control})`;
    // Too many offered: everyone is cut in the same proportion; single shares are drawn by seed.
    const bought = reason
      ? offered.map(() => 0)
      : total <= tender.maxShares
        ? offered.map((o) => o.offered)
        : allocateWhole(tender.maxShares, offered.map((o) => o.offered), rngFor(state.seed, 'tender', turn, tender.id));
    let paid = 0;
    offered.forEach((o, i) => {
      if (bought[i] <= 0) return;
      const amount = bought[i] * tender.price;
      transfer(state, { turn, from: 'escrow', to: o.holder, amount, reason: 'sharePurchase', ref: tender.id, firmId: tender.firmId, shares: bought[i] });
      moveShares(state, tender.firmId, o.holder, tender.bidder, bought[i]);
      paid += amount;
      if (!isInstitution(o.holder)) trades.push({ investorId: o.holder, side: 'sell', firmId: tender.firmId, shares: bought[i], amount });
    });
    const boughtTotal = sum(bought);
    if (boughtTotal > 0) trades.push({ investorId: tender.bidder, side: 'buy', firmId: tender.firmId, shares: boughtTotal, amount: paid });
    if (tender.escrow > paid) transfer(state, { turn, from: 'escrow', to: tender.bidder, amount: tender.escrow - paid, reason: 'refund', ref: tender.id, firmId: tender.firmId });
    tender.escrow = 0;
    tender.status = reason ? 'failed' : 'completed';
    tender.responses = offered.map((o, i) => ({ ...o, bought: bought[i] }));
    tender.note = reason;
    news.push({
      id: `tender-${tender.id}`,
      turn: turn + 1,
      kind: 'fact',
      category: 'ownership',
      title: reason
        ? `Wezwanie na ${firmConfig(tender.firmId).name} nieudane`
        : `${who(balance, tender.bidder)} skupuje ${boughtTotal} ud. ${firmConfig(tender.firmId).name}`,
      body: reason
        ? `${who(balance, tender.bidder)} po ${money(tender.price)}: ${reason}. Pieniądze wróciły do wzywającego.`
        : `Po ${money(tender.price)} za udział. Sprzedający: ${tender.responses.filter((r) => r.bought > 0).map((r) => `${who(balance, r.holder)} ${r.bought}`).join(', ')}.${total > tender.maxShares ? ` Zgłoszono ${total}, przydział proporcjonalny.` : ''}`,
      firmIds: [tender.firmId],
      importance: 2,
    });
  }
  return { news, trades };
}

/** Whole shares in proportion to what each offered; leftovers by seeded draw. */
function allocateWhole(total: number, wanted: number[], draw: () => number): number[] {
  const all = sum(wanted);
  const parts = wanted.map((w) => Math.floor((total * w) / all));
  let left = total - sum(parts);
  const order = wanted.map((_, i) => ({ i, ticket: draw() })).sort((a, b) => a.ticket - b.ticket);
  for (const { i } of order) {
    if (left <= 0) break;
    if (parts[i] < wanted[i]) {
      parts[i]++;
      left--;
    }
  }
  return parts;
}

/** New bids of the week: the money is set aside until they are answered. */
export function announceTenders(state: GameState, intents: { investorId: InvestorId; order: Order }[]): NewsItem[] {
  const turn = state.turn;
  const news: NewsItem[] = [];
  for (const { investorId, order } of intents) {
    if (order.type !== 'tender') continue;
    const escrow = order.shares * order.price;
    // Checked on the opening position; a bid whose money is gone by now is dropped.
    if (state.accounts[investorId] < escrow) continue;
    const tender: Tender = {
      id: `W${turn}-${investorId}-${order.firmId}`,
      firmId: order.firmId,
      bidder: investorId,
      price: order.price,
      minShares: order.minShares,
      maxShares: order.shares,
      requireControl: order.requireControl,
      ...(order.holders ? { holders: order.holders } : {}),
      made: turn,
      escrow,
      status: 'open',
      responses: [],
    };
    transfer(state, { turn, from: investorId, to: 'escrow', amount: escrow, reason: 'escrow', ref: tender.id, firmId: order.firmId });
    (state.tenders ??= []).push(tender);
    const value = state.valuationHistory[state.valuationHistory.length - 1][order.firmId].price;
    news.push({
      id: `tender-open-${tender.id}`,
      turn: turn + 1,
      kind: 'fact',
      category: 'ownership',
      title: `Wezwanie: ${INVESTOR_NAMES[investorId]} chce kupić ${order.shares} ud. ${firmConfig(order.firmId).name}`,
      body: `Cena ${money(order.price)} (wycena ${money(value)}), minimum ${order.minShares}${order.requireControl ? ', pod warunkiem przejęcia kontroli' : ''}. Odpowiedzi w nadchodzącym tygodniu.`,
      firmIds: [order.firmId],
      importance: 2,
    });
  }
  return news;
}
