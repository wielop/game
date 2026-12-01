/** FIN-07: the market in claims — sales, offers, collateral, deferred payment, factoring and rescue finance. */
import { describe, expect, it } from 'vitest';
import { balanceSheet } from '../../src/engine/balanceSheet';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf, DEFAULT_BALANCE_VERSION, getBalance } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { syncContracts } from '../../src/engine/contracts/books';
import { publicContracts } from '../../src/engine/contracts/public';
import { acceptOffer, makeOffer, payClaims } from '../../src/engine/contracts/settle';
import { termsError } from '../../src/engine/contracts/terms';
import { claimCarrying, fromClaim, fromLoan, receivableOf } from '../../src/engine/debt/books';
import { rescueNeed } from '../../src/engine/debt/rescue';
import { buyerError, factorQuote, priceRange } from '../../src/engine/debt/rules';
import { addListing, debtView, refreshOffers, sellClaim } from '../../src/engine/debt/settle';
import { appraiseReceivable } from '../../src/engine/debt/value';
import { reservePrice } from '../../src/engine/debt/banks';
import { investorAttribution } from '../../src/engine/analysis';
import { bankSheet, financePosition, owed, syncDebt } from '../../src/engine/finance/books';
import { closeFinance } from '../../src/engine/finance/service';
import { assessCredit } from '../../src/engine/finance/credit';
import { creditContext, createLoan, payLoan } from '../../src/engine/finance/settle';
import { checkInvariants } from '../../src/engine/invariants';
import { totalMoney, transfer } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { investorWealth, scoreOf, wealthSnapshot } from '../../src/engine/scoring';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { toQty } from '../../src/engine/resources';
import { createGame, resolveTurn, SCHEMA_VERSION } from '../../src/engine/turn';
import type { ContractClaim, ContractTerms, GameState, Loan, Order, Pledge, SupplyContract } from '../../src/engine/types';

const USD = 100;
const FIRM = 'evergreen';
const SELLER = 'ironstone';
const BUYER = 'atlas';
const start = (seed = 'debt') => createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null, balanceVersion: 'fin07' });
const books = (s: GameState) => {
  expect(totalMoney(s.accounts)).toBe(totalMoney(s.openingAccounts));
  checkInvariants(s);
};
const run = (s: GameState, weeks = 1, orders: Order[] = []) => {
  for (let i = 0; i < weeks; i++) s = resolveTurn(s, i === 0 ? orders : []);
  books(s);
  return s;
};
const record = (s: GameState, type: Order['type']) => s.decisions.filter((d) => d.investorId === 'player' && d.order.type === type).at(-1)!;
const loan = (s: GameState, id: string) => s.finance!.loans.find((l) => l.id === id)!;
const claim = (s: GameState, id: string) => s.contracts!.claims.find((c) => c.id === id)!;

/** Opening position of a test: money and shares arranged on the books before the first week. */
function arrange(s: GameState, cash: Record<string, number> = {}, shares: Record<string, Record<string, number>> = {}): GameState {
  for (const [id, amount] of Object.entries(cash)) {
    s.accounts.external -= amount - s.accounts[id];
    s.accounts[id] = amount;
  }
  s.openingAccounts = { ...s.accounts };
  s.checkpoint = { ...s.accounts };
  for (const [firm, holders] of Object.entries(shares)) {
    for (const [holder, n] of Object.entries(holders)) {
      let left = n;
      for (const from of ['marketFund', 'savingsFund', 'external']) {
        const taken = Math.min(left, s.shares[firm][from] ?? 0);
        if (!taken) continue;
        s.shares[firm][from] -= taken;
        if (from !== 'external') {
          const own = s.institutions![from as 'marketFund' | 'savingsFund'];
          own.basis[firm].shares -= taken;
          if (own.basis[firm].shares === 0) delete own.basis[firm];
        }
        left -= taken;
      }
      expect(left).toBe(0);
      s.shares[firm][holder] = (s.shares[firm][holder] ?? 0) + n;
      if (s.shares[firm][holder] >= 51) s.firms[firm].controller = holder;
    }
  }
  s.wealthHistory = [wealthSnapshot(s, 0)];
  return s;
}
const rich = (seed = 'debt', cash = 600_000 * USD, shares: Record<string, Record<string, number>> = {}) => arrange(start(seed), { player: cash }, shares);

