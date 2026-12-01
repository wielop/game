import { useState } from 'react';
import { investorWealth, scoreOf } from '../../engine/scoring';
import { totalMoney } from '../../engine/ledger';
import { positionResults } from '../../engine/summary';
import type { TransactionReason } from '../../engine/types';
import { FirmLink, Panel, Stat } from '../components/common';
import { WealthSources } from '../components/WealthSources';
import { CapitalResult } from '../components/CapitalResult';
import { CreditResult } from '../components/CreditResult';
import { useUi } from '../context';
import { firmName, investorName, money, percent, signedMoney } from '../format';

const REASONS: Record<TransactionReason, string> = {
  goods: 'Dostawa', wages: 'Płace', fixedCosts: 'Koszty stałe', arrears: 'Zaległości',
  storage: 'Magazynowanie', maintenance: 'Konserwacja', repair: 'Naprawa awarii', capex: 'Inwestycja', circulation: 'Danina od bezczynnej gotówki', escrow: 'Pieniądze zablokowane na ofertę', refund: 'Zwrot zablokowanych pieniędzy', issue: 'Zakup nowych udziałów',
  sharePurchase: 'Zakup udziałów', shareSale: 'Sprzedaż udziałów', dividend: 'Dywidenda',
  prepayment: 'Przedpłata za kontrakt', contractRefund: 'Zwrot przedpłaty', penalty: 'Kara umowna lub opłata',
  invoice: 'Zapłata faktury', receivable: 'Cena kupionej wierzytelności', surplus: 'Nadwyżka z zabezpieczenia',
  loan: 'Wypłata kredytu', repayment: 'Spłata kapitału', interest: 'Odsetki', deposit: 'Wpłata na lokatę', withdrawal: 'Wypłata lokaty',
  services: 'Usługi krajowe', distribution: 'Wypłata dochodu', redemption: 'Zwrot kapitału', consumerImports: 'Zakupy gospodarstw za granicą',
};

const ECONOMY: Record<string, string> = { households: 'Gospodarstwa', external: 'Rynek zewnętrzny', escrow: 'Depozyt oferty' };

function party(id: string): string {
  if (ECONOMY[id]) return ECONOMY[id];
  const investor = investorName(id);
  return investor === id ? firmName(id) : investor;
}

