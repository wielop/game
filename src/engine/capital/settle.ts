/**
 * Settlement of a week on the capital market. Order: answers to standing offers,
 * new block offers, then one uniform-price auction per company. Every payment and
 * share transfer is covered by the reservations checked on the opening position.
 */
import { balanceOf } from '../config/versions';
import { firmConfig, worldOf } from '../config/world';
import { holding, moveShares } from '../exchange';
import { transfer } from '../ledger';
import { rngFor } from '../random';
import { sum } from '../resources';
import {
  isTrade,
  type AccountId,
  type Cents,
  type FirmId,
  type GameState,
  type InvestorId,
  type MarketState,
  type NewsItem,
  type OfferOrder,
  type Order,
  type OrderStatus,
  type StandingOffer,
  type Trade,
  type TradeOrder,
} from '../types';
import { runAuction, type AuctionOrder } from './auction';
import { fundQuotes } from './fund';
import { BANKS } from '../config/finance';
import { pledged } from '../finance/books';
import { inOfferings } from './release';
import { shareScale as scaleOf } from '../shares';
import { institutionName, isInstitution, savingsQuotes } from '../institutions';
import { inTurnOrder } from './order';

export interface Intent {
  investorId: InvestorId;
  order: Order;
}

export interface Outcome {
  status: OrderStatus;
  note: string;
  shares: number;
  amount: Cents;
}

export interface Answer {
  decision: 'accept' | 'reject' | 'counter';
  /** Price of a counter offer. */
  price?: Cents;
  note: string;
}

/** How a computer investor answers an offer made to it. */
export type Responder = (offer: StandingOffer) => Answer;

export interface Settlement {
  outcomes: Map<Intent, Outcome>;
  trades: Trade[];
  news: NewsItem[];
}

export function openMarket(prices: Record<FirmId, Cents>): MarketState {
  return {
    trades: [],
    quote: Object.fromEntries(Object.keys(prices).map((id) => [id, { price: prices[id], turn: 0, dividends: 0 }])),
    last: {},
    unfilled: Object.fromEntries(Object.keys(prices).map((id) => [id, { bids: [], asks: [] }])),
    offers: [],
  };
}

/**
 * Where the next auction starts from: a fresh quote less the dividends paid since,
 * or the fundamental price once the quote is out of date.
 */
export function referencePrice(
  market: MarketState,
  firmId: FirmId,
  turn: number,
  staleAfter: number,
  fundamental: Cents,
): Cents {
  const quote = market.quote[firmId];
  if (turn - quote.turn > staleAfter) return fundamental;
  return Math.max(1, quote.price - quote.dividends);
}

const money = (c: Cents) => `${Math.round(c / 100).toLocaleString('en-US').replace(/,/g, ' ')} $`;

