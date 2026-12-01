/**
 * Core domain types. The engine is pure TypeScript: no React, no DOM, no I/O.
 *
 * Units:
 *  - Money (`Cents`) is an integer number of US cents.
 *  - Quantities (`Qty`) are integers in micro-units (1 goods unit = QTY_SCALE).
 *  - Recipes are integers in per-mille (1 unit of input per unit of output = 1000).
 */
import type { Supplier } from './config/investment';
import type { VenturePlan, VentureSize } from './config/ventures';
import type { FirmDef } from './config/worldTypes';

export type Cents = number;
export type Qty = number;

/** Sectors and investors are defined by the world of the game (config/world.ts). */
export type SectorId = string;
export type BySector<T> = Record<SectorId, T>;

export type InvestorId = string;

export type FirmId = string;
export type AccountId = string;

/** Accounts that are not firms and not investors. */
export const SYSTEM_ACCOUNT_IDS = [
  'households',
  'external',
  'government',
  'marketFund',
  'unionBank',
  'sterlingCapital',
] as const;
export type SystemAccountId = (typeof SYSTEM_ACCOUNT_IDS)[number];

export type TransactionReason =
  | 'goods'
  | 'wages'
  | 'fixedCosts'
  | 'arrears'
  | 'storage'
  | 'maintenance'
  | 'circulation'
  | 'repair'
  | 'capex'
  | 'sharePurchase'
  | 'shareSale'
  | 'dividend'
  /** WORLD-02: money held for a bid or a subscription, and returned or paid out. */
  | 'escrow'
  | 'refund'
  | 'issue'
  /** ECO-13B: services bought at home, income paid by institutions and capital returned by them. */
  | 'services'
  | 'distribution'
  | 'redemption'
  /** Household purchases abroad. */
  | 'consumerImports'
  /** FIN-05: prepayments of supply contracts, their refunds, penalties and idle fees. */
  | 'prepayment'
  | 'contractRefund'
  | 'penalty'
  /** FIN-07: payment of a deferred invoice, the price of a claim sold and the surplus of enforced collateral. */
  | 'invoice'
  | 'receivable'
  | 'surplus'
  /** FIN-01: loans, their principal and interest, savings and their return. */
  | 'loan'
  | 'repayment'
  | 'interest'
  | 'deposit'
  | 'withdrawal';

export interface Transaction {
  id: number;
  turn: number;
  from: AccountId;
  to: AccountId;
  amount: Cents;
  reason: TransactionReason;
  /** Reference of the operation that caused the payment. */
  ref: string;
  firmId?: FirmId;
  sector?: SectorId;
  qty?: Qty;
  shares?: number;
}

export interface Stock {
  qty: Qty;
  /** Book cost of the whole stock. */
  cost: Cents;
}

export type DividendPolicy = 'retain' | 'standard' | 'maximize';
export const OUTPUT_LIMITS = [100, 75, 50] as const;
export type OutputLimit = (typeof OUTPUT_LIMITS)[number];

export const MAINTENANCE_LEVELS = ['none', 'reduced', 'standard', 'intensive'] as const;
export type MaintenanceLevel = (typeof MAINTENANCE_LEVELS)[number];

export interface FirmPolicy {
  dividend: DividendPolicy;
  outputLimitPct: OutputLimit;
  maintenance: MaintenanceLevel;
  /** CORP-01: investment strategy, delegation to the board and input stock aimed at. */
  mandate?: MandateType;
  delegated?: boolean;
  stockWeeks?: number;
  /** CORP-02: how the company prices its goods and picks its suppliers. */
  pricing?: PricingPolicy;
  /** Offer price under the manual policy. */
  price?: Cents;
  sourcing?: SourcingPolicy;
  /** Preferred supplier per input; a wish, never a contract. */
  suppliers?: Partial<BySector<FirmId>>;
  /** WORLD-02: areas the owner decides personally; the board handles the rest. */
  manual?: Partial<Record<BoardArea, boolean>>;
}

export type BoardArea = 'pricing' | 'sourcing' | 'stock' | 'maintenance' | 'investment';

/**
 * WORLD-02: shares offered to investors — new ones, whose money goes to the
 * company, existing ones of the seller, or both. Announced one week, subscribed
 * and settled the next.
 */
export interface Offering {
  id: string;
  firmId: FirmId;
  by: InvestorId;
  price: Cents;
  newShares: number;
  secondaryShares: number;
  /** Fewest shares that must be taken for anything to happen. */
  minShares: number;
  /** The shares become quoted on the exchange when it succeeds. */
  listing: boolean;
  made: number;
  status: 'open' | 'completed' | 'failed';
  subscriptions: { investor: AccountId; wanted: number; granted: number }[];
  /** Money that reached the company and the seller. */
  raised: Cents;
  paidToSeller: Cents;
  note?: string;
}

/** WORLD-02: a company being founded, until it starts to operate or is given up. */
export interface Venture {
  id: FirmId;
  /** What the company will be once it operates. */
  def: FirmDef;
  size: VentureSize;
  plan: VenturePlan;
  founder: InvestorId;
  mandate: MandateType;
  created: number;
  status: 'raising' | 'building' | 'launched' | 'abandoned';
  /** Price of one founding share and the shares that must be sold. */
  sharePrice: Cents;
  founderShares: number;
  minShares: number;
  /** Shares in existence once the founding round closed. */
  issued: number;
  /** Money kept back for running costs at the start. */
  working: Cents;
  project?: Project;
  closed?: number;
  note?: string;
}

