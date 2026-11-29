import { useEffect, useRef } from 'react';
import { INVESTOR_IDS } from '../../engine/types';
import { ranking } from '../../engine/scoring';
import { tradingCost } from '../../engine/summary';
import { useUi } from '../context';
import { firmName, investorName, money, orderLabel, signedMoney } from '../format';
import { Delta, NewsList } from './common';

export function WeekReport({ onClose }: { onClose: () => void }) {
  const { game } = useUi();
  const week = game.turn - 1;
  const latest = game.wealthHistory[game.wealthHistory.length - 1];
  const now = latest.values.player.realizable;
  const before = game.wealthHistory[game.wealthHistory.length - 2].values.player.realizable;
  const mine = game.decisions.filter((d) => d.turn === week && d.investorId === 'player');
  const rivals = game.decisions.filter((d) => d.turn === week && d.investorId !== 'player');
  const dividends = game.ledger
    .filter((t) => t.turn === week && t.reason === 'dividend' && t.to === 'player')
    .reduce((sum, t) => sum + t.amount, 0);
  const news = game.news.filter((n) => n.turn === week + 1).sort((a, b) => b.importance - a.importance);
  const place = ranking(latest, [...INVESTOR_IDS]).find((r) => r.investorId === 'player')!.place;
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
            <span>Majątek realizowalny</span>
            <strong>{money(now)}</strong>
            <span>{signedMoney(now - before)} <Delta value={now / before - 1} /></span>
          </div>
          <div>
            <span>Dywidendy</span>
            <strong>{money(dividends)}</strong>
          </div>
          <div>
            <span>Miejsce w rankingu</span>
            <strong>{place} / {INVESTOR_IDS.length}</strong>
          </div>
        </div>
        {cost < 0 && (
          <p className="muted" data-testid="trading-cost">
            W tej zmianie jest <b className="down">{signedMoney(cost)}</b> kosztu transakcji: spread i narzut za wielkość
            pakietu liczą się przy kupnie i jeszcze raz w wycenie sprzedaży. Zwraca się dopiero z zysków spółki.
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
                  {d.order.type !== 'policy' && (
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
        {news.length > 0 ? <NewsList items={news} /> : <p className="muted">Spokojny tydzień: pełne dostawy i brak dużych zmian cen.</p>}
        <h3>Ruchy rywali</h3>
        {rivals.length === 0 ? (
          <p className="muted">Rywale nic nie zrobili.</p>
        ) : (
          <ul className="plain rivals">
            {rivals.map((d, i) => (
              <li key={i}>
                <b>{investorName(d.investorId)}:</b> {d.reason}
                {d.order.type !== 'policy' && d.filledShares !== d.order.shares && <em> (zrealizowano {d.filledShares} ud. {firmName(d.order.firmId)})</em>}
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
