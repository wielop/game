/** Builds the input of the physical solver from game-like data. */
import type { Balance } from './config/balance';
import { worldOf } from './config/world';
import { profile } from './corp/profile';
import type { FinalDemand } from './demand';
import type { MarketSnapshot } from './production';
import { toQty, valueOf } from './resources';
import {
  type AccountId,
  type BySector,
  type Cents,
  type FirmId,
  type FirmState,
  type InvestmentRequest,
  type Qty,
  type SectorId,
} from './types';

export function buildSnapshot(input: {
  balance: Balance;
  firms: FirmState[];
  accounts: Record<AccountId, Cents>;
  prices: BySector<Cents>;
  capacity: Record<FirmId, Qty>;
  demand: FinalDemand;
  storageEnabled: boolean;
  expected?: Partial<BySector<Qty>>;
  wageFactor?: Partial<Record<FirmId, number>>;
  reserved?: Partial<Record<FirmId, Cents>>;
  /** ECO-13A: requests of the week and the cash each buyer may use for them. */
  investment?: { requests: InvestmentRequest[]; budgets: Record<AccountId, Cents> };
}): MarketSnapshot {
  const { balance } = input;
  return {
    balance,
    expected: input.expected,
    prices: input.prices,
    demand: input.demand,
    storageEnabled: input.storageEnabled,
    householdCash: input.accounts.households,
    externalCash: input.accounts.external,
    ...(input.investment ? { investment: input.investment.requests } : {}),
    firms: input.firms.map((firm) => {
      const stock: Partial<BySector<Qty>> = {};
      let storageDue = 0;
      for (const s of worldOf(balance).sectorIds) {
        const held = firm.inventory[s];
        if (!held || !input.storageEnabled) continue;
        stock[s] = held.qty;
        storageDue += valueOf(held.qty, Math.floor(balance.sectors[s].basePrice * balance.stock.holdingRate));
      }
      const plant = profile(balance, firm);
      // Stock aimed at: weeks of full-capacity use, within the warehouse.
      const weeks = Math.min(firm.policy.stockWeeks ?? 0, plant.storageWeeks);
      const restock: Partial<BySector<Qty>> = {};
      if (balance.corp && input.storageEnabled && weeks > 0) {
        for (const [s, perMille] of Object.entries(plant.recipe) as [SectorId, number][]) {
          if (balance.sectors[s].storable) restock[s] = Math.floor((toQty(plant.units) * perMille * weeks) / 1000);
        }
      }
      return {
        id: firm.id,
        sector: plant.sector,
        capacity: input.capacity[firm.id],
        cash: input.accounts[firm.id],
        arrears: firm.arrears,
        stock,
        storageDue,
        wageFactor: input.wageFactor?.[firm.id],
        reserved: input.reserved?.[firm.id],
        ...(firm.corp ? { tech: plant } : {}),
        ...(input.investment?.budgets[firm.id] !== undefined ? { investBudget: input.investment.budgets[firm.id] } : {}),
        ...(Object.keys(restock).length ? { restock } : {}),
      };
    }),
  };
}
