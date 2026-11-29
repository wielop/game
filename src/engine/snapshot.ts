/** Builds the input of the physical solver from game-like data. */
import type { Balance } from './config/balance';
import { firmConfig } from './config/world';
import type { FinalDemand } from './demand';
import type { MarketSnapshot } from './production';
import { valueOf } from './resources';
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
    firms: input.firms.map((firm) => {
      const stock: Partial<BySector<Qty>> = {};
      let storageDue = 0;
      for (const s of SECTOR_IDS) {
        const held = firm.inventory[s];
        if (!held || !input.storageEnabled) continue;
        stock[s] = held.qty;
        storageDue += valueOf(held.qty, Math.floor(balance.sectors[s].basePrice * balance.stock.holdingRate));
      }
      return {
        id: firm.id,
        sector: firmConfig(firm.id).sector,
        capacity: input.capacity[firm.id],
        cash: input.accounts[firm.id],
        arrears: firm.arrears,
        stock,
        storageDue,
        wageFactor: input.wageFactor?.[firm.id],
        reserved: input.reserved?.[firm.id],
      };
    }),
  };
}
