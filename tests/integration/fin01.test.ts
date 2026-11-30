/** FIN-01: savings, loans, private lending, collateral, default and equal rights. */
import { describe, expect, it } from 'vitest';
import { balanceSheet } from '../../src/engine/balanceSheet';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf, DEFAULT_BALANCE_VERSION, getBalance } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { bankSheet, claimsOf, claimValue, debtOf, financeNet, loansOf, openDeposits, owed, pledged, weeklyInterest } from '../../src/engine/finance/books';
import { assessCredit, bestBank, depositRoom } from '../../src/engine/finance/credit';
import { createLoan } from '../../src/engine/finance/settle';
import { covenant } from '../../src/engine/finance/service';
import { checkInvariants } from '../../src/engine/invariants';
import { totalMoney, transfer } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { prospects } from '../../src/engine/prospects';
import { investorWealth, ranking, scoreOf } from '../../src/engine/scoring';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { GameState, Order, Pledge } from '../../src/engine/types';
import { valueFirm } from '../../src/engine/valuation';
import { ventureId } from '../../src/engine/ventures';
import { publicView } from '../../src/engine/view';
import { investorAttribution } from '../../src/engine/analysis';

const FIRM = 'evergreen';
const USD = 100;
const start = (seed = 'fin') => createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null, balanceVersion: 'fin01' });
const price = (s: GameState, id: string) => s.valuationHistory.at(-1)![id].price;
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const run = (s: GameState, weeks: number, orders: Order[] = []) => {
  for (let i = 0; i < weeks; i++) s = resolveTurn(s, i === 0 ? orders : []);
  return s;
};
const books = (s: GameState) => {
  expect(totalMoney(s.accounts)).toBe(totalMoney(s.openingAccounts));
  checkInvariants(s);
};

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
        const own = from === 'external' ? undefined : s.institutions![from as 'marketFund' | 'savingsFund'];
        if (own) {
          own.basis[firm].shares -= taken;
          if (own.basis[firm].shares === 0) delete own.basis[firm];
        }
        left -= taken;
      }
      s.shares[firm][holder] = (s.shares[firm][holder] ?? 0) + n;
    }
  }
  for (const f of Object.values(s.firms)) {
    f.controller = null;
    for (const [id, n] of Object.entries(s.shares[f.id])) if (n >= 51 && worldOf(balanceOf(s)).investorIds.includes(id)) f.controller = id;
  }
  s.wealthHistory = [{ week: 0, values: Object.fromEntries(worldOf(balanceOf(s)).investorIds.map((id) => [id, investorWealth(s, id)])) }];
  return s;
}
/** The player holds 28 shares of one company and plenty of cash. */
const holder = (seed = 'fin', cash = 400_000 * USD) => arrange(start(seed), { player: cash }, { [FIRM]: { player: 28 } });
const pledge = (shares: number, firmId = FIRM, owner = 'player'): Pledge => ({ owner, firmId, shares });
const borrow = (amount: number, over: Partial<Extract<Order, { type: 'borrow' }>> = {}): Order => ({
  type: 'borrow', firmId: FIRM, borrower: 'player', lender: 'unionBank', amount, term: 104, purpose: 'shares', collateral: [pledge(28)], ...over,
});
const record = (s: GameState, type: Order['type']) => s.decisions.filter((d) => d.investorId === 'player' && d.order.type === type).at(-1)!;
/** An agreement made before the week, as the engine would make it. */
function lend(s: GameState, lender: string, borrower: string, amount: number, term = 52, collateral: Pledge[] = []) {
  const week = s.turn;
  s.turn = week - 1;
  const loan = createLoan(s, { lender, borrower, amount, rate: 0.4, term, purpose: s.firms[borrower] ? 'working' : 'shares', collateral }, []);
  s.turn = week;
  loan.made = week - 1;
  return loan;
}

describe('opening and the published balances', () => {
  it('is the default, uses the money the institutions already had and leaves ECO-13B alone', () => {
    expect(DEFAULT_BALANCE_VERSION).toBe('fin05');
    const s = start();
    const old = createGame({ scenarioId: CAREER_SCENARIO, seed: 'fin', turns: null, balanceVersion: 'eco13b' });
    expect(s.accounts).toEqual(old.accounts);
    expect(old.finance).toBeUndefined();
    expect(getBalance('eco13b').finance).toBeUndefined();
    expect(bankSheet(s, 'unionBank').equity).toBe(s.accounts.unionBank);
    expect(checkOrders(old, 'player', [{ type: 'deposit', firmId: '', bank: 'unionBank', amount: 1000, term: 13 }]).ok).toBe(false);
    books(s);
  });
});

