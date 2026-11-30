/** WORLD-02: take-over bids, boards, founding companies, share issues and listings. */
import { describe, expect, it } from 'vitest';
import { fundAsk } from '../../src/engine/capital/tender';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf, getBalance } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { checkInvariants } from '../../src/engine/invariants';
import { totalMoney, transfer } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { controlNeeded, sharesOf } from '../../src/engine/shares';
import { investorWealth } from '../../src/engine/scoring';
import { economyWeek } from '../../src/engine/economy';
import { publicView } from '../../src/engine/view';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { GameState, Order } from '../../src/engine/types';
import { planVenture, ventureId } from '../../src/engine/ventures';

const FIRM = 'evergreen';

/** A career whose player has plenty of cash. */
function rich(seed = 'w2', cash = 300_000_000): GameState {
  const s = createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null, balanceVersion: 'world02' });
  s.accounts.external -= cash - s.accounts.player;
  s.accounts.player = cash;
  s.openingAccounts = { ...s.accounts };
  s.checkpoint = { ...s.accounts };
  return s;
}
const run = (s: GameState, weeks: number, orders: Order[] = []) => {
  for (let i = 0; i < weeks; i++) s = resolveTurn(s, i === 0 ? orders : []);
  return s;
};
const price = (s: GameState, id: string) => s.valuationHistory.at(-1)![id].price;
const founding = (s: GameState, name: string, shares: number, sector = 'food', size: 'small' | 'medium' = 'small'): Extract<Order, { type: 'found' }> => ({
  type: 'found', name, sector, size, plan: 'standard', shares, minShares: shares === 100 ? 100 : 85, mandate: 'growth',
  firmId: ventureId(s.turn, 'player', sector, name, size, 'standard'),
});
const books = (s: GameState) => {
  expect(totalMoney(s.accounts)).toBe(totalMoney(s.openingAccounts));
  checkInvariants(s);
};

describe('take-over bids', () => {
  it('are the default and leave published balances alone', () => {
    expect(getBalance('world02').ventures).toBeDefined();
    expect(getBalance('corp02').ventures).toBeUndefined();
    const old = createGame({ scenarioId: CAREER_SCENARIO, seed: 'old', turns: null, balanceVersion: 'corp02' });
    expect(old.accounts.escrow).toBeUndefined();
    expect(checkOrders(old, 'player', [founding(old, 'Stara', 100)]).ok).toBe(false);
  });

  it('set the money aside, ask several holders and settle at once', () => {
    let s = rich();
    s.shares[FIRM] = { marketFund: 30, voss: 40, kane: 30 };
    const bid: Order = { type: 'tender', firmId: FIRM, price: price(s, FIRM) * 2, minShares: 51, shares: 80, requireControl: true };
    const before = s.accounts.player;
    s = resolveTurn(s, [bid]);
    expect(s.tenders![0].status).toBe('open');
    expect(s.accounts.escrow).toBe(80 * bid.price);
    expect(s.accounts.player).toBeLessThanOrEqual(before - 80 * bid.price + 10_000_000);
    // The money still counts as the bidder's, and cannot be promised twice.
    expect(investorWealth(s, 'player').cash).toBeGreaterThan(s.accounts.player);
    expect(checkOrders(s, 'player', [bid]).ok).toBe(false);
    s = resolveTurn(s, []);
    const tender = s.tenders![0];
    expect(tender.status).toBe('completed');
    expect(tender.responses.filter((r) => r.bought > 0).length).toBeGreaterThan(1);
    const bought = tender.responses.reduce((a, r) => a + r.bought, 0);
    expect(bought).toBeLessThanOrEqual(80);
    expect(s.shares[FIRM].player).toBe(bought);
    expect(s.accounts.escrow).toBe(0);
    expect(s.firms[FIRM].controller).toBe('player');
    // The board carries on after the take-over.
    expect(s.firms[FIRM].policy.delegated).toBe(true);
    expect(s.firms[FIRM].policy.manual).toEqual({});
    books(s);
  }, 60_000);

  it('fail without any trade when the condition is not met', () => {
    let s = rich();
    s.shares[FIRM] = { marketFund: 10, voss: 90 };
    const low: Order = { type: 'tender', firmId: FIRM, price: Math.ceil(price(s, FIRM) * 0.85), minShares: 51, shares: 60, requireControl: true };
    s = run(s, 2, [low]);
    expect(s.tenders![0].status).toBe('failed');
    expect(s.shares[FIRM].player ?? 0).toBe(0);
    expect(s.ledger.some((t) => t.reason === 'refund' && t.to === 'player' && t.amount === 60 * low.price)).toBe(true);
    books(s);
  }, 60_000);

  it('make the fund ask more for a bigger slice and for control', () => {
    const s = rich();
    const rules = balanceOf(s);
    expect(fundAsk(rules, s, FIRM, 60, 'player')).toBeGreaterThan(fundAsk(rules, s, FIRM, 10, 'player'));
    expect(fundAsk(rules, s, FIRM, 10, 'player')).toBeGreaterThan(price(s, FIRM));
  });

  it('keep the owner in charge only of the areas taken over', () => {
    let s = rich();
    s.shares[FIRM] = { player: 100 };
    s.firms[FIRM].controller = 'player';
    s.firms[FIRM].policy = { ...s.firms[FIRM].policy, delegated: true, manual: {} };
    const own: Order = { type: 'policy', firmId: FIRM, dividend: 'standard', outputLimitPct: 100, maintenance: 'standard', pricing: 'manual', price: s.prices.food, manual: { pricing: true }, delegated: true };
    s = run(s, 10, [own]);
    expect(s.firms[FIRM].policy.pricing).toBe('manual');
    expect(s.firms[FIRM].policy.price).toBe((own as { price: number }).price);
    expect(s.firms[FIRM].corp!.projects.length).toBeGreaterThan(0);
  }, 60_000);
});

