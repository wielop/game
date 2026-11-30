/**
 * WORLD-02: share offerings. New shares bring money into the company; existing
 * shares of the seller bring money to the seller. Existing holders may first take
 * new shares in proportion to what they own (pre-emption). Nothing is granted
 * without payment and nobody, the market fund included, is obliged to buy.
 */
import type { Balance } from '../config/balance';
import { firmConfig, INVESTOR_NAMES } from '../config/world';
import { holding, moveShares } from '../exchange';
import { institutionName, isInstitution } from '../institutions';
import { inTurnOrder, shuffled } from './order';
import { transfer } from '../ledger';
import { allocateProportional, sum } from '../resources';
import { sharesOf } from '../shares';
import type { AccountId, Cents, FirmId, GameState, InvestorId, NewsItem, Offering, Order } from '../types';

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;
const who = (balance: Balance, id: AccountId) => (isInstitution(id) ? institutionName(balance, id) : INVESTOR_NAMES[id]);

type Intents = { investorId: InvestorId; order: Order }[];
export type OfferingTrade = { investorId: InvestorId; side: 'buy' | 'sell'; firmId: FirmId; shares: number; amount: Cents };

/** New shares a holder may take ahead of others. */
export const preemption = (balance: Balance, state: Pick<GameState, 'shares' | 'firms'>, offering: Pick<Offering, 'firmId' | 'newShares'>, holder: AccountId): number =>
  Math.floor((offering.newShares * (state.shares[offering.firmId][holder] ?? 0)) / sharesOf(balance, state.firms[offering.firmId]));

/**
 * The maker and the savings fund take part only below the valuation: their rights,
 * and a fifth of a listing, as far as their spare cash goes.
 */
function fundWants(balance: Balance, state: GameState, offering: Offering, holder: 'marketFund' | 'savingsFund'): number {
  const value = state.valuationHistory[state.valuationHistory.length - 1][offering.firmId]?.price ?? 0;
  if (offering.price > value) return 0;
  const total = offering.newShares + offering.secondaryShares;
  const wanted = preemption(balance, state, offering, holder) + (offering.listing ? Math.floor(total / 5) : 0);
  const keep = holder === 'marketFund' ? balance.exchange!.fund.reserve : balance.savings!.reserve;
  const spare = Math.max(0, state.accounts[holder] - keep);
  return Math.min(wanted, total, Math.floor(spare / offering.price));
}

