/** GOSPODARKA: real activity, households, prices and the order books of investment. */
import { EQUIPMENT, type Supplier } from '../../engine/config/investment';
import { supplierName } from '../../engine/corp/news';
import { backlog, referencePrice } from '../../engine/corp/supply';
import { toUnits } from '../../engine/resources';
import type { EconomyWeek } from '../../engine/types';
import { LineChart } from '../components/Charts';
import { Delta, Panel, Stat } from '../components/common';
import { useUi } from '../context';
import { compact, money, percent, units } from '../format';

const COLORS = { consumption: '#338ced', exports: '#d28e05', investment: '#00a888', nominal: '#8a63d2', real: '#e24d8b' };

export function Economy() {
  const { game, rules, world } = useUi();
  const history = game.economy ?? [];
  const last = history.at(-1);
  if (!last) {
    return (
      <div className="screen">
        <Panel title="Gospodarka" testId="economy">
          <p className="muted">Dane pojawią się po pierwszym tygodniu.</p>
        </Panel>
      </div>
    );
  }
  const before = history.at(-5) ?? history[0];
  const change = (value: (w: EconomyWeek) => number) => (value(before) ? value(last) / value(before) - 1 : 0);
  const labels = history.map((w) => `t${w.turn}`);
  const series = (id: string, name: string, color: string, value: (w: EconomyWeek) => number) => ({ id, name, color, values: history.map(value) });
  const books = backlog(rules, world.firms.map((f) => game.firms[f.id]));
  const report = game.sectorReports.at(-1)!;
  const suppliers = [...world.sectorIds, EQUIPMENT].filter((s) => books[s as Supplier]) as Supplier[];
  const stat = (label: string, value: (w: EconomyWeek) => number, format: (v: number) => string, hint?: string) => (
    <div>
      <Stat label={label} value={format(value(last))} hint={hint} />
      <span className="muted"><Delta value={change(value)} /> / 4 tyg.</span>
    </div>
  );

  return (
    <div className="screen">
      <Panel title={`Gospodarka w tygodniu ${last.turn}`} testId="economy">
        <div className="stats">
          {stat('Realna konsumpcja', (w) => w.realConsumption, money, 'Zakupy gospodarstw w cenach bazowych')}
          {stat('Eksport (realnie)', (w) => w.realExports, money, 'W cenach bazowych')}
          {stat('Inwestycje krajowe (realnie)', (w) => w.realInvestment, money, 'Dostarczone przez krajowych producentów')}
          {stat('Wykorzystanie mocy', (w) => w.utilisation, (v) => percent(v))}
          {stat('Płace', (w) => w.wages, money)}
          {stat('Ceny koszyka', (w) => w.priceIndex, (v) => percent(v, 1), '100% = ceny bazowe; stałe udziały koszyka')}
        </div>
        <LineChart title="Popyt końcowy w cenach bazowych (tygodniowo)" labels={labels} format={compact}
          series={[
            series('c', 'Konsumpcja', COLORS.consumption, (w) => w.realConsumption),
            series('x', 'Eksport', COLORS.exports, (w) => w.realExports),
            series('i', 'Inwestycje krajowe', COLORS.investment, (w) => w.realInvestment),
          ]} />
        <p className="muted">To realna aktywność końcowa, nie PKB: nie obejmuje zapasów ani rozliczenia importu. Zakupy między firmami nie są doliczane.</p>
      </Panel>
      <div className="columns">
        <Panel title="Gospodarstwa domowe">
          <dl className="sheet">
            <dt>Dochód (wygładzone płace)</dt><dd>{money(last.income)}</dd>
            <dt>Dochód realny</dt><dd>{money(Math.round(last.income / last.priceIndex))}</dd>
            <dt>Wydatki</dt><dd>{money(last.spending)}</dd>
            <dt>Dobra podstawowe (realnie)</dt><dd>{money(last.realEssentials)} <Delta value={change((w) => w.realEssentials)} /></dd>
            <dt>Dobra uznaniowe (realnie)</dt><dd>{money(last.realConsumption - last.realEssentials)} <Delta value={change((w) => w.realConsumption - w.realEssentials)} /></dd>
            <dt>Oszczędności</dt><dd>{money(last.savings)}</dd>
          </dl>
          <LineChart title="Dochód nominalny i realny" labels={labels} format={compact}
            series={[
              series('n', 'Nominalny', COLORS.nominal, (w) => w.income),
              series('r', 'Realny', COLORS.real, (w) => w.income / w.priceIndex),
            ]} />
        </Panel>
        <Panel title="Obieg pieniądza w tygodniu">
          <dl className="sheet">
            <dt>Inwestycje: zapłacone w kraju</dt><dd>{money(last.flows.capexDomestic)}</dd>
            <dt>Inwestycje: zapłacone za granicę</dt><dd>{money(last.flows.capexForeign)}</dd>
            <dt>Eksport (wpływy)</dt><dd>{money(last.flows.exports)}</dd>
            <dt>Import surowców</dt><dd>{money(last.flows.imports)}</dd>
            <dt>Dywidendy</dt><dd>{money(last.flows.dividends)}</dd>
            <dt>Nadwyżki funduszu i gospodarstw wracające za granicę</dt><dd>{money(last.flows.levyFund + last.flows.levyHouseholds)}</dd>
            <dt>Danina inwestorów i spółek</dt><dd>{money(last.flows.levyInvestors + last.flows.levyFirms)}</dd>
          </dl>
          <LineChart title="Wykorzystanie mocy" labels={labels} format={(v) => percent(v)} series={[series('u', 'Wykorzystanie', COLORS.consumption, (w) => w.utilisation)]} />
        </Panel>
      </div>
      <Panel title="Portfele zamówień inwestycyjnych" testId="backlog">
        <p>Projekty w toku: <b className="num">{last.projects}</b> · otwarte zamówienia: <b className="num">{money(last.backlog)}</b></p>
        {suppliers.length === 0 ? <p className="muted">Nikt teraz niczego nie zamawia.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th>Dostawca</th><th>Otwarte zamówienia</th><th>Wartość dziś</th><th>Projektów</th><th>Zamówione w tyg.</th><th>Dostarczone</th><th>Wolne moce</th></tr></thead>
              <tbody>
                {suppliers.map((s) => {
                  const b = books[s]!;
                  const flow = s === EQUIPMENT ? undefined : report[s].invest;
                  const spare = s === EQUIPMENT ? undefined : world.firms.filter((f) => f.sector === s).reduce((a, f) => {
                    const r = game.firms[f.id].reports.at(-1);
                    return a + (r ? r.capacity - r.output : 0);
                  }, 0);
                  const name = supplierName(s);
                  return (
                    <tr key={s}>
                      <td>{name.charAt(0).toUpperCase() + name.slice(1)}</td>
                      <td className="num">{units(b.open)} jedn.</td>
                      <td className="num">{money(Math.round(toUnits(b.open) * referencePrice(rules, s, game.prices)))}</td>
                      <td className="num">{b.projects}</td>
                      <td className="num">{flow ? units(flow.desired) : '—'}</td>
                      <td className="num">{flow ? `${units(flow.delivered)}${flow.imported ? ` + import ${units(flow.imported)}` : ''}` : '—'}</td>
                      <td className="num">{spare === undefined ? 'zagranica' : units(spare)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
