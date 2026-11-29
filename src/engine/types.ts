/**
 * Core domain types. The engine is pure TypeScript: no React, no DOM, no I/O.
 *
 * Units:
 *  - Money (`Cents`) is an integer number of US cents.
 *  - Quantities (`Qty`) are integers in micro-units (1 goods unit = QTY_SCALE).
 *  - Recipes are integers in per-mille (1 unit of input per unit of output = 1000).
 */
export type Cents = number;
export type Qty = number;

export const SECTOR_IDS = ['energy', 'ore', 'logistics', 'steel', 'food', 'construction'] as const;
export type SectorId = (typeof SECTOR_IDS)[number];
export type BySector<T> = Record<SectorId, T>;

export const INVESTOR_IDS = ['player', 'kane', 'voss', 'crowe'] as const;
export type InvestorId = (typeof INVESTOR_IDS)[number];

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
  | 'sharePurchase'
  | 'shareSale'
  | 'dividend';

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
}

/** What stopped a firm from producing more in a given week. */
export type LimitingFactor = 'demand' | 'capacity' | 'cash' | 'margin' | SectorId;

export interface FirmReport {
  turn: number;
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

export interface FirmState {
  id: FirmId;
  ppe: Cents;
  /** Unpaid fixed and storage costs: the only liability a firm can have in M1. */
  arrears: Cents;
  /** Technical condition of the infrastructure, ppm (1 000 000 = as new). */
  condition: number;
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
}

export type Order =
  | { type: 'buy'; firmId: FirmId; shares: number }
  | { type: 'sell'; firmId: FirmId; shares: number }
  | {
      type: 'policy';
      firmId: FirmId;
      dividend: DividendPolicy;
      outputLimitPct: OutputLimit;
      maintenance: MaintenanceLevel;
    };

export interface DecisionRecord {
  turn: number;
  investorId: InvestorId;
  order: Order;
  /** Explanation produced by the decision maker (AI only). */
  reason?: string;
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
}

export interface PositionTotals {
  invested: Cents;
  sales: Cents;
  dividends: Cents;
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
}
