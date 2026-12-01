/** WIERZYTELNOŚCI (FIN-07): the market in claims, factoring, rescue finance and what the player's claims bring. */
import { useState } from 'react';
import { claimDue } from '../../engine/contracts/books';
import { fromClaim, fromLoan, receivableOf, type Receivable } from '../../engine/debt/books';
import { rescueNeed } from '../../engine/debt/rescue';
import { factorQuote, priceRange } from '../../engine/debt/rules';
import { appraiseReceivable, returnAt, scheduleOf } from '../../engine/debt/value';
import { BANKS, BANK_NAMES } from '../../engine/config/finance';
import { debtOf, isOpen, loansOf, owed } from '../../engine/finance/books';
import { assessCredit, collateralValue } from '../../engine/finance/credit';
import { creditContext } from '../../engine/finance/settle';
import { publicView } from '../../engine/view';
import type { DebtBid, DebtListing, SectorId } from '../../engine/types';
import { ClaimCard, DEBT_STATUS, debtKnowledge, dollars, firmOf, KIND, OFFER_STATUS, Queue } from '../components/DebtViews';
import { Panel, Stat } from '../components/common';
import { useUi } from '../context';
import { firmName, money, partyLabel, percent, sectorName, signedMoney } from '../format';
import { ApplicationCard } from './Financing';

const TABS = [
  ['market', 'Rynek wierzytelności'], ['mine', 'Moje należności'], ['offers', 'Moje oferty'], ['talks', 'Negocjacje'], ['factoring', 'Faktoring'],
  ['rescue', 'Finansowanie ratunkowe'], ['schedule', 'Harmonogram spłat'], ['collateral', 'Odzysk z zabezpieczeń'], ['closed', 'Zakończone inwestycje'],
] as const;
type Tab = (typeof TABS)[number][0];

interface Filters {
  kind: string; debtor: string; sector: string; status: string; discount: string; risk: string; weeks: string; secured: boolean; all: boolean;
}

