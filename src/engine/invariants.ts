/** Hard checks run after every resolved week and after loading a save. */
import { ventureEscrow } from './ventures';
import { isOpen, owed } from './finance/books';
import { bidEscrow, receivableOf } from './debt/books';
import { carrying } from './debt/lot';
import { sharesOf } from './shares';
import { worldOf } from './config/world';
import { balanceOf } from './config/versions';

import { bookEquity } from './companies';
import { FULL_CONDITION } from './maintenance';
import { replayBalances, totalMoney } from './ledger';
import type { GameState } from './types';

export class InvariantError extends Error {
  override name = 'InvariantError';
}

function fail(message: string): never {
  throw new InvariantError(message);
}

/** The path to the first number that is not finite; built only when there is one. */
function badNumber(value: object): string | undefined {
  for (const key in value) {
    const child = (value as Record<string, unknown>)[key];
    if (typeof child === 'number') {
      if (!Number.isFinite(child)) return key;
    } else if (child !== null && typeof child === 'object') {
      const found = badNumber(child);
      if (found !== undefined) return `${key}.${found}`;
    }
  }
  return undefined;
}

export function checkInvariants(state: GameState): void {
  const bad = badNumber(state);
  if (bad !== undefined) fail(`Non-finite number at state.${bad}`);
  const balance = balanceOf(state);

  // Money: closed pool, non-negative integers, fully explained by the ledger.
  if (totalMoney(state.accounts) !== totalMoney(state.openingAccounts)) fail('Total money changed');
  if (totalMoney(state.checkpoint) !== totalMoney(state.openingAccounts)) fail('Checkpoint money changed');
  const replayed = replayBalances(state.checkpoint, state.ledger);
  for (const [id, amount] of Object.entries(state.accounts)) {
    if (!Number.isSafeInteger(amount) || amount < 0) fail(`Invalid balance of ${id}: ${amount}`);
    if (replayed[id] !== amount) fail(`Ledger does not explain balance of ${id}`);
  }
  state.ledger.forEach((tx, i) => {
    if (tx.id !== state.ledger[0].id + i) fail(`Ledger ids are not sequential at ${i}`);
    if (!Number.isSafeInteger(tx.amount) || tx.amount <= 0) fail(`Invalid ledger amount, tx ${tx.id}`);
    if (tx.from === tx.to) fail(`Self transfer, tx ${tx.id}`);
  });

  // Ownership: exactly 100 shares per firm, each with one owner.
  for (const firm of worldOf(balance).firms) {
    const book = state.shares[firm.id];
    let total = 0;
    for (const [owner, shares] of Object.entries(book)) {
      if (!Object.hasOwn(state.accounts, owner)) fail(`Unknown owner ${owner} of ${firm.id}`);
      if (!Number.isInteger(shares) || shares < 0) fail(`Invalid share count of ${firm.id}`);
      total += shares;
    }
    if (total !== sharesOf(balance, state.firms[firm.id])) fail(`${firm.id} has ${total} shares`);
  }

  // ECO-13B: the books of institutions cover exactly the shares they hold.
  if (state.institutions) {
    for (const holder of ['marketFund', 'savingsFund'] as const) {
      const { basis } = state.institutions[holder];
      for (const firm of worldOf(balance).firms) {
        const held = state.shares[firm.id][holder] ?? 0;
        const booked = basis[firm.id]?.shares ?? 0;
        if (held !== booked) fail(`Books of ${holder} show ${booked} shares of ${firm.id}, it holds ${held}`);
        if ((basis[firm.id]?.cost ?? 0) < 0) fail(`Negative cost basis of ${holder} in ${firm.id}`);
      }
    }
  }

  // FIN-01: debts are whole, backed pledges exist once and companies carry exactly their loans.
  if (state.finance) {
    const pledges: Record<string, number> = {};
    for (const loan of state.finance.loans) {
      if (loan.outstanding < 0 || loan.accrued < 0 || loan.overdue < 0 || loan.overdue > loan.outstanding || loan.outstanding > loan.principal) {
        fail(`Invalid amounts of loan ${loan.id}`);
      }
      if (loan.recovered === 0 && loan.outstanding !== loan.principal - loan.paidPrincipal) {
        fail(`Principal of loan ${loan.id} does not match its repayments`);
      }
      if (!Object.hasOwn(state.accounts, loan.lender) || !Object.hasOwn(state.accounts, loan.borrower)) fail(`Unknown party of loan ${loan.id}`);
      if (!isOpen(loan) && owed(loan) !== 0) fail(`Closed loan ${loan.id} still owed`);
      if (isOpen(loan)) for (const p of loan.collateral) pledges[`${p.firmId}|${p.owner}`] = (pledges[`${p.firmId}|${p.owner}`] ?? 0) + p.shares;
    }
    for (const [key, shares] of Object.entries(pledges)) {
      const [firmId, owner] = key.split('|');
      if (shares > (state.shares[firmId]?.[owner] ?? 0)) fail(`${owner} pledged more shares of ${firmId} than held`);
    }
    for (const d of state.finance.deposits) if (d.amount < 0 || d.accrued < 0) fail(`Invalid deposit ${d.id}`);
    for (const firm of Object.values(state.firms)) {
      const debt = state.finance.loans.filter((l) => l.borrower === firm.id).reduce((a, l) => a + owed(l), 0);
      if ((firm.debt ?? 0) !== debt) fail(`Debt of ${firm.id} does not match its loans`);
    }
  }

  // FIN-05: contract amounts are sound and companies carry exactly what contracts leave them.
  if (state.contracts) {
    const book = state.contracts;
    const assets: Record<string, number> = {};
    const debts: Record<string, number> = {};
    const add = (map: Record<string, number>, id: string, v: number) => (map[id] = (map[id] ?? 0) + v);
    for (const c of book.contracts) {
      if (c.advance < 0 || c.advance > c.prepaid || c.paid < 0 || c.paid > c.billed || c.delivered < 0 || c.backlog < 0) fail(`Invalid amounts of contract ${c.id}`);
      if (c.closed !== undefined && c.advance !== 0) fail(`Closed contract ${c.id} still holds a prepayment`);
      add(assets, c.buyer, c.advance);
      add(debts, c.seller, c.advance);
    }
    for (const o of book.offers) {
      if (o.escrow < 0 || (o.status !== 'open' && o.escrow !== 0)) fail(`Invalid money held for offer ${o.id}`);
      if (o.status === 'open') add(assets, o.buyer, o.escrow);
    }
    for (const claim of book.claims) {
      if (claim.paid < 0 || claim.paid > claim.amount) fail(`Invalid claim ${claim.id}`);
      const due = claim.amount - claim.paid;
      const provision = claim.provision ?? 0;
      if (provision < 0 || provision > claim.amount) fail(`Invalid provision of claim ${claim.id}`);
      if (!Object.hasOwn(state.accounts, claim.creditor) || claim.creditor === claim.debtor) fail(`Invalid creditor of claim ${claim.id}`);
      add(assets, claim.creditor, carrying(due, provision, claim.lot));
      add(debts, claim.debtor, due);
    }
    for (const firm of Object.values(state.firms)) {
      if ((firm.advances ?? 0) !== (assets[firm.id] ?? 0)) fail(`Prepayments and claims of ${firm.id} do not match its contracts`);
      if ((firm.owed ?? 0) !== (debts[firm.id] ?? 0)) fail(`Contract debts of ${firm.id} do not match its contracts`);
    }
  }

  // FIN-07: offers hold exactly their money, a claim is offered once, books of bought claims are sound.
  if (state.debt) {
    const listed = new Set<string>();
    for (const l of state.debt.listings) {
      if (l.status !== 'open') continue;
      if (listed.has(l.receivableId)) fail(`Claim ${l.receivableId} is offered twice`);
      listed.add(l.receivableId);
      if (!(l.price > 0) || receivableOf(state, l.receivableId)?.creditor !== l.seller) fail(`Invalid sale offer ${l.id}`);
    }
    for (const b of state.debt.bids) {
      if (b.status === 'open' ? b.escrow !== b.price || b.price <= 0 : b.escrow !== 0) fail(`Invalid money held for bid ${b.id}`);
    }
    for (const x of [...(state.finance?.loans ?? []), ...(state.contracts?.claims ?? [])]) {
      if (x.lot && (x.lot.basis < 0 || x.lot.face < 0 || x.lot.basis > x.lot.cost)) fail(`Invalid books of bought claim ${x.id}`);
    }
  }

  // Standing promises are covered, so that next week's orders can be checked.
  for (const id of worldOf(balance).investorIds) {
    const cash =
      (state.finance?.offers ?? []).filter((o) => o.status === 'offered' && o.lender === id).reduce((a, o) => a + o.amount, 0) +
      (state.market?.offers ?? []).filter((o) => o.from === id && o.side === 'buy').reduce((a, o) => a + o.shares * o.price, 0);
    if (cash > (state.accounts[id] ?? 0)) fail(`${id} promised more money than held`);
  }

  // Money held for bids is exactly what the open ones set aside.
  if (state.tenders || state.ventures) {
    const held =
      bidEscrow(state.debt) +
      (state.contracts?.offers ?? []).filter((o) => o.status === 'open').reduce((a, o) => a + o.escrow, 0) +
      (state.tenders ?? []).filter((t) => t.status === 'open').reduce((a, t) => a + t.escrow, 0) +
      (state.ventures ?? []).reduce((a, v) => a + ventureEscrow(v), 0);
    if ((state.accounts.escrow ?? 0) !== held) fail('Escrow does not match open bids');
  }

  // Building sites: every issued share has one owner and the books explain the money.
  for (const venture of state.ventures ?? []) {
    if (venture.status !== 'building') continue;
    const total = Object.values(state.shares[venture.id]).reduce((a, n) => a + n, 0);
    if (total !== venture.issued) fail(`${venture.id} has ${total} of ${venture.issued} shares`);
    const project = venture.project!;
    if (project.paid > project.budget! || project.orders!.reduce((a, o) => a + o.spent, 0) !== project.paid) fail(`Books of ${venture.id} do not match`);
  }

  // Firms: no negative stock or liability; books reconcile with results.
  for (const firm of Object.values(state.firms)) {
    if ((firm.repairDue ?? 0) < 0) fail(`Negative repair bill of ${firm.id}`);
    if (firm.corp) {
      const unfinished = firm.corp.projects
        .filter((p) => p.status !== 'completed' && p.status !== 'cancelled')
        .reduce((a, p) => a + p.paid, 0);
      if (unfinished !== firm.corp.inProgress) fail(`Construction in progress of ${firm.id} does not match its projects`);
      if (firm.corp.projects.some((p) => p.paid < 0 || p.paid > (p.budget ?? p.cost))) fail(`Overpaid project of ${firm.id}`);
      for (const p of firm.corp.projects) {
        if (!p.orders) continue;
        if (p.orders.reduce((a, o) => a + o.spent, 0) !== p.paid) fail(`Orders of ${p.id} do not explain its cost`);
        if (p.orders.some((o) => o.delivered < 0 || o.delivered > o.required || o.imported > o.delivered)) {
          fail(`Invalid deliveries of ${p.id}`);
        }
        if (p.status === 'completed' && p.orders.some((o) => o.required - o.delivered > Math.max(1000, Math.floor(o.required / 500)))) {
          fail(`${p.id} finished without its deliveries`);
        }
      }
    }
    if (firm.arrears < 0 || firm.ppe < 0) fail(`Negative balance sheet item of ${firm.id}`);
    if (!Number.isInteger(firm.condition) || firm.condition < 0 || firm.condition > FULL_CONDITION) {
      fail(`Invalid technical condition of ${firm.id}`);
    }
    for (const stock of Object.values(firm.inventory) as { qty: number; cost: number }[]) {
      if (!Number.isSafeInteger(stock.qty) || stock.qty < 0 || stock.cost < 0) {
        fail(`Invalid inventory of ${firm.id}`);
      }
    }
    const last = firm.reports[firm.reports.length - 1];
    if (!last) continue;
    if (bookEquity(firm, state.accounts[firm.id]) !== last.bookEquity) fail(`Stale report of ${firm.id}`);
    firm.reports.forEach((report, i) => {
      const previous = i === 0 ? firm.bookEquityBase : firm.reports[i - 1].bookEquity;
      if (report.bookEquity - previous !== report.netIncome - report.dividends) {
        fail(`Accounting identity broken for ${firm.id}, week ${report.turn}`);
      }
      if (report.output > report.capacity) fail(`${firm.id} produced above capacity in week ${report.turn}`);
    });
  }

  // Goods: nothing is delivered that was not produced or held.
  for (const week of state.sectorReports) {
    for (const [sector, report] of Object.entries(week)) {
      if (report.delivered > report.offered) fail(`Sold non-existing ${sector}`);
      if (report.delivered + (report.imported ?? 0) > report.desired) fail(`Delivered more ${sector} than ordered`);
    }
  }
}
