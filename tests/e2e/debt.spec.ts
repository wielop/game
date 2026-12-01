/** FIN-07 in the browser: the five paths of the market in claims. */
import { expect, test, type Page } from '@playwright/test';
import { balanceOf } from '../../src/engine/config/versions';
import { syncContracts } from '../../src/engine/contracts/books';
import { acceptOffer, makeOffer } from '../../src/engine/contracts/settle';
import { receivableOf } from '../../src/engine/debt/books';
import { addListing } from '../../src/engine/debt/settle';
import { syncDebt } from '../../src/engine/finance/books';
import { createLoan } from '../../src/engine/finance/settle';
import { transfer } from '../../src/engine/ledger';
import { toQty } from '../../src/engine/resources';
import { wealthSnapshot } from '../../src/engine/scoring';
import { serializeSave } from '../../src/engine/serialization';
import { createGame, resolveTurn } from '../../src/engine/turn';
import type { ContractClaim, GameState, Pledge } from '../../src/engine/types';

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
  await expect(page.getByTestId('balance')).toContainText('FIN-07');
}

async function endWeek(page: Page, weeks = 1) {
  for (let i = 0; i < weeks; i++) {
    await page.getByTestId('end-turn').click();
    await expect(page.getByTestId('week-report')).toBeVisible();
    await page.getByTestId('close-report').click();
  }
}

/** Money and shares arranged on the opening books. */
function prepare(seed: string, cash: Record<string, number>, shares: Record<string, Record<string, number>> = {}): GameState {
  const s = createGame({ scenarioId: 'expanded-economy', seed, turns: null, balanceVersion: 'fin07' });
  for (const [id, amount] of Object.entries(cash)) {
    s.accounts.external -= amount - s.accounts[id];
    s.accounts[id] = amount;
  }
  s.openingAccounts = { ...s.accounts };
  s.checkpoint = { ...s.accounts };
  for (const [firm, holders] of Object.entries(shares)) {
    for (const [holder, n] of Object.entries(holders)) {
      let left = n;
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
      s.shares[firm][holder] = n;
      if (n >= 51) s.firms[firm].controller = holder;
    }
  }
  s.wealthHistory = [wealthSnapshot(s, 0)];
  return s;
}

function lend(s: GameState, borrower: string, amount: number, term: number, collateral: Pledge[] = []) {
  const week = s.turn;
  s.turn = week - 1;
  const loan = createLoan(s, { lender: 'unionBank', borrower, amount, rate: 0.4, term, purpose: s.firms[borrower] ? 'working' : 'shares', collateral }, []);
  s.turn = week;
  loan.made = week - 1;
  syncDebt(s);
  return loan;
}
/** A sale offer of the week before, for the player only. */
function offer(s: GameState, id: string, price: number) {
  s.turn -= 1;
  const listing = addListing(balanceOf(s), s, receivableOf({ ...s, turn: s.turn + 1 }, id)!, price, 'player');
  s.turn += 1;
  return listing;
}
function spend(s: GameState, id: string) {
  if (s.accounts[id] > 0) transfer(s, { turn: s.turn, from: id, to: 'external', amount: s.accounts[id], reason: 'services', ref: 'spent' });
}

const debts = async (page: Page, tab = 'market') => {
  await page.getByTestId('nav-debts').click();
  await page.getByTestId(`debt-tab-${tab}`).click();
};

test('buying a loan makes the player its creditor and brings the following instalments', async ({ page }) => {
  const errors = watchErrors(page);
  const state = prepare('E2E-BUY', { player: 60_000_000 });
  const loan = lend(state, 'evergreen', 2_000_000, 52);
  offer(state, loan.id, 1_800_000);
  await open(page, state);
  await debts(page);
  await page.getByTestId(`claim-open-${loan.id}`).click();
  const card = page.getByTestId('claim-card');
  await expect(card).toContainText('Union Bank');
  await expect(card.getByTestId('scenarios')).toContainText('Scenariusz niekorzystny');
  await shot(page, 'a0-claim');
  await card.getByTestId('queue-debt-buy').click();
  await endWeek(page);
  await debts(page, 'mine');
  const row = page.getByTestId('private-claims').locator(`[data-id="${loan.id}"]`);
  await expect(row).toContainText('→ Ty');
  await page.getByTestId(`claim-open-${loan.id}`).click();
  await expect(page.getByTestId('claim-card')).toContainText('Zmiany właściciela');
  const received = page.getByTestId('my-claims').locator('.stat', { hasText: 'Odzyskane z kupionych' });
  const first = await received.textContent();
  await endWeek(page, 2);
  await debts(page, 'mine');
  await expect(received).not.toHaveText(first!);
  await page.getByTestId('nav-finance').click();
  await expect(page.locator('body')).toContainText('Spłata kapitału');
  await shot(page, 'a1-repaid');
  expect(errors).toEqual([]);
});

