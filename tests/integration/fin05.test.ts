/** FIN-05: supply contracts — negotiation, delivery, money, failure and equal rights. */
import { describe, expect, it } from 'vitest';
import { boardContracts } from '../../src/engine/ai/contracts';
import { bookEquity } from '../../src/engine/companies';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf, DEFAULT_BALANCE_VERSION, getBalance } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { committedOf, dueQty, isRunning, related, syncContracts, weeklyNeed } from '../../src/engine/contracts/books';
import { publicContracts } from '../../src/engine/contracts/public';
import { acceptOffer, exitFee, makeOffer, payClaims } from '../../src/engine/contracts/settle';
import { termsError } from '../../src/engine/contracts/terms';
import { assessCredit, contractOutlook } from '../../src/engine/finance/credit';
import { checkInvariants } from '../../src/engine/invariants';
import { totalMoney, transfer } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { investorWealth, scoreOf } from '../../src/engine/scoring';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { toQty, valueOf } from '../../src/engine/resources';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { ContractTerms, GameState, Order, SupplyContract } from '../../src/engine/types';
import { valueFirm } from '../../src/engine/valuation';
import { publicView } from '../../src/engine/view';

const USD = 100;
/** Ore for a steel works, a storable input of 0.8 per unit. */
const SELLER = 'ironstone';
const BUYER = 'atlas';
const start = (seed = 'con') => createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null, balanceVersion: 'fin05' });
const books = (s: GameState) => {
  expect(totalMoney(s.accounts)).toBe(totalMoney(s.openingAccounts));
  checkInvariants(s);
};

/** The player holds the stated shares from the first week; the books follow. */
function own(s: GameState, shares: Record<string, number>, cash = 500_000 * USD): GameState {
  s.accounts.external -= cash - s.accounts.player;
  s.accounts.player = cash;
  s.openingAccounts = { ...s.accounts };
  s.checkpoint = { ...s.accounts };
  for (const [firm, n] of Object.entries(shares)) {
    let left = n - (s.shares[firm].player ?? 0);
    for (const from of ['marketFund', 'savingsFund', 'external', ...worldOf(balanceOf(s)).investorIds]) {
      if (from === 'player') continue;
      const taken = Math.min(left, s.shares[firm][from] ?? 0);
      if (taken <= 0) continue;
      s.shares[firm][from] -= taken;
      if (from === 'marketFund' || from === 'savingsFund') {
        const basis = s.institutions![from].basis;
        basis[firm].shares -= taken;
        if (basis[firm].shares === 0) delete basis[firm];
      }
      left -= taken;
    }
    s.shares[firm].player = n;
    s.firms[firm].controller = n >= 51 ? 'player' : s.firms[firm].controller;
  }
  s.wealthHistory = [{ week: 0, values: Object.fromEntries(worldOf(balanceOf(s)).investorIds.map((id) => [id, investorWealth(s, id)])) }];
  return s;
}
/** The player runs both companies of the pair but owns them through separate majorities. */
const owner = (seed = 'con') => own(start(seed), { [SELLER]: 60, [BUYER]: 60 });
/** Only the buyer is the player's; the seller answers through its board. */
const buyerOnly = (seed = 'con') => own(start(seed), { [BUYER]: 60 });

const terms = (_s: GameState, over: Partial<ContractTerms> = {}): ContractTerms => ({
  product: 'ore', weekly: toQty(5), weeks: 13, delay: 1, pricing: { type: 'indexed', multiplier: 1 },
  prepay: 0, reserved: false, penalty: 0.1, idleFee: 0.05, ...over,
});

