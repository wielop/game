/**
 * Firm accounting (accrual basis).
 *
 *   EBITDA     = revenue - inputCost - wages - waste - fixed - storage - maintenance
 *   Net income = EBITDA - depreciation
 *   Equity     = cash + inventory at cost + PPE - arrears
 *   Change in equity = net income - dividends        (checked by invariants)
 *
 * Cost of unsold output is capitalised into inventory, so `inputCost` and `wages`
 * of a week with unsold goods cover only what was actually sold.
 */
import type { Balance } from './config/balance';
import { firmConfig, worldOf } from './config/world';
import type { FirmPlan, GoodsFlow } from './production';
import { sum } from './resources';
import {
  type BySector,
  type Cents,
  type FirmState,
  type Stock,
} from './types';

export function inventoryValue(inventory: FirmState['inventory']): Cents {
  return sum((Object.values(inventory) as Stock[]).map((s) => s.cost));
}

export function bookEquity(firm: FirmState, cash: Cents): Cents {
  return cash + inventoryValue(firm.inventory) + firm.ppe + (firm.corp?.inProgress ?? 0) - firm.arrears - (firm.debt ?? 0) + (firm.advances ?? 0) - (firm.owed ?? 0);
}

export interface FirmResult {
  revenue: Cents;
  purchases: Cents;
  inputCost: Cents;
  wages: Cents;
  waste: Cents;
  fixedCosts: Cents;
  storageCost: Cents;
  /** Operating result before maintenance, which is decided after sales. */
  ebitda: Cents;
  inventory: FirmState['inventory'];
}

function addStock(inventory: FirmState['inventory'], key: keyof BySector<unknown>, qty: number, cost: Cents) {
  const current = inventory[key] ?? { qty: 0, cost: 0 };
  inventory[key] = { qty: current.qty + qty, cost: current.cost + cost };
}

/** Removes `qty` at weighted average cost and returns the removed cost. */
function takeStock(inventory: FirmState['inventory'], key: keyof BySector<unknown>, qty: number): Cents {
  const current = inventory[key];
  if (!current || qty <= 0) return 0;
  if (qty > current.qty) throw new Error(`Negative inventory of ${key}`);
  const cost = qty === current.qty ? current.cost : Math.floor((current.cost * qty) / current.qty);
  if (qty === current.qty) delete inventory[key];
  else inventory[key] = { qty: current.qty - qty, cost: current.cost - cost };
  return cost;
}

export function firmResult(
  balance: Balance,
  firm: FirmState,
  plan: FirmPlan,
  flows: GoodsFlow[],
  storageEnabled: boolean,
): FirmResult {
  const sectorId = firmConfig(firm.id).sector;
  const inventory: FirmState['inventory'] = {};
  for (const s of worldOf(balance).sectorIds) {
    const stock = firm.inventory[s];
    if (stock) inventory[s] = { ...stock };
  }

  let purchases = 0;
  let revenue = 0;
  for (const flow of flows) {
    // Investment goods are capitalised through the project, not stocked.
    if (flow.buyer === firm.id && !flow.order) {
      purchases += flow.amount;
      addStock(inventory, flow.sector, flow.qty, flow.amount);
    }
    if (flow.seller === firm.id) revenue += flow.amount;
  }

  let consumedCost = 0;
  let waste = 0;
  for (const s of worldOf(balance).sectorIds) {
    consumedCost += takeStock(inventory, s, plan.consumed[s] ?? 0);
    waste += takeStock(inventory, s, plan.wasted[s] ?? 0);
  }

  // Output not sold this week goes to stock (or expires).
  const openingOwn = firm.inventory[sectorId]?.qty ?? 0;
  const soldFromStock = Math.min(openingOwn, plan.sold);
  const stockCost = takeStock(inventory, sectorId, soldFromStock);
  const soldFromOutput = plan.sold - soldFromStock;
  const unsold = plan.output - soldFromOutput;
  const productionCost = consumedCost + plan.wages;
  const unsoldCost = unsold > 0 ? Math.floor((productionCost * unsold) / plan.output) : 0;
  const unsoldWages = productionCost > 0 ? Math.round((plan.wages * unsoldCost) / productionCost) : 0;
  if (unsoldCost > 0 || unsold > 0) {
    if (storageEnabled && balance.sectors[sectorId].storable) {
      addStock(inventory, sectorId, unsold, unsoldCost);
    } else {
      waste += unsoldCost;
    }
  }
  const wages = plan.wages - unsoldWages;
  const inputCost = consumedCost - (unsoldCost - unsoldWages) + stockCost;
  const fixedCosts = plan.fixedPaid + plan.fixedUnpaid;
  const storageCost = plan.storagePaid + plan.storageUnpaid;

  return {
    revenue,
    purchases,
    inputCost,
    wages,
    waste,
    fixedCosts,
    storageCost,
    ebitda: revenue - inputCost - wages - waste - fixedCosts - storageCost,
    inventory,
  };
}

