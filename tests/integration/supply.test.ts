/** ECO-13A: investment orders, deliveries, budgets, books and compatibility. */
import { describe, expect, it } from 'vitest';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { DEFAULT_BALANCE_VERSION, getBalance, worldFor } from '../../src/engine/config/versions';
import { ECO13 } from '../../src/engine/config/eco13';
import { EQUIPMENT } from '../../src/engine/config/investment';
import { WORLD01 } from '../../src/engine/config/world01';
import { bookEquity } from '../../src/engine/companies';
import { committedCapex, openProject } from '../../src/engine/corp/projects';
import { dueNow, progressOf, projectRecipe } from '../../src/engine/corp/supply';
import { checkInvariants } from '../../src/engine/invariants';
import { totalMoney, transfer } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { solveProduction } from '../../src/engine/production';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { buildSnapshot } from '../../src/engine/snapshot';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { GameState, InvestmentRequest, Order, Project } from '../../src/engine/types';

const world = worldFor('eco13');
const FIRM = 'terra';

/** A career where the player owns a company that has plenty of cash. */
function owned(seed = 'supply', cash = 150_000_000): GameState {
  const s = createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null, balanceVersion: 'world02' });
  s.shares[FIRM] = { player: 100 };
  s.firms[FIRM].controller = 'player';
  transfer(s, { turn: 0, from: 'external', to: FIRM, amount: cash, reason: 'capex', ref: 'test' });
  s.openingAccounts = { ...s.accounts };
  s.checkpoint = { ...s.accounts };
  s.ledger = [];
  s.firms[FIRM].bookEquityBase += cash;
  for (const r of s.firms[FIRM].reports) r.bookEquity += cash;
  return s;
}
const start: Order = { type: 'project', firmId: FIRM, project: 'automation' };
const project = (s: GameState): Project => s.firms[FIRM].corp!.projects.at(-1)!;
const run = (s: GameState, weeks: number, orders: Order[] = []) => {
  for (let i = 0; i < weeks; i++) s = resolveTurn(s, i === 0 ? orders : []);
  return s;
};

