import { Fragment, useState } from 'react';
import { fundQuotes } from '../../engine/capital/fund';
import { FIRMS } from '../../engine/config/world';
import { holding } from '../../engine/exchange';
import { SECTOR_IDS, type SectorId } from '../../engine/types';
import { Delta, FirmLink, Panel, SectorTag } from '../components/common';
import { MarketDesk, OfferInbox } from '../components/MarketDesk';
import { useUi } from '../context';
import { money, percent, SECTOR_COLORS, sectorName } from '../format';

export function CapitalMarket() {
  const { game, rules, pending } = useUi();
  const [filter, setFilter] = useState<SectorId | 'all'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const values = game.valuationHistory.at(-1)!;
  const market = game.market!;
  const stale = rules.exchange!.staleAfter;

  return (
    <div className="screen">
      <Panel title="Oferty pakietowe do Ciebie">
        <OfferInbox />
      </Panel>
      <Panel title="Rynek kapitałowy" testId="market">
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
                <th>Spółka</th>
                <th title="Szacunek z publicznych danych o zyskach i majątku">Wycena</th>
                <th className="wide" title="Cena ostatniej aukcji">Ostatni kurs</th>
                <th className="wide">Kurs / wycena</th>
                <th className="wide" title="Najlepsza oferta kupna i sprzedaży funduszu w tym tygodniu oraz spread między nimi">Fundusz</th>
                <th className="wide" title="Udziały, które fundusz sprzeda w tym tygodniu, i obrót z ostatniego tygodnia">Dostępne</th>
                <th>Twoje</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {FIRMS.filter((f) => filter === 'all' || f.sector === filter).map((firm) => {
                const value = values[firm.id];
                const last = market.last[firm.id];
                const age = last ? game.turn - 1 - last.turn : undefined;
                const fund = fundQuotes(rules, game, firm.id);
                const order = pending.find((o) => o.firmId === firm.id && o.type !== 'policy');
                const mine = holding(game, firm.id, 'player');
                return (
                  <Fragment key={firm.id}>
                    <tr className={mine > 0 ? 'me' : ''}>
                      <td><div className="firm-cell"><FirmLink firmId={firm.id} /><SectorTag sector={firm.sector} /></div></td>
                      <td className="num">
                        {money(value.price)}
                        {value.atAssetFloor && <abbr title="Wycenę wyznacza majątek, nie zyski.">majątek</abbr>}
                      </td>
                      <td className="num wide">
                        {last ? money(last.price) : '—'}
                        <span className="muted block">
                          {last ? `t${last.turn}${age! >= stale ? ' · nieaktualny' : ''}` : 'brak transakcji'}
                        </span>
                      </td>
                      <td className="num wide">{last && age! < stale ? <Delta value={last.price / Math.max(1, value.price) - 1} /> : '—'}</td>
                      <td className="num wide">
                        <span className="block">sprzeda {fund.asks[0] ? money(fund.asks[0].price) : '—'}</span>
                        <span className="block">kupi {fund.bids[0] ? money(fund.bids[0].price) : '—'}</span>
                        <span className="muted block">
                          {fund.asks[0] && fund.bids[0] ? `spread ${percent((fund.asks[0].price - fund.bids[0].price) / Math.max(1, value.price))}` : 'bez spreadu'}
                        </span>
                      </td>
                      <td className="num wide">
                        {fund.asks.reduce((n, q) => n + q.shares, 0)} ud.
                        <span className="muted block">obrót {game.volumeHistory.at(-1)?.[firm.id] ?? 0}</span>
                      </td>
                      <td className="num">{mine || '—'}</td>
                      <td>
                        <button
                          type="button"
                          className={order ? 'queued' : ''}
                          disabled={game.status !== 'playing'}
                          aria-expanded={open === firm.id}
                          onClick={() => setOpen(open === firm.id ? null : firm.id)}
                          data-testid={`trade-open-${firm.id}`}
                        >
                          {open === firm.id ? 'Zamknij' : order ? 'Zlecone ✓' : 'Handluj'}
                        </button>
                      </td>
                    </tr>
                    {open === firm.id && <tr className="trade-row"><td colSpan={8}><MarketDesk firmId={firm.id} /></td></tr>}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted">
          <b>Wycena</b> to szacunek wartości z publicznych danych; <b>kurs</b> powstaje tylko z transakcji. Brak transakcji
          nie zmienia kursu. Ranking liczy wycenę, więc mała transakcja po wysokiej cenie nikogo nie wzbogaca.
        </p>
      </Panel>
    </div>
  );
}
