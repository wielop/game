/** Builds the input of the physical solver from game-like data. */
import { firmConfig } from './config/balance';
import type { FinalDemand } from './demand';
import type { MarketSnapshot } from './production';
import {
  SECTOR_IDS,
  type AccountId,
  type BySector,
  type Cents,
  type FirmId,
  type FirmState,
  type Qty,
} from './types';

export function buildSnapshot(input: {
  firms: FirmState[];
  accounts: Record<AccountId, Cents>;
  prices: BySector<Cents>;
  capacity: Record<FirmId, Qty>;
  demand: FinalDemand;
  storageEnabled: boolean;
}): MarketSnapshot {
  return {
    prices: input.prices,
    demand: input.demand,
    storageEnabled: input.storageEnabled,
    householdCash: input.accounts.households,
    externalCash: input.accounts.external,
    firms: input.firms.map((firm) => {
      const stock: Partial<BySector<Qty>> = {};
      for (const s of SECTOR_IDS) {
        const held = firm.inventory[s];
        if (held && input.storageEnabled) stock[s] = held.qty;
      }
      return {
        id: firm.id,
        sector: firmConfig(firm.id).sector,
        capacity: input.capacity[firm.id],
        cash: input.accounts[firm.id],
        arrears: firm.arrears,
        stock,
      };
    }),
  };
}
