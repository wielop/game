/** FIN-07: shared pieces of the screens about claims: the card of one claim and its orders. */
import { useState } from 'react';
import { openReceivables, type Receivable } from '../../engine/debt/books';
import { buyerError, factorQuote, ownsClaim, priceRange, tradable } from '../../engine/debt/rules';
import { appraiseReceivable, returnAt, type Appraisal } from '../../engine/debt/value';
import { BANKS, BANK_NAMES } from '../../engine/config/finance';
import { haircut, type CreditContext } from '../../engine/finance/credit';
import { creditContext } from '../../engine/finance/settle';
import { checkOrders } from '../../engine/orders';
import type { GameState, Order } from '../../engine/types';
import { publicView } from '../../engine/view';
import { Stat } from './common';
import { useUi } from '../context';
import { firmName, money, partyLabel, percent, signedMoney } from '../format';
import { withOrder } from '../useGame';

export const KIND: Record<Receivable['kind'], string> = {
  loan: 'Kredyt', invoice: 'Faktura za dostawę', refund: 'Zwrot przedpłaty', penalty: 'Kara umowna', idle: 'Opłata za nieodebrane',
};
export const DEBT_STATUS: Record<Receivable['status'], string> = { current: 'Spłacana w terminie', late: 'Zaległa', defaulted: 'Niewykonana', paid: 'Spłacona' };
export const OFFER_STATUS: Record<string, string> = {
  open: 'Czeka', sold: 'Sprzedana', accepted: 'Przyjęta', rejected: 'Odrzucona', countered: 'Kontroferta', withdrawn: 'Wycofana', expired: 'Wygasła',
};

/**
 * What the player may know: published figures for everybody's claims — the same the
 * competitors read — and the full books for claims of the player and their companies.
 */
export function debtKnowledge(game: GameState): { view: CreditContext; claims: Receivable[]; mine: (r: Receivable) => boolean } {
  const seen = publicView(game);
  const full = creditContext(game, seen.economy);
  const mine = (r: Receivable) => ownsClaim(full, 'player', r);
  const published = openReceivables(seen);
  const ids = new Set(published.map((r) => r.id));
  const own = openReceivables(full).filter((r) => mine(r) && !ids.has(r.id));
  return { view: { ...seen, contracts: { ...seen.contracts!, claims: [...seen.contracts!.claims, ...own.flatMap((r) => (r.claim ? [r.claim] : []))] } }, claims: [...published, ...own], mine };
}

export function Queue({ order, label, testId, primary }: { order: Order; label: string; testId?: string; primary?: boolean }) {
  const { game, pending, queue } = useUi();
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const queued = pending.some((o) => JSON.stringify(o) === JSON.stringify(order));
  return (
    <>
      <button type="button" className={primary ? 'primary' : ''} disabled={!check.ok || queued} onClick={() => queue(order)} data-testid={testId}>
        {queued ? '✓ W zleceniach' : label}
      </button>
      {!check.ok && !queued && <span className="muted" data-testid="debt-error">{check.errors.join(' ')}</span>}
    </>
  );
}

export const dollars = (text: string) => Math.round((Number(text.replace(',', '.')) || 0) * 100);
export const firmOf = (game: GameState, r: Receivable) => (game.firms[r.debtor] ? r.debtor : '');

/** The three scenarios, labelled as the estimate they are. */
function Scenarios({ a, price }: { a: Appraisal; price: number }) {
  return (
    <div className="scroll"><table data-testid="scenarios">
      <thead><tr><th>Scenariusz (szacunek modelowy)</th><th>Waga</th><th>Odzyskane pieniądze</th><th>Wartość dzisiejsza</th><th>Wynik przy cenie {money(price)}</th></tr></thead>
      <tbody>{a.scenarios.map((s) => (
        <tr key={s.key}><td>{s.label}</td><td className="num">{percent(s.weight)}</td><td className="num">{money(s.recovered)}</td><td className="num">{money(s.value)}</td><td className={`num ${s.recovered >= price ? 'up' : 'down'}`}>{signedMoney(s.recovered - price)}</td></tr>
      ))}</tbody>
    </table></div>
  );
}

