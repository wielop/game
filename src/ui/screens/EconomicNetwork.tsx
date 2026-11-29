/**
 * The economy as a map of sectors: who supplies whom. A sector opens into its
 * companies, so a large world stays readable.
 */
import { useMemo, useState } from 'react';
import { isFavourable, shockLabel } from '../../engine/domino/bulletins';
import { openSignals } from '../../engine/domino/outlook';
import { profile } from '../../engine/corp/profile';
import { holding } from '../../engine/exchange';
import { forecast } from '../../engine/forecast';
import { FULL_CONDITION } from '../../engine/maintenance';
import { isShortage, supplied } from '../../engine/intelligence';
import { toQty } from '../../engine/resources';
import { productionOrder } from '../../engine/world/graph';
import { publicView } from '../../engine/view';
import { Delta, FirmLink, Panel } from '../components/common';
import { useUi } from '../context';
import { capacityUnits, firmName, investorName, money, percent, SECTOR_COLORS, sectorName, signedPercent, units } from '../format';

const W = 132;
const H = 52;
const BUYERS: Record<string, string> = { households: 'Gospodarstwa', external: 'Rynek zewn.' };

type FlowFilter = 'all' | 'inputs' | 'outputs';

export function EconomicNetwork() {
  const { game, rules, selectedFirm, world } = useUi();
  const [selected, setSelected] = useState(() => world.firm(selectedFirm).sector);
  const [filter, setFilter] = useState<FlowFilter>('all');
  const view = publicView(game);
  const signals = view.events ? openSignals(view) : [];
  const harmful = (type: string) => type === 'failure' || !isFavourable(rules.dynamics!.shocks[type]);
  const eventsOf = (id: string) => view.events?.filter((e) => e.firmIds.includes(id) && harmful(e.type)) ?? [];
  const warningsOf = (id: string) => signals.filter((s) => s.signal.firmIds.includes(id) && harmful(s.signal.type));
  const [shockFirm, setShockFirm] = useState(view.events?.find((e) => e.type === 'failure')?.firmIds[0] ?? selectedFirm);
  const [loss, setLoss] = useState(60);
  const [duration, setDuration] = useState(3);
  const [simulated, setSimulated] = useState<{ firm: string; loss: number; duration: number; turn: number } | null>(null);
  const week = game.sectorReports.at(-1)?.energy.turn;
  const sectorOf = (id: string) => world.firms.find((f) => f.id === id)?.sector ?? id;

  // Columns follow the depth of the supply chain; end buyers come last.
  const layout = useMemo(() => {
    const depth: Record<string, number> = {};
    for (const s of productionOrder(rules)) {
      depth[s] = Math.max(-1, ...Object.keys(rules.sectors[s].recipe).map((i) => depth[i])) + 1;
    }
    const last = Math.max(...Object.values(depth)) + 1;
    depth.external = last;
    depth.households = last;
    const columns: string[][] = Array.from({ length: last + 1 }, () => []);
    for (const id of [...productionOrder(rules), 'external', 'households']) columns[depth[id]].push(id);
    const height = Math.max(...columns.map((c) => c.length)) * (H + 18) + 30;
    const width = columns.length * (W + 42);
    const position: Record<string, { x: number; y: number }> = {};
    columns.forEach((column, i) => {
      column.forEach((id, k) => {
        position[id] = { x: i * (W + 42) + 6, y: 20 + ((k + 0.5) * (height - 30)) / column.length - H / 2 };
      });
    });
    return { position, width, height };
  }, [rules]);

  const edges = useMemo(() => {
    const sums = new Map<string, { from: string; to: string; amount: number; qty: number }>();
    const add = (from: string, to: string, amount: number, qty: number) => {
      const key = `${from}>${to}`;
      const edge = sums.get(key) ?? { from, to, amount: 0, qty: 0 };
      sums.set(key, { ...edge, amount: edge.amount + amount, qty: edge.qty + qty });
    };
    if (week) {
      for (const t of game.ledger) {
        if (t.turn !== week || t.reason !== 'goods') continue;
        // Imports arrive from abroad.
        add(t.to === 'external' ? 'external' : sectorOf(t.to), sectorOf(t.from), t.amount, t.qty!);
      }
    } else {
      for (const s of world.sectorIds) {
        for (const input of Object.keys(rules.sectors[s].recipe)) add(input, s, 0, 0);
        for (const buyer of ['households', 'external'] as const) if (rules.finalDemand[buyer][s]) add(s, buyer, 0, 0);
      }
    }
    return [...sums.values()].filter((e) => !(e.from === 'external'));
  }, [game, rules, week, world]);
  const biggest = Math.max(1, ...edges.map((e) => e.amount));
  const shown = (e: { from: string; to: string }) =>
    (filter !== 'outputs' && e.to === selected) || (filter !== 'inputs' && e.from === selected);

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
      world.firms.map((f) => {
        const base = during(calm, f.id);
        return [f.id, { output: base > 0 ? during(shocked, f.id) / base - 1 : 0, value: shocked.firms[f.id].totalReturn - calm.firms[f.id].totalReturn }];
      }),
    );
    const sectors = world.sectorIds.map((s) => {
      const sum = (run: typeof calm) => run.sectors.slice(0, span).reduce((a, w) => a + w[s].delivered, 0);
      const peak = Math.max(...shocked.sectors.map((w) => w[s].nextPrice / rules.sectors[s].basePrice));
      return { sector: s, delivered: sum(calm) > 0 ? sum(shocked) / sum(calm) - 1 : 0, peak: peak - 1 };
    });
    return { horizon, firms, sectors };
  }, [simulated, game, rules]);


  const firms = world.firms.filter((f) => f.sector === selected);
  const suppliers = edges.filter((e) => e.to === selected);
  const customers = edges.filter((e) => e.from === selected);
  const name = (id: string) => BUYERS[id] ?? sectorName(id);

  const path = (e: { from: string; to: string }) => {
    const a = layout.position[e.from];
    const b = layout.position[e.to];
    const x1 = a.x + W;
    const x2 = b.x;
    const mid = (x1 + x2) / 2;
    return `M${x1},${a.y + H / 2} C${mid},${a.y + H / 2} ${mid},${b.y + H / 2} ${x2},${b.y + H / 2}`;
  };

  return (
    <div className="screen">
      <Panel
        title="Mapa gospodarcza"
        testId="map"
        aside={
          <div className="chips" role="group" aria-label="Przepływy wybranego sektora">
            {([['all', 'Wszystkie'], ['inputs', 'Dostawcy'], ['outputs', 'Odbiorcy']] as const).map(([id, label]) => (
              <button type="button" key={id} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>{label}</button>
            ))}
          </div>
        }
      >
        <p className="muted">{week ? `Rzeczywiste dostawy z tygodnia ${week}` : 'Możliwe powiązania przed pierwszym tygodniem'} · towar płynie w prawo · kliknij sektor</p>
        <div className="scroll">
          <svg className="network" viewBox={`0 0 ${layout.width} ${layout.height}`} style={{ minWidth: Math.min(900, layout.width) }} role="group" aria-label="Sieć zależności sektorów">
            {edges.map((e) => (
              <path key={`${e.from}-${e.to}`} d={path(e)} fill="none" stroke={SECTOR_COLORS[e.from]} strokeWidth={week ? 1 + (e.amount / biggest) * 7 : 1.5} opacity={shown(e) ? 0.9 : 0.07}>
                <title>{`${name(e.from)} → ${name(e.to)}${week ? `: ${units(e.qty)} jedn., ${money(e.amount)}` : ''}`}</title>
              </path>
            ))}
            {Object.entries(layout.position).map(([id, at]) => {
              const isSector = world.sectorIds.includes(id);
              const mine = world.firms.filter((f) => f.sector === id && game.firms[f.id].controller === 'player').length;
              const rivals = world.firms.filter((f) => f.sector === id && game.firms[f.id].controller && game.firms[f.id].controller !== 'player').length;
              const flow = isSector ? game.sectorReports.at(-1)?.[id] : undefined;
              const short = flow && isShortage(flow.desired, supplied(flow));
              const troubled = isSector && world.firms.some((f) => f.sector === id && eventsOf(f.id).length > 0);
              const warned = isSector && world.firms.some((f) => f.sector === id && warningsOf(f.id).length > 0);
              const status = !isSector ? 'popyt końcowy' : short ? `⚠ dostawy ${percent(supplied(flow!) / flow!.desired)}` : troubled ? '⚠ zdarzenie' : warned ? '! ostrzeżenie' : `cena ${percent(game.prices[id] / rules.sectors[id].basePrice)}`;
              return (
                <g
                  key={id}
                  className={`node ${id === selected ? 'selected' : ''} ${short || troubled ? 'trouble' : ''} ${warned ? 'warned' : ''}`}
                  transform={`translate(${at.x},${at.y})`}
                  tabIndex={isSector ? 0 : -1}
                  role={isSector ? 'button' : undefined}
                  aria-pressed={isSector ? id === selected : undefined}
                  aria-label={`${name(id)}: ${status}`}
                  data-testid={`sector-${id}`}
                  onClick={() => isSector && setSelected(id)}
                  onKeyDown={(e) => isSector && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setSelected(id))}
                >
                  <rect width={W} height={H} rx={6} />
                  <rect width={4} height={H} rx={2} className="stripe" fill={isSector ? SECTOR_COLORS[id] : '#64748b'} />
                  <text x={11} y={17} className="node-name">{name(id)}</text>
                  <text x={11} y={32} className="node-status">{status}</text>
                  <text x={11} y={45} className="node-status">{mine ? `★ twoje: ${mine}` : ''}{mine && rivals ? ' · ' : ''}{rivals ? `◆ rywali: ${rivals}` : ''}</text>
                </g>
              );
            })}
          </svg>
        </div>
      </Panel>

      <Panel title={`Sektor: ${sectorName(selected)}`} testId="node-details">
        <p className="muted">
          Kupuje od: {suppliers.length ? suppliers.map((e) => name(e.from)).join(', ') : 'nikogo'} · sprzedaje: {customers.length ? customers.map((e) => name(e.to)).join(', ') : 'nikomu'}
        </p>
        <div className="scroll">
          <table>
            <thead><tr><th>Spółka</th><th>Produkcja / moce</th><th>Stan</th><th>Kontrola</th><th>Twoje</th><th>Uwagi</th></tr></thead>
            <tbody>
              {firms.map((f) => {
                const firm = game.firms[f.id];
                const report = firm.reports.at(-1);
                const plant = profile(rules, firm);
                const mine = holding(game, f.id, 'player');
                const notes = [
                  ...eventsOf(f.id).map((e) => shockLabel(rules, e.type, e.firmIds)),
                  ...warningsOf(f.id).map((s) => s.item.title),
                  ...(report && report.capacity < toQty(plant.units) * 0.7 ? ['ograniczone moce'] : []),
                  ...(report && world.sectorIds.includes(report.limiting) ? [`brak: ${sectorName(report.limiting).toLowerCase()}`] : []),
                ];
                return (
                  <tr key={f.id} className={mine > 0 ? 'me' : ''}>
                    <td><FirmLink firmId={f.id} /></td>
                    <td className="num">{report ? `${units(report.output)} / ${capacityUnits(plant.units)}` : capacityUnits(plant.units)}</td>
                    <td className="num">{percent(firm.condition / FULL_CONDITION)}</td>
                    <td>{firm.controller ? investorName(firm.controller) : <span className="muted">rozproszona</span>}</td>
                    <td className="num">{mine || '—'}</td>
                    <td className={notes.length ? 'down' : 'muted'}>{notes.join(', ') || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

        <Panel title="Symulator wstrząsu: co, jeśli…" testId="simulator">
          <div className="sim-form">
            <label>Spółka
              <select value={shockFirm} onChange={(e) => setShockFirm(e.target.value)}>
                {world.firms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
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
                {Object.entries(projection.firms).sort(([, a], [, b]) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 12).map(([id, f]) => (
                  <li key={id}><FirmLink firmId={id} /> <Delta value={f.value} /></li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
    </div>
  );
}
