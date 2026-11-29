/** Investment orders on screen: the supplies of a project, the risks before it and the order books. */
import { useState } from 'react';
import { EQUIPMENT, type Supplier } from '../../engine/config/investment';
import { supplierName } from '../../engine/corp/news';
import { committedCapex } from '../../engine/corp/projects';
import { backlog, forecastCost, progressOf, projectRecipe, referencePrice } from '../../engine/corp/supply';
import { QTY_SCALE, toUnits } from '../../engine/resources';
import type { FirmId, InvestmentOrder, Project, ProjectType } from '../../engine/types';
import { useUi } from '../context';
import { amount, money, percent, signedMoney, units } from '../format';
import { FirmLink, Panel } from './common';

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const ORDER_STATUS: Record<InvestmentOrder['status'], string> = {
  pending: 'Oczekuje', partial: 'Częściowo', filled: 'Zrealizowane', delayed: 'Opóźnione', cancelled: 'Anulowane',
};

const DELAY = {
  supply: 'brakuje dostaw',
  cash: 'spółce brakuje gotówki ponad kapitał obrotowy',
  budget: 'wyczerpany budżet — potrzebna zgoda na większy',
};

function Bar({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className="progress-row">
      <span>{label}</span>
      <progress max={1} value={Math.min(1, value)} aria-label={label} />
      <span className="num">{percent(Math.min(1, value))} <span className="muted">{note}</span></span>
    </div>
  );
}