/** An agreement made the week before, as the engine would make it. */
function lend(s: GameState, lender: string, borrower: string, amount: number, term = 52, collateral: Pledge[] = []): Loan {
  const week = s.turn;
  s.turn = week - 1;
  const made = createLoan(s, { lender, borrower, amount, rate: 0.4, term, purpose: s.firms[borrower] ? 'working' : 'shares', collateral }, []);
  s.turn = week;
  made.made = week - 1;
  syncDebt(s);
  return made;
}
/** The borrower spends everything it has abroad: it cannot pay from its pocket. */
function spend(s: GameState, id: string) {
  if (s.accounts[id] > 0) transfer(s, { turn: s.turn, from: id, to: 'external', amount: s.accounts[id], reason: 'services', ref: 'spent' });
}
/** A sale offer of the week before, addressed to one buyer so that nobody else takes it. */
function offer(s: GameState, id: string, ask: number, to = 'player') {
  s.turn -= 1;
  const listing = addListing(balanceOf(s), s, receivableOf({ ...s, turn: s.turn + 1 }, id)!, ask, to);
  s.turn += 1;
  return listing;
}
const buy = (listingId: string, firmId = ''): Order => ({ type: 'debt-buy', firmId, listingId });

const terms = (over: Partial<ContractTerms> = {}): ContractTerms => ({
  product: 'ore', weekly: toQty(5), weeks: 13, delay: 1, pricing: { type: 'indexed', multiplier: 1 },
  prepay: 0, reserved: false, penalty: 0.1, idleFee: 0.05, credit: 4, ...over,
});
/** A contract agreed the week before, so that the coming week delivers it. Needs a week of history. */
function sign(s: GameState, over: Partial<ContractTerms> = {}, seller = SELLER, buyer = BUYER): SupplyContract {
  const week = s.turn;
  s.turn = week - 1;
  const made = makeOffer(balanceOf(s), s, { from: seller, to: buyer, seller, buyer, terms: terms(over), binding: false, round: 0 });
  const result = acceptOffer(balanceOf(s), s, made, []);
  s.turn = week;
  expect(result.ok, result.note).toBe(true);
  syncContracts(s);
  return s.contracts!.contracts.at(-1)!;
}
/** One delivery on credit and its invoice. */
function delivered(s: GameState): { s: GameState; invoice: ContractClaim; contract: SupplyContract } {
  s = run(s, 2);
  const contract = sign(s);
  s = run(s);
  const invoice = s.contracts!.claims.find((c) => c.contractId === contract.id && c.kind === 'invoice')!;
  expect(invoice).toBeDefined();
  return { s, invoice, contract: s.contracts!.contracts.find((c) => c.id === contract.id)! };
}
const price = (s: GameState, id: string) => s.valuationHistory.at(-1)![id].price;
/** Old unpaid running costs, booked so that the company's accounts still add up. */
function burden(s: GameState, id: string, amount: number) {
  const firm = s.firms[id];
  firm.arrears += amount;
  firm.bookEquityBase -= amount;
  for (const r of firm.reports) r.bookEquity -= amount;
}

describe('the balance', () => {
  it('adds the market to a new balance and leaves FIN-05 without it', () => {
    expect(DEFAULT_BALANCE_VERSION).toBe('fin07');
    expect(getBalance('fin05').debt).toBeUndefined();
    const old = createGame({ scenarioId: CAREER_SCENARIO, seed: 'debt', turns: null, balanceVersion: 'fin05' });
    expect(old.debt).toBeUndefined();
    expect(start().accounts).toEqual(old.accounts);
    expect(checkOrders(old, 'player', [{ type: 'debt-bid', firmId: '', receivableId: 'x', price: 100 }]).errors.join()).toMatch(/nowszej karierze/);
  });

  it('opens a FIN-05 save of schema 12 and plays it on its own rules', () => {
    let old = createGame({ scenarioId: CAREER_SCENARIO, seed: 'debt', turns: null, balanceVersion: 'fin05' });
    old = resolveTurn(old, []);
    const loaded = deserializeSave(serializeSave({ state: { ...old, schemaVersion: 12 }, pending: [] })).state;
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION);
    expect(hashState(resolveTurn(loaded, []))).toBe(hashState(resolveTurn(old, [])));
  });
});