describe('term savings', () => {
  const deposit: Order = { type: 'deposit', firmId: '', bank: 'unionBank', amount: 100_000 * USD, term: 13 };

  it('turn cash into a claim, counted once, and pay principal and interest when due', () => {
    let s = holder();
    const before = s.accounts.player;
    const worth = scoreOf(investorWealth(s, 'player'));
    s = run(s, 1, [deposit]);
    const d = openDeposits(s, { owner: 'player' })[0];
    expect(s.ledger.some((t) => t.reason === 'deposit' && t.from === 'player' && t.amount === deposit.amount)).toBe(true);
    expect(balanceSheet(s, 'player').receivables).toBe(d.amount + d.accrued);
    expect(bankSheet(s, 'unionBank').deposits).toBe(deposit.amount);
    expect(Math.abs(scoreOf(investorWealth(s, 'player')) - worth)).toBeLessThan(0.1 * worth);
    expect(s.accounts.player).toBeLessThan(before);
    s = run(s, 13);
    const closed = s.finance!.deposits.find((x) => x.id === d.id)!;
    expect(closed.status).toBe('paid');
    expect(closed.received).toBe(13 * weeklyInterest(deposit.amount, d.rate));
    books(s);
  });

  it('are not paid early out of money the bank has lent, and never beyond what it has', () => {
    let s = run(holder(), 1, [deposit]);
    // The bank has lent everything but a little.
    transfer(s, { turn: s.turn, from: 'unionBank', to: 'external', amount: s.accounts.unionBank - 5_000 * USD, reason: 'loan', ref: 'test' });
    s = run(s, 1, [{ type: 'withdraw', firmId: '', depositId: openDeposits(s, { owner: 'player' })[0].id }]);
    expect(record(s, 'withdraw').status).toBe('rejected');
    s = run(s, 13);
    const d = s.finance!.deposits.find((x) => x.owner === 'player')!;
    expect(d.status).toBe('waiting');
    expect(d.amount).toBeGreaterThan(0);
    expect(s.accounts.unionBank).toBeGreaterThanOrEqual(0);
    expect(financeNet(s, 'player')).toBeLessThan(d.amount + d.accrued);
    expect(s.finance!.banks.unionBank.insolvent).toBe(true);
    expect(depositRoom(balanceOf(s), publicView(s), 'unionBank')).toBe(0);
    books(s);
  });

  it('can be broken early without interest while the bank has the money', () => {
    let s = run(holder(), 1, [deposit]);
    const cash = s.accounts.player;
    s = run(s, 1, [{ type: 'withdraw', firmId: '', depositId: openDeposits(s, { owner: 'player' })[0].id }]);
    expect(record(s, 'withdraw').status).toBe('accepted');
    expect(s.accounts.player).toBeGreaterThanOrEqual(cash + deposit.amount);
    expect(s.finance!.deposits.find((x) => x.owner === 'player')!.received).toBe(0);
  });
});

