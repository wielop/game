/** ROZWÓJ BIZNESU: found a company, join founding rounds, follow building sites. */
import { OfferingList } from '../components/Offerings';
import { useState } from 'react';
import type { VenturePlan, VentureSize } from '../../engine/config/ventures';
import { progressOf, recipeFor } from '../../engine/corp/supply';
import { supplierName } from '../../engine/corp/news';
import { checkOrders } from '../../engine/orders';
import { activeVentures, planVenture, ventureId } from '../../engine/ventures';
import type { MandateType, Order, SectorId, Venture } from '../../engine/types';
import { Panel, Stat } from '../components/common';
import { useUi } from '../context';
import { capacityUnits, investorName, MANDATE_LABELS, money, percent, sectorName, signedMoney } from '../format';
import { withOrder } from '../useGame';

function Founder() {
  const { game, rules, pending, queue, world } = useUi();
  const ventures = rules.ventures!;
  const [name, setName] = useState('');
  const [sector, setSector] = useState<SectorId>('food');
  const [size, setSize] = useState<VentureSize>('small');
  const [plan, setPlan] = useState<VenturePlan>('standard');
  const [shares, setShares] = useState('100');
  const [minimum, setMinimum] = useState(String(ventures.minShares));
  const [mandate, setMandate] = useState<MandateType>('growth');
  const [added, setAdded] = useState(false);
  const quote = planVenture(rules, game, sector, size, plan);
  const own = Number(shares) || 0;
  const order: Order = {
    type: 'found', name: name.trim(), sector, size, plan, shares: own,
    minShares: own === 100 ? 100 : Number(minimum) || 0, mandate,
    firmId: ventureId(game.turn, 'player', sector, name.trim(), size, plan),
  };
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const peers = world.firms.filter((f) => f.sector === sector);
  const planned = activeVentures(game).filter((v) => v.def.sector === sector);
  const payback = quote.weeklyEarnings > 0 ? Math.ceil((quote.capital - quote.working) / quote.weeklyEarnings) : undefined;
  const change = (next: () => void) => { next(); setAdded(false); };

  return (
    <div className="management" data-testid="founder">
      <label>Nazwa spółki
        <input type="text" maxLength={30} value={name} onChange={(e) => change(() => setName(e.target.value))} placeholder="np. Polna Spiżarnia" data-testid="found-name" />
      </label>
      <label>Sektor
        <select value={sector} onChange={(e) => change(() => setSector(e.target.value))} data-testid="found-sector">
          {world.sectorIds.map((s) => <option key={s} value={s}>{sectorName(s)} — cała spółka {money(planVenture(rules, game, s, size, plan).capital)}</option>)}
        </select>
      </label>
      <label>Wielkość
        <select value={size} onChange={(e) => change(() => setSize(e.target.value as VentureSize))} data-testid="found-size">
          {(Object.keys(ventures.sizes) as VentureSize[]).map((s) => <option key={s} value={s}>{ventures.sizes[s].label} — {percent(ventures.sizes[s].share)} mocy sektora, {ventures.sizes[s].weeks} tyg. budowy</option>)}
        </select>
      </label>
      <label>Technologia
        <select value={plan} onChange={(e) => change(() => setPlan(e.target.value as VenturePlan))} data-testid="found-plan">
          {(Object.keys(ventures.plans) as VenturePlan[]).map((p) => <option key={p} value={p}>{ventures.plans[p].label}</option>)}
        </select>
        <span className="muted">{ventures.plans[plan].description}</span>
      </label>
      <dl className="sheet" data-testid="found-preview">
        <dt>Moce produkcyjne</dt><dd>{capacityUnits(quote.def.capacity)} jedn. / tydz.</dd>
        <dt>Budowa (infrastruktura)</dt><dd>{money(quote.building)}</dd>
        <dt>Rezerwa na droższe dostawy</dt><dd>{money(quote.contingency)}</dd>
        <dt>Kapitał obrotowy na start</dt><dd>{money(quote.working)}</dd>
        <dt><b>Cały kapitał (100 udziałów po {money(quote.sharePrice)})</b></dt><dd><b>{money(quote.capital)}</b></dd>
        <dt>Dostawy</dt><dd>{Object.entries(recipeFor(rules, quote.def, 'expansion-m')).map(([s, v]) => `${supplierName(s)} ${percent(v! / 1000)}`).join(', ')}</dd>
        <dt>Konkurenci w sektorze</dt><dd>{peers.length} ({capacityUnits(peers.reduce((a, f) => a + f.capacity, 0))} jedn.){planned.length ? `, w budowie ${planned.length}` : ''}</dd>
        <dt>Wykorzystanie mocy sektora (8 tyg.)</dt><dd className={quote.utilisation < 0.8 ? 'down' : ''}>{percent(quote.utilisation)}</dd>
        <dt>Orientacyjny zysk operacyjny po rozruchu</dt><dd className={quote.weeklyEarnings > 0 ? 'up' : 'down'}>{signedMoney(quote.weeklyEarnings)} / tydz.</dd>
        <dt>Zwrot kapitału w budowę</dt><dd>{payback ? `ok. ${payback} tyg.` : 'przy dzisiejszych cenach nie zwraca się'}</dd>
      </dl>
      <p className="muted">
        Ryzyka: nowe moce nie tworzą popytu i konkurują ceną; dostawy mogą się opóźnić i zdrożeć; do startu produkcji
        spółka nie zarabia; porzucona budowa przepada poza niewydaną gotówką. Szacunek nie jest gwarancją.
      </p>
      <label className="shares-input">Twoje udziały (ze 100) — płacisz {money(own * quote.sharePrice)}
        <input type="number" min={ventures.founderShares} max={100} value={shares} onChange={(e) => change(() => setShares(e.target.value))} data-testid="found-shares" />
      </label>
      {own < 100 && (
        <label className="shares-input">Minimum sprzedanych udziałów, by ruszyć
          <input type="number" min={ventures.minShares} max={100} value={minimum} onChange={(e) => change(() => setMinimum(e.target.value))} data-testid="found-min" />
          <span className="muted">Resztę mogą w następnym tygodniu objąć rywale. Gdy się nie uda, pieniądze wracają.</span>
        </label>
      )}
      <label>Strategia zarządu
        <select value={mandate} onChange={(e) => change(() => setMandate(e.target.value as MandateType))}>
          {Object.entries(MANDATE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {name.trim().length > 0 && !check.ok && <ul className="errors" role="alert">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <button type="button" className="primary" disabled={!check.ok} onClick={() => setAdded(queue(order).length === 0)} data-testid="queue-found">
        Załóż spółkę
      </button>
      {added && <p className="ok" role="status">Dodano do zleceń. Przedsięwzięcie powstanie po zakończeniu tygodnia.</p>}
    </div>
  );
}

function Site({ venture }: { venture: Venture }) {
  const { game, pending, queue } = useUi();
  const [shares, setShares] = useState(String(Math.min(20, 100 - venture.founderShares)));
  const [errors, setErrors] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const mine = game.shares[venture.id]?.player ?? 0;
  const leads = venture.status === 'building' && (mine * 2 > venture.issued || (venture.founder === 'player' && !Object.values(game.shares[venture.id] ?? {}).some((n) => n * 2 > venture.issued)));
  const queued = pending.find((o) => o.firmId === venture.id);
  const act = (order: Order) => setErrors(queue(order));
  const project = venture.project;
  const progress = project ? progressOf(project) : undefined;
  return (
    <li className="event" data-testid={`venture-${venture.def.name}`}>
      <div className="news-head">
        <span className={`kind ${venture.status === 'abandoned' ? 'kind-warning' : 'kind-fact'}`}>
          {{ raising: 'Zbiera kapitał', building: project?.held ? 'Wstrzymana' : project?.delay ? 'Brak budżetu' : 'W budowie', launched: 'Działa', abandoned: 'Porzucona' }[venture.status]}
        </span>
        <strong>{venture.def.name}</strong>
        <span className="muted">{sectorName(venture.def.sector)} · {capacityUnits(venture.def.capacity)} jedn. · założyciel: {investorName(venture.founder)} · tydzień {venture.created}</span>
      </div>
      {venture.status === 'raising' && (
        <p>Założyciel obejmuje {venture.founderShares} udziałów; wolne {100 - venture.founderShares} po {money(venture.sharePrice)}, minimum łącznie {venture.minShares}.</p>
      )}
      {project && venture.status === 'building' && progress && (
        <p>
          Dostawy {percent(progress.goods)} · harmonogram {project.progress}/{project.weeks} tyg. · wydano {money(project.paid)} z {money(project.budget!)} ·
          gotówka spółki {money(game.accounts[venture.id])} · Twoje udziały {mine} z {venture.issued}
        </p>
      )}
      {venture.note && <p className="muted">{venture.note}</p>}
      {venture.status === 'raising' && venture.founder !== 'player' && venture.created < game.turn && (
        <div className="quick">
          <label>Obejmuję udziałów
            <input type="number" min={1} max={100 - venture.founderShares} value={shares} onChange={(e) => setShares(e.target.value)} data-testid="join-shares" />
          </label>
          <button type="button" onClick={() => act({ type: 'join', firmId: venture.id, shares: Number(shares) || 0 })} data-testid="queue-join">
            Dołącz za {money((Number(shares) || 0) * venture.sharePrice)}
          </button>
        </div>
      )}
      {leads && project && (
        <div className="quick">
          <button type="button" onClick={() => act({ type: 'venture', firmId: venture.id, action: project.held ? 'resume' : 'pause' })}>{project.held ? 'Wznów budowę' : 'Wstrzymaj budowę'}</button>
          {(project.delay === 'budget' || project.overrun) && (
            <button type="button" className="primary" onClick={() => act({ type: 'venture', firmId: venture.id, action: 'fund', shares: 15 })} data-testid="fund-venture">
              Dopłać 15 nowych udziałów ({money(15 * venture.sharePrice)})
            </button>
          )}
          <button type="button" onClick={() => (confirm ? act({ type: 'venture', firmId: venture.id, action: 'cancel' }) : setConfirm(true))}>
            {confirm ? `Tak, porzuć — przepadnie ${money(project.paid)}` : 'Porzuć budowę'}
          </button>
        </div>
      )}
      {queued && <p className="ok">Polecenie czeka na zakończenie tygodnia.</p>}
      {errors.length > 0 && <ul className="errors" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </li>
  );
}

export function Business() {
  const { game, rules, world, openFirm } = useUi();
  const all = [...(game.ventures ?? [])].reverse();
  const open = all.filter((v) => v.status === 'raising' || v.status === 'building');
  const done = all.filter((v) => v.status === 'launched' || v.status === 'abandoned').slice(0, 10);
  const companies = game.companies ?? [];
  return (
    <div className="screen">
      <Panel title="Rozwój biznesu" testId="business">
        <div className="stats">
          <Stat label="Spółek w gospodarce" value={world.firms.length} />
          <Stat label="Założonych w tej karierze" value={companies.length} />
          <Stat label="W budowie" value={open.filter((v) => v.status === 'building').length} />
          <Stat label="Zbiera kapitał" value={open.filter((v) => v.status === 'raising').length} />
        </div>
        <p className="muted">Limit techniczny tej wersji gry: {rules.ventures!.limits.companies} nowych spółek — to ograniczenie programu, nie gospodarki.</p>
      </Panel>
      <div className="columns">
        <Panel title="Załóż przedsiębiorstwo"><Founder key={game.turn} /></Panel>
        <div className="screen">
          <Panel title="Rundy założycielskie i budowy" testId="ventures">
            {open.length === 0 ? <p className="muted">Nikt teraz niczego nie buduje.</p> : <ul className="events">{open.map((v) => <Site key={v.id} venture={v} />)}</ul>}
          </Panel>
          <Panel title="Nowe emisje i debiuty giełdowe"><OfferingList /></Panel>
          <Panel title="Ostatnio uruchomione i porzucone">
            {done.length === 0 ? <p className="muted">Jeszcze nic.</p> : (
              <ul className="plain">
                {done.map((v) => (
                  <li key={v.id}>
                    <span className="muted">t{v.closed}</span>{' '}
                    {v.status === 'launched'
                      ? <><button type="button" className="link" onClick={() => openFirm(v.id)}>{v.def.name}</button> rozpoczęła działalność ({investorName(v.founder)})</>
                      : <>{v.def.name}: porzucona — {v.note}</>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
