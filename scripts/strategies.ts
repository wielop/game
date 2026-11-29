/**
 * Scripted player strategies for headless balance runs. They receive the same
 * public view as the AI and are limited to three valid orders per week.
 */
import { assess } from '../src/engine/ai/decide';
import { PERSONALITIES } from '../src/engine/ai/personalities';
import { BALANCE } from '../src/engine/config/balance';
import { buyCost, holding } from '../src/engine/exchange';
import { checkOrders } from '../src/engine/orders';
import { rngFor } from '../src/engine/random';
import type { GameState, Order } from '../src/engine/types';
import { publicView, type PublicView } from '../src/engine/view';

export type Strategy = (view: PublicView, seed: string) => Order[];

const ids = BALANCE.firms.map((f) => f.id);
const quote = (view: PublicView, id: string) => view.valuationHistory.at(-1)![id].price;
const owned = (view: PublicView, id: string) => holding(view, id, 'player');

/** Adds orders one by one while they stay valid, shrinking purchases to fit. */
function take(view: PublicView, wanted: Order[]): Order[] {
  const orders: Order[] = [];
  for (const order of wanted) {
    if (orders.length >= BALANCE.rules.actionsPerTurn) break;
    if (order.type !== 'buy') {
      if (checkOrders(view, 'player', [...orders, order]).ok) orders.push(order);
      continue;
    }
    for (let shares = Math.min(order.shares, holding(view, order.firmId, 'marketFund')); shares > 0; shares--) {
      if (checkOrders(view, 'player', [...orders, { ...order, shares }]).ok) {
        orders.push({ ...order, shares });
        break;
      }
    }
  }
  return orders;
}

const buy = (firmId: string, shares: number): Order => ({ type: 'buy', firmId, shares });
const sell = (firmId: string, shares: number): Order => ({ type: 'sell', firmId, shares });

/** Weekly cash return of one share: last dividends divided by price. */
const dividendYield = (view: PublicView, id: string) => {
  const reports = view.firms[id].reports.slice(-2);
  const paid = reports.reduce((n, r) => n + r.dividends / 100, 0) / Math.max(1, reports.length);
  return paid / Math.max(1, quote(view, id));
};
/** Weekly earnings yield, a number every player sees on the market screen. */
const earningsYield = (view: PublicView, id: string) =>
  view.valuationHistory.at(-1)![id].normalizedEbitda / 100 / Math.max(1, quote(view, id));

const ranked = (by: (id: string) => number) => [...ids].sort((a, b) => by(b) - by(a));

export const STRATEGIES: Record<string, { label: string; run: Strategy }> = {
  hold: { label: 'Trzymanie gotówki', run: () => [] },
  random: {
    label: 'Losowe prawidłowe decyzje',
    run: (view, seed) => {
      const rng = rngFor(seed, 'random-strategy', view.turn);
      const wanted: Order[] = Array.from({ length: 6 }, () => {
        const id = ids[Math.floor(rng() * ids.length)];
        const mine = owned(view, id);
        return mine > 0 && rng() < 0.4
          ? sell(id, 1 + Math.floor(rng() * mine))
          : buy(id, 1 + Math.floor(rng() * 12));
      });
      return take(view, wanted);
    },
  },
  dividend: {
    label: 'Inwestor dywidendowy',
    run: (view) => take(view, ranked((id) => dividendYield(view, id) + earningsYield(view, id) / 100).map((id) => buy(id, 10))),
  },
  yield: {
    label: 'Najwyższa rentowność (bez analizy)',
    run: (view) => take(view, ranked((id) => earningsYield(view, id)).map((id) => buy(id, 17))),
  },
  diversified: {
    label: 'Inwestor zdywersyfikowany (po 5 udziałów)',
    run: (view) => take(view, [...ids].sort((a, b) => owned(view, a) - owned(view, b)).map((id) => buy(id, 5))),
  },
  energy: {
    label: 'Specjalista sektorowy (tylko energetyka)',
    run: (view) => take(view, ['nord', 'volta'].map((id) => buy(id, 17))),
  },
  monopolist: {
    label: 'Monopolista (obie spółki wydobywcze)',
    run: (view) => {
      const wanted: Order[] = [];
      for (const id of ['terra', 'titan']) {
        const firm = view.firms[id];
        if (firm.controller === 'player') {
          if (firm.policy.outputLimitPct !== 50 || firm.policy.dividend !== 'maximize') {
            wanted.push({ type: 'policy', firmId: id, dividend: 'maximize', outputLimitPct: 50 });
          }
        } else wanted.push(buy(id, Math.min(26, 51 - owned(view, id))));
      }
      if (['terra', 'titan'].every((id) => view.firms[id].controller === 'player')) {
        wanted.push(...ranked((id) => earningsYield(view, id)).map((id) => buy(id, 5)));
      }
      return take(view, wanted);
    },
  },
  control: {
    label: 'Przejęcie bez ograniczania produkcji',
    run: (view) => {
      const wanted: Order[] = [];
      for (const id of ['terra', 'titan']) {
        if (view.firms[id].controller !== 'player') wanted.push(buy(id, Math.min(26, 51 - owned(view, id))));
        else if (view.firms[id].policy.dividend !== 'maximize') {
          wanted.push({ type: 'policy', firmId: id, dividend: 'maximize', outputLimitPct: 100 });
        }
      }
      return take(view, wanted);
    },
  },
  analyst: {
    label: 'Analityk makroekonomiczny (model łańcucha dostaw)',
    run: (view) => {
      const profile = { ...PERSONALITIES.voss, trust: { low: 0.4, elevated: 0.75 }, forecastError: 0 };
      const { outlook } = assess(view, profile);
      const sales = ids
        .filter((id) => owned(view, id) > 0 && outlook[id].expected < 0)
        .map((id) => sell(id, owned(view, id)));
      const net = (id: string) =>
        outlook[id].expected - (buyCost(quote(view, id), 10) / (10 * quote(view, id)) - 1) - 0.02;
      const purchases = ranked(net).filter((id) => net(id) > 0.03 && outlook[id].expected > 0).map((id) => buy(id, 12));
      return take(view, [...sales, ...purchases]);
    },
  },
  events: {
    label: 'Gracz wydarzeń (ucieka przed awarią, kupuje po naprawie)',
    run: (view) => {
      const news = view.news.filter((n) => n.risk || n.outage);
      const latest = news.at(-1);
      const base = ranked((id) => earningsYield(view, id)).filter((id) => id !== 'nord');
      if (latest?.outage?.status === 'resolved' && view.turn <= 10) {
        const others = ids.filter((id) => id !== 'nord' && owned(view, id) > 0 && quote(view, id) > 0);
        const wanted: Order[] = others.slice(0, 2).map((id) => sell(id, owned(view, id)));
        return take(view, [...wanted, buy('nord', 30), ...base.map((id) => buy(id, 10))]);
      }
      if (latest && latest.outage?.status !== 'resolved') {
        const wanted: Order[] = owned(view, 'nord') > 0 ? [sell('nord', owned(view, 'nord'))] : [];
        return take(view, [...wanted, buy('volta', 15), ...base.map((id) => buy(id, 10))]);
      }
      return take(view, ranked((id) => earningsYield(view, id)).map((id) => buy(id, 8)));
    },
  },
};

export const playerOrders = (name: string) => (state: GameState) => STRATEGIES[name].run(publicView(state), state.seed);
