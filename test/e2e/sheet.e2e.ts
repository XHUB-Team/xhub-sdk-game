import { expect, test } from '@playwright/test';
import { PAY_URL, buy, openGame, pollNow, result, setFake } from './game.js';

test('pay opens the X-Hub page in a new tab without opener, paid ends with paid', async ({ page }) => {
  await openGame(page);
  await buy(page);
  const pay = page.getByRole('button', { name: /Оплатить 1 490/ });
  await expect(pay).toBeEnabled();
  const [tab] = await Promise.all([page.waitForEvent('popup'), pay.click()]);
  await tab.waitForURL(PAY_URL);
  expect(await tab.evaluate(() => window.opener)).toBeNull();
  await expect(page.getByText('Подтвердите оплату на странице оплаты')).toBeVisible();
  await setFake(page, { state: 'paid' });
  await pollNow(page);
  await expect(page.getByText('Оплачено, покупка придёт в игру')).toBeVisible();
  await page.getByRole('button', { name: 'Вернуться в игру' }).click();
  expect(await result(page)).toEqual({ status: 'paid', orderId: 'ord_1' });
});

test('a second buy while the sheet is open is busy', async ({ page }) => {
  await openGame(page);
  await buy(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  const second = await page.evaluate(() =>
    (window as unknown as { sheet: { buy(id: string, d: unknown): Promise<unknown> } }).sheet.buy('other', { title: 'x', description: '' }),
  );
  expect(second).toEqual({ status: 'busy' });
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

test('bridge: a second open while the sheet is open sends no closed to the engine', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { posted: { type: string; result?: unknown }[] };
    w.posted = [];
    (window as unknown as { XHubHost: unknown }).XHubHost = { post: (json: string) => w.posted.push(JSON.parse(json)) };
  });
  await openGame(page);
  const deliver = (msg: object) =>
    page.evaluate((m) => (window as unknown as { XHubSheet: { deliver(m: object): void } }).XHubSheet.deliver(m), msg);
  const open = { v: 1, type: 'open', productId: 'gems_1000', display: { title: 'x', description: '' } };
  await deliver(open);
  await expect(page.getByRole('dialog')).toBeVisible();
  await deliver(open);
  await page.waitForTimeout(300);
  const closedBefore = await page.evaluate(() => (window as unknown as { posted: { type: string }[] }).posted.filter((m) => m.type === 'closed'));
  expect(closedBefore).toEqual([]);
  await deliver({ v: 1, type: 'close' });
  await page.waitForFunction(() => (window as unknown as { posted: { type: string }[] }).posted.some((m) => m.type === 'closed'));
  const closed = await page.evaluate(() => (window as unknown as { posted: { type: string }[] }).posted.filter((m) => m.type === 'closed'));
  expect(closed).toEqual([{ v: 1, type: 'closed', result: { status: 'cancelled', orderId: 'ord_1' } }]);
});

test('a blocked tab shows "open payment", its tap opens the page', async ({ page }) => {
  await openGame(page);
  await page.evaluate(() => {
    const w = window as unknown as { opened: unknown[] };
    w.opened = [];
    window.open = ((...args: unknown[]) => {
      w.opened.push(args);
      return null;
    }) as typeof window.open;
  });
  await buy(page);
  await page.getByRole('button', { name: /Оплатить 1 490/ }).click();
  const open = page.getByRole('button', { name: 'Открыть оплату' });
  await expect(open).toBeVisible();
  await open.click();
  const opened = await page.evaluate(() => (window as unknown as { opened: unknown[] }).opened);
  expect(opened).toEqual([['', '_blank'], [PAY_URL, '_blank', 'noopener']]);
  await expect(page.getByText('Подтвердите оплату на странице оплаты')).toBeVisible();
});

test('a payment URL on a foreign host is not opened: failed BAD_PAYMENT_URL', async ({ page }) => {
  await openGame(page);
  await setFake(page, { payUrl: 'https://evil.example/p' });
  await buy(page);
  const [tab] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: /Оплатить/ }).click()]);
  await tab.waitForEvent('close');
  expect(tab.url()).toBe('about:blank');
  await expect(page.getByText('Оплата недоступна')).toBeVisible();
  await page.getByRole('button', { name: 'Вернуться в игру' }).click();
  expect(await result(page)).toEqual({ status: 'failed', orderId: 'ord_1', reason: 'BAD_PAYMENT_URL' });
});

test('the game is inert under the sheet and live again after it; the scrim has no backdrop filter', async ({ page }) => {
  await openGame(page);
  await buy(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.evaluate(() => document.getElementById('game')!.inert)).toBe(true);
  const filter = await page.evaluate(() => {
    const scrim = document.querySelector('xhub-sheet')!.shadowRoot!.querySelector('.scrim')!;
    return getComputedStyle(scrim).backdropFilter;
  });
  expect(filter).toBe('none');
  await page.keyboard.press('Escape');
  expect(await result(page)).toEqual({ status: 'cancelled', orderId: 'ord_1' });
  expect(await page.evaluate(() => document.getElementById('game')!.inert)).toBe(false);
});

test('page styles do not reach into the sheet', async ({ page }) => {
  await openGame(page);
  await page.addStyleTag({ content: 'button, p, span, div { color: red !important; font-size: 40px !important; }' });
  await buy(page);
  const pay = page.getByRole('button', { name: /Оплатить/ });
  await expect(pay).toBeVisible();
  expect(await pay.evaluate((b) => getComputedStyle(b).fontSize)).toBe('16px');
});