export function SupplyProject({ firmId, project, owner }: { firmId: FirmId; project: Project; owner: boolean }) {
  const { game, rules, queue } = useUi();
  const [errors, setErrors] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const control = (action: 'pause' | 'resume' | 'cancel' | 'raise') =>
    setErrors(queue({ type: 'project-control', firmId, projectId: project.id, action }));
  const done = progressOf(project);
  const expected = forecastCost(rules, project, game.prices);
  const gap = expected - project.cost;
  const due = Math.max(...project.orders!.map((o) => o.due));
  return (
    <div className="event" data-testid="project">
      <div className="news-head">
        <span className={`kind ${project.delay || project.held ? 'kind-warning' : 'kind-fact'}`}>
          {project.held ? 'Wstrzymany' : project.status === 'planned' ? 'Planowany' : project.delay ? 'Opóźniony' : 'W trakcie'}
        </span>
        <strong>{rules.corp!.projects[project.type].name}</strong>
        <span className="muted">od tygodnia {project.started} · {project.orderedBy === 'board' ? 'decyzja zarządu' : 'decyzja właściciela'}</span>
      </div>
      <Bar label="Pieniądze" value={done.money} note={`zapłacono ${money(project.paid)} z ${money(project.budget!)}`} />
      <Bar label="Dostawy" value={done.goods} note="towary i usługi" />
      <Bar label="Harmonogram" value={done.time} note={`${project.progress} z ${project.weeks} tyg. · dostawy planowo do tyg. ${due}`} />
      {project.delay && <p className="down" data-testid="delay">Opóźnienie: {DELAY[project.delay]}.</p>}
      <dl className="sheet">
        <dt>Wycena na starcie</dt><dd>{money(project.cost)}</dd>
        <dt>Zatwierdzony budżet</dt><dd>{money(project.budget!)}</dd>
        <dt>Prognoza kosztu przy dzisiejszych cenach</dt><dd className={expected > project.budget! ? 'down' : ''}>{money(expected)} ({signedMoney(gap)} wobec wyceny)</dd>
        <dt>Jeszcze do zapłaty (rezerwacja)</dt><dd>{money(committedCapex(game.firms[firmId]))}</dd>
      </dl>
      <div className="scroll">
        <table data-testid="materials">
          <thead><tr><th>Dostawy</th><th>Potrzeba</th><th>Dostarczono</th><th>Brakuje</th><th>Z zagranicy</th><th>Wydano</th><th>Stan</th></tr></thead>
          <tbody>
            {project.orders!.map((o) => (
              <tr key={o.id}>
                <td>{cap(supplierName(o.supplier))}</td>
                <td className="num">{amount(o.required)}</td>
                <td className="num">{amount(o.delivered)}</td>
                <td className="num">{amount(Math.max(0, o.required - o.delivered))}</td>
                <td className="num">{o.supplier === EQUIPMENT ? 'całość' : o.imported ? amount(o.imported) : '—'}</td>
                <td className="num">{money(o.spent)}</td>
                <td className={o.status === 'delayed' ? 'down' : ''}>{ORDER_STATUS[o.status]}{o.delay === 'price' ? ' — cena za wysoka' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">Spółka płaci przy odbiorze. Ukończenie wymaga wszystkich dostaw i upływu czasu prac.</p>
      {owner && (
        <div className="quick">
          {project.held
            ? <button type="button" onClick={() => control('resume')} data-testid="resume-project">Wznów</button>
            : <button type="button" onClick={() => control('pause')} data-testid="pause-project">Wstrzymaj</button>}
          {(project.overrun || project.delay === 'budget') && (
            <button type="button" className="primary" onClick={() => control('raise')} data-testid="raise-budget">
              Zwiększ budżet o {money(Math.round(project.cost * rules.investment!.raiseStep))}
            </button>
          )}
          <button type="button" onClick={() => (confirm ? control('cancel') : setConfirm(true))} data-testid="cancel-project">
            {confirm ? `Tak, anuluj — wydane ${money(project.paid)} przepadnie (poza częścią materiałów)` : 'Anuluj projekt'}
          </button>
        </div>
      )}
      {errors.length > 0 && <ul className="errors" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </div>
  );
}

/** Spare weekly output of a supplier and the weeks its order book would take. */
function useBooks() {
  const { game, rules, world } = useUi();
  const books = backlog(rules, world.firms.map((f) => game.firms[f.id]));
  return (supplier: Supplier) => {
    const open = books[supplier]?.open ?? 0;
    const weekly = books[supplier]?.weekly ?? 0;
    const spare = supplier === EQUIPMENT
      ? rules.investment!.equipment.units * QTY_SCALE
      : world.firms.filter((f) => f.sector === supplier).reduce((a, f) => {
          const last = game.firms[f.id].reports.at(-1);
          return a + (last ? last.capacity - last.output : Math.floor((f.capacity * QTY_SCALE) / 10));
        }, 0);
    return { open, weekly, spare, projects: books[supplier]?.projects ?? 0 };
  };
}

export function SupplyRisk({ firmId, type, cost }: { firmId: FirmId; type: ProjectType; cost: number }) {
  const { game, rules } = useUi();
  const book = useBooks();
  const weeks = Math.max(1, rules.corp!.projects[type].weeks - 1);
  return (
    <div className="scroll">
      <table data-testid="supply-risk">
        <thead><tr><th>Dostawca</th><th>Wartość</th><th>Potrzeba / tydz.</th><th>Wolne moce / tydz.</th><th>W kolejce</th><th>Ryzyko opóźnienia</th></tr></thead>
        <tbody>
          {(Object.entries(projectRecipe(rules, firmId, type)) as [Supplier, number][]).filter(([, s]) => s > 0).map(([supplier, share]) => {
            const value = Math.round((cost * share) / 1000);
            const need = value / referencePrice(rules, supplier, game.prices) / weeks;
            const { open, weekly, spare } = book(supplier);
            const pressure = (need + toUnits(weekly)) / Math.max(0.1, toUnits(spare));
            return (
              <tr key={supplier}>
                <td>{cap(supplierName(supplier))}</td>
                <td className="num">{money(value)}</td>
                <td className="num">{need.toFixed(2).replace('.', ',')}</td>
                <td className="num">{units(spare)}</td>
                <td className="num">{units(open)}</td>
                <td className={pressure > 1 ? 'down' : pressure > 0.6 ? 'gold' : 'up'}>{pressure > 1 ? 'wysokie' : pressure > 0.6 ? 'średnie' : 'niskie'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Where a company's orders come from, and what investment projects ask of its sector. */
export function FirmDemand({ firmId }: { firmId: FirmId }) {
  const { game, world } = useUi();
  const book = useBooks();
  const sector = world.firm(firmId).sector;
  const week = game.turn - 1;
  const sales = { households: 0, external: 0, industry: 0, investment: 0 };
  const mine: { turn: number; buyer: string; qty: number; amount: number }[] = [];
  for (const t of game.ledger) {
    if (t.sector !== sector || !t.qty || t.to === 'external') continue;
    if (t.reason !== 'goods' && t.reason !== 'capex') continue;
    if (t.turn === week) {
      const kind = t.reason === 'capex' ? 'investment' : t.from === 'households' ? 'households' : t.from === 'external' ? 'external' : 'industry';
      sales[kind] += t.qty;
    }
    if (t.reason === 'capex' && t.to === firmId) mine.push({ turn: t.turn, buyer: t.from, qty: t.qty, amount: t.amount });
  }
  const total = sales.households + sales.external + sales.industry + sales.investment;
  const { open, weekly, projects } = book(sector);
  const rivals = world.firms.filter((f) => f.sector === sector);
  const share = (game.firms[firmId].reports.at(-1)?.capacity ?? 0) / Math.max(1, rivals.reduce((a, f) => a + (game.firms[f.id].reports.at(-1)?.capacity ?? 0), 0));
  const earnings = game.firms[firmId].reports;
  const mean = (rows: typeof earnings) => rows.reduce((a, r) => a + r.ebitda, 0) / Math.max(1, rows.length);
  return (
    <Panel title="Zamówienia i popyt" testId="demand">
      <dl className="sheet">
        <dt>Sprzedaż sektora w tyg. {week || '—'}</dt>
        <dd>{total ? `gospodarstwa ${percent(sales.households / total)} · przemysł ${percent(sales.industry / total)} · eksport ${percent(sales.external / total)} · inwestycje ${percent(sales.investment / total)}` : 'brak danych'}</dd>
        <dt>Otwarte zamówienia inwestycyjne sektora</dt>
        <dd data-testid="sector-backlog">{open ? `${units(open)} jedn. (ok. ${money(Math.round(toUnits(open) * game.prices[sector]))}) z ${projects} projektów; najbliższy tydzień ${units(weekly)} jedn.` : 'brak'}</dd>
        <dt>Szacowany udział tej spółki</dt>
        <dd>{open ? `ok. ${percent(share)} (wg mocy) — to prognoza, nie kontrakt` : '—'}</dd>
        <dt>Zysk operacyjny: 4 ostatnie tygodnie wobec 4 wcześniejszych</dt>
        <dd>{earnings.length >= 8 ? signedMoney(Math.round(mean(earnings.slice(-4)) - mean(earnings.slice(-8, -4)))) : 'za mało danych'}</dd>
      </dl>
      {mine.length > 0 && (
        <>
          <h3>Dostawy inwestycyjne tej spółki (ostatnie tygodnie)</h3>
          <div className="scroll">
            <table>
              <thead><tr><th>Tydzień</th><th>Odbiorca</th><th>Ilość</th><th>Przychód</th></tr></thead>
              <tbody>
                {mine.slice(-8).reverse().map((d, i) => (
                  <tr key={i}><td className="num">{d.turn}</td><td><FirmLink firmId={d.buyer} /></td><td className="num">{units(d.qty)}</td><td className="num">{money(d.amount)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}
