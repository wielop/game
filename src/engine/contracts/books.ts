/** FIN-05: reading the book of supply contracts. */
import type { Balance } from '../config/balance';
import { worldOf } from '../config/world';
import { carrying } from '../debt/lot';
import { isOpen as openProject } from '../corp/projects';
import { profile } from '../corp/profile';
import { controlNeeded, sharesOf } from '../shares';
import { toQty, valueOf } from '../resources';
import { controllerOf } from '../ownership';
import type { AccountId, BySector, Cents, ContractClaim, ContractOffer, ContractState, FirmId, FirmState, GameState, Qty, SectorId, SupplyContract } from '../types';

export const emptyContracts = (): ContractState => ({ contracts: [], offers: [], claims: [], seq: 0 });

export const isRunning = (c: SupplyContract): boolean => c.status === 'active' || c.status === 'breached' || c.status === 'suspended';

export const contractsOf = (book: ContractState | undefined, firmId: FirmId): SupplyContract[] =>
  (book?.contracts ?? []).filter((c) => c.seller === firmId || c.buyer === firmId);

export const claimDue = (c: ContractClaim): Cents => c.amount - c.paid;

export const priceAt = (c: Pick<SupplyContract, 'pricing' | 'product'>, prices: BySector<Cents>): Cents =>
  c.pricing.type === 'fixed' ? c.pricing.price : Math.max(1, Math.round(prices[c.product] * c.pricing.multiplier));

/** Quantity still to be delivered over the whole contract. */
export const remainingQty = (c: SupplyContract, turn: number): Qty =>
  c.weekly * Math.max(0, c.end - Math.max(turn, c.start) + 1) + c.backlog;

/** Quantity that falls due in week `turn`. */
export function dueQty(c: SupplyContract, turn: number): Qty {
  if (!isRunning(c) || turn < c.start) return 0;
  const makeUp = Math.min(c.backlog, Math.ceil(c.weekly / 2));
  return (turn <= c.end ? c.weekly : 0) + makeUp;
}

/** Weekly volume a seller has promised: running contracts and binding offers. */
export function committedOf(
  book: ContractState | undefined,
  seller: FirmId,
  turn: number,
  skip?: string,
  reservedOnly = false,
  /** The offer being judged: what it holds is what it asks for. */
  offerId?: string,
): Qty {
  let total = 0;
  for (const c of book?.contracts ?? []) {
    if (c.seller === seller && c.id !== skip && isRunning(c) && c.end >= turn && (!reservedOnly || c.reserved)) total += c.weekly;
  }
  for (const o of book?.offers ?? []) {
    if (o.status === 'open' && o.id !== offerId && o.binding && o.from === seller && o.seller === seller && o.amends !== skip && (!reservedOnly || o.terms.reserved)) {
      total += o.amends ? 0 : o.terms.weekly;
    }
  }
  return total;
}

/** Capacity a company has or is already building. */
export function plannedCapacity(balance: Balance, firm: FirmState): Qty {
  const now = toQty(profile(balance, firm).units);
  const project = firm.corp?.projects.find((p) => openProject(p) && p.type.startsWith('expansion'));
  const added = project ? ((balance.corp?.projects[project.type] as { capacity?: number } | undefined)?.capacity ?? 0) : 0;
  return Math.floor(now * (1 + added));
}

/** Weekly use of an input at full capacity plus what an open project still orders each week. */
export function weeklyNeed(balance: Balance, firm: FirmState, product: SectorId): { production: Qty; projects: Qty; projectOpen: Qty } {
  const plant = profile(balance, firm);
  const production = Math.ceil((toQty(plant.units) * (plant.recipe[product] ?? 0)) / 1000);
  let projects = 0;
  let projectOpen = 0;
  for (const project of firm.corp?.projects ?? []) {
    if (!openProject(project) || !project.orders) continue;
    for (const order of project.orders) {
      if (order.supplier !== product) continue;
      const open = Math.max(0, order.required - order.delivered);
      projectOpen += open;
      projects += Math.ceil(open / Math.max(1, project.weeks - project.progress));
    }
  }
  return { production, projects, projectOpen };
}

/**
 * Companies one investor stands on both sides of: it runs one of them and runs
 * or owns a noticeable part of the other.
 */
export function related(
  balance: Balance,
  state: Pick<GameState, 'shares' | 'firms'>,
  a: FirmId,
  b: FirmId,
): boolean {
  const share = balance.contracts!.relatedShare;
  const investors = worldOf(balance).investorIds;
  const controller = (id: FirmId) => controllerOf(state.shares[id], controlNeeded(balance, state.firms[id]), investors);
  return ([[a, b], [b, a]] as const).some(([run, other]) => {
    const who = controller(run) as AccountId | null;
    return who !== null && (controller(other) === who || (state.shares[other][who] ?? 0) >= share * sharesOf(balance, state.firms[other]));
  });
}

export const weeklyValue = (c: Pick<SupplyContract, 'pricing' | 'product' | 'weekly'>, prices: BySector<Cents>): Cents =>
  valueOf(c.weekly, priceAt(c, prices));

/** Public: a contract large enough to be announced, with its terms. */
export const isMaterial = (balance: Balance, state: Pick<GameState, 'firms'>, c: Pick<SupplyContract, 'seller' | 'weekly'>): boolean =>
  c.weekly * 4 >= toQty(profile(balance, state.firms[c.seller]).units);

/**
 * Contracts keep their own assets and debts on the company: prepayments (paid or
 * held for a binding offer) and unpaid claims.
 */
export function syncContracts(state: Pick<GameState, 'firms' | 'contracts'>): void {
  const book = state.contracts;
  if (!book) return;
  const assets: Record<FirmId, Cents> = {};
  const debts: Record<FirmId, Cents> = {};
  const add = (map: Record<FirmId, Cents>, id: FirmId, v: Cents) => (map[id] = (map[id] ?? 0) + v);
  for (const c of book.contracts) {
    if (!c.advance) continue;
    add(assets, c.buyer, c.advance);
    add(debts, c.seller, c.advance);
  }
  for (const o of book.offers) if (o.status === 'open' && o.escrow) add(assets, o.buyer, o.escrow);
  for (const claim of book.claims) {
    const due = claimDue(claim);
    if (!due) continue;
    // FIN-07: the creditor counts what it expects to get, the debtor all it owes.
    add(assets, claim.creditor, carrying(due, claim.provision ?? 0, claim.lot));
    add(debts, claim.debtor, due);
  }
  for (const firm of Object.values(state.firms)) {
    if (assets[firm.id]) firm.advances = assets[firm.id];
    else delete firm.advances;
    if (debts[firm.id]) firm.owed = debts[firm.id];
    else delete firm.owed;
  }
}

export const unpaidClaims = (book: ContractState | undefined, debtor: FirmId): Cents =>
  (book?.claims ?? []).reduce((a, c) => a + (c.debtor === debtor ? claimDue(c) : 0), 0);

export const advancesHeld = (book: ContractState | undefined, seller: FirmId): Cents =>
  (book?.contracts ?? []).reduce((a, c) => a + (c.seller === seller ? c.advance : 0), 0);

export const openOffers = (book: ContractState | undefined): ContractOffer[] => (book?.offers ?? []).filter((o) => o.status === 'open');
