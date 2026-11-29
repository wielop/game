/**
 * ECO-13A screening: the same seeds under different treatments of investment.
 *
 *   npx tsx scripts/lab/eco.ts <variant> [weeks] [seeds]
 *
 * Variants: world01 (capital spending leaves the country), eco13 (default),
 * half (half of the domestic share bought at home), fast / slow (delivery
 * schedule), nolevy (eco13 without the charges on idle cash), wide (looser
 * limits of household demand and of the export trend).
 */
import { deriveBalance } from '../../src/engine/config/balance';
import { ECO13 } from '../../src/engine/config/eco13';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf, registerBalance, worldFor } from '../../src/engine/config/versions';
import { profile } from '../../src/engine/corp/profile';
import { economyWeek } from '../../src/engine/economy';
import { spendingBudget } from '../../src/engine/households';
import { checkInvariants } from '../../src/engine/invariants';
import { getBalance } from '../../src/engine/config/versions';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { EconomyWeek } from '../../src/engine/types';

const [variant = 'eco13', weeksArg = '52', seedsArg = '2'] = process.argv.slice(2);
const weeks = Number(weeksArg);
const rules = ECO13.investment!;
const derived: Record<string, Parameters<typeof deriveBalance>[3]> = {
  half: { investment: { ...rules, domesticShare: 0.5 } },
  fast: { investment: { ...rules, spread: 0.5 } },
  slow: { investment: { ...rules, spread: 1.5 } },
  nolevy: { circulation: { ...ECO13.circulation, enabled: false } },
  // Are the limits of household demand and of the export trend what holds growth back?
  wide: { households: { ...ECO13.households!, bounds: [0.5, 1.6] }, growth: { ...ECO13.growth!, bounds: [0.6, 1.8] } },
};
if (derived[variant]) registerBalance(deriveBalance(ECO13, variant, variant, derived[variant]));
const version = variant;
const balance = getBalance(version);
const world = worldFor(version);
if (version === 'eco13') {
  console.log('danina:', balance.circulation.enabled, JSON.stringify(balance.circulation));
}

