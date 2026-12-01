/** KONTRAKTY (FIN-05): supply agreements, negotiations, deliveries, payments and risks. */
import { useState } from 'react';
import { claimDue, committedOf, dueQty, isRunning, plannedCapacity, priceAt, related, weeklyNeed } from '../../engine/contracts/books';
import { priceOutlook, valueTerms } from '../../engine/contracts/assess';
import { exitFee } from '../../engine/contracts/settle';
import { contractValue, prepaymentOf, termsError } from '../../engine/contracts/terms';
import { profile } from '../../engine/corp/profile';
import { checkOrders } from '../../engine/orders';
import { toQty, toUnits, valueOf } from '../../engine/resources';
import { publicView } from '../../engine/view';
import type { ContractOffer, ContractTerms, Order, SectorId, SupplyContract } from '../../engine/types';
import { CONTRACT_STATUS, knownContracts, paymentText, priceText, SHORTFALL } from '../components/ContractViews';
import { FirmLink, Panel, Stat } from '../components/common';
import { useUi } from '../context';
import { amount, firmName, money, partyLabel, percent, sectorName, signedMoney, signedPercent } from '../format';
import { withOrder } from '../useGame';

const TABS = [['active', 'Moje kontrakty'], ['new', 'Nowa oferta'], ['talks', 'Negocjacje'], ['market', 'Rynek kontraktów'], ['closed', 'Zakończone']] as const;
type Tab = (typeof TABS)[number][0];

function Queue({ order, label, testId, primary }: { order: Order; label: string; testId?: string; primary?: boolean }) {
  const { game, pending, queue } = useUi();
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const queued = pending.some((o) => JSON.stringify(o) === JSON.stringify(order));
  return (
    <>
      <button type="button" className={primary ? 'primary' : ''} disabled={!check.ok || queued} onClick={() => queue(order)} data-testid={testId}>
        {queued ? '✓ W zleceniach' : label}
      </button>
      {!check.ok && !queued && <span className="muted" data-testid="contract-error">{check.errors.join(' ')}</span>}
    </>
  );
}

const num = (text: string) => Number(text.replace(',', '.')) || 0;

interface Draft {
  weekly: string; weeks: number; delay: number; pricing: 'indexed' | 'fixed'; price: string; multiplier: string;
  prepay: string; reserved: boolean; penalty: string; idle: string; credit?: number;
}

const toTerms = (product: SectorId, d: Draft): ContractTerms => ({
  product, weekly: toQty(num(d.weekly)), weeks: d.weeks, delay: d.delay,
  pricing: d.pricing === 'fixed' ? { type: 'fixed', price: Math.round(num(d.price) * 100) } : { type: 'indexed', multiplier: num(d.multiplier) / 100 },
  prepay: num(d.prepay) / 100, reserved: d.reserved, penalty: num(d.penalty) / 100, idleFee: num(d.idle) / 100, ...(d.credit ? { credit: d.credit } : {}),
});

const toDraft = (t: ContractTerms): Draft => ({
  weekly: String(toUnits(t.weekly)), weeks: t.weeks, delay: t.delay, pricing: t.pricing.type,
  price: t.pricing.type === 'fixed' ? String(t.pricing.price / 100) : '', multiplier: t.pricing.type === 'indexed' ? String(Math.round(t.pricing.multiplier * 1000) / 10) : '100',
  prepay: String(Math.round(t.prepay * 100)), reserved: t.reserved, penalty: String(Math.round(t.penalty * 100)), idle: String(Math.round(t.idleFee * 100)),
  ...(t.credit ? { credit: t.credit } : {}),
});

