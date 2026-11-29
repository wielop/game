/** Dumps one game: prices, firm results and every AI decision. `npm run sim:trace -- <seed>` */
import { FIRMS } from '../src/engine/config/world';
import { ranking } from '../src/engine/scoring';
import { createGame, resolveTurn } from '../src/engine/turn';

const seed = process.argv[2] ?? 'demo';
let state = createGame({ scenarioId: 'energy-crisis', seed, balanceVersion: process.argv[3] });
const k = (cents: number) => (cents / 100_000).toFixed(1);
while (state.status === 'playing') {
  state = resolveTurn(state, []);
  const week = state.turn - 1;
  console.log(`\n--- tydzień ${week} ---`);
  console.log(
    FIRMS
      .map((f) => {
        const r = state.firms[f.id].reports.at(-1)!;
        const v = state.valuationHistory.at(-1)![f.id];
        return `${f.id.padEnd(10)} kurs ${k(v.price).padStart(5)}${v.atAssetFloor ? '*' : ' '} ebitda ${k(r.ebitda).padStart(6)} dyw ${k(r.dividends).padStart(6)} got ${k(r.cash).padStart(6)} ${r.limiting}`;
      })
      .join('\n'),
  );
  for (const d of state.decisions.filter((d) => d.turn === week)) {
    console.log(`  [${d.investorId}] ${d.reason ?? JSON.stringify(d.order)} -> ${d.filledShares ?? ''}`);
  }
  console.log(
    ranking(state.wealthHistory.at(-1)!, ['player', 'kane', 'voss', 'crowe'])
      .map((r) => `${r.place}. ${r.investorId} ${k(r.realizable)} (gotówka ${k(r.cash)}, papier ${k(r.paper)})`)
      .join(' | '),
  );
}
