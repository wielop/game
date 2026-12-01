/**
 * What the competitors really do with their capital. Investors' own decisions are
 * counted apart from what company boards start by themselves.
 *   npx tsx scripts/lab/rival-diag.ts <weeks> <seed> [balance]  -> one JSON object
 */
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { worldOf } from '../../src/engine/config/world';
import { balanceOf } from '../../src/engine/config/versions';
import { PERSONALITIES, type AiInvestorId } from '../../src/engine/ai/personalities';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { profile } from '../../src/engine/corp/profile';

const [weeks = '104', seed = 'ai-1', balanceVersion = 'fin07'] = process.argv.slice(2);
let s = createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null, balanceVersion });
const rivals = worldOf(balanceOf(s)).investorIds.filter((id) => id !== 'player');
const row = () => ({
  buys: 0, sells: 0, bought: 0, sold: 0, newShares: 0, ventureMoney: 0, takeovers: 0, lost: 0, founded: 0,
  ownerProjects: 0, boardProjects: 0, capex: 0, contractOrders: 0, contractsSigned: 0, policyOrders: 0,
  dividends: 0, interest: 0, realized: 0, claims: 0, soldWeeks: 0, soldShares: 0, held: 0,
  capacityStart: 0, capacityEnd: 0, controlled: 0, preferred: 0, portfolio: 0, wealth: 0,
});
const out = Object.fromEntries(rivals.map((id) => [id, row()]));
/** FIFO lots of shares, to measure how long they are held. */
const lots: Record<string, { week: number; shares: number }[]> = {};
const holdingsOf = () => {
  const result: Record<string, number> = {};
  for (const [firm, book] of Object.entries(s.shares)) for (const id of rivals) if (book[id]) result[`${id}|${firm}`] = book[id];
  return result;
};
let before = holdingsOf();
for (const [key, n] of Object.entries(before)) lots[key] = [{ week: 0, shares: n }];
const seenProjects = new Set<string>();
const seenContracts = new Set<string>();
const capacity = (id: string) => profile(balanceOf(s), s.firms[id]).units;

for (let w = 1; w <= Number(weeks); w++) {
  const controllers = Object.fromEntries(Object.entries(s.firms).map(([id, f]) => [id, f.controller]));
  s = resolveTurn(s, []);
  const week = s.turn - 1;
  const now = holdingsOf();
  for (const key of new Set([...Object.keys(before), ...Object.keys(now)])) {
    const change = (now[key] ?? 0) - (before[key] ?? 0);
    const id = key.split('|')[0];
    const list = (lots[key] ??= []);
    if (change > 0) list.push({ week, shares: change });
    let left = -change;
    while (left > 0 && list.length) {
      const used = Math.min(left, list[0].shares);
      out[id].soldWeeks += used * (week - list[0].week);
      out[id].soldShares += used;
      list[0].shares -= used;
      left -= used;
      if (!list[0].shares) list.shift();
    }
  }
  before = now;
  for (const t of s.ledger) {
    if (t.turn !== week) continue;
    const from = out[t.from];
    const to = out[t.to];
    if (t.reason === 'sharePurchase' && from) { from.bought += t.amount; from.buys++; }
    if (t.reason === 'shareSale' && to) { to.sold += t.amount; to.sells++; }
    // A purchase from another investor is a sale for that investor.
    if (t.reason === 'sharePurchase' && to) { to.sold += t.amount; to.sells++; }
    if (t.reason === 'shareSale' && from) { from.bought += t.amount; from.buys++; }
    // Founding rounds and top-ups of new companies, apart from shares issued by working ones.
    const venture = t.ref.endsWith('-founding') || t.ref.endsWith('-top-up');
    if (venture && from) from.ventureMoney += t.amount;
    if (venture && to && t.reason === 'refund') to.ventureMoney -= t.amount;
    if (!venture && t.reason === 'issue' && from) from.newShares += t.amount;
    if (t.reason === 'dividend' && to) to.dividends += t.amount;
    if (t.reason === 'interest' && to) to.interest += t.amount;
    if (t.reason === 'capex') {
      const owner = controllers[t.from];
      if (owner && out[owner]) out[owner].capex += t.amount;
    }
  }
  for (const d of s.decisions) {
    if (d.turn !== week || !out[d.investorId] || d.cancelled) continue;
    const r = out[d.investorId];
    if (d.order.type.startsWith('contract-')) r.contractOrders++;
    if (d.order.type === 'policy') r.policyOrders++;
  }
  for (const v of s.ventures ?? []) if (v.created === week && out[v.founder]) out[v.founder].founded++;
  for (const [id, firm] of Object.entries(s.firms)) {
    const old = controllers[id];
    if (id in controllers && old !== firm.controller) {
      if (firm.controller && out[firm.controller]) out[firm.controller].takeovers++;
      if (old && out[old]) out[old].lost++;
    }
    for (const p of firm.corp?.projects ?? []) {
      if (seenProjects.has(p.id)) continue;
      seenProjects.add(p.id);
      const owner = firm.controller;
      if (!owner || !out[owner]) continue;
      if (p.orderedBy === 'board') out[owner].boardProjects++;
      else out[owner].ownerProjects++;
    }
  }
  for (const c of s.contracts?.contracts ?? []) {
    if (seenContracts.has(c.id)) continue;
    seenContracts.add(c.id);
    for (const side of [c.seller, c.buyer]) {
      const owner = s.firms[side]?.controller;
      if (owner && out[owner]) out[owner].contractsSigned++;
    }
  }
}
const balance = balanceOf(s);
const world = worldOf(balance);
for (const id of rivals) {
  const r = out[id];
  const p = PERSONALITIES[id as AiInvestorId];
  for (const f of world.firms) {
    const shares = s.shares[f.id]?.[id] ?? 0;
    if (!shares) continue;
    const value = shares * s.valuationHistory.at(-1)![f.id].price;
    r.portfolio += value;
    if (p.preferredSectors.includes(f.sector)) r.preferred += value;
    if (s.firms[f.id].controller === id) {
      r.controlled++;
      r.capacityEnd += capacity(f.id);
      // The same companies as they were at the start of the career.
      r.capacityStart += f.capacity;
    }
    for (const lot of lots[`${id}|${f.id}`] ?? []) r.held += lot.shares * (Number(weeks) - lot.week);
  }
  r.realized = Object.values(s.totals[id].positions).reduce((a, x) => a + (x.realized ?? 0), 0);
  r.claims = [...s.finance!.loans, ...(s.contracts?.claims ?? [])].reduce((a, x) => a + (x.lot && ('lender' in x ? x.lender : x.creditor) === id ? x.lot.gain : 0), 0);
  r.wealth = s.wealthHistory.at(-1)!.values[id].score ?? 0;
}
console.log(JSON.stringify({ weeks: Number(weeks), seed, balanceVersion, rivals: out }));