/** WORLD-02: a bid to all or chosen shareholders, settled the week after it is made. */
export interface Tender {
  id: string;
  firmId: FirmId;
  bidder: InvestorId;
  price: Cents;
  /** Fewest shares for the bid to succeed and the most it buys. */
  minShares: number;
  maxShares: number;
  /** Fails unless it gives the bidder control. */
  requireControl: boolean;
  /** Holders addressed; all of them when absent. */
  holders?: AccountId[];
  made: number;
  /** Money held for it: `maxShares` at `price`. */
  escrow: Cents;
  status: 'open' | 'completed' | 'failed';
  responses: { holder: AccountId; offered: number; bought: number }[];
  note?: string;
}

export type PricingPolicy = 'auto' | 'margin' | 'share' | 'stable' | 'manual';

export type SourcingPolicy = 'balanced' | 'cheapest' | 'reliable' | 'preferred' | 'diversified';

export type MandateType = 'growth' | 'profit' | 'safety' | 'dividends';

export type ProjectType =
  | 'expansion-s'
  | 'expansion-m'
  | 'expansion-l'
  | 'automation'
  | 'efficiency'
  | 'overhaul'
  | 'warehouse';

export type ProjectStatus = 'planned' | 'active' | 'paused' | 'completed' | 'cancelled';

/** An investment belongs to the company and survives any change of owner. */
export interface Project {
  id: string;
  firmId: FirmId;
  type: ProjectType;
  status: ProjectStatus;
  /** Week it was ordered. */
  started: number;
  weeks: number;
  /** Weeks of work done. */
  progress: number;
  cost: Cents;
  paid: Cents;
  /** Paused by the owner (otherwise a pause means missing cash). */
  held: boolean;
  /** Week it was completed or cancelled. */
  closed?: number;
  orderedBy: InvestorId | 'board';
  /**
   * ECO-13A: the goods and services the project buys, paid on delivery. `cost`
   * stays the original quote, `budget` is the approved ceiling, `paid` the
   * actual cost so far and `progress` the weeks of the schedule that have run.
   */
  orders?: InvestmentOrder[];
  budget?: Cents;
  raises?: number;
  /** The cost to finish at today's prices exceeds the budget. */
  overrun?: boolean;
  /** Why the project is behind. */
  delay?: 'supply' | 'cash' | 'budget';
}

export interface InvestmentOrder {
  id: string;
  projectId: string;
  buyer: FirmId;
  supplier: Supplier;
  /** Fixed when the project starts: dearer goods never shrink what is needed. */
  required: Qty;
  delivered: Qty;
  /** Part of `delivered` bought abroad. */
  imported: Qty;
  /** Price when ordered and the highest domestic price accepted. */
  refPrice: Cents;
  maxPrice: Cents;
  budget: Cents;
  spent: Cents;
  /** First week of deliveries and the week they are planned to end. */
  start: number;
  due: number;
  status: 'pending' | 'partial' | 'filled' | 'delayed' | 'cancelled';
  delay?: 'supply' | 'price';
  /** The latest payments for this order. */
  deliveries: { turn: number; from: AccountId; qty: Qty; amount: Cents }[];
}

/** What one order asks for in one week. */
export interface InvestmentRequest {
  order: string;
  buyer: FirmId;
  supplier: Supplier;
  qty: Qty;
  /** Far enough behind schedule to buy abroad. */
  late: boolean;
  maxPrice: Cents;
}

/** ECO-13A: one week of the economy, from the books. Money in cents, `real` values at base prices. */
export interface EconomyWeek {
  turn: number;
  wages: Cents;
  /** Smoothed income households plan with. */
  income: Cents;
  /** ECO-13B: smoothed capital income households plan with. */
  capital?: Cents;
  savings: Cents;
  spending: Cents;
  /** Household price index of the fixed basket, 1 = base prices. */
  priceIndex: number;
  realConsumption: Cents;
  realEssentials: Cents;
  realExports: Cents;
  /** Investment goods delivered by domestic producers, and ordered this week. */
  realInvestment: Cents;
  realInvestmentOrdered: Cents;
  /** Gross output at base prices; counts intermediate goods repeatedly, so it is not GDP. */
  grossOutput: Cents;
  utilisation: number;
  projects: number;
  /** Open investment orders at today's prices. */
  backlog: Cents;
  flows: {
    capexDomestic: Cents;
    capexForeign: Cents;
    imports: Cents;
    exports: Cents;
    dividends: Cents;
    levyHouseholds: Cents;
    levyFund: Cents;
    levyInvestors: Cents;
    levyFirms: Cents;
    /** ECO-13B: household income besides wages, and what crosses the border besides goods. */
    serviceWages?: Cents;
    capitalIncome?: Cents;
    capitalReturned?: Cents;
    consumerImports?: Cents;
    /** Running costs bought abroad. */
    foreignServices?: Cents;
    /** Dividends and distributions paid to foreign owners. */
    foreignDividends?: Cents;
    /** Money foreigners received for shares and money they paid for them. */
    foreignSales?: Cents;
    foreignPurchases?: Cents;
  };
  cash: { households: Cents; firms: Cents; investors: Cents; fund: Cents; external: Cents; savingsFund?: Cents; banks?: Cents };
  /** FIN-01: stocks of credit and savings, and the flows of the week. */
  credit?: { firms: Cents; investors: Cents; private: Cents; late: Cents; deposits: Cents; lentFirms: Cents; lentInvestors: Cents; repaid: Cents; interest: Cents; losses: Cents };
}

