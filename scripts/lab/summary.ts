/** One line per configuration of a screening run. `npx tsx scripts/lab/summary.ts <name>` */
import { readFileSync } from 'node:fs';
import { mean, quantile, type GameRecord } from './metrics';

const data = JSON.parse(readFileSync(new URL(`../../reports/lab/${process.argv[2]}.json`, import.meta.url), 'utf8')) as {
  results: Record<string, Record<string, GameRecord[]>>;
};
const strategies = Object.keys(Object.values(data.results)[0]).filter((s) => s !== 'hold');
const p = (v: number) => (v * 100).toFixed(0);
console.log(`konfiguracja | mediana% (strata%): ${strategies.join(' | ')} || AI k/v/c med | strat% | pakiet51≤250k | próg% | rent.% | spółki≤0 | stan% | EBITDA pocz>kon | zaległ. | ceny min>max | zwrot spółek min>max`);
for (const [config, r] of Object.entries(data.results)) {
  const cells = strategies.map((s) => {
    const v = r[s].map((g) => g.returns.player);
    return `${p(quantile(v, 0.5))}(${p(v.filter((x) => x < 0).length / v.length)})`;
  });
  const h = r.hold;
  const all = strategies.flatMap((s) => r[s].map((g) => g.returns.player));
  const firm = Object.keys(h[0].firmReturn).map((id) => mean(h.map((g) => g.firmReturn[id])));
  console.log([
    config.padEnd(16), cells.join(' | '), '',
    (['kane', 'voss', 'crowe'] as const).map((i) => p(quantile(h.map((g) => g.returns[i]), 0.5))).join('/'),
    p(all.filter((x) => x < 0).length / all.length),
    Object.values(h[0].cost51).filter((c) => c <= 25_000_000).length,
    p(mean(h.map((g) => g.floorShare))),
    (quantile(Object.values(h[0].firmYield), 0.5) * 100).toFixed(2),
    Object.values(h[0].firmYield).filter((y) => y <= 0).length,
    p(mean(h.map((g) => g.conditionEnd))),
    `${(mean(h.map((g) => g.ebitdaEarly)) / 100_000).toFixed(0)}>${(mean(h.map((g) => g.ebitdaLate)) / 100_000).toFixed(0)}`,
    mean(h.map((g) => g.arrearsFirms)).toFixed(1),
    `${p(mean(h.map((g) => Math.min(...Object.values(g.priceMin)))))}>${p(mean(h.map((g) => Math.max(...Object.values(g.priceMax)))))}`,
    `${p(Math.min(...firm))}>${p(Math.max(...firm))}`,
  ].join(' | '));
}
