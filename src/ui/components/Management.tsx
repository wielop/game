/** The owner's standing orders for a controlled company. */
import { useState } from 'react';
import { profile } from '../../engine/corp/profile';
import { cashReserve } from '../../engine/dividends';
import { checkOrders } from '../../engine/orders';
import {
  MAINTENANCE_LEVELS,
  OUTPUT_LIMITS,
  type BoardArea,
  type DividendPolicy,
  type MaintenanceLevel,
  type MandateType,
  type Order,
  type OutputLimit,
} from '../../engine/types';
import { useUi } from '../context';
import { MarketPolicy, type MarketChoice } from './MarketPolicy';
import { DIVIDEND_LABELS, MAINTENANCE_LABELS, MANDATE_LABELS, money, percent } from '../format';
import { withOrder } from '../useGame';

const BOARD_AREAS: [BoardArea, string][] = [
  ['investment', 'Inwestycje: modernizacja i rozbudowa'],
  ['pricing', 'Polityka cenowa'],
  ['sourcing', 'Zakupy i dostawcy'],
  ['stock', 'Zapasy surowców'],
  ['maintenance', 'Konserwacja'],
];

export function Management({ firmId }: { firmId: string }) {
  const { game, rules, pending, queue } = useUi();
  const firm = game.firms[firmId];
  const queued = pending.find((o) => o.firmId === firmId && o.type === 'policy') as Extract<Order, { type: 'policy' }> | undefined;
  const current = queued ?? firm.policy;
  const [dividend, setDividend] = useState<DividendPolicy>(current.dividend);
  const [limit, setLimit] = useState<OutputLimit>(current.outputLimitPct);
  const [upkeep, setUpkeep] = useState<MaintenanceLevel>(current.maintenance);
  const [mandate, setMandate] = useState<MandateType>(current.mandate ?? 'profit');
  const [delegated, setDelegated] = useState(current.delegated ?? false);
  const [stock, setStock] = useState(current.stockWeeks ?? 0);
  const [done, setDone] = useState(false);
  /** Areas the owner decides; the board runs the others (WORLD-02). */
  const [manual, setManual] = useState<Partial<Record<BoardArea, boolean>>>(current.manual ?? {});
  const [market, setMarket] = useState<MarketChoice>({
    pricing: current.pricing ?? 'auto', price: current.price, sourcing: current.sourcing ?? 'balanced', suppliers: current.suppliers ?? {},
  });
  const plant = profile(rules, firm);
  const storable = Object.keys(plant.recipe).some((s) => rules.sectors[s as keyof typeof rules.sectors].storable);
  const order: Order = {
    type: 'policy', firmId, dividend, outputLimitPct: limit, maintenance: upkeep,
    ...(rules.corp ? { mandate, delegated, stockWeeks: storable ? stock : 0 } : {}),
    ...(rules.competition ? { ...market, price: market.pricing === 'manual' ? market.price : firm.policy.price } : {}),
    ...(rules.ventures ? { manual, delegated: !manual.investment } : {}),
  };
  const check = checkOrders(game, 'player', withOrder(pending, order));
  const change = (next: () => void) => { next(); setDone(false); };

  return (
    <div className="management" data-testid="management">
      {rules.ventures && (
        <fieldset className="market-policy" data-testid="board-areas">
          <legend>Czym zajmuje się zarząd</legend>
          <p className="muted">Zaznaczone obszary prowadzi autonomiczny zarząd. Odznacz, by decydować samodzielnie — zarząd nie nadpisze wtedy Twojego ustawienia.</p>
          {BOARD_AREAS.map(([area, label]) => (
            <label className="check" key={area}>
              <input type="checkbox" checked={!manual[area]} data-testid={`board-${area}`} onChange={(e) => change(() => setManual({ ...manual, [area]: !e.target.checked }))} />
              {label}
            </label>
          ))}
          <button type="button" onClick={() => change(() => setManual({}))}>Pełna automatyzacja</button>
        </fieldset>
      )}
      <label>
        Dywidendy
        <select value={dividend} onChange={(e) => change(() => setDividend(e.target.value as DividendPolicy))} data-testid="dividend-select">
          {Object.entries(DIVIDEND_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>
        Limit produkcji
        <select value={limit} onChange={(e) => change(() => setLimit(Number(e.target.value) as OutputLimit))} data-testid="limit-select">
          {OUTPUT_LIMITS.map((v) => <option key={v} value={v}>{v}% mocy</option>)}
        </select>
      </label>
      {rules.maintenance.enabled && (
        <label>
          Konserwacja
          <select value={upkeep} onChange={(e) => change(() => { setUpkeep(e.target.value as MaintenanceLevel); if (rules.ventures) setManual({ ...manual, maintenance: true }); })} data-testid="maintenance-select">
            {MAINTENANCE_LEVELS.map((v) => <option key={v} value={v}>{MAINTENANCE_LABELS[v]}</option>)}
          </select>
          <span className="muted">
            Oszczędzanie zostawia gotówkę w spółce, ale narasta zaległość (obniża wycenę o koszt naprawy), a poniżej{' '}
            {percent(rules.maintenance.fullPerformance)} stanu technicznego spadają moce.
          </span>
        </label>
      )}
      {rules.competition && (
        <MarketPolicy firmId={firmId} choice={market} base={firm.policy} onChange={(next) => change(() => {
          // Setting something by hand takes that area, and only that one, from the board.
          if (rules.ventures) {
            setManual({
              ...manual,
              ...(next.pricing !== market.pricing || next.price !== market.price ? { pricing: true } : {}),
              ...(next.sourcing !== market.sourcing || next.suppliers !== market.suppliers ? { sourcing: true } : {}),
            });
          }
          setMarket(next);
        })} />
      )}
      {rules.corp && (
        <>
          <label>
            Strategia zarządu
            <select value={mandate} onChange={(e) => change(() => setMandate(e.target.value as MandateType))} data-testid="mandate-select">
              {Object.entries(MANDATE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {!rules.ventures && (
            <label className="check">
              <input type="checkbox" checked={delegated} onChange={(e) => change(() => setDelegated(e.target.checked))} data-testid="delegate" />
              Zarząd sam wybiera i zleca inwestycje według tej strategii
            </label>
          )}
          {storable && (
            <label>
              Docelowy zapas surowców
              <select value={stock} onChange={(e) => change(() => { setStock(Number(e.target.value)); if (rules.ventures) setManual({ ...manual, stock: true }); })} data-testid="stock-select">
                {Array.from({ length: plant.storageWeeks + 1 }, (_, n) => <option key={n} value={n}>{n === 0 ? 'bez zapasów' : `${n} tyg. pełnej produkcji`}</option>)}
              </select>
              <span className="muted">Magazyn mieści {plant.storageWeeks} tyg. Zapas kosztuje gotówkę i magazynowanie, a chroni przy niedoborach.</span>
            </label>
          )}
        </>
      )}
      <p className="muted">
        Dywidenda trafia do wszystkich udziałowców proporcjonalnie — także do rywali i funduszu. Spółka zawsze
        zatrzymuje rezerwę {money(cashReserve(rules, firm, game.prices))}{rules.corp ? ' i pieniądze na niezapłacone raty inwestycji' : ''}.
      </p>
      {!check.ok && <ul className="errors">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <button type="button" className="primary" disabled={!check.ok} onClick={() => setDone(queue(order).length === 0)} data-testid="queue-policy">
        {rules.exchange ? 'Dodaj decyzję zarządu' : 'Dodaj decyzję zarządu (1 działanie)'}
      </button>
      {done && <p className="ok" role="status">Dodano do zleceń.</p>}
    </div>
  );
}
