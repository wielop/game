/** FIN-01 in the browser: the five paths of credit and savings. */
import { expect, test, type Page } from '@playwright/test';
import { balanceOf } from '../../src/engine/config/versions';
import { quoteProject } from '../../src/engine/corp/projects';
import { bestBank } from '../../src/engine/finance/credit';
import { createLoan } from '../../src/engine/finance/settle';
import { investorWealth, wealthSnapshot } from '../../src/engine/scoring';
import { serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { GameState } from '../../src/engine/types';
import { publicView } from '../../src/engine/view';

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

/** Opens a prepared career. */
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
  await expect(page.getByTestId('balance')).toContainText('FIN-01');
}

async function endWeek(page: Page, weeks = 1) {
  for (let i = 0; i < weeks; i++) {
    await page.getByTestId('end-turn').click();
    await expect(page.getByTestId('week-report')).toBeVisible();
    await page.getByTestId('close-report').click();
  }
}

/** Money and shares arranged on the opening books. */
function prepare(seed: string, cash: number, shares: Record<string, number> = {}): GameState {
  const s = createGame({ scenarioId: 'expanded-economy', seed, turns: null });
  s.accounts.external -= cash - s.accounts.player;
  s.accounts.player = cash;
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

test('an investment loan pays for a project: deliveries, completion and repayment', async ({ page }) => {
  const errors = watchErrors(page);
  const own = ['evergreen', 'volta', 'crownref', 'terra', 'nord', 'titan', 'agro', 'greenfield'];
  let state = prepare('E2E-LOAN', 40_000_000, Object.fromEntries(own.map((id) => [id, 60])));
  for (let i = 0; i < 14; i++) state = resolveTurn(state, []);
  const rules = balanceOf(state);
  // A company a bank will lend to for its automation.
  const found = own.flatMap((id) => {
    const quote = quoteProject(rules, state.firms[id], 'automation');
    if ('reason' in quote || state.firms[id].controller !== 'player' || state.firms[id].corp!.projects.some((p) => p.closed === undefined)) return [];
    const amount = Math.round(quote.cost / 300) * 100;
    const best = bestBank(rules, publicView(state), { borrower: id, amount, term: 26, purpose: 'investment', collateral: [] });
    return best ? [{ id, amount, bank: best.bank }] : [];
  })[0];
  expect(found).toBeDefined();
  await open(page, state);
  await page.getByTestId('nav-financing').click();
  await page.getByTestId('fin-borrow').click();
  await page.getByTestId('borrower').selectOption(found.id);
  await page.getByTestId('loan-amount').fill(String(found.amount / 100));
  await page.getByTestId('loan-term').selectOption('26');
  await expect(page.getByTestId(`decision-${found.bank}`)).toContainText('Zgoda');
  await shot(page, '90-company-loan');
  await page.getByTestId(`queue-borrow-${found.bank}`).click();
  await page.getByTestId('nav-empire').click();
  await page.getByTestId(`manage-${found.id}`).click();
  const center = page.getByTestId('command-center');
  await center.getByTestId('analyse-automation').click();
  await center.getByTestId('start-project').click();
  await endWeek(page);
  await page.getByTestId('nav-empire').click();
  await page.getByTestId(`manage-${found.id}`).click();
  await expect(page.getByTestId('company-debt')).toContainText('spłaca terminowo');
  await expect(center.getByTestId('project')).toHaveCount(1);
  for (let week = 0; week < 25; week++) {
    await page.getByTestId('nav-empire').click();
    await page.getByTestId(`manage-${found.id}`).click();
    if ((await center.getByTestId('project').count()) === 0) break;
    await endWeek(page);
  }
  await expect(center.getByTestId('project')).toHaveCount(0);
  await shot(page, '91-project-done');
  await endWeek(page, 3);
  await page.getByTestId('nav-financing').click();
  await page.getByTestId('fin-debts').click();
  const repay = page.getByTestId('liabilities').locator('[data-testid^="repay-"]');
  if (await repay.count()) {
    await repay.first().click();
    await endWeek(page);
  }
  await page.getByTestId('nav-empire').click();
  await expect(page.getByTestId('company-debt').locator('tbody tr', { hasText: 'bez długu' }).first()).toBeVisible();
  await page.getByTestId('nav-finance').click();
  await expect(page.getByText('Księga zbilansowana')).toBeVisible();
  expect(errors).toEqual([]);
});

test('an investor borrows against shares, buys more and services the debt', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, prepare('E2E-LEVER', 10_000_000, { evergreen: 28 }));
  await page.getByTestId('nav-financing').click();
  await page.getByTestId('fin-borrow').click();
  await page.getByTestId('loan-amount').fill('6000');
  await page.getByTestId('pledge-all-evergreen').click();
  await expect(page.getByTestId('decision-unionBank')).toContainText('Zgoda');
  await page.getByTestId('queue-borrow-unionBank').click();
  await endWeek(page);
  await page.getByTestId('nav-market').click();
  await page.getByTestId('trade-open-evergreen').click();
  const box = page.getByTestId('trade-evergreen');
  // Pledged shares cannot be sold.
  await box.getByRole('button', { name: 'Sprzedaż' }).click();
  await expect(box.getByRole('alert')).toContainText('posiadasz');
  await box.getByRole('button', { name: 'Kupno' }).click();
  await box.getByTestId('shares-input').fill('5');
  await box.getByTestId('queue-order').click();
  await endWeek(page, 3);
  await page.getByTestId('nav-financing').click();
  await page.getByTestId('fin-debts').click();
  await expect(page.getByTestId('liabilities')).toContainText('Spłacany');
  await expect(page.getByTestId('liabilities')).toContainText('z 6 000 $');
  await expect(page.getByTestId('collateral')).toContainText('28 ud.');
  await shot(page, '92-debts');
  await page.getByTestId('nav-finance').click();
  await expect(page.getByTestId('credit-result')).toContainText('Koszty odsetkowe');
  await expect(page.getByTestId('wealth-sources')).toContainText('Kredyty, lokaty i pożyczki');
  expect(errors).toEqual([]);
});

