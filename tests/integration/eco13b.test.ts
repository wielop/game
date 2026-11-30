/** ECO-13B: market maker and savings fund, capital income, the border and equal rights. */
import { describe, expect, it } from 'vitest';
import { balanceSheet } from '../../src/engine/balanceSheet';
import { fundQuotes } from '../../src/engine/capital/fund';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf, DEFAULT_BALANCE_VERSION, getBalance } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { spendingPlan } from '../../src/engine/households';
import { bookInstitutions, distribute, exportFactor, savingsQuotes } from '../../src/engine/institutions';
import { checkInvariants } from '../../src/engine/invariants';
import { replayBalances, totalMoney, transfer } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { investorWealth, scoreOf } from '../../src/engine/scoring';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { GameState, Order, Transaction } from '../../src/engine/types';
import { ventureId } from '../../src/engine/ventures';

const FIRM = 'evergreen';
const start = (seed = 'eco', balanceVersion = 'eco13b') =>
  createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null, balanceVersion });
const price = (s: GameState, id: string) => s.valuationHistory.at(-1)![id].price;
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Moves money between two accounts as part of the opening position of a test. */
function endow(s: GameState, from: string, to: string, amount: number): GameState {
  s.accounts[from] -= amount;
  s.accounts[to] += amount;
  s.openingAccounts = { ...s.accounts };
  s.checkpoint = { ...s.accounts };
  return s;
}

/** Plays `weeks` weeks and hands every transaction to `see`. */
function play(s: GameState, weeks: number, see: (s: GameState, week: Transaction[]) => void = () => {}): GameState {
  for (let i = 0; i < weeks; i++) {
    const turn = s.turn;
    s = resolveTurn(s, []);
    see(s, s.ledger.filter((t) => t.turn === turn));
  }
  return s;
}

describe('opening position', () => {
  const s = start();
  const old = start('eco', 'world02');

  it('is the default and leaves WORLD-02 as it was', () => {
    expect(DEFAULT_BALANCE_VERSION).toBe('eco13b');
    expect(getBalance('world02').savings).toBeUndefined();
    expect(old.accounts.savingsFund).toBeUndefined();
    expect(old.shares[FIRM]).toEqual({ marketFund: 100 });
    const { households, marketFund, firms, investors } = getBalance('eco13b').circulation;
    expect([households.rate, marketFund.rate, firms.rate]).toEqual([0, 0, 0]);
    expect(investors).toEqual(getBalance('world02').circulation.investors);
  });

  it('splits shares and cash of the former market fund without creating any', () => {
    const { savingsFund, foreign } = balanceOf(s).savings!.opening;
    for (const id of worldOf(balanceOf(s)).firmIds) {
      expect(s.shares[id]).toEqual({ marketFund: 100 - savingsFund - foreign, savingsFund, external: foreign });
    }
    expect(s.accounts.marketFund + s.accounts.savingsFund).toBe(old.accounts.marketFund);
    expect(totalMoney(s.accounts)).toBe(totalMoney(old.accounts));
    checkInvariants(s);
  });

  it('counts every share once', () => {
    const owners = Object.keys(s.accounts);
    const held = owners.reduce((a, id) => a + balanceSheet(s, id).financial, 0);
    const worth = worldOf(balanceOf(s)).firmIds.reduce((a, id) => a + 100 * price(s, id), 0);
    expect(held).toBe(worth);
    expect(balanceSheet(s, 'households').financial).toBe(0);
    const player = balanceSheet(s, 'player');
    expect(player.equity).toBe(scoreOf(investorWealth(s, 'player')));
  });

  it('leaves a small company within reach of a take-over', () => {
    const rich = endow(start(), 'external', 'player', 200_000_000);
    const bid: Order = { type: 'tender', firmId: FIRM, price: Math.round(price(rich, FIRM) * 1.3), minShares: 51, shares: 60, requireControl: true };
    const after = play(resolveTurn(rich, [bid]), 1);
    expect(after.tenders!.find((t) => t.bidder === 'player')!.status).toBe('completed');
    expect(after.firms[FIRM].controller).toBe('player');
  });
});

