/** Builds the input of the physical solver from game-like data. */
import { loadOf, offerPrice, reliability } from './competition';
import type { Balance } from './config/balance';
import { worldOf } from './config/world';
import { profile } from './corp/profile';
import type { FinalDemand } from './demand';
import { unitVariableCost, type MarketSnapshot } from './production';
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
  contracts?: MarketSnapshot['contracts'];
  wageFactor?: Partial<Record<FirmId, number>>;
  reserved?: Partial<Record<FirmId, Cents>>;
  /** CORP-02: offer price of every company this week. */
  offers?: Record<FirmId, Cents>;
  /** ECO-13A: requests of the week and the cash each buyer may use for them. */
  investment?: { requests: InvestmentRequest[]; budgets: Record<AccountId, Cents> };
}): MarketSnapshot {
  const { balance } = input;
  const offers = balance.competition ? (input.offers ?? weekOffers(balance, input.firms, input.prices, input.wageFactor)) : undefined;
  return {
    balance,
    expected: input.expected,
    prices: input.prices,
    demand: input.demand,
    storageEnabled: input.storageEnabled,
    ...(input.contracts ? { contracts: input.contracts } : {}),
    householdCash: input.accounts.households,
    externalCash: input.accounts.external,
    ...(input.investment ? { investment: input.investment.requests, investBudgets: input.investment.budgets } : {}),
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
      const compete = balance.competition;
      return {
        ...(compete
          ? {
              market: {
                offer: offers![firm.id],
                reliability: reliability(compete, firm.reports, plant.units),
                manual: firm.policy.pricing === 'manual',
                sourcing: firm.policy.sourcing ?? 'balanced',
                suppliers: firm.policy.suppliers,
                history: firm.sources,
              },
            }
          : {}),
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

/** Offers of the coming week, from the opening position of every company. */
export function weekOffers(
  balance: Balance,
  firms: FirmState[],
  reference: BySector<Cents>,
  wageFactor: Partial<Record<FirmId, number>> = {},
): Record<FirmId, Cents> {
  const rules = balance.competition!;
  // Input costs are judged at what the market asked last week.
  const last: BySector<Cents> = { ...reference };
  const sums: Partial<BySector<[number, number]>> = {};
  for (const firm of firms) {
    const sector = profile(balance, firm).sector;
    if (!firm.offer) continue;
    const entry = (sums[sector] ??= [0, 0]);
    entry[0] += firm.offer;
    entry[1] += 1;
  }
  for (const [sector, [value, count]] of Object.entries(sums) as [SectorId, [number, number]][]) {
    last[sector] = Math.round(value / count);
  }
  return Object.fromEntries(
    firms.map((firm) => {
      const plant = profile(balance, firm);
      const cost = unitVariableCost(balance, plant.sector, last, wageFactor[firm.id], plant);
      return [firm.id, offerPrice(rules, firm.policy, firm.offer, reference[plant.sector], cost, loadOf(firm.reports))];
    }),
  );
}

