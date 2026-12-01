/** FINANSOWANIE (FIN-01): banks, savings, loans, private lending, debts and collateral. */
import { useState } from 'react';
import { BANKS, BANK_NAMES, type BankId } from '../../engine/config/finance';
import { bankSheet, claimsOf, claimValue, debtOf, instalment, isOpen, loansOf, openDeposits, owed, pledged, weeklyInterest, weeklyService } from '../../engine/finance/books';
import { assessCredit, collateralValue, depositRate, depositRoom, haircut, type CreditDecision, type CreditRequest } from '../../engine/finance/credit';
import { actsFor } from '../../engine/finance/orders';
import { holding } from '../../engine/exchange';
import { rescueNeed } from '../../engine/debt/rescue';
import { checkOrders } from '../../engine/orders';
import { investorWealth, scoreOf } from '../../engine/scoring';
import type { Loan, LoanPurpose, Order, Pledge } from '../../engine/types';
import { publicView } from '../../engine/view';
import { Panel, Stat } from '../components/common';
import { useUi } from '../context';
import { firmName, money, partyLabel, percent } from '../format';
import { withOrder } from '../useGame';

const PURPOSES: Record<LoanPurpose, string> = {
  investment: 'Inwestycja (rozbudowa, automatyzacja, remont, magazyn)', working: 'Kapitał obrotowy', liquidity: 'Ratowanie płynności',
  shares: 'Zakup udziałów, przejęcie, emisja', venture: 'Budowa nowej spółki', rescue: 'Finansowanie ratunkowe (zaległości, wznowienie pracy)',
};
export const STATUS: Record<string, string> = { active: 'Spłacany', late: 'Zaległy', defaulted: 'Niewykonany', repaid: 'Spłacony', closed: 'Zamknięty zabezpieczeniem', waiting: 'Czeka na wypłatę', paid: 'Wypłacona' };
const POLICY: Record<BankId, string> = {
  unionBank: 'Ostrożna: niższe oprocentowanie, wyższe wymagane pokrycie rat i zabezpieczenia.',
  sterlingCapital: 'Odważniejsza: finansuje trudniejszych dłużników, żąda wyższej rentowności.',
};
const TABS = [['banks', 'Banki i lokaty'], ['borrow', 'Weź kredyt'], ['market', 'Pożyczki prywatne'], ['debts', 'Zobowiązania i zabezpieczenia']] as const;
type Tab = (typeof TABS)[number][0];

const dollars = (text: string) => Math.round((Number(text) || 0) * 100);
const rateText = (r: number) => `${percent(r, 1)} rocznie`;

/** Adds one order and says what happened. */
function Queue({ order, label, testId, primary }: { order: Order; label: string; testId?: string; primary?: boolean }) {
  const { game, pending, queue } = useUi();
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const queued = pending.some((o) => JSON.stringify(o) === JSON.stringify(order));
  return (
    <>
      <button type="button" className={primary ? 'primary' : ''} disabled={!check.ok || queued} onClick={() => queue(order)} data-testid={testId}>
        {queued ? '✓ W zleceniach' : label}
      </button>
      {!check.ok && !queued && <span className="muted">{check.errors.join(' ')}</span>}
    </>
  );
}

