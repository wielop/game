import { expect, test, type Page } from '@playwright/test';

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

async function newGame(page: Page, seed: string) {
  await page.goto('/');
  await page.getByTestId('seed').fill(seed);
  await page.getByTestId('new-game').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 1 / 12');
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

test('a full 12 week game: trade, control, analyse, finish, restart', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Usuń zlecenie: Kup 5 ud. Titan Mining' }).click();
  await expect(page.getByTestId('order-panel')).not.toContainText('Titan Mining');
  // Take control of a small company before the monopolist does.
  await trade(page, 'terra', 51);
  const planned = await amount(page, 'cash-after');
  await page.getByTestId('end-turn').click();
  await expect(page.getByTestId('week-report')).toContainText('Twoje zlecenia');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/14-report-week1.png`, animations: 'disabled' });
  await page.getByTestId('close-report').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 2 / 12');
  // Cash = planned cash after trades + dividends received.
  expect(await amount(page, 'top-cash')).toBeGreaterThanOrEqual(planned);
  await shot(page, '03-week2-overview');

  await endWeek(page);
  await expect(page.getByTestId('week')).toHaveText('Tydzień 3 / 12');

  // Week 3: manage it, read the warning, run the shock simulator.
  await page.getByTestId('nav-market').click();
  await page.getByRole('button', { name: 'Terra Resources', exact: true }).first().click();
  const management = page.getByTestId('management');
  const controlled = await management.isVisible();
  if (controlled) {
    await management.getByTestId('dividend-select').selectOption('maximize');
    await management.getByTestId('queue-policy').click();
    await expect(page.getByTestId('order-panel')).toContainText('Zarząd Terra Resources');
  }
  expect(controlled, 'the player should control Terra after buying 51 shares').toBe(true);
  await shot(page, '04-company-control');
  await page.getByTestId('nav-news').click();
  await expect(page.getByText('podwyższone ryzyko awarii Nord Energy').first()).toBeVisible();
  await page.getByTestId('nav-map').click();
  await page.getByTestId('node-atlas').click();
  await expect(page.getByTestId('node-details')).toContainText('Atlas Steel');
  await page.getByTestId('simulate').click();
  await expect(page.getByTestId('projection')).toContainText('Prognoza');
  await shot(page, '05-map-simulation');

  // Double click resolves only one week.
  await page.getByTestId('end-turn').dblclick();
  await expect(page.getByTestId('week-report')).toBeVisible();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 4 / 12');
  await page.getByTestId('close-report').click();

  // Save and resume, including a prepared but unresolved order.
  await trade(page, 'greenfield', 4);
  const before = { cash: await amount(page, 'top-cash'), wealth: await amount(page, 'top-wealth') };
  await page.reload();
  await page.getByTestId('continue').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 4 / 12');
  await expect(page.getByTestId('order-panel')).toContainText('Kup 4 ud. Greenfield');
  expect(await amount(page, 'top-cash')).toBe(before.cash);
  expect(await amount(page, 'top-wealth')).toBe(before.wealth);

  await endWeek(page); // week 4: the failure
  await expect(page.getByTestId('week')).toHaveText('Tydzień 5 / 12');
  await expect(page.getByText('Awaria w Nord Energy').first()).toBeVisible();
  await shot(page, '06-crisis-overview');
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
  await shot(page, '10-finance');
  await page.getByTestId('nav-company').click();
  await shot(page, '11-company');

  for (let week = 6; week <= 11; week++) await endWeek(page);
  await expect(page.getByTestId('week')).toHaveText('Tydzień 12 / 12');
  await page.getByTestId('end-turn').click();
  await expect(page.getByTestId('week-report')).toBeVisible();
  await shot(page, '12-last-report');
  await page.getByTestId('close-report').click();

  await expect(page.getByTestId('summary')).toBeVisible();
  await expect(page.getByTestId('final-wealth')).toContainText('$');
  await expect(page.getByTestId('week')).toHaveText('Rozgrywka zakończona');
  await expect(page.getByTestId('end-turn')).toHaveCount(0);
  await shot(page, '13-summary');
  await page.getByTestId('nav-market').click();
  await expect(page.getByTestId('trade-open-nord')).toBeDisabled();

  // Resume a finished game, then start another.
  await page.reload();
  await page.getByTestId('continue').click();
  await expect(page.getByTestId('summary')).toBeVisible();
  await page.getByTestId('restart').click();
  await expect(page.getByTestId('week')).toHaveText('Tydzień 1 / 12');
  expect(await amount(page, 'top-cash')).toBe(250000);
  expect(errors).toEqual([]);
});

test('same seed and same decisions give the same result', async ({ page }) => {
  const play = async () => {
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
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
  await page.getByTestId('to-menu').click();
  await page.getByTestId('new-game').click();
  await expect(page.getByText('Nowa gra zastąpi zapisaną rozgrywkę')).toBeVisible();

  await page.evaluate(() => {
    const key = 'capital-wars.save.v1';
    localStorage.setItem(key, localStorage.getItem(key)!.replace(/"player":\d+/, '"player":999999999'));
  });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Suma kontrolna');
  await expect(page.getByTestId('continue')).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const [label, width, height] of [['phone', 390, 844], ['laptop', 1280, 720]] as const) {
  test(`layout has no horizontal page scroll on a ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await newGame(page, 'SIZE');
    for (const screen of ['overview', 'market', 'company', 'map', 'news', 'rivals', 'finance']) {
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
