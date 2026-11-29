import { checkOrders } from '../../engine/orders';
import { isTrade } from '../../engine/types';
import { useUi } from '../context';
import { money, orderLabel } from '../format';

export function OrderPanel(props: { onRemove: (index: number) => void; onEnd: () => void; error: string | null }) {
  const { game, rules, pending, openFirm, open } = useUi();
  const check = checkOrders(game, 'player', pending);
  const turns = game.turn - 1;

  if (game.status === 'finished') {
    return (
      <aside className="orders">
        <h2>Koniec rozgrywki</h2>
        <p className="muted">Rozegrano {turns} tygodni.</p>
        <button type="button" className="primary" onClick={() => open('summary')}>Zobacz podsumowanie</button>
      </aside>
    );
  }
  return (
    <aside className="orders" data-testid="order-panel">
      <h2>Zlecenia · tydzień {game.turn}</h2>
      <ol>
        {rules.exchange && pending.length === 0 && <li className="empty">Brak zleceń na ten tydzień</li>}
        {Array.from({ length: rules.exchange ? pending.length : rules.rules.actionsPerTurn }, (_, i) => {
          const order = pending[i];
          if (!order) return <li key={i} className="empty">Wolne działanie</li>;
          const preview = check.previews.find((p) => p.order === order);
          return (
            <li key={i}>
              <button type="button" className="link" onClick={() => openFirm(order.firmId)}>{orderLabel(order)}</button>
              <span className="num">
                {!isTrade(order) || !preview ? '' : `${order.type === 'buy' ? '−' : '+'}${money(preview.amount)}`}
              </span>
              <button type="button" className="remove" aria-label={`Usuń zlecenie: ${orderLabel(order)}`} onClick={() => props.onRemove(i)}>×</button>
            </li>
          );
        })}
      </ol>
      <dl>
        <dt>Gotówka teraz</dt>
        <dd>{money(game.accounts.player)}</dd>
        <dt>{rules.exchange ? 'Wolna po rezerwacjach' : 'Po rozliczeniu zleceń'}</dt>
        <dd data-testid="cash-after">{money(check.cashAfter)}</dd>
      </dl>
      {!check.ok && <ul className="errors" role="alert">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {props.error && <p className="errors" role="alert">Błąd silnika: {props.error}</p>}
      <button type="button" className="primary end-turn" disabled={!check.ok} onClick={props.onEnd} data-testid="end-turn">
        {pending.length === 0 ? 'Zakończ tydzień bez działań' : 'Zakończ tydzień'} →
      </button>
      <p className="muted">Przeglądanie i analiza są darmowe. Rywale decydują równocześnie i nie widzą Twoich zleceń.</p>
    </aside>
  );
}