/** A contract agreed the week before, so that the coming week delivers it. */
function sign(s: GameState, over: Partial<ContractTerms> = {}, seller = SELLER, buyer = BUYER): SupplyContract {
  const week = s.turn;
  s.turn = week - 1;
  const offer = makeOffer(balanceOf(s), s, { from: seller, to: buyer, seller, buyer, terms: terms(s, over), binding: false, round: 0 });
  const result = acceptOffer(balanceOf(s), s, offer, []);
  s.turn = week;
  expect(result.ok, result.note).toBe(true);
  syncContracts(s);
  return s.contracts!.contracts.at(-1)!;
}
const run = (s: GameState, weeks = 1, orders: Order[] = []) => {
  for (let i = 0; i < weeks; i++) s = resolveTurn(s, i === 0 ? orders : []);
  return s;
};
const found = (s: GameState, id: string) => s.contracts!.contracts.find((c) => c.id === id)!;
const goods = (s: GameState) => s.ledger.filter((t) => t.reason === 'goods' && t.from === BUYER && t.to === SELLER && t.turn === s.turn - 1);
const record = (s: GameState, type: Order['type']) => s.decisions.filter((d) => d.investorId === 'player' && d.order.type === type).at(-1)!;
/** Switches a company's production off or down. */
const limit = (s: GameState, id: string, pct: number) => { s.firms[id].policy = { ...s.firms[id].policy, outputLimitPct: pct as 100 }; };
/** Takes a company's cash abroad before the week. */
function drain(s: GameState, id: string) {
  const amount = s.accounts[id];
  if (amount === 0) return;
  transfer(s, { turn: s.turn, from: id, to: 'external', amount, reason: 'fixedCosts', ref: 'drain', firmId: id });
  s.firms[id].bookEquityBase -= amount;
}

describe('balances and rights', () => {
  it('adds contracts to a new balance only and leaves FIN-01 alone', () => {
    expect(getBalance('fin01').contracts).toBeUndefined();
    expect(start().contracts).toEqual({ contracts: [], offers: [], claims: [], seq: 0 });
    const old = createGame({ scenarioId: CAREER_SCENARIO, seed: 'con', turns: null, balanceVersion: 'fin01' });
    expect(old.contracts).toBeUndefined();
    expect(start().accounts).toEqual(old.accounts);
    expect(DEFAULT_BALANCE_VERSION).toBe('fin05');
  });

  it('lets only the controller sign, with the same checks for the player and a competitor', () => {
    const s = start();
    const order: Order = { type: 'contract-offer', firmId: BUYER, counterparty: SELLER, side: 'buy', terms: terms(s), binding: false };
    expect(checkOrders(s, 'player', [order]).errors.join(' ')).toMatch(/kontroluje/);
    own(s, { [BUYER]: 40 });
    expect(checkOrders(s, 'player', [order]).ok).toBe(false);
    s.firms[BUYER].controller = 'kane';
    expect(checkOrders(s, 'kane', [order]).ok).toBe(true);
    const bad: Order = { ...order, terms: terms(s, { weekly: toQty(500) }) };
    expect(checkOrders(s, 'kane', [bad]).errors).toEqual([expect.stringMatching(/potrzeby/)]);
    s.firms[BUYER].controller = 'player';
    expect(checkOrders(s, 'player', [bad]).errors).toEqual([expect.stringMatching(/potrzeby/)]);
  });

  it('refuses goods a company does not use, free exclusivity and promises beyond capacity', () => {
    const s = start();
    const error = (over: Partial<ContractTerms>, seller = SELLER, buyer = BUYER) => termsError(balanceOf(s), s, seller, buyer, terms(s, over));
    expect(error({}, SELLER, 'evergreen')).toMatch(/nie zużywa/);
    expect(error({ product: 'steel' })).toMatch(/nie wytwarza/);
    expect(error({ reserved: true, idleFee: 0 })).toMatch(/Rezerwacja/);
    expect(error({ penalty: 0 })).toMatch(/Kara/);
    expect(error({ pricing: { type: 'fixed', price: s.prices.ore * 3 } })).toMatch(/Cena stała/);
    sign(s, { weekly: toQty(13) });
    expect(error({ weekly: toQty(5) }, SELLER, 'forge')).toMatch(/wolnych mocy/);
  });
});

