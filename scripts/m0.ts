/** M0 gate: physical economy of the reference scenario versus stress_test.py. */
import { readFileSync } from 'node:fs';
import { toUnits } from '../src/engine/resources';
import { totalMoney } from '../src/engine/ledger';
import { runScenario } from '../src/engine/turn';
import { SECTOR_IDS } from '../src/engine/types';

const csv = readFileSync(new URL('../tests/fixtures/reference_stress_test.csv', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map((l) => l.split(','));
const [header, ...rows] = csv;

let worst = 0;
for (const [name, scenarioId] of [
  ['baseline', 'reference-baseline'],
  ['energy_shock', 'reference-shock'],
] as const) {
  const state = runScenario({ scenarioId, seed: 'm0' });
  console.log(`\n=== ${name} ===  (produkcja / cena po tygodniu w tys. $)`);
  console.log('tydz. ' + SECTOR_IDS.map((s) => s.padStart(16)).join(''));
  for (const week of state.sectorReports) {
    const turn = week.energy.turn;
    const row = rows.find((r) => r[0] === name && Number(r[1]) === turn)!;
    const cells = SECTOR_IDS.map((s) => {
      const output = toUnits(week[s].produced);
      const quote = week[s].nextPrice / 100_000;
      worst = Math.max(
        worst,
        Math.abs(output - Number(row[header.indexOf(`${s}_output`)])),
        Math.abs(quote - Number(row[header.indexOf(`${s}_quote`)])),
      );
      return `${output.toFixed(2)}/${quote.toFixed(3)}`.padStart(16);
    });
    console.log(String(turn).padStart(5) + ' ' + cells.join(''));
  }
  console.log(
    `transakcji w księdze: ${state.ledger.length}, suma pieniędzy: ${totalMoney(state.accounts) / 100} $ (start: ${totalMoney(state.openingAccounts) / 100} $)`,
  );
}
console.log(`\nNajwiększe odchylenie od stress_test_results.csv: ${worst.toFixed(6)}`);
if (worst > 0.001) process.exit(1);
