/** Capital market (MKT-01): order ticket, public interest, history and block offers of one company. */
import { OfferingForm, OfferingList } from './Offerings';
import { fundAsk } from '../../engine/capital/tender';
import { controlNeeded, sharesOf } from '../../engine/shares';
import { TenderForm, TenderList } from './Tenders';
import { useState } from 'react';
import { fundBlockPrice, fundQuotes, type Quote } from '../../engine/capital/fund';
import { holding } from '../../engine/exchange';
import { publicQuotes, savingsQuotes } from '../../engine/institutions';
import { checkOrders } from '../../engine/orders';
import { type InvestorId, type Order, type StandingOffer, type TradeOrder } from '../../engine/types';
import { useUi } from '../context';
import { firmName, investorName, money, signedPercent } from '../format';
import { withOrder } from '../useGame';

const dollars = (cents: number) => String(Math.round(cents / 100));

/** Margin over the last price level needed, so a small move by rivals does not push the order out. */
const BUFFER = 0.03;

/** The worst price level of the fund that a quantity reaches. */
function ladderReach(ladder: Quote[], shares: number): { price?: number; covered: number } {
  let covered = 0;
  let price: number | undefined;
  for (const level of ladder) {
    if (covered >= shares) break;
    covered += Math.min(level.shares, shares - covered);
    price = level.price;
  }
  return { price, covered };
}

