/** FIN-05 in the browser: the five paths of supply contracts. */
import { expect, test, type Page } from '@playwright/test';
import { syncContracts } from '../../src/engine/contracts/books';
import { acceptOffer, makeOffer } from '../../src/engine/contracts/settle';
import { balanceOf } from '../../src/engine/config/versions';
import { wealthSnapshot } from '../../src/engine/scoring';
import { serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import { toQty } from '../../src/engine/resources';
import type { ContractTerms, GameState } from '../../src/engine/types';

const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, animations: 'disabled' });
};

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}

async function open(page: Page, state: GameState) {
  await page.goto('/');
  await page.evaluate(
    (text) =>
      new Promise<void>((done, fail) => {
        const db = indexedDB.open('capital-wars', 1);
        db.onupgradeneeded = () => db.result.createObjectStore('saves');
        db.onerror = () => fail(db.error);
        db.onsuccess = () => {
          const tx = db.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').clear();
          tx.objectStore('saves').put(text, 'main');
          tx.oncomplete = () => { db.result.close(); done(); };
        };
      }),
    serializeSave({ state, pending: [] }),
  );
  await page.reload();
  await page.getByTestId('continue').click();
  await expect(page.getByTestId('balance')).toContainText('FIN-05');
}

async function endWeek(page: Page, weeks = 1) {
  for (let i = 0; i < weeks; i++) {
    await page.getByTestId('end-turn').click();
    await expect(page.getByTestId('week-report')).toBeVisible();
    await page.getByTestId('close-report').click();
  }
}

/** Money and shares arranged on the opening books. */
function prepare(seed: string, cash: number, shares: Record<string, number> = {}, firmCash: Record<string, number> = {}): GameState {
  const s = createGame({ scenarioId: 'expanded-economy', seed, turns: null, balanceVersion: 'fin05' });
  for (const [id, amount] of [['player', cash], ...Object.entries(firmCash)] as [string, number][]) {
    const added = amount - s.accounts[id];
    s.accounts.external -= added;
    s.accounts[id] = amount;
    if (s.firms[id]) s.firms[id].bookEquityBase += added;
  }
  s.openingAccounts = { ...s.accounts };
  s.checkpoint = { ...s.accounts };
  for (const [firm, wanted] of Object.entries(shares)) {
    let left = wanted;
    for (const from of ['marketFund', 'savingsFund', 'external']) {
      const taken = Math.min(left, s.shares[firm][from] ?? 0);
      if (!taken) continue;
      s.shares[firm][from] -= taken;
      if (from !== 'external') {
        const basis = s.institutions![from as 'marketFund' | 'savingsFund'].basis;
        basis[firm].shares -= taken;
        if (basis[firm].shares === 0) delete basis[firm];
      }
      left -= taken;
    }
    s.shares[firm].player = wanted;
    if (wanted >= 51) s.firms[firm].controller = 'player';
  }
  s.wealthHistory = [wealthSnapshot(s, 0)];
  return s;
}

/** A contract agreed before the first week. */
function sign(s: GameState, seller: string, buyer: string, terms: Partial<ContractTerms> & { product: ContractTerms['product'] }) {
  const week = s.turn;
  s.turn = week - 1;
  const offer = makeOffer(balanceOf(s), s, {
    from: seller, to: buyer, seller, buyer, binding: false, round: 0,
    terms: { weekly: toQty(5), weeks: 13, delay: 1, pricing: { type: 'indexed', multiplier: 1 }, prepay: 0, reserved: false, penalty: 0.1, idleFee: 0.05, ...terms },
  });
  const result = acceptOffer(balanceOf(s), s, offer, []);
  s.turn = week;
  expect(result.ok, result.note).toBe(true);
  syncContracts(s);
  return s.contracts!.contracts.at(-1)!;
}

const contracts = async (page: Page, tab = 'active') => {
  await page.getByTestId('nav-contracts').click();
  await page.getByTestId(`con-${tab}`).click();
};
const details = async (page: Page, id: string) => {
  await contracts(page);
  await page.getByTestId(`details-${id}`).click();
};