/**
 * ECO-13B: books of an institution. `basis` is the cost of what it holds, `income`
 * the realised capital income not yet paid out or kept; the rest are totals.
 */
export interface Institution {
  basis: Record<FirmId, { shares: number; cost: Cents }>;
  income: Cents;
  dividends: Cents;
  gains: Cents;
  paid: Cents;
  returned: Cents;
}

/** Lasting changes of a company (CORP-01); absent in older balances. */
export interface FirmUpgrades {
  /** Capacity added over the base, per-mille. */
  expansion: number;
  automation: number;
  efficiency: number;
  warehouse: number;
  /** The board holds dividends back to fund a project. */
  saving?: boolean;
  /** Money ever paid into projects. */
  capex: Cents;
  /** Money in unfinished projects: construction in progress. */
  inProgress: Cents;
  /** Running projects and recently closed ones. */
  projects: Project[];
}

/** What stopped a firm from producing more in a given week. */
export type LimitingFactor = 'demand' | 'capacity' | 'cash' | 'margin' | SectorId;

export interface FirmReport {
  turn: number;
  /** FIN-05: penalties and fees charged (a cost) and received this week. */
  penalties?: Cents;
  /** FIN-05: quantity delivered and bought under contracts. */
  contractSold?: Qty;
  contractBought?: Qty;
  /** FIN-01: interest charged this week (a cost, not part of EBITDA) and debt at its end. */
  interest?: Cents;
  debt?: Cents;
  /** FIN-07: result on the company's own claims: loss set aside, its release and sales. */
  receivables?: Cents;
  capacity: Qty;
  planned: Qty;
  output: Qty;
  sold: Qty;
  /** Spot price at which this week's sales settled. */
  salePrice: Cents;
  limiting: LimitingFactor;
  orders: Partial<BySector<Qty>>;
  received: Partial<BySector<Qty>>;
  revenue: Cents;
  inputCost: Cents;
  wages: Cents;
  waste: Cents;
  fixedCosts: Cents;
  /** Holding cost of stored goods. */
  storageCost: Cents;
  maintenance: Cents;
  /** Charge on idle cash returned to the economy; part of net income, not of EBITDA. */
  levy: Cents;
  /** Technical condition at the end of the week, ppm. */
  condition: number;
  /** CORP-02: offer price, demand directed at the company and shares of the domestic market (0..1). */
  offer?: Cents;
  requested?: Qty;
  share?: number;
  valueShare?: number;
  /** Inputs of the week bought from a preferred supplier it could not fully deliver. */
  letDown?: SectorId[];
  /** Money spent this week on repairing a failure (one-off; living economy only). */
  repairs?: Cents;
  /** CORP-01: investment payments, value written off and construction in progress. */
  capex?: Cents;
  impairment?: Cents;
  inProgress?: Cents;
  ebitda: Cents;
  depreciation: Cents;
  netIncome: Cents;
  dividends: Cents;
  cash: Cents;
  inventoryValue: Cents;
  ppe: Cents;
  arrears: Cents;
  bookEquity: Cents;
}

/** FIN-01: why money is borrowed. */
export type LoanPurpose = 'investment' | 'working' | 'liquidity' | 'shares' | 'venture' | 'rescue';

/** Shares pledged by an investor; they stay their property until enforced. */
export interface Pledge {
  owner: AccountId;
  firmId: FirmId;
  shares: number;
}

/**
 * `late`: something due is unpaid. `defaulted`: unpaid long enough, the whole debt
 * is due and collateral enforced. `closed`: settled by collateral.
 */
export type LoanStatus = 'active' | 'late' | 'defaulted' | 'repaid' | 'closed';

/** One claim of a lender and the matching debt of a borrower. The id never changes. */
export interface Loan {
  id: string;
  lender: AccountId;
  borrower: AccountId;
  purpose: LoanPurpose;
  principal: Cents;
  /** Principal still owed. */
  outstanding: Cents;
  /** Nominal annual rate; a week costs rate / 52. */
  rate: number;
  term: number;
  /** Weeks at the start in which only interest is due. */
  grace: number;
  made: number;
  maturity: number;
  collateral: Pledge[];
  /** Interest charged and unpaid. */
  accrued: Cents;
  /** Principal due and unpaid. */
  overdue: Cents;
  /** Weeks in a row with something due unpaid. */
  missed: number;
  status: LoanStatus;
  /** Proceeds a company has not yet spent: no dividend may use them. */
  unspent: Cents;
  /** Expected loss the lender sets aside. */
  provision: Cents;
  paidPrincipal: Cents;
  paidInterest: Cents;
  /** Debt settled by pledged shares. */
  recovered: Cents;
  /** Latest payments. */
  history: { turn: number; principal: Cents; interest: Cents }[];
  closed?: number;
  /** FIN-07: present once the claim was bought from the original lender. */
  lot?: ReceivableLot;
  /** FIN-07: what the money of a rescue loan was really spent on. */
  use?: RescueUse;
}

/** FIN-07: the books of a claim's current owner after buying it. */
export interface ReceivableLot {
  originator: AccountId;
  /** Price paid by the current owner and the part of it not yet returned. */
  cost: Cents;
  basis: Cents;
  /** Balance bought and not yet repaid, and the interest in it. */
  face: Cents;
  interestBought: Cents;
  since: number;
  /** Cash and collateral received by the current owner, and the realised result. */
  received: Cents;
  gain: Cents;
  /** Changes of owner, oldest first. */
  history: { turn: number; from: AccountId; to: AccountId; price: Cents; owed: Cents }[];
}