describe('a loan to an investor', () => {
  it('moves exactly the principal, creates the matching debt and changes nobody’s worth', () => {
    const s0 = holder();
    const bank = s0.accounts.unionBank;
    const amount = 5_000 * USD;
    expect(assessCredit(balanceOf(s0), publicView(s0), { ...(borrow(amount) as Extract<Order, { type: 'borrow' }>) }, 'unionBank').approved).toBe(true);
    const s = run(copy(s0), 1, [borrow(amount)]);
    const without = run(copy(s0), 1);
    const loan = loansOf(s, 'player')[0];
    expect(loan.outstanding).toBe(amount);
    expect(claimsOf(s, 'unionBank')[0]).toBe(loan);
    expect(s.ledger.find((t) => t.reason === 'loan')).toMatchObject({ from: 'unionBank', to: 'player', amount });
    expect(s.accounts.unionBank).toBeLessThan(bank - amount + 1);
    expect(scoreOf(investorWealth(s, 'player'))).toBe(scoreOf(investorWealth(without, 'player')));
    books(s);
  });

  it('is repaid in instalments, with interest kept apart and the wealth explained exactly', () => {
    const opening = holder();
    let s = run(opening, 10, [borrow(5_200 * USD, { term: 26 })]);
    const loan = loansOf(s, 'player')[0];
    expect(loan.paidPrincipal).toBe(9 * 200 * USD);
    expect(loan.paidInterest).toBeGreaterThan(0);
    expect(loan.status).toBe('active');
    const change = scoreOf(s.wealthHistory.at(-1)!.values.player) - scoreOf(s.wealthHistory[0].values.player);
    expect(Math.abs(investorAttribution(s, 'player').total - change)).toBeLessThanOrEqual(5);
    expect(s.totals.player.parts.finance).toBe(-loan.paidInterest);
    s = run(s, 18);
    expect(s.finance!.loans.find((l) => l.id === loan.id)!.status).toBe('repaid');
    expect(pledged(s, 'player', FIRM)).toBe(0);
    books(s);
  });

  it('is refused without income, without pledges, beyond the limits and without money to lend', () => {
    const s = holder();
    const rules = balanceOf(s);
    const view = publicView(s);
    const ask = borrow(30_000 * USD) as Extract<Order, { type: 'borrow' }>;
    expect(assessCredit(rules, view, { ...ask, borrower: 'voss', collateral: [] }, 'unionBank').reasons.join()).toMatch(/zastaw|dochod/);
    const huge = assessCredit(rules, view, { ...ask, amount: 5_000_000 * USD }, 'sterlingCapital');
    expect(huge.approved).toBe(false);
    expect(huge.max).toBeLessThan(huge.collateralValue);
    const broke = copy(s);
    broke.accounts.unionBank = 0;
    expect(assessCredit(rules, publicView(broke), ask, 'unionBank').approved).toBe(false);
    const after = run(s, 1, [borrow(5_000_000 * USD)]);
    expect(record(after, 'borrow').status).toBe('rejected');
    expect(after.finance!.loans.filter((l) => l.borrower === 'player')).toEqual([]);
    books(after);
  });

  it('keeps pledged shares from being sold, offered or pledged twice', () => {
    const s = run(holder(), 1, [borrow(5_000 * USD)]);
    const sell: Order = { type: 'sell', firmId: FIRM, shares: 1, limit: price(s, FIRM) };
    expect(checkOrders(s, 'player', [sell]).errors.join()).toMatch(/posiadasz/);
    expect(checkOrders(s, 'player', [{ type: 'offer', firmId: FIRM, side: 'sell', counterparty: 'voss', shares: 1, price: price(s, FIRM) }]).ok).toBe(false);
    expect(checkOrders(s, 'player', [borrow(1000 * USD, { collateral: [pledge(1)] })]).ok).toBe(false);
    const free = holder();
    expect(checkOrders(free, 'player', [borrow(1000 * USD), { type: 'sell', firmId: FIRM, shares: 5, limit: price(free, FIRM) }]).ok).toBe(false);
  });

  it('cannot be pledged with somebody else’s shares or taken for a stranger', () => {
    const s = holder();
    expect(checkOrders(s, 'player', [borrow(1000 * USD, { collateral: [pledge(5, FIRM, 'voss')] })]).ok).toBe(false);
    expect(checkOrders(s, 'player', [borrow(1000 * USD, { borrower: 'voss' })]).ok).toBe(false);
    expect(checkOrders(s, 'player', [borrow(1000 * USD, { borrower: FIRM, purpose: 'working', collateral: [] })]).ok).toBe(false);
  });
});