test('a company taken over negotiates a contract, receives the goods and pays for them', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, prepare('E2E-TAKE', 80_000_000));
  await contracts(page, 'new');
  await expect(page.getByTestId('no-firm')).toBeVisible();
  await page.getByTestId('nav-market').click();
  const state = prepare('E2E-TAKE', 80_000_000);
  await page.getByTestId('trade-open-evergreen').click();
  const form = page.getByTestId('tender-evergreen');
  await form.getByTestId('tender-shares').fill('80');
  await form.getByTestId('tender-min').fill('51');
  await form.getByTestId('tender-price').fill(String(Math.round((state.valuationHistory[0].evergreen.price * 1.8) / 100)));
  await form.getByTestId('queue-tender').click();
  await endWeek(page, 2);
  await contracts(page, 'new');
  await page.getByTestId('offer-firm').selectOption('evergreen');
  await page.getByTestId('offer-product').selectOption('energy');
  await page.getByTestId('offer-counterparty').selectOption('apexu');
  await page.getByTestId('offer-weekly').fill('1,5');
  await page.getByTestId('offer-multiplier').fill('108');
  await expect(page.getByTestId('offer-preview')).toContainText('Koszt tygodniowo');
  await shot(page, '100-offer');
  await page.getByTestId('queue-contract-offer').click();
  await endWeek(page);
  await contracts(page, 'talks');
  await expect(page.getByTestId('outgoing-offer').first()).toContainText('Czeka na odpowiedź');
  await endWeek(page);
  await contracts(page, 'talks');
  await expect(page.getByTestId('offers-outgoing')).toContainText('Przyjęta');
  await endWeek(page);
  await contracts(page);
  const row = page.getByTestId('contract-row').filter({ hasText: 'Evergreen' });
  await expect(row).toContainText('Aktywny');
  await row.getByRole('button', { name: 'Szczegóły' }).click();
  await expect(page.getByTestId('delivery-row').first()).toContainText('w całości');
  await shot(page, '101-delivery');
  await row.getByRole('button', { name: /Evergreen/ }).click();
  await expect(page.getByTestId('company-contracts')).toContainText('Kupuje od');
  await page.getByTestId('nav-finance').click();
  await expect(page.getByText('Księga zbilansowana')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a fixed price turns a market rise into gain for one side and loss for the other', async ({ page }) => {
  const errors = watchErrors(page);
  const state = prepare('E2E-FIXED', 20_000_000, { atlas: 60 });
  const agreed = Math.round(state.prices.ore * 0.9);
  const contract = sign(state, 'ironstone', 'atlas', { product: 'ore', pricing: { type: 'fixed', price: agreed }, weeks: 26 });
  state.prices = { ...state.prices, ore: Math.round(state.prices.ore * 1.3) };
  await open(page, state);
  await endWeek(page, 2);
  await details(page, contract.id);
  await expect(page.getByTestId('contract-advantage')).toContainText('+');
  await expect(page.getByTestId('contract-row')).toContainText('stała');
  await shot(page, '102-fixed');
  // The seller sold below the market: seen from its side after the player takes it over.
  const other = prepare('E2E-FIXED', 20_000_000, { ironstone: 60 });
  const same = sign(other, 'ironstone', 'atlas', { product: 'ore', pricing: { type: 'fixed', price: agreed }, weeks: 26 });
  other.prices = { ...other.prices, ore: Math.round(other.prices.ore * 1.3) };
  const played = resolveTurn(resolveTurn(other, []), []);
  await page.getByTestId('to-menu').click();
  await open(page, played);
  await details(page, same.id);
  await expect(page.getByTestId('contract-advantage')).toContainText(/[−-]\d/);
  expect(errors).toEqual([]);
});

test('a prepayment is set off by partial deliveries and the rest stays owed', async ({ page }) => {
  const errors = watchErrors(page);
  const state = prepare('E2E-PRE', 20_000_000, { atlas: 60 });
  const contract = sign(state, 'ironstone', 'atlas', { product: 'ore', prepay: 0.4, weeks: 4 });
  state.firms.ironstone.policy = { ...state.firms.ironstone.policy, outputLimitPct: 10 as 100 };
  delete state.firms.ironstone.inventory.ore;
  await open(page, state);
  await endWeek(page);
  await details(page, contract.id);
  await expect(page.getByTestId('contract-row')).toContainText('Częściowo niewykonany');
  await expect(page.getByTestId('delivery-row').first()).toContainText('brak');
  await shot(page, '103-prepay');
  await page.getByTestId('nav-company').click();
  await endWeek(page, 7);
  await contracts(page);
  await expect(page.getByTestId('contract-claims')).toContainText('zwrot przedpłaty');
  await contracts(page, 'closed');
  await expect(page.getByTestId('closed-row')).toContainText('niewykonaniu');
  expect(errors).toEqual([]);
});

