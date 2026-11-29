import { useMemo, useState } from 'react';
import type { Balance } from '../../engine/config/balance';
import { FIRMS, firmConfig } from '../../engine/config/world';
import { isFavourable, shockLabel } from '../../engine/domino/bulletins';
import { openSignals } from '../../engine/domino/outlook';
import { profile } from '../../engine/corp/profile';
import { capacityFactor, FULL_CONDITION } from '../../engine/maintenance';
import { holding } from '../../engine/exchange';
import { forecast } from '../../engine/forecast';
import { toQty } from '../../engine/resources';
import { SECTOR_IDS, type SectorId } from '../../engine/types';
import { publicView } from '../../engine/view';
import { Delta, FirmLink, Panel } from '../components/common';
import { useUi } from '../context';
import { firmName, investorName, money, percent, SECTOR_COLORS, sectorName, signedPercent, units } from '../format';

const W = 150;
const H = 46;
const COLUMNS = [80, 290, 510, 720, 925];
const POSITIONS: Record<string, [column: number, y: number]> = {
  nord: [0, 190], volta: [0, 330],
  titan: [1, 60], terra: [1, 130], global: [1, 360], meridian: [1, 430],
  atlas: [2, 60], nova: [2, 130], greenfield: [2, 360], agro: [2, 430],
  metro: [3, 120], horizon: [3, 190],
  external: [4, 90], households: [4, 390],
};
const BUYER_NAMES: Record<string, string> = { households: 'Gospodarstwa', external: 'Rynek zewn.' };

interface Edge {
  from: string;
  to: string;
  sector: SectorId;
  amount: number;
  qty: number;
}

/** Every sector that needs the product of `sector`, directly or indirectly. */
function downstream(sectors: Balance['sectors'], sector: SectorId): Map<SectorId, boolean> {
  const result = new Map<SectorId, boolean>();
  const queue: [SectorId, boolean][] = [[sector, true]];
  while (queue.length) {
    const [current, direct] = queue.shift()!;
    for (const s of SECTOR_IDS) {
      if (current in sectors[s].recipe && !result.has(s)) {
        result.set(s, direct);
        queue.push([s, false]);
      }
    }
  }
  return result;
}

