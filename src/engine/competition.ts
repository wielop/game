/**
 * CORP-02: companies compete. Each sets its own offer price, buyers choose
 * suppliers by price, reliability, past dealings and preference, and capacity
 * limits who can actually serve them. Pure functions; money moves elsewhere.
 */
import type { Balance } from './config/balance';
import type { Profile } from './corp/profile';
import { pow } from './math';
import { clamp } from './resources';
import type { Cents, FirmId, FirmPolicy, FirmReport, PricingPolicy, Qty, SourcingPolicy } from './types';

export interface CompetitionRules {
  /** Price sensitivity of buyers: weight = (reference / offer) ^ sensitivity. */
  households: number;
  external: number;
  investment: number;
  sourcing: Record<SourcingPolicy, { price: number; reliability: number; size: number }>;
  /** Extra weight of a supplier for the share it had in the buyer's purchases last week. */
  loyalty: number;
  /** Weight multiplier of the supplier an owner names. */
  preferred: number;
  /** Offers stay within these multiples of the sector's reference price. */
  automaticBand: [number, number];
  manualBand: [number, number];
  /** Largest weekly change of an automatic price, as a share. */
  maxStep: number;
  /** Automatic prices keep at least this margin over the variable cost. */
  floorMargin: number;
  /** Load (demand over capacity) an automatic policy aims at. */
  targetLoad: number;
  /** Offer aimed at by the margin and market-share policies, over the reference. */
  marginPremium: number;
  shareDiscount: number;
  /** How much the reference price follows the average price actually paid. */
  referenceFollow: number;
  /** Weeks the reliability of a supplier is measured over. */
  reliabilityWeeks: number;
}

export const COMPETITION: CompetitionRules = {
  households: 5,
  external: 9,
  investment: 6,
  sourcing: {
    cheapest: { price: 14, reliability: 1, size: 1 },
    reliable: { price: 4, reliability: 8, size: 1 },
    balanced: { price: 8, reliability: 3, size: 1 },
    preferred: { price: 8, reliability: 2, size: 1 },
    diversified: { price: 4, reliability: 2, size: 0.3 },
  },
  loyalty: 0.6,
  preferred: 5,
  automaticBand: [0.78, 1.28],
  manualBand: [0.5, 1.6],
  maxStep: 0.05,
  floorMargin: 0.02,
  targetLoad: 0.88,
  marginPremium: 1.05,
  shareDiscount: 0.93,
  referenceFollow: 0.3,
  reliabilityWeeks: 8,
};

export const PRICING_POLICIES: PricingPolicy[] = ['auto', 'margin', 'share', 'stable', 'manual'];
export const SOURCING_POLICIES: SourcingPolicy[] = ['balanced', 'cheapest', 'reliable', 'preferred', 'diversified'];

/**
 * How dependably a company delivered what it set out to produce, and how much
 * of its plant was usable. A week without orders counts as no failure.
 */
export function reliability(rules: CompetitionRules, reports: FirmReport[], units: number): number {
  const recent = reports.slice(-rules.reliabilityWeeks);
  if (recent.length === 0) return 1;
  let fill = 0;
  let stable = 0;
  for (const r of recent) {
    fill += r.planned > 0 ? Math.min(1, r.output / r.planned) : 1;
    stable += Math.min(1, r.capacity / (units * 1_000_000));
  }
  return Math.round((0.7 * (fill / recent.length) + 0.3 * (stable / recent.length)) * 1000) / 1000;
}

/** Demand directed at the company against its capacity last week. */
export function loadOf(reports: FirmReport[]): number {
  const last = reports[reports.length - 1];
  if (!last || last.capacity <= 0) return 0.86;
  return (last.requested ?? last.output) / last.capacity;
}

/**
 * The offer price of the coming week, set from what was public at its start: the
 * reference price, the company's own costs, its last price and its last load.
 */
export function offerPrice(
  rules: CompetitionRules,
  policy: Pick<FirmPolicy, 'pricing' | 'price'>,
  previous: Cents | undefined,
  reference: Cents,
  variableCost: Cents,
  load: number,
): Cents {
  const mode = policy.pricing ?? 'auto';
  if (mode === 'manual') {
    const wanted = policy.price ?? previous ?? reference;
    return Math.round(clamp(wanted, rules.manualBand[0] * reference, rules.manualBand[1] * reference));
  }
  const last = previous ?? reference;
  const pressure = clamp((load - rules.targetLoad) * 0.1, -0.03, 0.03) * reference;
  let target: number;
  if (mode === 'stable') target = last + clamp(reference - last, -0.01 * last, 0.01 * last);
  else if (mode === 'margin') {
    target = last + 0.3 * (rules.marginPremium * reference - last) + (load > 0.9 ? pressure : load < 0.55 ? -0.015 * reference : 0);
  } else if (mode === 'share') {
    // Cheaper than the market while there is room to sell more; a full plant gains
    // nothing from a discount and returns to the going price.
    const aim = load > 0.97 ? 0.99 : rules.shareDiscount;
    target = last + 0.5 * (aim * reference - last) + (load > 1.1 ? 0.025 * reference : 0);
  } else target = last + pressure + 0.15 * (reference - last);
  target = clamp(target, last * (1 - rules.maxStep), last * (1 + rules.maxStep));
  target = clamp(target, rules.automaticBand[0] * reference, rules.automaticBand[1] * reference);
  // No automatic price sells below the cost of making one more unit.
  return Math.round(Math.max(target, variableCost * (1 + rules.floorMargin)));
}