describe('negotiation', () => {
  const offer = (s: GameState, over: Partial<ContractTerms> = {}): Order => ({
    type: 'contract-offer', firmId: BUYER, counterparty: SELLER, side: 'buy', terms: terms(s, over), binding: false,
  });

  it('takes weeks: a proposal is answered the following week and then delivers', () => {
    let s = buyerOnly();
    s = run(s, 1, [offer(s, { pricing: { type: 'indexed', multiplier: 1.05 } })]);
    expect(s.contracts!.offers.some((o) => o.from === BUYER && o.status === 'open')).toBe(true);
    expect(s.contracts!.contracts.some((c) => c.buyer === BUYER)).toBe(false);
    s = run(s);
    const c = s.contracts!.contracts.find((x) => x.buyer === BUYER && x.seller === SELLER)!;
    expect(c).toBeDefined();
    expect(c.start).toBe(c.signed + 1);
    s = run(s);
    expect(found(s, c.id).delivered).toBeGreaterThan(0);
    books(s);
  });

  it('is refused with a reason or countered when the terms are poor for the board', () => {
    let s = buyerOnly();
    s = run(s, 2, [offer(s, { pricing: { type: 'indexed', multiplier: 0.9 } })]);
    const first = s.contracts!.offers.find((o) => o.from === BUYER)!;
    expect(['countered', 'rejected']).toContain(first.status);
    expect(first.note).toBeTruthy();
    expect(s.contracts!.contracts.some((c) => c.buyer === BUYER)).toBe(false);
    const counter = s.contracts!.offers.find((o) => o.from === SELLER && o.to === BUYER);
    if (counter) {
      expect(counter.terms.pricing).toMatchObject({ type: 'indexed' });
      s = run(s, 1, [{ type: 'contract-reply', firmId: BUYER, offerId: counter.id, answer: 'accept' }]);
      expect(record(s, 'contract-reply').status).toBe('accepted');
      expect(s.contracts!.contracts.some((c) => c.buyer === BUYER)).toBe(true);
    }
    books(s);
  });

  it('lets the owner reject or counter, and holds the prepayment of a binding offer until the answer', () => {
    let s = owner();
    s = run(s, 1, [{ type: 'contract-offer', firmId: BUYER, counterparty: SELLER, side: 'buy', terms: terms(s, { penalty: 0, idleFee: 0 }), binding: false }]);
    let open = s.contracts!.offers.find((o) => o.status === 'open' && o.to === SELLER)!;
    expect(s.contracts!.contracts).toHaveLength(0);
    s = run(s, 1, [{ type: 'contract-reply', firmId: SELLER, offerId: open.id, answer: 'counter', terms: terms(s, { weekly: toQty(3), penalty: 0, idleFee: 0 }) }]);
    open = s.contracts!.offers.find((o) => o.status === 'open' && o.to === BUYER)!;
    expect(open.round).toBe(1);
    s = run(s, 1, [{ type: 'contract-reply', firmId: BUYER, offerId: open.id, answer: 'reject' }]);
    expect(s.contracts!.offers.find((o) => o.id === open.id)!.status).toBe('rejected');

    let t = buyerOnly('bind');
    t.firms[SELLER].controller = null;
    t = run(t, 1, [{ type: 'contract-offer', firmId: BUYER, counterparty: SELLER, side: 'buy', terms: terms(t, { prepay: 0.3, pricing: { type: 'indexed', multiplier: 0.86 } }), binding: true }]);
    const held = t.contracts!.offers.find((o) => o.from === BUYER)!;
    expect(held.escrow).toBeGreaterThan(0);
    expect(t.accounts.escrow).toBeGreaterThanOrEqual(held.escrow);
    expect(t.firms[BUYER].advances).toBe(held.escrow);
    t = run(t, 3);
    expect(t.contracts!.offers.find((o) => o.id === held.id)!.escrow).toBe(0);
    books(t);
  });

  it('keeps a binding offer binding on both counts: reserved capacity is accepted, missing money is not', () => {
    const s = start('both');
    const offer = (weekly: number, prepay: number) => {
      s.turn = 0;
      const made = makeOffer(balanceOf(s), s, { from: SELLER, to: BUYER, seller: SELLER, buyer: BUYER, terms: terms(s, { weekly: toQty(weekly), prepay }), binding: true, round: 0 });
      s.turn = 1;
      return made;
    };
    const large = offer(12, 0);
    expect(acceptOffer(balanceOf(s), s, large, []).ok).toBe(true);
    const other = start('poor');
    drain(other, BUYER);
    other.turn = 0;
    const paid = makeOffer(balanceOf(other), other, { from: SELLER, to: BUYER, seller: SELLER, buyer: BUYER, terms: terms(other, { prepay: 0.3 }), binding: true, round: 0 });
    other.turn = 1;
    const result = acceptOffer(balanceOf(other), other, paid, []);
    expect(result.ok).toBe(false);
    expect(result.note).toMatch(/przedpłatę/);
    expect(other.contracts!.contracts).toHaveLength(0);
  });

  it('shows a refused binding offer as refused and returns the money it held', () => {
    const s = buyerOnly('refuse');
    s.turn = 3;
    // A buyer the board of the seller will not serve at this price.
    const made = makeOffer(balanceOf(s), s, { from: BUYER, to: SELLER, seller: SELLER, buyer: BUYER, terms: terms(s, { prepay: 0.2, pricing: { type: 'indexed', multiplier: 0.85 } }), binding: true, round: 3 });
    const held = made.escrow;
    const cash = s.accounts[BUYER];
    s.firms[SELLER].controller = null;
    s.turn = 4;
    boardContracts(balanceOf(s), s, []);
    expect(made.status).toBe('rejected');
    expect(made.note).toMatch(/Odrzucone/);
    expect(made.escrow).toBe(0);
    expect(s.accounts[BUYER]).toBeGreaterThanOrEqual(cash + held);
  });

  it('keeps a contract when the company changes hands', () => {
    let s = owner();
    const c = sign(s, { penalty: 0, idleFee: 0 });
    s = run(s, 1);
    s.firms[BUYER].controller = 'kane';
    s.shares[BUYER].kane = (s.shares[BUYER].kane ?? 0) + s.shares[BUYER].player;
    delete s.shares[BUYER].player;
    s = run(s, 2);
    expect(found(s, c.id).buyer).toBe(BUYER);
    expect(found(s, c.id).history.length).toBeGreaterThanOrEqual(3);
    books(s);
  });
});