const total: Record<string, number> = {};
const add = (key: string, value: number) => (total[key] = (total[key] ?? 0) + value);
const seeds = Number(seedsArg);
for (let seed = 1; seed <= seeds; seed++) {
  // A career without the charges is refused by the game; the experiment then has a fixed length.
  let s = createGame({ scenarioId: CAREER_SCENARIO, seed: `eco-${seed}`, balanceVersion: version, turns: balance.circulation.enabled ? null : weeks });
  const units = () => world.firmIds.reduce((a, id) => a + (profile(balance, s.firms[id]).units / profile(balance, id).units) / world.firmIds.length, 0);
  const history: EconomyWeek[] = [];
  const closed = new Map<string, { status: string; cost: number; paid: number; weeks: number; took: number; expansion: boolean }>();
  const late = new Set<string>();
  const over = new Set<string>();
  const volatility: number[] = [];
  let short = 0, sectorWeeks = 0, ms = 0;
  const counts = { tenders: 0, offerings: 0, raised: 0 };
  for (let week = 1; week <= weeks; week++) {
    const at = performance.now();
    s = resolveTurn(s, []);
    ms += performance.now() - at;
    history.push(economyWeek(balanceOf(s), s, week));
    counts.tenders += (s.tenders ?? []).filter((t) => t.status === 'completed' && t.made === week - 1).length;
    for (const o of s.offerings ?? []) {
      if (o.status === 'completed' && o.made === week - 1) {
        counts.offerings++;
        counts.raised += o.raised;
      }
    }
    // Weeks in which a limit of demand actually bites.
    const h = balance.households!;
    const ratio = spendingBudget(h, s.households!.income, s.accounts.households) / s.households!.baseline;
    if (ratio <= h.bounds[0] || ratio >= h.bounds[1]) add('hhLimit%', 100 / weeks);
    const trend = s.world!.trend!;
    const edge = balance.growth!.bounds;
    const values = typeof trend === 'number' ? [trend] : Object.values(trend as Record<string, number>);
    if (values.some((v) => v <= edge[0] * 1.001 || v >= edge[1] * 0.999)) add('exportLimit%', 100 / weeks);
    add('exportTrend', values.reduce((a, b) => a + b, 0) / values.length / weeks);
    for (const sector of world.sectorIds) {
      const r = s.sectorReports.at(-1)![sector];
      volatility.push(Math.abs(r.nextPrice / r.price - 1));
      sectorWeeks++;
      if (r.delivered + (r.imported ?? 0) < r.desired * 0.95) short++;
    }
    for (const id of world.firmIds) {
      for (const p of s.firms[id].corp?.projects ?? []) {
        if (p.delay) late.add(p.id);
        if (p.overrun || (p.raises ?? 0) > 0) over.add(p.id);
        if (p.closed !== undefined) closed.set(p.id, { status: p.status, cost: p.cost, paid: p.paid, weeks: p.weeks, took: p.closed - p.started, expansion: p.type.startsWith('expansion') });
        else if (!closed.has(p.id)) closed.set(p.id, { status: 'open', cost: p.cost, paid: p.paid, weeks: p.weeks, took: 0, expansion: p.type.startsWith('expansion') });
      }
    }
  }
  checkInvariants(s);
  const priced = world.sectorIds.filter((sector) => world.firms.some((f) => f.sector === sector && s.firms[f.id].offer));
  if (priced.length) {
    // Spread of offers within a sector and the largest market share, at the end.
    for (const sector of priced) {
      const list = world.firms.filter((f) => f.sector === sector);
      const offers = list.map((f) => s.firms[f.id].offer!);
      add('priceSpread%', (100 * (Math.max(...offers) - Math.min(...offers))) / s.prices[sector] / priced.length);
      add('topShare%', (100 * Math.max(...list.map((f) => s.firms[f.id].reports.at(-1)!.share!))) / priced.length);
    }
  }
  const lossWeeks = world.firmIds.flatMap((id) => s.firms[id].reports);
  if (balance.ventures) {
    const ventures = s.ventures ?? [];
    const companies = s.companies ?? [];
    add('companiesNow', Object.keys(s.firms).length);
    add('founded', companies.length);
    add('venturesFailed', ventures.filter((v) => v.status === 'abandoned').length);
    add('newLosing', companies.filter((c) => (s.firms[c.id].reports.at(-1)?.ebitda ?? 1) < 0).length);
    const built = ventures.filter((v) => v.status === 'launched');
    add('buildWeeks', built.length ? built.reduce((a, v) => a + (v.closed! - v.created), 0) / built.length : 0);
    add('tendersDone', counts.tenders);
    add('offeringsDone', counts.offerings);
    add('raised$', counts.raised / 100);
  }
  add('lossWeeks%', (100 * lossWeeks.filter((r) => r.ebitda < 0).length) / lossWeeks.length);
  const part = (from: number, to: number, f: (w: EconomyWeek) => number) => {
    const rows = history.slice(from, to);
    return rows.reduce((a, w) => a + f(w), 0) / rows.length;
  };
  const n = Math.min(26, Math.floor(weeks / 2));
  const flow = (f: (w: EconomyWeek) => number) => part(0, weeks, f);
  const base = (f: (w: EconomyWeek) => number) => part(1, 9, f);
  const index = (f: (w: EconomyWeek) => number) => (100 * part(weeks - n, weeks, f)) / base(f);
  add('realConsumption', index((w) => w.realConsumption));
  add('realActivity', index((w) => w.realConsumption + w.realExports + w.realInvestment));
  add('output', index((w) => w.grossOutput));
  add('wages', index((w) => w.wages));
  add('use%', 100 * flow((w) => w.utilisation));
  add('priceIndex', part(weeks - n, weeks, (w) => w.priceIndex));
  add('capacity%', 100 * units());
  add('capexHome$/w', flow((w) => w.flows.capexDomestic / 100));
  add('capexAbroad$/w', flow((w) => w.flows.capexForeign / 100));
  add('imports$/w', flow((w) => w.flows.imports / 100));
  add('exports$/w', flow((w) => w.flows.exports / 100));
  add('dividends$/w', flow((w) => w.flows.dividends / 100));
  add('levy hh+fund$/w', flow((w) => (w.flows.levyHouseholds + w.flows.levyFund) / 100));
  add('levy investors+firms$/w', flow((w) => (w.flows.levyInvestors + w.flows.levyFirms) / 100));
  add('backlog$', part(weeks - n, weeks, (w) => w.backlog / 100));
  const cash = history.at(-1)!.cash;
  for (const [k, v] of Object.entries(cash)) add(`cash ${k} k$`, v / 100_000);
  const all = [...closed.values()];
  add('projects', all.length);
  add('completed', all.filter((p) => p.status === 'completed').length);
  add('expansions', all.filter((p) => p.expansion).length);
  add('late%', (100 * late.size) / Math.max(1, all.length));
  add('overrun%', (100 * over.size) / Math.max(1, all.length));
  const done = all.filter((p) => p.status === 'completed');
  add('costVsQuote%', done.length ? (100 * done.reduce((a, p) => a + p.paid, 0)) / done.reduce((a, p) => a + p.cost, 0) : 0);
  add('durationVsPlan%', done.length ? (100 * done.reduce((a, p) => a + p.took, 0)) / done.reduce((a, p) => a + p.weeks, 0) : 0);
  add('priceMove%', (100 * volatility.reduce((a, b) => a + b, 0)) / volatility.length);
  add('shortage%', (100 * short) / sectorWeeks);
  const values = s.valuationHistory.at(-1)!;
  add('yield%', (100 * world.firmIds.map((id) => values[id].normalizedEbitda / Math.max(1, values[id].equity)).sort((a, b) => a - b)[24]));
  add('losses', world.firmIds.filter((id) => values[id].normalizedEbitda <= 0).length);
  add('arrears', world.firmIds.filter((id) => s.firms[id].arrears > 0).length);
  const owners = new Map<string, number>();
  for (const id of world.firmIds) if (s.firms[id].controller) owners.set(s.firms[id].controller!, (owners.get(s.firms[id].controller!) ?? 0) + 1);
  add('controlled', [...owners.values()].reduce((a, b) => a + b, 0));
  add('topOwner', Math.max(0, ...owners.values()));
  add('ms/week', ms / weeks);
}
console.log(JSON.stringify({ variant, weeks, seeds, ...Object.fromEntries(Object.entries(total).map(([k, v]) => [k, +(v / seeds).toFixed(2)])) }));
