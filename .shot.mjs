import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { readFileSync } from 'node:fs';
const [, , dir, out] = process.argv;
const server = await preview({ build: { outDir: dir }, preview: { port: 4192, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const base = 'http://127.0.0.1:4192';
// An old 0.1.1 career in the browser, as the owner has it.
await page.goto(base);
await page.evaluate((s) => localStorage.setItem('capital-wars.save.v1', s), readFileSync('tests/fixtures/save-v011.json', 'utf8').trim());
await page.reload();
await page.screenshot({ path: `${out}/0-start.png` });
await page.getByTestId('continue').click();
await page.screenshot({ path: `${out}/1-old.png` });
await page.getByTestId('to-menu').click();
await page.getByTestId('seed').fill('POKAZ');
await page.getByTestId('new-game').click();
await page.screenshot({ path: `${out}/2-new.png`, fullPage: true });
for (const f of ['nord', 'atlas', 'terra']) {
  await page.getByTestId('nav-market').click();
}
for (let w = 1; w <= 40; w++) {
  await page.getByTestId('end-turn').click();
  await page.getByTestId('close-report').click();
}
await page.getByTestId('nav-overview').click();
await page.screenshot({ path: `${out}/3-overview.png`, fullPage: true });
await page.getByTestId('nav-news').click();
await page.screenshot({ path: `${out}/4-news.png`, fullPage: true });
await page.getByTestId('nav-company').click();
await page.screenshot({ path: `${out}/5-company.png` });
await page.setViewportSize({ width: 390, height: 844 });
await page.getByTestId('nav-overview').click();
console.log('overflow', await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth));
await page.getByTestId('to-menu').click().catch(() => {});
console.log('kept', await page.getByTestId('continue-kept').count());
console.log('errors', errors);
await browser.close();
await server.close();