describe('delivery and price', () => {
  it('delivers a fixed price whatever the market does, and pays for it', () => {
    let s = start();
    const agreed = Math.round(s.prices.ore * 0.9);
    const c = sign(s, { pricing: { type: 'fixed', price: agreed } });
    s.prices = { ...s.prices, ore: Math.round(s.prices.ore * 1.3) };
    const opening = s.prices.ore;
    s = run(s);
    const week = found(s, c.id).history.at(-1)!;
    expect(week.price).toBe(agreed);
    expect(week.price).toBeLessThan(opening);
    expect(week.delivered).toBe(toQty(5));
    expect(week.amount).toBe(valueOf(toQty(5), agreed));
    expect(goods(s).reduce((a, t) => a + t.amount, 0)).toBeGreaterThanOrEqual(week.amount);
    expect(s.firms[BUYER].reports.at(-1)!.contractBought).toBe(toQty(5));
    expect(s.firms[SELLER].reports.at(-1)!.contractSold).toBe(toQty(5));
    books(s);
  });

  it('follows the reference price of the opening of the week when indexed', () => {
    let s = owner();
    const c = sign(s, { pricing: { type: 'indexed', multiplier: 1.02 }, penalty: 0, idleFee: 0 });
    for (let i = 0; i < 3; i++) {
      const reference = s.prices.ore;
      s = run(s);
      expect(found(s, c.id).history.at(-1)!.price).toBe(Math.round(reference * 1.02));
    }
    books(s);
  });

  it('replaces open-market demand instead of adding to it', () => {
    let plain = owner('demand');
    const bound = owner('demand');
    const c = sign(bound, { penalty: 0, idleFee: 0 });
    plain = run(plain);
    const with_ = run(bound);
    const need = plain.firms[BUYER].reports.at(-1)!.orders.ore!;
    expect(with_.firms[BUYER].reports.at(-1)!.orders.ore).toBeLessThanOrEqual(Math.round(need * 1.01));
    const got = (s: GameState) => s.firms[BUYER].reports.at(-1)!.received.ore!;
    expect(got(with_)).toBeLessThanOrEqual(Math.max(got(plain), toQty(5)) + 1000);
    expect(with_.sectorReports.at(-1)!.ore.desired).toBeLessThanOrEqual(plain.sectorReports.at(-1)!.ore.desired + toQty(0.2));
    expect(found(with_, c.id).delivered).toBe(toQty(5));
  });

  it('shares a short supply among contracts, reserved volume first, never more than exists', () => {
    let s = start('crowd');
    const a = sign(s, { weekly: toQty(6), reserved: false, penalty: 0.1 }, SELLER, BUYER);
    const b = sign(s, { weekly: toQty(6), reserved: true, idleFee: 0.1, pricing: { type: 'indexed', multiplier: 1 } }, SELLER, 'forge');
    limit(s, SELLER, 55);
    s = run(s);
    const [x, y] = [found(s, a.id).history.at(-1)!, found(s, b.id).history.at(-1)!];
    expect(y.delivered).toBe(toQty(6));
    expect(x.delivered).toBeLessThan(toQty(6));
    expect(x.reason).not.toBe('none');
    const sector = s.sectorReports.at(-1)!.ore;
    expect(sector.delivered).toBeLessThanOrEqual(sector.offered);
    books(s);
  });

  it('counts contracted volume against capacity so that it cannot be promised twice', () => {
    const s = start();
    sign(s, { weekly: toQty(9), reserved: true, idleFee: 0.1 });
    expect(committedOf(s.contracts, SELLER, s.turn, undefined, true)).toBe(toQty(9));
    expect(termsError(balanceOf(s), s, SELLER, 'forge', terms(s, { weekly: toQty(3), reserved: true, idleFee: 0.1 }))).toMatch(/zarezerwować/);
  });
});