export function settleMarket(
  state: GameState,
  intents: Intent[],
  responder: Responder,
  names: Record<InvestorId, string>,
): Settlement {
  const balance = balanceOf(state);
  const rules = balance.exchange!;
  const market = state.market!;
  const turn = state.turn;
  const values = state.valuationHistory[state.valuationHistory.length - 1];
  // Fund quotes are fixed on the opening position, before anything moves.
  const quotes = Object.fromEntries(worldOf(balance).firms.map((f) => [f.id, fundQuotes(balance, state, f.id)]));
  const saved = Object.fromEntries(worldOf(balance).firms.map((f) => [f.id, savingsQuotes(balance, state, f.id)]));
  const who = (id: AccountId) => (isInstitution(id) ? institutionName(balance, id) : names[id as InvestorId]);
  /** CORP-01: an accepted offer is certain; the acceptor's own auction orders give way. */
  const firmOffers = balance.corp !== undefined;
  const outcomes = new Map<Intent, Outcome>();
  const trades: Trade[] = [];
  const news: NewsItem[] = [];
  /** Cash and shares already promised to this week's other orders, per investor. */
  const cashHeld: Partial<Record<AccountId, Cents>> = {};
  const sharesHeld: Record<string, number> = {};
  const hold = (owner: AccountId, firmId: FirmId, side: 'buy' | 'sell', shares: number, price: Cents) => {
    if (side === 'buy') cashHeld[owner] = (cashHeld[owner] ?? 0) + shares * price;
    else sharesHeld[`${owner}:${firmId}`] = (sharesHeld[`${owner}:${firmId}`] ?? 0) + shares;
  };
  for (const { investorId, order } of intents) {
    if (isTrade(order)) hold(investorId, order.firmId, order.type, order.shares, order.limit!);
    if (order.type === 'offer') hold(investorId, order.firmId, order.side, order.shares, order.price);
  }
  for (const o of market.offers) hold(o.from, o.firmId, o.side, o.shares, o.price);

  /** Shares left in each auction order after offers took priority. */
  const orderShares = new Map<Intent, number>();
  const sharesOf = (i: Intent) => orderShares.get(i) ?? (i.order as TradeOrder).shares;
  /** Cash and shares promised to block offers only (not to auction orders). */
  const blockCash: Partial<Record<AccountId, Cents>> = {};
  const blockShares: Record<string, number> = {};
  const holdBlock = (owner: AccountId, firmId: FirmId, side: 'buy' | 'sell', shares: number, price: Cents) => {
    if (side === 'buy') blockCash[owner] = (blockCash[owner] ?? 0) + shares * price;
    else blockShares[`${owner}:${firmId}`] = (blockShares[`${owner}:${firmId}`] ?? 0) + shares;
  };
  for (const { investorId, order } of intents) {
    if (order.type === 'offer') holdBlock(investorId, order.firmId, order.side, order.shares, order.price);
  }
  for (const o of market.offers) holdBlock(o.from, o.firmId, o.side, o.shares, o.price);
  /** Whether the owner can still promise this to a block, ignoring its auction orders. */
  const canPromise = (owner: AccountId, firmId: FirmId, side: 'buy' | 'sell', shares: number, price: Cents) =>
    side === 'sell'
      ? holding(state, firmId, owner) - pledged(state, owner, firmId) - inOfferings(state, owner, firmId) - (blockShares[`${owner}:${firmId}`] ?? 0) >= shares
      : state.accounts[owner] - (blockCash[owner] ?? 0) >= shares * price;
  /** Cuts the owner's auction orders until they fit beside its block promises. */
  const makeRoom = (owner: AccountId) => {
    const mine = intents
      .filter((i) => i.investorId === owner && isTrade(i.order))
      .sort((a, b) => a.order.firmId.localeCompare(b.order.firmId));
    const cut = (i: Intent, shares: number) => orderShares.set(i, Math.max(0, shares));
    let cash = state.accounts[owner] - (blockCash[owner] ?? 0);
    for (const i of mine) {
      const order = i.order as TradeOrder;
      if (order.type === 'sell') {
        const free = holding(state, order.firmId, owner) - pledged(state, owner, order.firmId) - inOfferings(state, owner, order.firmId) - (blockShares[`${owner}:${order.firmId}`] ?? 0);
        if (sharesOf(i) > free) cut(i, free);
      } else {
        const fits = Math.min(sharesOf(i), Math.floor(Math.max(0, cash) / order.limit!));
        if (fits < sharesOf(i)) cut(i, fits);
        cash -= fits * order.limit!;
      }
    }
  };

  const exchange = (
    firmId: FirmId,
    buyer: AccountId,
    seller: AccountId,
    shares: number,
    price: Cents,
    kind: Trade['kind'],
    refs: [string, string],
  ) => {
    if (buyer === seller) throw new Error(`Self trade of ${buyer} in ${firmId}`);
    const trade: Trade = {
      id: `T${turn}-${kind}-${firmId}-${trades.length + 1}`,
      turn,
      firmId,
      buyer,
      seller,
      shares,
      price,
      amount: shares * price,
      kind,
      refs,
      fee: 0,
    };
    transfer(state, {
      turn,
      from: buyer,
      to: seller,
      amount: trade.amount,
      reason: 'sharePurchase',
      ref: trade.id,
      firmId,
      shares,
    });
    moveShares(state, firmId, seller, buyer, shares);
    trades.push(trade);
    market.trades.push(trade);
  };

  const blockNews = (offer: StandingOffer) => {
    const buyer = offer.side === 'buy' ? offer.from : offer.to;
    const seller = offer.side === 'buy' ? offer.to : offer.from;
    news.push({
      id: `block-${turn}-${offer.id}`,
      turn: turn + 1,
      kind: 'fact',
      category: 'ownership',
      title: `Transakcja pakietowa: ${offer.shares} ud. ${firmConfig(offer.firmId).name}`,
      body: `Kupujący: ${who(buyer)}. Sprzedający: ${who(seller)}. Cena ${money(offer.price)} za udział (wycena ${money(values[offer.firmId].price)}). Transakcja pakietowa nie zmienia kursu giełdowego.`,
      firmIds: [offer.firmId],
      importance: 2,
    });
  };

  /** Executes an agreed offer; both sides' assets are checked once more. */
  const execute = (offer: StandingOffer, acceptor: AccountId): boolean => {
    const buyer = offer.side === 'buy' ? offer.from : offer.to;
    const seller = offer.side === 'buy' ? offer.to : offer.from;
    // Pledged shares cannot change hands.
    if (state.accounts[buyer] < offer.shares * offer.price || holding(state, offer.firmId, seller) - pledged(state, seller, offer.firmId) - inOfferings(state, seller, offer.firmId) < offer.shares) {
      return false;
    }
    exchange(offer.firmId, buyer, seller, offer.shares, offer.price, 'block', [offer.id, `accept:${acceptor}`]);
    blockNews(offer);
    return true;
  };

  // 1. Answers to standing offers.
  const answered = new Set<string>();
  const byId = (i: Intent) => (i.order.type === 'reply' ? i.order.offerId : '');
  const replies = intents.filter((i) => i.order.type === 'reply').map((intent) => ({ id: byId(intent), intent }));
  for (const { intent } of inTurnOrder(balance, state.seed, 'reply-order', turn, replies)) {
    const order = intent.order as Extract<Order, { type: 'reply' }>;
    const offer = market.offers.find((o) => o.id === order.offerId)!;
    answered.add(offer.id);
    const done = order.accept && execute(offer, intent.investorId);
    outcomes.set(intent, {
      status: done ? 'accepted' : 'rejected',
      note: done ? 'Oferta przyjęta i rozliczona.' : order.accept ? 'Kontrahent nie ma już gotówki lub udziałów.' : 'Oferta odrzucona.',
      shares: done ? offer.shares : 0,
      amount: done ? offer.shares * offer.price : 0,
    });
  }
  // Unanswered offers addressed to a player expire; their reservation ends.
  const closed = market.offers.filter((o) => answered.has(o.id) || o.expires <= turn);
  market.offers = market.offers.filter((o) => !answered.has(o.id) && o.expires > turn);
  for (const o of closed) holdBlock(o.from, o.firmId, o.side, -o.shares, o.price);

  // 2. New block offers, in a seeded order.
  const offers = intents
    .filter((i) => i.order.type === 'offer')
    .map((intent) => {
      const order = intent.order as OfferOrder;
      const id = `O${turn}-${intent.investorId}-${order.counterparty}-${order.firmId}`;
      return { intent, order, id, ticket: rngFor(state.seed, 'offer', turn, id)() };
    })
    .sort((a, b) => a.ticket - b.ticket);
  const counters: { offer: StandingOffer; intent?: Intent }[] = [];
  for (const { intent, order, id } of offers) {
    const offer: StandingOffer = {
      id,
      made: turn,
      expires: turn + 1,
      from: intent.investorId,
      to: order.counterparty,
      firmId: order.firmId,
      side: order.side,
      shares: order.shares,
      price: order.price,
      counter: false,
      note: '',
    };
    const record = (status: OrderStatus, note: string, filled = false) =>
      outcomes.set(intent, {
        status,
        note,
        shares: filled ? order.shares : 0,
        amount: filled ? order.shares * order.price : 0,
      });
    if (order.counterparty === 'player') {
      counters.push({ offer, intent });
      record('unfilled', 'Oferta czeka na odpowiedź.');
      continue;
    }
    const answer = responder(offer);
    const wants = order.side === 'buy' ? 'sell' : 'buy';
    // Without offer priority the recipient can only use what its own orders left free.
    const free = firmOffers
      ? canPromise(offer.to, order.firmId, wants, order.shares, order.price)
      : wants === 'sell'
        ? holding(state, order.firmId, offer.to) - pledged(state, offer.to, order.firmId) - inOfferings(state, offer.to, order.firmId) - (sharesHeld[`${offer.to}:${order.firmId}`] ?? 0) >= order.shares
        : state.accounts[offer.to] - (cashHeld[offer.to] ?? 0) >= order.shares * order.price;
    if (answer.decision === 'accept' && free && execute(offer, offer.to)) {
      hold(offer.to, order.firmId, wants, order.shares, order.price);
      // The author's promise is spent; the recipient's other orders make way.
      if (firmOffers) {
        holdBlock(offer.from, order.firmId, order.side, -order.shares, order.price);
        makeRoom(offer.to);
      }
      record('accepted', `${who(offer.to)}: ${answer.note}`, true);
    } else if (
      answer.decision === 'counter' &&
      answer.price &&
      (!firmOffers || canPromise(offer.to, order.firmId, wants, order.shares, answer.price))
    ) {
      if (firmOffers) {
        holdBlock(offer.to, order.firmId, wants, order.shares, answer.price);
        makeRoom(offer.to);
      }
      counters.push({
        intent,
        offer: {
          ...offer,
          id: `${id}-counter`,
          from: offer.to,
          to: offer.from,
          side: wants,
          price: answer.price,
          counter: true,
          note: answer.note,
        },
      });
      record('countered', `${who(offer.to)} proponuje ${money(answer.price)} za udział. ${answer.note}`);
    } else {
      record('rejected', `${who(offer.to)}: ${answer.decision === 'reject' ? answer.note : 'brak wolnych środków lub udziałów.'}`);
    }
  }

  // 3. Auctions. The fund cannot quote what negotiated blocks have taken from it.
  if (firmOffers) {
    let spare = Math.max(0, state.accounts.marketFund - rules.fund.reserve);
    for (const { id } of worldOf(balance).firms) {
      let stock = holding(state, id, 'marketFund') - (blockShares[`marketFund:${id}`] ?? 0);
      quotes[id].asks = quotes[id].asks.flatMap((q) => {
        const shares = Math.max(0, Math.min(q.shares, stock));
        stock -= shares;
        return shares > 0 ? [{ ...q, shares }] : [];
      });
      quotes[id].bids = quotes[id].bids.flatMap((q) => {
        const shares = Math.min(q.shares, Math.floor(spare / q.price));
        spare -= shares * q.price;
        return shares > 0 ? [{ ...q, shares }] : [];
      });
    }
  }
  // ECO-13B: the savings fund bids from what blocks of this week left in its purse.
  let savingsCash = balance.savings ? Math.max(0, state.accounts.savingsFund - (blockCash.savingsFund ?? 0)) : 0;
  for (const { id: firmId } of worldOf(balance).firms) {
    const free = holding(state, firmId, 'savingsFund') - (blockShares[`savingsFund:${firmId}`] ?? 0);
    const own = {
      asks: saved[firmId].asks.map((q) => ({ ...q, shares: Math.min(q.shares, free) })).filter((q) => q.shares > 0),
      bids: saved[firmId].bids.flatMap((q) => {
        const shares = Math.min(q.shares, Math.floor(savingsCash / q.price));
        savingsCash -= shares * q.price;
        return shares > 0 ? [{ ...q, shares }] : [];
      }),
    };
    const submitted = intents.filter((i) => isTrade(i.order) && i.order.firmId === firmId && sharesOf(i) > 0);
    for (const intent of intents) {
      if (isTrade(intent.order) && intent.order.firmId === firmId && sharesOf(intent) === 0) {
        outcomes.set(intent, { status: 'unfilled', note: 'Zlecenie ustąpiło przyjętej ofercie pakietowej.', shares: 0, amount: 0 });
      }
    }
    const line = (intent: Intent): AuctionOrder => {
      const order = intent.order as TradeOrder;
      return { ref: `${intent.investorId}:${order.type}`, owner: intent.investorId, shares: sharesOf(intent), limit: order.limit! };
    };
    const fund = quotes[firmId];
    // Block trades may have used part of what the fund quoted; it never held blocks.
    const bids = [
      ...submitted.filter((i) => i.order.type === 'buy').map(line),
      ...fund.bids.map((q, k) => ({ ref: `marketFund:buy:${k}`, owner: 'marketFund', shares: q.shares, limit: q.price })),
      ...own.bids.map((q, k) => ({ ref: `savingsFund:buy:${k}`, owner: 'savingsFund', shares: q.shares, limit: q.price })),
    ];
    const asks = [
      ...submitted.filter((i) => i.order.type === 'sell').map(line),
      ...fund.asks.map((q, k) => ({ ref: `marketFund:sell:${k}`, owner: 'marketFund', shares: q.shares, limit: q.price })),
      ...own.asks.map((q, k) => ({ ref: `savingsFund:sell:${k}`, owner: 'savingsFund', shares: q.shares, limit: q.price })),
      // FIN-01: banks sell, at the valuation, what they took over as collateral.
      ...(balance.finance && state.firms[firmId].listed !== false
        ? BANKS.map((bank) => ({
            ref: `${bank}:sell:0`, owner: bank, limit: values[firmId].price,
            shares: Math.min(Math.round(balance.finance!.bankSells * scaleOf(balance, state.firms[firmId])), holding(state, firmId, bank)),
          })).filter((o) => o.shares > 0 && o.limit > 0)
        : []),
    ];
    const reference = referencePrice(market, firmId, turn, rules.staleAfter, values[firmId].price);
    const result = runAuction(bids, asks, reference, rngFor(state.seed, 'auction', turn, firmId));
    for (const m of result.matches) {
      exchange(firmId, m.buy.owner, m.sell.owner, m.shares, result.price!, 'auction', [m.buy.ref, m.sell.ref]);
    }
    if (result.price !== undefined) {
      market.last[firmId] = { price: result.price, turn, shares: result.volume };
      // A handful of shares cannot drag the quote with it.
      if (result.volume >= rules.quoteMinShares) {
        const low = Math.floor(reference * (1 - rules.quoteMaxStep));
        const high = Math.ceil(reference * (1 + rules.quoteMaxStep));
        market.quote[firmId] = { price: Math.min(high, Math.max(low, result.price)), turn, dividends: 0 };
      }
    }
    for (const intent of submitted) {
      const order = intent.order as TradeOrder;
      const shares = result.filled[`${intent.investorId}:${order.type}`] ?? 0;
      const buying = order.type === 'buy';
      const crossed = result.price !== undefined && (buying ? order.limit! >= result.price : order.limit! <= result.price);
      outcomes.set(intent, {
        shares,
        amount: shares * (result.price ?? 0),
        status: shares === order.shares ? 'filled' : shares > 0 ? 'partial' : 'unfilled',
        note:
          shares === order.shares
            ? `Po ${money(result.price!)} za udział.`
            : crossed || shares > 0
              ? `${buying ? 'Za mało chętnych sprzedających' : 'Za mało chętnych kupujących'} po tej cenie — zrealizowano ${shares} z ${order.shares}.`
              : result.price === undefined
                ? buying ? 'Nikt nie sprzedawał w Twoim limicie.' : 'Nikt nie kupował w Twoim limicie.'
                : `Cena rozliczenia ${money(result.price)} była poza Twoim limitem.`,
      });
    }
    const rest = (orders: AuctionOrder[]) =>
      orders
        .filter((o) => !isInstitution(o.owner) && o.shares > (result.filled[o.ref] ?? 0))
        .map((o) => ({ owner: o.owner, shares: o.shares - (result.filled[o.ref] ?? 0), limit: o.limit }));
    market.unfilled[firmId] = { bids: rest(bids), asks: rest(asks) };
  }

  // 4. Counter offers and offers to the player stand until the next settlement,
  // provided their author can still cover them.
  for (const { offer, intent } of counters) {
    const promised = market.offers.filter((o) => o.from === offer.from);
    const covered =
      offer.side === 'buy'
        ? state.accounts[offer.from] >= offer.shares * offer.price + sum(promised.filter((o) => o.side === 'buy').map((o) => o.shares * o.price))
        : holding(state, offer.firmId, offer.from) - pledged(state, offer.from, offer.firmId) - inOfferings(state, offer.from, offer.firmId) >=
          offer.shares + sum(promised.filter((o) => o.side === 'sell' && o.firmId === offer.firmId).map((o) => o.shares));
    if (!covered) {
      if (intent) {
        outcomes.set(intent, { status: 'rejected', note: 'Po rozliczeniu aukcji zabrakło środków lub udziałów na tę ofertę.', shares: 0, amount: 0 });
      }
      continue;
    }
    market.offers.push(offer);
    if (offer.to === 'player') {
      news.push({
        id: `offer-${turn}-${offer.id}`,
        turn: turn + 1,
        kind: 'fact',
        category: 'ownership',
        title: `${who(offer.from)}: ${offer.counter ? 'kontroferta' : 'oferta'} dotycząca ${firmConfig(offer.firmId).name}`,
        body: `Chce ${offer.side === 'buy' ? 'kupić od Ciebie' : 'sprzedać Ci'} ${offer.shares} ud. po ${money(offer.price)} (wycena ${money(values[offer.firmId].price)}). Odpowiedz na ekranie Rynek w tym tygodniu.`,
        firmIds: [offer.firmId],
        importance: 3,
      });
    }
  }
  return { outcomes, trades, news };
}