export function Finance() {
  const { game, rules } = useUi();
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [limit, setLimit] = useState(40);
  const [allWeeks, setAllWeeks] = useState(false);
  const wealth = investorWealth(game, 'player');
  const positions = positionResults(game, 'player');
  const ledger = game.ledger.filter((t) => scope === 'all' || t.from === 'player' || t.to === 'player').reverse();
  const weeks = game.wealthHistory.slice(1).map((w) => {
    const flows = game.ledger.filter((t) => t.turn === w.week);
    const total = (reason: TransactionReason, side: 'from' | 'to') => flows.filter((t) => t.reason === reason && t[side] === 'player').reduce((a, t) => a + t.amount, 0);
    return { week: w.week, bought: total('sharePurchase', 'from'), sold: total('shareSale', 'to'), dividends: total('dividend', 'to'), cash: w.values.player.cash };
  });
  const intact = totalMoney(game.accounts) === totalMoney(game.openingAccounts);

  return (
    <div className="screen">
      <Panel title="Twoje finanse" testId="finance">
        <div className="stats">
          <Stat label="Gotówka" value={money(wealth.cash)} />
          {game.market && <Stat label="Majątek netto (szacunek)" value={money(scoreOf(wealth))} hint="Gotówka + udziały po wycenie fundamentalnej" />}
          <Stat label={game.market ? 'Do upłynnienia dziś' : 'Majątek realizowalny'} value={money(wealth.realizable)} hint={game.market ? 'Tylko to, co fundusz kupiłby w tym tygodniu; reszta może nie mieć nabywcy' : 'Gotówka + sprzedaż każdego pakietu dziś jednym zleceniem'} />
          <Stat label="Majątek papierowy" value={money(wealth.paper)} hint="Gotówka + udziały po kursie" />
          <Stat label={game.market ? 'Bez pewnego nabywcy' : 'Koszt upłynnienia portfela'} value={money(wealth.paper - wealth.realizable)} />
          <Stat label="Płynność" value={percent(wealth.cash / Math.max(1, scoreOf(wealth)))} hint="Udział gotówki w majątku" />
          {!rules.finance && <Stat label="Zadłużenie" value="brak" hint="Kredyty nie są dostępne w tej karierze" />}
        </div>
      </Panel>
      {rules.circulation.enabled && (
        <p className="muted">
          Gotówka inwestora ponad {money(rules.circulation.investors.above)} traci co tydzień{' '}
          {percent(rules.circulation.investors.rate)} nadwyżki na rzecz gospodarki. Dotyczy tak samo rywali.
        </p>
      )}
      {rules.finance && <CreditResult />}
      {rules.savings && <CapitalResult />}
      <WealthSources />
      <Panel title="Wynik na spółkach">
        {positions.length === 0 ? <p className="muted">Nie masz jeszcze żadnych transakcji.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Spółka</th><th>Wydane</th><th>Ze sprzedaży</th><th>Dywidendy</th><th>Udziały</th><th>Wartość realizowalna</th><th>Wynik</th></tr></thead>
            <tbody>{positions.map((p) => (
              <tr key={p.firmId}>
                <td><FirmLink firmId={p.firmId} /></td><td className="num">{money(p.invested)}</td><td className="num">{money(p.sales)}</td>
                <td className="num">{money(p.dividends)}</td><td className="num">{p.shares}</td><td className="num">{money(p.value)}</td>
                <td className={`num ${p.profit >= 0 ? 'up' : 'down'}`}>{signedMoney(p.profit)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>
      {weeks.length > 0 && (
        <Panel title="Przepływy tygodniowe">
          <div className="scroll"><table>
            <thead><tr><th>Tydzień</th><th>Zakupy</th><th>Sprzedaże</th><th>Dywidendy</th><th>Gotówka na koniec</th></tr></thead>
            <tbody>{(allWeeks ? weeks : weeks.slice(-12)).map((w) => <tr key={w.week}><td>t{w.week}</td><td className="num">{money(w.bought)}</td><td className="num">{money(w.sold)}</td><td className="num">{money(w.dividends)}</td><td className="num">{money(w.cash)}</td></tr>)}</tbody>
          </table></div>
          {weeks.length > 12 && <button type="button" onClick={() => setAllWeeks(!allWeeks)}>{allWeeks ? 'Tylko ostatnie 12 tygodni' : `Pokaż wszystkie tygodnie (${weeks.length})`}</button>}
        </Panel>
      )}
      <Panel
        title="Księga transakcji"
        aside={<div className="chips"><button type="button" className={scope === 'mine' ? 'on' : ''} onClick={() => setScope('mine')}>Moje</button><button type="button" className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>Cała gospodarka</button></div>}
      >
        <p className={intact ? 'ok' : 'errors'}>
          {intact ? '✓ Księga zbilansowana' : '✕ Błąd księgi'}: w obiegu {money(totalMoney(game.accounts))}, operacji {game.ledger.length}
          {game.historyWeeks ? ` z ostatnich ${game.historyWeeks} tygodni (starsze są zsumowane w saldach)` : ''}.
        </p>
        {ledger.length === 0 ? <p className="muted">Brak operacji.</p> : (
          <>
            <div className="scroll"><table>
              <thead><tr><th>Nr</th><th>Tydz.</th><th>Płaci</th><th>Otrzymuje</th><th>Tytuł</th><th>Kwota</th></tr></thead>
              <tbody>{ledger.slice(0, limit).map((t) => (
                <tr key={t.id} title={t.ref}>
                  <td className="num">{t.id}</td><td className="num">{t.turn}</td><td>{party(t.from)}</td><td>{party(t.to)}</td>
                  <td>{REASONS[t.reason]}{t.shares && t.firmId ? ` · ${t.shares} ud. ${firmName(t.firmId)}` : ''}</td>
                  <td className="num">{money(t.amount)}</td>
                </tr>
              ))}</tbody>
            </table></div>
            {ledger.length > limit && <button type="button" onClick={() => setLimit(limit + 100)}>Pokaż więcej ({ledger.length - limit})</button>}
          </>
        )}
      </Panel>
    </div>
  );
}