describe('forty weeks of the new circulation', () => {
  const weeks: Transaction[][] = [];
  let last: GameState;
  const run = () => (last ??= play(start('flow'), 40, (_s, week) => weeks.push(week)));

  it('keeps the money and the shares, and the ledger explains every balance', () => {
    const s = run();
    checkInvariants(s);
    expect(totalMoney(s.accounts)).toBe(totalMoney(s.openingAccounts));
    expect(replayBalances(s.checkpoint, s.ledger)).toEqual(s.accounts);
  });

  it('takes no surplus from households, institutions or companies', () => {
    const s = run();
    const investors = new Set<string>(worldOf(balanceOf(s)).investorIds);
    expect(weeks.flat().filter((t) => t.reason === 'circulation' && !investors.has(t.from))).toEqual([]);
  });

  it('keeps one charge: on the cash of an investor above the threshold, the player like anyone', () => {
    const rich = endow(endow(start('levy'), 'external', 'player', 200_000_000), 'external', 'voss', 200_000_000);
    const after = resolveTurn(rich, []);
    const paid = (id: string) => after.ledger.find((t) => t.reason === 'circulation' && t.from === id)?.amount;
    expect(paid('player')).toBe(Math.floor((after.accounts.player + paid('player')! - 100_000_000) * 0.05));
    expect(paid('voss')).toBeGreaterThan(0);
    expect(paid('kane')).toBeUndefined();
  });

  it('pays dividends to institutions for exactly the shares they own', () => {
    const first = run() && weeks.flat().filter((t) => t.reason === 'dividend');
    const perShare = new Map<string, number>();
    for (const t of first) {
      const key = `${t.turn}:${t.firmId}`;
      const value = t.amount / t.shares!;
      if (perShare.has(key)) expect(value).toBe(perShare.get(key));
      else perShare.set(key, value);
    }
    expect(first.some((t) => t.to === 'savingsFund')).toBe(true);
    expect(first.some((t) => t.to === 'external')).toBe(true);
  });

  it('gives households income only from the savings fund and never more than it received', () => {
    run();
    const all = weeks.flat();
    const toHomes = all.filter((t) => t.to === 'households' && (t.reason === 'distribution' || t.reason === 'redemption'));
    expect(toHomes.every((t) => t.from === 'savingsFund')).toBe(true);
    expect(all.filter((t) => t.to === 'households' && t.reason === 'dividend')).toEqual([]);
    let received = 0;
    let paid = 0;
    for (const week of weeks) {
      for (const t of week) {
        if (t.to === 'savingsFund' && (t.reason === 'dividend' || t.reason === 'distribution')) received += t.amount;
        // Money for sold shares may hold a gain; counted in full it only raises the ceiling.
        if (t.to === 'savingsFund' && t.reason === 'sharePurchase') received += t.amount;
        if (t.from === 'savingsFund' && t.to === 'households' && t.reason === 'distribution') paid += t.amount;
      }
      expect(paid).toBeLessThanOrEqual(received * balanceOf(last).savings!.payout + 1);
    }
    expect(paid).toBeGreaterThan(0);
    expect(weeks.every((week, i) => (i + 1) % 4 === 0 || !week.some((t) => t.reason === 'distribution'))).toBe(true);
  });

  it('keeps the maker within its shares and its cash', () => {
    const s = run();
    const balance = balanceOf(s);
    let bids = 0;
    for (const id of worldOf(balance).firmIds) {
      const maker = fundQuotes(balance, s, id);
      const savings = savingsQuotes(balance, s, id);
      expect(maker.asks.reduce((a, q) => a + q.shares, 0)).toBeLessThanOrEqual(s.shares[id].marketFund ?? 0);
      expect(savings.asks.reduce((a, q) => a + q.shares, 0)).toBeLessThanOrEqual(s.shares[id].savingsFund ?? 0);
      expect(savings.asks.length === 0 || savings.bids.length === 0).toBe(true);
      bids += maker.bids.reduce((a, q) => a + q.shares * q.price, 0);
    }
    expect(bids).toBeLessThanOrEqual(Math.max(0, s.accounts.marketFund - balance.exchange!.fund.reserve));
  });

  it('records wages, services, capital income and the border in the economy', () => {
    const s = run();
    const week = s.economy!.at(-1)!;
    expect(week.flows.serviceWages).toBeGreaterThan(0);
    expect(s.economy!.some((w) => (w.flows.capitalIncome ?? 0) > 0)).toBe(true);
    expect(week.flows.foreignServices).toBeGreaterThan(0);
    expect(week.cash.savingsFund).toBe(s.accounts.savingsFund);
    expect(s.households!.capital).toBeGreaterThan(0);
  });
});