describe('founding companies', () => {
  it('needs the money, and builds from real deliveries before producing', () => {
    expect(checkOrders(createGame({ scenarioId: CAREER_SCENARIO, seed: 'poor', turns: null, balanceVersion: 'world02' }), 'player', [founding(rich(), 'Elektrownia', 100, 'energy')]).ok).toBe(false);
    let s = rich('found');
    const order = founding(s, 'Polna', 100);
    const plan = planVenture(balanceOf(s), s, 'food', 'small', 'standard');
    s = resolveTurn(s, [order]);
    const id = order.firmId;
    expect(s.accounts[id]).toBe(100 * plan.sharePrice);
    expect(s.shares[id]).toEqual({ player: 100 });
    expect(worldOf(balanceOf(s)).firms).toHaveLength(48);
    expect(investorWealth(s, 'player').paper).toBeGreaterThan(250_000_000);
    let weeks = 0;
    while (!s.firms[id] && weeks++ < 40) s = resolveTurn(s, []);
    expect(s.ventures!.find((v) => v.id === id)!.status).toBe('launched');
    expect(weeks).toBeGreaterThanOrEqual(7);
    const sellers = s.ventures!.find((v) => v.id === id)!.project!.orders!.flatMap((o) => o.deliveries.map((d) => d.from));
    expect(sellers.some((x) => x !== 'external')).toBe(true);
    expect(s.firms[id].reports).toHaveLength(0);
    expect(s.firms[id].listed).toBe(false);
    expect(worldOf(balanceOf(s)).firms).toHaveLength(49);
    s = run(s, 3);
    const report = s.firms[id].reports.at(-1)!;
    expect(report.output).toBeGreaterThan(0);
    expect(report.sold).toBeGreaterThan(0);
    expect(report.share!).toBeGreaterThan(0);
    books(s);
    const loaded = deserializeSave(serializeSave({ state: s, pending: [] })).state;
    expect(hashState(resolveTurn(loaded, []))).toBe(hashState(resolveTurn(s, [])));
  }, 120_000);

  it('returns the money when a founding round fails, and shares it out when it succeeds', () => {
    const start = rich('round');
    // Competitors without money cannot join, whatever they think of the plan.
    for (const id of worldOf(balanceOf(start)).investorIds) {
      if (id === 'player') continue;
      start.accounts.external += start.accounts[id] - 100;
      start.accounts[id] = 100;
    }
    start.openingAccounts = { ...start.accounts };
    start.checkpoint = { ...start.accounts };
    const solo = founding(start, 'Samotna', 20);
    solo.minShares = 100;
    let s = resolveTurn(start, [solo]);
    expect(s.accounts.escrow).toBeGreaterThan(0);
    s = resolveTurn(s, []);
    const failed = s.ventures!.find((v) => v.id === solo.firmId)!;
    expect(failed.status).toBe('abandoned');
    expect(s.accounts.escrow).toBe(0);
    expect(s.accounts[solo.firmId]).toBe(0);
    books(s);
    s = rich('shared');
    const shared = founding(s, 'Wspólna', 60);
    s = resolveTurn(s, [shared]);
    s = resolveTurn(s, []);
    const venture = s.ventures!.find((v) => v.id === shared.firmId)!;
    if (venture.status === 'building') {
      expect(venture.issued).toBeGreaterThanOrEqual(85);
      expect(Object.keys(s.shares[venture.id]).length).toBeGreaterThan(1);
      expect(s.accounts[venture.id]).toBeGreaterThan(0);
    }
    books(s);
  }, 60_000);

  it('can be abandoned with the unspent cash returned', () => {
    const order = founding(rich('quit'), 'Porzucona', 100);
    let s = run(rich('quit'), 4, [order]);
    const spent = s.ventures![0].project!.paid;
    expect(spent).toBeGreaterThan(0);
    const cash = s.accounts[order.firmId];
    s = resolveTurn(s, [{ type: 'venture', firmId: order.firmId, action: 'cancel' }]);
    expect(s.ventures![0].status).toBe('abandoned');
    expect(s.ledger.filter((t) => t.reason === 'refund' && t.from === order.firmId).reduce((a, t) => a + t.amount, 0)).toBe(cash);
    expect(s.shares[order.firmId]).toBeUndefined();
    books(s);
  }, 60_000);
});