function TermsForm({ draft, set, terms, product }: { draft: Draft; set: (d: Draft) => void; terms: number[]; product: SectorId }) {
  const { game, rules } = useUi();
  const change = (part: Partial<Draft>) => set({ ...draft, ...part });
  return (
    <div className="form-grid">
      <label>Ilość tygodniowo (jedn.)<input value={draft.weekly} onChange={(e) => change({ weekly: e.target.value })} data-testid="offer-weekly" /></label>
      <label>Okres (tyg.)
        <select value={draft.weeks} onChange={(e) => change({ weeks: Number(e.target.value) })} data-testid="offer-weeks">
          {[...new Set([...terms, draft.weeks])].sort((a, b) => a - b).map((w) => <option key={w} value={w}>{w}</option>)}
        </select>
      </label>
      <label>Pierwsza dostawa za (tyg.)
        <select value={draft.delay} onChange={(e) => change({ delay: Number(e.target.value) })} data-testid="offer-delay">{[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w}</option>)}</select>
      </label>
      <label>Cena
        <select value={draft.pricing} onChange={(e) => change({ pricing: e.target.value as Draft['pricing'], price: draft.price || String(game.prices[product] / 100) })} data-testid="offer-pricing">
          <option value="indexed">Indeksowana do rynku</option><option value="fixed">Stała</option>
        </select>
      </label>
      {draft.pricing === 'fixed'
        ? <label>Cena za jednostkę ($; dziś {money(game.prices[product])})<input value={draft.price} onChange={(e) => change({ price: e.target.value })} data-testid="offer-price" /></label>
        : <label>% ceny referencyjnej<input value={draft.multiplier} onChange={(e) => change({ multiplier: e.target.value })} data-testid="offer-multiplier" /></label>}
      <label>Przedpłata (% wartości)<input value={draft.prepay} onChange={(e) => change({ prepay: e.target.value })} data-testid="offer-prepay" /></label>
      {rules.debt && (
        <label>Płatność za dostawę
          <select value={draft.credit ?? 0} onChange={(e) => change({ credit: Number(e.target.value) })} data-testid="offer-credit">
            <option value={0}>od razu</option>
            {rules.debt.creditTerms.map((w) => <option key={w} value={w}>po {w} tygodniach</option>)}
          </select>
        </label>
      )}
      <label>Kara umowna (%)<input value={draft.penalty} onChange={(e) => change({ penalty: e.target.value })} data-testid="offer-penalty" /></label>
      <label>Opłata za nieodebrane (%)<input value={draft.idle} onChange={(e) => change({ idle: e.target.value })} data-testid="offer-idle" /></label>
      <label className="check"><input type="checkbox" checked={draft.reserved} onChange={(e) => change({ reserved: e.target.checked })} data-testid="offer-reserved" /> Rezerwacja mocy (pierwszeństwo przed innymi umowami)</label>
    </div>
  );
}

