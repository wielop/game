/** Capital market (MKT-01): order ticket, public interest, history and block offers of one company. */
import { useState } from 'react';
import { fundQuotes } from '../../engine/capital/fund';
import { holding } from '../../engine/exchange';
import { checkOrders } from '../../engine/orders';
import { INVESTOR_IDS, type InvestorId, type Order, type StandingOffer, type TradeOrder } from '../../engine/types';
import { useUi } from '../context';
import { firmName, investorName, money, percent, signedPercent } from '../format';
import { withOrder } from '../useGame';

const dollars = (cents: number) => String(Math.round(cents / 100));

function OrderTicket({ firmId }: { firmId: string }) {
  const { game, rules, pending, queue } = useUi();
  const exchange = rules.exchange!;
  const value = game.valuationHistory.at(-1)![firmId].price;
  const owned = holding(game, firmId, 'player');
  const queued = pending.find((o) => o.firmId === firmId && (o.type === 'buy' || o.type === 'sell'));
  const trade = queued && (queued.type === 'buy' || queued.type === 'sell') ? queued : undefined;
  const quick = (side: 'buy' | 'sell') => dollars(value * (1 + (side === 'buy' ? exchange.quickMargin : -exchange.quickMargin)));
  const [side, setSide] = useState<'buy' | 'sell'>(trade?.type ?? 'buy');
  const [shares, setShares] = useState(String(trade?.shares ?? 5));
  const [limit, setLimit] = useState(trade?.limit ? dollars(trade.limit) : quick(trade?.type ?? 'buy'));
  const [added, setAdded] = useState(false);

  const order: TradeOrder = { type: side, firmId, shares: Number(shares), limit: Math.round(Number(limit) * 100) };
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const fund = fundQuotes(rules, game, firmId);
  const ladder = side === 'buy' ? fund.asks : fund.bids;
  const fromFund = ladder
    .filter((q) => (side === 'buy' ? q.price <= order.limit! : q.price >= order.limit!))
    .reduce((n, q) => n + q.shares, 0);
  const change = (next: () => void) => { next(); setAdded(false); };

  return (
    <div className="trade" data-testid={`trade-${firmId}`}>
      <div className="segmented" role="group" aria-label="Rodzaj zlecenia">
        <button type="button" className={side === 'buy' ? 'on' : ''} onClick={() => change(() => { setSide('buy'); setLimit(quick('buy')); })}>Kupno</button>
        <button type="button" className={side === 'sell' ? 'on' : ''} disabled={owned === 0} onClick={() => change(() => { setSide('sell'); setLimit(quick('sell')); setShares(String(owned)); })}>Sprzedaż</button>
      </div>
      <label className="shares-input">
        Liczba udziałów
        <input type="number" min={1} max={100} value={shares} onChange={(e) => change(() => setShares(e.target.value))} data-testid="shares-input" />
      </label>
      <label className="shares-input">
        {side === 'buy' ? 'Najwyższa cena za udział ($)' : 'Najniższa cena za udział ($)'}
        <input type="number" min={1} value={limit} onChange={(e) => change(() => setLimit(e.target.value))} data-testid="limit-input" />
      </label>
      <div className="quick">
        <button type="button" onClick={() => change(() => setLimit(quick(side)))} title={`Wycena ${side === 'buy' ? '+' : '−'}${percent(exchange.quickMargin)}`}>Szybkie zlecenie</button>
        <button type="button" onClick={() => change(() => setLimit(dollars(value)))}>Po wycenie</button>
      </div>
      <dl className="trade-preview">
        <dt>Wycena fundamentalna</dt><dd>{money(value)}</dd>
        <dt>{side === 'buy' ? 'Rezerwujesz najwyżej' : 'Otrzymasz co najmniej (jeśli się zrealizuje)'}</dt>
        <dd data-testid="trade-amount">{money((order.shares || 0) * (order.limit || 0))}</dd>
        <dt title="Oferta funduszu jest pewna na ten tydzień, ale inni mogą chcieć tych samych udziałów.">
          Fundusz {side === 'buy' ? 'sprzedaje' : 'kupuje'} w tym limicie (szacunek)
        </dt>
        <dd>{Math.min(fromFund, order.shares || 0)} ud.</dd>
        <dt>Gotówka po rezerwacjach</dt><dd>{check.ok ? money(check.cashAfter) : '—'}</dd>
      </dl>
      <p className="muted">
        Masz {owned} ud. Rozliczenie to jedna aukcja na koniec tygodnia: płacisz cenę rozliczenia, nigdy gorszą niż limit.
        Niewykonana reszta wygasa. Wpływy ze sprzedaży możesz wydać dopiero za tydzień.
      </p>
      {!check.ok && <ul className="errors" role="alert">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <button type="button" className="primary" disabled={!check.ok} onClick={() => setAdded(queue(order).length === 0)} data-testid="queue-order">
        {trade ? 'Zmień zlecenie' : 'Dodaj do zleceń'}
      </button>
      {added && <p className="ok" role="status">Dodano: {side === 'buy' ? 'kupno' : 'sprzedaż'} {shares} ud. {firmName(firmId)}.</p>}
    </div>
  );
}

function BlockOffer({ firmId }: { firmId: string }) {
  const { game, rules, pending, queue } = useUi();
  const value = game.valuationHistory.at(-1)![firmId].price;
  const rivals = INVESTOR_IDS.filter((id) => id !== 'player');
  const biggest = [...rivals].sort((a, b) => holding(game, firmId, b) - holding(game, firmId, a))[0];
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [counterparty, setCounterparty] = useState<InvestorId>(biggest);
  const [shares, setShares] = useState('10');
  const [price, setPrice] = useState(dollars(value * 1.1));
  const [added, setAdded] = useState(false);
  const count = Number(shares) || 0;
  const order: Order = { type: 'offer', firmId, side, counterparty, shares: count, price: Math.round(Number(price) * 100) };
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const threshold = rules.market.controlThreshold;
  const mine = holding(game, firmId, 'player');
  const theirs = holding(game, firmId, counterparty);
  const after = mine + (side === 'buy' ? count : -count);
  const theirsAfter = theirs + (side === 'buy' ? -count : count);
  const control =
    mine < threshold && after >= threshold
      ? 'Przejmiesz kontrolę nad spółką.'
      : mine >= threshold && after < threshold
        ? 'Stracisz kontrolę nad spółką.'
        : theirs >= threshold && theirsAfter < threshold
          ? `${investorName(counterparty)} straci kontrolę.`
          : theirs < threshold && theirsAfter >= threshold
            ? `${investorName(counterparty)} przejmie kontrolę.`
            : 'Kontrola nad spółką się nie zmieni.';
  const change = (next: () => void) => { next(); setAdded(false); };

  return (
    <div className="trade" data-testid={`offer-${firmId}`}>
      <div className="segmented" role="group" aria-label="Rodzaj oferty">
        <button type="button" className={side === 'buy' ? 'on' : ''} onClick={() => change(() => { setSide('buy'); setPrice(dollars(value * 1.1)); })}>Chcę kupić</button>
        <button type="button" className={side === 'sell' ? 'on' : ''} disabled={mine === 0} onClick={() => change(() => { setSide('sell'); setPrice(dollars(value)); })}>Chcę sprzedać</button>
      </div>
      <label>Kontrahent
        <select value={counterparty} onChange={(e) => change(() => setCounterparty(e.target.value as InvestorId))} data-testid="counterparty">
          {rivals.map((id) => <option key={id} value={id}>{investorName(id)} — ma {holding(game, firmId, id)} ud.</option>)}
        </select>
      </label>
      <label className="shares-input">Liczba udziałów
        <input type="number" min={1} max={100} value={shares} onChange={(e) => change(() => setShares(e.target.value))} data-testid="offer-shares" />
      </label>
      <label className="shares-input">Cena za udział ($)
        <input type="number" min={1} value={price} onChange={(e) => change(() => setPrice(e.target.value))} data-testid="offer-price" />
      </label>
      <dl className="trade-preview">
        <dt>Łączna wartość</dt><dd>{money(count * (order.price || 0))}</dd>
        <dt>Wobec wyceny</dt><dd>{value > 0 ? signedPercent((order.price || 0) / value - 1, 0) : '—'}</dd>
      </dl>
      <p className="muted">{control} Odpowiedź poznasz po zakończeniu tygodnia: przyjęcie, odrzucenie albo kontroferta.</p>
      {!check.ok && <ul className="errors" role="alert">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <button type="button" className="primary" disabled={!check.ok} onClick={() => setAdded(queue(order).length === 0)} data-testid="queue-offer">
        Dodaj ofertę
      </button>
      {added && <p className="ok" role="status">Oferta dodana do zleceń tygodnia.</p>}
    </div>
  );
}

export function OfferInbox({ firmId }: { firmId?: string }) {
  const { game, pending, queue, openFirm } = useUi();
  const [errors, setErrors] = useState<string[]>([]);
  const offers = (game.market?.offers ?? []).filter((o) => o.to === 'player' && (!firmId || o.firmId === firmId));
  if (offers.length === 0) return <p className="muted">Nikt nie czeka teraz na Twoją odpowiedź.</p>;
  const answer = (offer: StandingOffer, accept: boolean) =>
    setErrors(queue({ type: 'reply', firmId: offer.firmId, offerId: offer.id, accept }));
  return (
    <>
      <ul className="events" data-testid="offers">
        {offers.map((o) => {
          const value = game.valuationHistory.at(-1)![o.firmId].price;
          const reply = pending.find((p) => p.type === 'reply' && p.offerId === o.id);
          return (
            <li key={o.id} className="event">
              <div className="news-head">
                <span className="kind kind-forecast">{o.counter ? 'Kontroferta' : 'Oferta'}</span>
                <strong>{investorName(o.from)} chce {o.side === 'buy' ? 'kupić od Ciebie' : 'sprzedać Ci'} {o.shares} ud. <button type="button" className="link" onClick={() => openFirm(o.firmId)}>{firmName(o.firmId)}</button></strong>
              </div>
              <p>
                {money(o.price)} za udział ({signedPercent(o.price / Math.max(1, value) - 1, 0)} wobec wyceny), razem {money(o.shares * o.price)}.
                Ważna tylko w tym tygodniu. {o.note}
              </p>
              <div className="quick">
                <button type="button" className={reply?.type === 'reply' && reply.accept ? 'queued' : ''} onClick={() => answer(o, true)} data-testid="accept-offer">Przyjmij</button>
                <button type="button" className={reply?.type === 'reply' && !reply.accept ? 'queued' : ''} onClick={() => answer(o, false)} data-testid="reject-offer">Odrzuć</button>
              </div>
            </li>
          );
        })}
      </ul>
      {errors.length > 0 && <ul className="errors" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </>
  );
}

function PublicInterest({ firmId }: { firmId: string }) {
  const { game, rules } = useUi();
  const fund = fundQuotes(rules, game, firmId);
  const rest = game.market!.unfilled[firmId];
  const trades = game.market!.trades.filter((t) => t.firmId === firmId).slice(-8).reverse();
  const who = (id: string) => (id === 'marketFund' ? 'Fundusz' : investorName(id));
  const owners = Object.entries(game.shares[firmId]).sort(([, a], [, b]) => b - a);
  return (
    <div className="desk-info">
      <h3>Oferty funduszu na ten tydzień</h3>
      <table>
        <thead><tr><th>Fundusz kupi</th><th>po</th><th>Fundusz sprzeda</th><th>po</th></tr></thead>
        <tbody>
          {Array.from({ length: Math.max(1, fund.bids.length, fund.asks.length) }, (_, i) => (
            <tr key={i}>
              <td className="num">{fund.bids[i]?.shares ?? '—'}</td><td className="num">{fund.bids[i] ? money(fund.bids[i].price) : ''}</td>
              <td className="num">{fund.asks[i]?.shares ?? '—'}</td><td className="num">{fund.asks[i] ? money(fund.asks[i].price) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Niezrealizowane w zeszłym tygodniu (wygasłe)</h3>
      {rest.asks.length + rest.bids.length === 0 ? <p className="muted">Brak.</p> : (
        <ul className="plain">
          {rest.asks.map((l, i) => <li key={`a${i}`}>{who(l.owner)} chciał(a) sprzedać {l.shares} ud. od {money(l.limit)}</li>)}
          {rest.bids.map((l, i) => <li key={`b${i}`}>{who(l.owner)} chciał(a) kupić {l.shares} ud. do {money(l.limit)}</li>)}
        </ul>
      )}
      <h3>Ostatnie transakcje</h3>
      {trades.length === 0 ? <p className="muted">Żadnej w zapisanej historii.</p> : (
        <ul className="plain">
          {trades.map((t) => <li key={t.id}><span className="muted">t{t.turn}</span> {who(t.seller)} → {who(t.buyer)}: {t.shares} ud. po {money(t.price)}{t.kind === 'block' ? ' (pakiet)' : ''}</li>)}
        </ul>
      )}
      <h3>Właściciele</h3>
      <p>{owners.map(([o, n]) => `${who(o)} ${n}`).join(' · ')}</p>
    </div>
  );
}

export function MarketDesk({ firmId }: { firmId: string }) {
  const { game } = useUi();
  if (game.status !== 'playing') return <p className="muted">Rozgrywka jest zakończona.</p>;
  return (
    <div className="desk">
      <div><h3>Zlecenie giełdowe</h3><OrderTicket key={`${firmId}-${game.turn}`} firmId={firmId} /></div>
      <div><h3>Oferta pakietowa do inwestora</h3><BlockOffer key={`${firmId}-${game.turn}`} firmId={firmId} /></div>
      <PublicInterest firmId={firmId} />
    </div>
  );
}
