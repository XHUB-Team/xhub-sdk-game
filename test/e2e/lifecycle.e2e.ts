import { expect, test, type Page } from '@playwright/test';
import { buy, openGame, pollNow, setFake } from './game.js';

type Posted = { type: string; result?: unknown }[];

async function withHost(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { posted: unknown[]; XHubHost: unknown };
    w.posted = [];
    w.XHubHost = { post: (json: string) => w.posted.push(JSON.parse(json)) };
  });
}

const posted = (page: Page): Promise<Posted> => page.evaluate(() => (window as unknown as { posted: Posted }).posted);

const deliver = (page: Page, msg: object): Promise<void> =>
  page.evaluate((m) => (window as unknown as { XHubSheet: { deliver(m: object): void } }).XHubSheet.deliver(m), msg);

const OPEN = { v: 1, type: 'open', productId: 'gems_1000', display: { title: 'x', description: '' } };

async function reachSuccess(page: Page, title: string): Promise<void> {
  await buy(page, { title, description: '' });
  const pay = page.getByRole('button', { name: /Оплатить/ });
  await expect(pay).toBeEnabled();
  const popup = page.waitForEvent('popup', { timeout: 2_000 }).catch(() => null);
  await pay.click();
  await (await popup)?.close();
  await setFake(page, { state: 'paid' });
  await pollNow(page);
  await expect(page.getByText('Оплачено, покупка придёт в игру')).toBeVisible();
}

const letterCells = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelector('xhub-sheet')!.shadowRoot!.querySelectorAll('.letters > *')].map((n) => n.textContent ?? ''),
  );

test('the success title is split by graphemes: accents, flags and emoji sequences stay whole', async ({ page }) => {
  await openGame(page);
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  await reachSuccess(page, `e\u0301e\u0301 \u{1F1F7}\u{1F1FA} ${family}`);
  expect(await letterCells(page)).toEqual(['e\u0301', 'e\u0301', '\u00A0', '\u{1F1F7}\u{1F1FA}', '\u00A0', family]);
});

test('an RTL title is not cut into separate letters', async ({ page }) => {
  await openGame(page);
  const title = '\u0645\u0631\u062D\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645';
  await reachSuccess(page, title);
  expect(await letterCells(page)).toEqual([title]);
});

test('bridge: destroying an older mount keeps the newer one answering the engine', async ({ page }) => {
  await withHost(page);
  await openGame(page);
  await page.evaluate(() => {
    const w = window as unknown as { sdk: { mountXHubSheet(o: object): { destroy(): void } }; sheet: { destroy(): void } };
    const second = w.sdk.mountXHubSheet({ backend: { createOrder: () => new Promise(() => {}), pay: () => new Promise(() => {}), getOrder: () => new Promise(() => {}) } });
    void second;
    w.sheet.destroy();
  });
  await deliver(page, OPEN);
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('bridge: open without a mounted sheet is answered with closed failed NOT_MOUNTED', async ({ page }) => {
  await withHost(page);
  await openGame(page);
  await page.evaluate(() => (window as unknown as { sheet: { destroy(): void } }).sheet.destroy());
  await deliver(page, OPEN);
  expect((await posted(page)).filter((m) => m.type === 'closed')).toEqual([
    { v: 1, type: 'closed', result: { status: 'failed', reason: 'NOT_MOUNTED' } },
  ]);
});

test('buy after destroy fails at once and never reaches the backend', async ({ page }) => {
  await openGame(page);
  const out = await page.evaluate(async () => {
    const w = window as unknown as { sheet: { destroy(): void; buy(id: string, d: object): Promise<unknown> }; fake: { createCalls: number } };
    w.sheet.destroy();
    const result = await Promise.race([w.sheet.buy('gems_1000', { title: 't', description: '' }), new Promise((r) => setTimeout(() => r('pending'), 1000))]);
    return { result, calls: w.fake.createCalls };
  });
  expect(out.calls).toBe(0);
  expect(out.result).toEqual({ status: 'failed', reason: 'DESTROYED' });
});