describe('failure and money in advance', () => {
  it('delivers part, charges the capped penalty and keeps storable shortfalls to make up', () => {
    let s = owner();
    const c = sign(s, { penalty: 0, idleFee: 0 });
    c.penalty = 0.2;
    limit(s, SELLER, 10);
    s = run(s);
    const after = found(s, c.id);
    expect(after.history.at(-1)!.delivered).toBeGreaterThan(0);
    expect(after.history.at(-1)!.delivered).toBeLessThan(toQty(5));
    expect(after.backlog).toBeGreaterThan(0);
    expect(after.status).toBe('breached');
    const claim = s.contracts!.claims.find((x) => x.contractId === c.id && x.kind === 'penalty')!;
    expect(claim.debtor).toBe(SELLER);
    expect(claim.amount).toBeLessThanOrEqual(Math.round(0.2 * 8 * valueOf(toQty(5), after.history.at(-1)!.price)));
    expect(s.firms[SELLER].reports.at(-1)!.penalties).toBeGreaterThan(0);
    books(s);
  });

  it('delivers nothing without goods, lets the buyer buy elsewhere and ends after repeated failures', () => {
    let s = owner();
    const c = sign(s, { penalty: 0, idleFee: 0 });
    c.penalty = 0.1;
    limit(s, SELLER, 0);
    delete s.firms[SELLER].inventory.ore;
    s = run(s);
    expect(found(s, c.id).history.at(-1)!.delivered).toBe(0);
    expect(s.firms[BUYER].reports.at(-1)!.received.ore).toBeGreaterThan(0);
    s = run(s, 8);
    expect(found(s, c.id).status).toBe('terminated');
    expect(found(s, c.id).note).toMatch(/niewykonaniu/);
    books(s);
  });

  it('does not hand goods to a buyer who cannot pay and records its debt', () => {
    let s = owner();
    const c = sign(s, { penalty: 0, idleFee: 0 });
    c.penalty = 0.1;
    drain(s, BUYER);
    s = run(s);
    const week = found(s, c.id).history.at(-1)!;
    expect(week.delivered).toBeLessThan(week.due);
    expect(week.reason).toBe('buyer-cash');
    const claim = s.contracts!.claims.find((x) => x.contractId === c.id && x.debtor === BUYER)!;
    expect(claim.amount - claim.paid).toBeGreaterThan(0);
    expect(s.firms[BUYER].owed).toBe(claim.amount - claim.paid);
    expect(claim.id).toBe(`${c.id}-penalty-${claim.id.split('-').at(-1)}`);
    expect(payClaims(s, BUYER, 1_000_000)).toBe(0);
    books(s);
  });

  it('moves a prepayment at signature, books no income, and sets it off delivery by delivery', () => {
    let s = start();
    const before = { buyer: s.accounts[BUYER], seller: s.accounts[SELLER] };
    const c = sign(s, { prepay: 0.3, weeks: 4 });
    const paid = c.prepaid;
    expect(paid).toBe(Math.round(0.3 * valueOf(toQty(20), s.prices.ore)));
    expect(s.accounts[BUYER]).toBe(before.buyer - paid);
    expect(s.accounts[SELLER]).toBe(before.seller + paid);
    expect(s.firms[BUYER].advances).toBe(paid);
    expect(s.firms[SELLER].owed).toBe(paid);
    s = run(s);
    const w = found(s, c.id);
    expect(w.advance).toBeLessThan(paid);
    expect(w.advance).toBeGreaterThan(0);
    expect(w.paid).toBe(w.billed - (paid - w.advance));
    s = run(s, 3);
    expect(found(s, c.id).status).toBe('completed');
    expect(found(s, c.id).advance).toBe(0);
    books(s);
  });

  it('owes back what was prepaid and not delivered, only from money that exists', () => {
    let s = buyerOnly();
    const c = sign(s, { prepay: 0.4, weeks: 4, penalty: 0.05 });
    limit(s, SELLER, 0);
    drain(s, SELLER);
    s = run(s, 1, [{ type: 'contract-act', firmId: BUYER, contractId: c.id, action: 'terminate' }]);
    const refund = s.contracts!.claims.find((x) => x.contractId === c.id && x.kind === 'refund')!;
    expect(refund.debtor).toBe(SELLER);
    expect(refund.amount).toBe(c.prepaid);
    expect(refund.paid).toBeLessThan(refund.amount);
    expect(s.firms[SELLER].owed).toBeGreaterThan(0);
    expect(s.firms[SELLER].reports.at(-1)!.dividends).toBe(0);
    books(s);
  });

  it('makes leaving alone cost the agreed fee, and ending by agreement free', () => {
    let s = owner();
    const c = sign(s, { penalty: 0, idleFee: 0 });
    c.penalty = 0.1;
    const fee = exitFee(balanceOf(s), c, BUYER, s.prices, s.turn);
    expect(fee).toBeGreaterThan(0);
    s = run(s, 1, [{ type: 'contract-offer', firmId: BUYER, counterparty: SELLER, side: 'buy', amends: c.id, binding: false, terms: { ...terms(s), weeks: 0, penalty: 0, idleFee: 0 } }]);
    const open = s.contracts!.offers.find((o) => o.amends === c.id)!;
    s = run(s, 1, [{ type: 'contract-reply', firmId: SELLER, offerId: open.id, answer: 'accept' }]);
    expect(found(s, c.id).status).toBe('terminated');
    expect(s.contracts!.claims.filter((x) => x.contractId === c.id)).toHaveLength(0);
    books(s);
  });

  it('changes terms only by agreement and leaves settled deliveries as they were', () => {
    let s = owner();
    const c = sign(s, { penalty: 0, idleFee: 0 });
    s = run(s);
    const first = JSON.stringify(found(s, c.id).history[0]);
    const next = { ...terms(s, { weekly: toQty(3), weeks: 8, penalty: 0, idleFee: 0 }) };
    s = run(s, 1, [{ type: 'contract-offer', firmId: SELLER, counterparty: BUYER, side: 'sell', amends: c.id, binding: false, terms: next }]);
    expect(found(s, c.id).weekly).toBe(toQty(5));
    const open = s.contracts!.offers.find((o) => o.amends === c.id && o.status === 'open')!;
    s = run(s, 1, [{ type: 'contract-reply', firmId: BUYER, offerId: open.id, answer: 'accept' }]);
    expect(found(s, c.id).weekly).toBe(toQty(3));
    expect(found(s, c.id).history.at(-1)!.due).toBe(toQty(3));
    expect(JSON.stringify(found(s, c.id).history[0])).toBe(first);
    books(s);
  });
});