function Banks() {
  const { game, rules, pending } = useUi();
  const view = publicView(game);
  const [bank, setBank] = useState<BankId>('unionBank');
  const [term, setTerm] = useState(13);
  const [amount, setAmount] = useState('20000');
  const mine = openDeposits(game, { owner: 'player' });
  const order: Order = { type: 'deposit', firmId: '', bank, amount: dollars(amount), term };
  const rate = depositRate(rules, view, bank, term);
  return (
    <>
      <div className="columns">
        {BANKS.map((id) => {
          const sheet = bankSheet(game, id);
          const books = game.finance!.banks[id];
          return (
            <Panel key={id} title={BANK_NAMES[id]} testId={`bank-${id}`}>
              <p className="muted">{POLICY[id]}</p>
              <dl className="sheet">
                <dt>Gotówka</dt><dd>{money(sheet.cash)}</dd>
                <dt>Kredyty (kapitał)</dt><dd>{money(sheet.loans)}</dd>
                <dt>w tym zaległe i niewykonane</dt><dd>{money(sheet.troubled)}</dd>
                <dt>Odsetki należne, niezapłacone</dt><dd>{money(sheet.receivableInterest)}</dd>
                <dt>Rezerwy na straty</dt><dd>−{money(sheet.provisions)}</dd>
                <dt>Przejęte udziały (po wycenie)</dt><dd>{money(sheet.shares)}</dd>
                <dt>Lokaty klientów z odsetkami</dt><dd>−{money(sheet.deposits + sheet.depositInterest)}</dd>
                <dt>Zapadające w 13 tygodni</dt><dd>{money(sheet.dueSoon)}</dd>
                <dt className="strong">Kapitał własny</dt><dd className="strong">{money(sheet.equity)}</dd>
                <dt>Wynik od startu</dt><dd className={sheet.equity >= books.openingEquity ? 'up' : 'down'}>{money(sheet.equity - books.openingEquity)}</dd>
                <dt>Odsetki otrzymane / należne oszczędzającym / koszty</dt><dd>{money(books.interestReceived)} / {money(books.depositInterest)} / {money(books.costs)}</dd>
              </dl>
              <p className={books.insolvent ? 'errors' : 'ok'}>{books.insolvent ? '✕ Niewypłacalny: nie udziela kredytów i nie przyjmuje lokat.' : '✓ Wypłacalny'}</p>
              <p>Lokaty dziś: {rules.finance!.depositTerms.map((t) => `${t} tyg. ${percent(depositRate(rules, view, id, t), 1)}`).join(' · ')} · przyjmie jeszcze {money(depositRoom(rules, view, id))}</p>
            </Panel>
          );
        })}
      </div>
      <Panel title="Nowa lokata terminowa" testId="deposit-form">
        <p className="muted">
          Dobrowolna. Pieniądze przestają być Twoją gotówką, stają się należnością od banku, który może je pożyczyć dalej. Odsetki
          i kapitał dostaniesz w terminie — o ile bank będzie miał gotówkę. Przed terminem odzyskasz tylko kapitał i tylko z wolnych
          środków banku.
        </p>
        <div className="trade">
          <label>Bank
            <select value={bank} onChange={(e) => setBank(e.target.value as BankId)} data-testid="deposit-bank">{BANKS.map((id) => <option key={id} value={id}>{BANK_NAMES[id]}</option>)}</select>
          </label>
          <label>Okres
            <select value={term} onChange={(e) => setTerm(Number(e.target.value))} data-testid="deposit-term">{rules.finance!.depositTerms.map((t) => <option key={t} value={t}>{t} tygodni</option>)}</select>
          </label>
          <label className="shares-input">Kwota ($)<input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="deposit-amount" /></label>
          <dl className="trade-preview">
            <dt>Oprocentowanie</dt><dd>{rateText(rate)} (tygodniowo {percent(rate / 52, 2)})</dd>
            <dt>Odsetki w terminie</dt><dd>{money(weeklyInterest(dollars(amount), rate) * term)}</dd>
          </dl>
          {dollars(amount) > depositRoom(rules, view, bank) && <p className="gold">Bank przyjmie teraz najwyżej {money(depositRoom(rules, view, bank))}.</p>}
          <Queue order={order} label="Załóż lokatę" testId="queue-deposit" primary />
        </div>
      </Panel>
      <Panel title="Twoje lokaty" testId="deposits">
        {mine.length === 0 ? <p className="muted">Nie masz lokat.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>Bank</th><th>Kwota</th><th>Oprocentowanie</th><th>Zapada</th><th>Naliczone odsetki</th><th>Status</th><th /></tr></thead>
            <tbody>{mine.map((d) => (
              <tr key={d.id}>
                <td>{partyLabel(d.bank)}</td><td className="num">{money(d.amount)}</td><td className="num">{percent(d.rate, 1)}</td>
                <td className="num">t{d.maturity}</td><td className="num">{money(d.accrued)}</td><td>{d.status === 'active' ? 'Aktywna' : STATUS[d.status]}</td>
                <td>{d.status === 'active' && !pending.some((o) => o.type === 'deposit' && o.bank === d.id) && <Queue order={{ type: 'withdraw', firmId: '', depositId: d.id }} label="Zerwij (bez odsetek)" />}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}

function Decision({ decision, name }: { decision: CreditDecision; name: string }) {
  return (
    <dl className="trade-preview">
      <dt>{name}</dt><dd className={decision.approved ? 'up' : 'down'}>{decision.approved ? 'Zgoda' : 'Odmowa'}</dd>
      <dt>Oprocentowanie</dt><dd>{rateText(decision.rate)} (tygodniowo {percent(decision.rate / 52, 2)})</dd>
      <dt>Rata na tydzień (kapitał + odsetki)</dt><dd>{money(decision.weekly)}{decision.grace ? ` po ${decision.grace} tyg. samych odsetek` : ''}</dd>
      <dt>Najwyższa kwota</dt><dd>{money(decision.max)}</dd>
      <dt>Ocena ryzyka</dt><dd>{percent(decision.risk)}</dd>
      {decision.cover > 0 && <><dt>Pokrycie rat dochodami (po stresie)</dt><dd>{decision.cover.toFixed(2)}×</dd></>}
      <dt>Ostrożna wartość zastawu</dt><dd>{money(decision.collateralValue)}</dd>
    </dl>
  );
}

function Borrow() {
  const { game, rules, world } = useUi();
  const view = publicView(game);
  const firms = world.firms.filter((f) => game.firms[f.id].controller === 'player');
  const sites = (game.ventures ?? []).filter((v) => v.status === 'building' && actsFor(game, 'player', v.id));
  const [borrower, setBorrower] = useState('player');
  const own = borrower === 'player';
  const venture = sites.some((v) => v.id === borrower);
  const [firmPurpose, setFirmPurpose] = useState<LoanPurpose>('investment');
  const need = !own && !venture && rules.debt ? rescueNeed(rules, view, borrower) : undefined;
  const purpose: LoanPurpose = own ? 'shares' : venture ? 'venture' : firmPurpose === 'rescue' && !need?.total ? 'investment' : firmPurpose;
  const [amount, setAmount] = useState('30000');
  const [term, setTerm] = useState(104);
  const [pledges, setPledges] = useState<Record<string, string>>({});
  const [maxRate, setMaxRate] = useState('40');
  const holdings = world.firms
    .map((f) => ({ ...f, held: holding(game, f.id, 'player'), free: holding(game, f.id, 'player') - pledged(game, 'player', f.id) }))
    .filter((f) => f.free > 0 && f.id !== borrower);
  const collateral: Pledge[] = holdings.flatMap((f) => {
    const shares = Math.min(f.free, Math.floor(Number(pledges[f.id]) || 0));
    return shares > 0 ? [{ owner: 'player', firmId: f.id, shares }] : [];
  });
  const request: CreditRequest = { borrower, amount: dollars(amount), term, purpose, collateral };
  const firmId = collateral[0]?.firmId ?? (own ? '' : borrower);
  const reset = (id: string) => { setBorrower(id); setPledges({}); };
  return (
    <Panel title="Wniosek o kredyt" testId="borrow">
      <p className="muted">
        Kredyt spółki trafia na jej konto i jest jej długiem; Twój kredyt prywatny jest tylko Twój. Oprocentowanie jest roczne,
        płacone co tydzień jako 1/52 od niespłaconego kapitału; kapitał spłaca się w równych ratach.
      </p>
      <div className="columns">
        <div className="trade">
          <label>Dłużnik
            <select value={borrower} onChange={(e) => reset(e.target.value)} data-testid="borrower">
              <option value="player">Ty (prywatnie)</option>
              {firms.map((f) => <option key={f.id} value={f.id}>{f.name} (spółka)</option>)}
              {sites.map((v) => <option key={v.id} value={v.id}>{v.def.name} (budowa)</option>)}
            </select>
          </label>
          {!own && !venture && (
            <label>Cel
              <select value={purpose} onChange={(e) => setFirmPurpose(e.target.value as LoanPurpose)} data-testid="purpose">
                {(['investment', 'working', 'liquidity', ...(need?.total ? ['rescue' as const] : [])] as const).map((p) => <option key={p} value={p}>{PURPOSES[p]}</option>)}
              </select>
            </label>
          )}
          {need && need.total > 0 && <p className="gold" data-testid="rescue-need">Potrzeba ratunkowa: {need.items.map((i) => `${i.label} ${money(i.amount)}`).join(', ')} (razem {money(need.total)}).</p>}
          {(own || venture) && <p>Cel: {PURPOSES[purpose]}</p>}
          <label className="shares-input">Kwota ($)<input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="loan-amount" /></label>
          <label>Okres spłaty
            <select value={term} onChange={(e) => setTerm(Number(e.target.value))} data-testid="loan-term">{rules.finance!.loanTerms.map((t) => <option key={t} value={t}>{t} tygodni</option>)}</select>
          </label>
          <h3>Zabezpieczenie: Twoje udziały</h3>
          {holdings.length === 0 ? <p className="muted">Nie masz wolnych udziałów do zastawienia.</p> : (
            <div className="scroll"><table data-testid="collateral-picker">
              <thead><tr><th>Spółka</th><th>Wolne</th><th>Liczone jako</th><th>Zastaw</th></tr></thead>
              <tbody>{holdings.map((f) => (
                <tr key={f.id}>
                  <td>{f.name}</td><td className="num">{f.free}</td>
                  <td className="num">{percent(haircut(rules, view, f.id))} wyceny</td>
                  <td><input type="number" min={0} max={f.free} value={pledges[f.id] ?? ''} placeholder="0" onChange={(e) => setPledges({ ...pledges, [f.id]: e.target.value })} data-testid={`pledge-${f.id}`} />
                    <button type="button" className="link" onClick={() => setPledges({ ...pledges, [f.id]: String(f.free) })} data-testid={`pledge-all-${f.id}`}>wszystkie</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          <p className="muted">Zastawione udziały są nadal Twoje i dają dywidendy, ale nie sprzedasz ich do spłaty. Przy niewykonaniu kredytu przechodzą na pożyczkodawcę po {percent(rules.finance!.recovery)} wyceny.</p>
        </div>
        <div className="trade">
          {BANKS.map((bank) => {
            const decision = assessCredit(rules, view, request, bank);
            return (
              <div key={bank} data-testid={`decision-${bank}`}>
                <Decision decision={decision} name={BANK_NAMES[bank]} />
                {decision.reasons.length > 0 && <ul className="errors">{decision.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
                {decision.approved && <Queue order={{ type: 'borrow', firmId, lender: bank, ...request }} label={`Weź kredyt: ${BANK_NAMES[bank]}`} testId={`queue-borrow-${bank}`} primary />}
              </div>
            );
          })}
          <p className="muted">Decyzja zapada przy zakończeniu tygodnia według tych samych danych; pieniądze możesz wydać od następnego.</p>
          <h3>Albo wniosek do pożyczkodawców prywatnych</h3>
          <label className="shares-input">Najwyższe oprocentowanie (% rocznie)<input type="number" min={2} max={150} value={maxRate} onChange={(e) => setMaxRate(e.target.value)} data-testid="max-rate" /></label>
          <Queue order={{ type: 'apply', firmId, maxRate: (Number(maxRate) || 0) / 100, ...request }} label="Opublikuj wniosek" testId="queue-apply" />
        </div>
      </div>
    </Panel>
  );
}

export function ApplicationCard({ id }: { id: string }) {
  const { game, rules, pending } = useUi();
  const view = publicView(game);
  const a = game.finance!.applications.find((x) => x.id === id)!;
  const mine = a.by === 'player';
  const request: CreditRequest = { borrower: a.borrower, amount: a.amount, term: a.term, purpose: a.purpose, collateral: a.collateral };
  const analysis = assessCredit(rules, view, request, 'player');
  const [amount, setAmount] = useState(String(Math.round(a.amount / 100)));
  const [rate, setRate] = useState(String(Math.min(Math.round(a.maxRate * 100), Math.round(analysis.rate * 100) + 1)));
  const offers = game.finance!.offers.filter((o) => o.applicationId === a.id && o.status === 'offered');
  const firm = game.firms[a.borrower];
  const order: Order = { type: 'lend', firmId: firm ? a.borrower : a.collateral[0]?.firmId ?? '', applicationId: a.id, amount: dollars(amount), rate: (Number(rate) || 0) / 100 };
  return (
    <li className="event" data-testid="application">
      <div className="news-head">
        <span className="kind kind-fact">{PURPOSES[a.purpose]}</span>
        <strong>{partyLabel(a.borrower)} szuka {money(a.amount)} na {a.term} tyg.</strong>
        <span className="muted">do {rateText(a.maxRate)} · złożył: {a.by === 'board' ? 'zarząd spółki' : partyLabel(a.by)} w t{a.made}</span>
      </div>
      <p>
        Analiza publiczna: ryzyko {percent(analysis.risk)}, {analysis.cover > 0 ? `pokrycie rat ${analysis.cover.toFixed(2)}×, ` : ''}
        {a.collateral.length ? `zastaw ${a.collateral.map((p) => `${p.shares} ud. ${firmName(p.firmId)}`).join(', ')} (ostrożnie ${money(collateralValue(rules, view, a.collateral))})` : 'bez zastawu'};
        porównywalne oprocentowanie ok. {percent(analysis.rate, 1)}.
        {firm ? ` Zysk operacyjny ok. ${money(game.valuationHistory.at(-1)![a.borrower].normalizedEbitda)} tyg., gotówka ${money(game.accounts[a.borrower])}, dług ${money(debtOf(game, a.borrower))}.` : ''}
      </p>
      {analysis.reasons.length > 0 && <p className="gold">Zastrzeżenia ostrożnego pożyczkodawcy: {analysis.reasons.join('; ')}.</p>}
      {mine ? (
        offers.filter((o) => o.made < game.turn).length === 0 ? <p className="muted">Czekasz na oferty.</p> : (
          <ul className="plain">
            {offers.filter((o) => o.made < game.turn).map((o) => (
              <li key={o.id}>{partyLabel(o.lender)}: {money(o.amount)} na {rateText(o.rate)}{' '}
                <Queue order={{ type: 'accept-loan', firmId: a.collateral[0]?.firmId ?? (firm ? a.borrower : ''), offerId: o.id }} label="Przyjmij" testId="accept-loan" /></li>
            ))}
          </ul>
        )
      ) : a.made >= game.turn ? <p className="muted">Oferty przyjmuje od następnego tygodnia.</p>
        : offers.some((o) => o.lender === 'player') ? <p className="ok">Twoja oferta czeka na odpowiedź.</p>
          : !actsFor(game, 'player', a.borrower) && (
            <div className="quick">
              <label>Kwota ($)<input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="lend-amount" /></label>
              <label>Oprocentowanie (% rocznie)<input type="number" min={2} value={rate} onChange={(e) => setRate(e.target.value)} data-testid="lend-rate" /></label>
              <Queue order={order} label={pending.some((o) => o.type === 'lend' && o.applicationId === a.id) ? 'Zmień ofertę' : 'Złóż ofertę'} testId="queue-lend" />
            </div>
          )}
    </li>
  );
}

function LoanRows({ loans, lender }: { loans: Loan[]; lender?: boolean }) {
  const { game } = useUi();
  return (
    <div className="scroll"><table>
      <thead><tr><th>Nr</th><th>{lender ? 'Dłużnik' : 'Dłużnik · kredytodawca'}</th><th>Kapitał pozostały</th><th>Oprocentowanie</th><th>Najbliższa rata</th><th>Zaległe</th>{lender ? <th>Warte (po rezerwie)</th> : <th>Spłać</th>}<th>Termin</th><th>Status</th></tr></thead>
      <tbody>{loans.map((l) => (
        <tr key={l.id}>
          <td className="num">{l.id}</td>
          <td>{lender ? partyLabel(l.borrower) : `${partyLabel(l.borrower)} · ${partyLabel(l.lender)}`}</td>
          <td className="num">{money(l.outstanding)}<span className="muted block">z {money(l.principal)}</span></td>
          <td className="num">{percent(l.rate, 1)}</td>
          {l.status === 'defaulted'
            ? <td className="num down">{money(owed(l))}<span className="muted block">całość wymagalna, odsetki nie rosną</span></td>
            : <td className="num">{money(instalment(l, game.turn) + weeklyInterest(l.outstanding, l.rate))}<span className="muted block">{game.turn <= l.made + l.grace ? `same odsetki do t${l.made + l.grace}` : `w tym odsetki ${money(weeklyInterest(l.outstanding, l.rate))}`}</span></td>}
          <td className={`num ${l.accrued + l.overdue > 0 ? 'down' : ''}`}>{money(l.accrued + l.overdue)}</td>
          {lender ? <td className="num">{money(claimValue(l))}</td>
            : <td>{game.accounts[l.borrower] > 0
              ? <Queue order={{ type: 'repay', firmId: l.collateral[0]?.firmId ?? (game.firms[l.borrower] ? l.borrower : ''), loanId: l.id, amount: Math.min(owed(l), game.accounts[l.borrower]) }} label="Spłać ile się da" testId={`repay-${l.id}`} />
              : <span className="muted">brak gotówki</span>}</td>}
          <td className="num">t{l.maturity}</td>
          <td className={l.status === 'active' ? '' : 'down'}>{STATUS[l.status]}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

function PrivateMarket() {
  const { game } = useUi();
  const open = game.finance!.applications.filter((a) => a.status === 'open');
  const claims = claimsOf(game, 'player');
  const done = game.finance!.loans.filter((l) => l.lender === 'player' && !isOpen(l));
  return (
    <>
      <Panel title="Publiczne wnioski o finansowanie" testId="applications">
        <p className="muted">Wnioski składają inwestorzy i zarządy spółek, którym naprawdę brakuje gotówki. Oferta rezerwuje Twoje pieniądze na tydzień; dłużnik może ją odrzucić.</p>
        {open.length === 0 ? <p className="muted">Nikt teraz nie szuka finansowania.</p> : <ul className="events">{open.map((a) => <ApplicationCard key={`${a.id}-${game.turn}`} id={a.id} />)}</ul>}
      </Panel>
      <Panel title="Udzielone przez Ciebie pożyczki" testId="claims">
        {claims.length === 0 ? <p className="muted">Nie masz należności.</p> : <LoanRows loans={claims} lender />}
        {done.length > 0 && <p className="muted">Zakończone: {done.map((l) => `${partyLabel(l.borrower)} ${money(l.principal)} (${STATUS[l.status].toLowerCase()}, odsetki ${money(l.paidInterest)})`).join(' · ')}</p>}
      </Panel>
    </>
  );
}

function Debts() {
  const { game, rules, world } = useUi();
  const view = publicView(game);
  const own = loansOf(game, 'player');
  const company = world.firms.filter((f) => game.firms[f.id].controller === 'player').flatMap((f) => loansOf(game, f.id));
  const sites = (game.ventures ?? []).filter((v) => v.status === 'building' && actsFor(game, 'player', v.id)).flatMap((v) => loansOf(game, v.id));
  const wealth = investorWealth(game, 'player');
  const debt = debtOf(game, 'player');
  const service = weeklyService(game, 'player');
  const income = game.ledger.filter((t) => t.to === 'player' && t.turn >= game.turn - 4 && (t.reason === 'dividend' || (t.reason === 'interest'))).reduce((a, t) => a + t.amount, 0) / Math.min(4, Math.max(1, game.turn - 1));
  // Principal and interest of the coming quarter if everything is paid on time.
  const rows = own.filter((l) => l.status !== 'defaulted').map((l) => ({ ...l }));
  const inDefault = own.filter((l) => l.status === 'defaulted').reduce((a, l) => a + owed(l), 0);
  const schedule = Array.from({ length: 13 }, (_, i) => {
    const turn = game.turn + i;
    let principal = 0;
    let interest = 0;
    for (const l of rows) {
      const due = instalment(l, turn);
      interest += weeklyInterest(l.outstanding, l.rate);
      principal += due;
      l.outstanding -= due;
    }
    return { turn, principal, interest };
  });
  const pledges = game.finance!.loans.filter(isOpen).flatMap((l) => l.collateral.filter((p) => p.owner === 'player').map((p) => ({ ...p, loan: l })));
  return (
    <>
      <Panel title="Ryzyko Twojego zadłużenia" testId="risk-summary">
        <div className="stats">
          <Stat label="Dług prywatny" value={money(debt)} />
          <Stat label="Dług do majątku netto" value={scoreOf(wealth) > 0 ? percent(debt / scoreOf(wealth)) : 'majątek ujemny'} />
          <Stat label="Raty na tydzień" value={money(service)} />
          <Stat label="Dywidendy i odsetki (śr. 4 tyg.)" value={money(Math.round(income))} />
          <Stat label="Pokrycie rat dochodem" value={service ? `${(income / service).toFixed(2)}×` : '—'} hint="Poniżej 1 raty zjadają gotówkę lub wymagają sprzedaży udziałów" />
          <Stat label="Gotówka starczy na" value={service ? `${Math.floor(game.accounts.player / service)} tyg. rat` : '—'} />
        </div>
      </Panel>
      <Panel title="Moje zobowiązania" testId="liabilities">
        {own.length === 0 ? <p className="muted">Nie masz prywatnych kredytów.</p> : <LoanRows loans={own} />}
        {company.length + sites.length > 0 && <><h3>Długi spółek, którymi kierujesz (płacą je spółki)</h3><LoanRows loans={[...company, ...sites]} /></>}
      </Panel>
      <div className="columns">
        <Panel title="Harmonogram spłat: 13 tygodni (Twoje kredyty)" testId="schedule">
          {inDefault > 0 && <p className="down">Niewykonane kredyty: {money(inDefault)} wymagalne w całości, poza harmonogramem.</p>}
          {rows.length === 0 ? <p className="muted">Brak rat.</p> : (
            <div className="scroll"><table>
              <thead><tr><th>Tydzień</th><th>Kapitał</th><th>Odsetki</th><th>Razem</th></tr></thead>
              <tbody>{schedule.map((w) => <tr key={w.turn}><td>t{w.turn}</td><td className="num">{money(w.principal)}</td><td className="num">{money(w.interest)}</td><td className="num">{money(w.principal + w.interest)}</td></tr>)}</tbody>
            </table></div>
          )}
        </Panel>
        <Panel title="Zabezpieczenia" testId="collateral">
          {pledges.length === 0 ? <p className="muted">Nie masz zastawionych udziałów.</p> : (
            <div className="scroll"><table>
              <thead><tr><th>Udziały</th><th>Kredyt</th><th>Ostrożna wartość</th><th>Wobec długu</th></tr></thead>
              <tbody>{pledges.map((p) => {
                const value = collateralValue(rules, view, p.loan.collateral);
                return <tr key={`${p.loan.id}-${p.firmId}`}><td>{p.shares} ud. {firmName(p.firmId)}</td><td>{p.loan.id} · {partyLabel(p.loan.borrower)}</td><td className="num">{money(collateralValue(rules, view, [p]))}</td><td className={`num ${value < owed(p.loan) ? 'down' : ''}`}>{percent(value / Math.max(1, owed(p.loan)))}</td></tr>;
              })}</tbody>
            </table></div>
          )}
        </Panel>
      </div>
    </>
  );
}

export function Financing() {
  const { game } = useUi();
  const [tab, setTab] = useState<Tab>('banks');
  const waiting = game.finance!.offers.filter((o) => o.status === 'offered' && o.made < game.turn && game.finance!.applications.some((a) => a.id === o.applicationId && a.by === 'player')).length;
  return (
    <div className="screen" data-testid="financing">
      <div className="chips" role="group" aria-label="Dział finansowania">
        {TABS.map(([id, label]) => (
          <button type="button" key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} data-testid={`fin-${id}`}>{label}{id === 'market' && waiting > 0 ? ` (${waiting})` : ''}</button>
        ))}
      </div>
      {tab === 'banks' && <Banks />}
      {tab === 'borrow' && <Borrow key={game.turn} />}
      {tab === 'market' && <PrivateMarket />}
      {tab === 'debts' && <Debts />}
    </div>
  );
}