describe('selling loans', () => {
  it('moves a whole performing loan: price to the bank, later instalments to the buyer, the debt unchanged', () => {
    let s = rich();
    const l = lend(s, 'unionBank', FIRM, 20_000 * USD);
    const listing = offer(s, l.id, 18_000 * USD);
    const bank = s.accounts.unionBank;
    const debt = s.firms[FIRM].debt;
    const worth = bankSheet(s, 'unionBank').equity;
    const after = resolveTurn(s, [buy(listing.id, FIRM)]);
    books(after);
    expect(record(after, 'debt-buy').status).toBe('accepted');
    const bought = loan(after, l.id);
    expect(bought.lender).toBe('player');
    expect(bought.lot!.originator).toBe('unionBank');
    expect(after.finance!.loans.filter((x) => x.borrower === FIRM)).toHaveLength(1);
    const paid = after.ledger.filter((t) => t.ref === l.id && t.turn === s.turn && (t.reason === 'interest' || t.reason === 'repayment'));
    expect(paid.length).toBeGreaterThan(0);
    expect(paid.every((t) => t.to === 'player' && t.from === FIRM)).toBe(true);
    expect(after.ledger.find((t) => t.reason === 'receivable' && t.ref === l.id)).toMatchObject({ from: 'player', to: 'unionBank', amount: 18_000 * USD });
    // The debtor owes what the agreement says, no more and no less.
    expect(bought.outstanding).toBe(l.outstanding - paid.filter((t) => t.reason === 'repayment').reduce((a, t) => a + t.amount, 0));
    expect(after.firms[FIRM].debt).toBe(owed(bought));
    expect(debt).toBe(20_000 * USD);
    expect(bank).toBeGreaterThan(0);
    expect(after.finance!.banks.unionBank.saleResult).toBe(18_000 * USD - Math.round(20_000 * USD * 0.99));
    expect(bankSheet(after, 'unionBank').equity).toBeLessThan(worth);
  });

  it('books the cost first in proportion and never shows a profit before money arrives', () => {
    const s = rich();
    const l = lend(s, 'unionBank', FIRM, 20_000 * USD);
    const before = scoreOf(investorWealth(s, 'player'));
    expect(sellClaim(s, l.id, 'player', 14_000 * USD, []).ok).toBe(true);
    books(s);
    expect(scoreOf(investorWealth(s, 'player'))).toBe(before);
    // Half of the balance bought comes back: half of the cost is returned, the rest is gain.
    payLoan(s, loan(s, l.id), 10_000 * USD);
    const lot = loan(s, l.id).lot!;
    expect(lot).toMatchObject({ basis: 7_000 * USD, face: 10_000 * USD, received: 10_000 * USD, gain: 3_000 * USD });
    expect(scoreOf(investorWealth(s, 'player'))).toBe(before + 3_000 * USD);
    payLoan(s, loan(s, l.id), 10_000 * USD);
    expect(loan(s, l.id).lot).toMatchObject({ basis: 0, face: 0, gain: 6_000 * USD });
    expect(scoreOf(investorWealth(s, 'player'))).toBe(before + 6_000 * USD);
  });

  it('sells a partly repaid loan at its remaining balance and keeps the attribution of wealth whole', () => {
    let s = rich();
    const l = lend(s, 'unionBank', FIRM, 20_000 * USD);
    s = run(s, 4);
    const open = owed(loan(s, l.id));
    expect(open).toBeLessThan(20_000 * USD);
    const listing = offer(s, l.id, Math.round(open * 0.9));
    s = run(s, 3, [buy(listing.id, FIRM)]);
    const lot = loan(s, l.id).lot!;
    expect(lot.history[0]).toMatchObject({ from: 'unionBank', to: 'player', owed: open });
    expect(investorAttribution(s, 'player').total).toBe(scoreOf(investorWealth(s, 'player')) - 600_000 * USD);
  });

  it('lets a late loan change hands and the new creditor collects it; a default writes it down', () => {
    let s = arrange(start('late'), { player: 400_000 * USD, falk: 0 });
    const l = lend(s, 'unionBank', 'falk', 30_000 * USD);
    spend(s, 'falk');
    s = run(s);
    expect(loan(s, l.id).status).toBe('late');
    const listing = offer(s, l.id, 9_000 * USD);
    s = run(s, 1, [buy(listing.id)]);
    expect(loan(s, l.id).lender).toBe('player');
    s = run(s, 5);
    const bad = loan(s, l.id);
    expect(bad.status).toBe('defaulted');
    // Nothing secures it: it counts for nothing until money arrives, and the loss shows.
    expect(fromLoan(bad).value).toBe(0);
    expect(scoreOf(investorWealth(s, 'player'))).toBeLessThanOrEqual(400_000 * USD - 9_000 * USD + bad.lot!.received);
    expect(owed(bad)).toBeGreaterThan(0);
  });

  it('passes the pledge with the loan; the new creditor enforces it and pays the surplus of the last share', () => {
    let s = arrange(start('pledge'), { player: 400_000 * USD, falk: 0 }, { [FIRM]: { falk: 60 } });
    // Four instalments far above the dividends of the pledged shares.
    const l = lend(s, 'unionBank', 'falk', 80_000 * USD, 4, [{ owner: 'falk', firmId: FIRM, shares: 60 }]);
    spend(s, 'falk');
    const shares = { ...s.shares[FIRM] };
    const listing = offer(s, l.id, 60_000 * USD);
    s = run(s, 1, [buy(listing.id)]);
    expect(loan(s, l.id).collateral).toEqual([{ owner: 'falk', firmId: FIRM, shares: 60 }]);
    expect(s.shares[FIRM].falk).toBe(shares.falk);
    expect(s.shares[FIRM].player ?? 0).toBe(0);
    for (let i = 0; i < 8 && !s.ledger.some((t) => t.reason === 'surplus') && !(s.shares[FIRM].player ?? 0); i++) s = run(s);
    const taken = s.shares[FIRM].player!;
    expect(taken).toBeGreaterThan(0);
    const done = loan(s, l.id);
    expect(done.lender).toBe('player');
    const surplus = s.ledger.filter((t) => t.reason === 'surplus' && t.ref === l.id).reduce((a, t) => a + t.amount, 0);
    // Shares taken cover the debt and what is beyond it was paid back.
    const unit = Math.round(s.valuationHistory.at(-2)![FIRM].price * 0.85);
    expect(taken * unit - surplus).toBe(done.recovered);
    expect(surplus).toBeLessThan(unit);
    expect(taken).toBeLessThan(60);
    expect(s.shares[FIRM].falk).toBe(60 - taken);
  });

  it('takes one share fewer when the creditor cannot pay the surplus', () => {
    const s = arrange(start('poor'), { player: 81_000 * USD, falk: 0 }, { [FIRM]: { falk: 60 } });
    const l = lend(s, 'unionBank', 'falk', 80_000 * USD, 4, [{ owner: 'falk', firmId: FIRM, shares: 60 }]);
    spend(s, 'falk');
    expect(sellClaim(s, l.id, 'player', 81_000 * USD, []).ok).toBe(true);
    spend(s, 'player');
    const bad = loan(s, l.id);
    bad.status = 'defaulted';
    bad.overdue = bad.outstanding;
    closeFinance(balanceOf(s), s, undefined);
    syncDebt(s);
    const unit = Math.round(price(s, FIRM) * 0.85);
    const taken = s.shares[FIRM].player!;
    expect(taken).toBe(Math.floor((80_000 * USD) / unit));
    // No surplus without money to pay it: what is left over is less than one share.
    expect(s.ledger.some((t) => t.reason === 'surplus')).toBe(false);
    expect(bad.recovered).toBe(taken * unit);
    expect(owed(bad)).toBeGreaterThan(0);
    expect(owed(bad)).toBeLessThan(unit);
    expect(bad.lot!.received).toBe(taken * unit);
    books(s);
  });
});

