/** CORP-01: investments, storage, imports and certain block offers. */
import { FIRMS } from '../classic';
import { beforeAll, describe, expect, it } from 'vitest';
import { deriveBalance, type Balance } from '../../src/engine/config/balance';
import { CORP } from '../../src/engine/config/corp';
import { CORP01 } from '../../src/engine/config/corp01';
import { DYNAMICS } from '../../src/engine/config/dynamics';
/** The 12-company career of 0.1.2–0.1.4. */
const CAREER_SCENARIO = 'living-economy';
import { DEFAULT_BALANCE_VERSION, registerBalance } from '../../src/engine/config/versions';
import { analyseProject } from '../../src/engine/corp/analysis';
import { planBoard } from '../../src/engine/corp/board';
import { profile } from '../../src/engine/corp/profile';
import { committedCapex, dueAfter, openProject, quoteProject } from '../../src/engine/corp/projects';
import { investmentCredit, valueFirm } from '../../src/engine/valuation';
import { checkInvariants } from '../../src/engine/invariants';
import { totalMoney, transfer } from '../../src/engine/ledger';
import { checkOrders } from '../../src/engine/orders';
import { toQty } from '../../src/engine/resources';
import { wealthSnapshot } from '../../src/engine/scoring';
import { deserializeSave, hashState, serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { GameState, Order, ProjectType } from '../../src/engine/types';
import { publicView } from '../../src/engine/view';

const flat = { households: 1, external: 1 };
/** No random events, a flat cycle, no autonomous investing unless a test asks for it. */
function variant(version: string, boards: boolean, corp: Partial<typeof CORP> = {}): Balance {
  const balance = deriveBalance(CORP01, version, version, {
    dynamics: { ...DYNAMICS, hazardScale: 0, cycle: { ...DYNAMICS.cycle, jitter: 0, target: { expansion: flat, slowdown: flat, recession: flat, recovery: flat } } },
    corp: { ...CORP, boards: { ...CORP.boards, reviewEvery: boards ? 4 : 1_000_000 }, ...corp },
  });
  registerBalance(balance);
  return balance;
}
const QUIET = variant('corp-test', false);

/** The player owns `shares` of the firms listed, with fresh books. */
function owned(firms: Record<string, number>, balanceVersion = QUIET.version, seed = 'corp'): GameState {
  const s = createGame({ scenarioId: CAREER_SCENARIO, seed, balanceVersion, turns: null });
  for (const [id, shares] of Object.entries(firms)) {
    s.shares[id] = { marketFund: 100 - shares, player: shares };
    if (shares >= 51) s.firms[id].controller = 'player';
  }
  return s;
}
/** Moves cash into or out of a company on the opening books. */
function fund(s: GameState, id: string, amount: number): GameState {
  transfer(s, { turn: 1, from: amount > 0 ? 'external' : id, to: amount > 0 ? id : 'external', amount: Math.abs(amount), reason: 'capex', ref: 'test' });
  s.firms[id].bookEquityBase += amount;
  s.wealthHistory = [wealthSnapshot(s, 0)];
  return s;
}
const run = (s: GameState, weeks: number, first: Order[] = []) => {
  let state = resolveTurn(s, first);
  for (let i = 1; i < weeks; i++) {
    state = resolveTurn(state, []);
    checkInvariants(state);
  }
  return state;
};
const start = (type: ProjectType, firmId = 'nord'): Order => ({ type: 'project', firmId, project: type });
const last = (s: GameState, id: string) => s.firms[id].reports.at(-1)!;
const paid = (s: GameState, id: string) => s.ledger.filter((t) => t.reason === 'capex' && t.from === id && t.ref.startsWith('P')).reduce((a, t) => a + t.amount, 0);

describe('projects', () => {
  const rich = () => fund(owned({ nord: 60 }), 'nord', 80_000_000);
  let done: GameState;
  const mid: GameState[] = [];
  beforeAll(() => {
    let s = resolveTurn(rich(), [start('expansion-s')]);
    mid.push(s);
    while (openProject(s.firms.nord)) mid.push((s = resolveTurn(s, [])));
    done = run(s, 3);
  });

  it('is the default career', () => {
    expect(DEFAULT_BALANCE_VERSION).toBe('world01');
  });

  it('pays in stages, books the work as an asset and adds capacity only on completion', () => {
    const first = mid[0].firms.nord;
    const project = first.corp!.projects[0];
    expect(project.status).toBe('active');
    expect(project.paid).toBe(dueAfter(QUIET, project, 0));
    expect(first.corp!.inProgress).toBe(project.paid);
    for (const s of mid.slice(0, -1)) expect(profile(QUIET, s.firms.nord).units).toBe(75);
    const finished = done.firms.nord.corp!.projects[0];
    expect(finished.status).toBe('completed');
    expect(finished.paid).toBe(finished.cost);
    expect(paid(done, 'nord')).toBe(finished.cost);
    expect(done.firms.nord.corp!.inProgress).toBe(0);
    expect(profile(QUIET, done.firms.nord).units).toBeCloseTo(82.5, 6);
    expect(profile(QUIET, done.firms.nord).fixedCost).toBeGreaterThan(profile(QUIET, 'nord').fixedCost);
    expect(last(done, 'nord').capacity).toBeGreaterThan(toQty(80));
    expect(mid.length - 1).toBe(QUIET.corp!.projects['expansion-s'].weeks);
  });

  it('is capital spending, not an operating cost, and keeps money and equity consistent', () => {
    const report = last(mid[1], 'nord');
    expect(report.capex).toBeGreaterThan(0);
    expect(report.netIncome).toBe(report.ebitda - report.depreciation - report.levy - (report.repairs ?? 0));
    expect(totalMoney(done.accounts)).toBe(totalMoney(done.openingAccounts));
  });

  it('never pays an instalment out of next week\'s running costs', () => {
    let s = createGame({ scenarioId: CAREER_SCENARIO, seed: 'arrears', turns: null, balanceVersion: QUIET.version });
    s.shares.terra = { marketFund: 40, player: 60 };
    s.firms.terra.controller = 'player';
    s = resolveTurn(fund(s, 'terra', -(s.accounts.terra - 3_000_000)), [start('automation', 'terra')]);
    for (let i = 0; i < 30; i++) {
      s = resolveTurn(s, []);
      expect(s.firms.terra.arrears).toBe(0);
    }
  });

  it('keeps committed money out of dividends', () => {
    const s = resolveTurn(rich(), [{ type: 'policy', firmId: 'nord', dividend: 'maximize', outputLimitPct: 100, maintenance: 'standard' }, start('expansion-m')]);
    expect(s.accounts.nord).toBeGreaterThanOrEqual(committedCapex(s.firms.nord));
  });

  it('waits for money instead of finishing unpaid, then resumes', () => {
    const s = owned({ nord: 60 });
    const quote = quoteProject(QUIET, s.firms.nord, 'expansion-l') as { cost: number };
    expect(quote.cost).toBeGreaterThan(s.accounts.nord);
    let poor = resolveTurn(fund(s, 'nord', -(s.accounts.nord - 500_000)), [start('expansion-l')]);
    let paused = openProject(poor.firms.nord)?.status === 'paused';
    for (let i = 0; i < 30; i++) {
      poor = resolveTurn(poor, []);
      checkInvariants(poor);
      paused ||= openProject(poor.firms.nord)?.status === 'paused';
    }
    expect(paused).toBe(true);
    const p = poor.firms.nord.corp!.projects[0];
    expect(p.paid).toBeLessThanOrEqual(p.cost);
    if (p.status !== 'completed') expect(profile(QUIET, poor.firms.nord).units).toBe(75);
    const helped = run(fundLater(poor, 'nord', 60_000_000), 20);
    expect(helped.firms.nord.corp!.projects[0].status).toBe('completed');
  }, 60_000);

  it('can be held, resumed and cancelled; cancelling writes the money off', () => {
    let s = resolveTurn(rich(), [start('expansion-m')]);
    const id = openProject(s.firms.nord)!.id;
    s = resolveTurn(s, [{ type: 'project-control', firmId: 'nord', projectId: id, action: 'pause' }]);
    const held = openProject(s.firms.nord)!;
    expect(held.status).toBe('paused');
    const before = held.paid;
    s = resolveTurn(s, []);
    expect(openProject(s.firms.nord)!.paid).toBe(before);
    s = resolveTurn(s, [{ type: 'project-control', firmId: 'nord', projectId: id, action: 'resume' }]);
    expect(openProject(s.firms.nord)!.paid).toBeGreaterThan(before);
    const spent = openProject(s.firms.nord)!.paid;
    const cash = s.accounts.nord;
    s = resolveTurn(s, [{ type: 'project-control', firmId: 'nord', projectId: id, action: 'cancel' }]);
    expect(openProject(s.firms.nord)).toBeUndefined();
    expect(last(s, 'nord').impairment).toBe(spent);
    expect(s.firms.nord.corp!.inProgress).toBe(0);
    // Nothing comes back from the contractor.
    expect(s.ledger.some((t) => t.to === 'nord' && t.reason === 'capex' && t.ref.startsWith('P'))).toBe(false);
    expect(s.accounts.nord).toBeLessThan(cash + 10_000_000);
    checkInvariants(s);
  });

  it('survives a change of owner', () => {
    const s = resolveTurn(rich(), [start('expansion-m'), { type: 'offer', firmId: 'nord', side: 'sell', counterparty: 'kane', shares: 15, price: Math.round(rich().valuationHistory[0].nord.price * 0.5) }]);
    const after = run(s, 4);
    expect(after.shares.nord.player ?? 0).toBeLessThan(51);
    // The order was cancelled with the loss of control, or the project stayed with the company.
    const wasStarted = s.firms.nord.corp!.projects.length > 0;
    if (wasStarted) expect(after.firms.nord.corp!.projects[0].paid).toBeGreaterThan(0);
    else expect(s.decisions.find((d) => d.order.type === 'project')!.cancelled).toBeTruthy();
  });

  it('needs control and one project at a time', () => {
    const s = owned({ nord: 60 });
    expect(checkOrders(s, 'kane', [start('expansion-s')]).ok).toBe(false);
    const running = resolveTurn(rich(), [start('expansion-s')]);
    expect(checkOrders(running, 'player', [start('automation')]).ok).toBe(false);
    expect(checkOrders(s, 'player', [start('efficiency')]).ok).toBe(false);
  });
});

/** Adds money to a company in the middle of a game. */
function fundLater(s: GameState, id: string, amount: number): GameState {
  const copy = JSON.parse(JSON.stringify(s)) as GameState;
  copy.accounts[id] += amount;
  copy.accounts.external -= amount;
  copy.checkpoint[id] += amount;
  copy.checkpoint.external -= amount;
  copy.openingAccounts = { ...copy.openingAccounts, [id]: copy.openingAccounts[id], external: copy.openingAccounts.external };
  const reports = copy.firms[id].reports;
  copy.firms[id].bookEquityBase += amount;
  for (const r of reports) r.bookEquity += amount;
  return copy;
}

describe('modernisation', () => {
  const finish = (type: ProjectType, id: string) => {
    let s = resolveTurn(fund(owned({ [id]: 60 }), id, 80_000_000), [start(type, id)]);
    while (openProject(s.firms[id])) s = resolveTurn(s, []);
    return run(s, 2);
  };
  const calm = (id: string, weeks: number) => run(fund(owned({ [id]: 60 }), id, 80_000_000), weeks);

  it('automation cuts the wage bill per unit, with diminishing steps and a floor', () => {
    const s = finish('automation', 'nord');
    const base = calm('nord', s.turn - 1);
    const perUnit = (g: GameState) => last(g, 'nord').wages / last(g, 'nord').sold;
    expect(perUnit(s)).toBeLessThan(perUnit(base) * 0.93);
    const all = { ...s.firms.nord.corp!, automation: 3 };
    expect(profile(QUIET, { id: 'nord', corp: all }).wage).toBeGreaterThan(profile(QUIET, 'nord').wage * 0.75);
    expect(quoteProject(QUIET, { id: 'nord', condition: 1_000_000, corp: { ...all, projects: [] } }, 'automation')).toHaveProperty('reason');
  });

  it('efficiency changes the recipe the plant really uses', () => {
    const s = finish('efficiency', 'atlas');
    expect(profile(QUIET, s.firms.atlas).recipe.ore).toBeLessThan(1000);
    const r = last(s, 'atlas');
    const used = (r.inputCost + 0) / Math.max(1, r.revenue);
    const base = calm('atlas', s.turn - 1);
    expect(used).toBeLessThan(last(base, 'atlas').inputCost / last(base, 'atlas').revenue);
  });

  it('an overhaul restores condition, limits output while working and keeps repair bills', () => {
    const s = owned({ nord: 60 });
    fund(s, 'nord', 80_000_000);
    s.firms.nord.condition = 750_000;
    const during = resolveTurn(s, [start('overhaul')]);
    expect(last(during, 'nord').capacity).toBeLessThan(toQty(75 * 0.7));
    let done = during;
    while (openProject(done.firms.nord)) done = resolveTurn(done, []);
    expect(done.firms.nord.condition).toBeGreaterThan(980_000);
  });

  it('storage is bought, paid for and used, within the warehouse', () => {
    const s = fund(owned({ atlas: 60 }), 'atlas', 40_000_000);
    const stocked = run(s, 6, [{ type: 'policy', firmId: 'atlas', dividend: 'standard', outputLimitPct: 100, maintenance: 'standard', stockWeeks: 1 }]);
    const ore = stocked.firms.atlas.inventory.ore!;
    expect(ore.qty).toBeGreaterThan(0);
    expect(ore.qty).toBeLessThanOrEqual(toQty(17 * profile(QUIET, 'atlas').storageWeeks));
    expect(ore.cost).toBeGreaterThan(0);
    expect(stocked.ledger.some((t) => t.reason === 'storage' && t.from === 'atlas')).toBe(true);
    expect(checkOrders(s, 'player', [{ type: 'policy', firmId: 'atlas', dividend: 'standard', outputLimitPct: 100, maintenance: 'standard', stockWeeks: 9 }]).ok).toBe(false);
  });
});

describe('valuation', () => {
  it('does not create value out of spending', () => {
    const s = fund(owned({ nord: 60 }), 'nord', 80_000_000);
    const with_ = resolveTurn(s, [start('expansion-l')]);
    const without = resolveTurn(s, []);
    // What belongs to shareholders: the company plus what it has paid them.
    const value = (g: GameState) => g.valuationHistory.at(-1)!.nord.equity + last(g, 'nord').dividends;
    expect(value(with_)).toBeLessThan(value(without));
    const credit = investmentCredit(QUIET, with_.firms.nord, with_.turn - 1);
    expect(credit).toBe(Math.round(with_.firms.nord.corp!.inProgress * 0.5));
    const firm = with_.firms.nord;
    const recomputed = valueFirm(QUIET, { ...firm, corp: { ...firm.corp!, projects: [] } }, with_.accounts.nord);
    expect(with_.valuationHistory.at(-1)!.nord.equity - recomputed.equity).toBeLessThanOrEqual(credit);
  });

  it('analyses a project honestly: expansion without demand does not pay', () => {
    const s = run(owned({ metro: 60 }), 8);
    const analysis = analyseProject(publicView(s), 'metro', 'expansion-l');
    if ('reason' in analysis) throw new Error(analysis.reason);
    expect(analysis.scenarios).toHaveLength(3);
    expect(analysis.scenarios[0].payback === undefined || analysis.scenarios[0].payback > 60).toBe(true);
    expect(analysis.payments.reduce((a, p) => a + p.amount, 0)).toBe(analysis.cost);
    expect(hashState(s)).toBe(hashState(JSON.parse(JSON.stringify(s))));
  });
});

describe('imports', () => {
  /** The player owns both mines and halves their output. */
  const squeeze = (balanceVersion: string) => {
    const s = owned({ titan: 60, terra: 60 }, balanceVersion);
    return run(s, 6, ['titan', 'terra'].map((firmId): Order => ({ type: 'policy', firmId, dividend: 'standard', outputLimitPct: 50, maintenance: 'standard' })));
  };
  const closed = variant('corp-test-no-imports', false, { imports: {} });

  it('supply buyers from abroad, limited, paid for and never counted as domestic output', () => {
    const s = squeeze(QUIET.version);
    const ore = s.sectorReports.at(-1)!.ore;
    expect(ore.imported).toBeGreaterThan(0);
    expect(ore.imported).toBeLessThanOrEqual(toQty(QUIET.corp!.imports.ore!.units));
    expect(ore.delivered).toBeLessThanOrEqual(ore.offered);
    expect(ore.produced).toBeLessThanOrEqual(toQty((20 + 14) * 0.5));
    const flows = s.ledger.filter((t) => t.reason === 'goods' && t.to === 'external' && t.sector === 'ore');
    expect(flows.length).toBeGreaterThan(0);
    expect(flows.every((t) => ['atlas', 'nova'].includes(t.from))).toBe(true);
    expect(totalMoney(s.accounts)).toBe(totalMoney(s.openingAccounts));
  });

  it('weaken the monopoly: lower ore prices and more steel than without them', () => {
    const open = squeeze(QUIET.version);
    const shut = squeeze(closed.version);
    expect(open.prices.ore).toBeLessThan(shut.prices.ore);
    expect(last(open, 'atlas').output).toBeGreaterThan(last(shut, 'atlas').output);
    expect(last(open, 'titan').revenue).toBeLessThan(last(shut, 'titan').revenue);
  });
});

describe('boards and rivals', () => {
  it('never start an expansion only because there is cash', () => {
    const s = run(fund(owned({}), 'greenfield', 200_000_000), 10);
    const plan = planBoard(QUIET, publicView(s), 'greenfield', 'growth');
    expect(plan.start?.type.startsWith('expansion')).not.toBe(true);
  });

  it('invest on their own and keep the books right over years', () => {
    let s = createGame({ scenarioId: CAREER_SCENARIO, seed: 'boards', turns: null, balanceVersion: CORP01.version });
    for (let i = 0; i < 156; i++) s = resolveTurn(s, []);
    checkInvariants(s);
    expect(FIRMS.reduce((a, f) => a + s.firms[f.id].corp!.capex, 0)).toBeGreaterThan(0);
    expect(s.ledger.every((t) => t.amount > 0)).toBe(true);
    expect(serializeSave({ state: s, pending: [] }).length).toBeLessThan(2_800_000);
    const loaded = deserializeSave(serializeSave({ state: s, pending: [] })).state;
    expect(hashState(resolveTurn(loaded, []))).toBe(hashState(resolveTurn(s, [])));
    let again = createGame({ scenarioId: CAREER_SCENARIO, seed: 'boards', turns: null, balanceVersion: CORP01.version });
    for (let i = 0; i < 156; i++) again = resolveTurn(again, []);
    expect(hashState(again)).toBe(hashState(s));
    for (const f of FIRMS) expect(profile(CORP01, s.firms[f.id]).units).toBeLessThanOrEqual(FIRMS.find((f) => f.id === f.id)!.capacity * 2);
  }, 120_000);
});

describe('block offers', () => {
  const books = () => {
    const s = createGame({ scenarioId: CAREER_SCENARIO, seed: 'certain', turns: null, balanceVersion: CORP01.version });
    s.shares.terra = { marketFund: 0, player: 20, voss: 80 };
    s.accounts.external -= 40_000_000;
    s.accounts.player += 40_000_000;
    s.openingAccounts = { ...s.accounts };
    s.checkpoint = { ...s.accounts };
    return s;
  };

  it('negotiate with the fund within what it holds and wants', () => {
    const s = createGame({ scenarioId: CAREER_SCENARIO, seed: 'fund', turns: null, balanceVersion: CORP01.version });
    const value = s.valuationHistory[0].terra.price;
    s.accounts.external -= 40_000_000;
    s.accounts.player += 40_000_000;
    s.openingAccounts = { ...s.accounts };
    s.checkpoint = { ...s.accounts };
    const offer: Order = { type: 'offer', firmId: 'terra', side: 'buy', counterparty: 'marketFund', shares: 60, price: Math.round(value * 1.3) };
    const next = resolveTurn(s, [offer]);
    expect(next.decisions.find((d) => d.investorId === 'player')!.status).toBe('accepted');
    expect(next.shares.terra.player).toBe(60);
    checkInvariants(next);
    const cheap = resolveTurn(s, [{ ...offer, price: Math.round(value * 0.5) }]);
    expect(cheap.decisions.find((d) => d.investorId === 'player')!.status).toBe('rejected');
  });

  it('are carried out once accepted, whatever the seller wanted on the auction', () => {
    const s = books();
    const next = resolveTurn(s, [{ type: 'offer', firmId: 'terra', side: 'buy', counterparty: 'voss', shares: 40, price: Math.round(s.valuationHistory[0].terra.price * 2) }]);
    expect(next.decisions.find((d) => d.investorId === 'player')!.status).toBe('accepted');
    expect(next.shares.terra.player).toBe(60);
    for (const t of next.market!.trades) expect(t.buyer).not.toBe(t.seller);
    checkInvariants(next);
  });

  it('rivals also offer packages for sale', () => {
    let s = createGame({ scenarioId: CAREER_SCENARIO, seed: 'sellers', turns: null, balanceVersion: CORP01.version });
    let sales = 0;
    for (let i = 0; i < 104; i++) {
      s = resolveTurn(s, []);
      sales += s.decisions.filter((d) => d.turn === s.turn - 1 && d.order.type === 'offer' && d.order.side === 'sell').length;
    }
    expect(sales).toBeGreaterThan(0);
  }, 60_000);
});