function OrderTicket({ firmId }: { firmId: string }) {
  const { game, rules, pending, queue } = useUi();
  const exchange = rules.exchange!;
  const value = game.valuationHistory.at(-1)![firmId].price;
  const owned = holding(game, firmId, 'player');
  const queued = pending.find((o) => o.firmId === firmId && (o.type === 'buy' || o.type === 'sell'));
  const trade = queued && (queued.type === 'buy' || queued.type === 'sell') ? queued : undefined;
  const fund = publicQuotes(rules, game, firmId);
  const [side, setSide] = useState<'buy' | 'sell'>(trade?.type ?? 'buy');
  const [text, setText] = useState(String(trade?.shares ?? 5));
  /** Empty = the price follows the quantity. */
  const [own, setOwn] = useState(trade?.limit ? dollars(trade.limit) : '');
  const [added, setAdded] = useState('');
  const shares = Number(text) || 0;

  /** A limit that is enough to trade the quantity with the fund, kept inside the allowed band. */
  const suggest = (direction: 'buy' | 'sell', count: number): number => {
    const buying = direction === 'buy';
    const reach = ladderReach(buying ? fund.asks : fund.bids, count).price;
    const wanted = reach
      ? reach * (buying ? 1 + BUFFER : 1 - BUFFER)
      : value * (buying ? 1 + exchange.quickMargin : 1 - exchange.quickMargin);
    const [low, high] = exchange.limitBand;
    const bounded = Math.min(high * value, Math.max(low * value, wanted));
    return (buying ? Math.floor(Math.min(high * value, bounded + 99) / 100) : Math.ceil(bounded / 100)) * 100;
  };
  const limit = own === '' ? suggest(side, shares) : Math.round(Number(own) * 100);
  const order: TradeOrder = { type: side, firmId, shares, limit };
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const ladder = side === 'buy' ? fund.asks : fund.bids;
  const reachable = ladder.filter((q) => (side === 'buy' ? q.price <= limit : q.price >= limit));
  const estimate = ladderReach(reachable, shares);
  const offered = ladder.reduce((n, q) => n + q.shares, 0);
  const change = (next: () => void) => { next(); setAdded(''); };

  /** The largest quantity the free cash (or the holding) allows at the suggested price. */
  const largest = (): number => {
    for (let n = side === 'buy' ? Math.max(1, offered) : owned; n > 0; n--) {
      if (checkOrders(game, 'player', withOrder(pending, { type: side, firmId, shares: n, limit: suggest(side, n) })).ok) return n;
    }
    return 0;
  };
  const choose = (n: number) => change(() => { setText(String(n)); setOwn(''); });

  // A negotiated block from the fund is certain, also beyond what the weekly auction offers.
  const held = holding(game, firmId, 'marketFund');
  const blockPrice = Math.ceil((rules.ventures ? fundAsk(rules, game, firmId, shares, 'player') : fundBlockPrice(value, shares)) / 100) * 100;
  const block: Order = { type: 'offer', firmId, side: 'buy', counterparty: 'marketFund', shares, price: blockPrice };
  const blockOpen = rules.corp !== undefined && side === 'buy' && shares > 0 && shares <= held;
  const blockCheck = blockOpen ? checkOrders(game, 'player', withOrder(pending, block)) : undefined;

  return (
    <div className="trade" data-testid={`trade-${firmId}`}>
      <div className="segmented" role="group" aria-label="Rodzaj zlecenia">
        <button type="button" className={side === 'buy' ? 'on' : ''} onClick={() => change(() => { setSide('buy'); setOwn(''); })}>Kupno</button>
        <button type="button" className={side === 'sell' ? 'on' : ''} disabled={owned === 0} onClick={() => change(() => { setSide('sell'); setOwn(''); setText(String(owned)); })}>Sprzedaż</button>
      </div>
      <label className="shares-input">
        Liczba udziałów
        <input type="number" min={1} max={sharesOf(rules, game.firms[firmId])} value={text} onChange={(e) => change(() => setText(e.target.value))} data-testid="shares-input" />
      </label>
      <div className="quick">
        {[5, 10, 20, 30].map((n) => (
          <button type="button" key={n} className={shares === n ? 'on' : ''} disabled={side === 'sell' && n > owned} onClick={() => choose(n)}>{n}</button>
        ))}
        {side === 'buy' && controlNeeded(rules, game.firms[firmId]) - owned > 0 && (
          <button type="button" onClick={() => choose(controlNeeded(rules, game.firms[firmId]) - owned)} data-testid="to-control">Do kontroli ({controlNeeded(rules, game.firms[firmId]) - owned})</button>
        )}
        <button type="button" onClick={() => choose(largest())} data-testid="largest">Maks.</button>
      </div>
      <label className="shares-input">
        {side === 'buy' ? 'Najwyższa cena za udział ($)' : 'Najniższa cena za udział ($)'}
        <input type="number" min={1} value={own === '' ? dollars(limit) : own} onChange={(e) => change(() => setOwn(e.target.value))} data-testid="limit-input" />
        <span className="muted">
          {own === '' ? 'Dobrana automatycznie do liczby udziałów.' : (
            <>Wpisana ręcznie. <button type="button" className="link" onClick={() => change(() => setOwn(''))}>Dobierz automatycznie</button></>
          )}
        </span>
      </label>
      <dl className="trade-preview">
        <dt title="Na aukcji wszyscy płacą jedną cenę; zwykle jest to najdroższy poziom funduszu potrzebny do wypełnienia zleceń.">
          {side === 'buy' ? 'Zapłacisz około' : 'Otrzymasz około'}
        </dt>
        <dd data-testid="trade-estimate">{estimate.covered > 0 ? `${money(estimate.covered * estimate.price!)} za ${estimate.covered} ud.` : '—'}</dd>
        <dt>{side === 'buy' ? 'Najwyżej (rezerwacja)' : 'Co najmniej, jeśli sprzedasz całość'}</dt>
        <dd data-testid="trade-amount">{money(shares * limit)}</dd>
        <dt>Wycena fundamentalna</dt><dd>{money(value)}</dd>
        <dt>Gotówka po rezerwacjach</dt><dd>{check.ok ? money(check.cashAfter) : '—'}</dd>
      </dl>
      {shares > estimate.covered && (
        <p className="gold" data-testid="short-supply">
          {rules.savings ? 'Animator i fundusz oszczędnościowy: w tym limicie' : 'Fundusz'} {rules.savings ? '' : side === 'buy' ? 'sprzeda' : 'kupi'} {rules.savings ? '' : 'w tym tygodniu w tym limicie '}{estimate.covered} z {shares} ud.
          Reszta zależy od innych inwestorów{blockOpen ? ' — albo weź cały pakiet poniżej.' : '.'}
        </p>
      )}
      <p className="muted">
        Masz {owned} ud. Rozliczenie to jedna aukcja na koniec tygodnia; nigdy nie zapłacisz więcej niż limit. Jeśli rywale
        zaoferują więcej, możesz dostać mniej udziałów. Wpływy ze sprzedaży wydasz dopiero za tydzień.
      </p>
      {!check.ok && <ul className="errors" role="alert">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <button type="button" className="primary" disabled={!check.ok} onClick={() => setAdded(queue(order).length === 0 ? `${side === 'buy' ? 'kupno' : 'sprzedaż'} ${shares} ud. ${firmName(firmId)}` : '')} data-testid="queue-order">
        {trade ? 'Zmień zlecenie' : 'Dodaj do zleceń'}
      </button>
      {blockOpen && (
        <>
          <button type="button" disabled={!blockCheck!.ok} onClick={() => setAdded(queue(block).length === 0 ? `pewny pakiet ${shares} ud. od funduszu` : '')} data-testid="buy-block">
            Pewny zakup od {rules.savings ? 'animatora' : 'funduszu'}: {shares} ud. po {money(blockPrice)} = {money(shares * blockPrice)}
          </button>
          <p className="muted">
            Pakiet po cenie, której {rules.savings ? 'animator' : 'fundusz'} na pewno nie odrzuci ({signedPercent(blockPrice / Math.max(1, value) - 1, 0)} wobec
            wyceny). Nie dodawaj jednocześnie zlecenia na te same udziały.
            {!blockCheck!.ok ? ` ${blockCheck!.errors.join(' ')}` : ''}
          </p>
        </>
      )}
      {added && <p className="ok" role="status">Dodano: {added}.</p>}
    </div>
  );
}

function BlockOffer({ firmId }: { firmId: string }) {
  const { game, rules, pending, queue, world } = useUi();
  const value = game.valuationHistory.at(-1)![firmId].price;
  const rivals: (InvestorId | 'marketFund' | 'savingsFund')[] = [
    ...world.investorIds.filter((id) => id !== 'player'),
    ...(rules.corp ? (['marketFund'] as const) : []),
    ...(rules.savings ? (['savingsFund'] as const) : []),
  ];
  const biggest = [...rivals].sort((a, b) => holding(game, firmId, b) - holding(game, firmId, a))[0];
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [counterparty, setCounterparty] = useState<InvestorId | 'marketFund' | 'savingsFund'>(biggest);
  const [shares, setShares] = useState('10');
  const [price, setPrice] = useState(dollars(value * 1.1));
  const [added, setAdded] = useState(false);
  const count = Number(shares) || 0;
  const order: Order = { type: 'offer', firmId, side, counterparty, shares: count, price: Math.round(Number(price) * 100) };
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const threshold = controlNeeded(rules, game.firms[firmId]);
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
        <select value={counterparty} onChange={(e) => change(() => setCounterparty(e.target.value as InvestorId | 'marketFund' | 'savingsFund'))} data-testid="counterparty">
          {rivals.map((id) => <option key={id} value={id}>{investorName(id)} — ma {holding(game, firmId, id)} ud.</option>)}
        </select>
      </label>
      <label className="shares-input">Liczba udziałów
        <input type="number" min={1} max={sharesOf(rules, game.firms[firmId])} value={shares} onChange={(e) => change(() => setShares(e.target.value))} data-testid="offer-shares" />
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
  const savings = savingsQuotes(rules, game, firmId);
  const rest = game.market!.unfilled[firmId];
  const trades = game.market!.trades.filter((t) => t.firmId === firmId).slice(-8).reverse();
  const who = (id: string) => (id === 'marketFund' && !rules.savings ? 'Fundusz' : investorName(id));
  const owners = Object.entries(game.shares[firmId]).sort(([, a], [, b]) => b - a);
  return (
    <div className="desk-info">
      <h3>{rules.savings ? 'Oferty animatora na ten tydzień' : 'Oferty funduszu na ten tydzień'}</h3>
      <ul className="plain" data-testid="fund-quotes">
        {fund.asks.map((q, i) => <li key={`a${i}`}>Sprzeda {q.shares} ud. po {money(q.price)}</li>)}
        {fund.asks.length === 0 && <li className="muted">Nic nie sprzedaje.</li>}
        {fund.bids.map((q, i) => <li key={`b${i}`}>Kupi {q.shares} ud. po {money(q.price)}</li>)}
        {fund.bids.length === 0 && <li className="muted">Nic nie kupuje.</li>}
      </ul>
      {rules.savings && (
        <>
          <h3>Oferty funduszu oszczędnościowego</h3>
          <ul className="plain" data-testid="savings-quotes">
            {savings.asks.map((q, i) => <li key={`a${i}`}>Sprzeda {q.shares} ud. po {money(q.price)}</li>)}
            {savings.bids.map((q, i) => <li key={`b${i}`}>Kupi {q.shares} ud. po {money(q.price)}</li>)}
            {savings.asks.length + savings.bids.length === 0 && <li className="muted">Nie składa ofert.</li>}
          </ul>
        </>
      )}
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
  const { game, rules } = useUi();
  if (game.status !== 'playing') return <p className="muted">Rozgrywka jest zakończona.</p>;
  return (
    <div className="desk">
      {game.firms[firmId].listed === false
        ? <p className="alert alert-fact">Spółka niepubliczna: nie ma kursu giełdowego. Udziały kupisz ofertą pakietową lub wezwaniem.</p>
        : <div><h3>Zlecenie giełdowe</h3><OrderTicket key={`${firmId}-${game.turn}`} firmId={firmId} /></div>}
      <div><h3>Oferta pakietowa do inwestora</h3><BlockOffer key={`${firmId}-${game.turn}`} firmId={firmId} /></div>
      {rules.ventures && (
        <div><h3>Emisje i debiut</h3><OfferingList firmId={firmId} /><OfferingForm key={`${firmId}-${game.turn}`} firmId={firmId} /></div>
      )}
      {rules.ventures && (
        <div><h3>Wezwanie do akcjonariuszy</h3><TenderForm key={`${firmId}-${game.turn}`} firmId={firmId} /><TenderList firmId={firmId} /></div>
      )}
      <PublicInterest firmId={firmId} />
    </div>
  );
}