export interface RescueUse {
  arrears: Cents;
  claims: Cents;
  debt: Cents;
  repairs: Cents;
  operations: Cents;
}

export type ReceivableStatus = 'current' | 'late' | 'defaulted' | 'paid';

/** FIN-07: a claim offered for sale by its owner. */
export interface DebtListing {
  id: string;
  receivableId: string;
  seller: AccountId;
  price: Cents;
  /** Balance and status the price refers to. */
  owedAt: Cents;
  statusAt: ReceivableStatus;
  made: number;
  expires: number;
  /** A counter offer is addressed to one buyer only. */
  to?: AccountId;
  status: 'open' | 'sold' | 'withdrawn' | 'expired';
  note?: string;
}

/** FIN-07: a binding offer to buy; its price is held in escrow. */
export interface DebtBid {
  id: string;
  receivableId: string;
  bidder: AccountId;
  price: Cents;
  escrow: Cents;
  owedAt: Cents;
  statusAt: ReceivableStatus;
  made: number;
  expires: number;
  status: 'open' | 'accepted' | 'rejected' | 'countered' | 'withdrawn' | 'expired';
  note?: string;
}

export interface DebtTrade {
  id: string;
  turn: number;
  receivableId: string;
  kind: 'loan' | ContractClaim['kind'];
  debtor: AccountId;
  seller: AccountId;
  buyer: AccountId;
  price: Cents;
  /** Balance transferred and the value the seller carried it at. */
  owed: Cents;
  carrying: Cents;
  status: ReceivableStatus;
  secured: boolean;
}

export interface DebtState {
  listings: DebtListing[];
  bids: DebtBid[];
  trades: DebtTrade[];
  seq: number;
  /** All trades of the career, including those no longer kept in detail. */
  totals: { trades: number; volume: Cents; owed: Cents; factored: Cents };
  /** Overdue debts per sector at the last public notice. */
  watch: Record<string, Cents>;
}

export interface Deposit {
  id: string;
  owner: AccountId;
  bank: AccountId;
  amount: Cents;
  rate: number;
  term: number;
  made: number;
  maturity: number;
  /** Interest earned and unpaid. */
  accrued: Cents;
  /** `waiting`: due, but the bank cannot pay all of it yet. */
  status: 'active' | 'waiting' | 'paid';
  /** Interest actually received. */
  received: Cents;
  closed?: number;
}

/** A public request for finance, open to private lenders. */
export interface LoanApplication {
  id: string;
  borrower: AccountId;
  by: InvestorId | 'board';
  amount: Cents;
  term: number;
  purpose: LoanPurpose;
  maxRate: number;
  collateral: Pledge[];
  made: number;
  expires: number;
  status: 'open' | 'funded' | 'expired';
}

export interface LoanOffer {
  id: string;
  applicationId: string;
  lender: AccountId;
  amount: Cents;
  rate: number;
  term: number;
  made: number;
  status: 'offered' | 'accepted' | 'expired';
}

export interface BankBooks {
  /** Equity at the start, for the result. */
  openingEquity: Cents;
  interestReceived: Cents;
  depositInterest: Cents;
  costs: Cents;
  /** Debt given up as lost, and recovered through shares. */
  losses: Cents;
  recovered: Cents;
  insolvent?: boolean;
  /** FIN-07: gain or loss on claims sold. */
  saleResult?: Cents;
}

/** FIN-05: price of a supply contract: fixed per unit, or a multiple of the sector's reference price at the opening of each week. */
export type ContractPricing = { type: 'fixed'; price: Cents } | { type: 'indexed'; multiplier: number };

export interface ContractTerms {
  product: SectorId;
  /** Quantity due each week. */
  weekly: Qty;
  weeks: number;
  /** First delivery this many weeks after acceptance (1 = the following week). */
  delay: number;
  pricing: ContractPricing;
  /** Share of the estimated value paid in advance, set off against deliveries. */
  prepay: number;
  /** Reserved capacity: served before other contracts; unused volume costs the idle fee. */
  reserved: boolean;
  /** Share of the price paid for quantity the buyer does not take although offered. */
  idleFee: number;
  /** Share of the price owed for quantity a party fails to deliver or pay for. */
  penalty: number;
  /** FIN-07: weeks between a delivery and its payment; absent or 0 = paid on delivery. */
  credit?: number;
}

export type ContractStatus = 'active' | 'breached' | 'suspended' | 'completed' | 'terminated';
export type Shortfall = 'none' | 'capacity' | 'inputs' | 'failure' | 'cash' | 'withheld' | 'buyer-cash' | 'buyer-need';

export interface SupplyContract extends ContractTerms {
  id: string;
  seller: FirmId;
  buyer: FirmId;
  signed: number;
  start: number;
  end: number;
  /** Estimate of the whole value at signature; not an asset of anyone. */
  value: Cents;
  status: ContractStatus;
  delivered: Qty;
  /** Value of what was delivered, and the cash part of it. */
  billed: Cents;
  paid: Cents;
  /** Prepayment received and not yet set off: the seller owes it back if undelivered. */
  advance: Cents;
  prepaid: Cents;
  /** Missed storable quantity still to be made up. */
  backlog: Qty;
  sellerShort: Qty;
  buyerShort: Qty;
  /** Weeks in a row each side failed. */
  sellerStrikes: number;
  buyerStrikes: number;
  penaltiesCharged: Cents;
  /** The seller withholds deliveries on purpose. */
  withheld?: boolean;
  closed?: number;
  note?: string;
  /** `market` is the reference price of the opening of that week. */
  history: { turn: number; due: Qty; delivered: Qty; price: Cents; market: Cents; amount: Cents; reason: Shortfall }[];
}