export function settleOfferings(balance: Balance, state: GameState, intents: Intents): { news: NewsItem[]; trades: OfferingTrade[] } {
  const turn = state.turn;
  const news: NewsItem[] = [];
  const trades: OfferingTrade[] = [];
  const open = inTurnOrder(balance, state.seed, 'offering-order', turn, (state.offerings ?? []).filter((o) => o.status === 'open' && o.made < turn));
  for (const offering of open) {
    const firm = state.firms[offering.firmId];
    const secondary = Math.min(offering.secondaryShares, holding(state, offering.firmId, offering.by));
    const bids: { investor: AccountId; wanted: number }[] = [];
    for (const holder of balance.savings ? (['marketFund', 'savingsFund'] as const) : (['marketFund'] as const)) {
      const fromFund = fundWants(balance, state, offering, holder);
      if (fromFund > 0) bids.push({ investor: holder, wanted: fromFund });
    }
    for (const { investorId, order } of shuffled(balance, state.seed, `offering-${offering.id}`, turn, intents, (i) => i.investorId)) {
      if (order.type !== 'subscribe' || order.offeringId !== offering.id) continue;
      const wanted = Math.min(order.shares, Math.floor(state.accounts[investorId] / offering.price));
      if (wanted > 0) bids.push({ investor: investorId, wanted });
    }
    // New shares: first the rights of holders, then everyone's remaining wishes.
    const rights = bids.map((b) => Math.min(b.wanted, preemption(balance, state, offering, b.investor)));
    let newLeft = offering.newShares - sum(rights);
    const rest = bids.map((b, i) => b.wanted - rights[i]);
    const extra = sum(rest) <= newLeft ? rest : allocateProportional(newLeft, rest);
    const fresh = rights.map((r, i) => r + extra[i]);
    newLeft = offering.newShares - sum(fresh);
    // Existing shares: for those still wanting more, never to their seller.
    const still = bids.map((b, i) => (b.investor === offering.by ? 0 : b.wanted - fresh[i]));
    const old = sum(still) <= secondary ? still : allocateProportional(secondary, still);
    const taken = sum(fresh) + sum(old);
    const failed = taken < offering.minShares;
    offering.subscriptions = bids.map((b, i) => ({ investor: b.investor, wanted: b.wanted, granted: failed ? 0 : fresh[i] + old[i] }));
    if (!failed) {
      bids.forEach((b, i) => {
        if (fresh[i] > 0) {
          const amount = fresh[i] * offering.price;
          transfer(state, { turn, from: b.investor, to: offering.firmId, amount, reason: 'issue', ref: offering.id, firmId: offering.firmId, shares: fresh[i] });
          state.shares[offering.firmId][b.investor] = (state.shares[offering.firmId][b.investor] ?? 0) + fresh[i];
          firm.issued = sharesOf(balance, firm) + fresh[i];
          // Capital paid in raises the company's books, not its earnings.
          firm.bookEquityBase += amount;
          for (const r of firm.reports) r.bookEquity += amount;
          offering.raised += amount;
        }
        if (old[i] > 0) {
          const amount = old[i] * offering.price;
          transfer(state, { turn, from: b.investor, to: offering.by, amount, reason: 'sharePurchase', ref: offering.id, firmId: offering.firmId, shares: old[i] });
          moveShares(state, offering.firmId, offering.by, b.investor, old[i]);
          offering.paidToSeller += amount;
        }
        if (!isInstitution(b.investor) && fresh[i] + old[i] > 0) {
          trades.push({ investorId: b.investor, side: 'buy', firmId: offering.firmId, shares: fresh[i] + old[i], amount: (fresh[i] + old[i]) * offering.price });
        }
      });
      if (sum(old) > 0) trades.push({ investorId: offering.by, side: 'sell', firmId: offering.firmId, shares: sum(old), amount: offering.paidToSeller });
      if (offering.listing) {
        firm.listed = true;
        if (state.market) state.market.quote[offering.firmId] = { price: offering.price, turn, dividends: 0 };
      }
    }
    offering.status = failed ? 'failed' : 'completed';
    offering.note = failed ? `zapisy na ${taken} udziałów przy wymaganych ${offering.minShares}` : undefined;
    const name = firmConfig(offering.firmId).name;
    news.push({
      id: `offering-${offering.id}`, turn: turn + 1, kind: 'fact', category: 'ownership', importance: 2, firmIds: [offering.firmId],
      title: failed ? `${name}: ${offering.listing ? 'debiut odwołany' : 'emisja nieudana'}` : offering.listing ? `${name} debiutuje na giełdzie` : `${name}: emisja zakończona`,
      body: failed
        ? `${offering.note}. Nikt nie płaci, struktura udziałów bez zmian.`
        : `Po ${money(offering.price)}: ${offering.subscriptions.filter((s) => s.granted > 0).map((s) => `${who(balance, s.investor)} ${s.granted}`).join(', ')}. Spółka pozyskała ${money(offering.raised)}${offering.paidToSeller ? `, sprzedający otrzymał ${money(offering.paidToSeller)}` : ''}. Udziałów: ${sharesOf(balance, firm)}.`,
    });
  }
  return { news, trades };
}

export function announceOfferings(balance: Balance, state: GameState, intents: Intents): NewsItem[] {
  const turn = state.turn;
  const news: NewsItem[] = [];
  // Two largest holders may both want to list a company: with parity the seed decides who was first.
  for (const { investorId, order } of shuffled(balance, state.seed, 'announce', turn, intents.map((i, n) => ({ ...i, n })), (i) => `${i.investorId}:${i.n}`)) {
    // Rights were checked on the opening position; only one offering per company runs.
    if (order.type !== 'offering' || state.offerings?.some((o) => o.status === 'open' && o.firmId === order.firmId)) continue;
    const offering: Offering = {
      id: `E${turn}-${order.firmId}`,
      firmId: order.firmId,
      by: investorId,
      price: order.price,
      newShares: order.newShares,
      secondaryShares: order.secondaryShares,
      minShares: order.minShares,
      listing: order.listing,
      made: turn,
      status: 'open',
      subscriptions: [],
      raised: 0,
      paidToSeller: 0,
    };
    (state.offerings ??= []).push(offering);
    const name = firmConfig(order.firmId).name;
    news.push({
      id: `offering-open-${offering.id}`, turn: turn + 1, kind: 'fact', category: 'ownership', importance: 2, firmIds: [order.firmId],
      title: order.listing ? `${name} planuje debiut giełdowy` : `${name} emituje nowe udziały`,
      body: `Cena ${money(order.price)}; nowych ${order.newShares}${order.secondaryShares ? `, istniejących od właściciela ${order.secondaryShares}` : ''}; minimum ${order.minShares}. Zapisy w nadchodzącym tygodniu.`,
    });
  }
  return news;
}
