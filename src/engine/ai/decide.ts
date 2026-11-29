/**
 * Utility-based decisions:
 *   score = return + strategy + synergy + dip - risk - liquidity - concentration - cost
 * every component normalised to roughly [-1, 1] and weighted per personality.
 * Orders pass through the same validation as the player's.
 */
import type { Balance } from '../config/balance';
import { getBalance } from '../config/versions';
import { FIRMS, firmConfig } from '../config/world';
import { FULL_CONDITION } from '../maintenance';
import { cashReserve } from '../dividends';
import { buyCost, holding, sellProceeds } from '../exchange';
import { forecast, type Forecast } from '../forecast';
import { checkOrders } from '../orders';
import { rngFor, type Rng } from '../random';
import { clamp, sum } from '../resources';
import { investorWealth } from '../scoring';
import {
  OUTPUT_LIMITS,
  type AiMemory,
  type DividendPolicy,
  type FirmId,
  type FirmPolicy,
  type InvestorId,
  type MaintenanceLevel,
  type Order,
} from '../types';
import type { PublicView } from '../view';
import { beliefs, type Belief } from './beliefs';
import { PERSONALITIES, type AiInvestorId, type Personality } from './personalities';

export interface AiDecision {
  order: Order;
  reason: string;
}

export interface FirmOutlook {
  /** Probability-weighted return over the horizon. */
  expected: number;
  /** Return if nothing goes wrong. */
  calm: number;
  /** Probability-weighted loss versus the calm case. */
  downside: number;
  /** Largest shock behind the downside. */
  cause?: Belief;
}

export interface Assessment {
  horizon: number;
  beliefs: Belief[];
  outlook: Record<FirmId, FirmOutlook>;
}

