import { useState } from 'react';
import { worldOf } from '../engine/config/world';
import { balanceOf } from '../engine/config/versions';
import { investorWealth, ranking, scoreOf } from '../engine/scoring';

import { Delta, Stat } from './components/common';
import { OrderPanel } from './components/OrderPanel';
import { WeekReport } from './components/WeekReport';
import { UiContext, type ScreenId } from './context';
import { money, percent, SECTOR_COLORS, sectorName, nameBy } from './format';
import { CapitalMarket } from './screens/CapitalMarket';
import { Company } from './screens/Company';
import { Competitors } from './screens/Competitors';
import { Business } from './screens/Business';
import { Competition } from './screens/Competition';
import { Economy } from './screens/Economy';
import { EconomicNetwork } from './screens/EconomicNetwork';
import { Empire } from './screens/Empire';
import { Finance } from './screens/Finance';
import { Contracts } from './screens/Contracts';
import { Financing } from './screens/Financing';
import { Debts } from './screens/Debts';
import { Prospects } from './screens/Prospects';
import { GameSummary } from './screens/GameSummary';
import { Intelligence } from './screens/Intelligence';
import { Market } from './screens/Market';
import { Overview } from './screens/Overview';
import { StartScreen } from './screens/StartScreen';
import { useGame } from './useGame';

const NAV: { id: ScreenId; label: string }[] = [
  { id: 'overview', label: 'Centrum' },
  { id: 'empire', label: 'Moje imperium' },
  { id: 'market', label: 'Rynek' },
  { id: 'company', label: 'Spółki' },
  { id: 'business', label: 'Rozwój biznesu' },
  { id: 'contracts', label: 'Kontrakty' },
  { id: 'financing', label: 'Finansowanie' },
  { id: 'debts', label: 'Wierzytelności' },
  { id: 'prospects', label: 'Perspektywy' },
  { id: 'competition', label: 'Konkurencja' },
  { id: 'economy', label: 'Gospodarka' },
  { id: 'map', label: 'Mapa' },
  { id: 'news', label: 'Informacje' },
  { id: 'rivals', label: 'Rywale' },
  { id: 'finance', label: 'Finanse' },
];

const HELP: Record<ScreenId, string> = {
  overview: 'Tu widzisz sytuację w gospodarce (koniunktura, popyt, zdarzenia, ostrzeżenia), wiadomości, ranking i swój portfel. Zacznij od sytuacji i ostrzeżeń.',
  empire: 'Spółki, które kontrolujesz: ich gotówka, projekty i pilne sprawy. Poniżej ustawiasz politykę i zlecasz inwestycje — analiza pokazuje scenariusze, nie gwarancje.',
  market: 'Zlecenia mają limit ceny i rozliczają się w jednej aukcji na koniec tygodnia. Możesz też złożyć ofertę pakietową wybranemu inwestorowi. „Wycena” to szacunek, „kurs” to cena rzeczywistych transakcji.',
  company: 'Raport jednej spółki: właściciele, wycena, wyniki, dostawcy i odbiorcy. Przy 51 udziałach pojawi się panel zarządu.',
  business: 'Zakładasz nowe spółki, obejmujesz udziały w cudzych i pilnujesz budów. Nowa spółka kupuje prawdziwe dostawy, a po starcie konkuruje o tych samych klientów.',
  competition: 'Wszystkie spółki jednej branży: ceny, sprzedaż, udział w rynku i niezawodność. Ceny swoich spółek ustawiasz w „Moje imperium”.',
  contracts: 'Umowy dostaw między spółkami. Kontrakt to wiążąca obietnica: dostawca obsługuje go przed rynkiem, odbiorca płaci przy dostawie. Zawierasz je w imieniu spółek, którymi kierujesz.',
  financing: 'Banki, lokaty, kredyty i pożyczki. Kredyt to pieniądze, które ktoś naprawdę ma: trzeba je spłacać co tydzień, a zastawione udziały można stracić.',
  debts: 'Cudze długi: kupujesz i sprzedajesz kredyty, faktury i roszczenia, skupujesz faktury spółek i ratujesz te w kłopotach. Zarabiasz na tym, co dłużnik naprawdę zapłaci — a nie zawsze płaci. Zacznij od „Rynku wierzytelności” i otwórz „Szczegóły”.',
  prospects: 'Wspólna prognoza dla wszystkich spółek z publicznych danych. Perspektywa spółki to nie to samo co dobra cena zakupu.',
  economy: 'Realny popyt (konsumpcja, eksport, inwestycje), gospodarstwa domowe, obieg pieniądza i zamówienia, które projekty spółek składają u producentów.',
  map: 'Kto od kogo kupuje. Symulator po prawej liczy skutki założonej awarii na tym samym modelu, którym działa gospodarka.',
  news: 'Ceny towarów, niedobory z przyczynami i serwis informacyjny. Ostrzeżenia nie są pewnością.',
  rivals: 'Ranking, publiczne portfele rywali i uzasadnienia ich decyzji z minionych tygodni.',
  finance: 'Twój wynik na każdej spółce i pełna księga pieniędzy.',
  summary: 'Bilans kariery: ranking, najlepsze i najgorsze inwestycje, najważniejsze decyzje. Możesz tu zaglądać w każdej chwili.',
};

