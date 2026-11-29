/**
 * The only way money moves. Every transfer is validated before any mutation and
 * recorded; a failed transfer leaves the books untouched.
 */
import type { AccountId, Cents, Transaction } from './types';

export interface Books {
  accounts: Record<AccountId, Cents>;
  ledger: Transaction[];
}

export type Payment = Omit<Transaction, 'id'>;

export class LedgerError extends Error {
  override name = 'LedgerError';
}

function validate(accounts: Record<AccountId, Cents>, p: Payment): void {
  if (!Number.isSafeInteger(p.amount) || p.amount <= 0) {
    throw new LedgerError(`Invalid amount ${p.amount} (${p.reason}, ${p.ref})`);
  }
  if (p.from === p.to) throw new LedgerError(`Self transfer on ${p.from} (${p.ref})`);
  if (!Object.hasOwn(accounts, p.from)) throw new LedgerError(`Unknown payer ${p.from}`);
  if (!Object.hasOwn(accounts, p.to)) throw new LedgerError(`Unknown payee ${p.to}`);
  if (accounts[p.from] < p.amount) {
    throw new LedgerError(`Insufficient funds: ${p.from} has ${accounts[p.from]}, needs ${p.amount} (${p.ref})`);
  }
}

export function transfer(books: Books, payment: Payment): Transaction {
  validate(books.accounts, payment);
  const tx: Transaction = { id: (books.ledger[books.ledger.length - 1]?.id ?? 0) + 1, ...payment };
  books.accounts[payment.from] -= payment.amount;
  books.accounts[payment.to] += payment.amount;
  books.ledger.push(tx);
  return tx;
}

/** Applies all payments in order, or none of them. */
export function transferAll(books: Books, payments: Payment[]): void {
  const trial: Record<AccountId, Cents> = { ...books.accounts };
  for (const p of payments) {
    validate(trial, p);
    trial[p.from] -= p.amount;
    trial[p.to] += p.amount;
  }
  for (const p of payments) transfer(books, p);
}

export function totalMoney(accounts: Record<AccountId, Cents>): Cents {
  return Object.values(accounts).reduce((a, b) => a + b, 0);
}

/** Rebuilds balances from the opening position and the transaction log. */
export function replayBalances(
  opening: Record<AccountId, Cents>,
  ledger: Transaction[],
): Record<AccountId, Cents> {
  const accounts = { ...opening };
  for (const tx of ledger) {
    accounts[tx.from] -= tx.amount;
    accounts[tx.to] += tx.amount;
  }
  return accounts;
}
