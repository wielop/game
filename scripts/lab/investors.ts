/**
 * ECO-13B: one career with a player automaton; where every investor's wealth came
 * from, and whether being the player or a computer makes a difference.
 *
 *   npx tsx scripts/lab/investors.ts <variant> <weeks> <seed> <strategy> [out.json]
 *
 * Strategies of the player:
 *   none                  holds cash
 *   rival:<id>            the very decision function and parameters of that competitor
 *   mirror:<id>:<twin>    as `rival`, and the seat <twin> plays the same character too: three identical investors
 *   passive               spreads cash over the best earners and reinvests dividends
 *   accumulate            builds stakes on the exchange, then bids for the rest while the price is justified
 *   turnaround            bids only up to a justified price, modernises, sells after the improvement
 *   found                 founds companies with partners and takes them public
 *   lever                 (FIN-01) borrows all a bank gives against its shares every quarter and buys more
 *   debtbid               (FIN-01) as `accumulate`, borrowing against shares when cash limits a bid
 *   builder               (FIN-01) as `found`, borrowing for the building site and its own account
 *   lender                (FIN-01) passive portfolio, term savings and loans to applicants at a premium
 */
import { writeFileSync } from 'node:fs';
import { decide } from '../../src/engine/ai/decide';
import { PERSONALITIES } from '../../src/engine/ai/personalities';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { estimateProject } from '../../src/engine/corp/board';
import { openProject } from '../../src/engine/corp/projects';
import { holding } from '../../src/engine/exchange';
import { institutionalBid } from '../../src/engine/institutions';
import { BANKS } from '../../src/engine/config/finance';
import { debtOf, pledged } from '../../src/engine/finance/books';
import { assessCredit, bestBank, depositRate, depositRoom, mostCredit } from '../../src/engine/finance/credit';
import { checkOrders } from '../../src/engine/orders';
import { controlNeeded, sharesOf } from '../../src/engine/shares';
import { ranking, scoreOf } from '../../src/engine/scoring';
import { createGame, judgementSeed, resolveTurn } from '../../src/engine/turn';
import type { AiMemory, GameState, Order, ProjectType } from '../../src/engine/types';
import { activeVentures, planVenture, ventureId } from '../../src/engine/ventures';
import { publicView } from '../../src/engine/view';
import { variant } from './variants';

const [name = 'eco13b', weeksArg = '52', seed = '1', strategy = 'passive', out] = process.argv.slice(2);
const weeks = Number(weeksArg);
const version = variant(name);
const [kind, rival, twin] = strategy.split(':');
if (kind === 'rival' || kind === 'mirror') {
  PERSONALITIES.player = { ...PERSONALITIES[rival], like: rival };
  if (kind === 'mirror') PERSONALITIES[twin] = { ...PERSONALITIES[rival], like: rival };
}

let s: GameState = createGame({ scenarioId: CAREER_SCENARIO, seed: `inv-${seed}`, balanceVersion: version, turns: null });
const start = s.accounts.player;
let memory: AiMemory | undefined;
const bought: Record<string, number> = {};

const values = () => s.valuationHistory.at(-1)!;
const yieldOf = (id: string) => values()[id].normalizedEbitda / Math.max(1, values()[id].equity);
const byYield = () => worldOf(balanceOf(s)).firmIds.filter((id) => s.firms[id].listed !== false && values()[id].price > 0).sort((a, b) => yieldOf(b) - yieldOf(a));
const PROJECTS: ProjectType[] = ['automation', 'efficiency', 'expansion-s', 'expansion-m', 'overhaul'];
/** The best project of a company by the board's public estimate: weekly benefit and cost. */
const bestProject = (id: string) => {
  const view = publicView(s);
  return PROJECTS.flatMap((type) => {
    const e = estimateProject(balanceOf(s), view, id, type);
    return 'reason' in e || !e.payback || e.payback > 70 ? [] : [e];
  }).sort((a, b) => a.payback! - b.payback!)[0];
};
/**
 * The most worth paying above the valuation: half a year of what the best project
 * would add, between nothing and a quarter, plus a little for the control itself.
 */
const justified = (id: string) => {
  const best = bestProject(id);
  const gain = best ? (26 * best.benefit) / Math.max(1, values()[id].equity) : 0;
  return 0.04 + Math.min(0.2, Math.max(0, gain)) + Math.max(0, Math.min(0.05, 2 * (yieldOf(id) - 0.02)));
};