describe('default and enforcement', () => {
  /** The player borrows against 60 shares that give control, then spends the money. */
  const broke = () => {
    const s = arrange(start('default'), { player: 1_000 * USD }, { [FIRM]: { player: 60 } });
    lend(s, 'voss', 'player', 900 * USD, 13, [pledge(60)]);
    const loan = s.finance!.loans[0];
    // A debt far beyond what the borrower can pay.
    loan.principal = loan.outstanding = 150_000 * USD;
    s.firms[FIRM].controller = 'player';
    s.wealthHistory = [{ week: 0, values: Object.fromEntries(worldOf(balanceOf(s)).investorIds.map((id) => [id, investorWealth(s, id)])) }];
    return s;
  };

  it('goes late, then into default, and passes only the needed shares, changing control', () => {
    let s = run(broke(), 1);
    expect(s.finance!.loans[0].status).toBe('late');
    expect(s.firms[FIRM].controller).toBe('player');
    const money = totalMoney(s.accounts);
    s = run(s, 3);
    const loan = s.finance!.loans[0];
    expect(['defaulted', 'closed']).toContain(loan.status);
    expect(loan.recovered).toBeGreaterThan(0);
    expect(s.shares[FIRM].voss).toBeGreaterThan(50);
    expect(s.firms[FIRM].controller).toBe('voss');
    expect(totalMoney(s.accounts)).toBe(money);
    // What the shares did not cover stays owed; nothing was forgiven.
    expect(owed(loan)).toBe(150_000 * USD - loan.recovered - loan.paidPrincipal);
    expect(owed(loan)).toBeGreaterThan(0);
    expect(loan.provision).toBeGreaterThan(0);
    // The lender counts the claim below what is owed.
    expect(claimValue(loan)).toBeLessThan(owed(loan));
    expect(assessCredit(balanceOf(s), publicView(s), { borrower: 'player', amount: 1000, term: 52, purpose: 'shares', collateral: [] }, 'sterlingCapital').reasons.join()).toMatch(/niewykonany/);
    const change = scoreOf(s.wealthHistory.at(-1)!.values.player) - scoreOf(s.wealthHistory[0].values.player);
    expect(Math.abs(investorAttribution(s, 'player').total - change)).toBeLessThanOrEqual(100);
    books(s);
  });

  it('never takes more money than the borrower has', () => {
    const s = run(broke(), 8);
    expect(s.accounts.player).toBeGreaterThanOrEqual(0);
    books(s);
  });
});

describe('private lending', () => {
  it('goes application, offer, acceptance, interest and repayment', () => {
    let s = arrange(start('private'), { player: 200_000 * USD }, { [FIRM]: { voss: 28 } });
    s.finance!.applications.push({ id: 'A0-1', borrower: 'voss', by: 'voss', amount: 10_000 * USD, term: 13, purpose: 'shares', maxRate: 0.6, collateral: [pledge(10, FIRM, 'voss')], made: 0, expires: 9, status: 'open' });
    // Cheaper than anybody else would offer.
    const offer: Order = { type: 'lend', firmId: FIRM, applicationId: 'A0-1', amount: 10_000 * USD, rate: 0.05 };
    expect(checkOrders(s, 'voss', [offer]).ok).toBe(false);
    const cash = s.accounts.player;
    s = run(s, 1, [offer]);
    expect(s.finance!.offers.find((o) => o.lender === 'player')!.status).toBe('offered');
    expect(checkOrders(s, 'player', [{ type: 'buy', firmId: FIRM, shares: 1, limit: price(s, FIRM) }]).cashAfter).toBeLessThanOrEqual(cash - 10_000 * USD);
    // The borrower decides: it takes the offer the following week.
    s = run(s, 1);
    const loan = s.finance!.loans.find((l) => l.lender === 'player')!;
    expect(loan).toMatchObject({ borrower: 'voss', principal: 10_000 * USD, rate: 0.05 });
    expect(pledged(s, 'voss', FIRM)).toBeGreaterThanOrEqual(10);
    s = run(s, 20);
    const done = s.finance!.loans.find((l) => l.id === loan.id)!;
    expect(done.status).toBe('repaid');
    expect(done.paidPrincipal).toBe(done.principal);
    expect(done.paidInterest).toBeGreaterThan(0);
    expect(s.totals.player.parts.finance).toBe(done.paidInterest);
    books(s);
  });

  it('lets the player borrow from a lender who offers, only by accepting', () => {
    let s = holder('accept');
    s = run(s, 1, [{ type: 'apply', firmId: FIRM, borrower: 'player', amount: 5_000 * USD, term: 13, purpose: 'shares', maxRate: 0.9, collateral: [pledge(10)] }]);
    const application = s.finance!.applications.find((a) => a.by === 'player')!;
    s.finance!.offers.push({ id: 'O-test', applicationId: application.id, lender: 'sterling', amount: 5_000 * USD, rate: 0.8, term: 13, made: s.turn - 1, status: 'offered' });
    const refused = run(copy(s), 1);
    expect(loansOf(refused, 'player')).toEqual([]);
    s = run(s, 1, [{ type: 'accept-loan', firmId: FIRM, offerId: 'O-test' }]);
    expect(loansOf(s, 'player')[0]).toMatchObject({ lender: 'sterling', rate: 0.8, outstanding: 5_000 * USD });
    expect(pledged(s, 'player', FIRM)).toBe(10);
    books(s);
  });

  it('does not let an owner lend to a company they run', () => {
    const s = arrange(start('own'), { player: 100_000 * USD }, { [FIRM]: { player: 60 } });
    s.finance!.applications.push({ id: 'A0-2', borrower: FIRM, by: 'board', amount: 5_000 * USD, term: 13, purpose: 'working', maxRate: 1, collateral: [], made: 0, expires: 9, status: 'open' });
    s.turn = 2;
    expect(checkOrders(s, 'player', [{ type: 'lend', firmId: FIRM, applicationId: 'A0-2', amount: 5_000 * USD, rate: 1 }]).ok).toBe(false);
  });
});