describe('capital income is realised income', () => {
  it('does not pay out a rise in valuation', () => {
    const s = start();
    for (const value of Object.values(s.valuationHistory[0])) value.price *= 3;
    bookInstitutions(s, s.turn);
    expect(s.institutions!.savingsFund.income).toBe(0);
    distribute(balanceOf(s), s, 4);
    expect(s.ledger.filter((t) => t.reason === 'distribution' && t.to === 'households')).toEqual([]);
  });

  it('books the gain of a sale against the average cost, and losses against later income', () => {
    const s = start();
    const cost = s.institutions!.savingsFund.basis[FIRM];
    const per = cost.cost / cost.shares;
    transfer(s, { turn: 1, from: 'external', to: 'savingsFund', amount: Math.round(per * 10) - 5000, reason: 'sharePurchase', ref: 't', firmId: FIRM, shares: 10 });
    bookInstitutions(s, 1);
    expect(s.institutions!.savingsFund.income).toBe(-5000);
    distribute(balanceOf(s), s, 4);
    expect(s.institutions!.savingsFund.income).toBe(-5000);
    expect(s.institutions!.savingsFund.basis[FIRM].shares).toBe(cost.shares);
  });

  it('pays the chosen share of income and keeps the rest for reinvestment', () => {
    const s = start();
    s.institutions!.savingsFund.income = 1_000_000;
    const before = s.accounts.households;
    distribute(balanceOf(s), s, 4);
    const paid = s.ledger.filter((t) => t.reason === 'distribution' && t.to === 'households').reduce((a, t) => a + t.amount, 0);
    expect(paid).toBeGreaterThanOrEqual(750_000);
    expect(s.institutions!.savingsFund.income).toBe(0);
    expect(s.accounts.households - before).toBeGreaterThanOrEqual(paid);
  });
});

describe('the border', () => {
  it('lets foreigners order only what they can pay for', () => {
    let s = start('poor');
    s = endow(s, 'external', 'households', s.accounts.external - 100_000);
    const after = resolveTurn(s, []);
    const exports = after.ledger.filter((t) => t.from === 'external' && t.reason === 'goods').reduce((a, t) => a + t.amount, 0);
    expect(exports).toBeLessThanOrEqual(100_000);
  });

  it('scales export orders with what foreigners earn and hold, within bounds', () => {
    const s = start();
    const rules = balanceOf(s).foreign!;
    const rich = exportFactor(balanceOf(s), s)!;
    s.accounts.external = 0;
    const broke = exportFactor(balanceOf(s), s)!;
    expect(broke).toBeLessThan(rich);
    expect(broke).toBeGreaterThanOrEqual(rules.bounds[0]);
    expect(rich).toBeLessThanOrEqual(rules.bounds[1]);
  });

  it('sends part of extra household spending abroad, not all of it', () => {
    const s = start();
    // Services paid at home already lift income above the calibrated wages.
    const before = spendingPlan(balanceOf(s), s)!;
    s.households!.capital = Math.round(s.households!.income / 2);
    const plan = spendingPlan(balanceOf(s), s)!;
    expect(plan.ratio).toBeGreaterThan(Math.max(1, before.ratio));
    expect(plan.abroad).toBeGreaterThan(before.abroad);
    expect(plan.ratio).toBeLessThanOrEqual(balanceOf(s).households!.bounds[1]);
    // Nothing extra to spend, nothing bought abroad.
    s.households!.capital = 0;
    s.households!.income = Math.round(s.households!.baseline / 2);
    s.accounts.households = 0;
    expect(spendingPlan(balanceOf(s), s)!.abroad).toBe(0);
  });
});

describe('equal rights of the player and the computer', () => {
  it('check the same order the same way', () => {
    const s = start();
    for (const id of ['player', 'voss']) {
      expect(checkOrders(s, id, [{ type: 'offer', firmId: FIRM, side: 'buy', counterparty: 'savingsFund', shares: 5, price: price(s, FIRM) }]).ok).toBe(true);
    }
  });

  /** Two bids for the same scarce shares: who is served first must not follow from the name. */
  const winners = (balanceVersion: string) => {
    const won = new Set<string>();
    for (let seed = 0; seed < 12 && won.size < 2; seed++) {
      let s = start(`order-${seed}`, balanceVersion);
      endow(s, 'external', 'player', 100_000_000);
      endow(s, 'external', 'brandt', 100_000_000);
      const value = price(s, FIRM);
      const offer = Math.round(value * 1.4);
      for (const bidder of ['brandt', 'player']) {
        transfer(s, { turn: 0, from: bidder, to: 'escrow', amount: 100 * offer, reason: 'escrow', ref: `W0-${bidder}-${FIRM}`, firmId: FIRM });
        (s.tenders ??= []).push({ id: `W0-${bidder}-${FIRM}`, firmId: FIRM, bidder, price: offer, minShares: 1, maxShares: 100, requireControl: false, made: 0, escrow: 100 * offer, status: 'open', responses: [] });
      }
      s = resolveTurn(s, []);
      const first = s.tenders!.filter((t) => t.id.startsWith('W0-')).find((t) => t.responses.some((r) => r.bought > 0));
      if (first) won.add(s.tenders!.find((t) => t.id.startsWith('W0-') && t.responses.some((r) => r.bought >= 20))?.bidder ?? first.bidder);
    }
    return won;
  };

  it('settle competing bids in an order drawn from the seed', () => {
    expect(winners('eco13b').size).toBe(2);
    expect([...winners('world02')]).toEqual(['brandt']);
  });

  it('let the board help any owner with what they have not taken over', () => {
    for (const owner of ['player', 'voss']) {
      let s = start('board');
      const book = s.shares[FIRM];
      for (const [holder, n] of Object.entries(book)) {
        if (holder === 'external') continue;
        book[holder] = 0;
        book[owner] = (book[owner] ?? 0) + n;
        const own = s.institutions![holder as 'marketFund' | 'savingsFund'];
        delete own.basis[FIRM];
      }
      s.firms[FIRM].controller = owner;
      s.firms[FIRM].policy = { ...s.firms[FIRM].policy, maintenance: 'none', delegated: true, manual: {} };
      s.firms[FIRM].condition = 800_000;
      const after = resolveTurn(s, []);
      expect(after.firms[FIRM].reports.at(-1)!.maintenance, owner).toBeGreaterThan(0);
    }
  });
});

