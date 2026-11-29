/** CORP-02: price, unit costs, market share and dependability of one company. */
import { reliability, unitCosts } from '../../engine/competition';
import { profile } from '../../engine/corp/profile';
import { unitVariableCost } from '../../engine/production';
import type { FirmId } from '../../engine/types';
import { useUi } from '../context';
import { money, percent, PRICING_LABELS, SOURCING_LABELS } from '../format';
import { LineChart } from './Charts';
import { Panel } from './common';

export function MarketPosition({ firmId }: { firmId: FirmId }) {
  const { game, rules, world, open } = useUi();
  const firm = game.firms[firmId];
  const plant = profile(rules, firm);
  const now = firm.reports.at(-1);
  const priced = firm.reports.filter((r) => r.offer !== undefined);
  const variable = unitVariableCost(rules, plant.sector, game.prices, 1, plant);
  const costs = unitCosts(plant, variable, now?.maintenance ?? 0, now?.output ?? 0);
  return (
    <Panel title="Pozycja na rynku" testId="position" aside={<button type="button" className="link" onClick={() => open('competition')}>Porównaj z konkurencją →</button>}>
      <dl className="sheet">
        <dt>Cena ofertowa · polityka</dt><dd>{money(firm.offer ?? game.prices[plant.sector])} · {PRICING_LABELS[firm.policy.pricing ?? 'auto']}</dd>
        <dt>Średnia cena sprzedaży w tygodniu</dt><dd>{now ? money(now.salePrice) : '—'}</dd>
        <dt>Koszt zmienny / całkowity jednostki</dt><dd>{money(costs.variable)} / {costs.total ? money(costs.total) : '—'}</dd>
        <dt>Udział w rynku {world.sectors.find((s) => s.id === plant.sector)!.genitive}</dt>
        <dd>{now?.share !== undefined ? `${percent(now.share, 1)} ilości · ${percent(now.valueShare!, 1)} wartości` : '—'}</dd>
        <dt>Niezawodność dostaw (8 tyg.)</dt><dd>{percent(reliability(rules.competition!, firm.reports, plant.units))}</dd>
        <dt>Wybór dostawców</dt><dd>{SOURCING_LABELS[firm.policy.sourcing ?? 'balanced']}</dd>
      </dl>
      {priced.length > 1 && (
        <div className="columns">
          <LineChart title="Cena i koszt całkowity" labels={priced.map((r) => `t${r.turn}`)} format={money} series={[
            { id: 'price', name: 'Cena sprzedaży', color: '#338ced', values: priced.map((r) => r.salePrice) },
            { id: 'cost', name: 'Koszt na jednostkę', color: '#d28e05', values: priced.map((r) => (r.output > 0 ? Math.round(((r.revenue - r.ebitda) * 1_000_000) / Math.max(1, r.sold)) : r.salePrice)) },
          ]} />
          <LineChart title="Udział w rynku" labels={priced.map((r) => `t${r.turn}`)} format={(v) => percent(v)} series={[{ id: 'share', name: 'Udział ilościowy', color: '#00a888', values: priced.map((r) => r.share!) }]} />
        </div>
      )}
    </Panel>
  );
}