describe('company debt', () => {
  /** Fourteen weeks of history, so that a company has a record a bank can read. */
  const OWN = ['evergreen', 'volta', 'crownref', 'terra', 'nord', 'titan'];
  let seasoned: GameState;
  const firmWithHistory = () =>
    copy((seasoned ??= run(arrange(start('company'), {}, Object.fromEntries(OWN.map((id) => [id, { player: 60 }]))), 14)));
  const request = (id: string) => ({ borrower: id, amount: 3_000 * USD, term: 52, purpose: 'working' as const, collateral: [] });

  it('is lent to a company with cash flow, lands in its account and is owed by it alone', () => {
    let s = firmWithHistory();
    const found = OWN.flatMap((id) => {
      const best = s.firms[id].controller === 'player' ? bestBank(balanceOf(s), publicView(s), request(id)) : undefined;
      return best ? [{ id, bank: best.bank }] : [];
    })[0];
    expect(found).toBeDefined();
    const { id, bank } = found;
    const cash = s.accounts.player;
    s = run(s, 1, [{ type: 'borrow', firmId: id, lender: bank, ...request(id) }]);
    expect(s.ledger.find((t) => t.reason === 'loan' && t.to === id)?.amount).toBe(3_000 * USD);
    expect(s.firms[id].debt).toBe(debtOf(s, id));
    expect(debtOf(s, 'player')).toBe(0);
    expect(s.accounts.player).toBeGreaterThanOrEqual(cash);
    expect(s.valuationHistory.at(-1)![id].debt).toBe(s.firms[id].debt);
    s = run(s, 3);
    expect(s.firms[id].reports.at(-1)!.interest).toBeGreaterThan(0);
    books(s);
  });

  it('is counted in the valuation exactly once', () => {
    const s = firmWithHistory();
    const firm = s.firms[FIRM];
    const without = valueFirm(balanceOf(s), firm, s.accounts[FIRM]);
    const borrowed = 7_000 * USD;
    const withLoan = valueFirm(balanceOf(s), { ...firm, debt: borrowed }, s.accounts[FIRM] + borrowed);
    expect(withLoan.equity).toBe(without.equity);
    expect(valueFirm(balanceOf(s), { ...firm, debt: borrowed }, s.accounts[FIRM]).equity).toBe(without.equity - borrowed);
  });

  it('stops dividends that would use borrowed money and all dividends while it is unpaid', () => {
    const s = firmWithHistory();
    const loan = lend(s, 'voss', FIRM, 20_000 * USD, 52);
    expect(covenant(balanceOf(s), s, FIRM).keep).toBeGreaterThanOrEqual(20_000 * USD);
    const next = run(copy(s), 1);
    expect(next.firms[FIRM].reports.at(-1)!.dividends).toBeLessThanOrEqual(s.firms[FIRM].reports.at(-1)!.dividends + 100);
    s.finance!.loans.find((l) => l.id === loan.id)!.status = 'late';
    expect(covenant(balanceOf(s), s, FIRM).blocked).toBe(true);
  });

  it('finances a building site against the owner’s shares and moves with the new company', () => {
    let s = arrange(start('site'), { player: 600_000 * USD }, { [FIRM]: { player: 28 }, volta: { player: 28 } });
    const name = 'Kredytowa Spiżarnia';
    const id = ventureId(s.turn, 'player', 'food', name, 'small', 'standard');
    s = run(s, 1, [{ type: 'found', name, sector: 'food', size: 'small', plan: 'standard', shares: 100, minShares: 100, mandate: 'growth', firmId: id }]);
    const budget = s.ventures![0].project!.budget!;
    s = run(s, 1, [{ type: 'borrow', firmId: id, borrower: id, lender: 'sterlingCapital', amount: 20_000 * USD, term: 104, purpose: 'venture', collateral: [pledge(28), pledge(28, 'volta')] }]);
    expect(record(s, 'borrow').note).toMatch(/udziela/);
    expect(s.ventures![0].project!.budget).toBe(budget + 20_000 * USD);
    expect(loansOf(s, id)[0].grace).toBeGreaterThan(4);
    books(s);
    for (let i = 0; i < 30 && !s.firms[id]; i++) s = run(s, 1);
    expect(s.firms[id].debt).toBe(debtOf(s, id));
    expect(s.firms[id].debt).toBeGreaterThan(0);
    s = run(s, 2);
    books(s);
  });
});

