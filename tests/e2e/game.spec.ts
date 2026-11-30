import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { wealthSnapshot } from '../../src/engine/scoring';
import { serializeSave } from '../../src/engine/serialization';
import { createGame } from '../../src/engine/turn';

const SHOTS = process.env.SHOTS_DIR;

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, animations: 'disabled' });
};

/** Fails the test on any browser error. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}

const amount = async (page: Page, testId: string) =>
  Number((await page.getByTestId(testId).innerText()).replace(/[^\d]/g, ''));

/** Writes a save straight into the game's database, as an earlier visit would have. */
async function putSave(page: Page, text: string, previous?: string) {
  await page.evaluate(
    ([current, backup]) =>
      new Promise<void>((done, fail) => {
        const open = indexedDB.open('capital-wars', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('saves');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          const store = tx.objectStore('saves');
          store.clear();
          if (current) store.put(current, 'main');
          if (backup) store.put(backup, 'main:previous');
          tx.oncomplete = () => { open.result.close(); done(); };
        };
      }),
    [text, previous ?? ''],
  );
}

const storedSave = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((done, fail) => {
        const open = indexedDB.open('capital-wars', 1);
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const request = open.result.transaction('saves').objectStore('saves').get('main');
          request.onsuccess = () => { open.result.close(); done(request.result as string); };
        };
      }),
  );

/** Reloads once everything is written. */
async function reload(page: Page) {
  await expect(page.locator('.app')).toHaveAttribute('data-saving', 'false');
  await page.reload();
}

async function newGame(page: Page, seed: string) {
  await page.goto('/');
  await page.getByTestId('seed').fill(seed);
  await page.getByTestId('new-game').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 1');
}

async function trade(page: Page, firm: string, shares: number) {
  await page.getByTestId('nav-market').click();
  await page.getByTestId(`trade-open-${firm}`).click();
  const box = page.getByTestId(`trade-${firm}`);
  await box.getByTestId('shares-input').fill(String(shares));
  await box.getByTestId('queue-order').click();
  await expect(box.getByRole('status')).toContainText('Dodano');
}

async function endWeek(page: Page) {
  await page.getByTestId('end-turn').click();
  await expect(page.getByTestId('week-report')).toBeVisible();
  await page.getByTestId('close-report').click();
}

