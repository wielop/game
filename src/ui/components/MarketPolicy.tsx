/** CORP-02: how a controlled company prices and buys, with what to expect. */
import { useMemo } from 'react';
import { offerPrice, loadOf, PRICING_POLICIES, reliability, SOURCING_POLICIES } from '../../engine/competition';
import { profile } from '../../engine/corp/profile';
import { forecast } from '../../engine/forecast';
import { unitVariableCost } from '../../engine/production';
import { toUnits } from '../../engine/resources';
import type { BySector, FirmId, FirmPolicy, PricingPolicy, SectorId, SourcingPolicy } from '../../engine/types';
import { publicView } from '../../engine/view';
import { useUi } from '../context';
import { money, percent, PRICING_LABELS, sectorName, signedMoney, SOURCING_LABELS, units } from '../format';

export type MarketChoice = Pick<FirmPolicy, 'pricing' | 'price' | 'sourcing' | 'suppliers'>;

export function MarketPolicy({ firmId, choice, base, onChange }: { firmId: FirmId; choice: MarketChoice; base: FirmPolicy; onChange: (next: MarketChoice) => void }) {
  const { game, rules, world } = useUi();
  const firm = game.firms[firmId];
  const plant = profile(rules, firm);
  const reference = game.prices[plant.sector];
  const variable = unitVariableCost(rules, plant.sector, game.prices, 1, plant);
  const pricing = choice.pricing ?? 'auto';
  const next = offerPrice(rules.competition!, choice, firm.offer, reference, variable, loadOf(firm.reports));
  const key = JSON.stringify(choice);
  const projection = useMemo(() => {
    const view = publicView(game);
    const run = (policy: FirmPolicy) => {
      const f = forecast(view, { horizon: 3, policies: { [firmId]: policy } }).firms[firmId];
      return { output: f.output.at(-1)!, ebitda: f.ebitda.at(-1)! };
    };
    return { now: run(base), chosen: run({ ...base, ...(JSON.parse(key) as MarketChoice) }) };
    // `key` stands for the choice.
  }, [game, firmId, key, base]);
  const inputs = Object.keys(plant.recipe) as SectorId[];
  const set = (patch: MarketChoice) => onChange({ ...choice, ...patch });

  return (
    <fieldset className="market-policy" data-testid="market-policy">
      <legend>Ceny i dostawcy</legend>
      <label>
        Polityka cenowa
        <select value={pricing} data-testid="pricing-select" onChange={(e) => {
          const value = e.target.value as PricingPolicy;
          set({ pricing: value, ...(value === 'manual' ? { price: choice.price ?? firm.offer ?? reference } : {}) });
        }}>
          {PRICING_POLICIES.map((p) => <option key={p} value={p}>{PRICING_LABELS[p]}</option>)}
        </select>
      </label>
      {pricing === 'manual' && (
        <label>
          Cena za jednostkę ($)
          <input type="number" min={1} step={10} data-testid="price-input" value={Math.round((choice.price ?? reference) / 100)}
            onChange={(e) => set({ price: Math.max(1, Math.round(Number(e.target.value) || 0)) * 100 })} />
          <span className="muted">Dozwolone od {money(rules.competition!.manualBand[0] * reference)} do {money(rules.competition!.manualBand[1] * reference)}.</span>
        </label>
      )}
      <dl className="sheet" data-testid="price-forecast">
        <dt>Kurs referencyjny sektora</dt><dd>{money(reference)}</dd>
        <dt>Twoja cena w najbliższym tygodniu</dt><dd>{money(next)} ({percent(next / reference)} kursu)</dd>
        <dt>Koszt zmienny jednostki</dt><dd>{money(variable)}</dd>
        <dt>Marża na jednostce przed kosztami stałymi</dt><dd className={next < variable ? 'down' : 'up'}>{signedMoney(next - variable)}</dd>
        <dt>Prognoza za 3 tyg.: produkcja</dt><dd>{units(projection.chosen.output)} jedn. (dziś ustawione: {units(projection.now.output)})</dd>
        <dt>Prognoza za 3 tyg.: zysk operacyjny</dt>
        <dd className={projection.chosen.ebitda < 0 ? 'down' : ''}>{money(projection.chosen.ebitda)} ({signedMoney(projection.chosen.ebitda - projection.now.ebitda)} wobec obecnej)</dd>
      </dl>
      {next < variable && <p className="errors" role="alert">Cena poniżej kosztu zmiennego: każda sprzedana jednostka przynosi stratę.</p>}
      <label>
        Wybór dostawców
        <select value={choice.sourcing ?? 'balanced'} data-testid="sourcing-select" onChange={(e) => set({ sourcing: e.target.value as SourcingPolicy })}>
          {SOURCING_POLICIES.map((p) => <option key={p} value={p}>{SOURCING_LABELS[p]}</option>)}
        </select>
      </label>
      {inputs.map((input) => (
        <label key={input}>
          Preferowany dostawca: {sectorName(input).toLowerCase()}
          <select value={choice.suppliers?.[input] ?? ''} data-testid={`supplier-${input}`} onChange={(e) => {
            const suppliers: Partial<BySector<FirmId>> = { ...choice.suppliers };
            if (e.target.value) suppliers[input] = e.target.value;
            else delete suppliers[input];
            set({ suppliers });
          }}>
            <option value="">bez preferencji</option>
            {world.firms.filter((f) => f.sector === input && f.id !== firmId).map((f) => {
              const other = game.firms[f.id];
              return (
                <option key={f.id} value={f.id}>
                  {f.name} — {money(other.offer ?? game.prices[input])}, niezawodność {percent(reliability(rules.competition!, other.reports, profile(rules, other).units))}
                  {other.controller === 'player' ? ' (Twoja)' : ''}
                </option>
              );
            })}
          </select>
        </label>
      ))}
      <p className="muted">
        Preferencja to życzenie, nie kontrakt: gdy dostawcy zabraknie towaru, zakup przechodzi do innych. Sprzedajesz po
        jednej cenie wszystkim, także własnym spółkom. Prognoza ({toUnits(projection.chosen.output) > 0 ? 'bez losowych wahań popytu' : 'brak produkcji'}) nie zna ruchów rywali.
      </p>
    </fieldset>
  );
}
