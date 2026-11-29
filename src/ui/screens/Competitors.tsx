import { controlNeeded } from '../../engine/shares';
import { useState } from 'react';
import { PERSONALITIES, type AiInvestorId } from '../../engine/ai/personalities';

import { ranking, scoreOf } from '../../engine/scoring';

import { LineChart } from '../components/Charts';
import { Delta, FirmLink, Panel, raceIds } from '../components/common';
import { useUi } from '../context';
import { compact, INVESTOR_COLORS, investorName, money } from '../format';

export function Competitors() {
  const { game, rules, world } = useUi();
  const [all, setAll] = useState(false);
  const table = ranking(game.wealthHistory.at(-1)!, [...world.investorIds]);
  // Leaders first: with many competitors only the strongest start unfolded.
  const rivals = table.map((r) => r.investorId).filter((id) => id !== 'player') as AiInvestorId[];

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
            title={`${game.market ? 'Majątek netto (szacunek)' : 'Majątek realizowalny'} — czołówka i Ty`}
            labels={game.wealthHistory.map((w) => (w.week === 0 ? 'start' : `t${w.week}`))}
            format={compact}
            series={raceIds(table).map((id) => ({ id, name: investorName(id), color: INVESTOR_COLORS[id], values: game.wealthHistory.map((w) => scoreOf(w.values[id])) }))}
          />
        )}
      </Panel>
      <div className="rival-cards">
        {rivals.map((id, index) => {
          const place = table.find((r) => r.investorId === id)!.place;
          const p = PERSONALITIES[id];
          const holdings = world.firms
            .filter((f) => game.shares[f.id][id])
            .map((f) => ({ ...f, shares: game.shares[f.id][id] }))
            .sort((a, b) => b.shares - a.shares);
          const controlled = holdings.filter((h) => h.shares >= controlNeeded(rules, game.firms[h.id]));
          const decisions = game.decisions.filter((d) => d.investorId === id && d.status !== 'unfilled' && (all || d.turn >= game.turn - 2)).reverse().slice(0, all ? 80 : 6);
          return (
            <details key={id} className="panel rival" open={index < 3}>
              <summary>
                <h2><i className="swatch" style={{ background: INVESTOR_COLORS[id] }} />{p.name}</h2>
                <span className="muted">{p.title} · {place}. miejsce · kontroluje spółek: {controlled.length}</span>
              </summary>
              <p>{p.description}</p>
              <p className="muted">Cel: {p.goal}</p>
              <p>Kontroluje: <b data-testid={`controlled-${id}`}>{controlled.length ? controlled.map((h) => h.name).join(', ') : 'żadnej spółki'}</b></p>
              <h3>Publiczny portfel ({holdings.length} spółek)</h3>
              {holdings.length === 0 ? <p className="muted">Brak udziałów.</p> : (
                <ul className="plain holdings">{(all ? holdings : holdings.slice(0, 6)).map((h) => <li key={h.id}><FirmLink firmId={h.id} /> <b className={`num ${h.shares >= controlNeeded(rules, game.firms[h.id]) ? 'gold' : ''}`}>{h.shares}{h.shares >= controlNeeded(rules, game.firms[h.id]) ? ' ◆ kontrola' : ''}</b></li>)}</ul>
              )}
              <h3>Decyzje {all ? (game.historyWeeks ? 'z ostatniego roku' : 'od początku') : 'z dwóch ostatnich tygodni'}</h3>
              {decisions.length === 0 ? <p className="muted">Jeszcze nic.</p> : (
                <ul className="plain decisions">{decisions.map((d, i) => <li key={i}><span className="muted">t{d.turn}</span> {d.reason}</li>)}</ul>
              )}
            </details>
          );
        })}
      </div>
      <button type="button" onClick={() => setAll(!all)}>{all ? 'Pokaż tylko ostatnie decyzje' : 'Pokaż całą historię decyzji'}</button>
      <p className="muted">Rywale mają ten sam kapitał, te same zasady i informacje co Ty. Uzasadnienia są publikowane po rozliczeniu tygodnia.</p>
    </div>
  );
}
