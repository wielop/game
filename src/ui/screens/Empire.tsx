/** "My empire": the companies the player controls, what needs a decision and their management. */
import { sharesOf } from '../../engine/shares';
import { Fragment, useState } from 'react';
import { bookEquity } from '../../engine/companies';

import { profile } from '../../engine/corp/profile';
import { committedCapex, openProject } from '../../engine/corp/projects';
import { progressOf } from '../../engine/corp/supply';
import { holding } from '../../engine/exchange';
import { FULL_CONDITION } from '../../engine/maintenance';
import { FirmLink, Panel, SectorTag, Stat } from '../components/common';
import { Investments } from '../components/Investments';
import { Management } from '../components/Management';
import { CompanyDebt } from '../components/CreditResult';
import { EmpireContracts } from '../components/ContractViews';
import { useUi } from '../context';
import { capacityUnits, money, percent, sectorName, units } from '../format';

export function Empire() {
  const { game, rules, open, world } = useUi();
  const controlled = world.firms.filter((f) => game.firms[f.id].controller === 'player');
  const [selected, setSelected] = useState<string | null>(controlled[0]?.id ?? null);
  const values = game.valuationHistory.at(-1)!;

  // Companies still being built in which the player holds shares.
  const sites = (game.ventures ?? []).filter((v) => (v.status === 'building' && (game.shares[v.id]?.player ?? 0) > 0) || (v.status === 'raising' && v.founder === 'player'));
  const building = sites.length > 0 && (
    <div data-testid="empire-building">
      <h3>Spółki w budowie</h3>
      <ul className="plain">
        {sites.map((v) => (
          <li key={v.id}>
            <b>{v.def.name}</b> — {v.status === 'raising' ? 'zbiera kapitał' : `budowa ${v.project!.progress}/${v.project!.weeks} tyg.${v.project!.delay ? ', brakuje budżetu' : ''}`} ·
            Twoje udziały {v.status === 'raising' ? v.founderShares : game.shares[v.id].player} z {v.status === 'raising' ? 100 : v.issued}{' '}
            <button type="button" className="link" onClick={() => open('business')}>szczegóły →</button>
          </li>
        ))}
      </ul>
    </div>
  );

  if (controlled.length === 0) {
    const closest = world.firms.map((f) => ({ ...f, mine: holding(game, f.id, 'player') })).filter((f) => f.mine > 0).sort((a, b) => b.mine - a.mine);
    return (
      <div className="screen">
        <Panel title="Moje imperium" testId="empire">
          {building}
          <p>Nie kontrolujesz jeszcze żadnej {rules.ventures ? 'działającej ' : ''}spółki.</p>
          <p className="muted">
            Kontrolę daje ponad połowa udziałów spółki. Zdobędziesz je, kupując na aukcji
            (fundusz sprzedaje do 30 udziałów spółki tygodniowo), składając ofertę pakietową inwestorowi albo funduszowi.
            Wtedy zdecydujesz o dywidendach, produkcji, konserwacji, zapasach i inwestycjach.
          </p>
          {closest.length > 0 && <p>Najbliżej kontroli: {closest.slice(0, 3).map((f) => `${f.name} (${f.mine})`).join(', ')}.</p>}
          <button type="button" className="primary" onClick={() => open('market')}>Przejdź na rynek</button>
        </Panel>
      </div>
    );
  }

  const week = game.turn - 1;
  const rows = controlled.map((f) => {
    const firm = game.firms[f.id];
    const report = firm.reports.at(-1);
    const plant = profile(rules, firm);
    const project = openProject(firm);
    const mine = holding(game, f.id, 'player');
    const dividends = game.ledger.filter((t) => t.turn === week && t.reason === 'dividend' && t.to === 'player' && t.firmId === f.id).reduce((a, t) => a + t.amount, 0);
    const alerts = [
      firm.arrears > 0 && 'zaległości płatnicze',
      (firm.repairDue ?? 0) > 0 && 'spłaca naprawę po awarii',
      project?.status === 'paused' && (project.held ? 'projekt wstrzymany przez Ciebie' : project.delay === 'budget' ? 'projekt czeka na większy budżet' : 'projekt stoi: brak gotówki'),
      project?.delay === 'supply' && 'inwestycja opóźniona: brak dostaw',
      project?.overrun && project.delay !== 'budget' && 'inwestycja przekroczy budżet',
      firm.condition < 0.85 * FULL_CONDITION && 'zużyta infrastruktura',
      report && report.limiting in rules.sectors &&
        `brak: ${sectorName(report.limiting).toLowerCase()} (produkcja ${percent(1 - report.output / Math.max(1, report.planned))} poniżej planu)`,
      report && report.capacity > 0 && report.output / report.capacity < 0.6 && 'niewykorzystane moce',
    ].filter(Boolean) as string[];
    return { ...f, firm, report, plant, project, mine, dividends, alerts };
  });
  const companies = rows.reduce((a, r) => a + values[r.id].equity, 0);
  const mineValue = rows.reduce((a, r) => a + r.mine * values[r.id].price, 0);
  const active = selected && controlled.some((f) => f.id === selected) ? selected : controlled[0].id;

  return (
    <div className="screen">
      <Panel title="Moje imperium" testId="empire">
        {building}
        <div className="stats">
          <Stat label="Kontrolowane spółki" value={controlled.length} />
          <Stat label="Wartość tych spółek (całość)" value={money(companies)} hint="Wycena 100% udziałów — należy też do pozostałych udziałowców" />
          <Stat label="Wartość Twoich udziałów w nich" value={money(mineValue)} testId="empire-mine" />
          <Stat label="Dywidendy dla Ciebie w tyg." value={money(rows.reduce((a, r) => a + r.dividends, 0))} />
          <Stat label={rules.investment ? 'Inwestycje: jeszcze do zapłaty' : 'Raty inwestycji do zapłaty'} value={money(rows.reduce((a, r) => a + committedCapex(r.firm), 0))} hint="Płacą je spółki ze swojej gotówki" />
        </div>
        <p className="muted">Gotówka i majątek spółek nie są Twoim majątkiem: do rankingu liczą się Twoje udziały i Twoja gotówka.</p>
        <div className="scroll">
          <table>
            <thead>
              <tr><th>Spółka</th><th>Udział</th><th>Gotówka spółki</th><th>Zysk oper.</th><th>Produkcja / moce</th>{rules.competition && <th>Cena · rynek</th>}<th>Stan</th><th>Projekt</th><th>Pilne</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.id}>
                  <tr className={active === r.id ? 'me' : ''}>
                    <td><div className="firm-cell">
                      <FirmLink firmId={r.id} /><SectorTag sector={r.sector} />
                      {rules.ventures && (
                        <span className="muted">
                          {r.firm.listed === false ? 'prywatna' : 'giełdowa'} · {Object.values(r.firm.policy.manual ?? {}).some(Boolean) ? 'zarząd częściowy' : 'zarząd pełny'}
                        </span>
                      )}
                    </div></td>
                    <td className="num">{percent(r.mine / sharesOf(rules, r.firm))}<span className="muted block">{r.mine} z {sharesOf(rules, r.firm)}</span></td>
                    <td className="num">{money(game.accounts[r.id])}<span className="muted block">kapitał {money(bookEquity(r.firm, game.accounts[r.id]))}</span></td>
                    <td className="num">{r.report ? money(r.report.ebitda) : '—'}</td>
                    <td className="num">{r.report ? `${units(r.report.output)} / ${capacityUnits(r.plant.units)}` : capacityUnits(r.plant.units)}</td>
                    {rules.competition && (
                      <td className="num">{money(r.firm.offer ?? game.prices[r.sector])}<span className="muted block">{r.report?.share !== undefined ? `udział ${percent(r.report.share, 1)}` : '—'}</span></td>
                    )}
                    <td className="num">{percent(r.firm.condition / FULL_CONDITION)}</td>
                    <td>{r.project ? <>{rules.corp!.projects[r.project.type].name}<span className="muted block">{r.project.orders
                      ? `dostawy ${percent(progressOf(r.project).goods)} · czas ${r.project.progress}/${r.project.weeks} · koszt ${money(r.project.paid)}`
                      : `${r.project.progress}/${r.project.weeks} tyg. · zostało ${money(r.project.cost - r.project.paid)}`}</span></> : '—'}</td>
                    <td className={r.alerts.length ? 'down' : 'muted'}>{r.alerts.join(', ') || 'nic'}</td>
                    <td><button type="button" onClick={() => setSelected(r.id)} aria-pressed={active === r.id} data-testid={`manage-${r.id}`}>Zarządzaj</button></td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <EmpireContracts />
      {rules.finance && <CompanyDebt firms={controlled.map((f) => f.id)} />}
      <div className="screen" data-testid="command-center">
        <Panel title={`Polityka: ${rows.find((r) => r.id === active)!.name}`}>
          <Management key={`${active}-${game.turn}`} firmId={active} />
        </Panel>
        <Panel title="Inwestycje">
          <Investments key={active} firmId={active} />
        </Panel>
      </div>
    </div>
  );
}
