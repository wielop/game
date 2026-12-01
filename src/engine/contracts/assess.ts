/**
 * FIN-05: what terms are worth to one side, from published prices and shortages
 * and the company's own position. Boards decide with it and the player sees the
 * same figures; nothing here knows the future.
 */
import type { Balance } from '../config/balance';
import { profile } from '../corp/profile';
import { unitVariableCost } from '../production';
import { clamp, toQty } from '../resources';
import type { BySector, Cents, ContractState, ContractTerms, CyclePhase, FirmId, FirmState, GameState, SectorId } from '../types';
import { committedOf, related } from './books';
import { prepaymentOf } from './terms';

export interface MarketContext {
  turn: number;
  accounts: GameState['accounts'];
  shares: GameState['shares'];
  firms: GameState['firms'];
  prices: BySector<Cents>;
  priceHistory: GameState['priceHistory'];
  sectorReports: GameState['sectorReports'];
  contracts?: ContractState;
  /** The published phase of the business cycle. */
  phase?: CyclePhase;
}

/** Cost of money used to judge prepayments, per week. */
const CAPITAL_COST = 0.005;
/** FIN-07: what a week of deferred payment is worth, as a share of the price. */
const WAIT_VALUE = 0.0025;

export interface PriceOutlook {
  /** Today's reference price and the cautious expectation for the coming quarter. */
  now: Cents;
  expected: Cents;
  /** Change over the last eight weeks. */
  trend: number;
  /** Share of orders nobody served lately. */
  shortage: number;
}

/** What the published phase of the cycle adds to the expected price. */
const CYCLE: Record<CyclePhase, number> = { expansion: 0.01, slowdown: -0.01, recession: -0.025, recovery: 0.005 };

export function priceOutlook(context: Pick<MarketContext, 'prices' | 'priceHistory' | 'sectorReports' | 'phase'>, product: SectorId): PriceOutlook {
  const now = context.prices[product];
  const then = context.priceHistory[Math.max(0, context.priceHistory.length - 9)]?.[product] ?? now;
  const weeks = context.sectorReports.slice(-8);
  let desired = 0;
  let unmet = 0;
  for (const week of weeks) {
    const flow = week[product];
    desired += flow.desired;
    unmet += Math.max(0, flow.desired - flow.delivered - (flow.imported ?? 0));
  }
  const trend = now / Math.max(1, then) - 1;
  const shortage = desired > 0 ? unmet / desired : 0;
  const { phase } = context;
  const drift = clamp(trend * 0.5, -0.08, 0.08) + 0.15 * clamp(shortage, 0, 0.4) + (phase ? CYCLE[phase] : 0);
  return { now, trend, shortage, expected: Math.round(now * (1 + drift)) };
}

const recent = (firm: FirmState) => {
  const reports = firm.reports.slice(-8);
  const capacity = reports.reduce((a, r) => a + r.capacity, 0);
  return {
    utilisation: capacity > 0 ? reports.reduce((a, r) => a + r.output, 0) / capacity : 0.85,
    starved: reports.length ? reports.filter((r) => r.limiting === 'cash').length / reports.length : 0,
    short: (input: SectorId) => (reports.length ? reports.filter((r) => r.limiting === input).length / reports.length : 0),
  };
};

export interface TermsValue {
  /** Advantage over the open market as a share of the expected price; negative = worse. */
  score: number;
  parts: { label: string; value: number }[];
  /** A reason to refuse whatever the price. */
  refuse?: string;
}

