import { Fragment, useState } from 'react';
import { FIRMS } from '../../engine/config/world';
import { holding } from '../../engine/exchange';
import { SECTOR_IDS, type SectorId } from '../../engine/types';
import { Sparkline } from '../components/Charts';
import { Delta, FirmLink, Panel, SectorTag } from '../components/common';
import { TradeBox } from '../components/TradeBox';
import { useUi } from '../context';
import { money, percent, SECTOR_COLORS, sectorName } from '../format';

type SortKey = 'sector' | 'price' | 'change' | 'yield' | 'dividend' | 'free' | 'mine';

export function Market() {
  const { game, rules, pending } = useUi();
  const [filter, setFilter] = useState<SectorId | 'all'>('all');
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: 'sector', down: false });
  const [trading, setTrading] = useState<string | null>(null);
  const quotes = game.valuationHistory[game.valuationHistory.length - 1];

  const rows = FIRMS
    .map((firm, index) => {
      const price = quotes[firm.id].price;
      const previous = game.valuationHistory.at(-2)?.[firm.id].price ?? price;
      const last = game.firms[firm.id].reports.at(-1);
      return {
        ...firm,
        index,
        price,
        change: previous ? price / previous - 1 : 0,
        yield: price > 0 ? quotes[firm.id].normalizedEbitda / 100 / price : 0,
        dividend: last ? last.dividends / rules.market.sharesPerFirm : 0,
        free: holding(game, firm.id, 'marketFund'),
        mine: holding(game, firm.id, 'player'),
        volume: game.volumeHistory.at(-1)?.[firm.id] ?? 0,
        history: game.valuationHistory.map((v) => v[firm.id].price),
        floor: quotes[firm.id].atAssetFloor,
      };
    })
    .filter((r) => filter === 'all' || r.sector === filter)
    .sort((a, b) => {
      if (sort.key === 'sector') return (a.index - b.index) * (sort.down ? -1 : 1);
      return (a[sort.key] - b[sort.key]) * (sort.down ? -1 : 1);
    });

  /** `wide` columns are hidden on phones. */
  const header = (key: SortKey, label: string, hint?: string, wide = false) => (
    <th className={wide ? 'wide' : ''} aria-sort={sort.key === key ? (sort.down ? 'descending' : 'ascending') : 'none'}>
      <button type="button" title={hint} onClick={() => setSort({ key, down: sort.key === key ? !sort.down : key !== 'sector' })}>
        {label}{sort.key === key ? (sort.down ? ' ↓' : ' ↑') : ''}
      </button>
    </th>
  );

  return (
    <div className="screen">
      <Panel title="Rynek udziałów" testId="market">
        <div className="chips" role="group" aria-label="Filtr sektorów">
          <button type="button" className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>Wszystkie</button>
          {SECTOR_IDS.map((s) => (
            <button type="button" key={s} className={filter === s ? 'on' : ''} onClick={() => setFilter(s)}>
              <i style={{ background: SECTOR_COLORS[s] }} />{sectorName(s)}
            </button>
          ))}
        </div>
        <div className="scroll">
          <table className="market">
            <thead>
              <tr>
                {header('sector', 'Spółka')}
                {header('price', 'Kurs udziału', 'Wycena fundamentalna 1 ze 100 udziałów')}
                {header('change', 'Tydzień', undefined, true)}
                <th className="wide">Historia</th>
                {header('yield', 'Rentowność', 'Średni tygodniowy zysk operacyjny (4 tyg.) przypadający na udział, podzielony przez kurs', true)}
                {header('dividend', 'Dywidenda', 'Wypłata na udział w ostatnim tygodniu', true)}
                {header('free', 'Wolne', 'Udziały dostępne w Funduszu rynku', true)}
                <th className="wide" title="Udziały, które zmieniły właściciela w ostatnim tygodniu">Obrót</th>
                {header('mine', 'Twoje', undefined, true)}
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const order = pending.find((o) => o.firmId === r.id && o.type !== 'policy');
                return (
                  <Fragment key={r.id}>
                    <tr className={r.mine > 0 ? 'me' : ''}>
                      <td><div className="firm-cell"><FirmLink firmId={r.id} /><SectorTag sector={r.sector} /></div></td>
                      <td className="num">
                        {money(r.price)}
                        {r.floor && <abbr title="Kurs wyznacza wartość majątku, nie zyski: słabsze wyniki go nie obniżą, dopóki nie przekroczą progu.">majątek</abbr>}
                      </td>
                      <td className="num wide"><Delta value={r.change} /></td>
                      <td className="wide"><Sparkline values={r.history} color={SECTOR_COLORS[r.sector]} /></td>
                      <td className="num wide">{percent(r.yield, 1)}</td>
                      <td className="num wide">{r.dividend ? money(r.dividend) : '—'}</td>
                      <td className="num wide">{r.free}</td>
                      <td className="num wide">{r.volume}</td>
                      <td className="num wide">{r.mine || '—'}</td>
                      <td>
                        <button
                          type="button"
                          className={order ? 'queued' : ''}
                          disabled={game.status !== 'playing'}
                          aria-expanded={trading === r.id}
                          onClick={() => setTrading(trading === r.id ? null : r.id)}
                          data-testid={`trade-open-${r.id}`}
                        >
                          {trading === r.id ? 'Zamknij' : order ? 'Zlecone ✓' : 'Handluj'}
                        </button>
                      </td>
                    </tr>
                    {trading === r.id && (
                      <tr className="trade-row"><td colSpan={10}><TradeBox firmId={r.id} /></td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted">
          Kurs wynika wyłącznie z wyników i majątku spółki ({rules.valuation.ebitdaMultiple} × średni tygodniowy zysk
          operacyjny lub {percent(rules.valuation.ppeFloor)} majątku produkcyjnego, plus gotówka i{' '}
          {percent(rules.valuation.inventoryHaircut)} zapasów, minus zaległości
          {rules.maintenance.enabled ? ' i koszt odrobienia zaniedbanej konserwacji' : ''}). Transakcje go nie przesuwają.
        </p>
      </Panel>
    </div>
  );
}
