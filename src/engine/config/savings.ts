/**
 * ECO-13B: the money loop of an economy without charges on idle cash. The former
 * market fund is split into a market maker and a household savings fund, foreign
 * owners hold part of the companies, part of the running costs is bought at home
 * and foreigners order exports with the money they actually have.
 */
import type { Cents } from '../types';

export interface SavingsRules {
  /** Shares out of every 100 of the former market fund that others hold from the start. */
  opening: { savingsFund: number; foreign: number };
  /** Cash of the former market fund that goes to the savings fund. */
  openingCash: Cents;
  /** Weeks between payments to beneficiaries and owners. */
  payEvery: number;
  /** Share of realised capital income (dividends and gains on sales) paid to households. */
  payout: number;
  /** Cash the savings fund never spends. */
  reserve: Cents;
  /** Cash it likes to hold; a share `release` of anything above returns to households as their own capital. */
  liquidity: Cents;
  release: number;
  /** Reinvestment on the exchange: price below valuation, shares per bid, companies bid for, most held per 100. */
  invest: { discount: number; shares: number; companies: number; maxHolding: number };
  /** Patient asks on the exchange: premium over valuation, shares per week, holding never sold there. */
  sell: { premium: number; shares: number; keep: number };
  /** Extra premium long-term holders ask for a block or in a bid, on top of the market maker's. */
  patience: number;
  /** The market maker keeps this capital; a share of anything above goes to its owners. */
  maker: { target: Cents; release: number };
}

/** Share of each running cost that is a service bought at home and paid to households. */
export interface ServiceRules {
  fixed: number;
  maintenance: number;
  storage: number;
  repair: number;
}

/** Foreign orders follow what foreigners earn here and a slow draw on what they hold. */
export interface ForeignRules {
  /** Weekly share of reserves above the buffer that is spent. */
  draw: number;
  /** Weeks of earnings kept as the buffer. */
  buffer: number;
  smoothing: number;
  bounds: [number, number];
}

/**
 * Households buy part of what they spend above their calibrated budget abroad (goods
 * and travel), and everything domestic capacity limits would not let them order.
 */
export interface ConsumerImportRules {
  /** Share of extra spending bought abroad at base domestic prices. */
  share: number;
  /** How strongly dearer domestic goods push spending abroad: share * priceIndex ^ this. */
  priceResponse: number;
  /** Foreign goods cost this multiple of the domestic base price. */
  markup: number;
}

export interface CapitalIncomeRules {
  /** Share of capital income households plan to spend. */
  propensity: number;
  smoothing: number;
}

const usd = (dollars: number): Cents => dollars * 100;

export const SAVINGS: SavingsRules = {
  opening: { savingsFund: 50, foreign: 20 },
  openingCash: usd(3_000_000),
  payEvery: 4,
  payout: 0.75,
  reserve: usd(500_000),
  liquidity: usd(3_000_000),
  release: 0.1,
  invest: { discount: 0, shares: 4, companies: 12, maxHolding: 70 },
  sell: { premium: 0.1, shares: 4, keep: 20 },
  patience: 0.02,
  maker: { target: usd(4_000_000), release: 0.25 },
};

export const CONSUMER_IMPORTS: ConsumerImportRules = { share: 0.5, priceResponse: 2, markup: 1.15 };

export const SERVICES: ServiceRules = { fixed: 0.5, maintenance: 0.5, storage: 0.5, repair: 0.5 };

export const FOREIGN: ForeignRules = { draw: 0.015, buffer: 20, smoothing: 0.1, bounds: [0.5, 1.3] };