/** Borrows what a bank gives against every free share, up to `limit`. */
function borrowAgainstShares(add: (o: Order) => boolean, limit: number): void {
  const balance = balanceOf(s);
  if (!balance.finance || s.finance!.loans.some((l) => l.borrower === 'player' && (l.status === 'late' || l.status === 'defaulted'))) return;
  const collateral = worldOf(balance).firmIds.flatMap((firmId) => {
    const shares = holding(s, firmId, 'player') - pledged(s, 'player', firmId);
    return shares > 0 && s.firms[firmId].listed !== false ? [{ owner: 'player', firmId, shares }] : [];
  });
  if (!collateral.length) return;
  const request = { borrower: 'player', amount: Math.round(limit), term: 104, purpose: 'shares' as const, collateral };
  const best = mostCredit(balance, publicView(s), request);
  if (best && best.amount >= 1_000_000) add({ type: 'borrow', firmId: collateral[0].firmId, lender: best.bank, ...request, amount: Math.min(Math.round(limit), best.amount) });
}

function orders(): Order[] {
  if (kind === 'none') return [];
  if (kind === 'rival' || kind === 'mirror') {
    const result = decide(publicView(s), 'player', memory, judgementSeed(s.seed, 'player'));
    memory = result.memory;
    return result.decisions.map((d) => d.order);
  }
  const balance = balanceOf(s);
  const list: Order[] = [];
  const add = (order: Order) => {
    if (!checkOrders(s, 'player', [...list, order]).ok) return false;
    list.push(order);
    return true;
  };
  const cash = s.accounts.player;
  const firms = worldOf(balance).firmIds;
  const mine = firms.filter((f) => s.firms[f].controller === 'player');
  const spread = (share: number, count: number) => {
    let left = cash * share;
    for (const f of byYield().slice(0, count)) {
      const limit = Math.round(values()[f].price * 1.08);
      const n = Math.min(8, Math.floor(Math.min(left, cash / 6) / limit));
      if (n > 0 && add({ type: 'buy', firmId: f, shares: n, limit })) left -= n * limit;
    }
  };
  if (kind === 'passive' || kind === 'lever' || kind === 'lender') {
    if (kind === 'lever' && s.turn % 13 === 3) borrowAgainstShares(add, 1_000_000_000);
    if (kind === 'lender' && balance.finance) {
      const view = publicView(s);
      for (const a of s.finance!.applications) {
        if (a.status !== 'open' || a.made >= s.turn) continue;
        const d = assessCredit(balance, view, { borrower: a.borrower, amount: a.amount, term: a.term, purpose: a.purpose, collateral: a.collateral }, 'player');
        if (d.approved && a.maxRate >= d.rate) add({ type: 'lend', firmId: s.firms[a.borrower] ? a.borrower : a.collateral[0]?.firmId ?? '', applicationId: a.id, amount: Math.min(a.amount, Math.floor(s.accounts.player / 3)), rate: Math.min(a.maxRate, d.rate + 0.02) });
      }
      if (s.turn % 4 === 0 && s.accounts.player > 3_000_000) {
        const bank = [...BANKS].sort((a, b) => depositRate(balance, view, b, 26) - depositRate(balance, view, a, 26))[0];
        add({ type: 'deposit', firmId: '', bank, amount: Math.min(Math.floor(s.accounts.player / 2), depositRoom(balance, view, bank)), term: 26 });
      }
      spread(0.5, 12);
    } else spread(1, 16);
  }
  if (kind === 'debtbid' && s.turn % 8 === 4 && s.accounts.player < 15_000_000) borrowAgainstShares(add, 10_000_000);
  if (kind === 'builder' && balance.finance) {
    for (const v of activeVentures(s)) {
      if (v.founder !== 'player' || v.status !== 'building' || v.project?.delay !== 'budget') continue;
      const collateral = worldOf(balance).firmIds.flatMap((firmId) => {
        const shares = holding(s, firmId, 'player') - pledged(s, 'player', firmId);
        return shares > 0 ? [{ owner: 'player', firmId, shares }] : [];
      });
      const request = { borrower: v.id, amount: 10 * v.sharePrice, term: 104, purpose: 'venture' as const, collateral };
      const best = bestBank(balance, publicView(s), request);
      if (best) add({ type: 'borrow', firmId: v.id, lender: best.bank, ...request });
    }
    if (s.turn % 13 === 6) borrowAgainstShares(add, 8_000_000);
  }
  if (kind === 'accumulate' || kind === 'turnaround' || kind === 'debtbid') {
    // Run what is owned: the board works, and the best project is ordered when none runs.
    for (const f of mine) {
      const project = openProject(s.firms[f]);
      if (!project) {
        const best = bestProject(f);
        if (best) add({ type: 'project', firmId: f, project: best.type });
      } else if (project.delay === 'budget') add({ type: 'project-control', firmId: f, projectId: project.id, action: 'raise' });
    }
    const open = (s.tenders ?? []).some((t) => t.status === 'open' && t.bidder === 'player');
    // Bid for the missing shares where the institutions' price is within what is justified.
    if (!open && mine.length < 4) {
      const candidates = byYield()
        .filter((f) => s.firms[f].controller !== 'player')
        .map((f) => ({ f, need: controlNeeded(balance, s.firms[f]) - holding(s, f, 'player') }))
        .filter((c) => kind === 'turnaround' || holding(s, c.f, 'player') >= 15);
      for (const { f, need } of candidates.slice(0, 20)) {
        const bid = institutionalBid(balance, s, f, need, 'player');
        const price = bid?.price ?? Math.round(values()[f].price * 1.15);
        if (price > values()[f].price * (1 + justified(f)) || need * price > cash * 0.85) continue;
        const free = sharesOf(balance, s.firms[f]) - holding(s, f, 'player');
        if (add({ type: 'tender', firmId: f, price, minShares: need, shares: Math.min(free, need), requireControl: true })) {
          bought[f] = s.turn;
          break;
        }
      }
    }
    if (kind === 'accumulate' || kind === 'debtbid') {
      // Stakes in a few promising companies, bought patiently at about the valuation.
      for (const f of byYield().filter((id) => s.firms[id].controller !== 'player').slice(0, 5)) {
        const limit = Math.round(values()[f].price * 1.05);
        const n = Math.min(6, Math.floor((cash * 0.12) / limit));
        if (n > 0) add({ type: 'buy', firmId: f, shares: n, limit });
      }
    } else {
      // Sell a company a year after taking it, once its projects are done, in blocks or on the exchange.
      for (const f of mine) {
        if (s.turn - (bought[f] ?? 0) < 52 || openProject(s.firms[f])) continue;
        add({ type: 'sell', firmId: f, shares: Math.ceil(holding(s, f, 'player') / 3), limit: Math.round(values()[f].price * 1.02) });
      }
      spread(0.15, 10);
    }
    if ((kind === 'accumulate' || kind === 'debtbid') && mine.length >= 4) spread(0.8, 16);
  }
  if ((kind === 'found' || kind === 'builder') && balance.ventures && s.turn > 1) {
    for (const v of activeVentures(s)) {
      if (v.founder === 'player' && v.project?.delay === 'budget') add({ type: 'venture', firmId: v.id, action: 'fund', shares: 10 });
    }
    if (!activeVentures(s).some((v) => v.founder === 'player')) {
      const best = worldOf(balance).sectorIds
        .flatMap((sector) => (['large', 'medium', 'small'] as const).map((size) => ({ sector, size, q: planVenture(balance, s, sector, size, 'modern') })))
        .filter((o) => o.q.sharePrice * 55 <= cash * 0.7 && o.q.weeklyEarnings > o.q.building / 70 && o.q.utilisation > 0.85)
        .sort((a, b) => b.q.weeklyEarnings / b.q.capital - a.q.weeklyEarnings / a.q.capital || b.q.capital - a.q.capital)[0];
      if (best) {
        const title = `Gracz ${s.turn} ${best.sector}`;
        add({ type: 'found', name: title, sector: best.sector, size: best.size, plan: 'modern', shares: 55, minShares: 85, mandate: 'growth', firmId: ventureId(s.turn, 'player', best.sector, title, best.size, 'modern') });
      }
    }
    // Listing: a young profitable company goes public, part of the founder's shares are sold.
    for (const f of firms) {
      const firm = s.firms[f];
      if (firm.listed !== false || firm.founded?.founder !== 'player') continue;
      const issued = sharesOf(balance, firm);
      add({ type: 'offering', firmId: f, newShares: Math.ceil(issued * 0.15), secondaryShares: Math.ceil(issued * 0.12), price: Math.round(values()[f].price), minShares: Math.ceil(issued * 0.15), listing: true });
    }
    spread(0.35, 12);
  }
  return list;
}

