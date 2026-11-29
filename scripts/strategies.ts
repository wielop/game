/**
 * Scripted player strategies for headless balance runs. They receive the same
 * public view as the AI and are limited to three valid orders per week.
 */
import { assess } from '../src/engine/ai/decide';
import { PERSONALITIES } from '../src/engine/ai/personalities';
import { getBalance } from '../src/engine/config/versions';
import { isFavourable } from '../src/engine/domino/bulletins';
import { threats } from '../src/engine/domino/outlook';
import { FIRMS } from '../src/engine/config/world';
import { buyCost, holding } from '../src/engine/exchange';
import { checkOrders } from '../src/engine/orders';
import { rngFor } from '../src/engine/random';
import type { GameState, MaintenanceLevel, Order } from '../src/engine/types';
import { publicView, type PublicView } from '../src/engine/view';

export type Strategy = (view: PublicView, seed: string) => Order[];

const ids = FIRMS.map((f) => f.id);
const rulesOf = (view: PublicView) => getBalance(view.balanceVersion);
const quote = (view: PublicView, id: string) => view.valuationHistory.at(-1)![id].price;
const owned = (view: PublicView, id: string) => holding(view, id, 'player');

/** Adds orders one by one while they stay valid, shrinking purchases to fit. */
function take(view: PublicView, wanted: Order[]): Order[] {
  const orders: Order[] = [];
  // Strategies think in three moves a week; on the capital market they use protected quick orders.
  const rules = rulesOf(view);
  const margin = rules.exchange?.quickMargin;
  for (let order of wanted) {
    if (orders.length >= Math.min(3, rules.rules.actionsPerTurn)) break;
    if (margin !== undefined && (order.type === 'buy' || order.type === 'sell')) {
      const value = Math.max(100, quote(view, order.firmId));
      order = { ...order, limit: Math.round(value * (1 + (order.type === 'buy' ? margin : -margin))) };
    }
    if (order.type === 'sell') {
      // A large position is sold in as big a block as the market fund can pay for.
      for (let shares = order.shares; shares > 0; shares--) {
        if (checkOrders(view, 'player', [...orders, { ...order, shares }]).ok) {
          orders.push({ ...order, shares });
          break;
        }
      }
      continue;
    }
    if (order.type !== 'buy') {
      if (checkOrders(view, 'player', [...orders, order]).ok) orders.push(order);
      continue;
    }
    const supply = margin === undefined ? holding(view, order.firmId, 'marketFund') : 100;
    for (let shares = Math.min(order.shares, supply); shares > 0; shares--) {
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

/** Price change over the last `weeks` weeks. */
const momentum = (view: PublicView, id: string, weeks: number) => {
  const history = view.valuationHistory.slice(-(weeks + 1));
  const first = history[0][id].price;
  return first > 0 ? quote(view, id) / first - 1 : 0;
};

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
  patient: {
    label: 'Losowy wybór bez przetasowań (kup i trzymaj)',
    run: (view, seed) => {
      const rng = rngFor(seed, 'patient-strategy', view.turn);
      const wanted = Array.from({ length: 3 }, () => buy(ids[Math.floor(rng() * ids.length)], 4 + Math.floor(rng() * 8)));
      return view.turn <= 4 ? take(view, wanted) : [];
    },
  },
  oneStock: {
    label: 'Wszystko w jedną losową spółkę',
    run: (view, seed) => {
      const id = ids[Math.floor(rngFor(seed, 'one-stock')() * ids.length)];
      return view.turn <= 3 ? take(view, [buy(id, 100)]) : [];
    },
  },
  momentum: {
    label: 'Pogoń za wzrostem (kupuje po zwyżce, sprzedaje po spadku)',
    run: (view) => {
      if (view.turn < 2) return [];
      const sales = ids.filter((id) => owned(view, id) > 0 && momentum(view, id, 1) < -0.02).map((id) => sell(id, owned(view, id)));
      const purchases = ranked((id) => momentum(view, id, 2))
        .filter((id) => momentum(view, id, 2) > 0.02)
        .map((id) => buy(id, 15));
      return take(view, [...sales, ...purchases]);
    },
  },
  badTiming: {
    label: 'Zły moment (Nord przed awarią, sprzedaż w dołku)',
    run: (view) => {
      if (view.turn <= 3) return take(view, [buy('nord', 14), buy('atlas', 10), buy('terra', 10)]);
      if (view.turn === 7) return take(view, ids.filter((id) => owned(view, id) > 0).map((id) => sell(id, owned(view, id))));
      return [];
    },
  },
  neglect: {
    label: 'Przejęcie i wstrzymana konserwacja',
    run: (view) => {
      const wanted: Order[] = [];
      for (const id of ['terra', 'titan']) {
        const firm = view.firms[id];
        if (firm.controller !== 'player') {
          wanted.push(buy(id, Math.min(26, rulesOf(view).market.controlThreshold - owned(view, id))));
        } else if (firm.policy.dividend !== 'maximize' || (rulesOf(view).maintenance.enabled && firm.policy.maintenance !== 'none')) {
          wanted.push({
            type: 'policy', firmId: id, dividend: 'maximize', outputLimitPct: 100,
            maintenance: rulesOf(view).maintenance.enabled ? 'none' : 'standard',
          });
        }
      }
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
            wanted.push({ type: 'policy', firmId: id, dividend: 'maximize', outputLimitPct: 50, maintenance: 'standard' });
          }
        } else wanted.push(buy(id, Math.min(26, rulesOf(view).market.controlThreshold - owned(view, id))));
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
        if (view.firms[id].controller !== 'player') {
          wanted.push(buy(id, Math.min(26, rulesOf(view).market.controlThreshold - owned(view, id))));
        }
        else if (view.firms[id].policy.dividend !== 'maximize') {
          wanted.push({ type: 'policy', firmId: id, dividend: 'maximize', outputLimitPct: 100, maintenance: 'standard' });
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
      const { market, ai } = rulesOf(view);
      const net = (id: string) =>
        outlook[id].expected - (buyCost(market, quote(view, id), 10) / (10 * quote(view, id)) - 1) - market.halfSpread;
      const purchases = ranked(net)
        .filter((id) => net(id) > (0.03 * ai.returnScale) / 0.2 && outlook[id].expected > 0)
        .map((id) => buy(id, 12));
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

/* Strategies for the living economy (DOM-01). All of them use public news only. */

const sellAll = (view: PublicView, targets: string[]) =>
  targets.filter((id) => owned(view, id) > 0).map((id) => sell(id, owned(view, id)));

/** Companies named by a bad signal of at least the given odds. */
function threatenedFirms(view: PublicView, odds: number): Set<string> {
  const balance = rulesOf(view);
  const result = new Set<string>();
  for (const threat of threats(balance, view)) {
    if (threat.probability < odds) continue;
    const good =
      threat.type !== 'failure' && isFavourable(balance.dynamics!.shocks[threat.type]);
    if (!good) threat.concerned.forEach((id) => result.add(id));
  }
  return result;
}

/** Firms whose failure ended in the last `back` weeks (0 = just now). */
const repaired = (view: PublicView, back: number) =>
  view.news
    .filter((n) => n.event?.type === 'failure' && n.event.phase === 'resolved' && n.turn === view.turn - back)
    .map((n) => n.event!.firmIds[0]);

/** The analyst of the supply chain, with a chosen faith in published signals. */
function analyst(view: PublicView, trust: number): Order[] {
  const profile = { ...PERSONALITIES.voss, trust: { low: trust, elevated: trust }, forecastError: 0 };
  const { outlook } = assess(view, profile);
  const sales = ids
    .filter((id) => owned(view, id) > 0 && outlook[id].expected < 0)
    .map((id) => sell(id, owned(view, id)));
  const { market, ai } = rulesOf(view);
  const net = (id: string) =>
    outlook[id].expected - (buyCost(market, quote(view, id), 10) / (10 * quote(view, id)) - 1) - market.halfSpread;
  const purchases = ranked(net)
    .filter((id) => net(id) > (0.03 * ai.returnScale) / 0.2 && outlook[id].expected > 0)
    .map((id) => buy(id, 12));
  return take(view, [...sales, ...purchases]);
}

function owner(maintenance: MaintenanceLevel) {
  return (view: PublicView): Order[] => {
    const wanted: Order[] = [];
    for (const id of ['terra', 'titan']) {
      const firm = view.firms[id];
      if (firm.controller !== 'player') {
        wanted.push(buy(id, Math.min(26, rulesOf(view).market.controlThreshold - owned(view, id))));
      } else if (firm.policy.dividend !== 'maximize' || firm.policy.maintenance !== maintenance) {
        wanted.push({ type: 'policy', firmId: id, dividend: 'maximize', outputLimitPct: 100, maintenance });
      }
    }
    return take(view, wanted);
  };
}

export const LIVING_STRATEGIES: Record<string, { label: string; run: Strategy }> = {
  analystLive: { label: 'Analityk: prognoza z sygnałami', run: (view) => analyst(view, 0.55) },
  analystBlind: { label: 'Analityk: prognoza bez sygnałów', run: (view) => analyst(view, 0) },
  signals: {
    label: 'Uciekaj przed sygnałami, reszta wg rentowności',
    run: (view) => {
      const bad = threatenedFirms(view, 0.3);
      const struck = new Set(view.events!.filter((e) => e.type === 'failure').map((e) => e.firmIds[0]));
      const picks = ranked((id) => earningsYield(view, id)).filter((id) => !bad.has(id) && !struck.has(id));
      return take(view, [...sellAll(view, [...bad]), ...picks.map((id) => buy(id, 8))]);
    },
  },
  rebound: {
    label: 'Kupuj po naprawie, sprzedaj po 4 tygodniach',
    run: (view) => {
      const due = repaired(view, 4);
      return take(view, [...sellAll(view, due), ...repaired(view, 0).map((id) => buy(id, 20))]);
    },
  },
  reboundControl: {
    label: 'Kontrola: ten sam rytm, losowa spółka',
    run: (view, seed) => {
      const pick = (week: number) => ids[Math.floor(rngFor(seed, 'rebound-control', week)() * ids.length)];
      const due = repaired(view, 4).map(() => pick(view.turn - 4));
      return take(view, [...sellAll(view, due), ...repaired(view, 0).map(() => buy(pick(view.turn), 20))]);
    },
  },
  ownerNone: { label: 'Właściciel bez konserwacji', run: owner('none') },
  ownerReduced: { label: 'Właściciel: konserwacja ograniczona', run: owner('reduced') },
  ownerStandard: { label: 'Właściciel: konserwacja standardowa', run: owner('standard') },
  ownerIntensive: { label: 'Właściciel: konserwacja wzmożona', run: owner('intensive') },
};
Object.assign(STRATEGIES, LIVING_STRATEGIES);

export const playerOrders = (name: string) => (state: GameState) => STRATEGIES[name].run(publicView(state), state.seed);
