/**
 * FIN-01: two financial institutions, term savings, loans and collateral. Money is
 * only passed on: a bank lends its own capital, deposits and repayments, never
 * money that does not exist.
 *
 * Rates are nominal and annual; a week costs rate / 52. They are high because the
 * companies of this economy earn about one per cent of their value a week.
 */
import type { Cents } from '../types';

export type BankId = 'unionBank' | 'sterlingCapital';
export const BANKS: BankId[] = ['unionBank', 'sterlingCapital'];
export const BANK_NAMES: Record<BankId, string> = { unionBank: 'Union Bank', sterlingCapital: 'Sterling Capital' };

export interface BankRules {
  /** Lending: base rate, premium for a two-year term and for the riskiest borrower. */
  baseRate: number;
  termPremium: number;
  riskSpread: number;
  /** Largest risk accepted, 0..1. */
  maxRisk: number;
  /** Stressed cash flow over debt service, for companies and for investors. */
  firmCover: number;
  investorCover: number;
  /** Company debt over its enterprise value; investor debt over net worth. */
  firmDebt: number;
  investorDebt: number;
  /** Loan to an investor over the prudent value of the pledged shares. */
  ltv: number;
  /** Lends to a company in arrears to save its liquidity. */
  rescues: boolean;
  /** All loans over equity; one borrower and one sector over equity. */
  leverage: number;
  singleName: number;
  sector: number;
  /** Cash never lent: at least this, and this share of all deposits besides what matures soon. */
  minCash: Cents;
  liquidity: number;
  /** Annual deposit rates at full use of funds, by term in weeks. */
  depositRates: Record<number, number>;
  /** Deposits accepted: this share of equity plus 1.2 times the loans, so that savings follow lending. */
  depositRoom: number;
  /** Weekly running costs, paid to households as services: a fixed part and a share of the loan book. */
  cost: Cents;
  costOfLoans: number;
}

export interface FinanceRules {
  banks: Record<BankId, BankRules>;
  loanTerms: number[];
  depositTerms: number[];
  /** Weeks of unpaid instalments after which a loan is in default. */
  defaultAfter: number;
  /** Pledged shares are taken over at this share of their valuation. */
  recovery: number;
  /** Prudent value of pledged shares: base share, lowered by volatility, within bounds. */
  haircut: { base: number; volatility: number; min: number; max: number; private: number };
  /** Cash flow assumed in a downturn. */
  stress: number;
  /** Weeks an application stays open. */
  applicationWeeks: number;
  /** Rates a private lender may ask. */
  rateBand: [number, number];
  /** Shares a bank sells a week from what it took over. */
  bankSells: number;
  /** Weeks of debt service a company keeps before paying dividends. */
  covenantWeeks: number;
}

const usd = (dollars: number): Cents => dollars * 100;

export const FINANCE: FinanceRules = {
  banks: {
    unionBank: {
      baseRate: 0.24, termPremium: 0.04, riskSpread: 0.18, maxRisk: 0.55,
      firmCover: 1.5, investorCover: 1.1, firmDebt: 0.35, investorDebt: 0.35, ltv: 0.6, rescues: false,
      leverage: 5, singleName: 0.25, sector: 0.8, minCash: usd(100_000), liquidity: 0.15,
      depositRates: { 13: 0.14, 26: 0.17, 52: 0.2 }, depositRoom: 0.3, cost: usd(100), costOfLoans: 0.0005,
    },
    sterlingCapital: {
      baseRate: 0.34, termPremium: 0.05, riskSpread: 0.3, maxRisk: 0.8,
      firmCover: 1.15, investorCover: 0.8, firmDebt: 0.55, investorDebt: 0.6, ltv: 0.85, rescues: true,
      leverage: 7, singleName: 0.35, sector: 1.2, minCash: usd(60_000), liquidity: 0.1,
      depositRates: { 13: 0.19, 26: 0.23, 52: 0.28 }, depositRoom: 0.4, cost: usd(100), costOfLoans: 0.0005,
    },
  },
  loanTerms: [13, 26, 52, 104],
  depositTerms: [13, 26, 52],
  defaultAfter: 4,
  recovery: 0.85,
  haircut: { base: 0.7, volatility: 2, min: 0.35, max: 0.7, private: 0.6 },
  stress: 0.7,
  applicationWeeks: 3,
  rateBand: [0.02, 1.5],
  bankSells: 10,
  covenantWeeks: 13,
};
