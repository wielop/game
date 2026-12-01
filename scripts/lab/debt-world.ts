/**
 * FIN-07: one career without the player, measured. With `shock` a controlled
 * stress test: in week 26 a quarter of the companies lose their cash and gain old
 * unpaid costs — not something a normal career does.
 *   npx tsx scripts/lab/debt-world.ts <balance> <weeks> <seed> [shock]  -> JSON
 */
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { balanceOf } from '../../src/engine/config/versions';
import { worldOf } from '../../src/engine/config/world';
import { claimDue } from '../../src/engine/contracts/books';
import { bankSheet, isOpen, owed } from '../../src/engine/finance/books';
import { valueOf } from '../../src/engine/resources';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { serializeSave } from '../../src/engine/serialization';
import { stress } from './debt-shock';
import { variant } from './variants';

const [named = 'fin07', weeksArg = '52', seed = 'w-1', shock = ''] = process.argv.slice(2);
/** A published balance, or one with a part replaced, e.g. `fin07+noInvestors`. */
const version = variant(named);
const weeks = Number(weeksArg);
let s = createGame({ scenarioId: CAREER_SCENARIO, seed, turns: null, balanceVersion: version });
const balance = () => balanceOf(s);
const seen = { loans: new Map<string, { defaulted: boolean; principal: number }>(), invoices: new Map<string, { amount: number; late: boolean; failed: boolean }>(), rescue: new Set<string>(), applications: new Set<string>(), trades: new Set<string>() };
const trade = { count: 0, volume: 0, owed: 0, invoices: 0, factored: 0, bank: 0, secondary: 0, troubled: 0, price: { loan: 0, loanOwed: 0, invoice: 0, invoiceOwed: 0 } };
const sum = { output: 0, firmCash: 0, arrearsWeeks: 0, firmWeeks: 0, lossWeeks: 0, unmet: 0, desired: 0, consumption: 0, investorCash: 0, bankCash: 0, firmCredit: 0, receivableBook: 0, samples: 0 };
const money = { toFirms: 0, betweenHolders: 0, newLoansToFirms: 0, bankLoansToFirms: 0, foreclosed: 0, surplus: 0 };
const times: number[] = [];
const index = { early: { output: 0, consumption: 0, n: 0 }, late: { output: 0, consumption: 0, n: 0 } };
for (let w = 1; w <= weeks; w++) {
  if (shock && w === 26) stress(s);
  const t0 = performance.now();
  s = resolveTurn(s, []);
  times.push(performance.now() - t0);
  const week = s.turn - 1;
  const w0 = worldOf(balance());
  for (const l of s.finance!.loans) {
    const known = seen.loans.get(l.id) ?? { defaulted: false, principal: l.principal };
    if (!seen.loans.has(l.id) && s.firms[l.borrower]) {
      money.newLoansToFirms += l.principal;
      if (l.lender.endsWith('Bank') || l.lender === 'sterlingCapital') money.bankLoansToFirms += l.principal;
      if (l.purpose === 'rescue') seen.rescue.add(l.id);
    }
    known.defaulted ||= l.status === 'defaulted';
    seen.loans.set(l.id, known);
  }
  for (const a of s.finance!.applications) if (a.purpose === 'rescue') seen.applications.add(a.id);
  for (const c of s.contracts?.claims ?? []) {
    if (c.kind !== 'invoice') continue;
    const known = seen.invoices.get(c.id) ?? { amount: c.amount, late: false, failed: false };
    const overdue = s.turn - (c.due ?? c.since);
    if (claimDue(c) > 0 && overdue > 0) known.late = true;
    if (claimDue(c) > 0 && overdue >= 4) known.failed = true;
    seen.invoices.set(c.id, known);
  }
  for (const t of s.debt?.trades ?? []) {
    if (seen.trades.has(t.id)) continue;
    seen.trades.add(t.id);
    trade.count++;
    trade.volume += t.price;
    trade.owed += t.owed;
    if (t.status !== 'current') trade.troubled++;
    if (t.kind === 'invoice') { trade.invoices++; trade.price.invoice += t.price; trade.price.invoiceOwed += t.owed; }
    if (t.kind === 'loan') { trade.price.loan += t.price; trade.price.loanOwed += t.owed; }
    if (s.firms[t.seller]) { money.toFirms += t.price; trade.factored++; }
    else money.betweenHolders += t.price;
    if (t.buyer === 'unionBank' || t.buyer === 'sterlingCapital') trade.bank++;
    if (t.seller !== 'unionBank' && t.seller !== 'sterlingCapital' && !s.firms[t.seller]) trade.secondary++;
  }
  for (const t of s.ledger) if (t.turn === week && t.reason === 'surplus') money.surplus += t.amount;
  let output = 0;
  for (const id of w0.firmIds) {
    const r = s.firms[id].reports.at(-1);
    if (!r) continue;
    sum.firmWeeks++;
    if (s.firms[id].arrears > 0) sum.arrearsWeeks++;
    if (r.ebitda < 0) sum.lossWeeks++;
    sum.firmCash += s.accounts[id];
    output += valueOf(r.output, balance().sectors[w0.firm(id).sector].basePrice);
  }
  const economy = s.economy!.at(-1)!;
  const report = s.sectorReports.at(-1)!;
  for (const x of w0.sectorIds) {
    sum.desired += report[x].desired;
    sum.unmet += Math.max(0, report[x].desired - report[x].delivered - (report[x].imported ?? 0));
  }
  sum.output += output;
  sum.consumption += economy.realConsumption;
  const bucket = week >= 2 && week <= 9 ? index.early : week > weeks - 26 ? index.late : undefined;
  if (bucket) { bucket.output += output; bucket.consumption += economy.realConsumption; bucket.n++; }
  sum.investorCash += w0.investorIds.reduce((a, id) => a + s.accounts[id], 0);
  sum.bankCash += s.accounts.unionBank + s.accounts.sterlingCapital;
  sum.firmCredit += s.finance!.loans.filter((l) => s.firms[l.borrower] && isOpen(l)).reduce((a, l) => a + owed(l), 0);
  sum.receivableBook += (s.contracts?.claims ?? []).reduce((a, c) => a + claimDue(c), 0);
  sum.samples++;
}
const bought = [...s.finance!.loans, ...(s.contracts?.claims ?? [])].filter((x) => x.lot);
const loans = [...seen.loans.values()];
const invoices = [...seen.invoices.values()];
times.sort((a, b) => a - b);
const avg = (v: number) => Math.round(v / sum.samples);
console.log(JSON.stringify({
  version, weeks, seed, shock: !!shock,
  loans: loans.length, loansDefaulted: loans.filter((l) => l.defaulted).length,
  invoices: invoices.length, invoiceValue: invoices.reduce((a, x) => a + x.amount, 0), invoicesLate: invoices.filter((x) => x.late).length, invoicesFailed: invoices.filter((x) => x.failed).length,
  trade, money,
  rescueAsked: seen.applications.size, rescueLoans: seen.rescue.size,
  boughtOnRecord: bought.length, boughtReceived: bought.reduce((a, x) => a + x.lot!.received, 0), boughtGain: bought.reduce((a, x) => a + x.lot!.gain, 0),
  boughtLosses: bought.reduce((a, x) => a + Math.min(0, x.lot!.gain), 0),
  outputIndex: Math.round((100 * (index.late.output / index.late.n)) / (index.early.output / index.early.n)),
  consumptionIndex: Math.round((100 * (index.late.consumption / index.late.n)) / (index.early.consumption / index.early.n)),
  firmCash: avg(sum.firmCash), arrearsShare: sum.arrearsWeeks / sum.firmWeeks, lossShare: sum.lossWeeks / sum.firmWeeks, unmetShare: sum.unmet / sum.desired,
  investorCash: avg(sum.investorCash), bankCash: avg(sum.bankCash), firmCredit: avg(sum.firmCredit), openClaims: avg(sum.receivableBook),
  bankEquity: bankSheet(s, 'unionBank').equity + bankSheet(s, 'sterlingCapital').equity,
  p50: Math.round(times[Math.floor(times.length / 2)]), p95: Math.round(times[Math.floor(times.length * 0.95)]),
  saveBytes: serializeSave({ state: s, pending: [] }).length,
}));