describe('investment', () => {
  it('serves a project order from the contract and counts the delivery once', () => {
    let s = own(start('works'), { [BUYER]: 60 });
    const extra = 600_000 * USD;
    s.accounts.external -= extra;
    s.accounts[BUYER] += extra;
    s.openingAccounts = { ...s.accounts };
    s.checkpoint = { ...s.accounts };
    s.firms[BUYER].bookEquityBase += extra;
    s = run(s, 1, [{ type: 'project', firmId: BUYER, project: 'expansion-l' }]);
    const project = s.firms[BUYER].corp!.projects.at(-1)!;
    const services = project.orders!.find((o) => o.supplier === 'construction')!;
    const weekly = Math.max(toQty(0.1), weeklyNeed(balanceOf(s), s.firms[BUYER], 'construction').projects);
    const c = sign(s, { product: 'construction', weekly, weeks: 13, penalty: 0.1, idleFee: 0.05 }, 'metro', BUYER);
    for (let i = 0; i < 30 && s.firms[BUYER].corp!.projects.at(-1)!.status !== 'completed'; i++) s = run(s);
    const done = s.firms[BUYER].corp!.projects.at(-1)!;
    const order = done.orders!.find((o) => o.id === services.id)!;
    const contract = found(s, c.id);
    expect(contract.delivered).toBeGreaterThan(0);
    expect(contract.delivered).toBeLessThanOrEqual(services.required + toQty(0.01));
    expect(order.delivered).toBeLessThanOrEqual(order.required);
    expect(order.delivered).toBeGreaterThanOrEqual(contract.delivered);
    expect(done.orders!.reduce((a, o) => a + o.spent, 0)).toBe(done.paid);
    expect(done.status).toBe('completed');
    books(s);
  });
});