describe('offers', () => {
  it('holds the money of a purchase offer, spends it only once and returns it', () => {
    let s = rich('bids', 100_000 * USD);
    const a = lend(s, 'unionBank', FIRM, 60_000 * USD);
    const b = lend(s, 'unionBank', 'nord', 60_000 * USD);
    const bid = (id: string, price: number): Order => ({ type: 'debt-bid', firmId: '', receivableId: id, price });
    expect(checkOrders(s, 'player', [bid(a.id, 70_000 * USD), bid(b.id, 40_000 * USD)]).errors.join()).toMatch(/Brakuje gotówki/);
    s = run(s, 1, [bid(a.id, 1_000 * USD)]);
    // The week's repayment lowered the balance and the price with it; the rest came back.
    const held = s.debt!.bids[0].escrow;
    expect(s.debt!.bids[0]).toMatchObject({ status: 'open', price: held });
    expect(held).toBeLessThanOrEqual(1_000 * USD);
    expect(held).toBeGreaterThan(900 * USD);
    expect(s.accounts.escrow).toBe(held);
    expect(investorWealth(s, 'player').cash).toBe(100_000 * USD);
    expect(balanceSheet(s, 'player').reserved).toBe(held);
    // The bank answers the following week; a price this low is refused.
    s = run(s);
    expect(s.debt!.bids[0].status).toBe('rejected');
    expect(s.accounts.player).toBe(100_000 * USD);
    expect(s.accounts.escrow).toBe(0);
  });

  it('answers a fair offer by selling and a near one with a counter offer for that bidder only', () => {
    let s = rich('counter');
    const l = lend(s, 'unionBank', FIRM, 40_000 * USD);
    const fair = reservePrice(balanceOf(s), s, 'unionBank', l.id).price;
    s = run(s, 2, [{ type: 'debt-bid', firmId: FIRM, receivableId: l.id, price: Math.round(fair * 0.9) }]);
    const counter = s.debt!.listings.find((x) => x.status === 'open' && x.to === 'player')!;
    expect(counter.receivableId).toBe(l.id);
    expect(checkOrders(s, 'kane', [buy(counter.id, FIRM)]).ok).toBe(false);
    s = run(s, 1, [buy(counter.id, FIRM)]);
    expect(loan(s, l.id).lender).toBe('player');
  });

  it('offers a claim once and cannot sell it twice', () => {
    const s = rich('twice');
    const l = lend(s, 'unionBank', FIRM, 20_000 * USD);
    offer(s, l.id, 19_000 * USD);
    const second = offer(s, l.id, 19_500 * USD);
    expect(s.debt!.listings.filter((x) => x.status === 'open')).toEqual([second]);
    expect(sellClaim(s, l.id, 'player', 19_500 * USD, []).ok).toBe(true);
    expect(s.debt!.listings.filter((x) => x.status === 'open')).toEqual([]);
    expect(checkOrders(s, 'player', [buy(second.id)]).ok).toBe(false);
    const sell: Order = { type: 'debt-sell', firmId: '', receivableId: l.id, price: 20_000 * USD };
    expect(checkOrders(s, 'player', [sell, sell]).errors.join()).toMatch(/już w zleceniach/);
  });

  it('lowers the price with a repayment, returns the difference and lapses when the debt is gone', () => {
    const s2 = arrange(rich('repaid'), { crowe: 100_000 * USD });
    const l = lend(s2, 'unionBank', 'player', 20_000 * USD);
    const listing = offer(s2, l.id, 15_000 * USD, 'crowe');
    transfer(s2, { turn: s2.turn, from: 'crowe', to: 'escrow', amount: 12_000 * USD, reason: 'escrow', ref: 'B-test' });
    s2.debt!.bids.push({ id: 'B-test', receivableId: l.id, bidder: 'crowe', price: 12_000 * USD, escrow: 12_000 * USD, owedAt: owed(l), statusAt: 'current', made: s2.turn, expires: s2.turn + 2, status: 'open' });
    payLoan(s2, loan(s2, l.id), 5_000 * USD);
    syncDebt(s2);
    refreshOffers(s2);
    expect(listing.price).toBe(Math.floor((15_000 * USD * 3) / 4));
    expect(s2.debt!.bids[0]).toMatchObject({ price: 9_000 * USD, escrow: 9_000 * USD, status: 'open' });
    expect(s2.accounts.escrow).toBe(9_000 * USD);
    payLoan(s2, loan(s2, l.id), owed(loan(s2, l.id)));
    syncDebt(s2);
    refreshOffers(s2);
    expect(listing.status).toBe('expired');
    expect(s2.debt!.bids[0].status).toBe('expired');
    expect(s2.accounts.escrow).toBe(0);
    books(s2);
  });

  it('cannot create wealth by trading a claim back and forth at any price', () => {
    const s = arrange(rich('loop'), { crowe: 600_000 * USD });
    const l = lend(s, 'unionBank', FIRM, 50_000 * USD);
    expect(sellClaim(s, l.id, 'player', 40_000 * USD, []).ok).toBe(true);
    // Investors and the bank together can never be richer than before the first sale.
    const together = () => scoreOf(investorWealth(s, 'player')) + scoreOf(investorWealth(s, 'crowe')) + bankSheet(s, 'unionBank').equity;
    const l2 = loan(s, l.id);
    const ceiling = together() + (owed(l2) - l2.provision - fromLoan(l2).value);
    for (const [buyer, ask] of [['crowe', 60_000], ['player', 60_000], ['crowe', 1_000], ['player', 55_000]] as const) {
      expect(sellClaim(s, l.id, buyer, ask * USD, []).ok).toBe(true);
      expect(together()).toBeLessThanOrEqual(ceiling);
      // Never above what the claim itself can be expected to bring.
      expect(fromLoan(loan(s, l.id)).value).toBeLessThanOrEqual(owed(l) - l.provision);
      books(s);
    }
  });

  it('gives the player and a competitor the same rights and the same refusals', () => {
    const s = arrange(rich('equal'), { kane: 600_000 * USD });
    const l = lend(s, 'unionBank', 'player', 20_000 * USD);
    const other = lend(s, 'unionBank', 'kane', 20_000 * USD);
    const bid = (id: string): Order => ({ type: 'debt-bid', firmId: '', receivableId: id, price: 10_000 * USD });
    expect(checkOrders(s, 'player', [bid(l.id)]).errors).toEqual(checkOrders(s, 'kane', [bid(other.id)]).errors);
    expect(checkOrders(s, 'player', [bid(other.id)]).ok).toBe(true);
    expect(checkOrders(s, 'kane', [bid(l.id)]).ok).toBe(true);
    const view = debtView(s);
    expect(buyerError(balanceOf(s), view, fromLoan(l), 'player')).toMatch(/własnego długu/);
  });
});

