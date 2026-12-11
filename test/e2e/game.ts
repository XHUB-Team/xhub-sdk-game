import { readFileSync } from 'node:fs';
import type { BrowserContext, Page } from '@playwright/test';

export const GAME = 'https://game.test/';
export const PAY_URL = 'https://pay.x-hub.online/p/pay_1';
export const PRODUCT = { title: '1000 самоцветов', description: 'Самоцветы на улучшения и ускорения' };
export const PRODUCT_EN = { title: '1000 gems', description: 'Gems for upgrades and boosts' };

const SDK = readFileSync(new URL('../../dist/web/index.js', import.meta.url), 'utf8');

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#283040;font:16px serif">
<div id="game" style="height:100vh;display:grid;place-items:center;color:#9ab">game</div>
<script type="module">
import * as sdk from '/sdk.js';
const fake = (window.fake = { state: 'payment_pending', payUrl: '${PAY_URL}', expiresAt: undefined, serverTime: undefined, createError: null, payError: null, delay: 60, createCalls: 0 });
const order = { orderId: 'ord_1', productId: 'gems_1000', amountRub: '1490.00', state: 'new' };
const later = () => new Promise((r) => setTimeout(r, fake.delay));
const backend = {
  async createOrder(productId) {
    fake.createCalls++;
    await later();
    if (fake.createError) throw new sdk.BackendError(fake.createError);
    return { ...order, productId };
  },
  async pay() {
    await later();
    if (fake.payError) throw new sdk.BackendError(fake.payError);
    return { ...order, state: 'payment_pending', paymentUrl: fake.payUrl, expiresAt: fake.expiresAt, serverTime: fake.serverTime };
  },
  async getOrder() {
    await later();
    return { ...order, state: fake.state };
  },
};
const q = new URLSearchParams(location.search);
window.sdk = sdk;
window.sheet = sdk.mountXHubSheet({ backend, locale: q.get('locale') || 'ru', theme: q.get('theme') || 'light', container: document.getElementById('game') });
window.ready = true;
</script></body></html>`;

export async function serveGame(context: BrowserContext): Promise<void> {
  await context.route('https://game.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/sdk.js') return route.fulfill({ contentType: 'text/javascript', body: SDK });
    return route.fulfill({ contentType: 'text/html', body: PAGE });
  });
  await context.route('https://pay.x-hub.online/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>X-Hub pay</title><p>pay page</p>' }),
  );
}

export async function openGame(page: Page, query: { locale?: string; theme?: string } = {}): Promise<void> {
  await serveGame(page.context());
  await page.goto(`${GAME}?${new URLSearchParams(query)}`);
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
}

export async function buy(page: Page, product = PRODUCT): Promise<void> {
  await page.evaluate((product) => {
    const w = window as unknown as { sheet: { buy(id: string, d: unknown): Promise<unknown> }; result?: unknown };
    w.result = undefined;
    void w.sheet.buy('gems_1000', product).then((r) => (w.result = r));
  }, product);
}

export function result(page: Page): Promise<unknown> {
  return page.waitForFunction(() => (window as unknown as { result?: unknown }).result).then((h) => h.jsonValue());
}

export async function setFake(page: Page, values: Record<string, unknown>): Promise<void> {
  await page.evaluate((v) => Object.assign((window as unknown as { fake: object }).fake, v), values);
}

export async function pollNow(page: Page): Promise<void> {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}
