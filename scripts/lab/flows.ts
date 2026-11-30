/**
 * ECO-13B: who pays whom. Runs one career without a player and adds up every
 * transaction of the books by group of accounts, with the balances of the groups
 * and the health of the economy along the way.
 *
 *   npx tsx scripts/lab/flows.ts <variant> [weeks] [seed] [out.json]
 *
 * Variants are listed in `variants.ts`.
 */
import { writeFileSync } from 'node:fs';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { economyWeek } from '../../src/engine/economy';
import { bankSheet } from '../../src/engine/finance/books';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { EconomyWeek, GameState } from '../../src/engine/types';
import { variant } from './variants';

const [name = 'world02', weeksArg = '52', seed = '1', out] = process.argv.slice(2);
const weeks = Number(weeksArg);
const version = variant(name);

const SYSTEM: Record<string, string> = {
  households: 'gospodarstwa', external: 'zagranica', marketFund: 'animator', savingsFund: 'fundusz',
  escrow: 'depozyt', government: 'publiczny', unionBank: 'nieaktywne', sterlingCapital: 'nieaktywne',
};

let s: GameState = createGame({ scenarioId: CAREER_SCENARIO, seed: `eco13b-${seed}`, balanceVersion: version, turns: null });
const investors = new Set<string>(worldOf(balanceOf(s)).investorIds);
const group = (id: string) => SYSTEM[id] ?? (investors.has(id) ? 'inwestorzy' : 'spolki');

const balances = (state: GameState) => {
  const result: Record<string, number> = {};
  for (const [id, cash] of Object.entries(state.accounts)) result[group(id)] = (result[group(id)] ?? 0) + cash / 100;
  return result;
};