describe('deferred payment', () => {
  it('creates a debt only after delivery: revenue and a receivable for the seller, goods and a debt for the buyer', () => {
    const { s, invoice, contract } = delivered(start());
    const week = s.turn - 1;
    expect(invoice).toMatchObject({ creditor: SELLER, debtor: BUYER, since: week, due: week + 4, paid: 0 });
    expect(contract.delivered).toBeGreaterThan(0);
    expect(invoice.amount).toBe(contract.billed);
    // Nothing of the contract was paid in cash.
    expect(contract.paid).toBe(0);
    const report = s.firms[SELLER].reports.at(-1)!;
    expect(report.revenue).toBeGreaterThanOrEqual(invoice.amount);
    expect(report.receivables).toBe(-Math.round(0.01 * invoice.amount));
    expect(s.firms[SELLER].advances).toBe(claimCarrying(invoice));
    expect(s.firms[BUYER].owed).toBeGreaterThanOrEqual(invoice.amount);
  });

  it('is paid in its week to whoever owns it', () => {
    let { s, invoice } = delivered(start());
    s = run(s, 4);
    expect(claim(s, invoice.id).paid).toBe(invoice.amount);
    const paid = s.ledger.find((t) => t.reason === 'invoice' && t.ref === invoice.id)!;
    expect(paid).toMatchObject({ from: BUYER, to: SELLER, turn: invoice.due });
  });

  it('is limited by trade credit, forbidden between related companies and not combined with prepayment', () => {
    const s = run(start(), 2);
    const error = (over: Partial<ContractTerms>) => termsError(balanceOf(s), s, SELLER, BUYER, terms(over));
    expect(error({})).toBeUndefined();
    expect(error({ credit: 3 })).toMatch(/Termin płatności/);
    expect(error({ prepay: 0.2 })).toMatch(/wykluczają/);
    expect(error({ weekly: toQty(13), credit: 8 })).toMatch(/limit kredytu kupieckiego/);
    const kin = arrange(start(), { player: 600_000 * USD }, { [SELLER]: { player: 60 }, [BUYER]: { player: 20 } });
    expect(termsError(balanceOf(kin), kin, SELLER, BUYER, terms({ penalty: 0, idleFee: 0 }))).toMatch(/powiązane/);
    burden(s, BUYER, 1_000 * USD);
    expect(error({})).toMatch(/zalega/);
  });
});