// ------------------------------------------------------------ attribution
const investors = [...worldOf(balanceOf(s)).investorIds];
const empty = () => ({ dividends: 0, realized: 0, takeoverSpend: 0, takeoverPremium: 0, founding: 0, issues: 0, traded: 0, idleShare: 0, levy: 0, lossShare: 0, orders: 0, filled: 0 });
const tally = Object.fromEntries(investors.map((i) => [i, empty()]));
const basis = new Map<string, { shares: number; cost: number }>();
for (let week = 1; week <= weeks; week++) {
  const before = values();
  s = resolveTurn(s, orders());
  for (const t of s.ledger) {
    if (t.turn !== week) continue;
    // Money paid from escrow belongs to the bidder (tender) or the founder (founding round).
    const buyer = tally[t.from] ? t.from : t.from !== 'escrow' ? undefined
      : t.reason === 'issue' ? s.ventures?.find((v) => v.id === t.firmId)?.founder : t.ref.split('-')[1];
    // A venture given up returns money for shares that cease to exist: a realised result.
    if (t.reason === 'refund' && t.ref.endsWith('wind-down') && tally[t.to]) {
      const key = `${t.to}:${t.firmId}`;
      tally[t.to].realized += t.amount - (basis.get(key)?.cost ?? 0);
      basis.delete(key);
    }
    if (t.reason === 'dividend' && tally[t.to]) tally[t.to].dividends += t.amount;
    if (t.reason === 'circulation' && tally[t.from]) tally[t.from].levy += t.amount;
    if (!t.shares || !t.firmId) continue;
    const value = (before[t.firmId]?.price ?? 0) * t.shares;
    if ((t.reason === 'sharePurchase' || t.reason === 'issue') && buyer && tally[buyer]) {
      const key = `${buyer}:${t.firmId}`;
      const held = basis.get(key) ?? { shares: 0, cost: 0 };
      basis.set(key, { shares: held.shares + t.shares, cost: held.cost + t.amount });
      tally[buyer].traded += t.amount;
      const takeover = /-block-|^W/.test(t.ref);
      if (takeover) {
        tally[buyer].takeoverSpend += t.amount;
        tally[buyer].takeoverPremium += t.amount - value;
      }
      if (/founding|top-up/.test(t.ref)) tally[buyer].founding += t.amount;
      else if (t.reason === 'issue') tally[buyer].issues += t.amount;
    }
    if ((t.reason === 'sharePurchase' || t.reason === 'shareSale') && tally[t.to]) {
      const key = `${t.to}:${t.firmId}`;
      const held = basis.get(key) ?? { shares: 0, cost: 0 };
      const sold = Math.min(t.shares, held.shares);
      const cost = held.shares ? Math.round((held.cost * sold) / held.shares) : 0;
      basis.set(key, { shares: held.shares - sold, cost: held.cost - cost });
      tally[t.to].realized += t.amount - cost;
      tally[t.to].traded += t.amount;
    }
  }
  for (const i of investors) tally[i].idleShare += s.accounts[i] / Math.max(1, scoreOf(s.wealthHistory.at(-1)!.values[i])) / weeks;
  for (const f of worldOf(balanceOf(s)).firmIds) {
    const owner = s.firms[f].controller;
    const report = s.firms[f].reports.at(-1);
    if (owner && report && report.turn === week && report.ebitda < 0) tally[owner].lossShare += report.ebitda;
  }
  for (const d of s.decisions) if (d.turn === week && d.investorId === 'player') {
    tally.player.orders++;
    if (d.status === 'filled' || d.status === 'accepted' || d.status === 'partial') tally.player.filled++;
  }
}

