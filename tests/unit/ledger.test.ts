import { describe, expect, it } from 'vitest';
import { LedgerError, replayBalances, totalMoney, transfer, transferAll, type Books, type Payment } from '../../src/engine/ledger';

const books = (): Books => ({ accounts: { a: 1000, b: 500 }, ledger: [] });
const pay = (patch: Partial<Payment> = {}): Payment => ({
  turn: 1, from: 'a', to: 'b', amount: 100, reason: 'goods', ref: 't', ...patch,
});

describe('ledger', () => {
  it('moves money and records payer, payee, reason, id, ref and turn', () => {
    const b = books();
    const tx = transfer(b, pay());
    expect(b.accounts).toEqual({ a: 900, b: 600 });
    expect(tx).toMatchObject({ id: 1, from: 'a', to: 'b', amount: 100, reason: 'goods', ref: 't', turn: 1 });
    expect(totalMoney(b.accounts)).toBe(1500);
    expect(replayBalances({ a: 1000, b: 500 }, b.ledger)).toEqual(b.accounts);
  });
  it.each([
    ['overdraft', { amount: 1001 }],
    ['zero', { amount: 0 }],
    ['negative', { amount: -5 }],
    ['fraction', { amount: 1.5 }],
    ['NaN', { amount: Number.NaN }],
    ['infinite', { amount: Number.POSITIVE_INFINITY }],
    ['self transfer', { to: 'a' }],
    ['unknown payer', { from: 'x' }],
    ['unknown payee', { to: 'x' }],
  ])('rejects %s without touching the books', (_name, patch) => {
    const b = books();
    expect(() => transfer(b, pay(patch))).toThrow(LedgerError);
    expect(b).toEqual(books());
  });
  it('batch is atomic: one bad payment cancels all', () => {
    const b = books();
    expect(() => transferAll(b, [pay({ amount: 600 }), pay({ amount: 600 })])).toThrow(LedgerError);
    expect(b).toEqual(books());
    transferAll(b, [pay({ amount: 1000 }), pay({ from: 'b', to: 'a', amount: 1500 })]);
    expect(b.accounts).toEqual({ a: 1500, b: 0 });
  });
});
