/**
 * FIN-07: a player automaton investing in one way, through the player's own orders.
 *   npx tsx scripts/lab/debt-strategies.ts <strategy> <weeks> <seed> [balance]  -> JSON with marks at 52 weeks and at the end
 * Strategies: hold, passive, lender, healthy, factoring, distressed, rescue. With `shock` the controlled stress
 * test of `debt-world.ts` hits in week 26.
 */
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { openReceivables } from '../../src/engine/debt/books';
import { buyerError } from '../../src/engine/debt/rules';
import { debtView } from '../../src/engine/debt/settle';
import { appraiseReceivable, returnAt } from '../../src/engine/debt/value';
import { assessCredit } from '../../src/engine/finance/credit';
import { checkOrders } from '../../src/engine/orders';
import { ranking, scoreOf } from '../../src/engine/scoring';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { stress } from './debt-shock';
import type { Order } from '../../src/engine/types';
import { publicView } from '../../src/engine/view';

const [strategy = 'hold', weeksArg = '52', seed = 's-1', version = 'fin07', shock = ''] = process.argv.slice(2);
let s = createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null, balanceVersion: version });
const start = s.accounts.player;
const KEEP = 2_000_000;
const used = { loans: 0, lent: 0, bought: 0, spent: 0, bids: 0 };
const marks: Record<string, unknown>[] = [];
const claimsEver = new Map<string, { cost: number; received: number; gain: number }>();
const mark = () => {
  const row = ranking(s.wealthHistory.at(-1)!, [...worldOf(balanceOf(s)).investorIds]).find((r) => r.investorId === 'player')!;
  const lots = [...claimsEver.values()];
  const own = s.finance!.loans.filter((l) => l.lender === 'player' && !l.lot);
  marks.push({
    week: s.turn - 1, wealth: scoreOf(row), place: row.place, ...used,
    claimsBought: lots.length, claimCost: lots.reduce((a, l) => a + l.cost, 0), claimReceived: lots.reduce((a, l) => a + l.received, 0), claimGain: lots.reduce((a, l) => a + l.gain, 0),
    claimLosses: lots.reduce((a, l) => a + Math.min(0, l.gain), 0),
    lentInterest: own.reduce((a, l) => a + l.paidInterest, 0), lentDefaulted: own.filter((l) => l.status === 'defaulted').length,
    averageIdle: Math.round(idle / Math.max(1, s.turn - 1)),
  });
};
let idle = 0;
const weeks = Number(weeksArg);
for (let w = 1; w <= weeks; w++) {
  if (shock && w === 26) stress(s);
  const orders: Order[] = [];
  const add = (o: Order) => {
    if (!checkOrders(s, 'player', [...orders, o]).ok) return false;
    orders.push(o);
    return true;
  };
  const rules = balanceOf(s);
  const view = publicView(s);
  let cash = s.accounts.player - KEEP;
  const values = s.valuationHistory.at(-1)!;
  if (strategy === 'passive' && w % 4 === 1 && cash > 1_000_000) {
    const best = worldOf(rules).firmIds
      .filter((id) => s.firms[id].listed !== false && values[id].price > 0)
      .sort((a, b) => values[b].normalizedEbitda / Math.max(1, values[b].equity) - values[a].normalizedEbitda / Math.max(1, values[a].equity))
      .slice(0, 5);
    for (const id of best) {
      const limit = Math.round(values[id].price * 1.05);
      const shares = Math.floor(cash / 5 / limit);
      if (shares >= 1) add({ type: 'buy', firmId: id, shares, limit });
    }
  }
  if ((strategy === 'lender' || strategy === 'rescue') && s.finance) {
    for (const a of s.finance.applications) {
      if (a.status !== 'open' || a.made >= s.turn || cash < 500_000 || (strategy === 'rescue' && a.purpose !== 'rescue')) continue;
      const decision = assessCredit(rules, view, { borrower: a.borrower, amount: a.amount, term: a.term, purpose: a.purpose, collateral: a.collateral }, 'player');
      if (!decision.approved || decision.risk > 0.9) continue;
      const amount = Math.min(a.amount, Math.floor(cash * 0.4));
      if (amount < a.amount * 0.5) continue;
      if (add({ type: 'lend', firmId: s.firms[a.borrower] ? a.borrower : '', applicationId: a.id, amount, rate: Math.min(a.maxRate, Math.round((decision.rate + 0.01) * 200) / 200) })) {
        cash -= amount;
        used.loans++;
        used.lent += amount;
      }
    }
  }
  if (['healthy', 'factoring', 'distressed'].includes(strategy) && s.debt) {
    const dv = debtView(s);
    const seen = openReceivables(view);
    const wanted = (r: (typeof seen)[number]) =>
      strategy === 'factoring' ? r.kind === 'invoice' && r.status === 'current' : strategy === 'healthy' ? r.status === 'current' : r.status !== 'current';
    const hurdle = strategy === 'distressed' ? 0.3 : 0.12;
    // Counter offers and offers for sale first.
    for (const l of s.debt.listings) {
      if (l.status !== 'open' || l.made >= s.turn || (l.to && l.to !== 'player') || l.price > cash) continue;
      const r = seen.find((x) => x.id === l.receivableId);
      if (!r || !wanted(r) || buyerError(rules, dv, r, 'player')) continue;
      const a = appraiseReceivable(rules, dv, r);
      if (returnAt(a, l.price).yearly < hurdle || a.risk > (strategy === 'distressed' ? 1 : 0.6)) continue;
      if (add({ type: 'debt-buy', firmId: '', listingId: l.id })) cash -= l.price;
    }
    if (w % 3 === 0) {
      const best = seen
        .filter((r) => wanted(r) && r.made < s.turn && r.owed >= 200_000 && !buyerError(rules, dv, r, 'player') && !s.debt!.bids.some((b) => b.receivableId === r.id && b.bidder === 'player' && s.turn - b.made < 9))
        .map((r) => ({ r, a: appraiseReceivable(rules, dv, r) }))
        .map((x) => ({ ...x, price: Math.round(x.a.value * (strategy === 'distressed' ? 0.9 : 1.0)) }))
        .filter((x) => x.price > 100_000 && x.price <= cash && returnAt(x.a, x.price).yearly >= hurdle)
        .sort((a, b) => returnAt(b.a, b.price).yearly - returnAt(a.a, a.price).yearly)
        .slice(0, 3);
      for (const x of best) {
        if (x.price > cash) continue;
        if (add({ type: 'debt-bid', firmId: '', receivableId: x.r.id, price: x.price })) {
          cash -= x.price;
          used.bids++;
        }
      }
    }
  }
  s = resolveTurn(s, orders);
  idle += s.accounts.player;
  for (const x of [...s.finance!.loans, ...(s.contracts?.claims ?? [])]) {
    const owner = 'lender' in x ? x.lender : x.creditor;
    if (x.lot && owner === 'player') claimsEver.set(x.id, { cost: x.lot.cost, received: x.lot.received, gain: x.lot.gain });
  }
  if (w === 52 && weeks > 52) mark();
}
mark();
console.log(JSON.stringify({ strategy, version, seed, shock: !!shock, start, marks }));
