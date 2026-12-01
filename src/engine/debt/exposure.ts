/**
 * FIN-07: trade credit a company has at stake: unpaid invoices and what running
 * credit contracts and binding offers will add before the first of them falls due.
 */
import { claimDue, isRunning, priceAt } from '../contracts/books';
import { valueOf } from '../resources';
import type { BySector, Cents, ContractState, FirmId } from '../types';

export function exposureOf(
  book: ContractState | undefined,
  firmId: FirmId,
  side: 'debtor' | 'creditor',
  /** With prices, running contracts count too; `skip` is the contract being changed. */
  prices?: BySector<Cents>,
  turn = 0,
  skip?: string,
): Cents {
  if (!book) return 0;
  const invoices: Record<string, Cents> = {};
  for (const c of book.claims) {
    if (c.kind !== 'invoice' || claimDue(c) <= 0) continue;
    // A seller that sold its invoice no longer carries the risk.
    if ((side === 'debtor' ? c.debtor : c.creditor) !== firmId) continue;
    invoices[c.contractId] = (invoices[c.contractId] ?? 0) + claimDue(c);
  }
  let total = 0;
  const counted = new Set<string>();
  if (prices) {
    for (const c of book.contracts) {
      if (!c.credit || c.id === skip || !isRunning(c) || (side === 'debtor' ? c.buyer : c.seller) !== firmId) continue;
      const ahead = valueOf(c.weekly * Math.min(c.credit, Math.max(1, c.end - Math.max(turn, c.start) + 1)), priceAt(c, prices));
      total += Math.max(ahead, invoices[c.id] ?? 0);
      counted.add(c.id);
    }
    for (const o of book.offers) {
      if (o.status !== 'open' || !o.binding || !o.terms.credit || (side === 'debtor' ? o.buyer : o.seller) !== firmId) continue;
      total += valueOf(o.terms.weekly * Math.min(o.terms.credit, o.terms.weeks), priceAt(o.terms, prices));
    }
  }
  for (const [id, amount] of Object.entries(invoices)) if (!counted.has(id)) total += amount;
  return total;
}
