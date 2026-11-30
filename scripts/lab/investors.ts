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
 *   picker                (D-39) buys the five best of the shared eight-week forecast, no debt
 *   selective             (D-39) as `picker`, borrowing up to a quarter of its wealth only while that forecast
 *                         beats the cheapest loan by five points, and repaying when it no longer does
 *   owner                 (FIN-05) as `accumulate`, buying only on the open market
 *   secure                (FIN-05) as `owner`, boards of its companies negotiate supplies
 *   integrate             (FIN-05) as `owner`, contracts between its own companies
 *   fixed                 (FIN-05) as `owner`, fixed-price purchases
 *   prepay                (FIN-05) as `owner`, pays in advance for a discount
 *   corner                (FIN-05) as `owner`, books as much supplier capacity as the rules allow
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
import { committedOf, contractsOf, isRunning, plannedCapacity, related, weeklyNeed } from '../../src/engine/contracts/books';
import { valueTerms } from '../../src/engine/contracts/assess';
import { profile } from '../../src/engine/corp/profile';
import { toQty } from '../../src/engine/resources';
import { institutionalBid } from '../../src/engine/institutions';
import { BANKS } from '../../src/engine/config/finance';
import { prospects } from '../../src/engine/prospects';
import { debtOf, owed, pledged } from '../../src/engine/finance/books';
import { assessCredit, bestBank, depositRate, depositRoom, mostCredit } from '../../src/engine/finance/credit';
import { checkOrders } from '../../src/engine/orders';
import { controlNeeded, sharesOf } from '../../src/engine/shares';
import { ranking, scoreOf } from '../../src/engine/scoring';
import { createGame, judgementSeed, resolveTurn } from '../../src/engine/turn';
import type { AiMemory, ContractTerms, GameState, Order, ProjectType, SectorId } from '../../src/engine/types';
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

const CONTRACTING = ['owner', 'secure', 'integrate', 'fixed', 'prepay', 'corner'];