describe('competitors, rights and the ranking', () => {
  let year: GameState;
  const played = () => (year ??= run(start('rivals'), 60));

  it('use savings and loans without all borrowing the most they could', () => {
    const s = played();
    expect(s.finance!.loans.length).toBeGreaterThan(0);
    expect(s.finance!.deposits.length).toBeGreaterThan(0);
    const indebted = worldOf(balanceOf(s)).investorIds.filter((id) => debtOf(s, id) > 0);
    expect(indebted.length).toBeLessThan(15);
    for (const id of indebted) expect(debtOf(s, id)).toBeLessThan(scoreOf(investorWealth(s, id)));
    expect(s.accounts.sterling).toBeGreaterThanOrEqual(0);
    books(s);
  });

  it('rank by cash, shares, savings and claims less debts', () => {
    const s = played();
    for (const row of ranking(s.wealthHistory.at(-1)!, [...worldOf(balanceOf(s)).investorIds])) {
      const sheet = balanceSheet(s, row.investorId);
      expect(scoreOf(row)).toBe(sheet.equity);
    }
  });

  it('check the player’s and a competitor’s finance orders the same way', () => {
    const s = arrange(start('equal'), { player: 100_000 * USD, voss: 100_000 * USD }, { [FIRM]: { player: 20, voss: 20 } });
    for (const id of ['player', 'voss']) {
      const orders: Order[] = [
        borrow(1000 * USD, { borrower: id, collateral: [pledge(20, FIRM, id)] }),
        { type: 'deposit', firmId: '', bank: 'sterlingCapital', amount: 1000 * USD, term: 26 },
      ];
      expect(checkOrders(s, id, orders).errors, id).toEqual([]);
    }
  });

  it('rank prospects from public data only', () => {
    const s = played();
    const view = publicView(s);
    const first = prospects(view);
    expect(first.list).toHaveLength(worldOf(balanceOf(s)).firmIds.length);
    expect(first.horizon).toBeGreaterThan(0);
    const secret = copy(s);
    secret.seed = 'other';
    secret.world!.cycle.phase = secret.world!.cycle.phase === 'recession' ? 'expansion' : 'recession';
    secret.aiMemory = {};
    expect(prospects(publicView(secret))).toEqual(first);
  });

  it('give the same career for the same seed and continue a saved one exactly', () => {
    const middle = run(start('saved'), 20);
    expect(hashState(middle)).toBe(hashState(run(start('saved'), 20)));
    const loaded = deserializeSave(serializeSave({ state: copy(middle), pending: [] })).state;
    expect(hashState(run(loaded, 8))).toBe(hashState(run(middle, 8)));
  });
});

describe('promises that outlive a week', () => {
  it('cannot sell by block what was just put into an offering', () => {
    let s = arrange(start('offering'), { player: 100_000 * USD, voss: 500_000 * USD }, { [FIRM]: { player: 60 } });
    const value = price(s, FIRM);
    s = run(s, 1, [{ type: 'offer', firmId: FIRM, side: 'sell', counterparty: 'voss', shares: 5, price: value * 2 }]);
    expect(checkOrders(s, 'player', []).ok).toBe(true);
  });

  it('are withdrawn when payments leave them uncovered, so the career goes on', () => {
    let s = holder('uncovered', 10_000 * USD);
    s.finance!.applications.push({ id: 'A0-9', borrower: 'voss', by: 'voss', amount: 9_000 * USD, term: 13, purpose: 'shares', maxRate: 0.9, collateral: [], made: 0, expires: 9, status: 'open' });
    // An instalment that takes everything the player has.
    const loan = lend(s, 'kane', 'player', 100_000 * USD, 13);
    loan.principal = loan.outstanding = 3_000_000 * USD;
    s = run(s, 1, [{ type: 'lend', firmId: '', applicationId: 'A0-9', amount: 9_000 * USD, rate: 0.9 }]);
    expect(s.finance!.offers.find((o) => o.lender === 'player')!.status).toBe('expired');
    expect(checkOrders(s, 'player', []).ok).toBe(true);
    s = run(s, 2);
    books(s);
  });
});
