import { expect, test, type Page } from '@playwright/test';
import { PRODUCT, PRODUCT_EN, buy as buyProduct, openGame, pollNow, setFake } from './game.js';

let product = PRODUCT;
const buy = (page: Page): Promise<void> => buyProduct(page, product);

const WIDTHS = [320, 390, 768, 1280];
const HEIGHT = { 320: 568, 390: 844, 768: 1024, 1280: 720 } as Record<number, number>;

const PAY = /^(Оплатить|Pay) /;

async function payPressed(page: Page): Promise<void> {
  const pay = page.getByRole('button', { name: PAY });
  await expect(pay).toBeEnabled();
  const popup = page.waitForEvent('popup', { timeout: 2_000 }).catch(() => null);
  await pay.click();
  await expect(pay).toHaveCount(0);
  await (await popup)?.close();
}

const STATES: Record<string, { reach: (page: Page) => Promise<void>; shows: RegExp }> = {
  pick: { reach: (page) => buy(page), shows: /^(Оплатить|Pay) 1\u202f490/ },
  waiting: {
    reach: async (page) => {
      await buy(page);
      await payPressed(page);
    },
    shows: /Подтвердите оплату|Confirm the payment/,
  },
  blocked: {
    reach: async (page) => {
      await page.evaluate(() => (window.open = () => null));
      await buy(page);
      await payPressed(page);
    },
    shows: /Оплата не открылась|Payment did not open/,
  },
  success: {
    reach: async (page) => {
      await buy(page);
      await payPressed(page);
      await setFake(page, { state: 'paid' });
      await pollNow(page);
    },
    shows: /Оплачено|Paid,/,
  },
  closed: {
    reach: async (page) => {
      await buy(page);
      await payPressed(page);
      await setFake(page, { state: 'closed' });
      await pollNow(page);
    },
    shows: /Оплата не прошла|Payment did not go through/,
  },
  timeout: {
    reach: async (page) => {
      await setFake(page, { expiresAt: new Date(Date.now() - 120_000).toISOString(), serverTime: new Date().toISOString() });
      await buy(page);
      await payPressed(page);
      await pollNow(page);
    },
    shows: /ещё не подтверждена|not confirmed yet/,
  },
  offline: {
    reach: async (page) => {
      await setFake(page, { createError: 'NETWORK' });
      await buy(page);
    },
    shows: /Нет связи|No connection/,
  },
  unavailable: {
    reach: async (page) => {
      await setFake(page, { createError: 'ALREADY_OWNED' });
      await buy(page);
    },
    shows: /у вас уже есть|already own/,
  },
};

interface Measure {
  sideways: string[];
  cut: boolean;
  small: string[];
  text: string;
}

function measure(page: Page): Promise<Measure> {
  return page.evaluate(() => {
    const root = document.querySelector('xhub-sheet')!.shadowRoot!;
    const dialog = root.querySelector('dialog')!.getBoundingClientRect();
    const view = root.querySelector('.slot > .view') as HTMLElement;
    const bottom = Math.min(innerHeight, root.querySelector('.slot')!.getBoundingClientRect().bottom);
    const sideways = [...view.querySelectorAll('*')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.left < dialog.left - 0.5 || r.right > dialog.right + 0.5);
      })
      .map((el) => el.className.toString() || el.tagName);
    const small = [...view.querySelectorAll('button')]
      .map((b) => [b.textContent ?? '', b.getBoundingClientRect()] as const)
      .filter(([, r]) => r.height < 43.5 || r.width < 43.5)
      .map(([name, r]) => `${name} ${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
    const labels = [...root.querySelectorAll('[aria-label]')].map((el) => el.getAttribute('aria-label')).join(' ');
    return {
      sideways: document.documentElement.scrollWidth > innerWidth ? ['page'] : sideways,
      cut: [...view.querySelectorAll('*')].some((el) => {
        const r = el.getBoundingClientRect();
        return r.height > 0 && r.bottom > bottom + 0.5;
      }),
      small,
      text: `${view.textContent} ${labels}`,
    };
  });
}

for (const locale of ['ru', 'en']) {
  for (const theme of ['light', 'dark']) {
    for (const [state, { reach, shows }] of Object.entries(STATES)) {
      test(`${state} ${locale} ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await openGame(page, { locale, theme });
        product = locale === 'en' ? PRODUCT_EN : PRODUCT;
        await reach(page);
        await expect(page.getByText(shows).or(page.getByRole('button', { name: shows }))).toBeVisible();
        await page.waitForTimeout(state === 'success' ? 1_400 : 700);
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: HEIGHT[width]! });
          await page.waitForTimeout(600);
          const m = await measure(page);
          const at = `${state} ${locale} ${theme} ${width}`;
          expect(m.sideways, `${at}: sticks out sideways`).toEqual([]);
          expect(m.cut, `${at}: cut at the bottom`).toBe(false);
          expect(m.small, `${at}: tap targets under 44 px`).toEqual([]);
          if (locale === 'en') expect(m.text, `${at}: Russian text in English`).not.toMatch(/[а-яё]/i);
          await page.screenshot({ path: `test/artifacts/shots/${state}-${locale}-${theme}-${width}.png` });
        }
      });
    }
  }
}
