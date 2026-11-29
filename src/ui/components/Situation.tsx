/**
 * The living economy on one screen: business cycle, events in progress with their
 * observed effects, and open signals. Everything shown comes from the public view.
 */
import { useState } from 'react';
import { firmConfig } from '../../engine/config/world';
import { isFavourable, PHASE_NAMES, shockLabel } from '../../engine/domino/bulletins';
import { openSignals } from '../../engine/domino/outlook';
import { holding } from '../../engine/exchange';
import { type ActiveEvent, type FirmId, type SectorId } from '../../engine/types';
import { publicView } from '../../engine/view';
import { useUi } from '../context';
import { money, percent, signedPercent, units } from '../format';
import { Delta, FirmLink, Panel, SectorTag } from './common';

const SEVERITY = { minor: 'drobne', major: 'poważne', severe: 'ciężkie' } as const;

/** Observed end-buyer orders of a sector, averaged over its buyers (1 = normal). */
export function demandIndex(ratios: Partial<Record<string, number>> | undefined): number | undefined {
  const values = Object.values(ratios ?? {}) as number[];
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined;
}

function EventCard({ event }: { event: ActiveEvent }) {
  const { game, rules } = useUi();
  const rule = event.type === 'failure' ? undefined : rules.dynamics!.shocks[event.type];
  const good = rule ? isFavourable(rule) : false;
  const size = percent(event.intensity);
  const effect = !rule || rule.effect === 'capacity'
    ? `moce −${size}`
    : rule.effect === 'wage'
      ? `koszt pracy ${rule.direction < 0 ? '−' : '+'}${size}`
      : `popyt docelowo ${rule.direction > 0 ? '+' : '−'}${size}`;
  const failed = event.type === 'failure' ? game.firms[event.firmIds[0]] : undefined;
  const cause = game.news.find((n) => n.event?.shockId === event.shockId && n.event.phase === 'active');

  /** Last week before the event began, if it is still in the history. */
  const before = (id: FirmId) => game.firms[id].reports.find((r) => r.turn === event.start - 1);
  const priceBefore = (id: FirmId) => game.valuationHistory[event.start - 1 - game.historyStart]?.[id]?.price;

  return (
    <li className={`event ${good ? 'good' : 'bad'} event-${event.severity}`} data-testid="event">
      <div className="news-head">
        <span className={`kind ${good ? 'kind-forecast' : 'kind-warning'}`}>{good ? 'Korzystne' : SEVERITY[event.severity]}</span>
        <strong>{shockLabel(rules, event.type, event.firmIds)}</strong>
        <span className="muted">od tygodnia {event.start} · {effect}</span>
        {event.endingAnnounced && <span className="muted">· zapowiadany koniec (prognoza)</span>}
      </div>
      {cause && <p>{cause.body}</p>}
      {failed && event.repair && (
        <p className={event.delayed ? 'down' : ''}>
          Naprawa: zapłacono {money(event.repair.cost - (failed.repairDue ?? 0))} z {money(event.repair.cost)}
          {event.delayed ? ' — spółce brakuje gotówki, zakład pracuje w ograniczonym zakresie.' : '.'}
        </p>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr><th>Spółka</th><th>Produkcja przed → teraz</th><th>Przychód przed → teraz</th><th>Kurs od początku</th><th>Twoje udziały</th></tr>
          </thead>
          <tbody>
            {event.firmIds.map((id) => {
              const then = before(id);
              const now = game.firms[id].reports.at(-1);
              const old = priceBefore(id);
              const mine = holding(game, id, 'player');
              return (
                <tr key={id}>
                  <td><FirmLink firmId={id} /></td>
                  <td className="num">{then && now ? `${units(then.output)} → ${units(now.output)}` : now ? units(now.output) : '—'}</td>
                  <td className="num">{then && now ? `${money(then.revenue)} → ${money(now.revenue)}` : now ? money(now.revenue) : '—'}</td>
                  <td className="num">{old ? <Delta value={game.valuationHistory.at(-1)![id].price / old - 1} /> : '—'}</td>
                  <td className="num">{mine > 0 ? <b>{mine}</b> : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </li>
  );
}

export function Situation() {
  const { game, rules, open, world } = useUi();
  const view = publicView(game);
  const [all, setAll] = useState(false);
  if (!view.events || !view.economy) return null;
  const signals = openSignals(view).sort((a, b) => b.signal.probability - a.signal.probability);
  const last = game.sectorReports.at(-1);
  const earlier = game.sectorReports.at(-5);
  const mine = (ids: FirmId[]) => ids.filter((id) => holding(view, id, 'player') > 0);
  const order = { severe: 0, major: 1, minor: 2 };
  const events = [...view.events].sort(
    (a, b) => mine(b.firmIds).length - mine(a.firmIds).length || order[a.severity] - order[b.severity] || b.start - a.start,
  );
  const exposed = [
    ...new Set(
      [
        ...events.filter((e) => e.type === 'failure' || !isFavourable(rules.dynamics!.shocks[e.type])).flatMap((e) => e.firmIds),
        ...signals
          .filter((s) => s.signal.type === 'failure' || !isFavourable(rules.dynamics!.shocks[s.signal.type]))
          .flatMap((s) => s.signal.firmIds),
      ].filter((id) => holding(view, id, 'player') > 0),
    ),
  ];

  return (
    <>
      {exposed.length > 0 && (
        <div className="alert alert-warning" role="status" data-testid="portfolio-alert">
          <b>Twój portfel:</b> zdarzenia lub ostrzeżenia dotyczą{' '}
          {exposed.map((id) => <span key={id} className="alert-firm"><FirmLink firmId={id} /></span>)}
        </div>
      )}
      <Panel
        title="Sytuacja w gospodarce"
        testId="situation"
        aside={<button type="button" className="link" onClick={() => open('map')}>Mapa zależności →</button>}
      >
        <p data-testid="cycle">
          Koniunktura: <b className={`phase phase-${view.economy.phase}`}>{PHASE_NAMES[view.economy.phase]}</b>
          <span className="muted">
            {' '}— ocena ekonomistów{view.economy.since > 0 ? ` z tygodnia ${view.economy.since}` : ' na start kariery'}, publikowana z opóźnieniem
          </span>
        </p>
        {last && (
          <div className="tiles" aria-label="Popyt odbiorców końcowych">
            {world.sectorIds.map((s: SectorId) => {
              const now = demandIndex(last[s].finalDemand);
              const then = demandIndex(earlier?.[s].finalDemand);
              if (now === undefined) return null;
              return (
                <div key={s} className="tile">
                  <SectorTag sector={s} />
                  <strong className={now > 1.05 ? 'up' : now < 0.95 ? 'down' : ''}>{percent(now)}</strong>
                  <span className="muted">popytu normalnego</span>
                  {then !== undefined && <span className="muted">4 tyg.: {signedPercent(now - then, 0)}</span>}
                </div>
              );
            })}
          </div>
        )}
        <h3>Trwające zdarzenia ({events.length})</h3>
        {events.length === 0 ? (
          <p className="muted">Spokojny okres: żadnych znanych zakłóceń.</p>
        ) : (
          <ul className="events">{(all ? events : events.slice(0, 4)).map((e) => <EventCard key={e.shockId} event={e} />)}</ul>
        )}
        <h3>Sygnały i ostrzeżenia ({signals.length})</h3>
        {signals.length === 0 ? (
          <p className="muted">Brak aktualnych sygnałów. Część zdarzeń przychodzi bez ostrzeżenia.</p>
        ) : (
          <ul className="news" data-testid="signals">
            {(all ? signals : signals.slice(0, 5)).map(({ item, signal, age }) => (
              <li key={item.id} className={`news-${item.kind}`}>
                <div className="news-head">
                  <span className={`kind kind-${item.kind}`}>
                    {item.kind === 'rumor' ? 'Niepotwierdzone' : item.kind === 'forecast' ? 'Prognoza' : 'Ostrzeżenie'}
                  </span>
                  <strong>{item.title}</strong>
                  <span className="muted">
                    ok. {Math.round(signal.probability * 100)} na 100 · {signal.window - age === 1 ? 'ostatni tydzień okna' : `okno: jeszcze ${signal.window - age} tyg.`}
                  </span>
                </div>
                <div className="news-links">
                  {(signal.firmIds.length > 0 ? signal.firmIds : world.firms.map((f) => f.id)).slice(0, 4).map((id) => (
                    <FirmLink key={id} firmId={id} />
                  ))}
                  {mine(signal.firmIds).length > 0 && (
                    <span className="gold">masz udziały: {mine(signal.firmIds).map((id) => firmConfig(id).name).join(', ')}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {(events.length > 4 || signals.length > 5) && (
          <button type="button" onClick={() => setAll(!all)} data-testid="all-events">
            {all ? 'Pokaż tylko najważniejsze' : `Pokaż wszystkie (zdarzenia ${events.length}, sygnały ${signals.length})`}
          </button>
        )}
        <p className="muted">
          Liczby przy sygnałach mówią, jak często doniesienia danej klasy się sprawdzają. Rywale widzą dokładnie to samo.
          Zmiana kursu spółki może mieć kilka przyczyn naraz.
        </p>
      </Panel>
    </>
  );
}