describe('related companies, value and credit', () => {
  it('lets companies of one owner trade only at market terms, without moving money in advance', () => {
    const s = owner();
    expect(related(balanceOf(s), s, SELLER, BUYER)).toBe(true);
    const error = (over: Partial<ContractTerms>) => termsError(balanceOf(s), s, SELLER, BUYER, terms(s, { penalty: 0, idleFee: 0, ...over }));
    expect(error({})).toBeUndefined();
    expect(error({ pricing: { type: 'fixed', price: s.prices.ore } })).toMatch(/powiązane/);
    expect(error({ pricing: { type: 'indexed', multiplier: 1.15 } })).toMatch(/powiązane/);
    expect(error({ prepay: 0.2 })).toMatch(/powiązanymi/);
    const minority = own(start(), { [BUYER]: 60, [SELLER]: 15 });
    expect(related(balanceOf(minority), minority, SELLER, BUYER)).toBe(true);
  });

  it('adds no wealth when signed or prepaid: nothing is counted twice', () => {
    const s = own(start(), { [BUYER]: 40, [SELLER]: 5 });
    const value = (id: string) => valueFirm(balanceOf(s), s.firms[id], s.accounts[id]).equity;
    const before = [value(SELLER), value(BUYER), bookEquity(s.firms[SELLER], s.accounts[SELLER]), bookEquity(s.firms[BUYER], s.accounts[BUYER])];
    const worth = scoreOf(investorWealth(s, 'player'));
    sign(s, { prepay: 0.4, weeks: 13, pricing: { type: 'fixed', price: Math.round(s.prices.ore * 1.3) } });
    const after = [value(SELLER), value(BUYER), bookEquity(s.firms[SELLER], s.accounts[SELLER]), bookEquity(s.firms[BUYER], s.accounts[BUYER])];
    expect(after).toEqual(before);
    expect(scoreOf(investorWealth(s, 'player'))).toBe(worth);
    books(s);
  });

  it('weighs contracts in credit by facts, not by their face value', () => {
    const s = run(owner('credit'), 10);
    const request = { borrower: SELLER, amount: 20_000 * USD, term: 52, purpose: 'working' as const, collateral: [] };
    const plain = assessCredit(balanceOf(s), publicView(s), request, 'unionBank');
    sign(s, { weekly: toQty(8), weeks: 52, penalty: 0, idleFee: 0 });
    const view = publicView(s);
    expect(contractOutlook(balanceOf(s), view, SELLER).secured).toBeGreaterThan(0.3);
    const better = assessCredit(balanceOf(s), view, request, 'unionBank');
    expect(better.risk).toBeLessThanOrEqual(plain.risk);
    expect(better.max).toBeLessThanOrEqual(Math.round(plain.max * 1.4) + 1_000_000);
    // The engine, with every private term at hand, judges the same as the preview.
    expect(assessCredit(balanceOf(s), { ...view, contracts: s.contracts }, request, 'unionBank')).toEqual(better);
    s.firms[BUYER].arrears = 100;
    expect(contractOutlook(balanceOf(s), publicView(s), SELLER).risk).toBeGreaterThan(0);
  });

  it('keeps private terms out of the public view unless the agreement is large', () => {
    const s = start();
    sign(s, { weekly: toQty(2), pricing: { type: 'fixed', price: Math.round(s.prices.ore * 1.1) } });
    sign(s, { weekly: toQty(8), pricing: { type: 'fixed', price: Math.round(s.prices.ore * 1.1) } }, SELLER, 'forge');
    const seen = publicContracts(balanceOf(s), s).contracts;
    expect(seen[0].pricing).toEqual({ type: 'indexed', multiplier: 1 });
    expect(seen[0].history).toEqual([]);
    expect(seen[1].pricing.type).toBe('fixed');
    expect(publicView(s).contracts!.offers).toEqual([]);
  });
});