export function EconomicNetwork() {
  const { game, rules, selectedFirm, openFirm } = useUi();
  const [selected, setSelected] = useState(selectedFirm);
  const risk = game.news.filter((n) => n.turn <= game.turn && (n.risk || n.outage)).at(-1);
  // Living economy: events in progress and open signals, from public information.
  const view = publicView(game);
  const signals = view.events ? openSignals(view) : [];
  const eventOf = (id: string) =>
    view.events?.find((e) => e.firmIds.includes(id) && (e.type === 'failure' || !isFavourable(rules.dynamics!.shocks[e.type])));
  const warnedAbout = (id: string) =>
    signals.find(
      (s) => s.signal.firmIds.includes(id) && (s.signal.type === 'failure' || !isFavourable(rules.dynamics!.shocks[s.signal.type])),
    );
  const [shockFirm, setShockFirm] = useState(
    risk?.risk?.firmId ?? risk?.outage?.firmId ?? view.events?.find((e) => e.type === 'failure')?.firmIds[0] ?? 'nord',
  );
  const [loss, setLoss] = useState(60);
  const [duration, setDuration] = useState(3);
  const [simulated, setSimulated] = useState<{ firm: string; loss: number; duration: number; turn: number } | null>(null);

  const week = game.sectorReports.at(-1)?.energy.turn;
  const edges: Edge[] = useMemo(() => {
    if (week) {
      return game.ledger
        .filter((t) => t.turn === week && t.reason === 'goods')
        .map((t) => ({ from: t.to, to: t.from, sector: t.sector!, amount: t.amount, qty: t.qty! }));
    }
    // Before the first week: possible links implied by the recipes.
    return FIRMS.flatMap((seller) => [
      ...FIRMS.filter((b) => seller.sector in rules.sectors[b.sector].recipe).map((b) => ({ from: seller.id, to: b.id, sector: seller.sector, amount: 0, qty: 0 })),
      ...(['households', 'external'] as const)
        .filter((b) => rules.finalDemand[b][seller.sector])
        .map((b) => ({ from: seller.id, to: b, sector: seller.sector, amount: 0, qty: 0 })),
    ]);
  }, [game, rules, week]);
  const biggest = Math.max(1, ...edges.map((e) => e.amount));

  const projection = useMemo(() => {
    if (!simulated || simulated.turn !== game.turn || game.status !== 'playing') return null;
    const view = publicView(game);
    const left = view.rules.turns === null ? Infinity : view.rules.turns - view.turn + 1;
    const horizon = Math.min(Math.max(simulated.duration + 2, 4), left);
    const calm = forecast(view, { horizon });
    const shocked = forecast(view, {
      horizon,
      shocks: [{ firmId: simulated.firm, capacityLoss: simulated.loss / 100, startIn: 0, duration: simulated.duration }],
    });
    const span = Math.min(simulated.duration, horizon);
    const during = (run: typeof calm, id: string) => run.firms[id].output.slice(0, span).reduce((a, b) => a + b, 0);
    const firms = Object.fromEntries(
      FIRMS.map((f) => {
        const base = during(calm, f.id);
        return [f.id, { output: base > 0 ? during(shocked, f.id) / base - 1 : 0, value: shocked.firms[f.id].totalReturn - calm.firms[f.id].totalReturn }];
      }),
    );
    const sectors = SECTOR_IDS.map((s) => {
      const sum = (run: typeof calm) => run.sectors.slice(0, span).reduce((a, w) => a + w[s].delivered, 0);
      const peak = Math.max(...shocked.sectors.map((w) => w[s].nextPrice / rules.sectors[s].basePrice));
      return { sector: s, delivered: sum(calm) > 0 ? sum(shocked) / sum(calm) - 1 : 0, peak: peak - 1 };
    });
    return { horizon, firms, sectors };
  }, [simulated, game, rules]);

  const isFirm = FIRMS.some((f) => f.id === selected);
  const suppliers = edges.filter((e) => e.to === selected);
  const customers = edges.filter((e) => e.from === selected);
  const dependents = isFirm ? downstream(rules.sectors, firmConfig(selected).sector) : new Map<SectorId, boolean>();
  const name = (id: string) => BUYER_NAMES[id] ?? firmName(id);

  const path = (e: Edge) => {
    const [fc, fy] = POSITIONS[e.from];
    const [tc, ty] = POSITIONS[e.to];
    const x1 = COLUMNS[fc] + W / 2;
    const x2 = COLUMNS[tc] - W / 2;
    const y1 = fy + H / 2;
    const y2 = ty + H / 2;
    const mid = (x1 + x2) / 2;
    return `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`;
  };

  return (
    <div className="screen">
      <Panel
        title="Mapa gospodarcza"
        testId="map"
        aside={<span className="muted">{week ? `Rzeczywiste dostawy z tygodnia ${week}` : 'Możliwe powiązania przed pierwszym tygodniem'} · towar płynie w prawo</span>}
      >
        <div className="scroll">
          <svg className="network" viewBox="0 0 1005 505" role="group" aria-label="Sieć zależności gospodarczych">
            {['Energia', 'Ruda i transport', 'Stal i żywność', 'Budownictwo', 'Odbiorcy końcowi'].map((label, i) => (
              <text key={label} x={COLUMNS[i]} y={22} textAnchor="middle" className="column-label">{label}</text>
            ))}
            {edges.map((e) => {
              const active = e.from === selected || e.to === selected;
              return (
                <path
                  key={`${e.from}-${e.to}`}
                  d={path(e)}
                  fill="none"
                  stroke={SECTOR_COLORS[e.sector]}
                  strokeWidth={week ? 1 + (e.amount / biggest) * 7 : 1.5}
                  opacity={active ? 0.9 : 0.09}
                >
                  <title>{`${name(e.from)} → ${name(e.to)}${week ? `: ${units(e.qty)} jedn., ${money(e.amount)}` : ''}`}</title>
                </path>
              );
            })}
            {Object.entries(POSITIONS).map(([id, [column, y]]) => {
              const firm = game.firms[id];
              const report = firm?.reports.at(-1);
              const hit = projection?.firms[id];
              const starved = report && (SECTOR_IDS as readonly string[]).includes(report.limiting);
              const usable = firm ? (capacityFactor(rules, firm.condition) / FULL_CONDITION) * (firm.policy.outputLimitPct / 100) : 1;
              // The factor of the week's start is at least today's, so a small margin avoids false alarms.
              const down = firm && report && report.capacity < toQty(profile(rules, firm).units) * usable * 0.97;
              const mine = firm ? holding(game, id, 'player') : 0;
              const related = id === selected || edges.some((e) => (e.from === selected && e.to === id) || (e.to === selected && e.from === id));
              const status = hit
                ? `prognoza: ${signedPercent(hit.output, 0)}`
                : !firm ? 'popyt końcowy'
                : eventOf(id) ? `⚠ ${shockLabel(rules, eventOf(id)!.type, [id]).startsWith('Awaria') ? 'awaria' : 'zdarzenie'}`
                : down ? '⚠ ograniczone moce'
                : starved ? `⚠ brak: ${sectorName(report.limiting as SectorId).toLowerCase()}`
                : warnedAbout(id) ? '! ostrzeżenie'
                : report ? `produkcja ${units(report.output)}/${units(report.capacity)}`
                : `moce ${profile(rules, firm).units}`;
              return (
                <g
                  key={id}
                  className={`node ${id === selected ? 'selected' : ''} ${(hit ? hit.output < -0.02 : down || starved || (firm && eventOf(id))) ? 'trouble' : ''} ${!hit && firm && warnedAbout(id) ? 'warned' : ''} ${hit && hit.output > 0.02 ? 'gain' : ''} ${related ? '' : 'dim'}`}
                  transform={`translate(${COLUMNS[column] - W / 2},${y})`}
                  tabIndex={0}
                  role="button"
                  aria-pressed={id === selected}
                  aria-label={`${name(id)}: ${status}`}
                  data-testid={`node-${id}`}
                  onClick={() => setSelected(id)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setSelected(id))}
                >
                  <rect width={W} height={H} rx={6} />
                  <rect width={4} height={H} rx={2} className="stripe" fill={firm ? SECTOR_COLORS[firmConfig(id).sector] : '#64748b'} />
                  <text x={12} y={19} className="node-name">{name(id)}{firm?.controller ? (firm.controller === 'player' ? ' ★' : ' ◆') : ''}</text>
                  <text x={12} y={35} className="node-status">{status}{mine ? ` · masz ${mine}` : ''}</text>
                </g>
              );
            })}
          </svg>
        </div>
        <p className="muted">Kliknij węzeł, aby zobaczyć jego powiązania. ★ Twoja kontrola, ◆ kontrola rywala. Grubość linii = wartość dostaw.</p>
      </Panel>

      <div className="columns">
        <Panel title={name(selected)} aside={isFirm ? <button type="button" className="link" onClick={() => openFirm(selected)}>Raport spółki →</button> : undefined} testId="node-details">
          <h3>Kupuje od</h3>
          {suppliers.length === 0 ? <p className="muted">Od nikogo.</p> : (
            <ul className="plain">{suppliers.map((e) => <li key={e.from}>{name(e.from)} <span className="muted">({sectorName(e.sector).toLowerCase()}{week ? `, ${units(e.qty)} jedn., ${money(e.amount)}` : ''})</span></li>)}</ul>
          )}
          <h3>Sprzedaje do</h3>
          {customers.length === 0 ? <p className="muted">Nikomu.</p> : (
            <ul className="plain">{customers.map((e) => <li key={e.to}>{name(e.to)} <span className="muted">{week ? `${units(e.qty)} jedn., ${money(e.amount)}` : ''}</span></li>)}</ul>
          )}
          {isFirm && (eventOf(selected) || warnedAbout(selected)) && (
            <>
              <h3>Zdarzenia i ostrzeżenia</h3>
              <ul className="plain">
                {view.events!.filter((e) => e.firmIds.includes(selected)).map((e) => (
                  <li key={e.shockId}>{shockLabel(rules, e.type, e.firmIds)} — od tygodnia {e.start}</li>
                ))}
                {signals.filter((s) => s.signal.firmIds.includes(selected)).map((s) => (
                  <li key={s.item.id}>{s.item.title} <span className="muted">(ok. {Math.round(s.signal.probability * 100)} na 100)</span></li>
                ))}
              </ul>
            </>
          )}
          {isFirm && (
            <>
              <h3>Właściciele</h3>
              <p>{Object.entries(game.shares[selected]).sort(([, a], [, b]) => b - a).map(([o, n]) => `${investorName(o)} ${n}`).join(' · ')}</p>
              <h3>Kto zależy od tej branży</h3>
              {dependents.size === 0 ? <p className="muted">Nikt w przemyśle — to koniec łańcucha.</p> : (
                <ul className="plain">
                  {FIRMS.filter((f) => dependents.has(f.sector)).map((f) => (
                    <li key={f.id}><FirmLink firmId={f.id} /> <span className="muted">{dependents.get(f.sector) ? 'bezpośrednio' : 'pośrednio'}</span></li>
                  ))}
                </ul>
              )}
              <p className="muted">Finansowanie między podmiotami pojawi się razem z kredytami.</p>
            </>
          )}
        </Panel>

        <Panel title="Symulator wstrząsu: co, jeśli…" testId="simulator">
          <div className="sim-form">
            <label>Spółka
              <select value={shockFirm} onChange={(e) => setShockFirm(e.target.value)}>
                {FIRMS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
            <label>Utrata mocy: {loss}%
              <input type="range" min={10} max={100} step={10} value={loss} onChange={(e) => setLoss(Number(e.target.value))} />
            </label>
            <label>Czas: {duration} tyg.
              <input type="range" min={1} max={8} value={duration} onChange={(e) => setDuration(Number(e.target.value))} />
            </label>
            <button type="button" className="primary" disabled={game.status !== 'playing'} onClick={() => setSimulated({ firm: shockFirm, loss, duration, turn: game.turn })} data-testid="simulate">
              Symuluj od tego tygodnia
            </button>
            {projection && <button type="button" onClick={() => setSimulated(null)}>Wyczyść</button>}
          </div>
          {!projection ? (
            <p className="muted">Model policzy łańcuch dostaw przy Twoim założeniu i pokaże różnicę wobec spokojnego przebiegu. Nie zużywa działań i nie wie, co się naprawdę wydarzy.</p>
          ) : (
            <div data-testid="projection">
              <p className="forecast-label"><span className="kind kind-forecast">Prognoza</span> {firmName(simulated!.firm)} traci {percent(simulated!.loss / 100)} mocy na {simulated!.duration} tyg. Bez wahań popytu i bez ruchów innych graczy.</p>
              <table>
                <thead><tr><th>Sektor</th><th>Dostawy w czasie wstrząsu</th><th>Szczyt ceny</th></tr></thead>
                <tbody>
                  {projection.sectors.map((s) => (
                    <tr key={s.sector}><td>{sectorName(s.sector)}</td><td className="num"><Delta value={s.delivered} /></td><td className="num">{signedPercent(s.peak, 0)}</td></tr>
                  ))}
                </tbody>
              </table>
              <h3>Wpływ na zwrot z udziałów w {projection.horizon} tyg.</h3>
              <ul className="plain impact">
                {Object.entries(projection.firms).sort(([, a], [, b]) => b.value - a.value).map(([id, f]) => (
                  <li key={id}><FirmLink firmId={id} /> <Delta value={f.value} /></li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