describe('share issues and listings', () => {
  const issue = (s: GameState, extra: Partial<Extract<Order, { type: 'offering' }>> = {}): Order => ({
    type: 'offering', firmId: FIRM, newShares: 25, secondaryShares: 0, price: price(s, FIRM), minShares: 25, listing: false, ...extra,
  });

  it('bring money into the company, dilute and keep a fair price unchanged in value', () => {
    let s = rich('issue');
    s.shares[FIRM] = { player: 100 };
    s.firms[FIRM].controller = 'player';
    const cheap = issue(s, { price: Math.floor(price(s, FIRM) * 0.5) });
    expect(checkOrders(s, 'player', [cheap]).ok).toBe(false);
    s = resolveTurn(s, [issue(s)]);
    const offering = s.offerings![0];
    const cash = s.accounts[FIRM];
    const own = s.accounts.player;
    s = resolveTurn(s, [{ type: 'subscribe', firmId: FIRM, offeringId: offering.id, shares: 25 }]);
    expect(s.offerings![0].status).toBe('completed');
    expect(sharesOf(balanceOf(s), s.firms[FIRM])).toBe(125);
    expect(controlNeeded(balanceOf(s), s.firms[FIRM])).toBe(63);
    expect(Object.values(s.shares[FIRM]).reduce((a, n) => a + n, 0)).toBe(125);
    // Pre-emption: the only holder gets all it asks for.
    expect(s.shares[FIRM].player).toBe(125);
    expect(s.offerings![0].raised).toBe(25 * offering.price);
    expect(s.ledger.some((t) => t.reason === 'issue' && t.to === FIRM && t.from === 'player')).toBe(true);
    expect(s.accounts[FIRM]).toBeGreaterThan(cash);
    expect(s.accounts.player).toBeLessThan(own);
    // No fictitious wealth: the new price stays near the issue price.
    expect(Math.abs(price(s, FIRM) / offering.price - 1)).toBeLessThan(0.12);
    books(s);
  }, 60_000);

  it('change nothing when too few subscribe', () => {
    let s = rich('flop');
    s.shares[FIRM] = { player: 100 };
    s.firms[FIRM].controller = 'player';
    s = run(s, 2, [issue(s, { price: Math.floor(price(s, FIRM) * 1.2) })]);
    expect(s.offerings![0].status).toBe('failed');
    expect(s.firms[FIRM].issued).toBeUndefined();
    books(s);
  }, 60_000);

  it('take a new company public, with new and existing shares paid to the right accounts', () => {
    const order = founding(rich('ipo', 800_000_000), 'Debiutant', 100);
    let s = run(rich('ipo', 800_000_000), 1, [order]);
    const id = order.firmId;
    let weeks = 0;
    while (!s.firms[id] && weeks++ < 40) s = resolveTurn(s, []);
    const listing = (): Order => ({ type: 'offering', firmId: id, newShares: 20, secondaryShares: 20, price: price(s, id), minShares: 1, listing: true });
    expect(checkOrders(s, 'player', [listing()]).ok).toBe(false);
    s = run(s, 8);
    expect(checkOrders(s, 'player', [{ type: 'buy', firmId: id, shares: 1, limit: price(s, id) }]).ok).toBe(false);
    s = resolveTurn(s, [listing()]);
    expect(s.offerings![0].status).toBe('open');
    s = resolveTurn(s, []);
    const done = s.offerings![0];
    if (done.status === 'completed') {
      expect(s.firms[id].listed).toBe(true);
      expect(done.paidToSeller + done.raised).toBeGreaterThan(0);
      const toCompany = s.ledger.filter((t) => t.ref === done.id && t.to === id).reduce((a, t) => a + t.amount, 0);
      const toSeller = s.ledger.filter((t) => t.ref === done.id && t.to === 'player').reduce((a, t) => a + t.amount, 0);
      expect(toCompany).toBe(done.raised);
      expect(toSeller).toBe(done.paidToSeller);
      expect(checkOrders(s, 'player', [{ type: 'buy', firmId: id, shares: 1, limit: price(s, id) }]).ok).toBe(true);
    } else expect(s.firms[id].listed).toBe(false);
    books(s);
  }, 120_000);

  it('let competitors found companies with their own money', () => {
    const s = run(createGame({ scenarioId: CAREER_SCENARIO, seed: 'rivals', turns: null, balanceVersion: 'world02' }), 40);
    expect(s.ventures!.length).toBeGreaterThan(0);
    for (const v of s.ventures!) {
      if (v.status === 'abandoned') continue;
      const paid = s.decisions.some((d) => d.investorId === v.founder && d.order.type === 'found');
      expect(paid || s.turn - v.created > 26).toBe(true);
    }
    books(s);
    expect(() => transfer(s, { turn: s.turn, from: 'escrow', to: 'player', amount: s.accounts.escrow + 1, reason: 'refund', ref: 'x' })).toThrow();
  }, 120_000);
});

describe('the week a company starts', () => {
  it('can be read by every report before it has worked', () => {
    const order = founding(rich('start'), 'Pierwsza', 100);
    let s = resolveTurn(rich('start'), [order]);
    let weeks = 0;
    while (!s.firms[order.firmId] && weeks++ < 40) s = resolveTurn(s, []);
    expect(() => economyWeek(balanceOf(s), s, s.turn - 1)).not.toThrow();
    expect(() => publicView(s)).not.toThrow();
  }, 90_000);
});

describe('shortage of inputs', () => {
  it('is reported only when output is really below plan', () => {
    const s = run(createGame({ scenarioId: CAREER_SCENARIO, seed: 'short', turns: null, balanceVersion: 'world02' }), 6);
    const rules = balanceOf(s);
    for (const f of worldOf(rules).firms) {
      const r = s.firms[f.id].reports.at(-1)!;
      if (r.limiting in rules.sectors) expect(r.planned - r.output).toBeGreaterThanOrEqual(r.planned * rules.ventures!.shortage - 1);
    }
  }, 90_000);
});
