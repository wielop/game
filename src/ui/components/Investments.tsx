/** Projects of a company: progress and control for the owner, analysis before starting. */
import { useMemo, useState } from 'react';
import { analyseProject } from '../../engine/corp/analysis';
import { estimateProject } from '../../engine/corp/board';
import { committedCapex, isOpen, nextInstalment, PROJECT_TYPES, quoteProject } from '../../engine/corp/projects';
import type { Profile } from '../../engine/corp/profile';
import { checkOrders } from '../../engine/orders';
import { type Order, type Project, type ProjectStatus, type ProjectType } from '../../engine/types';
import { publicView } from '../../engine/view';
import { useUi } from '../context';
import { SupplyProject, SupplyRisk } from './Orders';
import { money, percent, sectorName, signedMoney } from '../format';
import { withOrder } from '../useGame';

const STATUS: Record<ProjectStatus, string> = {
  planned: 'Planowany', active: 'W trakcie', paused: 'Wstrzymany', completed: 'Ukończony', cancelled: 'Anulowany',
};

function Running({ firmId, project, owner }: { firmId: string; project: Project; owner: boolean }) {
  const { game, rules, queue } = useUi();
  const [errors, setErrors] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const control = (action: 'pause' | 'resume' | 'cancel') =>
    setErrors(queue({ type: 'project-control', firmId, projectId: project.id, action }));
  return (
    <div className="event" data-testid="project">
      <div className="news-head">
        <span className={`kind ${project.status === 'paused' ? 'kind-warning' : 'kind-fact'}`}>{STATUS[project.status]}</span>
        <strong>{rules.corp!.projects[project.type].name}</strong>
        <span className="muted">od tygodnia {project.started} · {project.orderedBy === 'board' ? 'decyzja zarządu' : 'decyzja właściciela'}</span>
      </div>
      <progress max={project.weeks} value={project.progress} aria-label="Postęp prac" />
      <p>
        Wykonane {project.progress} z {project.weeks} tyg. · zapłacono {money(project.paid)} z {money(project.cost)} ·
        następna rata {money(nextInstalment(rules, project))} (gotówka spółki {money(game.accounts[firmId])}).
        {project.status === 'paused' && !project.held ? ' Brakuje gotówki ponad kapitał obrotowy.' : ''}
      </p>
      {owner && (
        <div className="quick">
          {project.held
            ? <button type="button" onClick={() => control('resume')} data-testid="resume-project">Wznów</button>
            : <button type="button" onClick={() => control('pause')} data-testid="pause-project">Wstrzymaj</button>}
          <button type="button" onClick={() => (confirm ? control('cancel') : setConfirm(true))} data-testid="cancel-project">
            {confirm ? `Tak, anuluj — stracisz ${money(project.paid)}` : 'Anuluj projekt'}
          </button>
        </div>
      )}
      {errors.length > 0 && <ul className="errors" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </div>
  );
}

const describe = (before: Profile, after: Profile, type: ProjectType): string[] => {
  const lines: string[] = [];
  if (after.units !== before.units) lines.push(`moce nominalne ${before.units} → ${after.units} jedn.`);
  if (after.wage !== before.wage) lines.push(`płaca na jednostkę ${money(before.wage)} → ${money(after.wage)}`);
  for (const s of Object.keys({ ...before.recipe, ...after.recipe })) {
    if (before.recipe[s] !== after.recipe[s]) lines.push(`${sectorName(s).toLowerCase()} na jednostkę ${(before.recipe[s] ?? 0) / 1000} → ${(after.recipe[s] ?? 0) / 1000}`);
  }
  if (after.fixedCost !== before.fixedCost) lines.push(`koszty stałe ${money(before.fixedCost)} → ${money(after.fixedCost)} / tydz.`);
  if (after.replacement !== before.replacement) lines.push(`wartość infrastruktury (i koszt konserwacji) +${percent(after.replacement / before.replacement - 1)}`);
  if (after.storageWeeks !== before.storageWeeks) lines.push(`magazyn ${before.storageWeeks} → ${after.storageWeeks} tyg.`);
  if (type === 'overhaul') lines.push('stan techniczny → 100%; w czasie prac moce −25%');
  return lines;
};

function Analysis({ firmId, type }: { firmId: string; type: ProjectType }) {
  const { game, rules, pending, queue } = useUi();
  const [errors, setErrors] = useState<string[] | null>(null);
  const analysis = useMemo(() => analyseProject(publicView(game), firmId, type), [game, firmId, type]);
  if ('reason' in analysis) return <p className="muted">{analysis.reason}</p>;
  const order: Order = { type: 'project', firmId, project: type };
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const owner = game.firms[firmId].controller === 'player';
  return (
    <div className="analysis" data-testid="analysis">
      <dl className="sheet">
        <dt>Koszt</dt><dd>{money(analysis.cost)}</dd>
        <dt>Czas prac</dt><dd>{analysis.weeks} tyg.</dd>
        {rules.investment ? (
          <>
            <dt>Płatności</dt><dd>przy odbiorze dostaw, ok. {money(Math.round(analysis.cost / Math.max(1, analysis.weeks - 1)))} tygodniowo; budżet z rezerwą {money(Math.round(analysis.cost * (1 + rules.investment.contingency)))}</dd>
            <dt>Gotówka spółki teraz</dt><dd>{money(analysis.cashNow)}</dd>
          </>
        ) : (
          <>
            <dt>Płatności</dt><dd>{money(analysis.payments[0].amount)} na start, potem raty; ostatnia w tyg. {analysis.payments.at(-1)!.week} ({money(analysis.payments.at(-1)!.amount)})</dd>
            <dt>Gotówka spółki teraz → po starcie</dt><dd>{money(analysis.cashNow)} → {money(analysis.cashAfterStart)}</dd>
          </>
        )}
      </dl>
      {rules.investment && <SupplyRisk firmId={firmId} type={type} cost={analysis.cost} />}
      <p><b>Zmiany po ukończeniu:</b> {describe(analysis.before, analysis.after, type).join('; ') || 'brak zmian parametrów'}.</p>
      <div className="scroll">
        <table>
          <thead><tr><th>Scenariusz</th><th>Zysk operacyjny / tydz.</th><th>Produkcja / tydz.</th><th>Zwrot kosztu</th></tr></thead>
          <tbody>
            {analysis.scenarios.map((s) => (
              <tr key={s.name}>
                <td>{s.name} <span className="muted">({s.note})</span></td>
                <td className={`num ${s.benefit > 0 ? 'up' : s.benefit < 0 ? 'down' : ''}`}>{signedMoney(s.benefit)}</td>
                <td className="num">{s.extraOutput >= 0 ? '+' : ''}{s.extraOutput.toFixed(1).replace('.', ',')}</td>
                <td className="num">{s.payback ? `ok. ${s.payback} tyg.` : 'nie zwraca się'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        Prognoza porównuje spółkę z ukończonym projektem i bez niego na tym samym modelu produkcji, przy dzisiejszych
        cenach i znanych zdarzeniach. Nie jest gwarancją. Ryzyka: spadek popytu, droższe surowce, awarie, brak gotówki na
        raty (projekt staje), ruchy konkurencji i import. {type === 'warehouse' ? 'Korzyść z magazynu widać tylko przy niedoborach dostaw.' : ''}
      </p>
      {owner && (
        <>
          {!check.ok && <ul className="errors">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          <button type="button" className="primary" disabled={!check.ok} onClick={() => setErrors(queue(order))} data-testid="start-project">
            Zleć projekt
          </button>
          {errors?.length === 0 && <p className="ok" role="status">Dodano do zleceń. {rules.investment ? 'Dostawy ruszą po tygodniu od zlecenia.' : 'Pierwsza rata po zakończeniu tygodnia.'}</p>}
        </>
      )}
    </div>
  );
}

export function Investments({ firmId }: { firmId: string }) {
  const { game, rules } = useUi();
  const [selected, setSelected] = useState<ProjectType | null>(null);
  const firm = game.firms[firmId];
  const view = publicView(game);
  const owner = firm.controller === 'player';
  const running = firm.corp!.projects.filter(isOpen);
  const finished = firm.corp!.projects.filter((p) => !isOpen(p)).reverse();
  return (
    <div className="investments" data-testid="investments">
      {running.map((p) => p.orders
        ? <SupplyProject key={p.id} firmId={firmId} project={p} owner={owner} />
        : <Running key={p.id} firmId={firmId} project={p} owner={owner} />)}
      {running.length === 0 && <p className="muted">Spółka nie prowadzi teraz żadnego projektu.</p>}
      {running.length > 0 && !rules.investment && <p className="muted">Do zapłaty w projektach: {money(committedCapex(firm))}. Nowy projekt można zlecić po zakończeniu obecnego.</p>}
      {running.length === 0 && (
        <div className="scroll">
          <table>
            <thead><tr><th>Projekt</th><th>Koszt</th><th>Czas</th><th title="Szybki szacunek z ostatnich 8 tygodni">Szac. zwrot</th><th /></tr></thead>
            <tbody>
              {PROJECT_TYPES.map((type) => {
                const quote = quoteProject(rules, firm, type);
                const estimate = estimateProject(rules, view, firmId, type);
                return (
                  <tr key={type}>
                    <td>{rules.corp!.projects[type].name}</td>
                    {'reason' in quote ? (
                      <td colSpan={4} className="muted">{quote.reason}</td>
                    ) : (
                      <>
                        <td className="num">{money(quote.cost)}</td>
                        <td className="num">{quote.weeks} tyg.</td>
                        <td className="num">{'payback' in estimate && estimate.payback ? `ok. ${estimate.payback} tyg.` : 'brak dziś'}</td>
                        <td><button type="button" aria-expanded={selected === type} onClick={() => setSelected(selected === type ? null : type)} data-testid={`analyse-${type}`}>{selected === type ? 'Zamknij' : 'Analiza'}</button></td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {selected && running.length === 0 && <Analysis key={`${firmId}-${selected}-${game.turn}`} firmId={firmId} type={selected} />}
      {finished.length > 0 && (
        <>
          <h3>Zakończone w ostatnim roku</h3>
          <ul className="plain">
            {finished.map((p) => <li key={p.id}><span className="muted">t{p.closed}</span> {rules.corp!.projects[p.type].name} — {STATUS[p.status].toLowerCase()}, wydane {money(p.paid)}</li>)}
          </ul>
        </>
      )}
    </div>
  );
}