describe('boards, determinism and saves', () => {
  it('leave the owner to decide unless asked, and otherwise negotiate for reasons', () => {
    const s = buyerOnly();
    s.turn = 3;
    const offer = makeOffer(balanceOf(s), s, { from: SELLER, to: BUYER, seller: SELLER, buyer: BUYER, terms: terms(s), binding: false, round: 0 });
    s.turn = 4;
    boardContracts(balanceOf(s), s, []);
    expect(s.contracts!.offers.find((o) => o.id === offer.id)!.status).toBe('open');
    s.firms[BUYER].contractsDelegated = true;
    boardContracts(balanceOf(s), s, []);
    expect(s.contracts!.offers.find((o) => o.id === offer.id)!.status).not.toBe('open');
  });

  it('sign contracts on their own in a career, which stays sound, repeatable and loadable', () => {
    const play = () => run(start('life'), 30);
    const s = play();
    expect(s.contracts!.contracts.length).toBeGreaterThan(5);
    expect(s.contracts!.contracts.some((c) => c.delivered > 0)).toBe(true);
    const reviewed = new Set(s.contracts!.contracts.map((c) => c.buyer));
    expect(reviewed.size).toBeLessThan(worldOf(balanceOf(s)).firms.length);
    expect(hashState(play())).toBe(hashState(s));
    const loaded = deserializeSave(serializeSave({ state: s, pending: [] }));
    expect(loaded.state.contracts).toEqual(s.contracts);
    expect(hashState(resolveTurn(loaded.state, []))).toBe(hashState(resolveTurn(s, [])));
    expect(s.contracts!.contracts.filter(isRunning).every((c) => dueQty(c, s.turn) >= 0)).toBe(true);
    books(s);
  }, 60_000);

  it('gives money and goods to nobody out of thin air', () => {
    let s = owner('conserve');
    sign(s, { penalty: 0, idleFee: 0 });
    for (let i = 0; i < 6; i++) {
      s = run(s);
      books(s);
      const sector = s.sectorReports.at(-1)!.ore;
      expect(sector.delivered).toBeLessThanOrEqual(sector.offered);
    }
    const unused = s.accounts.external;
    transfer(s, { turn: s.turn, from: 'external', to: 'households', amount: 1, reason: 'services', ref: 'x' });
    expect(s.accounts.external).toBe(unused - 1);
  });
});
