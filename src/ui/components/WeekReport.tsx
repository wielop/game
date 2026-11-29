import { useEffect, useRef } from 'react';
import { isTrade, type OrderStatus } from '../../engine/types';
import { ranking, scoreOf } from '../../engine/scoring';
import { tradingCost } from '../../engine/summary';
import { useUi } from '../context';
import { firmName, investorName, money, orderLabel, signedMoney } from '../format';
import { Delta, headlines, NewsList } from './common';

const STATUS: Record<OrderStatus, string> = {
  filled: 'Zrealizowane',
  partial: 'Częściowo',
  unfilled: 'Niezrealizowane',
  accepted: 'Przyjęte',
  rejected: 'Odrzucone',
  countered: 'Kontroferta',
};

export function WeekReport({ onClose }: { onClose: () => void }) {
  const { game, world } = useUi();
  const week = game.turn - 1;
  const latest = game.wealthHistory[game.wealthHistory.length - 1];
  const now = scoreOf(latest.values.player);
  const before = scoreOf(game.wealthHistory[game.wealthHistory.length - 2].values.player);
  const mine = game.decisions.filter((d) => d.turn === week && d.investorId === 'player');
  const rivals = game.decisions.filter((d) => d.turn === week && d.investorId !== 'player');
  const dividends = game.ledger
    .filter((t) => t.turn === week && t.reason === 'dividend' && t.to === 'player')
    .reduce((sum, t) => sum + t.amount, 0);
  const news = game.news.filter((n) => n.turn === week + 1).sort((a, b) => b.importance - a.importance);
  const top = headlines(news, (id) => (game.shares[id]?.player ?? 0) > 0);
  const place = ranking(latest, [...world.investorIds]).find((r) => r.investorId === 'player')!.place;
  const levy = game.ledger
    .filter((t) => t.turn === week && t.reason === 'circulation' && t.from === 'player')
    .reduce((sum, t) => sum + t.amount, 0);
  const cost = tradingCost(game, 'player', week);
  const repairs = game.ledger.filter(
    (t) => t.turn === week && t.reason === 'repair' && (game.shares[t.firmId!].player ?? 0) > 0,
  );
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <div className="overlay">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="week-report-title" data-testid="week-report">
        <h2 id="week-report-title" tabIndex={-1} ref={heading}>Tydzień {week} rozliczony</h2>
        <div className="report-headline">
          <div>
            <span>{game.market ? 'Majątek netto (szacunek)' : 'Majątek realizowalny'}</span>
            <strong>{money(now)}</strong>
            <span>{signedMoney(now - before)} <Delta value={now / before - 1} /></span>
          </div>
          <div>
            <span>Dywidendy</span>
            <strong>{money(dividends)}</strong>
          </div>
          <div>
            <span>Miejsce w rankingu</span>
            <strong>{place} / {world.investorIds.length}</strong>
          </div>
        </div>
        {cost < 0 && (
          <p className="muted" data-testid="trading-cost">
            {game.market ? (
              <>Transakcje po cenach innych niż wycena zmieniły majątek o <b className="down">{signedMoney(cost)}</b>.</>
            ) : (
              <>W tej zmianie jest <b className="down">{signedMoney(cost)}</b> kosztu transakcji: spread i narzut za wielkość
              pakietu liczą się przy kupnie i jeszcze raz w wycenie sprzedaży. Zwraca się dopiero z zysków spółki.</>
            )}
          </p>
        )}
        {repairs.length > 0 && (
          <p className="muted">
            Naprawy opłacone przez spółki, w których masz udziały:{' '}
            {repairs.map((t) => `${firmName(t.firmId!)} ${money(t.amount)}`).join(', ')}.
          </p>
        )}
        {levy > 0 && (
          <p className="muted">
            Danina od bezczynnej gotówki: <b className="down">−{money(levy)}</b>. Gotówka ponad próg wraca co tydzień
            do gospodarki — zainwestowana nie podlega daninie.
          </p>
        )}
        {mine.length > 0 && (
          <>
            <h3>Twoje zlecenia</h3>
            <ul className="plain">
              {mine.map((d, i) => (
                <li key={i}>
                  {orderLabel(d.order)}
                  {d.cancelled && <b className="down" data-testid="cancelled-order"> — ANULOWANE: {d.cancelled.toLowerCase()}</b>}
                  {d.status ? (
                    <span data-testid="outcome">
                      {' — '}<b className={d.status === 'filled' || d.status === 'accepted' ? 'up' : d.status === 'partial' || d.status === 'countered' ? 'gold' : 'down'}>{STATUS[d.status]}</b>
                      {(d.filledShares ?? 0) > 0 && <> {d.filledShares} ud. za {money(d.amount ?? 0)}</>}. {d.note}
                    </span>
                  ) : isTrade(d.order) && (
                    <> — zrealizowano {d.filledShares} ud. za {money(d.amount ?? 0)}
                      {(d.filledShares ?? 0) < d.order.shares && <b className="down"> (mniej niż w zleceniu: rywale chcieli tych samych udziałów)</b>}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
        <h3>Co się wydarzyło</h3>
        {news.length > 0 ? <NewsList items={top.shown} /> : <p className="muted">Spokojny tydzień: pełne dostawy i brak dużych zmian cen.</p>}
        {top.rest > 0 && <p className="muted">Jeszcze {top.rest} mniej istotnych wiadomości w serwisie informacyjnym.</p>}
        <h3>Ruchy rywali</h3>
        {rivals.length === 0 ? (
          <p className="muted">Rywale nic nie zrobili.</p>
        ) : (
          <ul className="plain rivals">
            {rivals
              .filter((d) => d.status !== 'unfilled')
              // Of eight competitors show what changes ownership or companies, and their trades in the player's firms.
              .filter((d) => rivals.length <= 12 || !isTrade(d.order) || (game.shares[d.order.firmId]?.player ?? 0) > 0)
              .slice(0, 16)
              .map((d, i) => (
              <li key={i}>
                <b>{investorName(d.investorId)}:</b> {d.reason}
                {isTrade(d.order) && d.filledShares !== d.order.shares && <em> (zrealizowano {d.filledShares} ud. {firmName(d.order.firmId)})</em>}
                {d.status && (d.order.type === 'offer' || d.order.type === 'reply') && <em> — {STATUS[d.status].toLowerCase()}</em>}
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="primary" onClick={onClose} data-testid="close-report">
          {game.status === 'finished' ? 'Podsumowanie rozgrywki' : `Przejdź do tygodnia ${game.turn}`}
        </button>
      </div>
    </div>
  );
}
