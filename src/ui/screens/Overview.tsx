
import { holding, sellProceeds } from '../../engine/exchange';
import { isShortage, supplied } from '../../engine/intelligence';
import { ranking, scoreOf } from '../../engine/scoring';
import { positionResults } from '../../engine/summary';

import { LineChart } from '../components/Charts';
import { Delta, FirmLink, headlines, NewsList, Panel, SectorTag, raceIds } from '../components/common';
import { OfferInbox } from '../components/MarketDesk';
import { Situation } from '../components/Situation';
import { useUi } from '../context';
import { compact, INVESTOR_COLORS, investorName, money, percent, signedMoney, units } from '../format';

export function Overview() {
  const { game, rules, open, openFirm, world } = useUi();
  const quotes = game.valuationHistory[game.valuationHistory.length - 1];
  const published = game.news.filter((n) => n.turn <= game.turn);
  const fresh = published.filter((n) => n.turn === game.turn).sort((a, b) => b.importance - a.importance);
  const holds = (id: string) => (game.shares[id]?.player ?? 0) > 0;
  const top = headlines(fresh, holds);
  const news = fresh.length > 0 ? top.shown : published.slice(-3).reverse();
  const warnings = game.news.filter((n) => n.risk || n.outage);
  const latestRisk = warnings.filter((n) => n.turn <= game.turn).at(-1);
  const alert = latestRisk && latestRisk.outage?.status !== 'resolved' && game.turn - latestRisk.turn <= 2 ? latestRisk : undefined;
  const lastWeek = game.sectorReports.at(-1);
  const positions = positionResults(game, 'player').filter((p) => p.shares > 0);
  const table = ranking(game.wealthHistory.at(-1)!, [...world.investorIds]);
  const yields = world.firms
    .map((f) => ({ ...f, yield: quotes[f.id].price > 0 ? quotes[f.id].normalizedEbitda / 100 / quotes[f.id].price : 0 }))
    .sort((a, b) => b.yield - a.yield)
    .slice(0, 4);

  return (
    <div className="screen">
      {game.turn === 1 && (
        <Panel title="Pierwsza decyzja" className="guide" testId="guide">
          <ol>
            <li><b>Znajdź okazję.</b> Rentowność mówi, ile spółka zarabia tygodniowo na każdego dolara ceny. Wysoka nie znaczy bezpieczna — sprawdź, od kogo spółka zależy.</li>
            {game.market ? (
              <li><b>Złóż zlecenia z limitem ceny.</b> Handlujesz z funduszem i innymi inwestorami; większe pakiety możesz negocjować bezpośrednio.</li>
            ) : (
              <li><b>Dodaj do trzech zleceń.</b> Udziały kupujesz od Funduszu rynku. Duże pakiety kosztują więcej za udział.</li>
            )}
            <li><b>Zakończ tydzień</b> przyciskiem po prawej. Zobaczysz, co zrobiła gospodarka i rywale.</li>
          </ol>
          <div className="opportunities">
            {yields.map((f) => (
              <button type="button" key={f.id} onClick={() => openFirm(f.id)} data-testid={`opportunity-${f.id}`}>
                <SectorTag sector={f.sector} />
                <strong>{f.name}</strong>
                <span>{money(quotes[f.id].price)} za udział</span>
                <span>rentowność {percent(f.yield, 1)} / tydz.</span>
              </button>
            ))}
          </div>
          <button type="button" onClick={() => open('market')}>Porównaj wszystkie spółki na rynku →</button>
        </Panel>
      )}
      {!rules.competition && (
        <p className="alert alert-warning" role="status" data-testid="old-career">
          <b>Ta kariera powstała w starszej wersji</b> i toczy się na dawnych zasadach
          {rules.investment ? ': spółki mają jedną cenę sektora.' : rules.worldId ? ': inwestycje nie tworzą zamówień krajowych.' : ` w świecie 12 spółek${game.market ? (rules.corp ? '.' : ', bez inwestycji.') : ', bez rynku kapitałowego.'}`} Nowości
          są w nowej karierze (Menu → Nowa kariera).
        </p>
      )}
      <Situation />
      {game.market?.offers.some((o) => o.to === 'player') && (
        <Panel title="Czekają na Twoją odpowiedź"><OfferInbox /></Panel>
      )}
      {alert && (
        <div className={`alert alert-${alert.kind}`} role="status">
          <b>{alert.title}.</b> Zobacz na <button type="button" className="link" onClick={() => open('map')}>mapie gospodarczej</button>,
          kogo to dotknie, zanim zdecydujesz.
        </div>
      )}

      <div className="columns">
        <Panel title={fresh.length === 0 ? 'Ostatnie wiadomości' : `Wiadomości na tydzień ${game.turn}`}>
          {fresh.length === 0 && (
            <p className="muted">
              Spokojny tydzień: bez niedoborów i dużych zmian cen.{news.length > 0 ? ' Wcześniejsze doniesienia:' : ' Od ponad roku nic istotnego się nie wydarzyło.'}
            </p>
          )}
          {news.length > 0 && <NewsList items={news} showWeek={fresh.length === 0} />}
          {top.rest > 0 && (
            <p className="muted">
              Jeszcze {top.rest} mniej istotnych — <button type="button" className="link" onClick={() => open('news')}>serwis informacyjny →</button>
            </p>
          )}
        </Panel>
        <Panel title="Ranking" aside={<button type="button" className="link" onClick={() => open('rivals')}>Rywale →</button>}>
          <table className="ranking">
            <tbody>
              {table.map((r) => (
                <tr key={r.investorId} className={r.investorId === 'player' ? 'me' : ''}>
                  <td>{r.place}.</td>
                  <td><i className="swatch" style={{ background: INVESTOR_COLORS[r.investorId] }} />{investorName(r.investorId)}</td>
                  <td className="num">{money(scoreOf(r))}</td>
                  <td className="num"><Delta value={scoreOf(r) / rules.accounts.investor - 1} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">{game.market ? 'Ranking liczy majątek netto: gotówkę i udziały po wycenie fundamentalnej.' : 'Ranking liczy majątek realizowalny: gotówkę i to, co fundusz zapłaciłby dziś za udziały.'}</p>
        </Panel>
      </div>

      <Panel title="Twój portfel" aside={<button type="button" className="link" onClick={() => open('finance')}>Finanse →</button>}>
        {positions.length === 0 ? (
          <p className="muted">Nie masz jeszcze udziałów. <button type="button" className="link" onClick={() => open('market')}>Przejdź na rynek</button>.</p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr><th>Spółka</th><th>Udziały</th><th>Kurs</th><th>Zmiana tyg.</th><th>{game.market ? 'Wartość wg wyceny' : 'Wartość realizowalna'}</th><th>Dywidendy łącznie</th><th>Wynik łącznie</th></tr>
              </thead>
              <tbody>
                {positions.map((p) => {
                  const previous = game.valuationHistory.at(-2)?.[p.firmId]?.price ?? quotes[p.firmId].price;
                  return (
                    <tr key={p.firmId}>
                      <td><FirmLink firmId={p.firmId} /></td>
                      <td className="num">{p.shares}</td>
                      <td className="num">{money(quotes[p.firmId].price)}</td>
                      <td className="num"><Delta value={previous ? quotes[p.firmId].price / previous - 1 : 0} /></td>
                      <td className="num">{money(sellProceeds(rules.market, quotes[p.firmId].price, holding(game, p.firmId, 'player')))}</td>
                      <td className="num">{money(p.dividends)}</td>
                      <td className={`num ${p.profit >= 0 ? 'up' : 'down'}`}>{signedMoney(p.profit)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title={lastWeek ? `Gospodarka w tygodniu ${lastWeek.energy.turn}` : 'Gospodarka na starcie'}>
        <div className="tiles">
          {world.sectorIds.map((s) => {
            const report = lastWeek?.[s];
            const short = report && isShortage(report.desired, supplied(report));
            return (
              <div key={s} className={`tile ${short ? 'short' : ''}`}>
                <SectorTag sector={s} />
                <strong>{money(game.prices[s])}</strong>
                <Delta value={report ? report.nextPrice / report.price - 1 : 0} />
                <span className="muted">
                  {report ? (short ? `⚠ dostawy ${percent(supplied(report) / report.desired)} zamówień` : 'dostawy pełne') : 'cena bazowa'}
                </span>
                {(report?.imported ?? 0) > 0 && <span className="gold">import {units(report!.imported!)} jedn. po {money(report!.importPrice!)}</span>}
                {short && <span className="chain">{report.chain.join(' → ')}</span>}
              </div>
            );
          })}
        </div>
      </Panel>

      {game.wealthHistory.length > 1 && (
        <Panel title="Wyścig o majątek">
          <LineChart
            title="Majątek po każdym tygodniu — czołówka i Ty"
            labels={game.wealthHistory.map((w) => (w.week === 0 ? 'start' : `t${w.week}`))}
            format={compact}
            series={raceIds(table).map((id) => ({
              id,
              name: investorName(id),
              color: INVESTOR_COLORS[id],
              values: game.wealthHistory.map((w) => scoreOf(w.values[id])),
            }))}
          />
        </Panel>
      )}
    </div>
  );
}