const pct = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(0)}%`;
const share = (v: number) => `${Math.round(v * 100)}%`;

/**
 * All return thresholds are calibrated for the classic economy and stretched or
 * shrunk with the typical return of the balance in use.
 */
const scaleOf = (balance: Balance): number => balance.ai.returnScale / 0.2;

/** A career has no last week. */
const weeksRemaining = (view: PublicView): number =>
  view.rules.turns === null ? Number.MAX_SAFE_INTEGER : view.rules.turns - view.turn + 1;

/** `judgement` supplies the personal estimation error; omitted = no error. */
export function assess(view: PublicView, p: Personality, judgement?: (firmId: FirmId) => Rng): Assessment {
  const weeksLeft = weeksRemaining(view);
  const balance = getBalance(view.balanceVersion);
  const horizon = clamp(p.horizon + balance.ai.extraHorizon, 1, weeksLeft);
  const calm = forecast(view, { horizon });
  const known = beliefs(view.news, view.turn, p);
  const shocked: { belief: Belief; result: Forecast }[] = known.map((belief) => ({
    belief,
    result: forecast(view, { horizon, shocks: [belief] }),
  }));
  const outlook: Record<FirmId, FirmOutlook> = {};
  for (const { id } of FIRMS) {
    const base = calm.firms[id].totalReturn;
    let expected = base;
    let downside = 0;
    let cause: Belief | undefined;
    let strongest = 0;
    for (const { belief, result } of shocked) {
      // Without second-order analysis only the troubled firm itself is repriced.
      if (!p.secondOrder && belief.firmId !== id) continue;
      const delta = belief.probability * (result.firms[id].totalReturn - base);
      expected += delta;
      if (delta < 0) downside -= delta;
      if (Math.abs(delta) > strongest) {
        strongest = Math.abs(delta);
        cause = belief;
      }
    }
    const error = judgement ? p.forecastError * scaleOf(balance) * (2 * judgement(id)() - 1) : 0;
    outlook[id] = {
      expected: expected + error,
      calm: base + error,
      downside,
      cause: strongest > 0.02 * scaleOf(balance) ? cause : undefined,
    };
  }
  return { horizon, beliefs: known, outlook };
}

function causeText(cause: Belief | undefined, effect: number): string {
  if (!cause) return '';
  const name = firmConfig(cause.firmId).name;
  if (cause.status === 'active') {
    return effect < 0
      ? ` Uwzględnia straty z trwającej awarii ${name}.`
      : ` Liczy na korzyści z trwającej awarii ${name}.`;
  }
  const chance = share(cause.probability);
  return effect < 0
    ? ` Ryzyko awarii ${name} ocenia na ${chance}.`
    : ` Gra pod możliwą awarię ${name} (ocena ${chance}).`;
}

/** How far the price is below its recent high, 0..1 (1 = 20% or more). */
function dipScore(view: PublicView, firmId: FirmId): { score: number; drop: number } {
  const history = view.valuationHistory.slice(-6).map((v) => v[firmId].price);
  const peak = Math.max(...history);
  const drop = peak > 0 ? (peak - history[history.length - 1]) / peak : 0;
  return { score: clamp(drop / 0.2, 0, 1), drop };
}

interface Candidate {
  order: Extract<Order, { type: 'buy' | 'sell' }>;
  score: number;
  reason: string;
}

export function decide(
  view: PublicView,
  investorId: InvestorId,
  memory: AiMemory | undefined,
  /** Seed of this participant's estimation errors. It carries no information about the world. */
  judgementSeed: string,
): { decisions: AiDecision[]; memory: AiMemory } {
  const p = PERSONALITIES[investorId as AiInvestorId];
  const previous: AiMemory = memory ?? { lastBuy: {}, lastSell: {}, mode: 'accumulate' };
  const next: AiMemory = {
    lastBuy: { ...previous.lastBuy },
    lastSell: { ...previous.lastSell },
    mode: previous.mode,
  };
  const balance = getBalance(view.balanceVersion);
  const k = scaleOf(balance);
  const assessment = assess(view, p, (firmId) => rngFor(judgementSeed, view.turn, firmId));
  const { outlook, horizon } = assessment;
  const weeksLeft = weeksRemaining(view);

  const threatened = assessment.beliefs.some((b) => b.status === 'warning' && b.probability >= 0.35);
  const struck = assessment.beliefs.some((b) => b.status === 'active');
  next.mode = threatened ? 'defensive' : struck ? 'recovery' : 'accumulate';

  const quotes = view.valuationHistory[view.valuationHistory.length - 1];
  const wealth = Math.max(1, investorWealth(view, investorId).realizable);
  const cash = view.accounts[investorId];
  const reserveShare = next.mode === 'defensive' ? p.defensiveReserve : p.reserve;
  const reserve = Math.round(wealth * reserveShare);

  const decisions: AiDecision[] = [];
  const slots = () => balance.rules.actionsPerTurn - decisions.length;
  const usedFirms = new Set<FirmId>();

  // Management of controlled companies.
  const policy = bestPolicy(view, investorId, previous, cash < reserve);
  if (policy) {
    decisions.push(policy);
    next.lastBuy[`policy:${policy.order.firmId}`] = view.turn;
  }

  // Sales first: they fund purchases of the same week.
  const sales: Candidate[] = [];
  const bestAlternative = Math.max(
    0,
    ...FIRMS.filter((f) => holding(view, f.id, 'marketFund') > 0).map((f) => outlook[f.id].expected),
  );
  const cashShort = cash < wealth * 0.15;
  for (const { id, name } of FIRMS) {
    const owned = holding(view, id, investorId);
    if (owned === 0) continue;
    const o = outlook[id];
    const recentlyBought = view.turn - (previous.lastBuy[id] ?? -99) <= 2;
    // Giving up a controlling stake needs a real threat.
    const controlGuard = p.seeksControl && owned >= balance.market.controlThreshold ? 0.4 : 0;
    for (const shares of [...new Set([owned, Math.ceil(owned / 2)])]) {
      const proceeds = sellProceeds(balance.market, quotes[id].price, shares);
      const cost = 1 - proceeds / Math.max(1, quotes[id].price * shares);
      const risk = clamp(o.downside / (0.15 * k), 0, 1);
      const liquidity = cash < reserve ? clamp((reserve - cash) / reserve, 0, 1) : 0;
      const expectingLoss = o.expected < p.hurdle * k;
      // Two separate motives: getting out of a loser, or freeing cash for a far better idea.
      const exit = expectingLoss
        ? p.weights.ret * clamp((p.hurdle * k - o.expected) / (0.1 * k), 0, 1) + p.weights.risk * risk
        : 0;
      const rotation = cashShort ? clamp((bestAlternative - o.expected - 0.25 * k) / (0.3 * k), 0, 1) : 0;
      const score =
        Math.max(exit, rotation) +
        p.weights.liquidity * liquidity -
        p.weights.cost * (cost / 0.1) -
        controlGuard -
        (recentlyBought && risk < 0.3 ? 0.6 : 0);
      if (score <= p.sellThreshold) continue;
      const why =
        liquidity > 0.5
          ? 'Uzupełnia rezerwę gotówki.'
          : expectingLoss
            ? `Prognoza na ${horizon} tyg.: ${pct(o.expected)}.`
            : `Przenosi kapitał: lepsze okazje dają ${pct(bestAlternative)} wobec ${pct(o.expected)}.`;
      sales.push({
        order: { type: 'sell', firmId: id, shares },
        score,
        reason: `Sprzedaje ${shares} ud. ${name}. ${why}${o.expected < o.calm ? causeText(o.cause, -1) : ''}`,
      });
    }
  }
  let budget = cash;
  // The market fund can only buy back what it can pay for.
  let fundCash = view.accounts.marketFund;
  for (const sale of sales.sort((a, b) => b.score - a.score)) {
    if (slots() <= 0) break;
    const { firmId } = sale.order;
    if (usedFirms.has(firmId)) continue;
    let shares = sale.order.shares;
    while (shares > 0 && sellProceeds(balance.market, quotes[firmId].price, shares) > fundCash) shares--;
    if (shares === 0) continue;
    usedFirms.add(firmId);
    const proceeds = sellProceeds(balance.market, quotes[firmId].price, shares);
    decisions.push({
      order: { ...sale.order, shares },
      reason: shares === sale.order.shares ? sale.reason : sale.reason.replace(/^Sprzedaje \d+/, `Sprzedaje ${shares}`),
    });
    fundCash -= proceeds;
    budget += proceeds;
    next.lastSell[firmId] = view.turn;
  }

  // Purchases, one at a time so that every choice sees the remaining cash.
  while (slots() > 0) {
    let best: (Candidate & { amount: number }) | undefined;
    for (const { id, name, sector } of FIRMS) {
      if (usedFirms.has(id)) continue;
      const price = quotes[id].price;
      const available = holding(view, id, 'marketFund');
      const owned = holding(view, id, investorId);
      if (price <= 0 || available === 0) continue;
      const toControl = balance.market.controlThreshold - owned;
      const sizes = new Set(p.buySizes);
      if (p.seeksControl && toControl > 0 && owned >= 15) sizes.add(toControl);
      for (const size of sizes) {
        let shares = Math.min(size, available);
        // Take a smaller block when the preferred one does not fit.
        while (shares > 3 && buyCost(balance.market, price, shares) > budget - reserve) shares--;
        const amount = buyCost(balance.market, price, shares);
        if (amount > budget - reserve) continue;
        const o = outlook[id];
        const entryCost = amount / (price * shares) - 1;
        const net = o.expected - entryCost - balance.market.halfSpread;
        const position = (price * (owned + shares)) / wealth;
        const preferred = p.preferredSectors.includes(sector) ? 0.4 : 0;
        // A controlling stake only matters if it is reachable and there is time to use it.
        const remainingCost = buyCost(balance.market, price, Math.max(0, toControl - shares));
        const reachable = clamp(1 - remainingCost / wealth, 0, 1);
        const control =
          p.seeksControl && toControl > 0 && preferred > 0 && weeksLeft >= 4
            ? reachable * (0.5 + clamp((owned + shares) / balance.market.controlThreshold, 0, 1))
            : 0;
        const overshoot = p.seeksControl && owned >= balance.market.controlThreshold ? 0.5 : 0;
        const synergy = FIRMS.some(
          (f) =>
            f.id !== id &&
            holding(view, f.id, investorId) >= 10 &&
            (f.sector === sector || sector in balance.sectors[f.sector].recipe),
        )
          ? 0.5
          : 0;
        const dip = dipScore(view, id);
        const w = p.weights;
        const score =
          w.ret * clamp(net / (0.2 * k), -1, 1) +
          w.strategic * (preferred + control - overshoot) +
          w.synergy * synergy +
          w.dip * (net > 0 ? dip.score : 0) -
          w.risk * clamp(o.downside / (0.15 * k), 0, 1) -
          w.liquidity * clamp((reserve * 1.5 - (budget - amount)) / Math.max(1, reserve * 1.5), 0, 1) * 0.5 -
          w.concentration * clamp((position - p.maxPosition) / 0.25, 0, 1) -
          w.cost * clamp(entryCost / 0.1, 0, 1);
        const mayBuy = net > 0 || (control > 0 && net > -0.05 * k);
        if (!mayBuy || score <= p.buyThreshold) continue;
        if (view.turn - (previous.lastSell[id] ?? -99) <= 1) continue;
        const notes = [`Prognoza na ${horizon} tyg.: ${pct(net)} po kosztach.`];
        if (control > 0) notes.push(`Buduje pakiet kontrolny (${owned + shares}/${balance.market.controlThreshold}).`);
        if (w.dip > 0.5 && dip.drop > 0.04) notes.push(`Kurs ${share(dip.drop)} poniżej niedawnego szczytu.`);
        const effect = o.expected - o.calm;
        const candidate = {
          order: { type: 'buy' as const, firmId: id, shares },
          amount,
          score,
          reason: `Kupuje ${shares} ud. ${name}. ${notes.join(' ')}${causeText(o.cause, effect)}`,
        };
        if (!best || score > best.score) best = candidate;
      }
    }
    if (!best) break;
    usedFirms.add(best.order.firmId);
    decisions.push({ order: best.order, reason: best.reason });
    budget -= best.amount;
    next.lastBuy[best.order.firmId] = view.turn;
  }

  const check = checkOrders(view, investorId, decisions.map((d) => d.order));
  if (!check.ok) throw new Error(`AI ${investorId} produced invalid orders: ${check.errors.join(' ')}`);
  return { decisions, memory: next };
}

const UPKEEP_NAMES: Record<MaintenanceLevel, string> = {
  none: 'wstrzymana',
  reduced: 'ograniczona',
  standard: 'standardowa',
  intensive: 'wzmożona',
};

/** Repairs a worn asset; postpones part of the upkeep only when short of cash. */
function upkeepChoice(balance: Balance, condition: number, needsCash: boolean): MaintenanceLevel {
  const m = balance.maintenance;
  if (!m.enabled) return 'standard';
  if (condition < m.intensiveBelow * FULL_CONDITION) return 'intensive';
  return needsCash ? 'reduced' : 'standard';
}

/** Picks the output limit that maximises the owner's projected holdings. */
function bestPolicy(
  view: PublicView,
  investorId: InvestorId,
  memory: AiMemory,
  needsCash: boolean,
): AiDecision | undefined {
  const p = PERSONALITIES[investorId as AiInvestorId];
  const balance = getBalance(view.balanceVersion);
  const horizon = clamp(p.horizon + balance.ai.extraHorizon, 1, weeksRemaining(view));
  const quotes = view.valuationHistory[view.valuationHistory.length - 1];
  const ownValue = (result: Forecast) =>
    sum(
      FIRMS.map(
        (f) => holding(view, f.id, investorId) * (result.firms[f.id].price + result.firms[f.id].dividends),
      ),
    );
  for (const { id, name } of FIRMS) {
    const firm = view.firms[id];
    if (firm.controller !== investorId) continue;
    const urgent =
      balance.maintenance.enabled &&
      firm.policy.outputLimitPct < 100 &&
      firm.condition < balance.maintenance.fullPerformance * FULL_CONDITION;
    if (!urgent && view.turn - (memory.lastBuy[`policy:${id}`] ?? -99) <= 2) continue;
    const dividend: DividendPolicy = needsCash || p.seeksControl ? 'maximize' : 'standard';
    const maintenance = upkeepChoice(balance, firm.condition, needsCash);
    // A worn or cash-starved plant is never throttled: it could not pay for its recovery.
    const fragile =
      balance.maintenance.enabled &&
      (firm.condition < balance.maintenance.fullPerformance * FULL_CONDITION ||
        view.accounts[id] < cashReserve(balance, id, view.prices) / 2);
    const limits = fragile ? ([100] as const) : OUTPUT_LIMITS;
    const values = limits.map((outputLimitPct) => {
      const candidate: FirmPolicy = { dividend, outputLimitPct, maintenance };
      const result = forecast(view, { horizon, policies: { [id]: candidate } });
      // With upkeep to pay, a limit that leaves the plant loss-making is not an option.
      const ruinous =
        balance.maintenance.enabled && outputLimitPct < 100 && result.firms[id].ebitda.some((v) => v <= 0);
      return { policy: candidate, value: ruinous ? -Infinity : ownValue(result) };
    });
    const current = ownValue(forecast(view, { horizon }));
    const best = values.reduce((a, b) => (b.value > a.value ? b : a));
    const changesLimit = best.policy.outputLimitPct !== firm.policy.outputLimitPct;
    // A fragile plant is returned to full output regardless of the forecast gain.
    const worthIt = !changesLimit || fragile || best.value > current + quotes[id].price;
    const chosen: FirmPolicy = worthIt
      ? best.policy
      : { dividend, outputLimitPct: firm.policy.outputLimitPct, maintenance };
    if (
      chosen.dividend === firm.policy.dividend &&
      chosen.outputLimitPct === firm.policy.outputLimitPct &&
      chosen.maintenance === firm.policy.maintenance
    ) {
      continue;
    }
    const reasons = [];
    if (chosen.outputLimitPct !== firm.policy.outputLimitPct) {
      reasons.push(`limit produkcji ${chosen.outputLimitPct}% daje w prognozie wyższą wartość jego pakietów`);
    }
    if (chosen.dividend !== firm.policy.dividend) {
      reasons.push('wypłaca nadwyżkową gotówkę jako dywidendę dla wszystkich udziałowców');
    }
    if (chosen.maintenance !== firm.policy.maintenance) {
      reasons.push(`konserwacja: ${UPKEEP_NAMES[chosen.maintenance]} (stan techniczny ${share(firm.condition / FULL_CONDITION)})`);
    }
    return {
      order: { type: 'policy', firmId: id, ...chosen },
      reason: `Zarządza ${name}: ${reasons.join('; ')}.`,
    };
  }
  return undefined;
}