test('a career: trade, control, analyse, review the balance sheet, start over', async ({ page }) => {
  const errors = watchErrors(page);
  await newGame(page, 'E2E');
  await expect(page.getByTestId('guide')).toBeVisible();
  await expect(page.getByTestId('top-cash')).toContainText('250');
  await shot(page, '01-start-week1');

  // Week 1: order, remove, order again.
  await trade(page, 'volta', 10);
  await shot(page, '02-market-trade');
  // The open trade form must not push the table's buttons out of sight.
  const table = await page.getByTestId('market').boundingBox();
  const button = await page.getByTestId('trade-open-volta').boundingBox();
  expect(button!.x + button!.width).toBeLessThanOrEqual(table!.x + table!.width);
  await trade(page, 'titan', 5);
  await expect(page.getByTestId('order-panel')).toContainText('Kup 10 ud. Volta Power');
  await page.getByRole('button', { name: /Usuń zlecenie: Kup 5 ud\. Titan Mining/ }).click();
  await expect(page.getByTestId('order-panel')).not.toContainText('Titan Mining');
  // No limit of three orders on the capital market.
  for (const firm of ['terra', 'titan', 'agro']) await trade(page, firm, 3);
  await expect(page.getByTestId('order-panel').getByRole('listitem')).toHaveCount(4);
  await expect(page.getByText('Działania')).toHaveCount(0);
  const planned = await amount(page, 'cash-after');
  await page.getByTestId('end-turn').click();
  await expect(page.getByTestId('week-report')).toContainText('Twoje zlecenia');
  await expect(page.getByTestId('outcome').first()).toContainText(/Zrealizowane|Częściowo|Niezrealizowane/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/14-report-week1.png`, animations: 'disabled' });
  await page.getByTestId('close-report').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 2');
  // Nothing beyond the reserved cash can be spent.
  expect(await amount(page, 'top-cash')).toBeGreaterThanOrEqual(planned);
  await shot(page, '03-week2-overview');

  await endWeek(page);
  await expect(page.getByTestId('week')).toHaveText('Tydzień 3');

  // Week 3: company report, the situation, the shock simulator.
  await page.getByTestId('nav-market').click();
  await page.getByRole('button', { name: 'Terra Resources', exact: true }).first().click();
  await expect(page.getByTestId('condition')).toContainText('%');
  await expect(page.getByTestId('risk')).toContainText('ryzyko nowej awarii');
  await expect(page.getByTestId('desk')).toContainText('Oferty animatora');
  await shot(page, '04-company');
  await page.getByTestId('nav-overview').click();
  await expect(page.getByTestId('situation')).toContainText('Koniunktura');
  await expect(page.getByTestId('cycle')).toContainText(/Ekspansja|Spowolnienie|Recesja|Odbudowa/);
  await page.getByTestId('nav-map').click();
  await page.getByTestId('sector-steel').click();
  await expect(page.getByTestId('node-details')).toContainText('Atlas Steel');
  await page.getByTestId('simulate').click();
  await expect(page.getByTestId('projection')).toContainText('Prognoza');
  await shot(page, '05-map-simulation');

  // Double click resolves only one week.
  await page.getByTestId('end-turn').dblclick();
  await expect(page.getByTestId('week-report')).toBeVisible();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 4');
  await page.getByTestId('close-report').click();

  // Save and resume, including a prepared but unresolved order.
  await trade(page, 'greenfield', 4);
  const before = { cash: await amount(page, 'top-cash'), wealth: await amount(page, 'top-wealth') };
  await reload(page);
  await page.getByTestId('continue').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 4');
  await expect(page.getByTestId('order-panel')).toContainText('Kup 4 ud. Greenfield');
  expect(await amount(page, 'top-cash')).toBe(before.cash);
  expect(await amount(page, 'top-wealth')).toBe(before.wealth);

  await endWeek(page); // week 4
  await expect(page.getByTestId('week')).toHaveText('Tydzień 5');
  await shot(page, '06-week5-overview');
  await endWeek(page); // week 5
  await page.getByTestId('nav-map').click();
  await shot(page, '07-map-crisis');
  await page.getByTestId('nav-news').click();
  await shot(page, '08-news');
  await page.getByTestId('nav-rivals').click();
  await expect(page.getByTestId('rivals')).toContainText('Eleanor Voss');
  await shot(page, '09-rivals');
  await page.getByTestId('nav-finance').click();
  await expect(page.getByText('Księga zbilansowana')).toBeVisible();
  // The breakdown of wealth explains the change shown in the header exactly.
  const change = (await amount(page, 'top-wealth')) - 250000;
  expect(Math.abs((await amount(page, 'sources-total')) - Math.abs(change))).toBeLessThanOrEqual(1);
  await shot(page, '10-finance');
  await page.getByTestId('nav-company').click();
  await shot(page, '11-company');

  for (let week = 6; week <= 13; week++) await endWeek(page);
  // No time limit: week 13 is just another week.
  await expect(page.getByTestId('week')).toHaveText('Tydzień 14');
  await expect(page.getByTestId('end-turn')).toBeEnabled();

  await page.getByTestId('nav-summary').click();
  await expect(page.getByTestId('summary')).toContainText('Bilans po 13 tygodniach');
  await expect(page.getByTestId('final-wealth')).toContainText('$');
  await shot(page, '13-summary');
  // Replacing a running career needs a second click.
  await page.getByTestId('restart').click();
  await expect(page.getByText('Obecna kariera zostanie nadpisana')).toBeVisible();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 14');
  await page.getByTestId('restart').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 1');
  expect(await amount(page, 'top-cash')).toBe(250000);
  expect(errors).toEqual([]);
});

test('same seed and same decisions give the same result', async ({ page }) => {
  const play = async () => {
    await page.goto('/');
    await putSave(page, '');
    await newGame(page, 'REPEAT');
    await trade(page, 'volta', 8);
    for (let i = 0; i < 4; i++) await endWeek(page);
    await page.getByTestId('nav-rivals').click();
    return page.getByTestId('rivals').locator('table').first().innerText();
  };
  expect(await play()).toBe(await play());
});

test('invalid orders are explained and a damaged save is refused', async ({ page }) => {
  const errors = watchErrors(page);
  await newGame(page, 'BAD');
  await page.getByTestId('nav-market').click();
  await page.getByTestId('trade-open-nord').click();
  const box = page.getByTestId('trade-nord');
  await box.getByTestId('shares-input').fill('90');
  await expect(box.getByRole('alert')).toContainText('Brakuje gotówki');
  await expect(box.getByTestId('queue-order')).toBeDisabled();
  await box.getByTestId('shares-input').fill('2.5');
  await expect(box.getByTestId('queue-order')).toBeDisabled();

  // Overwriting a save needs a second click.
  await expect(page.locator('.app')).toHaveAttribute('data-saving', 'false');
  await page.getByTestId('to-menu').click();
  await page.getByTestId('new-game').click();
  await expect(page.getByText('Nowa kariera zastąpi zapisaną rozgrywkę')).toBeVisible();

  const good = await storedSave(page);
  const bad = good.replace(/"player":\d+/, '"player":999999999');
  // A damaged write falls back to the last good state.
  await putSave(page, bad, good);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('poprzedni poprawny stan');
  await expect(page.getByTestId('continue')).toContainText('BAD');
  // With no good copy left the save is refused and explained.
  await putSave(page, bad, bad);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Suma kontrolna');
  await expect(page.getByTestId('continue')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a career past one year: history is trimmed, saving and resuming still work', async ({ page }) => {
  const errors = watchErrors(page);
  await newGame(page, 'LONG');
  await expect(page.getByTestId('balance')).toContainText('ECO-13B');
  await trade(page, 'volta', 6);
  await trade(page, 'terra', 51);
  const started = Date.now();
  for (let week = 1; week <= 54; week++) await endWeek(page);
  await expect(page.getByTestId('week')).toHaveText('Tydzień 55');
  await trade(page, 'agro', 3);
  const before = await amount(page, 'top-wealth');
  await reload(page);
  await page.getByTestId('continue').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 55');
  await expect(page.getByTestId('order-panel')).toContainText('Kup 3 ud. Agro United');
  expect(await amount(page, 'top-wealth')).toBe(before);
  await endWeek(page);
  await expect(page.locator('.app')).toHaveAttribute('data-saving', 'false');
  const saved = (await storedSave(page)).length;
  console.log(`55 tygodni w przeglądarce: ${((Date.now() - started) / 1000).toFixed(0)} s skryptem, zapis ${(saved / 1e6).toFixed(2)} MB`);
  expect(saved).toBeLessThan(8_000_000);
  for (const screen of ['overview', 'news', 'finance', 'rivals', 'map', 'company', 'summary']) {
    await page.getByTestId(`nav-${screen}`).click();
    await shot(page, `16-long-${screen}`);
  }
  await page.getByTestId('nav-finance').click();
  await expect(page.getByText('Księga zbilansowana')).toContainText('z ostatnich 52 tygodni');
  const change = (await amount(page, 'top-wealth')) - 250000;
  expect(Math.abs((await amount(page, 'sources-total')) - Math.abs(change))).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test('a save from version 0.1.0 resumes under its original balance', async ({ page }) => {
  const errors = watchErrors(page);
  const save = readFileSync(new URL('../fixtures/save-v010.json', import.meta.url), 'utf8').trim();
  await page.goto('/');
  await page.evaluate((text) => localStorage.setItem('capital-wars.save.v1', text), save);
  await page.reload();
  await expect(page.getByTestId('old-save-note')).toContainText('12 spółek');
  await page.getByTestId('continue').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 4 / 12');
  await expect(page.getByTestId('old-career')).toBeVisible();
  await expect(page.getByTestId('situation')).toHaveCount(0);
  await expect(page.getByTestId('balance')).toContainText('Klasyczny 0.1.0');
  await endWeek(page);
  await expect(page.getByTestId('week')).toHaveText('Tydzień 5 / 12');
  await page.getByTestId('nav-company').click();
  await expect(page.getByTestId('condition')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the living economy keeps producing events and warnings, and shows them up front', async ({ page }) => {
  const errors = watchErrors(page);
  await newGame(page, 'LIVING');
  await trade(page, 'nord', 2);
  await trade(page, 'atlas', 2);
  await trade(page, 'metro', 2);
  const seen = { events: 0, signals: 0, alerts: 0 };
  for (let week = 1; week <= 16; week++) {
    await endWeek(page);
    seen.events += (await page.getByTestId('event').count()) > 0 ? 1 : 0;
    seen.signals += (await page.getByTestId('signals').count()) > 0 ? 1 : 0;
    seen.alerts += await page.getByTestId('portfolio-alert').count();
    if ((await page.getByTestId('event').count()) > 1) await shot(page, '17-living-overview');
  }
  console.log(`16 tygodni: zdarzenia widoczne w ${seen.events}, sygnały w ${seen.signals}, alerty portfela w ${seen.alerts} tygodniach`);
  expect(seen.events).toBeGreaterThan(5);
  expect(seen.signals).toBeGreaterThan(5);
  expect(seen.alerts).toBeGreaterThan(0);
  // A warning or event links straight to the company.
  await page.getByTestId('nav-news').click();
  await expect(page.getByText('Popyt odbiorców końcowych')).toBeVisible();
  await shot(page, '18-living-news');
  expect(errors).toEqual([]);
});

/** A new career on the rules of 0.1.8, for scenarios written for its single market fund. */
async function worldGame(page: Page, seed: string) {
  const state = createGame({ scenarioId: 'expanded-economy', seed, turns: null, balanceVersion: 'world02' });
  await page.goto('/');
  await putSave(page, serializeSave({ state, pending: [] }));
  await page.reload();
  await page.getByTestId('continue').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 1');
}

/** A prepared career: positions arranged on the opening books. */
async function loadPrepared(page: Page, shares: Record<string, Record<string, number>>, controller?: string) {
  const state = createGame({ scenarioId: 'living-economy', seed: 'E2E-MARKET', turns: null, balanceVersion: 'corp01' });
  for (const [firm, book] of Object.entries(shares)) state.shares[firm] = book;
  if (controller) state.firms[controller].controller = 'player';
  for (const [id, amount] of [['player', 60_000_000], ['voss', 5_000_000], ['kane', 100_000_000]] as const) {
    state.accounts.external -= amount - state.accounts[id];
    state.accounts[id] = amount;
  }
  state.openingAccounts = { ...state.accounts };
  state.checkpoint = { ...state.accounts };
  state.wealthHistory = [wealthSnapshot(state, 0)];
  await page.goto('/');
  await putSave(page, serializeSave({ state, pending: [] }));
  await page.reload();
  await page.getByTestId('continue').click();
  return state;
}

async function offer(page: Page, firm: string, who: string, shares: number, price: number, side = 'Chcę kupić') {
  await page.getByTestId('nav-market').click();
  const open = page.getByTestId(`trade-open-${firm}`);
  if ((await open.getAttribute('aria-expanded')) !== 'true') await open.click();
  const box = page.getByTestId(`offer-${firm}`);
  await box.getByRole('button', { name: side }).click();
  await box.getByTestId('counterparty').selectOption(who);
  await box.getByTestId('offer-shares').fill(String(shares));
  await box.getByTestId('offer-price').fill(String(price));
  await box.getByTestId('queue-offer').click();
  await expect(box.getByRole('status')).toContainText('Oferta dodana');
}

test('a takeover bought from another investor, with the fund holding nothing', async ({ page }) => {
  const errors = watchErrors(page);
  const state = await loadPrepared(page, { terra: { player: 20, voss: 80 } });
  const value = Math.round(state.valuationHistory[0].terra.price / 100);
  await page.getByTestId('nav-market').click();
  await page.getByTestId('trade-open-terra').click();
  await expect(page.getByTestId('offer-terra')).toContainText('Eleanor Voss');
  await offer(page, 'terra', 'voss', 40, value * 2);
  await expect(page.getByTestId('offer-terra')).toContainText('Przejmiesz kontrolę');
  await shot(page, '21-offer');
  await page.getByTestId('end-turn').click();
  await expect(page.getByTestId('week-report')).toContainText('Przyjęte');
  await expect(page.getByTestId('week-report')).toContainText('Przejmujesz kontrolę nad Terra');
  await shot(page, '22-takeover-report');
  await page.getByTestId('close-report').click();
  await page.getByTestId('nav-market').click();
  await page.getByRole('button', { name: 'Terra Resources', exact: true }).first().click();
  await expect(page.getByTestId('management')).toBeVisible();
  await shot(page, '23-company-after-takeover');
  expect(errors).toEqual([]);
});

test('a counter offer arrives and can be accepted', async ({ page }) => {
  const errors = watchErrors(page);
  const state = await loadPrepared(page, { terra: { player: 20, voss: 80 } });
  const value = state.valuationHistory[0].terra.price / 100;
  let countered = false;
  for (let factor = 0.9; factor < 1.6 && !countered; factor += 0.1) {
    await loadPrepared(page, { terra: { player: 20, voss: 80 } });
    await offer(page, 'terra', 'voss', 40, Math.round(value * factor));
    await page.getByTestId('end-turn').click();
    countered = (await page.getByTestId('week-report').innerText()).includes('Kontroferta');
    await page.getByTestId('close-report').click();
  }
  expect(countered).toBe(true);
  await page.getByTestId('nav-market').click();
  await expect(page.getByTestId('offers')).toContainText('Eleanor Voss');
  await shot(page, '24-counter');
  await page.getByTestId('accept-offer').click();
  await page.getByTestId('end-turn').click();
  await expect(page.getByTestId('week-report')).toContainText('Przyjęte');
  await expect(page.getByTestId('week-report')).toContainText('Przejmujesz kontrolę');
  expect(errors).toEqual([]);
});

test('an order of an owner who loses control in the same week is cancelled and reported', async ({ page }) => {
  const errors = watchErrors(page);
  const state = await loadPrepared(page, { terra: { player: 60, kane: 40 } }, 'terra');
  await page.getByTestId('nav-market').click();
  await page.getByRole('button', { name: 'Terra Resources', exact: true }).first().click();
  const management = page.getByTestId('management');
  await management.getByTestId('limit-select').selectOption('75');
  await management.getByTestId('queue-policy').click();
  const box = page.getByTestId('offer-terra');
  await box.getByRole('button', { name: 'Chcę sprzedać' }).click();
  await box.getByTestId('counterparty').selectOption('kane');
  await box.getByTestId('offer-shares').fill('30');
  await box.getByTestId('offer-price').fill(String(Math.round(state.valuationHistory[0].terra.price / 200)));
  await box.getByTestId('queue-offer').click();
  await page.getByTestId('end-turn').click();
  await expect(page.getByTestId('cancelled-order')).toContainText('ANULOWANE');
  await shot(page, '19-cancelled-order');
  expect(errors).toEqual([]);
});

test('take a company over, invest, pay in stages, finish and see its results change', async ({ page }) => {
  const errors = watchErrors(page);
  const state = await loadPrepared(page, { terra: { marketFund: 100 } });
  await page.getByTestId('nav-empire').click();
  await expect(page.getByTestId('empire')).toContainText('Nie kontrolujesz jeszcze żadnej spółki');
  await shot(page, '25-empire-empty');
  // The takeover: a negotiated block from the market fund.
  await offer(page, 'terra', 'marketFund', 60, Math.round((state.valuationHistory[0].terra.price * 1.3) / 100));
  await endWeek(page);
  await page.getByTestId('nav-empire').click();
  await expect(page.getByTestId('empire')).toContainText('Terra Resources');
  const center = page.getByTestId('command-center');
  // The autonomous board had already started a project; the new owner drops it.
  if ((await center.getByTestId('project').count()) > 0) {
    await center.getByTestId('cancel-project').click();
    await center.getByTestId('cancel-project').click();
    await endWeek(page);
    await page.getByTestId('nav-empire').click();
  }
  await center.getByTestId('analyse-automation').click();
  await expect(center.getByTestId('analysis')).toContainText('Bazowy');
  await expect(center.getByTestId('analysis')).toContainText('płaca na jednostkę');
  await shot(page, '26-empire-analysis');
  await center.getByTestId('start-project').click();
  await expect(page.getByTestId('order-panel')).toContainText('Inwestycja Terra Resources');
  await endWeek(page);
  await page.getByTestId('nav-empire').click();
  await expect(center.getByTestId('project')).toContainText('W trakcie');
  await expect(center.getByTestId('project')).toContainText('zapłacono');
  await shot(page, '27-empire-project');
  for (let week = 0; week < 20 && (await page.getByTestId('command-center').getByTestId('project').count()) > 0; week++) {
    await endWeek(page);
    await page.getByTestId('nav-empire').click();
  }
  await expect(center.getByTestId('investments')).toContainText('Automatyzacja — ukończony');
  await page.getByTestId('nav-news').click();
  await expect(page.getByText('Terra Resources: ukończono — automatyzacja')).toBeVisible();
  await page.getByTestId('nav-empire').click();
  await page.getByTestId('empire').getByRole('button', { name: 'Terra Resources', exact: true }).click();
  await expect(page.getByTestId('infrastructure')).toContainText('automatyzacja 1');
  await expect(page.getByTestId('infrastructure')).toContainText('płaca na jednostkę 585 $');
  await shot(page, '28-company-after-automation');
  await reload(page);
  await page.getByTestId('continue').click();
  await page.getByTestId('nav-empire').click();
  await expect(page.getByTestId('empire')).toContainText('Terra Resources');
  expect(errors).toEqual([]);
});

test('the price follows the quantity, and a large block can be bought for certain', async ({ page }) => {
  const errors = watchErrors(page);
  await worldGame(page, 'PRICE');
  await page.getByTestId('nav-market').click();
  await page.getByTestId('trade-open-terra').click();
  const box = page.getByTestId('trade-terra');
  const limit = () => box.getByTestId('limit-input').inputValue().then(Number);
  const small = await limit();
  await box.getByRole('button', { name: '30', exact: true }).click();
  expect(await limit()).toBeGreaterThan(small);
  await expect(box.getByTestId('trade-estimate')).toContainText('za 30 ud.');
  await expect(box.getByTestId('short-supply')).toHaveCount(0);
  await box.getByTestId('shares-input').fill('45');
  await expect(box.getByTestId('short-supply')).toContainText('30 z 45');
  // A hand-typed price stays until automatic pricing is asked for again.
  await box.getByTestId('limit-input').fill('1700');
  await box.getByTestId('shares-input').fill('20');
  expect(await limit()).toBe(1700);
  await box.getByRole('button', { name: 'Dobierz automatycznie' }).click();
  await box.getByTestId('to-control').click();
  await shot(page, '29-auto-price');
  await box.getByTestId('buy-block').click();
  await page.getByTestId('end-turn').click();
  await expect(page.getByTestId('week-report')).toContainText('Przyjęte');
  await expect(page.getByTestId('week-report')).toContainText('Przejmujesz kontrolę nad Terra');
  expect(errors).toEqual([]);
});

test('a career from 0.1.3 continues without investments', async ({ page }) => {
  const errors = watchErrors(page);
  const save = readFileSync(new URL('../fixtures/save-v013.json', import.meta.url), 'utf8').trim();
  await page.goto('/');
  await page.evaluate((text) => localStorage.setItem('capital-wars.save.v1', text), save);
  await page.reload();
  await expect(page.getByTestId('old-save-note')).toContainText('12 spółek');
  await page.getByTestId('continue').click();
  await expect(page.getByTestId('nav-empire')).toHaveCount(0);
  await endWeek(page);
  expect(errors).toEqual([]);
});

test('a career from 0.1.1 is kept apart when a new one is started', async ({ page }) => {
  const errors = watchErrors(page);
  const save = readFileSync(new URL('../fixtures/save-v011.json', import.meta.url), 'utf8').trim();
  await page.goto('/');
  await page.evaluate((text) => localStorage.setItem('capital-wars.save.v1', text), save);
  await page.reload();
  await expect(page.getByTestId('old-save-note')).toBeVisible();
  await shot(page, '20-old-save');
  await page.getByTestId('seed').fill('FRESH');
  await page.getByTestId('new-game').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 1');
  await endWeek(page);
  await page.getByTestId('to-menu').click();
  await expect(page.getByTestId('continue-kept')).toContainText('tydzień 60');
  await page.getByTestId('continue-kept').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 60');
  await endWeek(page);
  await page.getByTestId('to-menu').click();
  // Each career is saved in its own place.
  await expect(page.getByTestId('continue-kept')).toContainText('tydzień 61');
  await expect(page.getByTestId('continue')).toContainText('tydzień 2');
  expect(errors).toEqual([]);
});

test('the large world: search, filters, a small takeover and fifteen competitors', async ({ page }) => {
  const errors = watchErrors(page);
  await worldGame(page, 'WIDE');
  await page.getByTestId('nav-market').click();
  const rows = page.locator('table.market tbody tr');
  await expect(rows).toHaveCount(48);
  await page.getByTestId('market-search').fill('union');
  await expect(rows).toHaveCount(1);
  await page.getByTestId('market-search').fill('');
  await page.getByRole('button', { name: 'Obserwuj Crown Refining' }).click();
  await page.getByTestId('only-watched').click();
  await expect(rows).toHaveCount(1);
  await page.getByTestId('only-affordable').click();
  expect(await rows.count()).toBeGreaterThanOrEqual(10);
  await shot(page, '30-affordable');
  await page.getByTestId('trade-open-crownref').click();
  await page.getByTestId('trade-crownref').getByTestId('to-control').click();
  await page.getByTestId('trade-crownref').getByTestId('buy-block').click();
  await page.getByTestId('end-turn').click();
  await expect(page.getByTestId('week-report')).toContainText('Przejmujesz kontrolę nad Crown Refining');
  await page.getByTestId('close-report').click();
  await page.getByTestId('nav-market').click();
  await page.getByTestId('only-mine').click();
  await expect(rows).toHaveCount(1);
  await page.getByTestId('nav-company').click();
  await page.getByTestId('nav-empire').click();
  await expect(page.getByTestId('empire')).toContainText('Crown Refining');
  await page.getByTestId('nav-rivals').click();
  for (const name of ['Marcus Kane', 'Richard Hale', 'Dante Cross', 'Nadia Brandt', 'Priya Raman', 'Camille Duval']) {
    await expect(page.getByTestId('rivals')).toContainText(name);
  }
  await shot(page, '31-rivals');
  await page.getByTestId('nav-map').click();
  await page.getByTestId('sector-automotive').click();
  await expect(page.getByTestId('node-details')).toContainText('Monarch Vehicles');
  await shot(page, '32-map-sectors');
  expect(errors).toEqual([]);
});

test('an investment orders real supplies, producers deliver and the company changes', async ({ page }) => {
  const errors = watchErrors(page);
  const state = createGame({ scenarioId: 'expanded-economy', seed: 'E2E-SUPPLY', turns: null, balanceVersion: 'world02' });
  state.shares.crownref = { marketFund: 100 };
  for (const [id, amount] of [['player', 80_000_000], ['crownref', 60_000_000]] as const) {
    state.accounts.external -= amount - state.accounts[id];
    state.accounts[id] = amount;
  }
  state.firms.crownref.bookEquityBase += 60_000_000 - state.openingAccounts.crownref;
  for (const r of state.firms.crownref.reports) r.bookEquity += 60_000_000 - state.openingAccounts.crownref;
  state.openingAccounts = { ...state.accounts };
  state.checkpoint = { ...state.accounts };
  state.wealthHistory = [wealthSnapshot(state, 0)];
  await page.goto('/');
  await putSave(page, serializeSave({ state, pending: [] }));
  await page.reload();
  await page.getByTestId('continue').click();
  // Take the company over with a block from the fund.
  await page.getByTestId('nav-market').click();
  await page.getByTestId('trade-open-crownref').click();
  await page.getByTestId('trade-crownref').getByTestId('to-control').click();
  await page.getByTestId('trade-crownref').getByTestId('buy-block').click();
  await endWeek(page);
  await page.getByTestId('nav-empire').click();
  const center = page.getByTestId('command-center');
  if ((await center.getByTestId('project').count()) > 0) {
    await center.getByTestId('cancel-project').click();
    await center.getByTestId('cancel-project').click();
    await endWeek(page);
    await page.getByTestId('nav-empire').click();
  }
  await center.getByTestId('analyse-automation').click();
  await expect(center.getByTestId('supply-risk')).toContainText('Elektronika');
  await expect(center.getByTestId('analysis')).toContainText('przy odbiorze');
  await shot(page, '40-supply-risk');
  await center.getByTestId('start-project').click();
  await endWeek(page);
  await page.getByTestId('nav-empire').click();
  await expect(center.getByTestId('materials')).toContainText('Oczekuje');
  await endWeek(page);
  await page.getByTestId('nav-empire').click();
  await expect(center.getByTestId('materials')).toContainText('Częściowo');
  await expect(center.getByTestId('project')).toContainText('Prognoza kosztu');
  await shot(page, '41-supply-project');
  await page.getByTestId('nav-economy').click();
  await expect(page.getByTestId('backlog')).toContainText('Elektronika');
  await expect(page.getByTestId('economy')).toContainText('Realna konsumpcja');
  await shot(page, '42-economy');
  // A producer shows what investment projects bought from it.
  await page.getByTestId('nav-company').click();
  await page.getByRole('combobox', { name: 'Wybierz spółkę' }).selectOption('quantum');
  await expect(page.getByTestId('demand')).toContainText('Dostawy inwestycyjne tej spółki');
  await shot(page, '43-supplier');
  for (let week = 0; week < 30; week++) {
    await page.getByTestId('nav-empire').click();
    if ((await center.getByTestId('project').count()) === 0) break;
    const raise = center.getByTestId('raise-budget');
    if ((await raise.count()) > 0) await raise.click();
    await endWeek(page);
  }
  await expect(center.getByTestId('investments')).toContainText('Automatyzacja — ukończony');
  await page.getByTestId('empire').getByRole('button', { name: 'Crown Refining', exact: true }).click();
  await expect(page.getByTestId('infrastructure')).toContainText('automatyzacja 1');
  await shot(page, '44-after');
  await reload(page);
  await page.getByTestId('continue').click();
  await page.getByTestId('nav-empire').click();
  await expect(page.getByTestId('empire')).toContainText('Crown Refining');
  expect(errors).toEqual([]);
});

test('take a small company over, modernise it, cut its price and win customers', async ({ page }) => {
  const errors = watchErrors(page);
  const state = createGame({ scenarioId: 'expanded-economy', seed: 'E2E-PRICE', turns: null, balanceVersion: 'world02' });
  state.shares.evergreen = { marketFund: 100 };
  for (const [id, amount] of [['player', 80_000_000], ['evergreen', 50_000_000]] as const) {
    state.accounts.external -= amount - state.accounts[id];
    state.accounts[id] = amount;
  }
  state.firms.evergreen.bookEquityBase += 50_000_000 - state.openingAccounts.evergreen;
  for (const r of state.firms.evergreen.reports) r.bookEquity += 50_000_000 - state.openingAccounts.evergreen;
  state.openingAccounts = { ...state.accounts };
  state.checkpoint = { ...state.accounts };
  state.wealthHistory = [wealthSnapshot(state, 0)];
  await page.goto('/');
  await putSave(page, serializeSave({ state, pending: [] }));
  await page.reload();
  await page.getByTestId('continue').click();
  await page.getByTestId('nav-market').click();
  await page.getByTestId('trade-open-evergreen').click();
  await page.getByTestId('trade-evergreen').getByTestId('to-control').click();
  await page.getByTestId('trade-evergreen').getByTestId('buy-block').click();
  await endWeek(page);

  const share = async () => {
    await page.getByTestId('nav-competition').click();
    await page.getByTestId('market-food').click();
    const cell = page.getByTestId('rivals-table').locator('tbody tr', { hasText: 'Evergreen' }).locator('td').nth(3);
    return Number((await cell.innerText()).split('%')[0].replace(',', '.'));
  };
  await page.getByTestId('nav-empire').click();
  const center = page.getByTestId('command-center');
  const setPrice = async (factor: number) => {
    await page.getByTestId('nav-empire').click();
    await center.getByTestId('pricing-select').selectOption('manual');
    await center.getByTestId('price-input').fill(String(Math.round((state.prices.food * factor) / 100)));
  };
  // First a dear offer: customers leave.
  await setPrice(1.2);
  await center.getByTestId('queue-policy').click();
  for (let week = 0; week < 3; week++) await endWeek(page);
  const before = await share();
  await page.getByTestId('nav-empire').click();
  if ((await center.getByTestId('project').count()) === 0) {
    await center.getByTestId('analyse-automation').click();
    await center.getByTestId('start-project').click();
  }
  await setPrice(0.9);
  await expect(center.getByTestId('price-forecast')).toContainText('Marża na jednostce');
  await center.getByTestId('supplier-energy').selectOption('nord');
  await shot(page, '50-pricing');
  await center.getByTestId('queue-policy').click();
  for (let week = 0; week < 3; week++) await endWeek(page);
  const after = await share();
  expect(after).toBeGreaterThan(before);
  await shot(page, '51-competition');
  await page.getByTestId('rivals-table').getByRole('button', { name: 'Evergreen Agriculture' }).click();
  await expect(page.getByTestId('position')).toContainText('Ręczna');
  await expect(page.getByTestId('position')).toContainText('Udział w rynku');
  await shot(page, '52-position');
  await reload(page);
  await page.getByTestId('continue').click();
  await page.getByTestId('nav-empire').click();
  await expect(page.getByTestId('empire')).toContainText('udział');
  console.log(`udział Evergreen: ${before}% → ${after}%`);
  expect(errors).toEqual([]);
});

test('found a company, build it from real deliveries, sell its goods and take it public', async ({ page }) => {
  const errors = watchErrors(page);
  const state = createGame({ scenarioId: 'expanded-economy', seed: 'E2E-FOUND', turns: null });
  state.accounts.external -= 80_000_000 - state.accounts.player;
  state.accounts.player = 80_000_000;
  state.openingAccounts = { ...state.accounts };
  state.checkpoint = { ...state.accounts };
  state.wealthHistory = [wealthSnapshot(state, 0)];
  await page.goto('/');
  await putSave(page, serializeSave({ state, pending: [] }));
  await page.reload();
  await page.getByTestId('continue').click();
  await page.getByTestId('nav-business').click();
  await page.getByTestId('found-name').fill('Polna Spiżarnia');
  await expect(page.getByTestId('found-preview')).toContainText('Cały kapitał');
  await shot(page, '60-founder');
  await page.getByTestId('queue-found').click();
  await endWeek(page);
  await page.getByTestId('nav-business').click();
  await expect(page.getByTestId('ventures')).toContainText('W budowie');
  await page.getByTestId('nav-empire').click();
  await expect(page.getByTestId('empire-building')).toContainText('Polna Spiżarnia');
  await endWeek(page);
  await endWeek(page);
  await page.getByTestId('nav-competition').click();
  await page.getByTestId('market-food').click();
  await expect(page.getByTestId('entrants')).toContainText('Polna Spiżarnia');
  for (let week = 0; week < 20; week++) {
    await page.getByTestId('nav-business').click();
    if ((await page.getByTestId('venture-Polna Spiżarnia').count()) === 0) break;
    const fund = page.getByTestId('fund-venture');
    if ((await fund.count()) > 0) await fund.click();
    await endWeek(page);
  }
  // Operating, private, selling its goods.
  await endWeek(page);
  await page.getByTestId('nav-competition').click();
  await page.getByTestId('market-food').click();
  await expect(page.getByTestId('rivals-table')).toContainText('Polna Spiżarnia');
  await shot(page, '61-new-competitor');
  await page.getByTestId('rivals-table').getByRole('button', { name: 'Polna Spiżarnia' }).click();
  await expect(page.getByTestId('desk')).toContainText('Spółka niepubliczna');
  await expect(page.getByTestId('position')).toContainText('Udział w rynku');
  for (let week = 0; week < 8; week++) await endWeek(page);
  await page.getByTestId('nav-company').click();
  const form = page.locator('[data-testid^="offering-x"]');
  await expect(form.getByTestId('dilution')).toContainText('Udziałów');
  await form.getByTestId('queue-offering').click();
  await shot(page, '62-listing');
  await endWeek(page);
  await endWeek(page);
  await page.getByTestId('nav-business').click();
  await expect(page.getByTestId('offerings')).toContainText(/Zakończona|Nieudana/);
  await shot(page, '63-offering-result');
  await reload(page);
  await page.getByTestId('continue').click();
  await page.getByTestId('nav-business').click();
  await expect(page.getByTestId('business')).toContainText('49');
  expect(errors).toEqual([]);
});

test('a take-over bid to several shareholders hands over control', async ({ page }) => {
  const errors = watchErrors(page);
  const state = createGame({ scenarioId: 'expanded-economy', seed: 'E2E-BID', turns: null, balanceVersion: 'world02' });
  state.shares.evergreen = { marketFund: 40, voss: 35, kane: 25 };
  state.accounts.external -= 100_000_000 - state.accounts.player;
  state.accounts.player = 100_000_000;
  state.openingAccounts = { ...state.accounts };
  state.checkpoint = { ...state.accounts };
  state.wealthHistory = [wealthSnapshot(state, 0)];
  await page.goto('/');
  await putSave(page, serializeSave({ state, pending: [] }));
  await page.reload();
  await page.getByTestId('continue').click();
  await page.getByTestId('nav-market').click();
  await page.getByTestId('trade-open-evergreen').click();
  const form = page.getByTestId('tender-evergreen');
  await form.getByTestId('tender-shares').fill('80');
  await form.getByTestId('tender-min').fill('51');
  await form.getByTestId('tender-price').fill(String(Math.round((state.valuationHistory[0].evergreen.price * 1.8) / 100)));
  await expect(form.getByTestId('tender-fund')).toContainText('40 z 40');
  await shot(page, '64-tender');
  await form.getByTestId('queue-tender').click();
  await endWeek(page);
  await endWeek(page);
  await page.getByTestId('nav-market').click();
  await expect(page.getByTestId('tenders').first()).toContainText('Rozliczone');
  await page.getByTestId('nav-empire').click();
  await expect(page.getByTestId('empire')).toContainText('Evergreen');
  await expect(page.getByTestId('empire')).toContainText('zarząd pełny');
  await expect(page.getByTestId('board-areas')).toContainText('Czym zajmuje się zarząd');
  await shot(page, '65-after-bid');
  expect(errors).toEqual([]);
});

test('the circulation of money: buy a company by bid from institutions and follow the money', async ({ page }) => {
  const errors = watchErrors(page);
  const state = createGame({ scenarioId: 'expanded-economy', seed: 'E2E-FLOW', turns: null });
  state.accounts.external -= 100_000_000 - state.accounts.player;
  state.accounts.player = 100_000_000;
  state.openingAccounts = { ...state.accounts };
  state.checkpoint = { ...state.accounts };
  state.wealthHistory = [wealthSnapshot(state, 0)];
  await page.goto('/');
  await putSave(page, serializeSave({ state, pending: [] }));
  await page.reload();
  await page.getByTestId('continue').click();
  await page.getByTestId('nav-market').click();
  await page.getByTestId('trade-open-evergreen').click();
  await expect(page.getByTestId('savings-quotes')).toBeVisible();
  await expect(page.getByTestId('counterparty')).toContainText('Fundusz oszczędnościowy');
  const form = page.getByTestId('tender-evergreen');
  await expect(form.getByTestId('tender-savingsFund')).toContainText('50 ud.');
  await expect(form.getByTestId('tender-hint')).toContainText('od ceny');
  await form.getByTestId('tender-shares').fill('60');
  await form.getByTestId('tender-min').fill('51');
  await form.getByTestId('tender-price').fill(String(Math.round((state.valuationHistory[0].evergreen.price * 1.35) / 100)));
  await shot(page, '70-bid-institutions');
  await form.getByTestId('queue-tender').click();
  for (let week = 0; week < 6; week++) await endWeek(page);
  await page.getByTestId('nav-empire').click();
  await expect(page.getByTestId('empire')).toContainText('Evergreen');
  await page.getByTestId('nav-economy').click();
  await expect(page.getByTestId('households')).toContainText('Dochody kapitałowe');
  await expect(page.getByTestId('balances')).toContainText('Zagranica');
  await expect(page.getByTestId('foreign')).toContainText('Saldo kraju');
  await expect(page.getByTestId('savings-fund')).toContainText('Wypłacone gospodarstwom');
  await expect(page.getByTestId('ownership-map')).toContainText('Animator rynku');
  await shot(page, '71-economy');
  await page.getByTestId('nav-finance').click();
  await expect(page.getByTestId('capital-result')).toContainText('Gotówka zarezerwowana');
  await expect(page.getByText('Księga zbilansowana')).toBeVisible();
  await shot(page, '72-finance');
  await reload(page);
  await page.getByTestId('continue').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 7');
  expect(errors).toEqual([]);
});

for (const [label, width, height] of [['phone', 390, 844], ['laptop', 1280, 720]] as const) {
  test(`layout has no horizontal page scroll on a ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await newGame(page, 'SIZE');
    for (const screen of ['overview', 'empire', 'market', 'company', 'business', 'competition', 'economy', 'map', 'news', 'rivals', 'finance']) {
      await page.getByTestId(`nav-${screen}`).click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, screen).toBeLessThanOrEqual(1);
      await shot(page, `${label}-${screen}`);
    }
    // The main action of the market is reachable without scrolling sideways.
    await page.getByTestId('nav-market').click();
    const button = await page.getByTestId('trade-open-horizon').boundingBox();
    expect(button!.x + button!.width).toBeLessThanOrEqual(width);
  });
}
