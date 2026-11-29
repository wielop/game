import { useState } from 'react';
import { INVESTOR_NAMES } from '../../engine/intelligence';
import { ranking, scoreOf } from '../../engine/scoring';
import { competitorImpact, positionResults, tradeReviews } from '../../engine/summary';
import { INVESTOR_IDS } from '../../engine/types';
import { LineChart } from '../components/Charts';
import { Delta, FirmLink, Panel } from '../components/common';
import { WealthSources } from '../components/WealthSources';
import { useUi } from '../context';
import { compact, INVESTOR_COLORS, investorName, money, orderLabel, signedMoney } from '../format';
import { randomSeed } from './StartScreen';

export function GameSummary({ onNewGame }: { onNewGame: (seed: string) => void }) {
  const { game, rules } = useUi();
  const [seed, setSeed] = useState(randomSeed);
  const [confirmNew, setConfirmNew] = useState(false);
  const running = game.status === 'playing';
  const table = ranking(game.wealthHistory.at(-1)!, [...INVESTOR_IDS]);
  const me = table.find((r) => r.investorId === 'player')!;
  const positions = positionResults(game, 'player');
  const best = positions.filter((p) => p.profit > 0).slice(0, 3);
  const worst = positions.filter((p) => p.profit < 0).reverse().slice(0, 3);
  const reviews = tradeReviews(game, 'player').sort((a, b) => Math.abs(b.edge * (b.decision.amount ?? 0)) - Math.abs(a.edge * (a.decision.amount ?? 0))).slice(0, 6);
  const [everything, setEverything] = useState(false);
  const moments = game.news.filter((n) => n.importance === 3 && n.turn > 1);
  const rivalImpact = competitorImpact(game, INVESTOR_NAMES);
  const cut = <T,>(items: T[]) => (everything ? items : items.slice(0, 15));

  return (
    <div className="screen" data-testid="summary">
      <section className="result">
        <p className="eyebrow">{running ? `Bilans po ${game.turn - 1} tygodniach` : 'Koniec rozgrywki'} · seed {game.seed}</p>
        <h1>{me.place === 1 ? (running ? 'Prowadzisz' : 'Zwycięstwo') : `Miejsce ${me.place} z ${INVESTOR_IDS.length}`}</h1>
        <p>
          {game.market ? 'Twój majątek netto (szacunek)' : 'Twój majątek realizowalny'}: <strong data-testid="final-wealth">{money(scoreOf(me))}</strong>{' '}
          <Delta value={scoreOf(me) / rules.accounts.investor - 1} />
        </p>
        {me.place > 1 && <p className="muted">Do lidera ({investorName(table[0].investorId)}) brakuje {money(scoreOf(table[0]) - scoreOf(me))}.</p>}
        <form onSubmit={(e) => {
          e.preventDefault();
          // A running career is only replaced after a second click.
          if (running && !confirmNew) setConfirmNew(true);
          else onNewGame(seed.trim() || randomSeed());
        }}>
          <label>Seed nowej kariery <input value={seed} onChange={(e) => setSeed(e.target.value)} maxLength={24} /></label>
          <button type="submit" className={running ? '' : 'primary'} data-testid="restart">{confirmNew ? 'Tak, porzuć obecną karierę' : 'Nowa kariera'}</button>
        </form>
        {confirmNew && <p className="muted" role="status">Obecna kariera zostanie nadpisana. Kliknij ponownie, aby potwierdzić.</p>}
      </section>
      <div className="columns">
        <Panel title={running ? 'Ranking' : 'Ranking końcowy'}>
          <table className="ranking"><tbody>{table.map((r) => (
            <tr key={r.investorId} className={r.investorId === 'player' ? 'me' : ''}>
              <td>{r.place}.</td><td><i className="swatch" style={{ background: INVESTOR_COLORS[r.investorId] }} />{investorName(r.investorId)}</td>
              <td className="num">{money(scoreOf(r))}</td><td className="num"><Delta value={scoreOf(r) / rules.accounts.investor - 1} /></td>
            </tr>
          ))}</tbody></table>
          <p className="muted">Maksymalne zadłużenie: brak — kredyty nie są dostępne w tym etapie.</p>
        </Panel>
        <Panel title="Twoje inwestycje">
          <h3>Najbardziej dochodowe</h3>
          {best.length === 0 ? <p className="muted">Żadna inwestycja nie przyniosła zysku.</p> : <ul className="plain">{best.map((p) => <li key={p.firmId}><FirmLink firmId={p.firmId} /> <b className="up num">{signedMoney(p.profit)}</b></li>)}</ul>}
          <h3>Największe straty</h3>
          {worst.length === 0 ? <p className="muted">Brak strat na spółkach.</p> : <ul className="plain">{worst.map((p) => <li key={p.firmId}><FirmLink firmId={p.firmId} /> <b className="down num">{signedMoney(p.profit)}</b></li>)}</ul>}
        </Panel>
      </div>
      <WealthSources />
      <Panel title="Przebieg wyścigu">
        <LineChart title="Majątek realizowalny" labels={game.wealthHistory.map((w) => (w.week === 0 ? 'start' : `t${w.week}`))} format={compact}
          series={INVESTOR_IDS.map((id) => ({ id, name: investorName(id), color: INVESTOR_COLORS[id], values: game.wealthHistory.map((w) => scoreOf(w.values[id])) }))} />
      </Panel>
      <Panel title={game.historyWeeks ? 'Najważniejsze decyzje z ostatniego roku' : 'Najważniejsze decyzje'}>
        {reviews.length === 0 ? <p className="muted">Nie zawarto żadnej transakcji. Gotówka nie zarabia — następnym razem zaryzykuj.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Tydzień</th><th>Decyzja</th><th>Cena za udział</th><th>Kurs dziś</th><th>Ocena (z dywidendami)</th></tr></thead>
            <tbody>{reviews.map((r, i) => (
              <tr key={i}><td className="num">{r.decision.turn}</td><td>{orderLabel({ ...r.decision.order, shares: r.decision.filledShares } as never)}</td>
                <td className="num">{money(r.unitPrice)}</td><td className="num">{money(r.priceNow)}</td><td><Delta value={r.edge} /></td></tr>
            ))}</tbody>
          </table></div>
        )}
        <p className="muted">Dla sprzedaży ocena dodatnia oznacza, że trzymanie byłoby gorsze.</p>
      </Panel>
      <div className="columns">
        <Panel title={game.historyWeeks ? 'Kluczowe momenty z ostatniego roku' : 'Kluczowe momenty'}>
          {moments.length === 0 && <p className="muted">Żadnych przełomowych wydarzeń w tym okresie.</p>}
          <ul className="plain timeline">{cut(moments).map((n) => <li key={n.id}><span className="muted">t{n.turn}</span> {n.title}</li>)}</ul>
          {moments.length > 15 && <button type="button" onClick={() => setEverything(!everything)}>{everything ? 'Zwiń' : `Pokaż wszystkie (${moments.length})`}</button>}
        </Panel>
        <Panel title="Wpływ rywali">
          {rivalImpact.length === 0 ? <p className="muted">Rywale nie zablokowali Twoich zleceń ani nie przejęli kontroli.</p> : <ul className="plain timeline">{cut(rivalImpact).map((e, i) => <li key={i}><span className="muted">t{e.turn}</span> {e.text}</li>)}</ul>}
        </Panel>
      </div>
    </div>
  );
}
