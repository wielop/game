/** FIN-05: a career without player orders; contract figures and real examples. */
import { createGame, resolveTurn } from '../../src/engine/turn';
import { CAREER_SCENARIO } from '../../src/engine/config/scenarios';
import { isRunning } from '../../src/engine/contracts/books';
import { toUnits } from '../../src/engine/resources';

const weeks = Number(process.argv[2] ?? 52);
const seed = process.argv[3] ?? 'k-1';
const version = process.argv[4] ?? 'fin05';
let state = createGame({ scenarioId: CAREER_SCENARIO, seed, balanceVersion: version, turns: null });
for (let w = 1; w <= weeks; w++) {
  state = resolveTurn(state, []);
  if (w % 13 === 0 || w === weeks) {
    const book = state.contracts;
    const running = book?.contracts.filter(isRunning) ?? [];
    const reports = Object.values(state.firms).flatMap((f) => f.reports.slice(-1));
    const output = reports.reduce((a, r) => a + r.output, 0);
    console.log(
      `t${w} contracts ${book?.contracts.length ?? 0} running ${running.length} offers ${book?.offers.filter((o) => o.status === 'open').length ?? 0}` +
        ` contractShare ${((100 * reports.reduce((a, r) => a + (r.contractSold ?? 0), 0)) / output).toFixed(1)}%` +
        ` output ${toUnits(output).toFixed(0)} arrears ${Object.values(state.firms).filter((f) => f.arrears > 0).length}` +
        ` owed ${Math.round(Object.values(state.firms).reduce((a, f) => a + (f.owed ?? 0), 0) / 100)}$`,
    );
  }
}
const book = state.contracts;
if (book) {
  const by: Record<string, number> = {};
  for (const c of book.contracts) by[c.status] = (by[c.status] ?? 0) + 1;
  const reasons: Record<string, number> = {};
  for (const c of book.contracts) for (const h of c.history) reasons[h.reason] = (reasons[h.reason] ?? 0) + 1;
  const offers: Record<string, number> = {};
  for (const o of book.offers) offers[`${o.status}:${o.note ?? ''}`] = (offers[`${o.status}:${o.note ?? ''}`] ?? 0) + 1;
  const all = book.contracts;
  console.log(by, reasons, {
    fixed: all.filter((c) => c.pricing.type === 'fixed').length, indexed: all.filter((c) => c.pricing.type === 'indexed').length,
    prepaid: all.filter((c) => c.prepaid > 0).length, reserved: all.filter((c) => c.reserved).length,
    investment: all.filter((c) => c.weeks === 4).length, claims: book.claims.length,
  });
  for (const c of book.contracts.slice(0, Number(process.argv[5] ?? 3))) {
    console.log(c.id, c.seller, '->', c.buyer, c.product, toUnits(c.weekly), c.weeks, JSON.stringify(c.pricing), 'prepaid', c.prepaid, 'res', c.reserved, c.status, 'delivered', toUnits(c.delivered), 'billed', c.billed, 'short', toUnits(c.sellerShort), toUnits(c.buyerShort), 'pen', c.penaltiesCharged);
  }
}
