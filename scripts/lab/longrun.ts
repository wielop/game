/**
 * Stability of a career (no time limit): system accounts, infrastructure,
 * profitability, ownership, prices, engine speed and save size.
 *
 *   npx tsx scripts/lab/longrun.ts <config> <weeks to observe> [strategy] [seeds]
 */
import { getBalance } from '../../src/engine/config/versions';
import { FIRMS } from '../../src/engine/config/world';
import { isShortage } from '../../src/engine/intelligence';
import { FULL_CONDITION } from '../../src/engine/maintenance';
import { serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { INVESTOR_IDS, SECTOR_IDS } from '../../src/engine/types';
import { playerOrders } from '../strategies';
import { register } from './configs';
import { mean } from './metrics';

const [spec = 'bal01', turnsArg = '520', strategy = 'hold', seedsArg = '1'] = process.argv.slice(2);
const version = register(spec);
const balance = getBalance(version);
const turns = Number(turnsArg);
const seeds = Number(seedsArg);
const k = (c: number) => Math.round(c / 100_000);

const runs = Array.from({ length: seeds }, (_, i) => {
  let state = createGame({ scenarioId: 'energy-crisis', seed: `long-${i}`, balanceVersion: version, turns: null });
  const play = playerOrders(strategy);
  const times: number[] = [];
  const checkpoints = new Set([1, 12, 52, 104, 156, 260, 520, 1040, 1560, 2080, turns].filter((w) => w <= turns));
  const rows: Record<string, number | string>[] = [];
  let externalShort: number | undefined;
  while (state.turn <= turns) {
    const orders = play(state);
    const started = performance.now();
    state = resolveTurn(state, orders);
    times.push(performance.now() - started);
    const week = state.turn - 1;
    const sectors = state.sectorReports.at(-1)!;
    // The external account has run dry once it cannot order what it wants.
    const external = state.ledger.filter((t) => t.turn === week && t.from === 'external').reduce((a, t) => a + t.amount, 0);
    if (externalShort === undefined && state.accounts.external < external * 1.0 + 1) externalShort = week;
    if (!checkpoints.has(week)) continue;
    const valuations = Object.values(state.valuationHistory.at(-1)!);
    const reports = FIRMS.map((f) => state.firms[f.id].reports.at(-1)!);
    const wealth = state.wealthHistory.at(-1)!.values;
    const investors = INVESTOR_IDS.map((id) => wealth[id].realizable);
    const ebitda = reports.reduce((a, r) => a + r.ebitda, 0);
    rows.push({
      tydz: week,
      zewn: k(state.accounts.external),
      gosp: k(state.accounts.households),
      fundusz: k(state.accounts.marketFund),
      spolki: k(FIRMS.reduce((a, f) => a + state.accounts[f.id], 0)),
      inwestorzy: k(INVESTOR_IDS.reduce((a, id) => a + state.accounts[id], 0)),
      EBITDA: k(ebitda),
      'rent%': valuations.some((v) => v.equity > 0) ? +((ebitda / valuations.reduce((a, v) => a + v.equity, 0)) * 100).toFixed(2) : '—',
      'majątek ks.': k(FIRMS.reduce((a, f) => a + state.firms[f.id].ppe, 0)),
      'limit<100': FIRMS.filter((f) => state.firms[f.id].policy.outputLimitPct < 100).length,
      'stan min%': Math.round(Math.min(...FIRMS.map((f) => state.firms[f.id].condition)) / 10_000),
      'stan%': +(mean(FIRMS.map((f) => state.firms[f.id].condition / FULL_CONDITION)) * 100).toFixed(0),
      'prod stali': +(sectors.steel.produced / 1e6).toFixed(1),
      'prod bud': +(sectors.construction.produced / 1e6).toFixed(1),
      braki: SECTOR_IDS.filter((s) => isShortage(sectors[s].desired, sectors[s].delivered)).length,
      'ceny%': `${Math.round(Math.min(...SECTOR_IDS.map((s) => state.prices[s] / balance.sectors[s].basePrice)) * 100)}-${Math.round(Math.max(...SECTOR_IDS.map((s) => state.prices[s] / balance.sectors[s].basePrice)) * 100)}`,
      'udz. inwest%': +(mean(FIRMS.map((f) => 100 - (state.shares[f.id].marketFund ?? 0)))).toFixed(0),
      'firmy bez wolnych': FIRMS.filter((f) => !state.shares[f.id].marketFund).length,
      kontrolowane: Object.values(state.firms).filter((f) => f.controller).length,
      'lider% majątku inw': Math.round((Math.max(...investors) / investors.reduce((a, b) => a + b, 0)) * 100),
      'majątek lidera': k(Math.max(...investors)),
      zaległości: FIRMS.filter((f) => state.firms[f.id].arrears > 0).length,
    });
  }
  const text = serializeSave({ state, pending: [] });
  const saveStart = performance.now();
  serializeSave({ state, pending: [] });
  const serialize = performance.now() - saveStart;
  const window = Math.max(1, Math.floor(times.length / 10));
  return {
    rows,
    externalShort,
    perf: {
      firstMs: mean(times.slice(0, window)),
      lastMs: mean(times.slice(-window)),
      totalS: times.reduce((a, b) => a + b, 0) / 1000,
      saveMB: text.length / 1e6,
      serializeMs: serialize,
      transactions: state.ledger.length,
    },
  };
});

console.log(`\n## ${balance.label}, kariera obserwowana ${turns} tygodni, gracz: ${strategy}, seedów: ${seeds}\n`);
const columns = Object.keys(runs[0].rows[0]);
console.log(`| ${columns.join(' | ')} |\n|${columns.map(() => '---').join('|')}|`);
for (const row of runs[0].rows) console.log(`| ${columns.map((c) => row[c]).join(' | ')} |`);
const p = runs.map((r) => r.perf);
console.log(
  `\nRynek zewnętrzny przestaje pokrywać zamówienia: ${runs.map((r) => (r.externalShort ? `tydz. ${r.externalShort}` : 'nigdy')).join(', ')}. ` +
    `Tura: ${mean(p.map((x) => x.firstMs)).toFixed(0)} ms na początku, ${mean(p.map((x) => x.lastMs)).toFixed(0)} ms na końcu; cała gra ${mean(p.map((x) => x.totalS)).toFixed(1)} s; ` +
    `zapis ${mean(p.map((x) => x.saveMB)).toFixed(2)} MB (serializacja ${mean(p.map((x) => x.serializeMs)).toFixed(0)} ms); transakcji ${Math.round(mean(p.map((x) => x.transactions)))}.`,
);