describe('growing world on the new circulation', () => {
  it('founds a company, takes up an issue and keeps the books of institutions', () => {
    let s = endow(start('grow'), 'external', 'player', 300_000_000);
    const name = 'Nowy Plon';
    const id = ventureId(s.turn, 'player', 'food', name, 'small', 'standard');
    s = resolveTurn(s, [{ type: 'found', name, sector: 'food', size: 'small', plan: 'standard', shares: 100, minShares: 100, mandate: 'growth', firmId: id }]);
    expect(s.ventures![0].status).toBe('building');
    for (let i = 0; i < 30 && !s.firms[id]; i++) s = resolveTurn(s, []);
    expect(s.firms[id].listed).toBe(false);
    expect(s.institutions!.savingsFund.basis[id]).toBeUndefined();
    for (let i = 0; i < 9; i++) s = resolveTurn(s, []);
    const value = price(s, id);
    s = resolveTurn(s, [{ type: 'offering', firmId: id, newShares: 20, secondaryShares: 20, price: Math.round(value * 0.8), minShares: 1, listing: true }]);
    s = resolveTurn(s, []);
    expect(s.offerings!.find((o) => o.firmId === id)!.status).toBe('completed');
    expect(s.firms[id].listed).toBe(true);
    expect(Object.values(s.shares[id]).reduce((a, n) => a + n, 0)).toBe(120);
    checkInvariants(s);
  });

  it('lets the savings fund negotiate a block from its own shares', () => {
    let s = endow(start('block'), 'external', 'player', 100_000_000);
    const before = s.shares[FIRM].savingsFund;
    s = resolveTurn(s, [{ type: 'offer', firmId: FIRM, side: 'buy', counterparty: 'savingsFund', shares: 10, price: Math.round(price(s, FIRM) * 1.3) }]);
    expect(s.shares[FIRM].player).toBe(10);
    expect(s.shares[FIRM].savingsFund).toBeLessThanOrEqual(before - 10);
  });
});

describe('determinism and saves', () => {
  it('gives the same career for the same seed', () => {
    expect(hashState(play(start('same'), 12))).toBe(hashState(play(start('same'), 12)));
  });

  it('continues a saved career exactly', () => {
    const middle = play(start('saved'), 10);
    const loaded = deserializeSave(serializeSave({ state: copy(middle), pending: [] })).state;
    expect(hashState(play(loaded, 10))).toBe(hashState(play(middle, 10)));
  });

  it('keeps the player books of realised profit consistent with the wealth', () => {
    let s = start('books');
    const value = price(s, FIRM);
    s = resolveTurn(s, [{ type: 'buy', firmId: FIRM, shares: 10, limit: Math.round(value * 1.2) }]);
    const held = s.totals.player.positions[FIRM]!.basis!;
    expect(held.shares).toBe(s.shares[FIRM].player);
    s = resolveTurn(s, [{ type: 'sell', firmId: FIRM, shares: s.shares[FIRM].player, limit: Math.round(price(s, FIRM) * 0.9) }]);
    const positions = Object.values(s.totals.player.positions);
    const dividends = positions.reduce((a, p) => a + p!.dividends, 0);
    const realized = positions.reduce((a, p) => a + (p!.realized ?? 0), 0);
    const cost = positions.reduce((a, p) => a + (p!.basis?.cost ?? 0), 0);
    const sheet = balanceSheet(s, 'player');
    expect(sheet.equity - getBalance('eco13b').accounts.investor).toBe(dividends + realized + sheet.financial - cost);
  });
});