/** Everything known about one claim and what the player can do with it. */
export function ClaimCard({ id, onClose }: { id: string; onClose?: () => void }) {
  const { game, rules } = useUi();
  const { view, claims, mine } = debtKnowledge(game);
  const r = claims.find((x) => x.id === id);
  const [bid, setBid] = useState('');
  const [ask, setAsk] = useState('');
  if (!r) return <p className="muted">Tej wierzytelności już nie ma (została spłacona albo nie jest publiczna).</p>;
  const a = appraiseReceivable(rules, view, r);
  const book = game.debt!;
  const own = mine(r);
  const listing = book.listings.find((l) => l.status === 'open' && l.receivableId === id && (!l.to || l.to === 'player' || own));
  const myBid = book.bids.find((b) => b.status === 'open' && b.receivableId === id && b.bidder === 'player');
  const range = priceRange(rules, view, r);
  const offered = dollars(bid) || myBid?.price || Math.round(a.value * 0.9);
  const asked = dollars(ask) || listing?.price || Math.min(range.high, Math.max(range.low, a.value));
  const price = own ? asked : listing?.price ?? offered;
  const gain = returnAt(a, price);
  const last = [...book.trades].reverse().find((t) => t.receivableId === id);
  const loan = r.loan;
  const blocked = own ? undefined : tradable(r, game.turn) ?? buyerError(rules, view, r, 'player');
  const quotes = r.kind === 'invoice' && own ? BANKS.map((bank) => ({ bank, quote: factorQuote(rules, view, r, bank) })) : [];
  return (
    <div className="card" data-testid="claim-card">
      <h3>{KIND[r.kind]} {r.id}: {partyLabel(r.debtor)} winien {partyLabel(r.creditor)} {onClose && <button type="button" className="link" onClick={onClose}>zwiń</button>}</h3>
      <div className="stats">
        <Stat label="Pozostało do zapłaty" value={money(r.owed)} testId="claim-owed" hint={loan ? `kapitał ${money(r.principal)}, należne odsetki ${money(r.interest)}` : undefined} />
        <Stat label="Wartość początkowa" value={money(r.initial)} />
        <Stat label="W księgach wierzyciela" value={money(r.value)} hint="Saldo minus odpis na stratę; kupiona wierzytelność najwyżej po koszcie. Tyle liczy się w rankingu." />
        <Stat label="Szacowana wartość ekonomiczna" value={money(a.value)} testId="claim-value" hint="Ważone scenariusze zdyskontowane 30% rocznie. Szacunek modelu, nie zmierzona statystyka." />
        <Stat label="Oczekiwany odzysk" value={money(a.expected)} />
        <Stat label="Ostatnia cena transakcji" value={last ? `${money(last.price)} (t${last.turn})` : '—'} />
        <Stat label="Ryzyko (szacunek)" value={percent(a.risk)} />
        <Stat label="Status" value={DEBT_STATUS[r.status]} />
      </div>
      <p className="muted">
        Powstała w t{r.made}; pierwszy wierzyciel: {partyLabel(r.originator)}; ostatnia płatność należna w t{r.maturity}
        {loan ? `; oprocentowanie ${percent(r.rate, 1)} rocznie` : '; bez odsetek'}. Dotąd zapłacono {money(r.paid)}.
        {r.lot && ` Obecny wierzyciel kupił ją w t${r.lot.since} za ${money(r.lot.cost)} i odzyskał ${money(r.lot.received)}.`}
        {r.lot && r.lot.history.length > 0 && ` Zmiany właściciela: ${r.lot.history.map((h) => `t${h.turn} ${partyLabel(h.from)} → ${partyLabel(h.to)} za ${money(h.price)}`).join('; ')}.`}
      </p>
      <p>
        Dłużnik: gotówka {money(a.debtor.cash)}, wolny przepływ po stresie ok. {money(a.debtor.flow)} tygodniowo, inne raty {money(a.debtor.otherService)} tyg.
        {a.debtor.arrears > 0 ? `, zaległe koszty ${money(a.debtor.arrears)}` : ''}{a.debtor.overdue ? <b className="down"> · ma inne przeterminowane długi</b> : ''}.
      </p>
      {r.collateral.length > 0 && (
        <p data-testid="claim-collateral">
          Zabezpieczenie (przechodzi na nabywcę): {r.collateral.map((p) => `${p.shares} ud. ${firmName(p.firmId)} (${partyLabel(p.owner)}, liczone jako ${percent(haircut(rules, view, p.firmId))} wyceny)`).join(', ')}.
          Ostrożna wartość {money(a.collateralValue)} wobec długu {money(r.owed)}. Egzekucja tylko po niewykonaniu.
        </p>
      )}
      {loan && loan.history.length > 0 && (
        <p className="muted">Ostatnie płatności: {loan.history.slice(-8).map((h) => `t${h.turn} ${money(h.principal + h.interest)}`).join(' · ')}{loan.missed > 0 ? ` · tygodni z zaległością: ${loan.missed}` : ''}</p>
      )}
      <p>Oczekiwane płatności według umowy (nie są pewne): {a.schedule.slice(0, 8).map((f) => `t${game.turn + f.week} ${money(f.amount)}`).join(' · ') || '—'}{a.schedule.length > 8 ? ` … łącznie ${money(a.schedule.reduce((s, f) => s + f.amount, 0))}` : ''}</p>
      <Scenarios a={a} price={price} />
      <p data-testid="claim-return">
        Przy cenie {money(price)}: oczekiwany wynik <b className={gain.profit >= 0 ? 'up' : 'down'}>{signedMoney(gain.profit)}</b> (ok. {percent(gain.yearly)} rocznie, średnio po {a.weeks} tyg.);
        możliwa strata w scenariuszu niekorzystnym <b className="down">{money(gain.loss)}</b>. Prognoza nie jest pewnym zarobkiem.
      </p>
      {own ? (
        <>
          {tradable(r, game.turn) ? <p className="muted">{tradable(r, game.turn)}</p> : (
            <p>
              <label>Cena sprzedaży ($, od {money(range.low)} do {money(range.high)}) <input value={ask} placeholder={String(Math.round(asked / 100))} onChange={(e) => setAsk(e.target.value)} data-testid="sell-price" /></label>{' '}
              <Queue order={{ type: 'debt-sell', firmId: firmOf(game, r), receivableId: id, price: asked }} label={listing ? 'Zmień ofertę' : 'Wystaw na sprzedaż'} testId="queue-debt-sell" primary />{' '}
              {listing && <Queue order={{ type: 'debt-withdraw', firmId: firmOf(game, r), offerId: listing.id }} label="Wycofaj ofertę" testId="queue-debt-withdraw" />}
            </p>
          )}
          {quotes.map(({ bank, quote }) => (
            <p key={bank}>
              {BANK_NAMES[bank]}: {'reason' in quote ? <span className="muted">{quote.reason}</span> : <>kupi dziś za <b>{money(quote.price)}</b> (dyskonto {percent(quote.discount, 1)}, bez regresu){' '}
                <Queue order={{ type: 'debt-factor', firmId: firmOf(game, r), receivableId: id, bank }} label="Sprzedaj bankowi" testId={`queue-factor-${bank}`} /></>}
            </p>
          ))}
        </>
      ) : blocked ? <p className="muted" data-testid="claim-blocked">{blocked}</p> : (
        <>
          {listing && listing.made < game.turn && (
            <p>Oferta sprzedaży: <b>{money(listing.price)}</b> ({percent(1 - listing.price / r.owed, 1)} dyskonta){listing.to ? ' — kontroferta dla Ciebie' : ''}, do tygodnia {listing.expires}.{' '}
              <Queue order={{ type: 'debt-buy', firmId: firmOf(game, r), listingId: listing.id }} label={`Kup za ${money(listing.price)}`} testId="queue-debt-buy" primary />
            </p>
          )}
          {listing && listing.made >= game.turn && <p className="muted">Oferta za {money(listing.price)} będzie do przyjęcia od następnego tygodnia.</p>}
          <p>
            <label>Twoja wiążąca oferta ($) <input value={bid} placeholder={String(Math.round(offered / 100))} onChange={(e) => setBid(e.target.value)} data-testid="bid-price" /></label>{' '}
            <Queue order={{ type: 'debt-bid', firmId: firmOf(game, r), receivableId: id, price: offered }} label={myBid ? 'Zmień ofertę' : `Zaproponuj ${money(offered)}`} testId="queue-debt-bid" />{' '}
            {myBid && <Queue order={{ type: 'debt-withdraw', firmId: firmOf(game, r), offerId: myBid.id }} label="Wycofaj moją ofertę" />}
            <span className="muted block">Pieniądze zostają zablokowane do odpowiedzi właściciela. Spłata obniża cenę proporcjonalnie; pełna spłata lub pogorszenie statusu unieważnia ofertę.</span>
          </p>
        </>
      )}
    </div>
  );
}