const flows: Record<string, number> = {};
const history: EconomyWeek[] = [];
const marks: Record<number, unknown> = {};
const counts = { tendersDone: 0, tendersFailed: 0, offeringsDone: 0, arrearsWeeks: 0, lossWeeks: 0, firmWeeks: 0, trades: 0, fundDry: 0, ms: 0 };
const mark = (week: number) => {
  const firms = Object.values(s.firms);
  const holders: Record<string, number> = {};
  for (const [id, book] of Object.entries(s.shares)) {
    if (!s.firms[id]) continue;
    const total = Object.values(book).reduce((a, n) => a + n, 0);
    for (const [owner, n] of Object.entries(book)) holders[group(owner)] = (holders[group(owner)] ?? 0) + n / total / firms.length;
  }
  const wealth = [...investors].filter((i) => i !== 'player').map((i) => (s.wealthHistory.at(-1)!.values[i].score ?? 0) / 100).sort((a, b) => a - b);
  const cash = [...investors].map((i) => s.accounts[i] / 100).sort((a, b) => b - a);
  const total = cash.reduce((a, b) => a + b, 0);
  marks[week] = {
    cash: balances(s),
    ownership: holders,
    companies: firms.length,
    controlled: firms.filter((f) => f.controller).length,
    arrears: firms.filter((f) => f.arrears > 0).length,
    losing: firms.filter((f) => (f.reports.at(-1)?.ebitda ?? 0) < 0).length,
    medianWealth: wealth[wealth.length >> 1],
    richest: wealth.at(-1),
    topCashShare: total > 0 ? cash[0] / total : 0,
    investorCash: total,
  };
};
/** FIN-01: money lent by kind of borrower and purpose, and what savings keep from the charge. */
const lent: Record<string, number> = {};
const credit = { loans: 0, defaults: 0, rateSum: 0, levy: 0, shielded: 0, interest: 0 };
const seen = new Set<string>();
const tally = (week: number) => {
  for (const l of s.finance?.loans ?? []) {
    if (!seen.has(l.id)) {
      seen.add(l.id);
      const who = investors.has(l.borrower) ? 'inwestorzy' : 'spolki';
      const from = investors.has(l.lender) ? 'prywatne' : 'bank';
      lent[`${who}:${l.purpose}:${from}`] = (lent[`${who}:${l.purpose}:${from}`] ?? 0) + l.principal / 100;
      credit.loans++;
      credit.rateSum += l.rate * (l.principal / 100);
    }
    if (l.status === 'defaulted' || (l.status === 'closed' && l.recovered > 0)) seen.add(`d:${l.id}`);
  }
  credit.defaults = [...seen].filter((k) => k.startsWith('d:')).length;
  const rules = balanceOf(s).circulation;
  for (const t of s.ledger) if (t.turn === week && t.reason === 'circulation' && investors.has(t.from)) credit.levy += t.amount / 100;
  for (const t of s.ledger) if (t.turn === week && t.reason === 'interest') credit.interest += t.amount / 100;
  if (rules.enabled && s.finance) {
    for (const id of investors) {
      const saved = s.finance.deposits.filter((d) => d.owner === id && d.status !== 'paid').reduce((a, d) => a + d.amount, 0);
      const levy = (cash: number) => Math.max(0, cash - rules.investors.above) * rules.investors.rate;
      credit.shielded += (levy(s.accounts[id] + saved) - levy(s.accounts[id])) / 100;
    }
  }
};
/** FIN-05: what contracts did, summed over the whole run. */
const deals = {
  signed: 0, fixed: 0, prepaidCount: 0, reserved: 0, investment: 0, related: 0, offers: 0, countered: 0, rejected: 0,
  due: 0, delivered: 0, billed: 0, buyerCash: 0, sellerFail: {} as Record<string, number>, penalties: 0, prepaid: 0,
  output: 0, contracted: 0, desired: 0, unmet: 0, firmIncome: 0, running: 0,
};
const known = new Set<string>();
const offersSeen = new Set<string>();
const claimsSeen = new Map<string, number>();
const watch = (week: number) => {
  for (const flow of Object.values(s.sectorReports.at(-1)!)) {
    deals.desired += flow.desired;
    deals.unmet += Math.max(0, flow.desired - flow.delivered - (flow.imported ?? 0));
  }
  for (const f of Object.values(s.firms)) {
    const r = f.reports.at(-1);
    if (!r || r.turn !== week) continue;
    deals.output += r.output;
    deals.contracted += r.contractSold ?? 0;
    deals.firmIncome += r.netIncome / 100;
  }
  const book = s.contracts;
  if (!book) return;
  for (const c of book.contracts) {
    if (!known.has(c.id)) {
      known.add(c.id);
      deals.signed++;
      if (c.pricing.type === 'fixed') deals.fixed++;
      if (c.prepaid > 0) deals.prepaidCount++;
      if (c.reserved) deals.reserved++;
      if (c.weeks === 4) deals.investment++;
      if (!c.penalty) deals.related++;
      deals.prepaid += c.prepaid / 100;
    }
    if (c.closed === undefined) deals.running++;
    const h = c.history.at(-1);
    if (h?.turn !== week) continue;
    deals.due += h.due;
    deals.delivered += h.delivered;
    deals.billed += h.amount / 100;
    if (h.reason === 'buyer-cash') deals.buyerCash++;
    else if (h.reason !== 'none') deals.sellerFail[h.reason] = (deals.sellerFail[h.reason] ?? 0) + 1;
  }
  for (const o of book.offers) {
    if (!offersSeen.has(o.id)) {
      offersSeen.add(o.id);
      deals.offers++;
    }
    for (const status of ['countered', 'rejected'] as const) {
      if (o.status === status && !offersSeen.has(`${status}:${o.id}`)) {
        offersSeen.add(`${status}:${o.id}`);
        deals[status]++;
      }
    }
  }
  for (const c of book.claims) if (c.kind !== 'refund') claimsSeen.set(c.id, c.amount / 100);
  deals.penalties = [...claimsSeen.values()].reduce((a, b) => a + b, 0);
};
/** Stability of margins: mean spread of the weekly operating margin of each company. */
const marginSpread = (n: number) => {
  const spreads = Object.values(s.firms).flatMap((f) => {
    const m = f.reports.slice(-n).filter((r) => r.revenue > 0).map((r) => Math.max(-1, r.ebitda / r.revenue));
    if (m.length < 8) return [];
    const mean = m.reduce((a, b) => a + b, 0) / m.length;
    return [Math.sqrt(m.reduce((a, b) => a + (b - mean) ** 2, 0) / m.length)];
  });
  return (100 * spreads.reduce((a, b) => a + b, 0)) / Math.max(1, spreads.length);
};
/** Contracted volume of each product taken by its largest buyer. */
const concentration = () => {
  const by: Record<string, Record<string, number>> = {};
  for (const c of s.contracts?.contracts ?? []) {
    if (c.closed !== undefined) continue;
    const sector = (by[c.product] ??= {});
    sector[c.buyer] = (sector[c.buyer] ?? 0) + c.weekly;
  }
  const shares = Object.values(by).map((buyers) => Math.max(...Object.values(buyers)) / Object.values(buyers).reduce((a, b) => a + b, 0));
  return (100 * shares.reduce((a, b) => a + b, 0)) / Math.max(1, shares.length);
};
const horizons: Record<number, unknown> = {};
mark(0);
for (let week = 1; week <= weeks; week++) {
  const at = performance.now();
  s = resolveTurn(s, []);
  counts.ms += performance.now() - at;
  for (let i = s.ledger.length - 1; i >= 0 && s.ledger[i].turn >= week; i--) {
    const t = s.ledger[i];
    if (t.turn !== week) continue;
    const key = `${group(t.from)}>${group(t.to)}:${t.reason}`;
    flows[key] = (flows[key] ?? 0) + t.amount / 100;
  }
  history.push(economyWeek(balanceOf(s), s, week));
  tally(week);
  watch(week);
  for (const t of s.tenders ?? []) {
    if (t.made === week - 1 && t.status === 'completed') counts.tendersDone++;
    if (t.made === week - 1 && t.status === 'failed') counts.tendersFailed++;
  }
  for (const o of s.offerings ?? []) if (o.made === week - 1 && o.status === 'completed') counts.offeringsDone++;
  for (const f of Object.values(s.firms)) {
    const r = f.reports.at(-1);
    if (!r || r.turn !== week) continue;
    counts.firmWeeks++;
    if (r.arrears > 0) counts.arrearsWeeks++;
    if (r.ebitda < 0) counts.lossWeeks++;
  }
  counts.trades += s.market!.trades.filter((t) => t.turn === week).reduce((a, t) => a + t.shares, 0);
  if (s.accounts.marketFund <= balanceOf(s).exchange!.fund.reserve) counts.fundDry++;
  if (week % 26 === 0 || week === weeks) mark(week);
  if (week === 52 || week === 156 || week === weeks) {
    const n = Math.min(26, Math.floor(week / 2));
    const part = (from: number, to: number, f: (w: EconomyWeek) => number) => history.slice(from, to).reduce((a, w) => a + f(w), 0) / Math.max(1, to - from);
    const index = (f: (w: EconomyWeek) => number) => (100 * part(week - n, week, f)) / part(1, 9, f);
    const markup = balanceOf(s).households?.imports?.markup ?? 1;
    const firms = Object.values(s.firms).flatMap((f) => f.reports.slice(-n));
    const f = s.finance;
    horizons[week] = {
      consumption: index((w) => w.realConsumption),
      domestic: index((w) => w.realConsumption - Math.round((w.flows.consumerImports ?? 0) / markup)),
      wages: index((w) => w.wages),
      output: index((w) => w.grossOutput),
      utilisation: 100 * part(week - n, week, (w) => w.utilisation),
      prices: part(week - n, week, (w) => w.priceIndex),
      investment$: part(0, week, (w) => w.flows.capexDomestic) / 100,
      arrears: (100 * firms.filter((r) => r.arrears > 0).length) / firms.length,
      losses: (100 * firms.filter((r) => r.ebitda < 0).length) / firms.length,
      external$: s.accounts.external / 100,
      investorCash$: [...investors].reduce((a, i) => a + s.accounts[i], 0) / 100,
      traded: counts.trades / week,
      lent: { ...lent },
      loans: credit.loans,
      meanRate: credit.rateSum / Math.max(1, Object.values(lent).reduce((a, b) => a + b, 0)),
      defaults: credit.defaults,
      levy$: credit.levy,
      shielded$: credit.shielded,
      interest$: credit.interest,
      debtFirms$: Object.values(s.firms).reduce((a, x) => a + (x.debt ?? 0), 0) / 100,
      debtInvestors$: (f?.loans ?? []).filter((l) => investors.has(l.borrower) && l.status !== 'repaid' && l.status !== 'closed').reduce((a, l) => a + l.outstanding + l.accrued, 0) / 100,
      troubled$: (f?.loans ?? []).filter((l) => l.status === 'late' || l.status === 'defaulted').reduce((a, l) => a + l.outstanding + l.accrued, 0) / 100,
      deposits$: (f?.deposits ?? []).filter((d) => d.status !== 'paid').reduce((a, d) => a + d.amount, 0) / 100,
      waiting: (f?.deposits ?? []).filter((d) => d.status === 'waiting').length,
      banks: f ? Object.fromEntries(['unionBank', 'sterlingCapital'].map((b) => {
        const sheet = bankSheet(s, b);
        return [b, { cash: sheet.cash / 100, loans: sheet.loans / 100, equity: sheet.equity / 100, insolvent: !!f.banks[b].insolvent }];
      })) : undefined,
      ms: counts.ms / week,
      marginSpread: marginSpread(n),
      concentration: concentration(),
      deals: { ...deals, sellerFail: { ...deals.sellerFail } },
      unpaid$: (s.contracts?.claims ?? []).reduce((a, c) => a + c.amount - c.paid, 0) / 100,
      runningMean: deals.running / week,
      contractShare: (100 * deals.contracted) / Math.max(1, deals.output),
      shortage: (100 * deals.unmet) / Math.max(1, deals.desired),
      firmIncome$: deals.firmIncome / week,
      firmLoans$: Object.entries(lent).filter(([k]) => k.startsWith('spolki')).reduce((a, [, v]) => a + v, 0),
      arrearsAll: (100 * counts.arrearsWeeks) / counts.firmWeeks,
      lossAll: (100 * counts.lossWeeks) / counts.firmWeeks,
    };
  }
}