const table = ranking(s.wealthHistory.at(-1)!, investors);
const result = {
  variant: name, weeks, seed, strategy,
  rows: table.map((row) => {
    const id = row.investorId;
    const t = tally[id];
    const world = worldOf(balanceOf(s));
    let holdings = 0, cost = 0, underConstruction = 0;
    for (const f of world.firmIds) {
      holdings += holding(s, f, id) * values()[f].price;
      cost += basis.get(`${id}:${f}`)?.cost ?? 0;
    }
    for (const v of activeVentures(s)) {
      if (v.status !== 'building') continue;
      underConstruction += (s.shares[v.id]?.[id] ?? 0) * (values()[v.id]?.price ?? 0);
      cost += basis.get(`${id}:${v.id}`)?.cost ?? 0;
    }
    const reserved = scoreOf(row) - holdings - underConstruction - s.accounts[id];
    const unrealized = holdings + underConstruction - cost;
    const gain = scoreOf(row) - start;
    const dollars = (c: number) => Math.round(c / 100);
    return {
      id, place: row.place, wealth: dollars(scoreOf(row)),
      dividends: dollars(t.dividends), realized: dollars(t.realized), unrealized: dollars(unrealized), levy: dollars(-t.levy),
      unexplained: dollars(gain - (t.dividends + t.realized + unrealized - t.levy + (s.totals[id].parts.finance ?? 0))),
      takeoverSpend: dollars(t.takeoverSpend), takeoverPremium: dollars(t.takeoverPremium), founding: dollars(t.founding), underConstruction: dollars(underConstruction), reserved: dollars(reserved),
      finance: dollars(s.totals[id].parts.finance ?? 0), debt: dollars(debtOf(s, id)),
      defaults: (s.finance?.loans ?? []).filter((l) => l.borrower === id && (l.status === 'defaulted' || l.recovered > 0)).length,
      cash: dollars(s.accounts[id]), idleShare: +t.idleShare.toFixed(3), turnover: +(t.traded / Math.max(1, scoreOf(row))).toFixed(2),
      controlled: world.firmIds.filter((f) => s.firms[f].controller === id).length, lossOfControlled: dollars(t.lossShare),
    };
  }),
};
const text = JSON.stringify(result);
if (out) writeFileSync(out, text);
else console.log(text);