describe('factoring', () => {
  it('pays the supplier now, without recourse, and the customer later pays the new owner', () => {
    let { s, invoice } = delivered(arrange(start('factor'), { player: 100_000 * USD }, { [SELLER]: { player: 60 } }));
    const quote = factorQuote(balanceOf(s), debtView(s), fromClaim(invoice, s.turn), 'sterlingCapital');
    if ('reason' in quote) throw new Error(quote.reason);
    expect(quote.price).toBeLessThan(invoice.amount);
    const week = s.turn;
    s = run(s, 1, [{ type: 'debt-factor', firmId: SELLER, receivableId: invoice.id, bank: 'sterlingCapital' }]);
    expect(record(s, 'debt-factor').status).toBe('accepted');
    expect(claim(s, invoice.id).creditor).toBe('sterlingCapital');
    expect(s.ledger.find((t) => t.reason === 'receivable' && t.ref === invoice.id)).toMatchObject({ from: 'sterlingCapital', to: SELLER, turn: week });
    // The discount is the supplier's loss that week.
    expect(s.firms[SELLER].reports.at(-1)!.receivables).toBeLessThan(0);
    s = run(s, 3);
    expect(s.ledger.find((t) => t.reason === 'invoice' && t.ref === invoice.id)).toMatchObject({ from: BUYER, to: 'sterlingCapital' });
    expect(claim(s, invoice.id).lot!.gain).toBe(invoice.amount - quote.price);
  });

  it('lets an investor buy an invoice; when the customer cannot pay, the loss is the investor’s alone', () => {
    let { s, invoice } = delivered(arrange(start('loss'), { player: 100_000 * USD }));
    const ask = Math.round(invoice.amount * 0.94);
    // The board of the supplier keeps nothing back: the offer is made for it.
    const listing = offer(s, invoice.id, ask);
    s = run(s, 1, [buy(listing.id, BUYER)]);
    expect(claim(s, invoice.id).creditor).toBe('player');
    // The customer cannot pay: an older, much larger debt takes all it can spare.
    const old: ContractClaim = { id: 'old-debt', contractId: invoice.contractId, debtor: BUYER, creditor: 'kane', kind: 'penalty', amount: 50_000_000 * USD, paid: 0, since: 1 };
    s.contracts!.claims.push(old);
    s.firms[BUYER].bookEquityBase -= old.amount;
    for (const r of s.firms[BUYER].reports) r.bookEquity -= old.amount;
    syncContracts(s);
    const supplier = s.accounts[SELLER];
    s = run(s, 8);
    const lost = claim(s, invoice.id);
    expect(lost.paid).toBe(0);
    expect(claimCarrying(lost)).toBe(0);
    expect(s.ledger.some((t) => t.reason === 'invoice' && t.ref === invoice.id)).toBe(false);
    // No recourse: the supplier pays nothing back and owes nothing.
    expect(s.ledger.some((t) => t.from === SELLER && t.to === 'player' && t.reason !== 'dividend')).toBe(false);
    expect(supplier).toBeGreaterThanOrEqual(0);
    expect(scoreOf(investorWealth(s, 'player'))).toBe(100_000 * USD - ask);
    expect(investorAttribution(s, 'player').total).toBe(-ask);
  });

  it('keeps a company from selling to its own owner or below the floor', () => {
    const { s, invoice } = delivered(arrange(start('minority'), { player: 100_000 * USD }, { [SELLER]: { player: 60 } }));
    const view = debtView(s);
    const r = fromClaim(invoice, s.turn);
    expect(buyerError(balanceOf(s), view, r, 'player')).toMatch(/powiązany/);
    expect(checkOrders(s, 'player', [{ type: 'debt-bid', firmId: BUYER, receivableId: invoice.id, price: invoice.amount }]).ok).toBe(false);
    const range = priceRange(balanceOf(s), view, r);
    expect(range.low).toBeGreaterThanOrEqual(Math.floor(0.85 * appraiseReceivable(balanceOf(s), view, r).value) - 1);
    const sell = (price: number): Order => ({ type: 'debt-sell', firmId: SELLER, receivableId: invoice.id, price });
    expect(checkOrders(s, 'player', [sell(Math.round(range.low / 2))]).errors.join()).toMatch(/Cena musi/);
    expect(checkOrders(s, 'player', [sell(range.low)]).ok).toBe(true);
  });

  it('pays competing debts of one week in proportion, whoever owns them', () => {
    const { s, invoice } = delivered(start('rata'));
    const second: ContractClaim = { ...invoice, id: 'other', creditor: 'kane', amount: invoice.amount };
    s.contracts!.claims.push(second);
    s.turn = invoice.due!;
    const cash = invoice.amount;
    s.accounts.external -= cash - s.accounts[BUYER];
    s.accounts[BUYER] = cash;
    payClaims(s, BUYER, cash);
    const a = claim(s, invoice.id).paid;
    const b = claim(s, 'other').paid;
    expect(a + b).toBe(cash);
    expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
  });

  it('shows others only invoices that are offered, overdue or held by investors', () => {
    const { s, invoice } = delivered(start('public'));
    expect(publicContracts(balanceOf(s), s).claims.map((c) => c.id)).not.toContain(invoice.id);
    offer(s, invoice.id, invoice.amount);
    expect(publicContracts(balanceOf(s), s).claims.map((c) => c.id)).toContain(invoice.id);
  });
});

