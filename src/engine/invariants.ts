/** Hard checks run after every resolved week and after loading a save. */
import { BALANCE } from './config/balance';
import { bookEquity } from './companies';
import { replayBalances, totalMoney } from './ledger';
import type { GameState } from './types';

export class InvariantError extends Error {
  override name = 'InvariantError';
}

function fail(message: string): never {
  throw new InvariantError(message);
}

function checkNumbers(value: unknown, path: string): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(`Non-finite number at ${path}`);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) checkNumbers(child, `${path}.${key}`);
  }
}

export function checkInvariants(state: GameState): void {
  checkNumbers(state, 'state');

  // Money: closed pool, non-negative integers, fully explained by the ledger.
  if (totalMoney(state.accounts) !== totalMoney(state.openingAccounts)) fail('Total money changed');
  const replayed = replayBalances(state.openingAccounts, state.ledger);
  for (const [id, balance] of Object.entries(state.accounts)) {
    if (!Number.isSafeInteger(balance) || balance < 0) fail(`Invalid balance of ${id}: ${balance}`);
    if (replayed[id] !== balance) fail(`Ledger does not explain balance of ${id}`);
  }
  state.ledger.forEach((tx, i) => {
    if (tx.id !== i + 1) fail(`Ledger ids are not sequential at ${i}`);
    if (!Number.isSafeInteger(tx.amount) || tx.amount <= 0) fail(`Invalid ledger amount, tx ${tx.id}`);
    if (tx.from === tx.to) fail(`Self transfer, tx ${tx.id}`);
  });

  // Ownership: exactly 100 shares per firm, each with one owner.
  for (const firm of BALANCE.firms) {
    const book = state.shares[firm.id];
    let total = 0;
    for (const [owner, shares] of Object.entries(book)) {
      if (!Object.hasOwn(state.accounts, owner)) fail(`Unknown owner ${owner} of ${firm.id}`);
      if (!Number.isInteger(shares) || shares < 0) fail(`Invalid share count of ${firm.id}`);
      total += shares;
    }
    if (total !== BALANCE.market.sharesPerFirm) fail(`${firm.id} has ${total} shares`);
  }

  // Firms: no negative stock or liability; books reconcile with results.
  for (const firm of Object.values(state.firms)) {
    if (firm.arrears < 0 || firm.ppe < 0) fail(`Negative balance sheet item of ${firm.id}`);
    for (const stock of Object.values(firm.inventory)) {
      if (!Number.isSafeInteger(stock.qty) || stock.qty < 0 || stock.cost < 0) {
        fail(`Invalid inventory of ${firm.id}`);
      }
    }
    const last = firm.reports[firm.reports.length - 1];
    if (!last) continue;
    if (bookEquity(firm, state.accounts[firm.id]) !== last.bookEquity) fail(`Stale report of ${firm.id}`);
    firm.reports.forEach((report, i) => {
      const previous = i === 0 ? openingBookEquity(state, firm.id) : firm.reports[i - 1].bookEquity;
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
      if (report.delivered > report.desired) fail(`Delivered more ${sector} than ordered`);
    }
  }
}

function openingBookEquity(state: GameState, firmId: string): number {
  const config = BALANCE.firms.find((f) => f.id === firmId)!;
  return (
    state.openingAccounts[firmId] +
    Math.round(BALANCE.accounting.ppeMultiple * config.capacity * BALANCE.sectors[config.sector].basePrice)
  );
}
