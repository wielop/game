import { investorAttribution } from '../../engine/analysis';
import { useUi } from '../context';
import { signedMoney } from '../format';
import { Panel } from './common';

/** Exact breakdown of the change in realizable wealth since the start. */
export function WealthSources() {
  const { game, rules } = useUi();
  const a = investorAttribution(game, 'player');
  const rows: [string, number, string][] = [
    ['Dywidendy', a.dividends, 'Gotówka wypłacona Ci przez spółki'],
    ['Gotówka zatrzymana w spółkach', a.firmCash, 'Zmiana gotówki spółek przypadająca na Twoje udziały (po wypłatach)'],
    ['Wycena zysków', a.earnings, 'Zmiana wartości wynikająca ze zmiany zysków operacyjnych'],
    ['Majątek produkcyjny', a.assets, 'Zmiana progu majątkowego'],
    ['Zapasy', a.inventory, 'Zmiana wartości zapasów spółek'],
    ...(rules.maintenance.enabled ? [['Zużycie infrastruktury', a.upkeep, 'Narastająca lub odrobiona zaległość konserwacyjna'] as [string, number, string]] : []),
    ...(rules.exchange
      ? [['Ceny transakcji wobec wyceny', a.spread + a.slippage, 'Premie i dyskonta zapłacone lub uzyskane w transakcjach'] as [string, number, string]]
      : [
          ['Spread', a.spread, 'Przy transakcjach i przy wycenie sprzedaży dzisiaj'] as [string, number, string],
          ['Narzut za wielkość pakietu', a.slippage, 'Poślizg cenowy: duże zlecenia i duże pozycje'] as [string, number, string],
        ]),
    ...(rules.circulation.enabled ? [['Danina od gotówki', a.levy, 'Opłata od bezczynnej gotówki ponad próg'] as [string, number, string]] : []),
    ...(rules.finance ? [['Kredyty, lokaty i pożyczki', a.finance ?? 0, 'Odsetki otrzymane i zapłacone, straty na należnościach i lokatach'] as [string, number, string]] : []),
    ['Pozostałe', a.arrears + a.other, 'Zaległości spółek i zaokrąglenia kursu'],
  ];
  const largest = Math.max(1, ...rows.map(([, v]) => Math.abs(v)));
  return (
    <Panel title="Skąd wzięła się zmiana majątku" testId="wealth-sources">
      <table className="sources">
        <tbody>
          {rows.map(([label, value, hint]) => (
            <tr key={label} title={hint}>
              <td>{label}</td>
              <td className="bar" aria-hidden="true">
                <i className={value >= 0 ? 'up' : 'down'} style={{ width: `${(Math.abs(value) / largest) * 100}%` }} />
              </td>
              <td className={`num ${value > 0 ? 'up' : value < 0 ? 'down' : ''}`}>{signedMoney(value)}</td>
            </tr>
          ))}
          <tr className="strong">
            <td>Razem od startu</td>
            <td />
            <td className="num" data-testid="sources-total">{signedMoney(a.total)}</td>
          </tr>
        </tbody>
      </table>
    </Panel>
  );
}
