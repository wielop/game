/** Fundamental valuation: depends on accounts and results only, never on trades. */
import type { Balance } from './config/balance';
import { sharesOf } from './shares';
import { inventoryValue } from './companies';
import { FULL_CONDITION, replacementValue, restoreCost } from './maintenance';
import { sum } from './resources';
import type { Cents, CyclePhase, FirmState, Valuation } from './types';

export function normalizedEbitda(history: Cents[], window: number): Cents {
  const recent = history.slice(-window);
  if (recent.length === 0) return 0;
  return Math.round(sum(recent) / recent.length);
}

/** Public circumstances of a valuation (forward-looking model only). */
export interface ValuationOutlook {
  /** Published assessment of the business cycle. */
  phase?: CyclePhase;
  /** Earnings expected to be lost while a known disruption lasts. */
  lostEarnings?: Cents;
  /** Week of the valuation: recent investments fade from view. */
  week?: number;
  /** Market value of the stored goods, if lower than their cost. */
  stockValue?: Cents;
}

/** Cautious value of money in running and freshly finished projects. */
export function investmentCredit(balance: Balance, firm: Pick<FirmState, 'corp'>, week?: number): Cents {
  const rules = balance.corp?.valuation;
  if (!rules || !firm.corp) return 0;
  let value = 0;
  for (const project of firm.corp.projects) {
    if (project.status === 'cancelled') continue;
    if (project.status !== 'completed') value += project.paid;
    else if (week !== undefined) {
      value += project.paid * Math.max(0, 1 - (week - project.closed!) / rules.fadeWeeks);
    }
  }
  return Math.round(rules.credit * value);
}

/**
 * Sustainable weekly earnings: a long average without its extremes, a smaller
 * weight on the latest weeks and the published outlook of the economy.
 */
export function sustainableEbitda(balance: Balance, history: Cents[], phase?: CyclePhase): Cents {
  const { forward, ebitdaWindow } = balance.valuation;
  if (!forward) return normalizedEbitda(history, ebitdaWindow);
  const long = history.slice(-forward.longWindow);
  if (long.length === 0) return 0;
  const sorted = [...long].sort((a, b) => a - b);
  const cut = Math.floor(sorted.length * forward.trim);
  const core = sorted.slice(cut, sorted.length - cut);
  const average = sum(core) / core.length;
  const blended =
    (1 - forward.recentWeight) * average + forward.recentWeight * normalizedEbitda(history, ebitdaWindow);
  return Math.round(blended * (phase ? forward.outlook[phase] : 1));
}

export function valueFirm(
  balance: Balance,
  firm: Pick<FirmState, 'id' | 'ppe' | 'arrears' | 'inventory' | 'ebitdaHistory' | 'condition' | 'repairDue' | 'corp' | 'issued' | 'founded' | 'debt' | 'advances' | 'owed'>,
  cash: Cents,
  outlook: ValuationOutlook = {},
): Valuation {
  const { ebitdaMultiple, ppeFloor, floorBasis, inventoryHaircut, forward } = balance.valuation;
  const ebitda = sustainableEbitda(balance, firm.ebitdaHistory, outlook.phase);
  const assets = floorBasis === 'book' ? firm.ppe : replacementValue(balance, firm);
  const floorValue = Math.round(ppeFloor * assets);
  const lost = forward ? (outlook.lostEarnings ?? 0) : 0;
  const earningsValue = Math.max(0, ebitdaMultiple * Math.max(0, ebitda) - lost);
  // WORLD-02: a company founded recently has no earnings history yet; the money built
  // into it counts, fading as real results take over. It is not added on top of them.
  const launch =
    firm.founded && outlook.week !== undefined && balance.ventures
      ? Math.round(firm.founded.built * Math.max(0, 1 - (outlook.week - firm.founded.turn) / balance.ventures.launchWeeks))
      : 0;
  const enterpriseValue = Math.max(floorValue, earningsValue, launch) + investmentCredit(balance, firm, outlook.week);
  const stored = Math.min(inventoryValue(firm.inventory), outlook.stockValue ?? Number.MAX_SAFE_INTEGER);
  const inventory = Math.round(inventoryHaircut * stored);
  // Neglected upkeep and unpaid repair bills are both owed before shareholders.
  const backlog =
    (balance.maintenance.enabled ? restoreCost(balance, firm, FULL_CONDITION - firm.condition) : 0) +
    (firm.repairDue ?? 0);
  // Companies hold no receivables yet. Loans (FIN-01) are owed before shareholders;
  // the borrowed cash itself is in `cash`, so debt is counted exactly once.
  const debt = firm.debt ?? 0;
  // FIN-05: money paid for goods not yet received counts for the buyer and is owed by the
  // seller; a signed contract is worth only what its deliveries later earn.
  const advances = firm.advances ?? 0;
  const owed = firm.owed ?? 0;
  const equity = Math.max(0, enterpriseValue + cash + inventory + advances - firm.arrears - backlog - debt - owed);
  return {
    normalizedEbitda: ebitda,
    earningsValue,
    floorValue,
    enterpriseValue,
    cash,
    inventoryValue: inventory,
    arrears: firm.arrears,
    backlog,
    ...(debt ? { debt } : {}),
    ...(advances ? { advances } : {}),
    ...(owed ? { owed } : {}),
    equity,
    price: Math.round(equity / sharesOf(balance, firm)),
    atAssetFloor: floorValue >= earningsValue,
  };
}
