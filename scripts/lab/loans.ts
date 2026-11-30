/**
 * FIN-01: real agreements of a short career without a player, with the history of
 * each: who lent to whom, on what terms, what was paid.
 *
 *   npx tsx scripts/lab/loans.ts [weeks] [seed]
 */
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { partyName } from '../../src/engine/finance/settle';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { Loan } from '../../src/engine/types';

const [weeks = '104', seed = '1'] = process.argv.slice(2);
let s = createGame({ scenarioId: CAREER_SCENARIO, seed: `loans-${seed}`, turns: null });
const all = new Map<string, Loan>();
const reasons = new Map<string, string>();
for (let w = 1; w <= Number(weeks); w++) {
  s = resolveTurn(s, []);
  for (const l of s.finance!.loans) all.set(l.id, JSON.parse(JSON.stringify(l)));
  for (const d of s.decisions) if (d.turn === w && (d.order.type === 'borrow' || d.order.type === 'lend' || d.order.type === 'apply') && d.reason) {
    reasons.set(`${w}:${d.investorId}`, d.reason);
  }
}
const usd = (c: number) => Math.round(c / 100);
for (const l of all.values()) {
  console.log(JSON.stringify({
    id: l.id, lender: partyName(l.lender), borrower: partyName(l.borrower), purpose: l.purpose, principal: usd(l.principal), rate: l.rate, term: l.term,
    collateral: l.collateral.map((p) => `${p.shares}x${partyName(p.firmId)}`), status: l.status, paidPrincipal: usd(l.paidPrincipal), paidInterest: usd(l.paidInterest), recovered: usd(l.recovered),
    reason: reasons.get(`${l.made}:${l.borrower}`),
  }));
}
console.log('count', all.size);