/**
 * A debt left by a contract: a refund, penalty or fee, or since FIN-07 the invoice
 * of a delivery with deferred payment. The id is stable; the creditor may change.
 */
export interface ContractClaim {
  id: string;
  contractId: string;
  debtor: FirmId;
  creditor: AccountId;
  kind: 'refund' | 'penalty' | 'idle' | 'invoice';
  amount: Cents;
  paid: Cents;
  since: number;
  /** FIN-07: week in which payment falls due; absent = at once. */
  due?: number;
  /** FIN-07: loss the owner sets aside. */
  provision?: Cents;
  lot?: ReceivableLot;
}

export interface ContractOffer {
  id: string;
  /** Company that proposes and the one that answers. */
  from: FirmId;
  to: FirmId;
  seller: FirmId;
  buyer: FirmId;
  terms: ContractTerms;
  /** Binding offers hold the prepayment (buyer) or the capacity (seller) until answered. */
  binding: boolean;
  escrow: Cents;
  made: number;
  expires: number;
  /** Counter offers before this one in the same negotiation. */
  round: number;
  /** Changes an existing contract instead of making a new one. */
  amends?: string;
  status: 'open' | 'accepted' | 'rejected' | 'countered' | 'expired';
  note?: string;
}

export interface ContractState {
  contracts: SupplyContract[];
  offers: ContractOffer[];
  claims: ContractClaim[];
  seq: number;
  /** Totals of contracts closed long ago and fully settled. */
  archive?: { completed: number; terminated: number; billed: Cents; penalties: Cents; short: Qty };
}

export interface FinanceState {
  loans: Loan[];
  deposits: Deposit[];
  applications: LoanApplication[];
  offers: LoanOffer[];
  banks: Record<string, BankBooks>;
  seq: number;
}

export interface FirmState {
  id: FirmId;
  /** FIN-01: principal and interest the company owes. */
  debt?: Cents;
  /** FIN-05: prepayments paid and not yet delivered (an asset). */
  advances?: Cents;
  /** FIN-05: prepayments received and unpaid penalties and refunds (a debt). */
  owed?: Cents;
  /** FIN-05: the board negotiates standard contracts for its owner. */
  contractsDelegated?: boolean;
  /** FIN-07: the board sells invoices and answers bids for its owner. */
  factoringDelegated?: boolean;
  /** WORLD-02: shares in existence when not the usual 100. */
  issued?: number;
  /** WORLD-02: false for a private company, not quoted on the exchange. */
  listed?: boolean;
  /** WORLD-02: a company founded during the career, with the money built into it. */
  founded?: { turn: number; founder: InvestorId; built: Cents };
  ppe: Cents;
  /** Unpaid fixed and storage costs: the only liability a firm can have in M1. */
  arrears: Cents;
  /** Technical condition of the infrastructure, ppm (1 000 000 = as new). */
  condition: number;
  /** Unpaid part of announced repair bills (living economy only). */
  repairDue?: Cents;
  corp?: FirmUpgrades;
  /** CORP-02: the offer price of the latest week and where its inputs came from (shares 0..1). */
  offer?: Cents;
  sources?: Partial<BySector<Partial<Record<FirmId, number>>>>;
  /** Weeks in which announced failures began, last two years. */
  failures?: number[];
  /** Book equity before the oldest report that is still kept. */
  bookEquityBase: Cents;
  /** Input stocks (and, theoretically, unsold output). */
  inventory: Partial<BySector<Stock>>;
  policy: FirmPolicy;
  controller: InvestorId | null;
  /** Newest last. Seeded with opening estimates only for `ebitdaHistory`. */
  reports: FirmReport[];
  /**
   * Weekly EBITDA used by the valuation window, including opening estimates.
   * With maintenance enabled the actual upkeep is replaced by the required one.
   */
  ebitdaHistory: Cents[];
}

export interface SectorReport {
  turn: number;
  desired: Qty;
  produced: Qty;
  delivered: Qty;
  offered: Qty;
  /** Price at which this week traded. */
  price: Cents;
  /** Quote for next week. */
  nextPrice: Cents;
  /** Ids of events that (directly or through the supply chain) constrained this sector. */
  causes: string[];
  /** Human readable causal chain, upstream first. */
  chain: string[];
  /** Observed end-buyer orders relative to normal orders at that price. */
  finalDemand?: { households?: number; external?: number };
  /** Goods bought abroad (CORP-01); never part of domestic output or deliveries. */
  imported?: Qty;
  importPrice?: Cents;
  /** ECO-13A: investment orders of the week; part of `desired`, `delivered` and `imported`. */
  invest?: { desired: Qty; delivered: Qty; imported: Qty };
  /** CORP-02: average price actually paid to domestic producers. */
  average?: Cents;
}

