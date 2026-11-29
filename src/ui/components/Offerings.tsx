/** WORLD-02: new share issues and listings — prepare one, subscribe, read the history. */
import { useState } from 'react';
import { preemption } from '../../engine/capital/offering';
import { holding } from '../../engine/exchange';
import { checkOrders, mayList } from '../../engine/orders';
import { controlNeeded, sharesOf } from '../../engine/shares';
import type { FirmId, Offering, Order } from '../../engine/types';
import { useUi } from '../context';
import { investorName, money, percent } from '../format';
import { withOrder } from '../useGame';
import { FirmLink } from './common';

const holder = (id: string) => (id === 'marketFund' ? 'Fundusz rynku' : investorName(id));

export function OfferingForm({ firmId }: { firmId: FirmId }) {
  const { game, rules, pending, queue } = useUi();
  const firm = game.firms[firmId];
  const value = game.valuationHistory.at(-1)![firmId].price;
  const issued = sharesOf(rules, firm);
  const owned = holding(game, firmId, 'player');
  const isPrivate = firm.listed === false;
  const [listing, setListing] = useState(isPrivate);
  const [fresh, setFresh] = useState(String(Math.max(1, Math.round(issued * (isPrivate ? 0.15 : 0.2)))));
  const [old, setOld] = useState(String(isPrivate ? Math.min(owned, Math.round(issued * 0.15)) : 0));
  const [price, setPrice] = useState(String(Math.round(value / 100)));
  const [minimum, setMinimum] = useState('');
  const [added, setAdded] = useState(false);
  const newShares = Number(fresh) || 0;
  const secondaryShares = isPrivate ? Number(old) || 0 : 0;
  const total = newShares + secondaryShares;
  const order: Order = {
    type: 'offering', firmId, newShares, secondaryShares, price: Math.round(Number(price) * 100),
    minShares: Number(minimum) || Math.ceil(total / 2), listing: isPrivate && listing,
  };
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const change = (next: () => void) => { next(); setAdded(false); };
  const issuedAfter = issued + newShares;
  const equity = game.valuationHistory.at(-1)![firmId].equity;
  const raised = newShares * order.price;
  const mineAfter = owned - secondaryShares;
  const holders = Object.entries(game.shares[firmId]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (!(firm.controller === 'player' || (isPrivate && mayList(game.shares[firmId], firm.controller, 'player')))) {
    return <p className="muted">Emisję ogłasza właściciel kontrolujący spółkę (debiut spółki bez kontrolującego — jej największy udziałowiec).</p>;
  }
  return (
    <div className="trade" data-testid={`offering-${firmId}`}>
      {isPrivate && (
        <label className="check">
          <input type="checkbox" checked={listing} onChange={(e) => change(() => setListing(e.target.checked))} data-testid="listing" />
          Debiut giełdowy (po udanej ofercie udziały są notowane)
        </label>
      )}
      <label className="shares-input">Nowe udziały — pieniądze trafiają do spółki
        <input type="number" min={0} max={issued} value={fresh} onChange={(e) => change(() => setFresh(e.target.value))} data-testid="new-shares" />
      </label>
      {isPrivate && (
        <label className="shares-input">Twoje udziały na sprzedaż — pieniądze trafiają do Ciebie (masz {owned})
          <input type="number" min={0} max={owned} value={old} onChange={(e) => change(() => setOld(e.target.value))} data-testid="old-shares" />
        </label>
      )}
      <label className="shares-input">Cena za udział ($)
        <input type="number" min={1} value={price} onChange={(e) => change(() => setPrice(e.target.value))} data-testid="offering-price" />
      </label>
      <label className="shares-input">Minimum zapisów (udziały)
        <input type="number" min={1} max={total} value={minimum} placeholder={String(Math.ceil(total / 2))} onChange={(e) => change(() => setMinimum(e.target.value))} />
      </label>
      <dl className="trade-preview" data-testid="dilution">
        <dt>Udziałów: dziś → po emisji</dt><dd>{issued} → {issuedAfter}</dd>
        <dt>Do spółki / do Ciebie (przy pełnej sprzedaży)</dt><dd>{money(raised)} / {money(secondaryShares * order.price)}</dd>
        <dt>Wartość udziału (szacunek)</dt><dd>{money(value)} → {money(Math.round((equity + raised) / Math.max(1, issuedAfter)))}</dd>
        <dt>Twój udział bez zapisu</dt><dd>{percent(owned / issued)} → {percent(mineAfter / issuedAfter)}</dd>
        <dt>Kontrola</dt>
        <dd>{owned >= controlNeeded(rules, firm) && mineAfter < Math.floor(issuedAfter / 2) + 1 ? 'Możesz stracić kontrolę — zapisz się na nowe udziały.' : 'bez zmian dla Ciebie przy tych liczbach'}</dd>
      </dl>
      <div className="scroll">
        <table>
          <thead><tr><th>Udziałowiec</th><th>Dziś</th><th>Bez zapisu</th><th>Prawo pierwszeństwa</th></tr></thead>
          <tbody>
            {holders.map(([id, n]) => (
              <tr key={id}>
                <td>{holder(id)}</td>
                <td className="num">{percent(n / issued, 1)}</td>
                <td className="num">{percent((n - (id === 'player' ? secondaryShares : 0)) / issuedAfter, 1)}</td>
                <td className="num">{preemption(rules, game, { firmId, newShares }, id)} ud.</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">Zapisy w następnym tygodniu. Nikt nie musi kupić; poniżej minimum nic się nie dzieje. Nowy kapitał zwiększa majątek spółki dokładnie o wpłacone pieniądze.</p>
      {!check.ok && <ul className="errors" role="alert">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <button type="button" className="primary" disabled={!check.ok} onClick={() => setAdded(queue(order).length === 0)} data-testid="queue-offering">
        {order.listing ? 'Ogłoś debiut' : 'Ogłoś emisję'}
      </button>
      {added && <p className="ok" role="status">Dodano do zleceń.</p>}
    </div>
  );
}

function Subscribe({ offering }: { offering: Offering }) {
  const { game, rules, pending, queue } = useUi();
  const rights = preemption(rules, game, offering, 'player');
  const [shares, setShares] = useState(String(Math.max(1, rights || 5)));
  const [errors, setErrors] = useState<string[]>([]);
  const queued = pending.find((o) => o.type === 'subscribe' && o.offeringId === offering.id);
  return (
    <div className="quick">
      <label>Zapisuję się na (pierwszeństwo: {rights})
        <input type="number" min={1} value={shares} onChange={(e) => setShares(e.target.value)} data-testid="subscribe-shares" />
      </label>
      <button type="button" data-testid="queue-subscribe"
        onClick={() => setErrors(queue({ type: 'subscribe', firmId: offering.firmId, offeringId: offering.id, shares: Number(shares) || 0 }))}>
        Zapisz się za {money((Number(shares) || 0) * offering.price)}
      </button>
      {queued && <span className="ok">W zleceniach.</span>}
      {errors.length > 0 && <ul className="errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </div>
  );
}

export function OfferingList({ firmId }: { firmId?: FirmId }) {
  const { game } = useUi();
  const list = [...(game.offerings ?? [])].filter((o) => !firmId || o.firmId === firmId).reverse();
  const shown = [...list.filter((o) => o.status === 'open'), ...list.filter((o) => o.status !== 'open').slice(0, 8)];
  if (shown.length === 0) return <p className="muted">Nie ma emisji ani debiutów.</p>;
  return (
    <ul className="events" data-testid="offerings">
      {shown.map((o) => (
        <li key={o.id} className="event">
          <div className="news-head">
            <span className={`kind ${o.status === 'failed' ? 'kind-warning' : 'kind-fact'}`}>{o.status === 'open' ? 'Zapisy' : o.status === 'completed' ? 'Zakończona' : 'Nieudana'}</span>
            <strong>{o.listing ? 'Debiut' : 'Emisja'}: <FirmLink firmId={o.firmId} /></strong>
            <span className="muted">tydzień {o.made} · {holder(o.by)}</span>
          </div>
          <p>
            Po {money(o.price)}: nowych {o.newShares}{o.secondaryShares ? `, od właściciela ${o.secondaryShares}` : ''}, minimum {o.minShares}.
            {o.status === 'completed' && ` Spółka pozyskała ${money(o.raised)}${o.paidToSeller ? `, sprzedający ${money(o.paidToSeller)}` : ''}: ${o.subscriptions.filter((s) => s.granted > 0).map((s) => `${holder(s.investor)} ${s.granted}`).join(', ')}.`}
            {o.status === 'failed' && ` ${o.note}.`}
          </p>
          {o.status === 'open' && o.by !== 'player' && o.made < game.turn && <Subscribe offering={o} />}
          {o.status === 'open' && o.by === 'player' && o.made < game.turn && o.newShares > 0 && <Subscribe offering={o} />}
        </li>
      ))}
    </ul>
  );
}
