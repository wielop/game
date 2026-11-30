import { OfferingList } from '../components/Offerings';
import { fundAsk } from '../../engine/capital/tender';
import { controlNeeded } from '../../engine/shares';
import { TenderList } from '../components/Tenders';
import { Fragment, useState } from 'react';
import { fundBlockPrice, fundQuotes } from '../../engine/capital/fund';
import { holding } from '../../engine/exchange';
import { institutionalBid } from '../../engine/institutions';
import { type SectorId } from '../../engine/types';
import { Delta, FirmLink, Panel, SectorTag } from '../components/common';
import { MarketDesk, OfferInbox } from '../components/MarketDesk';
import { useUi } from '../context';
import { compact, money, percent, SECTOR_COLORS, sectorName, signedPercent } from '../format';

/** The last trade against today's valuation, in words: it is not a gain or a loss. */
const againstValue = (gap: number): string =>
  Math.abs(gap) < 0.0005 ? 'równo z wyceną' : `${percent(Math.abs(gap), 1)} ${gap < 0 ? 'poniżej' : 'powyżej'} wyceny`;

type SortKey = 'sector' | 'cap' | 'yield' | 'change' | 'liquidity' | 'mine';

const SORTS: [SortKey, string][] = [
  ['sector', 'sektora'], ['cap', 'kapitalizacji'], ['yield', 'rentowności'], ['change', 'zmiany wyceny (4 tyg.)'],
  ['liquidity', 'płynności (obrót 8 tyg.)'], ['mine', 'Twoich udziałów'],
];

const WATCHED = 'capital-wars.watched';

/** A viewer's own list; losing it changes nothing in the game. */
function useWatched(): [Set<string>, (id: string) => void] {
  const [watched, setWatched] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(WATCHED) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const toggle = (id: string) => {
    const next = new Set(watched);
    if (!next.delete(id)) next.add(id);
    setWatched(next);
    try {
      localStorage.setItem(WATCHED, JSON.stringify([...next]));
    } catch {
      /* The list stays for this visit. */
    }
  };
  return [watched, toggle];
}