export interface Valuation {
  normalizedEbitda: Cents;
  /** Multiple times normalised EBITDA. */
  earningsValue: Cents;
  /** Asset floor. */
  floorValue: Cents;
  enterpriseValue: Cents;
  cash: Cents;
  /** Inventory after the haircut. */
  inventoryValue: Cents;
  arrears: Cents;
  /** Cost of restoring the infrastructure to full condition. */
  backlog: Cents;
  /** FIN-01: loans and unpaid interest, owed before shareholders. */
  debt?: Cents;
  /** FIN-05: advances paid (asset) and contract debts. */
  advances?: Cents;
  owed?: Cents;
  equity: Cents;
  /** Fundamental price of one share. */
  price: Cents;
  /** True when the asset floor, not earnings, sets the enterprise value. */
  atAssetFloor: boolean;
}

export type NewsKind = 'fact' | 'forecast' | 'warning' | 'rumor';

export interface RiskSignal {
  firmId: FirmId;
  level: 'low' | 'elevated';
}

export interface OutageInfo {
  firmId: FirmId;
  /** Observed share of capacity lost, 0..1. */
  capacityLoss: number;
  status: 'active' | 'ending' | 'resolved';
}

export interface NewsItem {
  id: string;
  /** Week at whose opening the item becomes readable. */
  turn: number;
  kind: NewsKind;
  category: 'event' | 'market' | 'ownership' | 'company' | 'briefing';
  title: string;
  body: string;
  firmIds: FirmId[];
  causeId?: string;
  importance: 1 | 2 | 3;
  risk?: RiskSignal;
  outage?: OutageInfo;
  /** Living economy: a warning or forecast that may or may not come true. */
  signal?: SignalInfo;
  /** Living economy: an observed event. */
  event?: EventInfo;
  /** Published assessment of the business cycle. */
  cycle?: CyclePhase;
}

/** 'failure' or a key of the balance's event catalogue. */
export type ShockType = string;

export type CyclePhase = 'expansion' | 'slowdown' | 'recession' | 'recovery';

export type Severity = 'minor' | 'major' | 'severe';

export interface SignalInfo {
  type: ShockType;
  /** Identifies what is threatened (firm, sector or demand). */
  target: string;
  firmIds: FirmId[];
  level: number;
  /** Calibrated chance that the event follows within `window` weeks. */
  probability: number;
  window: number;
}

export interface EventInfo {
  shockId: string;
  type: ShockType;
  target: string;
  firmIds: FirmId[];
  phase: 'active' | 'ending' | 'delayed' | 'resolved';
  /** First affected week. */
  start: number;
  /** Size of the disturbance as observed (share of capacity, cost or demand). */
  intensity: number;
  severity: Severity;
  /** Announced repair bill and minimum repair time (failures). */
  repair?: { cost: Cents; weeks: number };
}

/** An event in progress, as every investor knows it. */
export interface ActiveEvent extends Omit<EventInfo, 'phase'> {
  endingAnnounced: boolean;
  delayed: boolean;
}

/** Engine-only: an event that has been set in motion. Investors never see this. */
export interface Shock {
  id: string;
  type: ShockType;
  target: string;
  firmIds: FirmId[];
  created: number;
  /** First affected production week. */
  start: number;
  intensity: number;
  severity: Severity;
  ramp: number;
  plateau: number;
  decay: number;
  cause: string;
  active: boolean;
  /** Failures: restored only once the bill is paid and the minimum time has passed. */
  repair?: { cost: Cents; paid: Cents; weeks: number; delayed: boolean };
  /** Failures: the weekly hazard when it was set in motion. */
  hazard?: number;
  announcedEnding?: boolean;
}

export interface WorldState {
  cycle: {
    phase: CyclePhase;
    weeks: number;
    index: { households: number; external: number };
    /** The latest assessment investors have seen. */
    published: { phase: CyclePhase; week: number };
    /** Phase change waiting to be published. */
    publish?: { phase: CyclePhase; week: number };
  };
  shocks: Shock[];
  /** Last affected week per event type and target, for cooldowns. */
  lastEnd: Record<string, number>;
  quietUntil: number;
  lastSystemic: number;
  /** WORLD-01: export orders relative to the base, drifting with the cycle. */
  trend?: number;
  /** Output of the opening week, the yardstick of the cycle model. */
  baseline: { ebitda: Cents; householdCash: Cents };
}