test('the player lends: offer, acceptance, interest and repayment of the principal', async ({ page }) => {
  const errors = watchErrors(page);
  const state = prepare('E2E-LEND', 20_000_000);
  state.finance!.applications.push({
    id: 'A0-e2e', borrower: 'voss', by: 'voss', amount: 1_000_000, term: 13, purpose: 'shares', maxRate: 0.6, collateral: [], made: 0, expires: 9, status: 'open',
  });
  await open(page, state);
  await page.getByTestId('nav-financing').click();
  await page.getByTestId('fin-market').click();
  const card = page.getByTestId('application').filter({ hasText: 'Eleanor Voss' });
  await card.getByTestId('lend-rate').fill('5');
  await card.getByTestId('queue-lend').click();
  await shot(page, '93-offer');
  await endWeek(page, 2);
  await page.getByTestId('nav-financing').click();
  await page.getByTestId('fin-market').click();
  await expect(page.getByTestId('claims')).toContainText('Eleanor Voss');
  await shot(page, '94-claim');
  await endWeek(page, 14);
  await page.getByTestId('nav-financing').click();
  await page.getByTestId('fin-market').click();
  await expect(page.getByTestId('claims')).toContainText('spłacony');
  await page.getByTestId('nav-finance').click();
  await expect(page.getByTestId('credit-result')).not.toContainText('Przychody odsetkowe0 $');
  expect(errors).toEqual([]);
});

test('a term deposit funds the bank and is paid with interest when due', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, prepare('E2E-SAVE', 25_000_000));
  await page.getByTestId('nav-financing').click();
  await page.getByTestId('deposit-amount').fill('50000');
  await page.getByTestId('queue-deposit').click();
  await endWeek(page);
  await page.getByTestId('nav-financing').click();
  await expect(page.getByTestId('deposits')).toContainText('50 000 $');
  await expect(page.getByTestId('bank-unionBank')).toContainText('Lokaty klientów z odsetkami−50 000 $');
  await shot(page, '95-deposit');
  await endWeek(page, 13);
  await page.getByTestId('nav-financing').click();
  await expect(page.getByTestId('deposits')).toContainText('Nie masz lokat');
  await page.getByTestId('nav-finance').click();
  await expect(page.getByTestId('credit-result')).toContainText('Lokaty (0)');
  await expect(page.getByText('Księga zbilansowana')).toBeVisible();
  expect(errors).toEqual([]);
});

test('an unpaid loan goes late, defaults and costs the pledged shares and further credit', async ({ page }) => {
  const errors = watchErrors(page);
  const state = prepare('E2E-DEFAULT', 100_000, { evergreen: 60 });
  state.turn = 0;
  const loan = createLoan(state, { lender: 'voss', borrower: 'player', amount: 100_000, rate: 0.4, term: 13, purpose: 'shares', collateral: [{ owner: 'player', firmId: 'evergreen', shares: 60 }] }, []);
  state.turn = 1;
  loan.principal = loan.outstanding = 40_000_000;
  loan.made = 0;
  state.wealthHistory = [{ week: 0, values: { ...state.wealthHistory[0].values, player: investorWealth(state, 'player') } }];
  await open(page, state);
  await endWeek(page);
  await page.getByTestId('nav-financing').click();
  await page.getByTestId('fin-debts').click();
  await expect(page.getByTestId('liabilities')).toContainText('Zaległy');
  await shot(page, '96-late');
  await endWeek(page, 3);
  await page.getByTestId('nav-financing').click();
  await page.getByTestId('fin-debts').click();
  await expect(page.getByTestId('liabilities')).toContainText('Niewykonany');
  await shot(page, '97-default');
  await page.getByTestId('fin-borrow').click();
  await expect(page.getByTestId('decision-sterlingCapital')).toContainText('niewykonany');
  await page.getByTestId('nav-empire').click();
  await expect(page.getByTestId('empire')).toContainText('Nie kontrolujesz');
  await page.getByTestId('nav-news').click();
  await expect(page.getByText('Egzekucja zabezpieczenia', { exact: false }).first()).toBeVisible();
  await page.getByTestId('nav-prospects').click();
  await expect(page.getByTestId('prospect')).toHaveCount(15);
  await shot(page, '98-prospects');
  expect(errors).toEqual([]);
});