/** FIN-05: the player's contract habits, through the same orders as anyone. */
function contractOrders(add: (o: Order) => boolean): void {
  const balance = balanceOf(s);
  if (!balance.contracts || kind === 'owner') return;
  const world = worldOf(balance);
  const mine = world.firmIds.filter((f) => s.firms[f].controller === 'player');
  for (const offer of s.contracts!.offers) {
    if (offer.status !== 'open' || offer.made >= s.turn || !mine.includes(offer.to) || s.firms[offer.to].contractsDelegated) continue;
    const side = offer.to === offer.seller ? 'seller' : 'buyer';
    const value = valueTerms(balance, { ...s, phase: publicView(s).economy?.phase }, side, offer.seller, offer.buyer, offer.terms, offer.amends);
    add({ type: 'contract-reply', firmId: offer.to, offerId: offer.id, answer: !value.refuse && value.score > -0.01 ? 'accept' : 'reject' });
  }
  if (kind === 'secure') {
    for (const f of mine) if (!s.firms[f].contractsDelegated) add({ type: 'contract-delegate', firmId: f, on: true });
    return;
  }
  if (s.turn % 4 !== 1) return;
  for (const buyer of mine) {
    const recipe = profile(balance, s.firms[buyer]).recipe;
    for (const product of Object.keys(recipe) as SectorId[]) {
      const need = weeklyNeed(balance, s.firms[buyer], product).production;
      const have = contractsOf(s.contracts, buyer).filter((c) => c.buyer === buyer && c.product === product && isRunning(c)).reduce((a, c) => a + c.weekly, 0);
      const want = Math.floor(need * (kind === 'corner' ? 1.1 : 0.6)) - have;
      if (want < need * 0.15) continue;
      const sellers = world.firms
        .filter((f) => f.sector === product && f.id !== buyer && (kind !== 'integrate' || mine.includes(f.id)))
        .sort((a, b) => (s.firms[a.id].offer ?? 0) - (s.firms[b.id].offer ?? 0));
      for (const seller of sellers.slice(0, 3)) {
        const free = Math.floor(plannedCapacity(balance, s.firms[seller.id]) * (kind === 'corner' ? balance.contracts.maxReserved : balance.contracts.maxCommitted)) - committedOf(s.contracts, seller.id, s.turn, undefined, kind === 'corner');
        const weekly = Math.min(want, free);
        if (weekly < toQty(0.3)) continue;
        const kin = related(balance, s, seller.id, buyer);
        const ref = s.prices[product];
        const asked = Math.max(0.95, Math.min(1.08, (s.firms[seller.id].offer ?? ref) / ref));
        const terms: ContractTerms = {
          product, weekly, weeks: kind === 'corner' ? 26 : 13, delay: 1, prepay: 0, reserved: false, penalty: kin ? 0 : 0.1, idleFee: kin ? 0 : 0.05,
          pricing: { type: 'indexed', multiplier: kin ? 1 : asked },
        };
        if (!kin && kind === 'fixed') terms.pricing = { type: 'fixed', price: Math.round(ref * (asked + 0.02)) };
        if (!kin && kind === 'prepay') Object.assign(terms, { prepay: 0.25, pricing: { type: 'indexed', multiplier: Math.max(0.93, asked - 0.03) } });
        if (!kin && kind === 'corner') Object.assign(terms, { reserved: true, idleFee: 0.15, pricing: { type: 'indexed', multiplier: Math.max(1.03, asked) } });
        if (add({ type: 'contract-offer', firmId: buyer, counterparty: seller.id, side: 'buy', terms, binding: false })) break;
      }
    }
  }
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
  if (kind === 'picker' || kind === 'selective') {
    const top = prospects(publicView(s)).list.slice(0, 5);
    if (kind === 'selective' && balance.finance && s.turn % 8 === 3) {
      const expected = top.reduce((a, p) => a + p.expectedReturn, 0) / Math.max(1, top.length);
      const cost = (Math.min(...BANKS.map((b) => balance.finance!.banks[b].baseRate)) * 8) / 52;
      const wealth = scoreOf(s.wealthHistory.at(-1)!.values.player);
      const debt = debtOf(s, 'player');
      if (expected > cost + 0.05 && debt < wealth * 0.2) borrowAgainstShares(add, Math.round(wealth * 0.25) - debt);
      else if (expected <= cost) {
        for (const l of s.finance!.loans) {
          if (l.borrower === 'player' && l.status === 'active') add({ type: 'repay', firmId: l.collateral[0]?.firmId ?? '', loanId: l.id, amount: Math.min(owed(l), s.accounts.player) });
        }
      }
    }
    let left = cash;
    for (const p of top) {
      const limit = Math.round(values()[p.firmId].price * 1.08);
      const n = Math.min(8, Math.floor(Math.min(left, cash / 4) / limit));
      if (n > 0 && s.firms[p.firmId].listed !== false && add({ type: 'buy', firmId: p.firmId, shares: n, limit })) left -= n * limit;
    }
  }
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
  const builds = kind === 'accumulate' || kind === 'debtbid' || CONTRACTING.includes(kind);
  if (CONTRACTING.includes(kind)) contractOrders(add);
  if (builds || kind === 'turnaround') {
    // Run what is owned: the board works, and the best project is ordered when none runs.
    for (const f of mine) {
      const project = openProject(s.firms[f]);
      if (!project) {
        const best = bestProject(f);
        if (best) add({ type: 'project', firmId: f, project: best.type });
      } else if (project.delay === 'budget') add({ type: 'project-control', firmId: f, projectId: project.id, action: 'raise' });
    }
    const open = (s.tenders ?? []).some((t) => t.status === 'open' && t.bidder === 'player');
    // FIN-05: contract strategies first buy control of a small company that purchases goods.
    if (CONTRACTING.includes(kind) && !open && mine.length === 0) {
      const small = firms
        .filter((f) => Object.keys(profile(balance, s.firms[f]).recipe).length > 0 && s.firms[f].listed !== false)
        .sort((a, b) => values()[a].price - values()[b].price);
      for (const f of small.slice(0, 5)) {
        const need = controlNeeded(balance, s.firms[f]) - holding(s, f, 'player');
        const price = Math.round(values()[f].price * (s.turn % 8 < 4 ? 1.35 : 1.6));
        if (add({ type: 'tender', firmId: f, price, minShares: need, shares: Math.min(sharesOf(balance, s.firms[f]) - holding(s, f, 'player'), need + 5), requireControl: true })) return list;
      }
    }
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
    if (builds) {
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
    if (builds && mine.length >= 4) spread(0.8, 16);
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
/** Contracts the player's companies were party to, and what they paid in penalties and fees. */
const deals = new Set<string>();
let penalties = 0;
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
  const mineNow = (id: string) => s.firms[id]?.controller === 'player';
  for (const c of s.contracts?.contracts ?? []) if (mineNow(c.seller) || mineNow(c.buyer)) deals.add(c.id);
  for (const c of s.contracts?.claims ?? []) if (c.since === week && c.kind !== 'refund' && mineNow(c.debtor)) penalties += c.amount;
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
      interest: dollars((s.finance?.loans ?? []).filter((l) => l.borrower === id).reduce((a, l) => a + l.paidInterest, 0)),
      cash: dollars(s.accounts[id]), idleShare: +t.idleShare.toFixed(3), turnover: +(t.traded / Math.max(1, scoreOf(row))).toFixed(2),
      controlled: world.firmIds.filter((f) => s.firms[f].controller === id).length, lossOfControlled: dollars(t.lossShare),
      contracts: id === 'player' ? deals.size : 0, penalties: id === 'player' ? dollars(penalties) : 0,
    };
  }),
};
const text = JSON.stringify(result);
if (out) writeFileSync(out, text);
else console.log(text);