export type Order =
  /** `limit` (highest price paid / lowest accepted) is required on the capital market (MKT-01). */
  /** FIN-05: propose, answer and manage supply contracts of a company one runs. */
  | { type: 'contract-offer'; firmId: FirmId; counterparty: FirmId; side: 'buy' | 'sell'; terms: ContractTerms; binding: boolean; amends?: string }
  | { type: 'contract-reply'; firmId: FirmId; offerId: string; answer: 'accept' | 'reject' | 'counter'; terms?: ContractTerms }
  | { type: 'contract-act'; firmId: FirmId; contractId: string; action: 'terminate' | 'withhold' | 'resume' }
  | { type: 'contract-delegate'; firmId: FirmId; on: boolean }
  /** FIN-07: the market in claims. `firmId` is the debtor or the selling company, for navigation. */
  | { type: 'debt-sell'; firmId: FirmId; receivableId: string; price: Cents }
  | { type: 'debt-withdraw'; firmId: FirmId; offerId: string }
  | { type: 'debt-buy'; firmId: FirmId; listingId: string }
  | { type: 'debt-bid'; firmId: FirmId; receivableId: string; price: Cents }
  | { type: 'debt-answer'; firmId: FirmId; bidId: string; answer: 'accept' | 'reject' | 'counter'; price?: Cents }
  | { type: 'debt-factor'; firmId: FirmId; receivableId: string; bank: AccountId }
  | { type: 'debt-delegate'; firmId: FirmId; on: boolean }
  /** FIN-01: a bank loan to oneself or to a company one runs. */
  | { type: 'borrow'; firmId: FirmId; borrower: AccountId; lender: AccountId; amount: Cents; term: number; purpose: LoanPurpose; collateral: Pledge[] }
  | { type: 'repay'; firmId: FirmId; loanId: string; amount: Cents }
  | { type: 'deposit'; firmId: FirmId; bank: AccountId; amount: Cents; term: number }
  | { type: 'withdraw'; firmId: FirmId; depositId: string }
  /** Private loans: ask in public, offer, accept. */
  | { type: 'apply'; firmId: FirmId; borrower: AccountId; amount: Cents; term: number; purpose: LoanPurpose; maxRate: number; collateral: Pledge[] }
  | { type: 'lend'; firmId: FirmId; applicationId: string; amount: Cents; rate: number }
  | { type: 'accept-loan'; firmId: FirmId; offerId: string }
  | { type: 'buy'; firmId: FirmId; shares: number; limit?: Cents }
  | { type: 'sell'; firmId: FirmId; shares: number; limit?: Cents }
  /** MKT-01: a block offer to one investor. `side` is what the author wants to do. */
  | { type: 'offer'; firmId: FirmId; side: 'buy' | 'sell'; counterparty: InvestorId | 'marketFund' | 'savingsFund'; shares: number; price: Cents }
  /** MKT-01: answer to a standing offer addressed to the author. */
  | { type: 'reply'; firmId: FirmId; offerId: string; accept: boolean }
  | {
      type: 'policy';
      firmId: FirmId;
      dividend: DividendPolicy;
      outputLimitPct: OutputLimit;
      maintenance: MaintenanceLevel;
      mandate?: MandateType;
      delegated?: boolean;
      stockWeeks?: number;
      pricing?: PricingPolicy;
      price?: Cents;
      sourcing?: SourcingPolicy;
      suppliers?: Partial<BySector<FirmId>>;
      manual?: Partial<Record<BoardArea, boolean>>;
    }
  /** WORLD-02: a bid to shareholders, and a shareholder's answer to one. */
  | { type: 'tender'; firmId: FirmId; price: Cents; minShares: number; shares: number; requireControl: boolean; holders?: AccountId[] }
  | { type: 'tender-reply'; firmId: FirmId; tenderId: string; shares: number }
  /** WORLD-02: offering shares and subscribing to an offer. */
  | { type: 'offering'; firmId: FirmId; newShares: number; secondaryShares: number; price: Cents; minShares: number; listing: boolean }
  | { type: 'subscribe'; firmId: FirmId; offeringId: string; shares: number }
  /** WORLD-02: founding a company, joining a founding round and running a venture. */
  | { type: 'found'; firmId: FirmId; name: string; sector: SectorId; size: VentureSize; plan: VenturePlan; shares: number; minShares: number; mandate: MandateType }
  | { type: 'join'; firmId: FirmId; shares: number }
  | { type: 'venture'; firmId: FirmId; action: 'cancel' | 'pause' | 'resume' | 'fund'; shares?: number }
  /** CORP-01: start an investment. */
  | { type: 'project'; firmId: FirmId; project: ProjectType }
  /** CORP-01: pause, resume or cancel a running project. */
  | { type: 'project-control'; firmId: FirmId; projectId: string; action: 'pause' | 'resume' | 'cancel' | 'raise' };

export type TradeOrder = Extract<Order, { type: 'buy' | 'sell' }>;
export type OfferOrder = Extract<Order, { type: 'offer' }>;
export const isTrade = (order: Order): order is TradeOrder => order.type === 'buy' || order.type === 'sell';

/** A completed transaction between two parties. */
export interface Trade {
  id: string;
  turn: number;
  firmId: FirmId;
  buyer: AccountId;
  seller: AccountId;
  shares: number;
  price: Cents;
  amount: Cents;
  kind: 'auction' | 'block';
  /** References of the orders or offer that produced it. */
  refs: [string, string];
  /** Exchange fee; none is charged in this version. */
  fee: Cents;
}

/** A block offer still waiting for the answer of its recipient. */
export interface StandingOffer {
  id: string;
  /** Week in which it was made. */
  made: number;
  /** Last week in whose settlement it can be accepted. */
  expires: number;
  from: InvestorId | 'marketFund' | 'savingsFund';
  to: InvestorId | 'marketFund' | 'savingsFund';
  firmId: FirmId;
  /** What the author wants to do. */
  side: 'buy' | 'sell';
  shares: number;
  price: Cents;
  counter: boolean;
  note: string;
}

export interface BookLine {
  owner: AccountId;
  shares: number;
  limit: Cents;
}

export interface MarketState {
  /** Transactions inside the history window. */
  trades: Trade[];
  /**
   * The quoted price: moves only with enough volume and by a bounded step.
   * `dividends` per share paid since then are deducted from the reference.
   */
  quote: Record<FirmId, { price: Cents; turn: number; dividends: Cents }>;
  /** The latest actual transaction, however small. */
  last: Record<FirmId, { price: Cents; turn: number; shares: number }>;
  /** Interest left unfilled by last week's auction; expired, shown for information. */
  unfilled: Record<FirmId, { bids: BookLine[]; asks: BookLine[] }>;
  offers: StandingOffer[];
}

export type OrderStatus = 'filled' | 'partial' | 'unfilled' | 'accepted' | 'rejected' | 'countered';