/** What the terms mean for one company before anything is signed. */
function Preview({ seller, buyer, side, terms, skip }: { seller: string; buyer: string; side: 'seller' | 'buyer'; terms: ContractTerms; skip?: string }) {
  const { game, rules } = useUi();
  if (!(terms.weekly > 0) || !game.firms[seller] || !game.firms[buyer]) return null;
  const market = { ...game, phase: publicView(game).economy?.phase };
  const outlook = priceOutlook(market, terms.product);
  const price = priceAt(terms, game.prices);
  const weekly = valueOf(terms.weekly, price);
  const prepayment = prepaymentOf(terms, game.prices);
  const capacity = plannedCapacity(rules, game.firms[seller]);
  const booked = committedOf(game.contracts, seller, game.turn, skip);
  const other = side === 'seller' ? buyer : seller;
  const mine = valueTerms(rules, market, side, seller, buyer, terms, skip);
  const theirs = valueTerms(rules, market, side === 'seller' ? 'buyer' : 'seller', seller, buyer, terms, skip);
  const risk = game.firms[other];
  const failures = game.contracts!.contracts.filter((c) => (c.seller === other && c.sellerShort > c.delivered * 0.05) || (c.buyer === other && c.status === 'breached' && c.buyerStrikes > 0)).length;
  const scenarios = [['ceny −15%', 0.85], ['spodziewane', outlook.expected / Math.max(1, outlook.now)], ['ceny +15%', 1.15]] as const;
  const sign = side === 'buyer' ? 1 : -1;
  return (
    <div data-testid="offer-preview">
      <div className="stats">
        <Stat label="Prognozowana wartość umowy" value={money(contractValue(terms, game.prices))} />
        <Stat label={side === 'buyer' ? 'Koszt tygodniowo' : 'Przychód tygodniowo'} value={money(weekly)} />
        <Stat label={side === 'buyer' ? 'Płacisz z góry' : 'Dostajesz z góry'} value={money(prepayment)} />
        <Stat label="Gotówka twojej spółki: teraz → po podpisie" value={`${money(game.accounts[side === 'seller' ? seller : buyer])} → ${money(game.accounts[side === 'seller' ? seller : buyer] + (side === 'seller' ? prepayment : -prepayment))}`} />
        <Stat label="Moce dostawcy w kontraktach" value={`${percent(booked / Math.max(1, capacity))} → ${percent((booked + terms.weekly) / Math.max(1, capacity))}`} />
      </div>
      <table>
        <thead><tr><th>Gdy cena referencyjna…</th><th>cena z umowy</th><th>korzyść tygodniowa wobec rynku</th></tr></thead>
        <tbody>
          {scenarios.map(([label, factor]) => {
            const market = Math.round(game.prices[terms.product] * factor);
            const agreed = terms.pricing.type === 'fixed' ? terms.pricing.price : Math.round(market * terms.pricing.multiplier);
            return <tr key={label}><td>{label} ({money(market)})</td><td className="num">{money(agreed)}</td><td className="num">{signedMoney(sign * (valueOf(terms.weekly, market) - valueOf(terms.weekly, agreed)))}</td></tr>;
          })}
        </tbody>
      </table>
      <p>
        Ocena dla {firmName(side === 'seller' ? seller : buyer)}: <b className={mine.score >= 0 ? 'up' : 'down'}>{signedPercent(mine.score)}</b> ({mine.parts.map((p) => `${p.label} ${signedPercent(p.value)}`).join(', ') || 'jak na rynku'}){mine.refuse ? ` — uwaga: ${mine.refuse}` : ''}.<br />
        Ta sama miara dla drugiej strony: <b className={theirs.score >= 0 ? 'up' : 'down'}>{signedPercent(theirs.score)}</b>{theirs.refuse ? ` — ${theirs.refuse}` : ''}. Zarząd może ocenić warunki surowiej lub łagodniej.
      </p>
      {terms.credit ? (
        <p className="gold" data-testid="credit-note">
          Płatność po {terms.credit} tyg.: {side === 'buyer' ? 'dostajesz towar teraz, a dług powstaje po dostawie i trzeba go zapłacić w terminie' : 'sprzedajesz na kredyt — dopóki odbiorca nie zapłaci, masz fakturę zamiast gotówki; możesz ją sprzedać w „Wierzytelnościach”, a gdy nie zapłaci, tracisz'}.
          Gdy odbiorca ma przeterminowany dług, kolejne dostawy są za gotówkę.
        </p>
      ) : null}
      <p className="muted">
        Kontrahent {firmName(other)}: gotówka {money(game.accounts[other])}, zaległości {money(risk.arrears)}, zobowiązania z kontraktów {money(risk.owed ?? 0)}, umowy z niewykonaniem po jego stronie: {failures}.
        {related(rules, game, seller, buyer) && ' Spółki powiązane: tylko cena indeksowana blisko rynku, bez przedpłat i kar.'} Prognoza nie gwarantuje realizacji.
      </p>
    </div>
  );
}

