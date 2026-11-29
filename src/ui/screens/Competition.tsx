/** KONKURENCJA: every company of one sector side by side. */
import { useState } from 'react';
import { reliability } from '../../engine/competition';
import { profile } from '../../engine/corp/profile';
import { unitVariableCost } from '../../engine/production';
import type { SectorId } from '../../engine/types';
import { LineChart } from '../components/Charts';
import { FirmLink, Panel } from '../components/common';
import { useUi } from '../context';
import { capacityUnits, investorName, money, percent, PRICING_LABELS, SECTOR_COLORS, sectorName, signedPercent, units } from '../format';

export const RIVAL_COLORS = ['#338ced', '#d28e05', '#00a888', '#e24d8b'];

export function Competition() {
  const { game, rules, world, selectedFirm } = useUi();
  const [sector, setSector] = useState<SectorId>(() => world.firm(selectedFirm).sector);
  const firms = world.firms.filter((f) => f.sector === sector);
  const report = game.sectorReports.at(-1)?.[sector];
  const reference = game.prices[sector];
  const domestic = firms.reduce((a, f) => a + (game.firms[f.id].reports.at(-1)?.share ?? 0), 0);
  const weeks = Math.max(0, ...firms.map((f) => game.firms[f.id].reports.filter((r) => r.offer !== undefined).length));
  const history = (value: 'offer' | 'share') =>
    firms.map((f, i) => ({
      id: f.id,
      name: f.name,
      color: RIVAL_COLORS[i % RIVAL_COLORS.length],
      values: game.firms[f.id].reports.filter((r) => r.offer !== undefined).slice(-weeks).map((r) => r[value]!),
    }));
  const labels = game.firms[firms[0].id].reports.filter((r) => r.offer !== undefined).map((r) => `t${r.turn}`);

  return (
    <div className="screen">
      <Panel title={`Konkurencja: ${sectorName(sector)}`} testId="competition">
        <div className="chips" role="group" aria-label="Sektor">
          {world.sectorIds.map((s) => (
            <button type="button" key={s} className={s === sector ? 'on' : ''} onClick={() => setSector(s)} data-testid={`market-${s}`}>
              <i style={{ background: SECTOR_COLORS[s] }} />{sectorName(s)}
            </button>
          ))}
        </div>
        <p>
          Kurs referencyjny <b className="num">{money(reference)}</b>
          {report?.average ? <> · średnia cena sprzedaży <b className="num">{money(report.average)}</b></> : null}
          {report ? <> · udział importu <b className="num">{percent(Math.max(0, 1 - domestic), 1)}</b></> : null}
        </p>
        <div className="scroll">
          <table className="sector" data-testid="rivals-table">
            <thead>
              <tr>
                <th>Spółka</th><th>Cena</th><th title="Sprzedana ilość">Sprzedaż</th><th title="Udział w ilości sprzedanej na rynku krajowym">Udział w rynku</th>
                <th title="Popyt skierowany do spółki wobec mocy">Popyt / moce</th><th>Produkcja / moce</th><th title="Cena minus koszt zmienny">Marża / jedn.</th>
                <th>Zysk oper.</th><th title="Wykonanie planów i sprawność zakładu z 8 tygodni">Niezawodność</th><th>Właściciel</th>
              </tr>
            </thead>
            <tbody>
              {firms.map((f, i) => {
                const firm = game.firms[f.id];
                const now = firm.reports.at(-1);
                const before = firm.reports.at(-5);
                const plant = profile(rules, firm);
                const variable = unitVariableCost(rules, sector, game.prices, 1, plant);
                const price = firm.offer ?? reference;
                return (
                  <tr key={f.id} className={firm.controller === 'player' ? 'me' : ''}>
                    <td>
                      <span><i className="swatch" style={{ background: RIVAL_COLORS[i % 4] }} /><FirmLink firmId={f.id} /></span>
                      <span className="muted block">{PRICING_LABELS[firm.policy.pricing ?? 'auto']}</span>
                    </td>
                    <td className="num">{money(price)}<span className="muted block">{signedPercent(price / reference - 1)}</span></td>
                    <td className="num">{now ? units(now.sold) : '—'}</td>
                    <td className="num">
                      {now?.share !== undefined ? percent(now.share, 1) : '—'}
                      {now?.share !== undefined && before?.share !== undefined && (
                        <span className={`block ${now.share > before.share + 0.005 ? 'up' : now.share < before.share - 0.005 ? 'down' : 'muted'}`}>
                          {signedPercent(now.share - before.share)} / 4 tyg.
                        </span>
                      )}
                    </td>
                    <td className="num">{now?.requested !== undefined && now.capacity ? percent(now.requested / now.capacity) : '—'}</td>
                    <td className="num">{now && now.capacity ? percent(now.output / now.capacity) : '—'}</td>
                    <td className={`num ${price < variable ? 'down' : ''}`}>{money(price - variable)}</td>
                    <td className={`num ${now && now.ebitda < 0 ? 'down' : ''}`}>{now ? money(now.ebitda) : '—'}</td>
                    <td className="num">{percent(reliability(rules.competition!, firm.reports, plant.units))}</td>
                    <td>{firm.controller ? investorName(firm.controller) : <span className="muted">rozproszona</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted">Udział w rynku to udział w sprzedanych towarach, nie w akcjach spółki.</p>
        {(game.ventures ?? []).some((v) => v.def.sector === sector && (v.status === 'building' || v.status === 'raising')) && (
          <p className="alert alert-forecast" data-testid="entrants">
            Nowi producenci w drodze:{' '}
            {(game.ventures ?? [])
              .filter((v) => v.def.sector === sector && (v.status === 'building' || v.status === 'raising'))
              .map((v) => `${v.def.name} (${capacityUnits(v.def.capacity)} jedn., ${v.status === 'raising' ? 'zbiera kapitał' : `budowa ${v.project!.progress}/${v.project!.weeks} tyg.`})`)
              .join('; ')}.
          </p>
        )}
      </Panel>
      {weeks > 1 && (
        <div className="columns">
          <Panel title="Ceny ofertowe"><LineChart title="Cena za jednostkę" labels={labels} format={money} series={history('offer')} /></Panel>
          <Panel title="Udziały w rynku"><LineChart title="Udział w sprzedaży krajowej" labels={labels} format={(v) => percent(v)} series={history('share')} /></Panel>
        </div>
      )}
    </div>
  );
}