/** What a buyer knows about one producer of a sector. */
export interface Seller {
  id: FirmId;
  offer: Cents;
  capacity: Qty;
  reliability: number;
}

export interface Chooser {
  price: number;
  reliability: number;
  size: number;
  preferred?: FirmId;
  /** Shares of last week's purchases of this good, per supplier (0..1). */
  history?: Partial<Record<FirmId, number>>;
}

export function chooserOf(rules: CompetitionRules, kind: 'households' | 'external' | 'investment'): Chooser {
  return { price: rules[kind], reliability: 1, size: 1 };
}

/** The attraction of every seller for one buyer; zero capacity attracts nothing. */
export function attraction(
  rules: CompetitionRules,
  chooser: Chooser,
  sellers: Seller[],
  reference: Cents,
): number[] {
  return sellers.map((s) => {
    if (s.capacity <= 0) return 0;
    let weight =
      pow(s.capacity / 1_000_000, chooser.size) *
      pow(reference / s.offer, chooser.price) *
      pow(Math.max(0.2, s.reliability), chooser.reliability);
    const before = chooser.history?.[s.id];
    if (before) weight *= 1 + rules.loyalty * before;
    if (chooser.preferred === s.id) weight *= rules.preferred;
    return weight;
  });
}

export interface Purchase {
  qty: Qty;
  weights: number[];
  /** Cash available for this purchase; shared by purchases with the same object. */
  wallet: { cash: Cents };
  /** A seller the buyer may not use (itself). */
  exclude?: number;
}

/** Rounds of redirecting orders a seller could not take, before the rest is spread by supply. */
const ROUNDS = 4;

/**
 * Orders meet limited supply. Each round every buyer asks the sellers still
 * holding goods in proportion to their attraction; an oversubscribed seller
 * serves everyone in the same proportion, and the unserved part moves on.
 * Returns the units each purchase got from each seller.
 */
export function distribute(purchases: Purchase[], supply: Qty[], offers: Cents[]): Qty[][] {
  const left = purchases.map((p) => p.qty);
  const remaining = [...supply];
  const got = purchases.map(() => supply.map(() => 0));
  for (let round = 0; round <= ROUNDS; round++) {
    const asks = purchases.map((p, b) => {
      if (left[b] <= 0) return undefined;
      const weights = remaining.map((r, i) => (r <= 0 || i === p.exclude ? 0 : round === ROUNDS ? r : p.weights[i]));
      const total = weights.reduce((a, w) => a + w, 0);
      return total > 0 ? weights.map((w) => (left[b] * w) / total) : undefined;
    });
    const wanted = remaining.map((_, i) => asks.reduce((a, ask) => a + (ask?.[i] ?? 0), 0));
    const share = remaining.map((r, i) => (wanted[i] > r ? r / wanted[i] : 1));
    let moved = 0;
    purchases.forEach((p, b) => {
      const ask = asks[b];
      if (!ask) return;
      ask.forEach((amount, i) => {
        let qty = Math.min(Math.floor(amount * share[i]), remaining[i], left[b]);
        // Never more than the buyer can pay; a cent is kept for rounding.
        const affordable = Math.max(0, Math.floor(((p.wallet.cash - 1) * 1_000_000) / offers[i]));
        if (qty > affordable) qty = affordable;
        if (qty <= 0) return;
        got[b][i] += qty;
        left[b] -= qty;
        remaining[i] -= qty;
        p.wallet.cash -= Math.ceil((qty * offers[i]) / 1_000_000);
        moved += qty;
      });
    });
    if (moved === 0 && round === ROUNDS) break;
  }
  return got;
}

/** Cost per unit: variable, and with fixed costs and upkeep at a given volume. */
export function unitCosts(plant: Profile, variable: Cents, upkeep: Cents, output: Qty): { variable: Cents; total?: Cents } {
  return {
    variable,
    total: output > 0 ? Math.round(variable + ((plant.fixedCost + upkeep) * 1_000_000) / output) : undefined,
  };
}

export type Rules = NonNullable<Balance['competition']>;
