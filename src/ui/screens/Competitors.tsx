import { useState } from 'react';
import { PERSONALITIES, type AiInvestorId } from '../../engine/ai/personalities';
import { FIRMS } from '../../engine/config/world';
import { ranking, scoreOf } from '../../engine/scoring';
import { INVESTOR_IDS } from '../../engine/types';
import { LineChart } from '../components/Charts';
import { Delta, FirmLink, Panel } from '../components/common';
import { useUi } from '../context';
import { compact, INVESTOR_COLORS, investorName, money } from '../format';

export function Competitors() {
  const { game, rules } = useUi();
  const [all, setAll] = useState(false);
  const table = ranking(game.wealthHistory.at(-1)!, [...INVESTOR_IDS]);
  const rivals = (Object.keys(PERSONALITIES) as AiInvestorId[]);

  return (
    <div className="screen">
      <Panel title="Ranking inwestorów" testId="rivals">
        <div className="scroll">
          <table className="ranking">
            <thead><tr><th>Miejsce</th><th>Inwestor</th><th>{game.market ? 'Majątek netto' : 'Majątek realizowalny'}</th><th>{game.market ? 'Do upłynnienia dziś' : 'Majątek papierowy'}</th><th>Gotówka</th><th>Od startu</th></tr></thead>
            <tbody>
              {table.map((r) => (
                <tr key={r.investorId} className={r.investorId === 'player' ? 'me' : ''}>
                  <td>{r.place}.</td>
                  <td><i className="swatch" style={{ background: INVESTOR_COLORS[r.investorId] }} />{investorName(r.investorId)}</td>
                  <td className="num">{money(scoreOf(r))}</td>
                  <td className="num">{money(game.market ? r.realizable : r.paper)}</td>
                  <td className="num">{money(r.cash)}</td>
                  <td className="num"><Delta value={scoreOf(r) / rules.accounts.investor - 1} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {game.wealthHistory.length > 1 && (
          <LineChart
            title={game.market ? 'Majątek netto (szacunek)' : 'Majątek realizowalny'}
            labels={game.wealthHistory.map((w) => (w.week === 0 ? 'start' : `t${w.week}`))}
            format={compact}
            series={INVESTOR_IDS.map((id) => ({ id, name: investorName(id), color: INVESTOR_COLORS[id], values: game.wealthHistory.map((w) => scoreOf(w.values[id])) }))}
          />
        )}
      </Panel>
      <div className="rival-cards">
        {rivals.map((id) => {
          const p = PERSONALITIES[id];
          const holdings = FIRMS.filter((f) => game.shares[f.id][id]).map((f) => ({ ...f, shares: game.shares[f.id][id] }));
          const decisions = game.decisions.filter((d) => d.investorId === id && d.status !== 'unfilled' && (all || d.turn >= game.turn - 2)).reverse();
          return (
            <Panel key={id} title={p.name} aside={<span className="muted">{p.title}</span>}>
              <p>{p.description}</p>
              <p className="muted">Cel: {p.goal}</p>
              <h3>Publiczny portfel</h3>
              {holdings.length === 0 ? <p className="muted">Brak udziałów.</p> : (
                <ul className="plain holdings">{holdings.map((h) => <li key={h.id}><FirmLink firmId={h.id} /> <b className={`num ${h.shares >= rules.market.controlThreshold ? 'gold' : ''}`}>{h.shares}{h.shares >= rules.market.controlThreshold ? ' ◆ kontrola' : ''}</b></li>)}</ul>
              )}
              <h3>Decyzje {all ? (game.historyWeeks ? 'z ostatniego roku' : 'od początku') : 'z dwóch ostatnich tygodni'}</h3>
              {decisions.length === 0 ? <p className="muted">Jeszcze nic.</p> : (
                <ul className="plain decisions">{decisions.map((d, i) => <li key={i}><span className="muted">t{d.turn}</span> {d.reason}</li>)}</ul>
              )}
            </Panel>
          );
        })}
      </div>
      <button type="button" onClick={() => setAll(!all)}>{all ? 'Pokaż tylko ostatnie decyzje' : 'Pokaż całą historię decyzji'}</button>
      <p className="muted">Rywale mają ten sam kapitał, te same zasady i informacje co Ty. Uzasadnienia są publikowane po rozliczeniu tygodnia.</p>
    </div>
  );
}