export function App() {
  const api = useGame();
  const [screen, setScreen] = useState<ScreenId>('overview');
  const [selectedFirm, setSelectedFirm] = useState('');
  const [report, setReport] = useState(false);
  const [help, setHelp] = useState(false);

  if (!api.session) {
    if (api.busy) return <main className="start"><p className="busy-card" role="status">{api.busy}</p></main>;
    return (
      <StartScreen
        api={{
          ...api,
          start: (seed) => { setScreen('overview'); setReport(false); api.start(seed); },
          resume: async (key) => {
            const data = api.kept.find((k) => k.key === key)?.data ?? api.saved.data;
            setScreen(data?.state.status === 'finished' ? 'summary' : 'overview');
            setReport(false);
            await api.resume(key);
          },
        }}
      />
    );
  }

  const { state: game, pending } = api.session;
  const rules = balanceOf(game);
  nameBy(rules);
  const world = worldOf(rules);
  const wealth = investorWealth(game, 'player');
  const place = ranking(game.wealthHistory.at(-1)!, [...world.investorIds]).find((r) => r.investorId === 'player')!.place;
  const open = (id: ScreenId) => { setScreen(id); window.scrollTo(0, 0); };
  const openFirm = (id: string) => { setSelectedFirm(id); open('company'); };
  const shown = screen;
  const selected = world.firmIds.includes(selectedFirm) ? selectedFirm : world.firmIds[0];

  return (
    <UiContext.Provider value={{ game, rules, world, pending, queue: api.queue, open, openFirm, selectedFirm: selected }}>
      <div className="app" inert={report || api.busy !== null} data-saving={api.saving}>
        <header className="top">
          <div className="brand">
            <button type="button" onClick={api.leave} title="Zapisz i wróć do menu">Capital Wars</button>
            <span data-testid="week">{game.status === 'finished' ? 'Rozgrywka zakończona' : game.turns === null ? `Tydzień ${game.turn}` : `Tydzień ${game.turn} / ${game.turns}`}</span>
            <span data-testid="balance">balans: {rules.label}</span>
          </div>
          <div className="stats">
            <Stat label="Gotówka" value={money(wealth.cash)} testId="top-cash" />
            {rules.exchange ? (
              <>
                <Stat label="Majątek netto (szacunek)" value={money(scoreOf(wealth))} testId="top-wealth" hint="Wynik gry: gotówka + udziały po wycenie fundamentalnej" />
                <Stat label="Do upłynnienia dziś" value={money(wealth.realizable)} hint="Gotówka + to, co fundusz faktycznie kupiłby w tym tygodniu" />
              </>
            ) : (
              <>
                <Stat label="Majątek realizowalny" value={money(wealth.realizable)} testId="top-wealth" hint="Wynik gry: gotówka + udziały po cenie sprzedaży" />
                <Stat label="Portfel po kursie" value={money(wealth.paper - wealth.cash)} />
              </>
            )}
            <Stat label="Płynność" value={percent(wealth.cash / Math.max(1, scoreOf(wealth)))} hint="Udział gotówki w majątku" />
            <Stat label="Ranking" value={`${place} / ${world.investorIds.length}`} />
            {!rules.exchange && <Stat label="Działania" value={game.status === 'finished' ? '—' : `${rules.rules.actionsPerTurn - pending.length} / ${rules.rules.actionsPerTurn}`} hint="Pozostałe w tym tygodniu" />}
          </div>
          <button type="button" className="help-toggle" aria-expanded={help} aria-label="Pomoc do ekranu" onClick={() => setHelp(!help)}>?</button>
        </header>
        <div className="ticker" aria-label="Ceny towarów">
          {world.sectorIds.map((s) => (
            <span key={s}>
              <i style={{ background: SECTOR_COLORS[s] }} />
              {sectorName(s)} <b>{money(game.prices[s])}</b>
              <Delta value={game.prices[s] / (game.priceHistory.at(-2)?.[s] ?? game.prices[s]) - 1} />
            </span>
          ))}
        </div>
        <div className={`layout ${shown === 'summary' ? 'no-orders' : ''}`}>
          <nav aria-label="Główne ekrany">
            {NAV.filter((item) => (item.id !== 'empire' || rules.corp) && (item.id !== 'economy' || rules.investment) && (item.id !== 'competition' || rules.competition) && (item.id !== 'business' || rules.ventures) && ((item.id !== 'financing' && item.id !== 'prospects') || rules.finance) && (item.id !== 'contracts' || rules.contracts) && (item.id !== 'debts' || rules.debt)).map((item) => (
              <button type="button" key={item.id} className={shown === item.id ? 'on' : ''} aria-current={shown === item.id ? 'page' : undefined} onClick={() => open(item.id)} data-testid={`nav-${item.id}`}>
                {item.label}
              </button>
            ))}
            <button type="button" className={shown === 'summary' ? 'on' : ''} onClick={() => open('summary')} data-testid="nav-summary">Bilans</button>
            <button type="button" className="exit" onClick={api.leave} data-testid="to-menu">Menu</button>
          </nav>
          <main>
            {api.saveError && <p className="alert alert-warning" role="alert">{api.saveError}</p>}
            {help && <p className="help" role="note">{HELP[shown]}</p>}
            {shown === 'overview' && <Overview />}
            {shown === 'empire' && <Empire />}
            {shown === 'market' && (game.market ? <CapitalMarket /> : <Market />)}
            {shown === 'company' && <Company />}
            {shown === 'map' && <EconomicNetwork />}
            {shown === 'contracts' && <Contracts />}
            {shown === 'financing' && <Financing />}
            {shown === 'debts' && <Debts />}
            {shown === 'prospects' && <Prospects />}
            {shown === 'economy' && <Economy />}
            {shown === 'competition' && <Competition />}
            {shown === 'business' && <Business />}
            {shown === 'news' && <Intelligence />}
            {shown === 'rivals' && <Competitors />}
            {shown === 'finance' && <Finance />}
            {shown === 'summary' && <GameSummary onNewGame={(seed) => { api.start(seed); open('overview'); }} />}
          </main>
          {shown !== 'summary' && (
            <OrderPanel onRemove={api.unqueue} error={api.engineError} onEnd={() => api.endTurn(() => setReport(true))} />
          )}
        </div>
      </div>
      {api.busy && (
        <div className="overlay busy" role="status" data-testid="busy">
          <p className="busy-card">{api.busy}</p>
        </div>
      )}
      {report && (
        <WeekReport onClose={() => { setReport(false); open(game.status === 'finished' ? 'summary' : 'overview'); }} />
      )}
    </UiContext.Provider>
  );
}