test('a bought troubled loan ends in default and the pledged shares pass to the player', async ({ page }) => {
  const errors = watchErrors(page);
  let state = prepare('E2E-PLEDGE', { player: 60_000_000, falk: 0 }, { evergreen: { falk: 60 } });
  const loan = lend(state, 'falk', 8_000_000, 4, [{ owner: 'falk', firmId: 'evergreen', shares: 60 }]);
  spend(state, 'falk');
  state = resolveTurn(state, []);
  expect(state.finance!.loans.find((l) => l.id === loan.id)!.status).toBe('late');
  offer(state, loan.id, 6_000_000);
  await open(page, state);
  await debts(page);
  await page.getByTestId(`claim-open-${loan.id}`).click();
  await expect(page.getByTestId('claim-collateral')).toContainText('przechodzi na nabywcę');
  await expect(page.getByTestId('claim-card')).toContainText('Zaległa');
  await page.getByTestId('queue-debt-buy').click();
  await endWeek(page, 6);
  await debts(page, 'collateral');
  await expect(page.getByTestId('debt-enforcements')).toContainText('Egzekucja zabezpieczenia');
  await expect(page.getByTestId('secured-row').first()).toBeVisible();
  await shot(page, 'a2-enforced');
  await page.getByTestId('nav-finance').click();
  await expect(page.locator('body')).toContainText('Evergreen');
  expect(errors).toEqual([]);
});

test('goods delivered on credit become an invoice that is sold to a bank and paid by the customer', async ({ page }) => {
  const errors = watchErrors(page);
  let state = prepare('E2E-FACTOR', { player: 60_000_000 }, { ironstone: { player: 60 } });
  for (let i = 0; i < 2; i++) state = resolveTurn(state, []);
  await open(page, state);
  await page.getByTestId('nav-contracts').click();
  await page.getByTestId('con-new').click();
  await page.getByTestId('offer-firm').selectOption('ironstone');
  await page.getByTestId('offer-side').selectOption('sell');
  await page.getByTestId('offer-counterparty').selectOption('atlas');
  await page.getByTestId('offer-weekly').fill('3');
  await page.getByTestId('offer-multiplier').fill('95');
  await page.getByTestId('offer-credit').selectOption('4');
  await expect(page.getByTestId('credit-note')).toContainText('faktur');
  await shot(page, 'a3-credit-offer');
  await page.getByTestId('queue-contract-offer').click();
  // The board answers the next week, the first delivery comes the week after.
  await endWeek(page, 3);
  await debts(page, 'factoring');
  const invoices = page.getByTestId('invoice-quotes');
  await expect(invoices).toContainText('Atlas Steel');
  const line = page.getByTestId('my-invoices').getByTestId('claim-line').first();
  const id = (await line.getAttribute('data-id'))!;
  await line.getByRole('button', { name: 'Szczegóły' }).click();
  await shot(page, 'a4-invoice');
  await page.getByTestId('queue-factor-sterlingCapital').click();
  await endWeek(page);
  await debts(page, 'closed');
  await expect(page.getByTestId('debt-sales')).toContainText('Sterling Capital');
  await endWeek(page, 4);
  await debts(page, 'factoring');
  await expect(page.locator(`[data-id="${id}"]`)).toHaveCount(0);
  // The customer paid the bank; the supplier had its money weeks earlier.
  await debts(page, 'closed');
  await expect(page.getByTestId('sale-row').first()).toContainText('Spłacona nabywcy');
  await shot(page, 'a4-paid');
  expect(errors).toEqual([]);
});