export function CapitalMarket() {
  const { game, rules, pending, world } = useUi();
  const [filter, setFilter] = useState<SectorId | 'all'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortKey>('sector');
  const [only, setOnly] = useState<'all' | 'affordable' | 'watched' | 'mine'>('all');
  const [watched, toggle] = useWatched();
  const values = game.valuationHistory.at(-1)!;
  const market = game.market!;
  const stale = rules.exchange!.staleAfter;
  const cash = game.accounts.player;
  const controlOf = (id: string) => controlNeeded(rules, game.firms[id]);

  /** What the missing shares of a controlling block would cost from the fund today. */
  const controlCost = (id: string) => {
    const need = Math.max(0, controlOf(id) - holding(game, id, 'player'));
    // With several institutions control is bought by a bid to all of them.
    if (rules.savings) return need * (institutionalBid(rules, game, id, need, 'player')?.price ?? Number.MAX_SAFE_INTEGER);
    return need * (rules.ventures ? fundAsk(rules, game, id, need, 'player') : fundBlockPrice(values[id].price, need));
  };
  const recent = game.volumeHistory.slice(-8);
  const key: Record<SortKey, (id: string, index: number) => number> = {
    sector: (_id, index) => -index,
    cap: (id) => values[id].equity,
    yield: (id) => values[id].normalizedEbitda / Math.max(1, values[id].equity),
    change: (id) => values[id].price / Math.max(1, game.valuationHistory.at(-5)?.[id]?.price ?? values[id].price),
    liquidity: (id) => recent.reduce((a, w) => a + (w[id] ?? 0), 0),
    mine: (id) => holding(game, id, 'player'),
  };
  const text = search.trim().toLowerCase();
  const rows = world.firms
    .map((firm, index) => ({ ...firm, rank: key[sort](firm.id, index) }))
    .filter((f) => filter === 'all' || f.sector === filter)
    .filter((f) => !text || f.name.toLowerCase().includes(text))
    .filter((f) =>
      only === 'all' ||
      (only === 'watched' && watched.has(f.id)) ||
      (only === 'mine' && holding(game, f.id, 'player') > 0) ||
      (only === 'affordable' && holding(game, f.id, 'player') < controlOf(f.id) && (rules.savings !== undefined || holding(game, f.id, 'marketFund') >= controlOf(f.id) - holding(game, f.id, 'player')) && controlCost(f.id) <= cash))
    .sort((a, b) => b.rank - a.rank);

  return (
    <div className="screen">
      <Panel title="Oferty pakietowe do Ciebie">
        <OfferInbox />
      </Panel>
      {rules.ventures && (game.offerings?.length ?? 0) > 0 && (
        <Panel title="Emisje i debiuty"><OfferingList /></Panel>
      )}
      {rules.ventures && (game.tenders?.length ?? 0) > 0 && (
        <Panel title="Wezwania do sprzedaży"><TenderList /></Panel>
      )}
      <Panel title="Rynek kapitałowy" testId="market">
        <div className="chips" role="group" aria-label="Filtr sektorów">
          <button type="button" className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>Wszystkie</button>
          {world.sectorIds.map((s) => (
            <button type="button" key={s} className={filter === s ? 'on' : ''} onClick={() => setFilter(s)}>
              <i style={{ background: SECTOR_COLORS[s] }} />{sectorName(s)}
            </button>
          ))}
        </div>
        <div className="market-tools">
          <label>Szukaj spółki
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="np. Union" data-testid="market-search" />
          </label>
          <label>Sortuj według
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} data-testid="market-sort">
              {SORTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <div className="chips" role="group" aria-label="Zakres listy">
            {([['all', 'Cała lista'], ['affordable', 'Mogę przejąć'], ['watched', 'Obserwowane'], ['mine', 'Moje']] as const).map(([id, label]) => (
              <button type="button" key={id} className={only === id ? 'on' : ''} onClick={() => setOnly(id)} data-testid={`only-${id}`}>{label}</button>
            ))}
          </div>
        </div>
        {only === 'affordable' && <p className="muted">{rules.savings
          ? 'Spółki, w których brakujące do kontroli udziały instytucje oddałyby w wezwaniu za posiadaną dziś gotówkę (rozliczenie w kolejnym tygodniu).'
          : 'Spółki, w których brakujące do kontroli udziały możesz dziś kupić od funduszu pewnym pakietem za posiadaną gotówkę.'}</p>}
        {rows.length === 0 && <p className="muted" role="status">Żadna spółka nie pasuje do filtrów.</p>}
        <div className="scroll">
          <table className="market">
            <thead>
              <tr>
                <th>Spółka</th>
                <th title="Szacunek z publicznych danych o zyskach i majątku">Wycena</th>
                <th className="wide" title="Cena ostatniej aukcji">Ostatni kurs</th>
                <th className="wide" title="O ile zmieniła się wycena udziału — to ona buduje Twój majątek">Zmiana wyceny</th>
                <th className="wide" title="Znormalizowany tygodniowy zysk wobec wyceny">Rentowność</th>
                <th className="wide" title="Oferta funduszu w tym tygodniu i obrót z ostatniego">Fundusz</th>
                <th>Twoje</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((firm) => {
                const value = values[firm.id];
                const last = market.last[firm.id];
                const age = last ? game.turn - 1 - last.turn : undefined;
                const fund = fundQuotes(rules, game, firm.id);
                const order = pending.find((o) => o.firmId === firm.id && o.type !== 'policy');
                const mine = holding(game, firm.id, 'player');
                const week = game.valuationHistory.at(-2)?.[firm.id]?.price;
                const month = game.valuationHistory.at(-5)?.[firm.id]?.price;
                return (
                  <Fragment key={firm.id}>
                    <tr className={mine > 0 ? 'me' : ''}>
                      <td>
                        <div className="firm-cell">
                          <span>
                            <button type="button" className={`star ${watched.has(firm.id) ? 'on' : ''}`} aria-pressed={watched.has(firm.id)} aria-label={`Obserwuj ${firm.name}`} onClick={() => toggle(firm.id)}>{watched.has(firm.id) ? '★' : '☆'}</button>
                            <FirmLink firmId={firm.id} />
                          </span>
                          <SectorTag sector={firm.sector} />
                          {game.firms[firm.id].listed === false && <span className="muted">niepubliczna</span>}
                        </div>
                      </td>
                      <td className="num">
                        {money(value.price)}
                        {value.atAssetFloor && <abbr title="Wycenę wyznacza majątek, nie zyski.">majątek</abbr>}
                        <span className="muted block" title="Wycena wszystkich udziałów">całość {compact(value.equity)}</span>
                      </td>
                      <td className="num wide">
                        {last ? money(last.price) : '—'}
                        <span className="muted block">
                          {last ? `t${last.turn}${age! >= stale ? ' · nieaktualny' : ''}` : 'brak transakcji'}
                        </span>
                        {last && age! < stale && <span className="muted block">{againstValue(last.price / Math.max(1, value.price) - 1)}</span>}
                      </td>
                      <td className="num wide">
                        {week ? <Delta value={value.price / Math.max(1, week) - 1} /> : '—'}
                        {month && <span className="muted block">4 tyg.: {signedPercent(value.price / Math.max(1, month) - 1)}</span>}
                      </td>
                      <td className="num wide">{value.equity > 0 ? percent(value.normalizedEbitda / value.equity, 1) : '—'}</td>
                      <td className="num wide">
                        <span className="block">sprzeda {fund.asks.reduce((n, q) => n + q.shares, 0)} od {fund.asks[0] ? money(fund.asks[0].price) : '—'}</span>
                        <span className="block">kupi {fund.bids.reduce((n, q) => n + q.shares, 0)} do {fund.bids[0] ? money(fund.bids[0].price) : '—'}</span>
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
          <b>Wycena</b> to szacunek wartości z publicznych danych i po niej liczy się Twój majątek. <b>Ostatni kurs</b> to
          cena transakcji z podanego tygodnia — może być starsza i różnić się od dzisiejszej wyceny; to nie jest Twój zysk
          ani strata. Brak transakcji nie zmienia kursu.
        </p>
      </Panel>
    </div>
  );
}
