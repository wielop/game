import { useState } from 'react';
import { buyCost, holding, sellProceeds } from '../../engine/exchange';
import { checkOrders } from '../../engine/orders';
import type { Order } from '../../engine/types';
import { useUi } from '../context';
import { firmName, money, percent } from '../format';
import { withOrder } from '../useGame';

export function TradeBox({ firmId, initialSide = 'buy' }: { firmId: string; initialSide?: 'buy' | 'sell' }) {
  const { game, rules, pending, queue } = useUi();
  const { market } = rules;
  const queued = pending.find((o) => o.firmId === firmId && o.type !== 'policy');
  // With nothing left to buy, start on the selling side.
  const soldOut = holding(game, firmId, 'marketFund') === 0 && holding(game, firmId, 'player') > 0;
  const [side, setSide] = useState<'buy' | 'sell'>(
    queued && queued.type !== 'policy' ? queued.type : soldOut ? 'sell' : initialSide,
  );
  const [text, setText] = useState(
    queued && queued.type !== 'policy' ? String(queued.shares) : soldOut ? String(holding(game, firmId, 'player')) : '5',
  );
  const [added, setAdded] = useState(false);

  const owned = holding(game, firmId, 'player');
  const free = holding(game, firmId, 'marketFund');
  const price = game.valuationHistory[game.valuationHistory.length - 1][firmId].price;
  const shares = Number(text);
  const valid = Number.isInteger(shares) && shares >= 1 && shares <= 100;
  const order: Order = { type: side, firmId, shares: valid ? shares : 0 };
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const amount = !valid ? 0 : side === 'buy' ? buyCost(market, price, shares) : sellProceeds(market, price, Math.min(shares, owned || shares));
  const premium = valid && price > 0 ? Math.abs(amount / (price * shares) - 1) : 0;
  const resale = valid && side === 'buy' ? sellProceeds(market, price, owned + shares) - sellProceeds(market, price, owned) : 0;

  const largest = (): number => {
    for (let n = side === 'buy' ? free : owned; n > 0; n--) {
      if (checkOrders(game, 'player', withOrder(pending, { type: side, firmId, shares: n })).ok) return n;
    }
    return 0;
  };
  const choose = (n: number) => {
    setText(String(n));
    setAdded(false);
  };
  const toControl = market.controlThreshold - owned;

  if (game.status !== 'playing') return <p className="muted">Rozgrywka jest zakończona.</p>;

  return (
    <div className="trade" data-testid={`trade-${firmId}`}>
      <div className="segmented" role="group" aria-label="Rodzaj zlecenia">
        <button type="button" className={side === 'buy' ? 'on' : ''} onClick={() => { setSide('buy'); setAdded(false); }}>
          Kupno
        </button>
        <button type="button" className={side === 'sell' ? 'on' : ''} disabled={owned === 0} onClick={() => { setSide('sell'); choose(owned); }}>
          Sprzedaż
        </button>
      </div>
      <label className="shares-input">
        Liczba udziałów
        <input
          type="number"
          min={1}
          max={100}
          value={text}
          onChange={(e) => { setText(e.target.value); setAdded(false); }}
          data-testid="shares-input"
        />
      </label>
      <div className="quick">
        {[1, 5, 10].map((n) => (
          <button type="button" key={n} onClick={() => choose(n)}>{n}</button>
        ))}
        <button type="button" onClick={() => choose(largest())}>Maks.</button>
        {side === 'buy' && toControl > 0 && toControl <= free && (
          <button type="button" onClick={() => choose(toControl)}>Do kontroli ({toControl})</button>
        )}
      </div>
      <dl className="trade-preview">
        <dt>{side === 'buy' ? 'Zapłacisz' : 'Otrzymasz'}</dt>
        <dd data-testid="trade-amount">{valid ? money(amount) : '—'}</dd>
        <dt title={`Spread ${percent(market.halfSpread)} w każdą stronę plus ${percent(market.slippagePerShare, 1)} za każdy udział powyżej ${market.freeShares} w jednym zleceniu.`}>
          {side === 'buy' ? 'Narzut ponad kurs' : 'Dyskonto od kursu'}
        </dt>
        <dd>{valid ? percent(premium, 1) : '—'}</dd>
        {side === 'buy' && (
          <>
            <dt title="O tyle spadnie Twój majątek realizowalny zaraz po zakupie, jeśli kurs się nie zmieni.">
              Koszt wejścia i wyjścia
            </dt>
            <dd className="down">{valid ? money(amount - resale) : '—'}</dd>
          </>
        )}
        <dt>Gotówka po zleceniach</dt>
        <dd>{check.ok ? money(check.cashAfter) : '—'}</dd>
      </dl>
      <p className="muted">
        Masz {owned} ud. · wolne w funduszu: {free} ud.
        {free > 0 ? ' Rywale mogą kupować jednocześnie — wtedy udziały są dzielone proporcjonalnie.' : ''}
      </p>
      {!check.ok && <ul className="errors" role="alert">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <button
        type="button"
        className="primary"
        disabled={!check.ok}
        onClick={() => setAdded(queue(order).length === 0)}
        data-testid="queue-order"
      >
        {queued ? 'Zmień zlecenie' : 'Dodaj do zleceń'}
      </button>
      {added && <p className="ok" role="status">Dodano: {side === 'buy' ? 'kupno' : 'sprzedaż'} {shares} ud. {firmName(firmId)}. Rozliczy się po zakończeniu tygodnia.</p>}
    </div>
  );
}
