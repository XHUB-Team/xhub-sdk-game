import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const PAGE = readFileSync(new URL('../../examples/web/index.html', import.meta.url), 'utf8');
const SDK = readFileSync(new URL('../../dist/web/index.js', import.meta.url), 'utf8');
const ORDER = { orderId: 'ord_1', productId: 'gems_100', amountRub: '10.00', state: 'payment_pending' };

test('the example page shows the new balance when the payment lands while the sheet is open', async ({ page }) => {
  let gems = 0;
  await page.addInitScript(() => localStorage.setItem('player_token', 't'));
  await page.context().route('https://game.test/**', (route) => {
    const { pathname } = new URL(route.request().url());
    const json = (body: unknown) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: PAGE });
    if (pathname === '/sdk/web.js') return route.fulfill({ contentType: 'text/javascript', body: SDK });
    if (pathname === '/api/me') return json({ gems });
    if (pathname.endsWith('/pay')) return json({ ...ORDER, paymentUrl: 'https://pay.x-hub.online/p/pay_1' });
    if (pathname === '/api/orders') return json({ ...ORDER, state: 'new' });
    return json(ORDER);
  });
  await page.context().route('https://pay.x-hub.online/**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>pay</p>' }));
  await page.goto('https://game.test/');
  await expect(page.locator('#gems')).toHaveText('0');
  await page.getByRole('button', { name: 'Buy' }).first().click();
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: /Оплатить|Pay/ }).click()]);
  await popup.close();
  gems = 100;
  await expect(page.locator('#gems')).toHaveText('100', { timeout: 6_000 });
});

async function openShop(page: Page) {
  const server = { gems: 0, me: 0 };
  await page.clock.install();
  await page.addInitScript(() => localStorage.setItem('player_token', 't'));
  await page.context().route('https://game.test/**', (route) => {
    const { pathname } = new URL(route.request().url());
    const json = (body: unknown) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: PAGE });
    if (pathname === '/sdk/web.js') return route.fulfill({ contentType: 'text/javascript', body: SDK });
    if (pathname === '/api/me') return server.me++, json({ gems: server.gems });
    if (pathname.endsWith('/pay')) return json({ ...ORDER, paymentUrl: 'https://pay.x-hub.online/p/pay_1' });
    if (pathname === '/api/orders') return json({ ...ORDER, state: 'new' });
    return json(ORDER);
  });
  await page.context().route('https://pay.x-hub.online/**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>pay</p>' }));
  await page.goto('https://game.test/');
  await expect(page.locator('#gems')).toHaveText('0');
  return server;
}

async function buyAndClose(page: Page) {
  await page.getByRole('button', { name: 'Buy' }).first().click();
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: /Оплатить|Pay/ }).click()]);
  await popup.close();
  await page.getByRole('button', { name: /Закрыть|Close/ }).first().click();
  await page.clock.runFor(1_000);
  await expect(page.locator('#status')).toContainText('Sheet closed');
}

test('the example page keeps reading the balance after the sheet is closed: a late payment shows up', async ({ page }) => {
  const server = await openShop(page);
  await buyAndClose(page);
  server.gems = 100;
  await page.clock.runFor(4_000);
  await expect(page.locator('#gems')).toHaveText('100');
});

test('the example page stops reading the balance 2 minutes after the sheet is closed', async ({ page }) => {
  const server = await openShop(page);
  await buyAndClose(page);
  await page.clock.runFor(2 * 60_000 + 10_000);
  await page.waitForTimeout(500);
  const reads = server.me;
  await page.clock.runFor(30_000);
  await page.waitForTimeout(500);
  expect(server.me).toBe(reads);
});

test('the example page reads the balance when the tab becomes visible again', async ({ page }) => {
  const server = await openShop(page);
  const reads = server.me;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => server.me).toBe(reads + 1);
});

test('a second buy click while the sheet is open does not shorten the balance watch', async ({ page }) => {
  const server = await openShop(page);
  await page.getByRole('button', { name: 'Buy' }).first().click();
  await page.evaluate(() => document.querySelector<HTMLButtonElement>('button[data-id]')!.click());
  await page.clock.runFor(3 * 60_000);
  server.gems = 100;
  await page.clock.runFor(4_000);
  await expect(page.locator('#gems')).toHaveText('100');
});