const part = (from: number, to: number, f: (w: EconomyWeek) => number) => {
  const rows = history.slice(from, to);
  return rows.reduce((a, w) => a + f(w), 0) / Math.max(1, rows.length);
};
const n = Math.min(26, Math.floor(weeks / 2));
const index = (f: (w: EconomyWeek) => number) => (100 * part(weeks - n, weeks, f)) / part(1, 9, f);
const world = worldOf(balanceOf(s));
const result = {
  horizons,
  variant: name,
  weeks,
  seed,
  macro: {
    consumption: index((w) => w.realConsumption),
    // Without what households buy abroad.
    domesticConsumption: index((w) => w.realConsumption - Math.round((w.flows.consumerImports ?? 0) / (balanceOf(s).households?.imports?.markup ?? 1))),
    exports: index((w) => w.realExports),
    wages: index((w) => w.wages),
    income: index((w) => w.wages + (w.flows.serviceWages ?? 0) + (w.flows.capitalIncome ?? 0)),
    output: index((w) => w.grossOutput),
    prices: part(weeks - n, weeks, (w) => w.priceIndex),
    utilisation: 100 * part(weeks - n, weeks, (w) => w.utilisation),
    capacity: (100 * world.firmIds.reduce((a, id) => a + (s.firms[id].reports.at(-1)?.capacity ?? 0), 0)) /
      world.firmIds.reduce((a, id) => a + (s.firms[id].reports[0]?.capacity ?? 0), 0),
    wagesLevel: part(weeks - n, weeks, (w) => w.wages) / 100,
    consumptionLevel: part(weeks - n, weeks, (w) => w.realConsumption) / 100,
    newCompanies: (s.companies ?? []).length,
    controlled: Object.values(s.firms).filter((f) => f.controller).length,
    arrearsWeeks: (100 * counts.arrearsWeeks) / counts.firmWeeks,
    lossWeeks: (100 * counts.lossWeeks) / counts.firmWeeks,
    tradedShares: counts.trades / weeks,
    makerDry: (100 * counts.fundDry) / weeks,
    tenders: counts.tendersDone,
    tendersFailed: counts.tendersFailed,
    offerings: counts.offeringsDone,
    msPerWeek: counts.ms / weeks,
  },
  /** Average per week. */
  flows: Object.fromEntries(Object.entries(flows).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round(v / weeks)])),
  marks,
};
const text = JSON.stringify(result, null, 1);
if (out) writeFileSync(out, text);
else console.log(text);
