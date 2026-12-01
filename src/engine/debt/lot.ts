/**
 * FIN-07: the books of a bought claim. Cost is returned in proportion to the
 * balance repaid; what a payment brings beyond that part, and all interest
 * charged after the purchase, is the owner's result. No dollar counts twice.
 */
import type { Cents, ReceivableLot } from '../types';

/** `interest` is the part of `amount` that was interest; it settles bought interest first. */
export function receive(lot: ReceivableLot, amount: Cents, interest: Cents = 0): void {
  if (amount <= 0) return;
  const fresh = Math.max(0, interest - lot.interestBought);
  const repaid = Math.min(lot.face, amount - fresh);
  const returned = repaid >= lot.face ? lot.basis : Math.round((lot.basis * repaid) / lot.face);
  lot.basis -= returned;
  lot.face -= repaid;
  lot.interestBought = Math.max(0, lot.interestBought - interest);
  lot.received += amount;
  lot.gain += amount - returned;
}

/** A claim that is closed with cost still unreturned is a loss of that cost. */
export function writeOff(lot: ReceivableLot): void {
  lot.gain -= lot.basis;
  lot.basis = 0;
  lot.face = 0;
  lot.interestBought = 0;
}

/**
 * What a claim counts for in books and ranking: never more than the balance less
 * the loss set aside, and for a bought claim never more than the cost still at
 * risk (plus interest charged since). A cheap purchase creates no profit before
 * money arrives, and no price paid can raise the value.
 */
export function carrying(due: Cents, provision: Cents, lot?: ReceivableLot, accrued: Cents = 0): Cents {
  const cap = Math.max(0, due - provision);
  if (!lot) return cap;
  return Math.min(cap, lot.basis + Math.max(0, accrued - lot.interestBought));
}
