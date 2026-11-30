/** WORLD-02: bids to shareholders — make one, answer one, follow what came of them. */
import { Fragment, useState } from 'react';
import { holdersOf, institutionalBid } from '../../engine/institutions';
import { fundAsk } from '../../engine/capital/tender';
import { holding } from '../../engine/exchange';
import { checkOrders } from '../../engine/orders';
import { controlNeeded, sharesOf } from '../../engine/shares';
import type { FirmId, Order, Tender } from '../../engine/types';
import { useUi } from '../context';
import { investorName, money, signedPercent } from '../format';
import { withOrder } from '../useGame';
import { FirmLink } from './common';

const holder = (id: string) => investorName(id);

export function TenderForm({ firmId }: { firmId: FirmId }) {
  const { game, rules, pending, queue } = useUi();
  const firm = game.firms[firmId];
  const value = game.valuationHistory.at(-1)![firmId].price;
  const owned = holding(game, firmId, 'player');
  const issued = sharesOf(rules, firm);
  const control = controlNeeded(rules, firm);
  const need = Math.max(1, control - owned);
  const [shares, setShares] = useState(String(Math.min(issued - owned, need + 5)));
  const [minimum, setMinimum] = useState(String(need));
  const [price, setPrice] = useState(String(Math.round((value * 1.15) / 100)));
  const [conditional, setConditional] = useState(owned < control);
  const [added, setAdded] = useState(false);
  const order: Order = {
    type: 'tender', firmId, shares: Number(shares) || 0, minShares: Number(minimum) || 0,
    price: Math.round(Number(price) * 100), requireControl: conditional,
  };
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const change = (next: () => void) => { next(); setAdded(false); };
  const others = Object.entries(game.shares[firmId]).filter(([id, n]) => id !== 'player' && n > 0).sort((a, b) => b[1] - a[1]);
  // What institutions would give up at this price: public rules, the other holders decide for themselves.
  const institutions = holdersOf(rules)
    .map((id) => {
      const held = holding(game, firmId, id);
      let gives = Math.min(held, order.shares);
      while (gives > 0 && fundAsk(rules, game, firmId, gives, 'player', id) > order.price) gives--;
      return { id, held, gives };
    })
    .filter((x) => x.held > 0 || x.id === 'marketFund');
  const enough = institutionalBid(rules, game, firmId, need, 'player');

  return (
    <div className="trade" data-testid={`tender-${firmId}`}>
      <p className="muted">
        Wezwanie trafia do wszystkich akcjonariuszy. Pieniądze są blokowane od razu, odpowiedzi i rozliczenie następują
        w kolejnym tygodniu — wszystko naraz albo wcale. Kontrolę daje {control} z {issued} udziałów; masz {owned}.
      </p>
      <label className="shares-input">Skupujesz najwyżej (udziały)
        <input type="number" min={1} max={issued - owned} value={shares} onChange={(e) => change(() => setShares(e.target.value))} data-testid="tender-shares" />
      </label>
      <label className="shares-input">Minimum, by wezwanie się udało
        <input type="number" min={1} value={minimum} onChange={(e) => change(() => setMinimum(e.target.value))} data-testid="tender-min" />
      </label>
      <label className="shares-input">Cena za udział ($)
        <input type="number" min={1} value={price} onChange={(e) => change(() => setPrice(e.target.value))} data-testid="tender-price" />
      </label>
      <label className="check">
        <input type="checkbox" checked={conditional} onChange={(e) => change(() => setConditional(e.target.checked))} />
        Tylko jeśli da mi kontrolę
      </label>
      <dl className="trade-preview">
        <dt>Zablokowana kwota</dt><dd>{money(order.shares * order.price || 0)}</dd>
        <dt>Premia ponad wycenę</dt><dd>{value > 0 ? signedPercent(order.price / value - 1) : '—'}</dd>
        {institutions.map((x) => (
          <Fragment key={x.id}>
            <dt>{holder(x.id)} odda przy tej cenie</dt>
            <dd data-testid={x.id === 'marketFund' ? 'tender-fund' : `tender-${x.id}`}>{x.gives} z {x.held} ud.</dd>
          </Fragment>
        ))}
      </dl>
      {rules.savings && owned < control && (
        <p className="muted" data-testid="tender-hint">
          {enough
            ? `Same instytucje oddadzą brakujące ${need} ud. od ceny ${money(enough.price)} (${signedPercent(enough.price / Math.max(1, value) - 1, 0)} wobec wyceny).`
            : `Instytucje nie mają razem brakujących ${need} ud. — potrzebni są także inni inwestorzy.`}
        </p>
      )}
      <p className="muted">Inni posiadacze: {others.filter(([id]) => !(holdersOf(rules) as string[]).includes(id)).map(([id, n]) => `${holder(id)} ${n}`).join(', ') || 'brak'} — każdy decyduje sam.</p>
      {!check.ok && <ul className="errors" role="alert">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <button type="button" className="primary" disabled={!check.ok} onClick={() => setAdded(queue(order).length === 0)} data-testid="queue-tender">
        Ogłoś wezwanie
      </button>
      {added && <p className="ok" role="status">Wezwanie dodane do zleceń. Rozliczenie za dwa zakończenia tygodnia.</p>}
    </div>
  );
}

function Answer({ tender }: { tender: Tender }) {
  const { game, pending, queue } = useUi();
  const owned = holding(game, tender.firmId, 'player');
  const reply = pending.find((o) => o.type === 'tender-reply' && o.tenderId === tender.id);
  const [shares, setShares] = useState(String(owned));
  const [errors, setErrors] = useState<string[]>([]);
  return (
    <div className="quick">
      <label>Sprzedaję (masz {owned})
        <input type="number" min={1} max={owned} value={shares} onChange={(e) => setShares(e.target.value)} data-testid="reply-shares" />
      </label>
      <button type="button" data-testid="reply-tender"
        onClick={() => setErrors(queue({ type: 'tender-reply', firmId: tender.firmId, tenderId: tender.id, shares: Number(shares) || 0 }))}>
        Przyjmij wezwanie
      </button>
      {reply && <span className="ok">W zleceniach: {(reply as { shares: number }).shares} ud.</span>}
      {errors.length > 0 && <ul className="errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </div>
  );
}

export function TenderList({ firmId }: { firmId?: FirmId }) {
  const { game } = useUi();
  const tenders = [...(game.tenders ?? [])].filter((t) => !firmId || t.firmId === firmId).reverse();
  const open = tenders.filter((t) => t.status === 'open');
  const closed = tenders.filter((t) => t.status !== 'open').slice(0, 8);
  if (tenders.length === 0) return <p className="muted">Nie ma wezwań.</p>;
  return (
    <ul className="events" data-testid="tenders">
      {[...open, ...closed].map((t) => {
        const value = game.valuationHistory.at(-1)![t.firmId]?.price ?? t.price;
        return (
          <li key={t.id} className="event">
            <div className="news-head">
              <span className={`kind ${t.status === 'failed' ? 'kind-warning' : 'kind-fact'}`}>{t.status === 'open' ? 'Otwarte' : t.status === 'completed' ? 'Rozliczone' : 'Nieudane'}</span>
              <strong>{holder(t.bidder)} → <FirmLink firmId={t.firmId} /></strong>
              <span className="muted">tydzień {t.made}</span>
            </div>
            <p>
              Do {t.maxShares} ud. po {money(t.price)}{t.status === 'open' ? ` (${signedPercent(t.price / Math.max(1, value) - 1, 0)} wobec wyceny)` : ''}, minimum {t.minShares}
              {t.requireControl ? ', warunek: kontrola' : ''}.
              {t.status === 'completed' && ` Kupiono: ${t.responses.filter((r) => r.bought > 0).map((r) => `${holder(r.holder)} ${r.bought}`).join(', ')}.`}
              {t.status === 'failed' && ` ${t.note}.`}
            </p>
            {t.status === 'open' && t.bidder !== 'player' && t.made < game.turn && holding(game, t.firmId, 'player') > 0 && <Answer tender={t} />}
          </li>
        );
      })}
    </ul>
  );
}
