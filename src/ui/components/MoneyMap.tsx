/** ECO-13B: where the money is, what crosses the border and what the savings fund owns. */
import { Fragment } from 'react';
import { institutionName, INSTITUTIONS } from '../../engine/institutions';
import { sharesOf } from '../../engine/shares';
import type { EconomyWeek } from '../../engine/types';
import { useUi } from '../context';
import { compact, money, percent } from '../format';
import { LineChart } from './Charts';
import { Panel } from './common';

export function MoneyMap() {
  const { game, rules, world } = useUi();
  const history = game.economy!;
  const month = history.slice(-4);
  const sum = (value: (w: EconomyWeek) => number) => month.reduce((a, w) => a + value(w), 0);
  const accounts = game.accounts;
  const values = game.valuationHistory.at(-1)!;
  const groups: [string, number][] = [
    ['Gospodarstwa domowe', accounts.households],
    ['Spółki', world.firmIds.reduce((a, id) => a + accounts[id], 0)],
    ['Inwestorzy', world.investorIds.reduce((a, id) => a + accounts[id], 0)],
    ['Fundusz oszczędnościowy', accounts.savingsFund],
    ['Animator rynku', accounts.marketFund],
    ['Zagranica', accounts.external],
    ['Zablokowane na oferty', accounts.escrow ?? 0],
    ['Instytucje jeszcze nieaktywne', accounts.government + accounts.unionBank + accounts.sterlingCapital],
  ];
  const total = groups.reduce((a, [, v]) => a + v, 0);
  const incoming: [string, number][] = [
    ['Import towarów przez spółki', sum((w) => w.flows.imports)],
    ['Sprzęt i inwestycje z zagranicy', sum((w) => w.flows.capexForeign)],
    ['Usługi zagraniczne (koszty stałe, konserwacja)', sum((w) => w.flows.foreignServices ?? 0)],
    ['Zakupy gospodarstw za granicą', sum((w) => w.flows.consumerImports ?? 0)],
    ['Dywidendy i kapitał dla właścicieli zagranicznych', sum((w) => w.flows.foreignDividends ?? 0)],
    ['Sprzedaż ich udziałów krajowym nabywcom', sum((w) => w.flows.foreignSales ?? 0)],
  ];
  if (rules.circulation.enabled) incoming.push(['Danina od gotówki inwestorów', sum((w) => w.flows.levyInvestors)]);
  const outgoing: [string, number][] = [
    ['Eksport', sum((w) => w.flows.exports)],
    ['Zakupy udziałów przez zagranicę', sum((w) => w.flows.foreignPurchases ?? 0)],
  ];
  const inTotal = incoming.reduce((a, [, v]) => a + v, 0);
  const outTotal = outgoing.reduce((a, [, v]) => a + v, 0);
  const owned = (holder: string) =>
    world.firmIds.reduce(
      (a, id) => {
        const shares = game.shares[id][holder] ?? 0;
        return { value: a.value + shares * values[id].price, part: a.part + shares / sharesOf(rules, game.firms[id]) / world.firmIds.length };
      },
      { value: 0, part: 0 },
    );
  const fund = game.institutions!.savingsFund;
  const held = owned('savingsFund');
  const labels = history.map((w) => `t${w.turn}`);

  return (
    <>
      <div className="columns">
        <Panel title="Gdzie są pieniądze" testId="balances">
          <div className="scroll"><table>
            <thead><tr><th>Grupa</th><th>Gotówka</th><th>Udział</th></tr></thead>
            <tbody>
              {groups.map(([name, v]) => <tr key={name}><td>{name}</td><td className="num">{money(v)}</td><td className="num">{percent(v / total, 1)}</td></tr>)}
            </tbody>
          </table></div>
          <p className="muted">Suma pieniędzy jest stała: {money(total)}. Pieniądze nie powstają i nie znikają; każdy ich ruch jest zapisany w księdze.</p>
          <LineChart title="Gotówka głównych grup" labels={labels} format={compact}
            series={[
              { id: 'h', name: 'Gospodarstwa', color: '#338ced', values: history.map((w) => w.cash.households) },
              { id: 'f', name: 'Spółki', color: '#00a888', values: history.map((w) => w.cash.firms) },
              { id: 'i', name: 'Inwestorzy', color: '#e76624', values: history.map((w) => w.cash.investors) },
              { id: 'x', name: 'Zagranica', color: '#d28e05', values: history.map((w) => w.cash.external) },
            ]} />
        </Panel>
        <Panel title="Wymiana z zagranicą (4 tygodnie)" testId="foreign">
          <dl className="sheet">
            {incoming.map(([name, v]) => <Fragment key={name}><dt>{name}</dt><dd>{money(v)}</dd></Fragment>)}
            <dt className="strong">Pieniądze płynące za granicę</dt><dd className="strong">{money(inTotal)}</dd>
            {outgoing.map(([name, v]) => <Fragment key={name}><dt>{name}</dt><dd>{money(v)}</dd></Fragment>)}
            <dt className="strong">Pieniądze płynące do kraju</dt><dd className="strong">{money(outTotal)}</dd>
            <dt className="strong">Saldo kraju</dt><dd className={`strong ${outTotal >= inTotal ? 'up' : 'down'}`}>{money(outTotal - inTotal)}</dd>
          </dl>
          <p className="muted">Zagranica zamawia eksport z tego, co tu zarabia, i z części swoich rezerw: dziś ma {money(accounts.external)}.</p>
          <LineChart title="Eksport i pieniądze płynące za granicę (nominalnie)" labels={labels} format={compact}
            series={[
              { id: 'x', name: 'Eksport', color: '#d28e05', values: history.map((w) => w.flows.exports) },
              { id: 'm', name: 'Import i płatności', color: '#8a63d2', values: history.map((w) => w.flows.imports + w.flows.capexForeign + (w.flows.foreignServices ?? 0) + (w.flows.consumerImports ?? 0) + (w.flows.foreignDividends ?? 0)) },
            ]} />
        </Panel>
      </div>
      <div className="columns">
        <Panel title="Fundusz oszczędnościowy gospodarstw" testId="savings-fund">
          <dl className="sheet">
            <dt>Gotówka</dt><dd>{money(accounts.savingsFund)}</dd>
            <dt>Udziały po wycenie</dt><dd>{money(held.value)}</dd>
            <dt>Średni udział w spółkach</dt><dd>{percent(held.part, 1)}</dd>
            <dt>Dywidendy otrzymane od startu</dt><dd>{money(fund.dividends)}</dd>
            <dt>Zyski ze sprzedaży udziałów</dt><dd>{money(fund.gains)}</dd>
            <dt>Wypłacone gospodarstwom jako dochód</dt><dd>{money(fund.paid)}</dd>
            <dt>Zwrócone jako kapitał</dt><dd>{money(fund.returned)}</dd>
            <dt>Dochód czekający na wypłatę</dt><dd>{money(Math.max(0, fund.income))}</dd>
          </dl>
          <p className="muted">
            Co {rules.savings!.payEvery} tygodnie wypłaca {percent(rules.savings!.payout)} otrzymanych dochodów (dywidendy i zyski ze sprzedaży),
            nigdy wzrostu wyceny. Resztę reinwestuje; trzyma rezerwę {money(rules.savings!.reserve)}.
          </p>
        </Panel>
        <Panel title="Kto posiada gospodarkę" testId="ownership-map">
          <div className="scroll"><table>
            <thead><tr><th>Właściciel</th><th>Średni udział</th><th>Wartość</th></tr></thead>
            <tbody>
              {INSTITUTIONS.map((id) => {
                const o = owned(id);
                return <tr key={id}><td>{institutionName(rules, id)}</td><td className="num">{percent(o.part, 1)}</td><td className="num">{money(o.value)}</td></tr>;
              })}
              {(() => {
                const all = world.investorIds.map(owned);
                return <tr><td>Inwestorzy (z Tobą)</td><td className="num">{percent(all.reduce((a, o) => a + o.part, 0), 1)}</td><td className="num">{money(all.reduce((a, o) => a + o.value, 0))}</td></tr>;
              })()}
            </tbody>
          </table></div>
        </Panel>
      </div>
    </>
  );
}