/** One row of a table of claims, opened into its card. */
function Claims({ ids, empty, testId }: { ids: string[]; empty: string; testId: string }) {
  const { game, rules } = useUi();
  const { view, claims } = debtKnowledge(game);
  const [shown, setShown] = useState('');
  const rows = ids.flatMap((id) => {
    const r = claims.find((x) => x.id === id);
    if (!r) return [];
    const listing = game.debt!.listings.find((l) => l.status === 'open' && l.receivableId === id && (!l.to || l.to === 'player'));
    const a = appraiseReceivable(rules, view, r);
    return [{ r, a, listing }];
  });
  return (
    <>
      {rows.length === 0 ? <p className="muted">{empty}</p> : (
        <div className="scroll"><table data-testid={testId}>
          <thead><tr><th>Wierzytelność</th><th>Dłużnik → wierzyciel</th><th>Pozostało</th><th>Oferta sprzedaży</th><th>Szac. wartość</th><th>Ryzyko</th><th>Termin i status</th></tr></thead>
          <tbody>{rows.map(({ r, a, listing }) => (
            <tr key={r.id} data-testid="claim-line" data-id={r.id} className={shown === r.id ? 'me' : ''}>
              <td>{KIND[r.kind]}<span className="muted block">{r.id}{r.collateral.length ? ' · zabezpieczona' : ''}</span>
                <button type="button" onClick={() => setShown(shown === r.id ? '' : r.id)} data-testid={`claim-open-${r.id}`}>{shown === r.id ? 'Zwiń' : 'Szczegóły'}</button></td>
              <td>{partyLabel(r.debtor)}<span className="muted block">→ {partyLabel(r.creditor)}</span></td>
              <td className="num">{money(r.owed)}</td>
              <td className="num">{listing ? <>{money(listing.price)}<span className="muted block">dyskonto {percent(1 - listing.price / r.owed, 1)}</span><span className="muted block">prognoza {percent(returnAt(a, listing.price).yearly)} rocznie</span></> : <span className="muted">brak</span>}</td>
              <td className="num">{money(a.value)}</td>
              <td className={`num ${a.risk > 0.6 ? 'down' : ''}`}>{percent(a.risk)}</td>
              <td className={r.status === 'current' ? '' : 'down'}>t{r.maturity}<span className="block">{DEBT_STATUS[r.status]}</span></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {shown && ids.includes(shown) && <ClaimCard key={`${shown}-${game.turn}`} id={shown} onClose={() => setShown('')} />}
    </>
  );
}

function Market() {
  const { game, rules, world } = useUi();
  const { view, claims, mine } = debtKnowledge(game);
  const [f, set] = useState<Filters>({ kind: '', debtor: '', sector: '', status: '', discount: '', risk: '', weeks: '', secured: false, all: false });
  const change = (part: Partial<Filters>) => set({ ...f, ...part });
  const listed = (r: Receivable) => game.debt!.listings.find((l) => l.status === 'open' && l.receivableId === r.id && (!l.to || l.to === 'player'));
  const sectorOf = (id: string): SectorId | undefined => world.firms.find((x) => x.id === id)?.sector;
  const shown = claims
    .filter((r) => !mine(r) && r.debtor !== 'player' && (f.all || listed(r)))
    .filter((r) =>
      (!f.kind || (f.kind === 'contract' ? r.kind !== 'loan' && r.kind !== 'invoice' : r.kind === f.kind)) &&
      (!f.debtor || r.debtor === f.debtor) && (!f.sector || sectorOf(r.debtor) === f.sector) && (!f.status || r.status === f.status) &&
      (!f.secured || r.collateral.length > 0) && (!f.weeks || r.maturity - game.turn <= Number(f.weeks)))
    .filter((r) => {
      const listing = listed(r);
      if (f.discount && (!listing || (1 - listing.price / r.owed) * 100 < Number(f.discount))) return false;
      return !f.risk || appraiseReceivable(rules, view, r).risk * 100 <= Number(f.risk);
    })
    .sort((a, b) => Number(!!listed(b)) - Number(!!listed(a)) || b.owed - a.owed);
  const debtors = [...new Set(claims.map((r) => r.debtor))].sort((a, b) => partyLabel(a).localeCompare(partyLabel(b)));
  const totals = game.debt!.totals;
  const recent = game.debt!.trades.slice(-12).reverse();
  return (
    <>
      <Panel title={`Rynek wierzytelności (${shown.length})`} testId="debt-market">
        <p className="muted">Kupujesz prawo do przyszłych płatności i ryzyko, że nie przyjdą. Dług dłużnika się nie zmienia. Oferty sprzedaży przyjmiesz od tygodnia po ich wystawieniu; o każdy publiczny dług możesz też złożyć własną ofertę.</p>
        <div className="form-grid">
          <label className="check"><input type="checkbox" checked={f.all} onChange={(e) => change({ all: e.target.checked })} data-testid="debt-all" /> Pokaż też wierzytelności bez oferty sprzedaży</label>
          <label>Rodzaj<select value={f.kind} onChange={(e) => change({ kind: e.target.value })} data-testid="filter-kind"><option value="">wszystkie</option><option value="loan">kredyty</option><option value="invoice">faktury</option><option value="contract">zwroty, kary, opłaty</option></select></label>
          <label>Dłużnik<select value={f.debtor} onChange={(e) => change({ debtor: e.target.value })}><option value="">wszyscy</option>{debtors.map((d) => <option key={d} value={d}>{partyLabel(d)}</option>)}</select></label>
          <label>Sektor<select value={f.sector} onChange={(e) => change({ sector: e.target.value })}><option value="">wszystkie</option>{world.sectorIds.map((s) => <option key={s} value={s}>{sectorName(s)}</option>)}</select></label>
          <label>Status<select value={f.status} onChange={(e) => change({ status: e.target.value })} data-testid="filter-status"><option value="">wszystkie</option><option value="current">w terminie</option><option value="late">zaległe</option><option value="defaulted">niewykonane</option></select></label>
          <label>Dyskonto od (%)<input value={f.discount} onChange={(e) => change({ discount: e.target.value })} /></label>
          <label>Ryzyko do (%)<input value={f.risk} onChange={(e) => change({ risk: e.target.value })} /></label>
          <label>Termin do (tyg.)<input value={f.weeks} onChange={(e) => change({ weeks: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={f.secured} onChange={(e) => change({ secured: e.target.checked })} /> Tylko zabezpieczone</label>
        </div>
        <Claims ids={shown.slice(0, 60).map((r) => r.id)} testId="market-claims"
          empty={f.all ? 'Nic nie pasuje do filtrów.' : 'Nikt teraz nie wystawia wierzytelności pasującej do filtrów. Zaznacz „bez oferty sprzedaży”, żeby samemu zaproponować cenę. Rynek nie tworzy sztucznego popytu ani podaży.'} />
      </Panel>
      <Panel title="Ostatnie transakcje (publiczne)" testId="debt-trades">
        <p className="muted">Od początku kariery: {totals.trades} transakcji, saldo {money(totals.owed)} za {money(totals.volume)}; spółki sprzedały faktury za {money(totals.factored)}.</p>
        {recent.length === 0 ? <p className="muted">Jeszcze nie było transakcji.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Tydz.</th><th>Rodzaj</th><th>Dłużnik</th><th>Sprzedał → kupił</th><th>Saldo</th><th>Cena</th><th>Status</th></tr></thead>
            <tbody>{recent.map((t) => <tr key={t.id}><td>{t.turn}</td><td>{KIND[t.kind]}</td><td>{partyLabel(t.debtor)}</td><td>{partyLabel(t.seller)} → {partyLabel(t.buyer)}</td><td className="num">{money(t.owed)}</td><td className="num">{money(t.price)} ({percent(t.price / t.owed, 0)})</td><td>{DEBT_STATUS[t.status]}</td></tr>)}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}

function Mine() {
  const { game } = useUi();
  const { claims, mine } = debtKnowledge(game);
  const held = claims.filter(mine);
  const private_ = held.filter((r) => r.creditor === 'player');
  const company = held.filter((r) => r.creditor !== 'player');
  const cost = private_.reduce((a, r) => a + (r.lot?.basis ?? 0), 0);
  return (
    <>
      <Panel title={`Twoje prywatne wierzytelności (${private_.length})`} testId="my-claims">
        <div className="stats">
          <Stat label="Pozostały nominał" value={money(private_.reduce((a, r) => a + r.owed, 0))} />
          <Stat label="Liczone w rankingu" value={money(private_.reduce((a, r) => a + r.value, 0))} testId="my-claims-value" hint="Kupione najwyżej po koszcie, pomniejszone o odpisy" />
          <Stat label="Koszt jeszcze niezwrócony" value={money(cost)} />
          <Stat label="Odzyskane z kupionych" value={money(private_.reduce((a, r) => a + (r.lot?.received ?? 0), 0))} />
          <Stat label="Zrealizowany wynik na kupionych" value={signedMoney(private_.reduce((a, r) => a + (r.lot?.gain ?? 0), 0))} />
        </div>
        <Claims ids={private_.map((r) => r.id)} testId="private-claims" empty="Nie masz prywatnych wierzytelności. Kupisz je na rynku albo udzielisz pożyczki w „Finansowaniu”." />
      </Panel>
      <Panel title={`Należności twoich spółek (${company.length})`} testId="company-claims">
        <Claims ids={company.map((r) => r.id)} testId="firm-claims" empty="Twoje spółki nie czekają na żadne płatności z faktur ani roszczeń." />
      </Panel>
    </>
  );
}

function offerName(id: string, claims: Receivable[]) {
  const r = claims.find((x) => x.id === id);
  return r ? `${KIND[r.kind]} ${partyLabel(r.debtor)} (saldo ${money(r.owed)})` : id;
}

function useMine() {
  const { game } = useUi();
  const full = creditContext(game);
  const own = (id: string) => id === 'player' || game.firms[id]?.controller === 'player';
  return { full, own };
}

function Offers() {
  const { game } = useUi();
  const { claims } = debtKnowledge(game);
  const { own } = useMine();
  const listings = game.debt!.listings.filter((l) => own(l.seller)).slice(-30).reverse();
  const bids = game.debt!.bids.filter((b) => b.bidder === 'player').slice(-30).reverse();
  const row = (o: DebtListing | DebtBid, side: 'sell' | 'buy') => (
    <tr key={o.id} data-testid="my-offer">
      <td>{o.made}</td><td>{side === 'sell' ? 'Sprzedaż' : 'Zakup'}</td><td>{offerName(o.receivableId, claims)}</td><td className="num">{money(o.price)}</td>
      <td>{OFFER_STATUS[o.status]}{o.status === 'open' ? ` do t${o.expires}` : ''}</td><td className="muted">{o.note ?? '—'}</td>
      <td>{o.status === 'open' && <Queue order={{ type: 'debt-withdraw', firmId: '', offerId: o.id }} label="Wycofaj" />}</td>
    </tr>
  );
  return (
    <Panel title="Twoje oferty sprzedaży i zakupu" testId="debt-offers">
      {listings.length + bids.length === 0 ? <p className="muted">Nie masz ofert.</p> : (
        <div className="scroll"><table>
          <thead><tr><th>Tydz.</th><th>Rodzaj</th><th>Wierzytelność</th><th>Cena</th><th>Status</th><th>Uwagi</th><th /></tr></thead>
          <tbody>{listings.map((l) => row(l, 'sell'))}{bids.map((b) => row(b, 'buy'))}</tbody>
        </table></div>
      )}
    </Panel>
  );
}

function Incoming({ bid }: { bid: DebtBid }) {
  const { game, rules } = useUi();
  const { view, claims } = debtKnowledge(game);
  const r = claims.find((x) => x.id === bid.receivableId);
  const [counter, setCounter] = useState('');
  if (!r) return null;
  const a = appraiseReceivable(rules, view, r);
  const range = priceRange(rules, view, r);
  const price = dollars(counter) || Math.min(range.high, Math.max(range.low, Math.round(a.value * 1.05)));
  const firmId = firmOf(game, r);
  return (
    <div className="card" data-testid="incoming-bid">
      <h3>{partyLabel(bid.bidder)} oferuje {money(bid.price)} za: {offerName(r.id, claims)}</h3>
      <p>Należy do: {partyLabel(r.creditor)}. Szacowana wartość {money(a.value)}, w księgach {money(r.value)}; po sprzedaży wynik {signedMoney(bid.price - r.value)}.{range.low > 1 ? ` Spółka nie może sprzedać poniżej ${money(range.low)}.` : ''}</p>
      {bid.made >= game.turn ? <p className="muted">Odpowiedzieć można od następnego tygodnia.</p> : (
        <p>
          <Queue order={{ type: 'debt-answer', firmId, bidId: bid.id, answer: 'accept' }} label="Przyjmij" testId="bid-accept" primary />{' '}
          <Queue order={{ type: 'debt-answer', firmId, bidId: bid.id, answer: 'reject' }} label="Odrzuć" testId="bid-reject" />{' '}
          <input value={counter} placeholder={String(Math.round(price / 100))} onChange={(e) => setCounter(e.target.value)} data-testid="counter-price" />{' '}
          <Queue order={{ type: 'debt-answer', firmId, bidId: bid.id, answer: 'counter', price }} label={`Kontroferta ${money(price)}`} testId="bid-counter" />
        </p>
      )}
    </div>
  );
}

function Talks() {
  const { game } = useUi();
  const { claims, mine } = debtKnowledge(game);
  const incoming = game.debt!.bids.filter((b) => b.status === 'open' && claims.some((r) => r.id === b.receivableId && mine(r)));
  const counters = game.debt!.listings.filter((l) => l.status === 'open' && l.to === 'player');
  return (
    <>
      <Panel title={`Oferty za twoje wierzytelności (${incoming.length})`} testId="debt-incoming">
        {incoming.length === 0 ? <p className="muted">Nikt nie czeka na twoją odpowiedź.</p> : incoming.map((b) => <Incoming key={b.id} bid={b} />)}
      </Panel>
      <Panel title={`Kontroferty dla Ciebie (${counters.length})`} testId="debt-counters">
        <Claims ids={counters.map((l) => l.receivableId)} testId="counter-claims" empty="Brak kontrofert." />
      </Panel>
    </>
  );
}

function Factoring() {
  const { game, rules, world } = useUi();
  const { view, claims, mine } = debtKnowledge(game);
  const firms = world.firms.filter((f) => game.firms[f.id].controller === 'player');
  const invoices = claims.filter((r) => r.kind === 'invoice' && mine(r));
  const market = claims.filter((r) => r.kind === 'invoice' && !mine(r) && game.debt!.listings.some((l) => l.status === 'open' && l.receivableId === r.id));
  return (
    <>
      <Panel title="Faktoring bez regresu" testId="factoring">
        <p className="muted">
          Spółka sprzedaje należność za wykonaną dostawę: dostaje gotówkę od razu, rezygnuje z przyszłej płatności i nie odpowiada za to, czy odbiorca zapłaci.
          Fakturę tworzy tylko dostawa na kontrakcie z odroczonym terminem (ustawisz go w „Kontraktach”). Jedną fakturę można sprzedać tylko temu, kto ją akurat posiada.
        </p>
        {firms.length === 0 ? <p className="muted">Nie kierujesz żadną spółką.</p> : (
          <ul className="plain">{firms.map((f) => {
            const on = game.firms[f.id].factoringDelegated === true;
            return <li key={f.id}>{f.name}: gotówka {money(game.accounts[f.id])}, należności {money(invoices.filter((r) => r.creditor === f.id).reduce((a, r) => a + r.owed, 0))}{' '}
              <Queue order={{ type: 'debt-delegate', firmId: f.id, on: !on }} label={on ? 'Odbierz zarządowi decyzje' : 'Pozwól zarządowi sprzedawać faktury'} testId={`delegate-debt-${f.id}`} /></li>;
          })}</ul>
        )}
        <h3>Faktury twoich spółek i twoje</h3>
        {invoices.length > 0 && (
          <div className="scroll"><table data-testid="invoice-quotes">
            <thead><tr><th>Faktura</th><th>Kwota</th><th>Termin</th>{BANKS.map((b) => <th key={b}>{BANK_NAMES[b]} płaci dziś</th>)}</tr></thead>
            <tbody>{invoices.map((r) => (
              <tr key={r.id}><td>{partyLabel(r.debtor)} → {partyLabel(r.creditor)}</td><td className="num">{money(r.owed)}</td><td className="num">t{r.maturity}</td>
                {BANKS.map((bank) => { const q = factorQuote(rules, view, r, bank); return <td key={bank}>{'reason' in q ? <span className="muted">{q.reason}</span> : `${money(q.price)} (−${percent(q.discount, 1)})`}</td>; })}</tr>
            ))}</tbody>
          </table></div>
        )}
        <Claims ids={invoices.map((r) => r.id)} testId="my-invoices" empty="Brak otwartych faktur." />
      </Panel>
      <Panel title="Faktury wystawione na sprzedaż" testId="factoring-market">
        <Claims ids={market.map((r) => r.id)} testId="market-invoices" empty="Nikt teraz nie sprzedaje faktur." />
      </Panel>
    </>
  );
}

function Rescue() {
  const { game, rules, world, open } = useUi();
  const view = publicView(game);
  const applications = game.finance!.applications.filter((a) => a.status === 'open' && a.purpose === 'rescue');
  const needy = world.firms.map((f) => ({ f, need: rescueNeed(rules, view, f.id) })).filter((x) => x.need.total >= 100_000).sort((a, b) => b.need.total - a.need.total);
  const funded = game.finance!.loans.filter((l) => l.purpose === 'rescue' && isOpen(l));
  const values = game.valuationHistory.at(-1)!;
  const sources = (id: string) => (view.contracts?.contracts ?? []).filter((c) => c.seller === id).map((c) => firmName(c.buyer));
  return (
    <>
      <Panel title={`Wnioski o finansowanie ratunkowe (${applications.length})`} testId="rescue-applications">
        <p className="muted">Zwykłe pożyczki na spłatę zaległości i przywrócenie pracy: bez prawa do zarządzania i bez pierwszeństwa przed innymi wierzycielami. Pieniądze muszą być Twoje; spłata zależy od spółki.</p>
        {applications.length === 0 ? <p className="muted">Nikt teraz nie prosi o ratunek.</p> : (
          <ul className="events">{applications.map((a) => {
            const need = rescueNeed(rules, view, a.borrower);
            const decision = assessCredit(rules, view, { borrower: a.borrower, amount: a.amount, term: a.term, purpose: 'rescue', collateral: a.collateral }, 'player');
            return (
              <li key={a.id} data-testid="rescue-card">
                <div className="card">
                  <p><b>Dlaczego:</b> {need.items.map((i) => `${i.label} ${money(i.amount)}`).join(', ') || 'potrzeba już ustała'}. <b>Razem:</b> {money(need.total)}.</p>
                  <p><b>Zobowiązania:</b> kredyty {money(debtOf(game, a.borrower))}, z kontraktów {money(game.firms[a.borrower].owed ?? 0)}, zaległe koszty {money(game.firms[a.borrower].arrears)}.</p>
                  <p><b>Źródła dochodu:</b> zysk operacyjny ok. {money(values[a.borrower].normalizedEbitda)} tyg., gotówka {money(game.accounts[a.borrower])}{sources(a.borrower).length ? `, kontrakty z: ${[...new Set(sources(a.borrower))].join(', ')}` : ', brak znanych kontraktów'}.</p>
                  <p className={decision.risk > 0.6 ? 'down' : ''}><b>Ryzyko kolejnych problemów (szacunek):</b> {percent(Math.min(1, decision.risk))}. Zabezpieczenie: {a.collateral.length ? `${a.collateral.map((p) => `${p.shares} ud. ${firmName(p.firmId)}`).join(', ')} (ostrożnie ${money(collateralValue(rules, view, a.collateral))})` : 'brak'}.</p>
                </div>
                <ul className="events"><ApplicationCard key={`${a.id}-${game.turn}`} id={a.id} /></ul>
              </li>
            );
          })}</ul>
        )}
      </Panel>
      <Panel title="Spółki z potrzebą ratunkową (publiczne dane)" testId="rescue-needs">
        {needy.length === 0 ? <p className="muted">Żadna spółka nie ma dziś zaległości ani przestoju z braku pieniędzy.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Spółka</th><th>Potrzeba</th><th>Na co</th><th /></tr></thead>
            <tbody>{needy.map(({ f, need }) => <tr key={f.id}><td>{f.name}</td><td className="num">{money(need.total)}</td><td>{need.items.map((i) => i.label).join(', ')}</td><td>{game.firms[f.id].controller === 'player' && <button type="button" onClick={() => open('financing')}>Złóż wniosek w „Finansowaniu”</button>}</td></tr>)}</tbody>
          </table></div>
        )}
      </Panel>
      <Panel title="Udzielone finansowanie ratunkowe" testId="rescue-loans">
        {funded.length === 0 ? <p className="muted">Brak otwartych kredytów ratunkowych.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Spółka · wierzyciel</th><th>Pożyczono</th><th>Pozostało</th><th>Wydano na</th><th>Jeszcze niewydane</th></tr></thead>
            <tbody>{funded.map((l) => <tr key={l.id} data-testid="rescue-loan"><td>{partyLabel(l.borrower)} · {partyLabel(l.lender)}</td><td className="num">{money(l.principal)}</td><td className="num">{money(owed(l))}</td>
              <td>{l.use ? ([['zaległe koszty', l.use.arrears], ['faktury i roszczenia', l.use.claims], ['raty kredytów', l.use.debt], ['naprawy', l.use.repairs], ['płace i surowce', l.use.operations]] as const).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${money(v)}`).join(', ') : 'pierwsze płatności za tydzień'}</td><td className="num">{money(l.unspent)}</td></tr>)}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}

function Schedule() {
  const { game } = useUi();
  const mineAll = [
    ...game.finance!.loans.filter((l) => l.lender === 'player' && isOpen(l)).map(fromLoan),
    ...game.contracts!.claims.filter((c) => c.creditor === 'player' && claimDue(c) > 0).map((c) => fromClaim(c, game.turn)),
  ];
  const weeks = Array.from({ length: 13 }, (_, week) => {
    const parts = mineAll.flatMap((r) => scheduleOf(r, game.turn).filter((f) => f.week === week).map((f) => ({ r, amount: f.amount })));
    return { week, parts, total: parts.reduce((a, p) => a + p.amount, 0) };
  });
  return (
    <Panel title="Harmonogram spłat do Ciebie (13 tygodni)" testId="debt-schedule">
      <p className="muted">Płatności wynikające z umów. To nie są pieniądze, które na pewno przyjdą.</p>
      {mineAll.length === 0 ? <p className="muted">Nie masz prywatnych wierzytelności.</p> : (
        <div className="scroll"><table>
          <thead><tr><th>Tydzień</th><th>Należne razem</th><th>Od kogo</th></tr></thead>
          <tbody>{weeks.map((w) => <tr key={w.week}><td>t{game.turn + w.week}</td><td className="num">{money(w.total)}</td><td>{w.parts.map((p) => `${partyLabel(p.r.debtor)} ${money(p.amount)}${p.r.status !== 'current' ? ' (zaległe)' : ''}`).join(' · ') || '—'}</td></tr>)}</tbody>
        </table></div>
      )}
    </Panel>
  );
}

function Collateral() {
  const { game, rules } = useUi();
  const view = publicView(game);
  const secured = game.finance!.loans.filter((l) => l.lender === 'player' && (l.collateral.length > 0 || l.recovered > 0));
  const events = game.news.filter((n) => n.id.includes('-enforce-')).slice(-20).reverse();
  return (
    <>
      <Panel title="Twoje zabezpieczone wierzytelności" testId="debt-collateral">
        {secured.length === 0 ? <p className="muted">Żadna z twoich wierzytelności nie jest zabezpieczona udziałami.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Dłużnik</th><th>Dług</th><th>Zastaw</th><th>Ostrożna wartość</th><th>Odzyskane udziałami</th><th>Status</th></tr></thead>
            <tbody>{secured.map((l) => <tr key={l.id} data-testid="secured-row"><td>{partyLabel(l.borrower)}</td><td className="num">{money(owed(l))}</td>
              <td>{l.collateral.map((p) => `${p.shares} ud. ${firmName(p.firmId)} (${partyLabel(p.owner)})`).join(', ') || '—'}</td><td className="num">{money(collateralValue(rules, view, l.collateral))}</td>
              <td className="num">{money(l.recovered)}</td><td className={l.status === 'active' ? '' : 'down'}>{{ active: 'Spłacany', late: 'Zaległy', defaulted: 'Niewykonany', repaid: 'Spłacony', closed: 'Zamknięty zabezpieczeniem' }[l.status]}</td></tr>)}</tbody>
          </table></div>
        )}
        <p className="muted">Egzekucja następuje sama po niewykonaniu: udziały po {percent(rules.finance!.recovery)} wyceny, tyle ile potrzeba na dług; nadwyżkę wartości ostatniego udziału dopłacasz dłużnikowi (bez gotówki przejmujesz o udział mniej).</p>
      </Panel>
      <Panel title="Egzekucje (publiczne)" testId="debt-enforcements">
        {events.length === 0 ? <p className="muted">Ostatnio nie było egzekucji.</p> : <ul>{events.map((n) => <li key={n.id}><b>t{n.turn - 1}: {n.title}.</b> {n.body}</li>)}</ul>}
      </Panel>
    </>
  );
}

function Closed() {
  const { game } = useUi();
  const { own } = useMine();
  const loans = game.finance!.loans.filter((l) => l.lender === 'player' && !isOpen(l));
  const claims = game.contracts!.claims.filter((c) => c.creditor === 'player' && claimDue(c) <= 0);
  const sales = game.debt!.trades.filter((t) => own(t.seller)).slice().reverse();
  const rows = [
    ...loans.map((l) => ({ id: l.id, name: `Kredyt ${partyLabel(l.borrower)}`, cost: l.lot?.cost ?? l.principal, received: l.lot?.received ?? l.paidPrincipal + l.paidInterest + l.recovered, gain: l.lot?.gain ?? l.paidInterest, when: l.closed })),
    ...claims.map((c) => ({ id: c.id, name: `${KIND[c.kind]} ${partyLabel(c.debtor)}`, cost: c.lot?.cost ?? c.amount, received: c.lot?.received ?? c.paid, gain: c.lot?.gain ?? 0, when: c.lot?.since })),
  ];
  return (
    <>
      <Panel title="Zakończone inwestycje w długi" testId="debt-closed">
        {rows.length === 0 ? <p className="muted">Jeszcze nic się nie zakończyło.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Wierzytelność</th><th>Koszt (cena lub pożyczona kwota)</th><th>Odzyskano</th><th>Wynik</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.id} data-testid="closed-claim"><td>{r.name}<span className="muted block">{r.id}</span></td><td className="num">{money(r.cost)}</td><td className="num">{money(r.received)}</td><td className={`num ${r.gain >= 0 ? 'up' : 'down'}`}>{signedMoney(r.gain)}</td></tr>)}</tbody>
          </table></div>
        )}
      </Panel>
      <Panel title="Twoje sprzedaże" testId="debt-sales">
        {sales.length === 0 ? <p className="muted">Niczego nie sprzedałeś.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Tydz.</th><th>Dłużnik</th><th>Sprzedający → kupujący</th><th>Saldo</th><th>Cena</th><th>Wynik wobec ksiąg</th><th>Dług dziś</th></tr></thead>
            <tbody>{sales.map((t) => {
              const now = receivableOf(game, t.receivableId);
              return <tr key={t.id} data-testid="sale-row"><td>{t.turn}</td><td>{partyLabel(t.debtor)}</td><td>{partyLabel(t.seller)} → {partyLabel(t.buyer)}</td><td className="num">{money(t.owed)}</td><td className="num">{money(t.price)}</td><td className={`num ${t.price >= t.carrying ? 'up' : 'down'}`}>{signedMoney(t.price - t.carrying)}</td>
                <td>{!now || now.owed <= 0 ? 'Spłacona nabywcy' : `${DEBT_STATUS[now.status]}, zostało ${money(now.owed)}`}</td></tr>;
            })}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}

export function Debts() {
  const { game, rules } = useUi();
  const [tab, setTab] = useState<Tab>('market');
  const { claims, mine } = debtKnowledge(game);
  const waiting = game.debt!.bids.filter((b) => b.status === 'open' && b.made < game.turn && claims.some((r) => r.id === b.receivableId && mine(r))).length +
    game.debt!.listings.filter((l) => l.status === 'open' && l.to === 'player').length;
  const rescues = game.finance!.applications.filter((a) => a.status === 'open' && a.purpose === 'rescue').length;
  const companies = loansOf(game, 'player').length;
  return (
    <div className="screen" data-testid="debts">
      <div className="chips" role="group" aria-label="Wierzytelności">
        {TABS.map(([id, label]) => (
          <button type="button" key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} data-testid={`debt-tab-${id}`}>
            {label}{id === 'talks' && waiting > 0 ? ` (${waiting})` : ''}{id === 'rescue' && rescues > 0 ? ` (${rescues})` : ''}
          </button>
        ))}
      </div>
      {companies > 0 && <p className="muted">Twoje własne kredyty są w „Finansowaniu”; tu zarabiasz na cudzych długach.</p>}
      {!rules.debt ? null : tab === 'market' ? <Market /> : tab === 'mine' ? <Mine /> : tab === 'offers' ? <Offers /> : tab === 'talks' ? <Talks />
        : tab === 'factoring' ? <Factoring /> : tab === 'rescue' ? <Rescue /> : tab === 'schedule' ? <Schedule /> : tab === 'collateral' ? <Collateral /> : <Closed />}
    </div>
  );
}
