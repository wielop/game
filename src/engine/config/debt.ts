/**
 * FIN-07: the market in claims, deferred payment, factoring and rescue finance.
 * A claim is a loan or a contract debt; selling it moves the right to be paid and
 * changes nothing for the debtor.
 */
import type { BankId } from './finance';
import type { Cents } from '../types';

export interface DebtRules {
  /** Weeks a sale offer and a purchase offer stand. */
  listingWeeks: number;
  bidWeeks: number;
  /** Highest price over the balance owed between investors and banks. */
  maxPremium: number;
  /** A company sells its claims for at least this share of their modelled value (protects minority owners). */
  firmFloor: number;
  /** Yearly rate at which future payments are discounted in the common valuation. */
  discount: number;
  /** Share of collateral value lost to enforcement in the adverse case. */
  enforcementCost: number;
  /** Weeks of deferred payment a contract may agree on. */
  creditTerms: number[];
  /** Trade credit of a buyer and of a seller, in weeks of its recent revenue. */
  buyerLimitWeeks: number;
  sellerLimitWeeks: number;
  /** Smallest balance a bank buys. */
  factorMinimum: Cents;
  /** Banks that buy invoices. */
  factors: BankId[];
  /** Offers a bank keeps open at once and how often it reviews its book. */
  bankListings: number;
  bankReview: number;
  /** A rescue loan covers at most this multiple of the identified need. */
  rescueCover: number;
  /** A purchase this large is announced. */
  notable: Cents;
}

export const DEBT: DebtRules = {
  listingWeeks: 4,
  bidWeeks: 2,
  maxPremium: 1.2,
  firmFloor: 0.85,
  discount: 0.3,
  enforcementCost: 0.15,
  creditTerms: [2, 4, 8],
  buyerLimitWeeks: 4,
  sellerLimitWeeks: 4,
  factorMinimum: 100_000,
  factors: ['unionBank', 'sterlingCapital'],
  bankListings: 2,
  bankReview: 4,
  rescueCover: 1.25,
  notable: 2_000_000,
};