describe('investment orders', () => {
  it('are the default and leave published balances untouched', () => {
    expect(DEFAULT_BALANCE_VERSION).toBe('eco13b');
    expect(getBalance('world01').investment).toBeUndefined();
    expect(WORLD01.corp!.boards.busy).not.toBe(ECO13.corp!.boards.busy);
    for (const id of ['nord', 'metro', 'quantum']) {
      for (const type of ['expansion-s', 'expansion-l', 'automation', 'overhaul', 'warehouse'] as const) {
        expect(Object.values(projectRecipe(ECO13, id, type)).reduce<number>((a, b) => a + (b ?? 0), 0)).toBe(1000);
      }
    }
  });

  it('are placed with a project but deliver only from the next week, paid on delivery', () => {
    let s = resolveTurn(owned(), [start]);
    let p = project(s);
    expect(p.orders!.map((o) => o.supplier).sort()).toEqual(['construction', 'electronics', EQUIPMENT, 'steel'].sort());
    expect(p.paid).toBe(0);
    expect(p.budget).toBeGreaterThan(p.cost);
    expect(committedCapex(s.firms[FIRM])).toBeGreaterThan(0);
    const required = p.orders!.map((o) => o.required);
    s = resolveTurn(s, []);
    p = project(s);
    expect(p.paid).toBeGreaterThan(0);
    expect(p.paid).toBeLessThan(p.cost / 2);
    // Requirements are fixed at the start.
    expect(p.orders!.map((o) => o.required)).toEqual(required);
    const paid = s.ledger.filter((t) => t.reason === 'capex' && t.from === FIRM);
    expect(paid.reduce((a, t) => a + t.amount, 0)).toBe(p.paid);
    const domestic = paid.filter((t) => t.to !== 'external');
    expect(domestic.length).toBeGreaterThan(0);
    for (const t of domestic) expect(world.firm(t.to).sector).toBe(t.sector);
  });

  it('become revenue and output of real producers, and construction in progress of the buyer', () => {
    const s = run(owned(), 2, [start]);
    const week = s.turn - 1;
    const report = s.firms[FIRM].reports.at(-1)!;
    expect(report.capex).toBe(project(s).paid);
    expect(report.inProgress).toBe(project(s).paid);
    // Capitalised, not an operating cost; the invariants hold the equity identity.
    expect(report.bookEquity).toBe(bookEquity(s.firms[FIRM], s.accounts[FIRM]));
    for (const sector of ['construction', 'steel', 'electronics'] as const) {
      const flow = s.sectorReports.at(-1)![sector];
      expect(flow.invest!.delivered).toBeGreaterThan(0);
      expect(flow.delivered).toBeLessThanOrEqual(flow.offered);
      expect(flow.delivered + (flow.imported ?? 0)).toBeLessThanOrEqual(flow.desired);
      const sales = s.ledger.filter((t) => t.turn === week && t.sector === sector && t.to !== 'external' && (t.reason === 'goods' || t.reason === 'capex'));
      const sold = sales.reduce((a, t) => a + t.qty!, 0);
      expect(sold).toBe(flow.delivered);
      const revenue = world.firms.filter((f) => f.sector === sector).reduce((a, f) => a + s.firms[f.id].reports.at(-1)!.revenue, 0);
      expect(revenue).toBe(sales.reduce((a, t) => a + t.amount, 0));
    }
    expect(totalMoney(s.accounts)).toBe(totalMoney(s.openingAccounts));
    checkInvariants(s);
  });

  it('finish only after all deliveries and the time, then change the company', () => {
    let s = resolveTurn(owned(), [start]);
    let weeks = 1;
    while (project(s).status !== 'completed' && weeks < 60) {
      const p = project(s);
      expect(s.firms[FIRM].corp!.automation).toBe(0);
      expect(progressOf(p).goods).toBeLessThanOrEqual(1);
      s = resolveTurn(s, []);
      weeks++;
    }
    const p = project(s);
    expect(p.status).toBe('completed');
    expect(weeks).toBeGreaterThanOrEqual(p.weeks);
    expect(progressOf(p).goods).toBeGreaterThan(0.99);
    expect(s.firms[FIRM].corp!.automation).toBe(1);
    expect(s.firms[FIRM].corp!.inProgress).toBe(0);
    checkInvariants(s);
  }, 60_000);

  it('never ask for the whole backlog at once and do not count it again', () => {
    const p = project(resolveTurn(owned(), [start]));
    const order = p.orders![0];
    const tranche = Math.ceil(order.required / (p.weeks - 1));
    const late = dueNow(ECO13, { ...p, progress: p.weeks }, order);
    expect(late.late).toBe(true);
    expect(late.qty).toBeLessThanOrEqual(Math.ceil(tranche * 1.5));
    expect(dueNow(ECO13, p, { ...order, delivered: order.required }).qty).toBe(0);
  });

  it('wait when suppliers cannot deliver, while household essentials come first', () => {
    const s = resolveTurn(owned(), [start]);
    const capacity = Object.fromEntries(world.firms.map((f) => [f.id, f.sector === 'construction' ? 0 : 1_000_000]));
    const requests: InvestmentRequest[] = [{ order: 'x', buyer: FIRM, supplier: 'construction', qty: 5_000_000, late: false, maxPrice: 1e9 }];
    const solve = (investment?: InvestmentRequest[]) =>
      solveProduction(buildSnapshot({
        balance: ECO13, firms: Object.values(s.firms), accounts: s.accounts, prices: s.prices, capacity,
        demand: { households: { energy: 400_000_000 }, external: {} }, storageEnabled: true,
        ...(investment ? { investment: { requests: investment, budgets: { [FIRM]: 100_000_000 } } } : {}),
      }));
    const blocked = solve(requests);
    expect(blocked.flows.filter((f) => f.order === 'x' && f.seller !== 'external')).toEqual([]);
    const household = (sol: ReturnType<typeof solve>) => sol.flows.filter((f) => f.buyer === 'households').reduce((a, f) => a + f.qty, 0);
    expect(household(blocked)).toBe(household(solve()));
    // Late orders buy a limited amount abroad.
    const abroad = solve([{ ...requests[0], late: true, qty: 50_000_000 }]).flows.filter((f) => f.order === 'x');
    expect(abroad.every((f) => f.seller === 'external')).toBe(true);
    expect(abroad.reduce((a, f) => a + f.qty, 0)).toBeLessThanOrEqual(ECO13.investment!.imports.construction!.units * 1_000_000);
    expect(abroad.reduce((a, f) => a + f.amount, 0)).toBeLessThanOrEqual(100_000_000);
  });

  it('stop at the approved budget until the owner raises it', () => {
    let s = resolveTurn(owned(), [start]);
    const p = project(s);
    p.budget = Math.round(p.cost * 0.2);
    s = run(s, 6);
    const stopped = project(s);
    expect(stopped.paid).toBeLessThanOrEqual(stopped.budget!);
    expect(stopped.delay).toBe('budget');
    const raise: Order = { type: 'project-control', firmId: FIRM, projectId: stopped.id, action: 'raise' };
    expect(checkOrders(s, 'player', [raise]).ok).toBe(true);
    const after = project(run(s, 2, [raise]));
    expect(after.budget).toBeGreaterThan(stopped.budget!);
    expect(after.paid).toBeGreaterThan(stopped.paid);
  });

  it('never leave a company without the cash for a week of work', () => {
    const s = run(owned('poor', 100), 8, [start]);
    for (const id of world.firmIds) expect(s.accounts[id]).toBeGreaterThanOrEqual(0);
    expect(s.firms[FIRM].arrears).toBe(0);
    checkInvariants(s);
  });

  it('write off a cancelled project but return part of stored materials', () => {
    let s = run(owned(), 4, [start]);
    const p = project(s);
    const paid = p.paid;
    s = resolveTurn(s, [{ type: 'project-control', firmId: FIRM, projectId: p.id, action: 'cancel' }]);
    const report = s.firms[FIRM].reports.at(-1)!;
    expect(project(s).status).toBe('cancelled');
    expect(report.impairment).toBeGreaterThan(0);
    expect(report.impairment).toBeLessThanOrEqual(paid);
    expect(s.firms[FIRM].corp!.inProgress).toBe(0);
    checkInvariants(s);
  });

  it('stay with the company when it changes hands, and survive saving', () => {
    let s = run(owned(), 3, [start]);
    s.shares[FIRM] = { voss: 100 };
    const text = serializeSave({ state: s, pending: [] });
    const loaded = deserializeSave(text).state;
    expect(openProject(loaded.firms[FIRM])!.orders).toEqual(openProject(s.firms[FIRM])!.orders);
    const next = resolveTurn(loaded, []);
    expect(next.firms[FIRM].controller).toBe('voss');
    expect(project(next).paid).toBeGreaterThan(project(s).paid);
    expect(hashState(next)).toBe(hashState(resolveTurn(s, [])));
  });

  it('keep an economy record and a living economy over a year', () => {
    let s = createGame({ scenarioId: CAREER_SCENARIO, seed: 'year', turns: null, balanceVersion: 'world02' });
    s = run(s, 30);
    const week = s.economy!.at(-1)!;
    expect(s.economy).toHaveLength(30);
    expect(week.flows.capexDomestic).toBeGreaterThan(0);
    expect(week.realConsumption).toBeGreaterThan(0);
    expect(week.priceIndex).toBeGreaterThan(0.5);
    expect(totalMoney(s.accounts)).toBe(totalMoney(s.openingAccounts));
    checkInvariants(s);
  }, 90_000);
});
