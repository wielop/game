import { useState } from 'react';

import { profile } from '../../engine/corp/profile';
import { isShortage, supplied } from '../../engine/intelligence';
import { toUnits } from '../../engine/resources';
import { type NewsKind } from '../../engine/types';
import { LineChart } from '../components/Charts';
import { NewsList, Panel } from '../components/common';
import { demandIndex } from '../components/Situation';
import { useUi } from '../context';
import { NEWS_LABELS, percent, SECTOR_COLORS, sectorName } from '../format';

export function Intelligence() {
  const { game, rules, world } = useUi();
  const [kind, setKind] = useState<NewsKind | 'all'>('all');
  const [limit, setLimit] = useState(25);
  const weeks = game.sectorReports.slice(-12);
  const [mine, setMine] = useState(false);
  // Twelve lines are unreadable: charts show chosen sectors, at most the first six to start.
  const [picked, setPicked] = useState<string[]>(() => world.sectorIds.slice(0, 6));
  const charted = world.sectorIds.filter((s) => picked.includes(s));
  const flip = (s: string) => setPicked(picked.includes(s) ? picked.filter((x) => x !== s) : [...picked, s]);
  const kinds: NewsKind[] = game.world ? ['fact', 'forecast', 'warning', 'rumor'] : ['fact', 'forecast', 'warning'];
  const news = game.news
    .filter((n) => n.turn <= game.turn && (kind === 'all' || n.kind === kind))
    .filter((n) => !mine || n.firmIds.some((id) => (game.shares[id]?.player ?? 0) > 0))
    .sort((a, b) => b.turn - a.turn || b.importance - a.importance);

  return (
    <div className="screen">
      <Panel title="Ceny towarów">
        {world.sectorIds.length > 6 && (
          <div className="chips" role="group" aria-label="Sektory na wykresach">
            {world.sectorIds.map((s) => (
              <button type="button" key={s} className={picked.includes(s) ? 'on' : ''} aria-pressed={picked.includes(s)} onClick={() => flip(s)}>
                <i style={{ background: SECTOR_COLORS[s] }} />{sectorName(s)}
              </button>
            ))}
          </div>
        )}
        <LineChart
          title="Cena względem bazowej (100% = start)"
          labels={game.priceHistory.map((_, i) => (game.historyStart + i === 0 ? 'start' : `po t${game.historyStart + i}`))}
          format={(v) => percent(v)}
          series={charted.map((s) => ({
            id: s,
            name: sectorName(s),
            color: SECTOR_COLORS[s],
            values: game.priceHistory.map((p) => p[s] / rules.sectors[s].basePrice),
          }))}
        />
        <p className="muted">
          Ceny rosną, gdy dostawy nie pokrywają zamówień, i wracają do bazy stopniowo. Transakcje z danego tygodnia
          rozliczają się po cenie z jego początku.
        </p>
      </Panel>
      {game.world && game.sectorReports.length > 1 && (
        <>
          <Panel title="Popyt odbiorców końcowych">
            <LineChart
              title="Zamówienia wobec normalnych przy tych samych cenach"
              labels={game.sectorReports.map((w) => `t${w.energy.turn}`)}
              format={(v) => percent(v)}
              series={charted.filter((s) => demandIndex(game.sectorReports.at(-1)![s].finalDemand) !== undefined).map((s) => ({
                id: s,
                name: sectorName(s),
                color: SECTOR_COLORS[s],
                values: game.sectorReports.map((w) => demandIndex(w[s].finalDemand) ?? 1),
              }))}
            />
          </Panel>
          <Panel title="Produkcja w sektorach">
            <LineChart
              title="Produkcja wobec dzisiejszych mocy nominalnych"
              labels={game.sectorReports.map((w) => `t${w.energy.turn}`)}
              format={(v) => percent(v)}
              series={charted.map((s) => {
                const capacity = world.firms.filter((f) => f.sector === s).reduce((a, f) => a + profile(rules, game.firms[f.id]).units, 0);
                return {
                  id: s,
                  name: sectorName(s),
                  color: SECTOR_COLORS[s],
                  values: game.sectorReports.map((w) => toUnits(w[s].produced) / capacity),
                };
              })}
            />
          </Panel>
        </>
      )}
      {game.sectorReports.length > 0 && (
        <Panel title={`Niedobory: dostawy jako część zamówień${game.sectorReports.length > 12 ? ' (ostatnie 12 tygodni)' : ''}`}>
          <div className="scroll">
            <table className="heat">
              <thead><tr><th>Sektor</th>{weeks.map((w) => <th key={w.energy.turn}>t{w.energy.turn}</th>)}</tr></thead>
              <tbody>
                {world.sectorIds.map((s) => (
                  <tr key={s}>
                    <td>{sectorName(s)}</td>
                    {weeks.map((w) => {
                      const r = w[s];
                      const short = isShortage(r.desired, supplied(r));
                      return (
                        <td key={r.turn} className={`num ${short ? 'short' : ''}`} title={short ? r.chain.join(' → ') : 'Pełne dostawy'}>
                          {short ? `⚠ ${percent(supplied(r) / r.desired)}` : '✓'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Przyczyny ostatnich niedoborów</h3>
          {world.sectorIds.some((s) => game.sectorReports.at(-1)![s].chain.length > 0) ? (
            <ul className="plain">
              {world.sectorIds.filter((s) => game.sectorReports.at(-1)![s].chain.length > 0).map((s) => (
                <li key={s}>{game.sectorReports.at(-1)![s].chain.join(' → ')}</li>
              ))}
            </ul>
          ) : <p className="muted">W ostatnim tygodniu nie było niedoborów.</p>}
        </Panel>
      )}
      <Panel
        title="Serwis informacyjny"
        aside={
          <div className="chips" role="group" aria-label="Rodzaj informacji">
            <button type="button" className={kind === 'all' ? 'on' : ''} onClick={() => setKind('all')}>Wszystkie</button>
            {kinds.map((k) => <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{NEWS_LABELS[k]}</button>)}
            <button type="button" className={mine ? 'on' : ''} aria-pressed={mine} onClick={() => setMine(!mine)}>Dotyczy moich spółek</button>
          </div>
        }
      >
        <p className="muted"><b>Fakt</b> już się wydarzył. <b>Prognoza</b> i <b>ostrzeżenie</b> mogą się nie sprawdzić.</p>
        <NewsList items={news.slice(0, limit)} showWeek />
        {news.length > limit && <button type="button" onClick={() => setLimit(limit + 50)}>Pokaż starsze ({news.length - limit})</button>}
      </Panel>
    </div>
  );
}
