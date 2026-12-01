/** FIN-05: shared pieces of the contract screens and the company report. */
import { contractsOf, isRunning, priceAt } from '../../engine/contracts/books';
import { publicContracts } from '../../engine/contracts/public';
import { profile } from '../../engine/corp/profile';
import { toQty, valueOf } from '../../engine/resources';
import type { ContractTerms, GameState, Shortfall, SupplyContract } from '../../engine/types';
import type { Balance } from '../../engine/config/balance';
import { Panel } from './common';
import { useUi } from '../context';
import { amount, firmName, money, percent, sectorName } from '../format';

export const CONTRACT_STATUS: Record<string, string> = {
  active: 'Aktywny', breached: 'Częściowo niewykonany', suspended: 'Zawieszony', completed: 'Zakończony', terminated: 'Rozwiązany',
};
export const SHORTFALL: Record<Shortfall, string> = {
  none: 'w całości', capacity: 'brak mocy', inputs: 'brak surowców', failure: 'awaria', cash: 'dostawcy zabrakło gotówki na produkcję',
  withheld: 'celowe wstrzymanie', 'buyer-cash': 'odbiorcy zabrakło gotówki', 'buyer-need': 'odbiorca nie potrzebował całości',
};

export const priceText = (terms: Pick<ContractTerms, 'pricing'>): string =>
  terms.pricing.type === 'fixed' ? `stała ${money(terms.pricing.price)}` : `indeks ${percent(terms.pricing.multiplier, 1)} ceny referencyjnej`;
export const paymentText = (terms: Pick<ContractTerms, 'credit'>): string => (terms.credit ? `płatność po ${terms.credit} tyg.` : '');

/** Contracts as the player may know them: own companies in full, others as published. */
export function knownContracts(balance: Balance, game: GameState): { contract: SupplyContract; mine: boolean; open: boolean }[] {
  const own = (id: string) => game.firms[id]?.controller === 'player';
  const published = new Map(publicContracts(balance, game).contracts.map((c) => [c.id, c]));
  return game.contracts!.contracts.flatMap((c): { contract: SupplyContract; mine: boolean; open: boolean }[] => {
    const mine = own(c.seller) || own(c.buyer);
    if (mine) return [{ contract: c, mine, open: isRunning(c) }];
    const shown = published.get(c.id);
    return shown ? [{ contract: shown, mine, open: true }] : [];
  });
}

/** The contract position of one company in its report. */
export function CompanyContracts({ firmId }: { firmId: string }) {
  const { game, rules, open } = useUi();
  if (!rules.contracts || !game.contracts) return null;
  const firm = game.firms[firmId];
  const mine = firm.controller === 'player';
  const running = knownContracts(rules, game).map((k) => k.contract).filter((c) => isRunning(c) && (c.seller === firmId || c.buyer === firmId));
  const plant = profile(rules, firm);
  const capacity = toQty(plant.units);
  const sold = running.filter((c) => c.seller === firmId).reduce((a, c) => a + c.weekly, 0);
  const inputs = (Object.entries(plant.recipe) as [keyof typeof game.prices, number][]).map(([input, perMille]) => {
    const need = Math.ceil((capacity * perMille) / 1000);
    const secured = running.filter((c) => c.buyer === firmId && c.product === input).reduce((a, c) => a + c.weekly, 0);
    return { input, need, secured };
  });
  return (
    <Panel title="Kontrakty dostaw" testId="company-contracts" aside={<button type="button" className="link" onClick={() => open('contracts')}>Wszystkie kontrakty</button>}>
      <dl className="sheet">
        <dt>Zakontraktowana część mocy</dt><dd>{percent(sold / Math.max(1, capacity))}</dd>
        {inputs.map(({ input, need, secured }) => (
          <div key={input} style={{ display: 'contents' }}>
            <dt>{sectorName(input)}: zabezpieczone / na rynku otwartym</dt>
            <dd>{percent(Math.min(1, secured / Math.max(1, need)))} / {percent(Math.max(0, 1 - secured / Math.max(1, need)))}</dd>
          </div>
        ))}
        {mine && <><dt>Przedpłaty i należności z kontraktów</dt><dd>{money(firm.advances ?? 0)}</dd></>}
        <dt>Zobowiązania z kontraktów (przedpłaty, zwroty, kary)</dt><dd>{money(firm.owed ?? 0)}</dd>
      </dl>
      {running.length === 0 ? <p className="muted">Brak znanych kontraktów.</p> : (
        <ul>
          {running.map((c) => (
            <li key={c.id}>
              {c.seller === firmId ? 'Sprzedaje do' : 'Kupuje od'} <b>{firmName(c.seller === firmId ? c.buyer : c.seller)}</b>: {amount(c.weekly)} jedn. {sectorName(c.product)} tygodniowo do tygodnia {c.end}
              {mine || c.history.length ? `, ${priceText(c)} (dziś ${money(valueOf(c.weekly, priceAt(c, game.prices)))} tyg.)` : ' — warunki znają tylko strony'}
              {c.status !== 'active' && <span className="down"> · {CONTRACT_STATUS[c.status]}</span>}
            </li>
          ))}
        </ul>
      )}
      {contractsOf(game.contracts, firmId).some((c) => c.status === 'breached' && (c.seller === firmId ? c.sellerStrikes : c.buyerStrikes) > 0) && (
        <p className="alert alert-warning">Spółka nie wywiązuje się w pełni z co najmniej jednej umowy.</p>
      )}
    </Panel>
  );
}

/** Warnings and delegation for the player's companies, shown in "Moje imperium". */
export function EmpireContracts() {
  const { game, rules, queue, pending, open } = useUi();
  if (!rules.contracts || !game.contracts) return null;
  const own = Object.values(game.firms).filter((f) => f.controller === 'player');
  if (own.length === 0) return null;
  const waiting = game.contracts.offers.filter((o) => o.status === 'open' && game.firms[o.to]?.controller === 'player');
  const trouble = game.contracts.contracts.filter(
    (c) => isRunning(c) && (c.sellerStrikes > 0 || c.buyerStrikes > 0 || c.status === 'suspended') &&
      (game.firms[c.seller].controller === 'player' || game.firms[c.buyer].controller === 'player'),
  );
  return (
    <Panel title="Umowy dostaw twoich spółek" testId="empire-contracts" aside={<button type="button" className="link" onClick={() => open('contracts')}>Zawieraj i negocjuj</button>}>
      {waiting.length > 0 && <p className="alert alert-warning">Czekają na odpowiedź: {waiting.length} (zakładka Kontrakty → Negocjacje).</p>}
      {trouble.map((c) => (
        <p key={c.id} className="alert alert-warning">
          {firmName(c.seller)} → {firmName(c.buyer)}: {c.status === 'suspended' ? 'dostawy wstrzymane' : c.sellerStrikes > 0 ? 'niepełne dostawy' : 'odbiorca nie płaci'}.
        </p>
      ))}
      <ul>
        {own.map((f) => {
          const queued = pending.find((o) => o.type === 'contract-delegate' && o.firmId === f.id);
          const on = queued?.type === 'contract-delegate' ? queued.on : f.contractsDelegated === true;
          return (
            <li key={f.id}>
              <label>
                <input type="checkbox" checked={on} onChange={(e) => queue({ type: 'contract-delegate', firmId: f.id, on: e.target.checked })} data-testid={`delegate-${f.id}`} />{' '}
                {firmName(f.id)}: zarząd sam negocjuje standardowe umowy
              </label>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
