/** Turns raw game records into comparison tables. Returns are fractions of start capital. */
import { FIRMS } from '../../src/engine/config/world';
import { SECTOR_IDS } from '../../src/engine/types';
import { STRATEGIES } from '../strategies';
import { distribution, mean, quantile, type GameRecord } from './metrics';

const pct = (v: number, digits = 0) => `${(v * 100).toFixed(digits)}%`;
const k = (cents: number) => `${(cents / 100_000).toFixed(0)}`;
const table = (head: string[], rows: string[][]) =>
  [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');

type Results = Record<string, Record<string, GameRecord[]>>;

export function renderReport(header: string, configs: string[], strategies: string[], results: Results): string {
  const out: string[] = [header, ''];
  const label = (s: string) => STRATEGIES[s].label;
  const pick = (c: string) => results[c].hold ?? results[c][strategies[0]];

  out.push('### Zwrot strategii gracza: mediana (p10 … p90), udział gier ze stratą', '');
  out.push(table(['Strategia', ...configs], strategies.map((s) => [
    label(s),
    ...configs.map((c) => {
      const d = distribution(results[c][s].map((g) => g.returns.player));
      return `${pct(d.median)} (${pct(d.p10)} … ${pct(d.p90)}), strata ${pct(d.lossShare)}`;
    }),
  ])), '');

  out.push('### Wygrane gracza i średnie miejsce', '');
  out.push(table(['Strategia', ...configs], strategies.map((s) => [
    label(s),
    ...configs.map((c) => {
      const g = results[c][s];
      return `${pct(g.filter((r) => r.places.player === 1).length / g.length)} · ${mean(g.map((r) => r.places.player)).toFixed(2)} · ${mean(g.map((r) => r.trades)).toFixed(1)} zl./tydz.`;
    }),
  ])), '');

  out.push('### Rywale AI przy pasywnym graczu: mediana zwrotu, udział strat, wygrane', '');
  out.push(table(['Rywal', ...configs], (['kane', 'voss', 'crowe'] as const).map((id) => [
    id,
    ...configs.map((c) => {
      const g = pick(c);
      const d = distribution(g.map((r) => r.returns[id]));
      return `${pct(d.median)}, strata ${pct(d.lossShare)}, wygrane ${pct(g.filter((r) => r.places[id] === 1).length / g.length)}`;
    }),
  ])), '');

  out.push('### Wszyscy handlujący inwestorzy ze wszystkich gier', '');
  out.push(table(['Pomiar', ...configs], (() => {
    const all = (c: string) => strategies.flatMap((s) => results[c][s].flatMap((r) => [
      ...(s === 'hold' ? [] : [r.returns.player]), r.returns.kane, r.returns.voss, r.returns.crowe,
    ]));
    const d = configs.map((c) => distribution(all(c)));
    return [
      ['mediana', ...d.map((x) => pct(x.median, 1))],
      ['najgorszy', ...d.map((x) => pct(x.min, 1))],
      ['najlepszy', ...d.map((x) => pct(x.max, 1))],
      ['udział strat', ...d.map((x) => pct(x.lossShare, 1))],
    ];
  })()), '');

  out.push('### Gospodarka i wycena (gracz pasywny)', '');
  const rows: [string, (g: GameRecord[]) => string][] = [
    ['rentowność startowa: mediana spółek / tydz.', (g) => pct(quantile(Object.values(g[0].firmYield), 0.5), 2)],
    ['zwrot spółek kup-i-trzymaj: min … mediana … maks.', (g) => {
      const r = FIRMS.map((f) => mean(g.map((x) => x.firmReturn[f.id])));
      return `${pct(Math.min(...r))} … ${pct(quantile(r, 0.5))} … ${pct(Math.max(...r))}`;
    }],
    ['spółki ze stratą kup-i-trzymaj (średnio)', (g) => mean(g.map((x) => Object.values(x.firmReturn).filter((v) => v < 0).length)).toFixed(1)],
    ['pakiet 51% do 250 tys.: ile spółek', (g) => String(Object.values(g[0].cost51).filter((c) => c <= 25_000_000).length)],
    ['pakiet 51%: najtańszy / mediana / najdroższy (tys.)', (g) => {
      const c = Object.values(g[0].cost51);
      return `${k(Math.min(...c))} / ${k(quantile(c, 0.5))} / ${k(Math.max(...c))}`;
    }],
    ['spółki na progu majątkowym: start / udział spółko-tygodni', (g) => `${g[0].atFloorStart} / ${pct(mean(g.map((x) => x.floorShare)))}`],
    ['EBITDA/tydz. całej gospodarki: początek → koniec (tys.)', (g) => `${k(mean(g.map((x) => x.ebitdaEarly)))} → ${k(mean(g.map((x) => x.ebitdaLate)))}`],
    ['ceny: min … maks. (% bazy)', (g) => `${pct(mean(g.map((x) => Math.min(...Object.values(x.priceMin)))))} … ${pct(mean(g.map((x) => Math.max(...Object.values(x.priceMax)))))}`],
    ['ceny minimalne per sektor', (g) => SECTOR_IDS.map((s) => pct(mean(g.map((x) => x.priceMin[s])))).join(' / ')],
    ['stan techniczny na końcu: średni / najgorszy', (g) => `${pct(mean(g.map((x) => x.conditionEnd)))} / ${pct(mean(g.map((x) => x.conditionMin)))}`],
    ['konserwacja i magazyny łącznie (tys.)', (g) => `${k(mean(g.map((x) => x.maintenanceSpend)))} / ${k(mean(g.map((x) => x.storageSpend)))}`],
    ['spółki z zaległościami (średnio)', (g) => mean(g.map((x) => x.arrearsFirms)).toFixed(2)],
    ['spółki pod kontrolą na końcu', (g) => mean(g.map((x) => x.controlled)).toFixed(1)],
    ['konta na końcu: gospodarstwa / zewn. / fundusz / spółki (tys.)', (g) => ['households', 'external', 'marketFund', 'firms'].map((a) => k(mean(g.map((x) => x.system[a])))).join(' / ')],
    ['najniższe saldo rynku zewnętrznego (tys.)', (g) => k(Math.min(...g.map((x) => x.externalMin)))],
  ];
  out.push(table(['Pomiar', ...configs], rows.map(([name, f]) => [name, ...configs.map((c) => f(pick(c)))])), '');

  out.push('### Wartość stworzona przez wszystkie spółki (gracz pasywny, % wartości startowej)', '');
  const parts = ['dividends', 'firmCash', 'earnings', 'assets', 'inventory', 'upkeep', 'arrears', 'other'];
  const names = ['dywidendy', 'gotówka zatrzymana', 'wycena zysków', 'majątek', 'zapasy', 'zużycie', 'zaległości', 'pozostałe'];
  out.push(table(['Składnik', ...configs], parts.map((p, i) => [
    names[i],
    ...configs.map((c) => pct(mean(pick(c).map((g) => g.market[p] / g.market.startValue)), 1)),
  ])), '');

  out.push('### Źródła zwrotu gracza (średnio, % kapitału startowego)', '');
  const sources = ['dividends', 'firmCash', 'earnings', 'assets', 'inventory', 'upkeep', 'spread', 'slippage', 'total'];
  const sourceNames = ['dywidendy', 'got. spółek', 'zyski', 'majątek', 'zapasy', 'zużycie', 'spread', 'poślizg', 'RAZEM'];
  for (const c of configs) {
    out.push(`**${c}**`, '', table(['Strategia', ...sourceNames], strategies.filter((s) => s !== 'hold').map((s) => [
      label(s),
      ...sources.map((p) => pct(mean(results[c][s].map((g) => g.attribution[p])), 1)),
    ])), '');
  }
  return out.join('\n') + '\n';
}