export function valueTerms(
  balance: Balance,
  context: MarketContext,
  side: 'seller' | 'buyer',
  seller: FirmId,
  buyer: FirmId,
  terms: ContractTerms,
  skip?: string,
): TermsValue {
  const s = context.firms[seller];
  const b = context.firms[buyer];
  const outlook = priceOutlook(context, terms.product);
  const price = terms.pricing.type === 'fixed' ? terms.pricing.price : outlook.expected * terms.pricing.multiplier;
  const sign = side === 'buyer' ? 1 : -1;
  const parts: TermsValue['parts'] = [];
  const add = (label: string, value: number) => {
    if (Math.abs(value) >= 0.0005) parts.push({ label, value });
  };
  let refuse: string | undefined;
  add('cena wobec spodziewanej rynkowej', (sign * (outlook.expected - price)) / Math.max(1, outlook.expected));
  if (terms.pricing.type === 'fixed') add('ryzyko ceny stałej', -0.008 * Math.min(2, terms.weeks / 26));
  const money = terms.prepay * Math.min(52, terms.weeks) * CAPITAL_COST * 0.5;
  if (side === 'buyer') {
    const use = recent(b);
    const lack = Math.max(outlook.shortage, use.short(terms.product));
    add('pewność dostaw', Math.min(0.08, 0.35 * lack) * (terms.reserved ? 1.5 : 1));
    add('koszt przedpłaty', -money);
    const downturn = context.phase === 'recession' ? 2 : 1;
    add('mniejsza elastyczność', downturn * (-0.004 - terms.idleFee * Math.max(0, 0.85 - use.utilisation) * 0.3));
    if (s.arrears > 0 || (s.owed ?? 0) > context.accounts[seller]) add('kłopoty dostawcy', -0.04 - 0.1 * terms.prepay);
    add('kara za niedostawę', 0.03 * terms.penalty);
    const prepayment = prepaymentOf(terms, context.prices);
    if (prepayment > context.accounts[buyer] * 0.5) refuse = 'przedpłata pochłonęłaby ponad połowę gotówki';
    if (b.arrears > 0 && prepayment > 0) refuse = 'spółka zalega z płatnościami i nie płaci z góry';
    if (terms.credit) {
      const short = context.accounts[buyer] < 6 * profile(balance, b).fixedCost ? 2 : 1;
      add('czas na zapłatę', WAIT_VALUE * terms.credit * short);
    }
  } else {
    const use = recent(s);
    const plant = profile(balance, s);
    const cost = unitVariableCost(balance, plant.sector, context.prices, 1, plant);
    if (price < cost * 1.03) refuse = 'cena nie pokrywa kosztów produkcji';
    add('stały odbiór przy wolnych mocach', Math.min(0.06, Math.max(0, 0.95 - use.utilisation) * 0.2));
    const cashShort = context.accounts[seller] < 3 * plant.fixedCost + (s.arrears ?? 0) ? 3 : 1;
    add('pieniądze z góry', money * cashShort);
    const capacity = toQty(plant.units);
    const booked = (committedOf(context.contracts, seller, context.turn, skip) + terms.weekly) / Math.max(1, capacity);
    add('ryzyko niewykonania', -Math.max(0, booked - 0.55) * 0.12 - (s.condition < 800_000 ? 0.02 : 0) - 0.02 * terms.penalty);
    if (use.utilisation > 0.95 && outlook.shortage > 0.05) add('utracona sprzedaż rynkowa', -0.02);
    if (b.arrears > 0) add('kłopoty odbiorcy', -0.08);
    add('opłata za nieodebrane', 0.02 * terms.idleFee);
    if (terms.credit) {
      add('czekanie na zapłatę', -WAIT_VALUE * terms.credit * cashShort);
      const weak = b.reports.slice(-8).filter((r) => r.ebitda < 0).length / 8;
      add('ryzyko niezapłacenia', -(0.002 + 0.03 * weak + (b.condition < 800_000 ? 0.01 : 0)) * Math.min(1, terms.credit / 4));
      if (cashShort > 1 && terms.credit >= 4) refuse ??= 'potrzebuje pieniędzy teraz i nie może czekać';
    }
  }
  // Between related companies only the market itself may decide; nothing else is gained.
  if (related(balance, context, seller, buyer)) add('współpraca w grupie', 0.008);
  return { score: parts.reduce((a, p) => a + p.value, 0), parts, ...(refuse ? { refuse } : {}) };
}