function NewOffer() {
  const { game, rules, world } = useUi();
  const own = world.firms.filter((f) => game.firms[f.id]?.controller === 'player');
  const [firm, setFirm] = useState(own[0]?.id ?? '');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [product, setProduct] = useState('');
  const [other, setOther] = useState('');
  const [binding, setBinding] = useState(false);
  const [draft, set] = useState<Draft>({ weekly: '', weeks: 13, delay: 1, pricing: 'indexed', price: '', multiplier: '100', prepay: '0', reserved: false, penalty: '10', idle: '5' });
  const mine = own.find((f) => f.id === firm) ?? own[0];
  if (!mine) {
    return <Panel title="Nowa oferta"><p className="muted" data-testid="no-firm">Kontrakty zawierają spółki. Najpierw przejmij kontrolę nad spółką albo ją załóż — wtedy zaproponujesz umowę w jej imieniu.</p></Panel>;
  }
  const state = game.firms[mine.id];
  const plant = profile(rules, state);
  const bought = [...new Set([...(Object.keys(plant.recipe) as SectorId[]), ...world.sectorIds.filter((s) => weeklyNeed(rules, state, s).projects > 0)])];
  const goods = side === 'sell' ? [plant.sector] : bought;
  const chosen = (goods.includes(product as SectorId) ? product : goods[0]) as SectorId | undefined;
  const partners = chosen
    ? world.firms.filter((f) => f.id !== mine.id && (side === 'buy' ? f.sector === chosen : weeklyNeed(rules, game.firms[f.id], chosen).production + weeklyNeed(rules, game.firms[f.id], chosen).projects > 0))
    : [];
  const partner = partners.find((f) => f.id === other) ?? partners[0];
  const terms = chosen ? toTerms(chosen, draft) : undefined;
  const [seller, buyer] = side === 'buy' ? [partner?.id ?? '', mine.id] : [mine.id, partner?.id ?? ''];
  const need = chosen ? weeklyNeed(rules, game.firms[buyer] ?? state, chosen) : undefined;
  const order: Order | undefined = terms && partner ? { type: 'contract-offer', firmId: mine.id, counterparty: partner.id, side, terms, binding } : undefined;
  const reason = terms && partner && terms.weekly > 0 ? termsError(rules, game, seller, buyer, terms) : undefined;
  return (
    <Panel title="Nowa oferta kupna lub sprzedaży" testId="new-offer">
      <div className="form-grid">
        <label>Twoja spółka<select value={mine.id} onChange={(e) => setFirm(e.target.value)} data-testid="offer-firm">{own.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <label>Rodzaj<select value={side} onChange={(e) => setSide(e.target.value as 'buy' | 'sell')} data-testid="offer-side"><option value="buy">Kupuję dostawy</option><option value="sell">Sprzedaję swoją produkcję</option></select></label>
        {chosen && <label>Towar<select value={chosen} onChange={(e) => setProduct(e.target.value)} data-testid="offer-product">{goods.map((s) => <option key={s} value={s}>{sectorName(s)}</option>)}</select></label>}
        {partner && (
          <label>Kontrahent
            <select value={partner.id} onChange={(e) => setOther(e.target.value)} data-testid="offer-counterparty">
              {partners.map((f) => <option key={f.id} value={f.id}>{f.name}{game.firms[f.id].controller === 'player' ? ' (twoja)' : ''}</option>)}
            </select>
          </label>
        )}
      </div>
      {!chosen ? <p className="muted">Ta spółka nie kupuje żadnych towarów — możesz sprzedawać.</p> : !partner ? <p className="muted">Brak kontrahentów.</p> : (
        <>
          {need && <p className="muted">Potrzeby odbiorcy: do {amount(need.production)} jedn. tygodniowo w produkcji{need.projectOpen > 0 ? ` i ${amount(need.projectOpen)} jedn. do projektu (${amount(need.projects)} tyg.)` : ''}. Wolne moce dostawcy: {amount(Math.max(0, Math.floor(plannedCapacity(rules, game.firms[seller]) * rules.contracts!.maxCommitted) - committedOf(game.contracts, seller, game.turn)))} jedn.</p>}
          <TermsForm draft={draft} set={set} terms={rules.contracts!.terms} product={chosen} />
          <label className="check"><input type="checkbox" checked={binding} onChange={(e) => setBinding(e.target.checked)} data-testid="offer-binding" /> Oferta wiążąca: {side === 'buy' ? 'przedpłata zostaje zablokowana' : 'moce zostają zarezerwowane'} do odpowiedzi i przyjęcie gwarantuje umowę</label>
          {reason && <p className="errors" data-testid="terms-error">{reason}</p>}
          {terms && <Preview seller={seller} buyer={buyer} side={side === 'buy' ? 'buyer' : 'seller'} terms={terms} />}
          {order && terms!.weekly > 0 && <p><Queue order={order} label="Wyślij propozycję" testId="queue-contract-offer" primary /> <span className="muted">Odpowiedź w następnym tygodniu; oferta ważna {rules.contracts!.offerWeeks} tygodnie.</span></p>}
        </>
      )}
    </Panel>
  );
}

function Incoming({ offer }: { offer: ContractOffer }) {
  const { game, rules } = useUi();
  const [counter, setCounter] = useState<Draft>();
  const side = offer.to === offer.seller ? 'seller' : 'buyer';
  const answerable = offer.made < game.turn;
  const ends = offer.amends && offer.terms.weeks === 0;
  return (
    <div className="card" data-testid="incoming-offer">
      <h3>{firmName(offer.from)} → {firmName(offer.to)}: {ends ? 'rozwiązanie umowy za porozumieniem' : offer.amends ? 'zmiana warunków' : side === 'seller' ? 'chce kupować' : 'chce sprzedawać'}</h3>
      {!ends && (
        <p>
          {sectorName(offer.terms.product)} {amount(offer.terms.weekly)} jedn. tygodniowo przez {offer.terms.weeks} tyg., pierwsza dostawa za {offer.terms.delay} tyg. · {priceText(offer.terms)} · przedpłata {percent(offer.terms.prepay)}{offer.terms.credit ? ` · płatność po ${offer.terms.credit} tyg.` : ''} · kara {percent(offer.terms.penalty)} · opłata za nieodebrane {percent(offer.terms.idleFee)}{offer.terms.reserved ? ' · rezerwacja mocy' : ''}{offer.binding ? ' · wiążąca' : ' · niewiążąca'} · ważna do końca tygodnia {offer.expires - 1}
        </p>
      )}
      {!ends && <Preview seller={offer.seller} buyer={offer.buyer} side={side} terms={offer.terms} skip={offer.amends} />}
      {!answerable ? <p className="muted">Odpowiedzieć można od następnego tygodnia.</p> : (
        <p>
          <Queue order={{ type: 'contract-reply', firmId: offer.to, offerId: offer.id, answer: 'accept' }} label="Przyjmij" testId="accept-offer" primary />{' '}
          <Queue order={{ type: 'contract-reply', firmId: offer.to, offerId: offer.id, answer: 'reject' }} label="Odrzuć" testId="reject-offer" />{' '}
          {!ends && offer.round < rules.contracts!.maxCounters && <button type="button" onClick={() => setCounter(counter ? undefined : toDraft(offer.terms))} data-testid="counter-offer">Kontrpropozycja</button>}
        </p>
      )}
      {counter && (
        <>
          <TermsForm draft={counter} set={setCounter} terms={rules.contracts!.terms} product={offer.terms.product} />
          <p className="muted">Twoja kontrpropozycja:</p>
          <Preview seller={offer.seller} buyer={offer.buyer} side={side} terms={toTerms(offer.terms.product, counter)} skip={offer.amends} />
          <Queue order={{ type: 'contract-reply', firmId: offer.to, offerId: offer.id, answer: 'counter', terms: toTerms(offer.terms.product, counter) }} label="Wyślij kontrpropozycję" testId="queue-counter" primary />
        </>
      )}
    </div>
  );
}

function Talks() {
  const { game } = useUi();
  const own = (id: string) => game.firms[id]?.controller === 'player';
  const offers = game.contracts!.offers;
  const incoming = offers.filter((o) => o.status === 'open' && own(o.to));
  const outgoing = offers.filter((o) => own(o.from)).slice(-20).reverse();
  const status: Record<ContractOffer['status'], string> = { open: 'Czeka na odpowiedź', accepted: 'Przyjęta', rejected: 'Odrzucona', countered: 'Kontrpropozycja', expired: 'Wygasła' };
  return (
    <>
      <Panel title={`Do twojej decyzji (${incoming.length})`} testId="offers-incoming">
        {incoming.length === 0 ? <p className="muted">Nikt nie czeka na twoją odpowiedź.</p> : incoming.map((o) => <Incoming key={o.id} offer={o} />)}
      </Panel>
      <Panel title="Twoje propozycje" testId="offers-outgoing">
        {outgoing.length === 0 ? <p className="muted">Nie wysłano propozycji.</p> : (
          <table>
            <thead><tr><th>Tydz.</th><th>Od → do</th><th>Warunki</th><th>Status</th><th>Odpowiedź</th></tr></thead>
            <tbody>
              {outgoing.map((o) => (
                <tr key={o.id} data-testid="outgoing-offer">
                  <td>{o.made}</td><td>{firmName(o.from)} → {firmName(o.to)}</td>
                  <td>{sectorName(o.terms.product)} {amount(o.terms.weekly)} × {o.terms.weeks} tyg., {priceText(o.terms)}</td>
                  <td>{status[o.status]}</td><td className="muted">{o.note ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

function Details({ c }: { c: SupplyContract }) {
  const { game, rules } = useUi();
  const [amend, setAmend] = useState<Draft>();
  const own = [c.seller, c.buyer].filter((id) => game.firms[id].controller === 'player');
  const me = own[0];
  if (!me) return null;
  const other = me === c.seller ? c.buyer : c.seller;
  const fee = exitFee(rules, c, me, game.prices, game.turn);
  const weeksLeft = Math.max(1, c.end - Math.max(game.turn, c.start) + 1);
  const proposal = (terms: ContractTerms): Order => ({ type: 'contract-offer', firmId: me, counterparty: other, side: me === c.seller ? 'sell' : 'buy', terms, binding: false, amends: c.id });
  return (
    <div className="card">
      <p>
        <Queue order={{ type: 'contract-act', firmId: me, contractId: c.id, action: 'terminate' }} label={fee ? `Rozwiąż (opłata ${money(fee)})` : 'Rozwiąż bez opłat'} testId={`terminate-${c.id}`} />{' '}
        {game.firms[c.seller].controller === 'player' && (c.withheld
          ? <Queue order={{ type: 'contract-act', firmId: c.seller, contractId: c.id, action: 'resume' }} label="Wznów dostawy" testId={`resume-${c.id}`} />
          : <Queue order={{ type: 'contract-act', firmId: c.seller, contractId: c.id, action: 'withhold' }} label="Wstrzymaj dostawy (niewykonanie)" testId={`withhold-${c.id}`} />)}{' '}
        <button type="button" onClick={() => setAmend(amend ? undefined : toDraft({ ...c, weeks: weeksLeft, delay: 1, prepay: 0 }))} data-testid={`amend-${c.id}`}>Renegocjuj</button>{' '}
        <Queue order={proposal({ ...c, weeks: 0, delay: 1, prepay: 0 })} label="Zaproponuj rozwiązanie bez kar" testId={`mutual-${c.id}`} />
      </p>
      {amend && (
        <>
          <TermsForm draft={amend} set={setAmend} terms={rules.contracts!.terms} product={c.product} />
          <p><Queue order={proposal(toTerms(c.product, amend))} label="Zaproponuj nowe warunki" testId={`queue-amend-${c.id}`} primary /> <span className="muted">Obowiązują dopiero po zgodzie drugiej strony.</span></p>
        </>
      )}
      <p>Wobec rynku w pokazanych tygodniach: <b data-testid="contract-advantage">{signedMoney(c.history.reduce((a, h) => a + (me === c.seller ? 1 : -1) * (h.amount - valueOf(h.delivered, h.market ?? h.price)), 0))}</b></p>
      <div className="scroll">
      <table>
        <thead><tr><th>Tydz.</th><th>Należne</th><th>Dostarczone</th><th>Cena z umowy</th><th>Cena rynkowa</th><th>Wartość</th><th>{me === c.seller ? 'Zysk' : 'Oszczędność'} wobec rynku</th><th>Wynik</th></tr></thead>
        <tbody>
          {c.history.slice().reverse().map((h) => (
            <tr key={h.turn} data-testid="delivery-row"><td>{h.turn}</td><td className="num">{amount(h.due)}</td><td className="num">{amount(h.delivered)}</td><td className="num">{money(h.price)}</td><td className="num">{money(h.market ?? h.price)}</td><td className="num">{money(h.amount)}</td><td className="num">{signedMoney((me === c.seller ? 1 : -1) * (h.amount - valueOf(h.delivered, h.market ?? h.price)))}</td><td className={h.reason === 'none' ? 'up' : 'down'}>{SHORTFALL[h.reason]}</td></tr>
          ))}
          {c.history.length === 0 && <tr><td colSpan={8} className="muted">Pierwsza dostawa w tygodniu {c.start}.</td></tr>}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function Active() {
  const { game, rules } = useUi();
  const [shown, setShown] = useState('');
  const mine = knownContracts(rules, game).filter((k) => k.mine && k.open).map((k) => k.contract);
  const own = (id: string) => game.firms[id].controller === 'player';
  const claims = game.contracts!.claims.filter((c) => own(c.debtor) || own(c.creditor) || c.creditor === 'player');
  const upcoming = mine.flatMap((c) => [0, 1, 2, 3].map((i) => ({ c, week: game.turn + i, qty: dueQty(c, game.turn + i) }))).filter((u) => u.qty > 0).sort((a, b) => a.week - b.week);
  const risky = mine.filter((c) => {
    const s = game.firms[c.seller];
    const b = game.firms[c.buyer];
    return c.sellerStrikes > 0 || c.buyerStrikes > 0 || s.arrears > 0 || b.arrears > 0 || c.withheld || committedOf(game.contracts, c.seller, game.turn) > toQty(profile(rules, s).units) * 0.85;
  });
  return (
    <>
      <Panel title={`Moje aktywne kontrakty (${mine.length})`} testId="active-contracts">
        {mine.length === 0 ? <p className="muted">Twoje spółki nie mają aktywnych umów.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th>Umowa: dostawca → odbiorca</th><th>Tygodniowo i cena</th><th>Dostarczono</th><th>Rozliczone</th><th>Status</th><th /></tr></thead>
              <tbody>
                {mine.map((c) => (
                  <tr key={c.id} data-testid="contract-row" className={shown === c.id ? 'me' : ''}>
                    <td><FirmLink firmId={c.seller} /> → <FirmLink firmId={c.buyer} /><span className="muted block">{c.id} · {sectorName(c.product)}{c.reserved ? ' · rezerwacja' : ''} · tyg. {c.start}–{c.end}</span></td>
                    <td>{amount(c.weekly)} jedn.<span className="muted block">{priceText(c)}</span>{c.credit ? <span className="gold block">{paymentText(c)}</span> : null}<span className="muted block">dziś {money(priceAt(c, game.prices))}</span></td>
                    <td className="num">{amount(c.delivered)} z {amount(c.weekly * c.weeks)}{c.backlog > 0 && <span className="down block">zaległe {amount(c.backlog)}</span>}</td>
                    <td className="num">{money(c.billed)}<span className="muted block">gotówką {money(c.paid)}</span>{c.advance > 0 && <span className="muted block">przedpłata do rozliczenia {money(c.advance)}</span>}</td>
                    <td className={c.status === 'active' ? 'up' : 'down'}>{CONTRACT_STATUS[c.status]}</td>
                    <td><button type="button" onClick={() => setShown(shown === c.id ? '' : c.id)} data-testid={`details-${c.id}`}>{shown === c.id ? 'Zwiń' : 'Szczegóły'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {mine.filter((c) => c.id === shown).map((c) => (
          <div key={c.id}>
            <h3>{c.id}: {firmName(c.seller)} → {firmName(c.buyer)}</h3>
            <Details c={c} />
          </div>
        ))}
      </Panel>
      <Panel title="Harmonogram dostaw (4 tygodnie)" testId="contract-schedule">
        {upcoming.length === 0 ? <p className="muted">Brak zaplanowanych dostaw.</p> : (
          <ul>{upcoming.map((u) => <li key={`${u.c.id}-${u.week}`}>tydz. {u.week}: {firmName(u.c.seller)} → {firmName(u.c.buyer)}, {amount(u.qty)} jedn. {sectorName(u.c.product)} (ok. {money(valueOf(u.qty, priceAt(u.c, game.prices)))})</li>)}</ul>
        )}
      </Panel>
      <Panel title="Płatności, zwroty i kary" testId="contract-claims">
        {claims.length === 0 ? <p className="muted">Nie ma faktur, kar ani niezwróconych przedpłat.</p> : (
          <table>
            <thead><tr><th>Z umowy</th><th>Rodzaj</th><th>Płaci → dostaje</th><th>Kwota</th><th>Zapłacono</th><th>Od tyg.</th></tr></thead>
            <tbody>
              {claims.slice(-30).reverse().map((c) => (
                <tr key={c.id} data-testid="claim-row"><td>{c.contractId}</td><td>{{ refund: 'zwrot przedpłaty', penalty: 'kara umowna', idle: 'opłata za nieodebrane', invoice: `faktura, termin t${c.due}` }[c.kind]}</td><td>{firmName(c.debtor)} → {partyLabel(c.creditor)}</td><td className="num">{money(c.amount)}</td><td className={`num ${claimDue(c) ? 'down' : 'up'}`}>{money(c.paid)}</td><td>{c.since}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Panel title="Ryzyko niewykonania" testId="contract-risk">
        {risky.length === 0 ? <p className="muted">Żadna z twoich umów nie ma dziś wyraźnych oznak ryzyka.</p> : (
          <ul>{risky.map((c) => <li key={c.id} className="down">{c.id} {firmName(c.seller)} → {firmName(c.buyer)}: {[c.withheld && 'dostawy wstrzymane', c.sellerStrikes > 0 && 'niepełne dostawy', c.buyerStrikes > 0 && 'brak płatności', game.firms[c.seller].arrears > 0 && 'dostawca ma zaległości', game.firms[c.buyer].arrears > 0 && 'odbiorca ma zaległości', committedOf(game.contracts, c.seller, game.turn) > toQty(profile(rules, game.firms[c.seller]).units) * 0.85 && 'dostawca ma prawie całe moce w umowach'].filter(Boolean).join(', ')}</li>)}</ul>
        )}
      </Panel>
    </>
  );
}

function Market() {
  const { game, rules, world } = useUi();
  const running = knownContracts(rules, game).filter((k) => isRunning(k.contract)).map((k) => k.contract);
  const rows = world.sectorIds.map((s) => {
    const producers = world.firms.filter((f) => f.sector === s);
    const capacity = producers.reduce((a, f) => a + toQty(profile(rules, game.firms[f.id]).units), 0);
    const list = running.filter((c) => c.product === s);
    const volume = list.reduce((a, c) => a + c.weekly, 0);
    const buyers: Record<string, number> = {};
    for (const c of list) buyers[c.buyer] = (buyers[c.buyer] ?? 0) + c.weekly;
    const top = Object.entries(buyers).sort((a, b) => b[1] - a[1])[0];
    return { s, share: volume / Math.max(1, capacity), count: list.length, top, topShare: top ? top[1] / Math.max(1, volume) : 0, outlook: priceOutlook({ ...game, phase: publicView(game).economy?.phase }, s) };
  });
  const material = running.filter((c) => c.history.length > 0 || c.value > 0);
  return (
    <>
      <Panel title="Zakontraktowane moce w branżach" testId="contract-sectors">
        <table>
          <thead><tr><th>Branża</th><th>Mocy w umowach</th><th>Umów</th><th>Największy odbiorca umowny</th><th>Zmiana ceny (8 tyg.)</th><th>Niezaspokojone zamówienia</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.s}><td>{sectorName(r.s)}</td><td className={`num ${r.share > 0.4 ? 'down' : ''}`}>{percent(r.share)}</td><td className="num">{r.count}</td><td>{r.top ? `${firmName(r.top[0])} (${percent(r.topShare)})` : '—'}</td><td className="num">{signedPercent(r.outlook.trend)}</td><td className="num">{percent(r.outlook.shortage)}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="muted">Im więcej mocy w umowach, tym mniej zostaje na rynku otwartym.</p>
      </Panel>
      <Panel title="Duże umowy publiczne (od 25% mocy dostawcy)" testId="contract-public">
        {material.length === 0 ? <p className="muted">Brak dużych umów.</p> : (
          <ul>{material.slice(-40).map((c) => <li key={c.id}>{firmName(c.seller)} → {firmName(c.buyer)}: {amount(c.weekly)} jedn. {sectorName(c.product)} tyg. do tyg. {c.end}, {priceText(c)}{c.reserved ? ', rezerwacja' : ''}</li>)}</ul>
        )}
      </Panel>
    </>
  );
}

function Closed() {
  const { game, rules } = useUi();
  const closed = knownContracts(rules, game).filter((k) => k.mine && !k.open).map((k) => k.contract).reverse();
  return (
    <Panel title={`Zakończone kontrakty twoich spółek (${closed.length})`} testId="closed-contracts">
      {closed.length === 0 ? <p className="muted">Jeszcze żaden się nie zakończył.</p> : (
        <table>
          <thead><tr><th>Nr</th><th>Dostawca → odbiorca</th><th>Dostarczono</th><th>Wartość</th><th>Kary</th><th>Zakończenie</th></tr></thead>
          <tbody>
            {closed.map((c) => <tr key={c.id} data-testid="closed-row"><td>{c.id}</td><td>{firmName(c.seller)} → {firmName(c.buyer)}</td><td className="num">{amount(c.delivered)} / {amount(c.weekly * c.weeks)}</td><td className="num">{money(c.billed)}</td><td className="num">{money(c.penaltiesCharged)}</td><td>tydz. {c.closed}: {c.note}</td></tr>)}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

export function Contracts() {
  const { game } = useUi();
  const [tab, setTab] = useState<Tab>('active');
  const waiting = game.contracts!.offers.filter((o) => o.status === 'open' && game.firms[o.to]?.controller === 'player').length;
  return (
    <div className="screen">
      <div className="chips" role="tablist" aria-label="Kontrakty">
        {TABS.map(([id, label]) => <button type="button" key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} data-testid={`con-${id}`}>{label}{id === 'talks' && waiting > 0 ? ` (${waiting})` : ''}</button>)}
      </div>
      {tab === 'active' && <Active />}
      {tab === 'new' && <NewOffer />}
      {tab === 'talks' && <Talks />}
      {tab === 'market' && <Market />}
      {tab === 'closed' && <Closed />}
    </div>
  );
}
