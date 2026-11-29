/**
 * WORLD-02: rules of the growing world — takeovers, new companies and the primary
 * market. A balance without them keeps a fixed set of companies with 100 shares.
 */

export type VentureSize = 'small' | 'medium' | 'large';
export type VenturePlan = 'standard' | 'modern' | 'efficient';

export interface VentureRules {
  /** The market fund's price above the valuation for a block (see `fundPremium`). */
  fund: {
    base: number;
    /** Added in proportion to the share of the company bought. */
    size: number;
    /** Added when the purchase hands the buyer control. */
    control: number;
    /** Taken off when the fund is short of cash. */
    needsCash: number;
    /** Weight and limit of the company's earnings yield against the median. */
    yieldWeight: number;
    yieldLimit: number;
  };
  /** A tender price stays within these multiples of the valuation. */
  tenderBand: [number, number];
  /** New companies: capacity as a share of the sector and weeks of construction. */
  sizes: Record<VentureSize, { share: number; weeks: number; label: string }>;
  plans: Record<VenturePlan, { label: string; description: string; wageFactor?: number; inputFactor?: number; assetFactor?: number }>;
  /** Construction cost relative to buying the same capacity as an expansion. */
  buildFactor: number;
  /** Weeks of running costs the new company keeps for its start. */
  workingWeeks: number;
  /** A founder takes at least this many of the 100 founding shares ... */
  founderShares: number;
  /** ... and a venture starts only with at least this many sold. */
  minShares: number;
  /** Weeks of earnings history during which the money built in still counts in the value. */
  launchWeeks: number;
  /**
   * New shares: the price against the valuation (a cheap issue would take wealth
   * from other holders), the most new shares against those in existence, and what
   * a company needs before its shares can be listed.
   */
  offering: {
    issueBand: [number, number];
    listingBand: [number, number];
    maxNewShares: number;
    listingWeeks: number;
    listingFloat: number;
  };
  /**
   * Output this far below plan counts as a shortage of inputs. Smaller gaps come
   * from splitting deliveries between many buyers and mean nothing to an owner.
   */
  shortage: number;
  /** Technical limits of this version, not economic ones. */
  limits: { companies: number; perFounder: number };
}

export const VENTURES: VentureRules = {
  fund: { base: 0.05, size: 0.08, control: 0.03, needsCash: 0.03, yieldWeight: 4, yieldLimit: 0.03 },
  tenderBand: [0.8, 2],
  sizes: {
    small: { share: 0.06, weeks: 8, label: 'Mała' },
    medium: { share: 0.12, weeks: 12, label: 'Średnia' },
    large: { share: 0.22, weeks: 18, label: 'Duża' },
  },
  plans: {
    standard: { label: 'Standardowa', description: 'Typowy zakład sektora.' },
    modern: { label: 'Nowoczesna', description: 'Płace o 10% niższe, infrastruktura o 15% droższa.', wageFactor: 0.9, assetFactor: 1.15 },
    efficient: { label: 'Oszczędna', description: 'Płace i zużycie surowców o 5% niższe, infrastruktura o 8% droższa.', wageFactor: 0.95, inputFactor: 0.95, assetFactor: 1.08 },
  },
  buildFactor: 1,
  workingWeeks: 3,
  founderShares: 20,
  minShares: 85,
  launchWeeks: 26,
  offering: { issueBand: [0.9, 1.2], listingBand: [0.7, 1.3], maxNewShares: 1, listingWeeks: 8, listingFloat: 0.2 },
  shortage: 0.02,
  limits: { companies: 24, perFounder: 2 },
};

