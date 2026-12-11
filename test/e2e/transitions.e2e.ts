import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { buy, openGame, pollNow, setFake } from './game.js';

interface Frame {
  t: number;
  screens: number[];
  others: number;
}

function startSampling(page: Page): Promise<void> {
  return page.evaluate(() => {
    const w = window as unknown as { frames_: Frame[]; sampling: boolean };
    w.frames_ = [];
    w.sampling = true;
    const root = document.querySelector('xhub-sheet')!.shadowRoot!;
    const dialog = root.querySelector('dialog')!;
    const slot = root.querySelector('.slot')!;
    const t0 = performance.now();
    const opacity = (el: Element): number => {
      let o = 1;
      for (let e: Element | null = el; e && e !== dialog; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
      return Math.round(o * 1000) / 1000;
    };
    const tick = (): void => {
      const kids = [...slot.children];
      const screens = kids.filter((el) => el.classList.contains('view'));
      w.frames_.push({ t: Math.round(performance.now() - t0), screens: screens.map(opacity), others: kids.length - screens.length });
      if (w.sampling) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function stopSampling(page: Page): Promise<Frame[]> {
  return page.evaluate(() => {
    const w = window as unknown as { frames_: Frame[]; sampling: boolean };
    w.sampling = false;
    return w.frames_;
  });
}

function broken(frames: Frame[]): Frame[] {
  return frames.filter((f) => {
    const max = Math.max(0, ...f.screens);
    const sum = f.screens.reduce((a, b) => a + b, 0);
    return f.others > 0 || !(max >= 0.95 || (f.screens.length === 2 && sum >= 0.95));
  });
}

const PAY = /^Оплатить 1/;

const SCENARIOS: Record<string, (page: Page) => Promise<void>> = {
  single: async (page) => {
    await page.getByRole('button', { name: PAY }).click();
    await page.waitForTimeout(1_000);
    await setFake(page, { state: 'paid' });
    await pollNow(page);
    await page.waitForTimeout(1_200);
  },
  double: async (page) => {
    await setFake(page, { payError: 'NETWORK' });
    await page.getByRole('button', { name: PAY }).click();
    const retry = page.getByRole('button', { name: 'Повторить' });
    await retry.waitFor();
    await page.waitForTimeout(150);
    await setFake(page, { payError: null });
    await retry.click();
    await page.waitForTimeout(1_200);
  },
};

for (const width of [390, 1280]) {
  for (const reduced of [false, true]) {
    for (const [name, run] of Object.entries(SCENARIOS)) {
      test(`${name} at ${width}${reduced ? ' reduced motion' : ''}: the sheet is never see-through`, async ({ page }) => {
        await page.setViewportSize({ width, height: width > 1000 ? 720 : 844 });
        if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.addInitScript(() => {
          window.open = () => ({ opener: null, location: { replace() {} }, close() {} }) as unknown as Window;
        });
        await openGame(page);
        await buy(page);
        await expect(page.getByRole('button', { name: PAY })).toBeEnabled();
        await page.waitForTimeout(700);

        const dir = `test/artifacts/transitions/after-${width}-${name}${reduced ? '-reduced' : ''}`;
        mkdirSync(`${dir}/frames`, { recursive: true });
        const cdp = await page.context().newCDPSession(page);
        let n = 0;
        cdp.on('Page.screencastFrame', (f) => {
          writeFileSync(`${dir}/frames/f${String(n++).padStart(4, '0')}.jpg`, Buffer.from(f.data, 'base64'));
          void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
        });
        await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 1 });
        await startSampling(page);
        await run(page);
        const frames = await stopSampling(page);
        await cdp.send('Page.stopScreencast');
        writeFileSync(`${dir}/samples.json`, JSON.stringify(frames));

        const changes = frames.filter((f) => f.screens.length === 2).length;
        expect(changes, 'frames with a change in progress').toBeGreaterThan(reduced ? 3 : 10);
        expect(broken(frames)).toEqual([]);
        expect(Math.max(...frames.map((f) => f.screens.length))).toBe(2);
        expect(frames.at(-1)?.screens).toEqual([1]);
      });
    }
  }
}