test('a supplier that fails pays the penalty while the buyer shops elsewhere', async ({ page }) => {
  const errors = watchErrors(page);
  const state = prepare('E2E-FAIL', 20_000_000, { atlas: 60 });
  const contract = sign(state, 'ironstone', 'atlas', { product: 'ore', penalty: 0.2 });
  state.firms.ironstone.policy = { ...state.firms.ironstone.policy, outputLimitPct: 0 as 100 };
  delete state.firms.ironstone.inventory.ore;
  await open(page, state);
  await endWeek(page, 2);
  await details(page, contract.id);
  await expect(page.getByTestId('contract-claims')).toContainText('kara umowna');
  await expect(page.getByTestId('contract-risk')).toContainText('niepełne dostawy');
  await shot(page, '104-failure');
  await page.getByTestId('nav-empire').click();
  await expect(page.getByTestId('empire-contracts')).toContainText('niepełne dostawy');
  await endWeek(page, 7);
  await contracts(page, 'closed');
  await expect(page.getByTestId('closed-row')).toContainText('niewykonaniu');
  expect(errors).toEqual([]);
});

test('an offer to the player waits for the owner, who answers with a counter offer', async ({ page }) => {
  const errors = watchErrors(page);
  const state = prepare('E2E-TALK', 20_000_000, { atlas: 60 });
  makeOffer(balanceOf(state), state, {
    from: 'ironstone', to: 'atlas', seller: 'ironstone', buyer: 'atlas', binding: false, round: 0,
    terms: { product: 'ore', weekly: toQty(4), weeks: 13, delay: 1, pricing: { type: 'indexed', multiplier: 1.12 }, prepay: 0, reserved: false, penalty: 0.1, idleFee: 0.05 },
  });
  state.contracts!.offers[0].made = 0;
  await open(page, state);
  await expect(page.getByTestId('nav-contracts')).toBeVisible();
  await contracts(page, 'talks');
  const card = page.getByTestId('incoming-offer');
  await expect(card).toContainText('chce sprzedawać');
  await card.getByTestId('counter-offer').click();
  await card.getByTestId('offer-multiplier').fill('101');
  await shot(page, '106-counter');
  await card.getByTestId('queue-counter').click();
  await expect(page.getByTestId('order-panel')).toContainText('kontrpropozycja');
  await endWeek(page, 2);
  await contracts(page, 'talks');
  await expect(page.getByTestId('offers-outgoing')).toContainText(/Przyjęta|Kontrpropozycja|Odrzucona/);
  await contracts(page, 'market');
  await expect(page.getByTestId('contract-sectors')).toContainText('Wydobycie');
  expect(errors).toEqual([]);
});

test('an investment contract brings services until the project is finished', async ({ page }) => {
  const errors = watchErrors(page);
  let state = prepare('E2E-BUILD', 20_000_000, { atlas: 60 }, { atlas: 90_000_000 });
  state = resolveTurn(state, [{ type: 'project', firmId: 'atlas', project: 'expansion-l' }]);
  const contract = sign(state, 'metro', 'atlas', { product: 'construction', weekly: toQty(0.4), weeks: 13 });
  await open(page, state);
  await endWeek(page, 3);
  await details(page, contract.id);
  await expect(page.getByTestId('delivery-row').first()).toBeVisible();
  await shot(page, '105-investment');
  for (let week = 0; week < 24; week++) {
    await page.getByTestId('nav-empire').click();
    await page.getByTestId('manage-atlas').click();
    if ((await page.getByTestId('command-center').getByTestId('project').count()) === 0) break;
    await endWeek(page);
  }
  await expect(page.getByTestId('command-center').getByTestId('project')).toHaveCount(0);
  await page.getByTestId('nav-finance').click();
  await expect(page.getByText('Księga zbilansowana')).toBeVisible();
  expect(errors).toEqual([]);
});
