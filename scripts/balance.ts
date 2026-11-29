/**
 * Headless balance harness: every strategy plays the crisis scenario against the
 * three AI investors on many seeds. `npm run sim:balance -- [runs]`
 * Writes reports/balance.json and reports/balance.md.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { BALANCE } from '../src/engine/config/balance';
import { SCENARIOS } from '../src/engine/config/scenarios';
import { sellProceeds } from '../src/engine/exchange';
import { ranking } from '../src/engine/scoring';
import { runScenario } from '../src/engine/turn';
import { INVESTOR_IDS, SECTOR_IDS, type GameState } from '../src/engine/types';
import { playerOrders, STRATEGIES } from './strategies';

const runs = Number(process.argv[2] ?? 100);
// Sensitivity switches for parameters added on top of CODEX_SPEC (see DECISION_LOG).
if (process.env.DEMAND_NOISE !== undefined) {
  SCENARIOS['energy-crisis'].demandNoise = Number(process.env.DEMAND_NOISE);
}
if (process.env.STANDARD_PAYOUT !== undefined) {
  BALANCE.dividends.payout.standard = Number(process.env.STANDARD_PAYOUT);
}
const money = (c: number) => `${(c / 100_000).toFixed(1)}k`;
const share = (v: number) => `${(v * 100).toFixed(0)}%`;
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const quantile = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(q * v.length))];

interface Summary {
  strategy: string;
  label: string;
  mean: number;
  median: number;
  p10: number;
  p90: number;
  winRate: number;
  place: number;
  ordersPerWeek: number;
  rationed: number;
  maxPosition: number;
  aiMean: Record<string, number>;
  aiWins: Record<string, number>;
}

function analyse(name: string): { summary: Summary; games: GameState[] } {
  const games = Array.from({ length: runs }, (_, i) =>
    runScenario({ scenarioId: 'energy-crisis', seed: `balance-${i}` }, playerOrders(name)),
  );
  const finals = games.map((g) => g.wealthHistory.at(-1)!.values);
  const places = games.map((g) => ranking(g.wealthHistory.at(-1)!, [...INVESTOR_IDS]));
  const trades = games.flatMap((g) => g.decisions.filter((d) => d.investorId === 'player'));
  const player = finals.map((f) => f.player.realizable);
  return {
    games,
    summary: {
      strategy: name,
      label: STRATEGIES[name].label,
      mean: mean(player),
      median: quantile(player, 0.5),
      p10: quantile(player, 0.1),
      p90: quantile(player, 0.9),
      winRate: places.filter((p) => p.find((r) => r.investorId === 'player')!.place === 1).length / runs,
      place: mean(places.map((p) => p.find((r) => r.investorId === 'player')!.place)),
      ordersPerWeek: trades.length / (runs * 12),
      rationed: trades.filter((d) => d.order.type === 'buy' && (d.filledShares ?? 0) < d.order.shares).length / runs,
      maxPosition: mean(
        games.map((g) => Math.max(0, ...BALANCE.firms.map((f) => g.shares[f.id].player ?? 0))),
      ),
      aiMean: Object.fromEntries(['kane', 'voss', 'crowe'].map((id) => [id, mean(finals.map((f) => f[id as 'kane'].realizable))])),
      aiWins: Object.fromEntries(
        ['kane', 'voss', 'crowe'].map((id) => [id, places.filter((p) => p.find((r) => r.investorId === id)!.place === 1).length / runs]),
      ),
    },
  };
}

const started = performance.now();
const only = process.argv[3]?.split(',') ?? Object.keys(STRATEGIES);
const results = only.map(analyse);
const lines: string[] = [];
const out = (s = '') => lines.push(s);

out(`Konfiguracja balansu ${BALANCE.version}, scenariusz energy-crisis, ${runs} seedów na strategię, szum popytu ±${SCENARIOS['energy-crisis'].demandNoise * 100}%.`);
out('');
out('| Strategia gracza | średnia | mediana | p10 | p90 | wygrane | śr. miejsce | zlec./tydz. | obcięte zlec./grę | maks. pakiet |');
out('|---|---|---|---|---|---|---|---|---|---|');
for (const { summary: s } of results) {
  out(`| ${s.label} | ${money(s.mean)} | ${money(s.median)} | ${money(s.p10)} | ${money(s.p90)} | ${share(s.winRate)} | ${s.place.toFixed(2)} | ${s.ordersPerWeek.toFixed(2)} | ${s.rationed.toFixed(2)} | ${s.maxPosition.toFixed(0)} |`);
}
out('');
out('| Przeciwko strategii | Kane śr. | Kane wygrane | Voss śr. | Voss wygrane | Crowe śr. | Crowe wygrane |');
out('|---|---|---|---|---|---|---|');
for (const { summary: s } of results) {
  out(`| ${s.label} | ${money(s.aiMean.kane)} | ${share(s.aiWins.kane)} | ${money(s.aiMean.voss)} | ${share(s.aiWins.voss)} | ${money(s.aiMean.crowe)} | ${share(s.aiWins.crowe)} |`);
}

// Economy, measured on the games with a passive player.
const base = results[0].games;
out('');
out('### Gospodarka (gracz pasywny)');
out('');
out('| Sektor | cena min | cena maks | niedobór w tyg. 4–6 (dostawy/zamówienia) | EBITDA sektora / 12 tyg. | powrót ceny do ±2% bazy (tydzień) |');
out('|---|---|---|---|---|---|');
for (const s of SECTOR_IDS) {
  const basePrice = BALANCE.sectors[s].basePrice;
  const prices = base.flatMap((g) => g.priceHistory.map((p) => p[s]));
  const fill = mean(base.flatMap((g) => g.sectorReports.slice(3, 6).map((w) => w[s].delivered / w[s].desired)));
  const ebitda = mean(
    base.map((g) => BALANCE.firms.filter((f) => f.sector === s).reduce((t, f) => t + g.firms[f.id].reports.reduce((a, r) => a + r.ebitda, 0), 0)),
  );
  const recovery = base.map((g) => {
    const week = g.priceHistory.findIndex((p, i) => i >= 7 && Math.abs(p[s] / basePrice - 1) <= 0.02);
    return week < 0 ? 13 : week;
  });
  out(`| ${BALANCE.sectors[s].name} | ${share(Math.min(...prices) / basePrice)} | ${share(Math.max(...prices) / basePrice)} | ${share(fill)} | ${money(ebitda)} | ${quantile(recovery, 0.5)} |`);
}

out('');
out('### Zakup w tygodniu 1 i trzymanie do końca (bez spreadu, mediana)');
out('');
out('| Spółka | kurs start | kurs koniec | dywidendy na udział | zwrot łączny | zwrot tyg.4→7 | zwrot tyg.7→11 |');
out('|---|---|---|---|---|---|---|');
for (const f of BALANCE.firms) {
  const ret = (g: GameState, from: number, to: number) => {
    const a = g.valuationHistory[from - 1][f.id].price;
    const b = g.valuationHistory[to - 1][f.id].price;
    const div = g.firms[f.id].reports.filter((r) => r.turn >= from && r.turn < to).reduce((t, r) => t + r.dividends / 100, 0);
    return (b + div) / a - 1;
  };
  const start = base[0].valuationHistory[0][f.id].price;
  const end = quantile(base.map((g) => g.valuationHistory.at(-1)![f.id].price), 0.5);
  const div = quantile(base.map((g) => g.firms[f.id].reports.reduce((t, r) => t + r.dividends / 100, 0)), 0.5);
  out(`| ${f.name} | ${money(start)} | ${money(end)} | ${money(div)} | ${share(quantile(base.map((g) => ret(g, 1, 13)), 0.5))} | ${share(quantile(base.map((g) => ret(g, 4, 7)), 0.5))} | ${share(quantile(base.map((g) => ret(g, 7, 11)), 0.5))} |`);
}

const traded = mean(base.map((g) => g.volumeHistory.reduce((t, w) => t + Object.values(w).reduce((a, b) => a + b, 0), 0) / 12));
const held = mean(base.map((g) => mean(BALANCE.firms.map((f) => 100 - (g.shares[f.id].marketFund ?? 0)))));
const control = mean(base.map((g) => Object.values(g.firms).filter((f) => f.controller).length));
const fundCash = Math.min(...results.flatMap((r) => r.games.map((g) => g.accounts.marketFund)));
const external = mean(base.map((g) => g.openingAccounts.external - g.accounts.external));
const arrears = results.reduce((t, r) => t + r.games.filter((g) => Object.values(g.firms).some((f) => f.reports.some((x) => x.arrears > 0))).length, 0);
out('');
out(`- Średni obrót: ${traded.toFixed(1)} udziałów/tydz. (tylko AI); udział inwestorów w akcjonariacie na końcu: ${held.toFixed(1)}%; spółek pod kontrolą: ${control.toFixed(2)}.`);
out(`- Rynek zewnętrzny oddaje netto ${money(external)} w 12 tygodni (z puli 12 000k).`);
out(`- Minimalna gotówka funduszu rynku na końcu dowolnej gry: ${money(fundCash)}.`);
out(`- Gry z zaległościami płatniczymi którejkolwiek spółki: ${arrears} z ${runs * results.length}.`);
out(`- Czas obliczeń: ${((performance.now() - started) / 1000).toFixed(1)} s dla ${runs * results.length} gier.`);

// Sensitivity: would control pay off if a majority block were marked without price impact?
out('');
out('### Wrażliwość: wycena pakietu większościowego (decyzja otwarta D-09)');
out('');
out('| Uczestnik | wynik obecny (pełny poślizg) | gdyby pakiet ≥51 liczyć po kursie − 2% |');
out('|---|---|---|');
for (const { summary: s, games } of results.filter((r) => ['monopolist', 'control', 'hold'].includes(r.summary.strategy))) {
  const id = s.strategy === 'hold' ? 'kane' : 'player';
  const current = mean(games.map((g) => g.wealthHistory.at(-1)!.values[id].realizable));
  const alternative = mean(
    games.map((g) => {
      const quotes = g.valuationHistory.at(-1)!;
      return BALANCE.firms.reduce((total, f) => {
        const shares = g.shares[f.id][id] ?? 0;
        if (shares === 0) return total;
        const price = quotes[f.id].price;
        return total + (shares >= BALANCE.market.controlThreshold ? Math.round(shares * price * 0.98) : sellProceeds(price, shares));
      }, g.accounts[id]);
    }),
  );
  out(`| ${s.strategy === 'hold' ? 'Marcus Kane (gracz pasywny)' : s.label} | ${money(current)} | ${money(alternative)} |`);
}

mkdirSync(new URL('../reports/', import.meta.url), { recursive: true });
writeFileSync(new URL('../reports/balance.md', import.meta.url), lines.join('\n') + '\n');
writeFileSync(new URL('../reports/balance.json', import.meta.url), JSON.stringify(results.map((r) => r.summary), null, 2));
console.log(lines.join('\n'));