test('an invoice the customer cannot pay is a real loss of its buyer', async ({ page }) => {
  const errors = watchErrors(page);
  let state = prepare('E2E-LOSS', { player: 60_000_000 });
  for (let i = 0; i < 2; i++) state = resolveTurn(state, []);
  const week = state.turn;
  state.turn = week - 1;
  const deal = makeOffer(balanceOf(state), state, {
    from: 'ironstone', to: 'atlas', seller: 'ironstone', buyer: 'atlas', binding: false, round: 0,
    terms: { product: 'ore', weekly: toQty(5), weeks: 4, delay: 1, pricing: { type: 'indexed', multiplier: 1 }, prepay: 0, reserved: false, penalty: 0.1, idleFee: 0.05, credit: 4 },
  });
  expect(acceptOffer(balanceOf(state), state, deal, []).ok).toBe(true);
  state.turn = week;
  syncContracts(state);
  state = resolveTurn(state, []);
  const invoice = state.contracts!.claims.find((c) => c.kind === 'invoice' && c.debtor === 'atlas')!;
  // The customer's older debts take everything it can spare.
  const old: ContractClaim = { id: 'old-debt', contractId: invoice.contractId, debtor: 'atlas', creditor: 'kane', kind: 'penalty', amount: 5_000_000_000, paid: 0, since: 1 };
  state.contracts!.claims.push(old);
  state.firms.atlas.bookEquityBase -= old.amount;
  for (const r of state.firms.atlas.reports) r.bookEquity -= old.amount;
  syncContracts(state);
  const price = Math.round(invoice.amount * 0.94);
  offer(state, invoice.id, price);
  await open(page, state);
  const wealth = async () => Number((await page.getByTestId('top-wealth').textContent())!.replace(/[^0-9]/g, ''));
  const before = await wealth();
  await debts(page, 'factoring');
  await page.getByTestId('market-invoices').getByRole('button', { name: 'Szczegóły' }).first().click();
  await page.getByTestId('queue-debt-buy').click();
  await endWeek(page, 7);
  await debts(page, 'mine');
  const row = page.getByTestId('private-claims').locator(`[data-id="${invoice.id}"]`);
  await expect(row).toContainText('Niewykonana');
  expect(await wealth()).toBeLessThan(before);
  await shot(page, 'a5-loss');
  expect(errors).toEqual([]);
});

test('a company without cash gets rescue money from the player and spends it on its debts', async ({ page }) => {
  const errors = watchErrors(page);
  let state = prepare('E2E-RESCUE', { player: 60_000_000 });
  for (let i = 0; i < 10; i++) state = resolveTurn(state, []);
  let application;
  for (let i = 0; i < 10 && !application; i++) {
    if (state.firms.atlas.arrears < 1_000_000) {
      state.firms.atlas.arrears += 2_000_000;
      state.firms.atlas.bookEquityBase -= 2_000_000;
      for (const r of state.firms.atlas.reports) r.bookEquity -= 2_000_000;
    }
    state = resolveTurn(state, []);
    application = state.finance!.applications.find((a) => a.borrower === 'atlas' && a.purpose === 'rescue' && a.status === 'open');
  }
  expect(application).toBeDefined();
  await open(page, state);
  await debts(page, 'rescue');
  const card = page.getByTestId('rescue-card').first();
  await expect(card).toContainText('Dlaczego');
  await expect(card).toContainText('Zobowiązania');
  await shot(page, 'a6-rescue');
  await card.getByTestId('lend-rate').fill(String(Math.floor(application!.maxRate * 100) - 1));
  await card.getByTestId('queue-lend').click();
  await endWeek(page, 2);
  await debts(page, 'rescue');
  const loan = page.getByTestId('rescue-loan').first();
  await expect(loan).toContainText('Atlas Steel');
  await expect(loan).toContainText(/zaległe koszty|płace i surowce|faktury|raty|naprawy/);
  await shot(page, 'a7-spent');
  expect(errors).toEqual([]);
});