export interface DecisionRecord {
  turn: number;
  investorId: InvestorId;
  order: Order;
  /** Explanation produced by the decision maker (AI only). */
  reason?: string;
  /** Why a management decision was not carried out. */
  cancelled?: string;
  /** Capital market: what happened to the order and why. */
  status?: OrderStatus;
  note?: string;
  /** Shares actually transferred (may be lower than requested when rationed). */
  filledShares?: number;
  amount?: Cents;
}

export interface AiMemory {
  /** Turn of the last purchase per firm, used to avoid churn. */
  lastBuy: Record<FirmId, number>;
  lastSell: Record<FirmId, number>;
  mode: 'accumulate' | 'defensive' | 'recovery';
}

export interface WealthEntry {
  cash: Cents;
  /** Cash plus conservative liquidation value of holdings: the score. */
  realizable: Cents;
  /** Cash plus holdings at fundamental price. */
  paper: Cents;
  /** Capital market: the ranking measure (estimated net worth). */
  score?: Cents;
}

export interface WealthSnapshot {
  /** Number of resolved weeks (0 = opening position). */
  week: number;
  values: Record<InvestorId, WealthEntry>;
}

/** Changes of one firm's equity, split by cause. */
export interface ValueParts {
  /** Change of cash held by the companies (earnings kept, net of dividends). */
  firmCash: Cents;
  /** Change of enterprise value caused by earnings. */
  earnings: Cents;
  /** Change of enterprise value caused by the asset floor. */
  assets: Cents;
  inventory: Cents;
  /** Growth (negative) or repair (positive) of the maintenance backlog. */
  upkeep: Cents;
  arrears: Cents;
  /** Price rounding and the zero bound of equity. */
  other: Cents;
}

export interface AttributionParts extends ValueParts {
  /** Half spread paid on trades. */
  spread: Cents;
  /** Price impact beyond the spread paid on trades. */
  slippage: Cents;
  /** Charge on the investor's own idle cash. */
  levy: Cents;
  /** FIN-01: interest earned and paid, and losses on claims and savings. */
  finance?: Cents;
}

export interface PositionTotals {
  invested: Cents;
  sales: Cents;
  dividends: Cents;
  /** ECO-13B careers: shares held at average cost and the profit realised by selling. */
  basis?: { shares: number; cost: Cents };
  realized?: Cents;
}

export interface InvestorTotals {
  positions: Record<FirmId, PositionTotals>;
  parts: AttributionParts;
}

export interface GameState {
  schemaVersion: number;
  balanceVersion: string;
  scenarioId: string;
  seed: string;
  /** Length of this game in weeks; null = career without a time limit. */
  turns: number | null;
  /** How many past weeks are kept in detail; null = all of them. */
  historyWeeks: number | null;
  /** Week of the first entry of `valuationHistory` and `priceHistory`. */
  historyStart: number;
  /** Balances just before the oldest transaction still in the ledger. */
  checkpoint: Record<AccountId, Cents>;
  /** Lifetime results per investor, unaffected by dropping old history. */
  totals: Record<InvestorId, InvestorTotals>;
  /** Week about to be played, 1-based. */
  turn: number;
  status: 'playing' | 'finished';
  /** Balances at the start of the game. */
  openingAccounts: Record<AccountId, Cents>;
  accounts: Record<AccountId, Cents>;
  ledger: Transaction[];
  firms: Record<FirmId, FirmState>;
  /** shares[firmId][ownerId] */
  shares: Record<FirmId, Record<AccountId, number>>;
  prices: BySector<Cents>;
  /** priceHistory[0] is the opening quote. */
  priceHistory: BySector<Cents>[];
  sectorReports: BySector<SectorReport>[];
  /** valuationHistory[0] is the opening valuation. */
  valuationHistory: Record<FirmId, Valuation>[];
  /** Traded shares per firm per resolved week. */
  volumeHistory: Record<FirmId, number>[];
  news: NewsItem[];
  decisions: DecisionRecord[];
  wealthHistory: WealthSnapshot[];
  aiMemory: Partial<Record<InvestorId, AiMemory>>;
  /** Capital market state; absent in games on earlier balances. */
  market?: MarketState;
  /** WORLD-01: smoothed weekly wage income of households and their opening budget. */
  households?: { income: Cents; baseline: Cents; capital?: Cents };
  /** ECO-13B: smoothed weekly earnings of foreigners here and the opening value of exports. */
  external?: { income: Cents; baseline: Cents };
  /** FIN-01: loans, savings, applications and bank books. */
  finance?: FinanceState;
  /** FIN-05: supply contracts, negotiations and contract debts. */
  contracts?: ContractState;
  /** FIN-07: offers and trades of claims; the claims themselves stay loans and contract debts. */
  debt?: DebtState;
  /** ECO-13B: books of the market maker and of the household savings fund. */
  institutions?: { marketFund: Institution; savingsFund: Institution };
  /** WORLD-02: share offerings of the retained history. */
  offerings?: Offering[];
  /** WORLD-02: companies founded and operating, in order of their start. */
  companies?: FirmDef[];
  /** WORLD-02: founding projects. */
  ventures?: Venture[];
  /** WORLD-02: bids of the retained history; open ones hold the bidder's money. */
  tenders?: Tender[];
  /** ECO-13A: weekly record of the economy, newest last. */
  economy?: EconomyWeek[];
  /** Hidden state of the living economy; absent in games without dynamic events. */
  world?: WorldState;
}
