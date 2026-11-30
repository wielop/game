/** PERSPEKTYWY (D-38): the shared forecast of every company, from public data. */
import { useMemo, useState } from 'react';
import { prospects, type Prospect } from '../../engine/prospects';
import { publicView } from '../../engine/view';
import { FirmLink, Panel, SectorTag } from '../components/common';
import { useUi } from '../context';
import { money, percent, signedPercent } from '../format';

const SORTS: [string, string, (p: Prospect) => number][] = [
  ['return', 'Prognozowana zmiana (cena i dywidendy)', (p) => p.expectedReturn],
  ['profit', 'Prognozowana rentowność', (p) => p.profitability],
  ['price', 'Najtaniej wobec wyceny', (p) => -p.premium],
  ['risk', 'Najmniejsze ryzyko', (p) => -(p.downside + p.failureRisk + p.debtShare / 10)],
];

export function Prospects() {
  const { game, world } = useUi();
  const [sort, setSort] = useState('return');
  const [all, setAll] = useState(false);
  const result = useMemo(() => prospects(publicView(game)), [game]);
  const key = SORTS.find(([id]) => id === sort)![2];
  const rows = [...result.list].sort((a, b) => key(b) - key(a) || a.firmId.localeCompare(b.firmId));
  return (
    <div className="screen">
      <Panel title={`Perspektywy spółek na ${result.horizon} tygodni`} testId="prospects">
        <p className="muted">
          Ta sama prognoza z publicznych danych, z której korzystają rywale (bez ich indywidualnych błędów i gustów). To nie jest
          lista pewnych zakupów: nie zna przyszłych zdarzeń ani decyzji innych. Osobno: <b>perspektywa spółki</b> (prognoza) i
          <b> cena zakupu</b> (ostatni kurs wobec wyceny).
        </p>
        <div className="chips" role="group" aria-label="Kolejność">
          {SORTS.map(([id, label]) => <button type="button" key={id} className={sort === id ? 'on' : ''} onClick={() => setSort(id)} data-testid={`sort-${id}`}>{label}</button>)}
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Spółka</th><th>Wycena udziału</th><th title="Oczekiwany tygodniowy zysk operacyjny wobec wartości spółki">Rentowność / tydz.</th>
                <th title="Cena i dywidendy w horyzoncie, z uwzględnieniem ogłoszonych ryzyk">Prognoza</th><th>Popyt w branży</th><th>Moce</th>
                <th>Dług</th><th title="Możliwa strata wobec spokojnego przebiegu">Ryzyko</th><th title="Ostatni kurs wobec wyceny">Cena zakupu</th><th>Czynniki</th>
              </tr>
            </thead>
            <tbody>
              {(all ? rows : rows.slice(0, 15)).map((p) => (
                <tr key={p.firmId} data-testid="prospect">
                  <td><div className="firm-cell"><FirmLink firmId={p.firmId} /><SectorTag sector={world.firm(p.firmId).sector} /></div></td>
                  <td className="num">{money(p.value)}</td>
                  <td className="num">{percent(p.profitability, 2)}<span className="muted block">{money(p.expectedEarnings)}</span></td>
                  <td className={`num ${p.expectedReturn >= 0 ? 'up' : 'down'}`}>{signedPercent(p.expectedReturn)}</td>
                  <td className="num">{signedPercent(p.demandChange)}</td>
                  <td className="num">{percent(p.utilisation)}</td>
                  <td className="num">{p.debt ? `${money(p.debt)} (${percent(p.debtShare)})` : '—'}</td>
                  <td className="num">strata {percent(p.downside, 1)}<span className="muted block">awaria {percent(p.failureRisk)}</span></td>
                  <td className="num">{p.premium ? signedPercent(p.premium) : 'bez transakcji'}</td>
                  <td>{p.good.map((g) => <span key={g} className="up block">+ {g}</span>)}{p.bad.map((b) => <span key={b} className="down block">− {b}</span>)}{p.good.length + p.bad.length === 0 && <span className="muted">bez wyróżniających się</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" onClick={() => setAll(!all)}>{all ? 'Tylko 15 pierwszych' : `Pokaż wszystkie (${rows.length})`}</button>
      </Panel>
    </div>
  );
}