describe('banks', () => {
  it('sell a loan gone bad and take the result into their equity', () => {
    let s = arrange(start('bank'), { falk: 0 });
    const l = lend(s, 'unionBank', 'falk', 60_000 * USD);
    spend(s, 'falk');
    let listed = false;
    for (let i = 0; i < 14 && !listed; i++) {
      s = run(s);
      listed = s.debt!.listings.some((x) => x.seller === 'unionBank' && x.receivableId === l.id) || s.debt!.trades.some((t) => t.receivableId === l.id);
    }
    expect(listed).toBe(true);
  });

  it('count a bought loan at cost and an invoice held in their equity', () => {
    const s = start('sheet');
    const l = lend(s, 'unionBank', FIRM, 20_000 * USD);
    const equity = bankSheet(s, 'sterlingCapital').equity;
    expect(sellClaim(s, l.id, 'sterlingCapital', 15_000 * USD, []).ok).toBe(true);
    expect(bankSheet(s, 'sterlingCapital').equity).toBe(equity);
    expect(financePosition(s, 'sterlingCapital').claims).toBe(15_000 * USD);
    books(s);
  });
});

describe('rescue finance', () => {
  /** A company with old unpaid costs and no cash. */
  function troubled(seed: string) {
    let s = arrange(start(seed), { player: 600_000 * USD });
    s = run(s, 10);
    burden(s, BUYER, 20_000 * USD);
    return s;
  }

  it('exists only for a real need and only up to it', () => {
    const s = run(arrange(start('healthy'), { player: 600_000 * USD }, { [BUYER]: { player: 60 } }), 10);
    const order: Order = { type: 'borrow', firmId: BUYER, borrower: BUYER, lender: 'sterlingCapital', amount: 5_000 * USD, term: 52, purpose: 'rescue', collateral: [] };
    expect(rescueNeed(balanceOf(s), creditContext(s), BUYER).total).toBe(0);
    expect(checkOrders(s, 'player', [order]).errors.join()).toMatch(/nie ma dziś potrzeby/);
    burden(s, BUYER, 20_000 * USD);
    expect(checkOrders(s, 'player', [{ ...order, amount: 200_000 * USD }]).errors.join()).toMatch(/przekracza/);
    const decision = assessCredit(balanceOf(s), creditContext(s), { borrower: BUYER, amount: 10_000 * USD, term: 52, purpose: 'rescue', collateral: [] }, 'unionBank');
    expect(decision.reasons.join()).toMatch(/nie finansuje ratowania/);
  });

  it('is asked for by the board, lent from the investor’s own money and spent on the debts', () => {
    let s = troubled('rescue');
    const controller = s.firms[BUYER].controller;
    let application;
    for (let i = 0; i < 8 && !application; i++) {
      burden(s, BUYER, s.firms[BUYER].arrears < 10_000 * USD ? 20_000 * USD : 0);
      s = run(s);
      application = s.finance!.applications.find((a) => a.borrower === BUYER && a.purpose === 'rescue' && a.status === 'open');
    }
    expect(application).toBeDefined();
    const cash = s.accounts.player;
    s = run(s, 1, [{ type: 'lend', firmId: BUYER, applicationId: application!.id, amount: application!.amount, rate: Math.max(0.02, application!.maxRate - 0.01) }]);
    s = run(s, 2);
    const rescue = s.finance!.loans.find((l) => l.borrower === BUYER && l.purpose === 'rescue')!;
    expect(rescue).toBeDefined();
    if (rescue.lender === 'player') expect(s.accounts.player).toBeLessThan(cash);
    const use = rescue.use!;
    expect(use.arrears + use.claims + use.debt + use.repairs + use.operations).toBeGreaterThan(0);
    expect(rescue.unspent).toBeLessThan(rescue.principal);
    // No control and no say for the lender.
    expect(s.firms[BUYER].controller).toBe(controller);
  });
});

describe('a long career', () => {
  it('keeps the books for a year and a half, is deterministic and survives saving', { timeout: 240_000 }, () => {
    let a = start('long');
    for (let i = 0; i < 60; i++) a = resolveTurn(a, []);
    books(a);
    expect(a.contracts!.claims.some((c) => c.kind === 'invoice') || a.debt!.totals.trades > 0).toBe(true);
    const loaded = deserializeSave(serializeSave({ state: a, pending: [] })).state;
    expect(hashState(loaded)).toBe(hashState(a));
    let b = start('long');
    for (let i = 0; i < 60; i++) b = resolveTurn(b, []);
    expect(hashState(b)).toBe(hashState(a));
    expect(hashState(resolveTurn(loaded, []))).toBe(hashState(resolveTurn(b, [])));
    // Every debt a company shows is somebody's claim, and the other way round.
    for (const id of worldOf(balanceOf(a)).firmIds) {
      const debts = a.contracts!.claims.filter((c) => c.debtor === id).reduce((x, c) => x + c.amount - c.paid, 0);
      const advances = a.contracts!.contracts.filter((c) => c.seller === id).reduce((x, c) => x + c.advance, 0);
      expect(a.firms[id].owed ?? 0).toBe(debts + advances);
    }
  });
});
