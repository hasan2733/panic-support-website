import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Companion screenshot + voice proof (CI).
 *
 * Unlike the screenshot matrix in `visual.suite.ts`, this suite does
 * NOT compare against committed baselines: the companion renders
 * photos, 2.5D plates and (optionally) WebGL, so pixel baselines
 * would be a maintenance trap. Instead it proves, on every PR:
 *  - the guest chooser and panel render in EN and BN at phone width,
 *  - exactly one visible `tel:999` and the composer stay reachable,
 *  - there is no horizontal overflow at 360px,
 *  - picking a companion actually starts the voice greeting
 *    (`data-avatar-state="speaking"`), and
 *  - the avatar exposes a live `data-mouth-shape` (lip-sync clock).
 *
 * Every run attaches whole-screen PNGs to the Playwright report so a
 * reviewer can see the proof without a phone. Deterministic lip-sync
 * mapping is covered separately in
 * `src/features/companion/voiceProof.test.tsx`.
 */

type Lang = 'en' | 'bn';

async function seedGuest(page: Page, lang: Lang) {
  await page.addInitScript(
    ({ l }: { l: Lang }) => {
      try {
        localStorage.clear();
        sessionStorage.clear();
        localStorage.setItem('psw_guest_mode', '1');
        localStorage.setItem('psw_language', l);
        localStorage.setItem(
          'psw_appearance',
          JSON.stringify({ theme: 'day', fontSize: 'normal', accent: 'sage' }),
        );
        localStorage.setItem(
          'psw_data_saver',
          JSON.stringify({ on: false, suggestionDismissed: true }),
        );
      } catch {
        /* storage unavailable: guest shell still renders */
      }
      const RealDate = window.Date;
      const fixed = new RealDate('2026-01-15T10:00:00+06:00').getTime();
      class FakeDate extends RealDate {
        constructor(...args: [number] | []) {
          super(args.length ? args[0] : fixed);
        }
        static now() {
          return fixed;
        }
      }
      window.Date = FakeDate as DateConstructor;
      Object.defineProperty(navigator, 'onLine', { get: () => true });
      Object.defineProperty(navigator, 'connection', {
        get: () => ({ effectiveType: '4g', downlink: 10, saveData: false }),
      });
      let state = 0x337337;
      Math.random = () => {
        state |= 0;
        state = (state + 0x6d2b79f5) | 0;
        let z = Math.imul(state ^ (state >>> 15), 1 | state);
        z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
        return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
      };
    },
    { l: lang },
  );
}

async function blockNetwork(page: Page) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://127.0.0.1:4173') return route.continue();
    if (
      url.hostname === 'fonts.googleapis.com' ||
      url.hostname === 'fonts.gstatic.com'
    ) {
      return route.continue();
    }
    return route.abort();
  });
  await page.routeWebSocket('**/*', (ws) => {
    ws.close();
  });
}

async function settleForShot(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready.catch(() => undefined);
    await Promise.all(
      Array.from(document.images).map((img) =>
        img.complete ? Promise.resolve() : img.decode().catch(() => undefined),
      ),
    );
    const active = document.activeElement as HTMLElement | null;
    active?.blur();
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  });
  await page.mouse.move(0, 0);
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  await settleForShot(page);
  const png = await page.screenshot({ animations: 'disabled' });
  // Write a real file (uploaded as a CI artifact on every run) and
  // also attach it to the HTML report.
  const dir = join('test-results', 'companion-proof');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${name}-${testInfo.project.name}.png`), png);
  await testInfo.attach(`${name}.png`, { body: png, contentType: 'image/png' });
}

async function openCompanion(page: Page, lang: Lang) {
  await seedGuest(page, lang);
  await blockNetwork(page);
  await page.emulateMedia({
    colorScheme: 'light',
    reducedMotion: 'no-preference',
  });
  await page.goto('/?companion=1', { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({
    content:
      '*,*::before,*::after{transition:none!important;scroll-behavior:auto!important}',
  });
  await expect(page.locator('#root')).not.toBeEmpty();
  await expect(page.locator('[data-companion="joya"]')).toBeVisible({
    timeout: 20_000,
  });
  await settleForShot(page);
}

const visible999 = (page: Page) =>
  page.locator('a[href^="tel:999"]:visible').count();

async function hasHorizontalOverflow(page: Page) {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth + 1,
  );
}

async function chooseCompanion(page: Page, lang: Lang) {
  await page.locator('[data-companion="joya"]').click();
  const continueLabel = lang === 'bn' ? 'এগিয়ে যান' : 'Continue';
  await page.getByRole('button', { name: continueLabel, exact: true }).click();
  await expect(page.locator('textarea:visible').first()).toBeVisible({
    timeout: 20_000,
  });
}

async function collectMouthShapes(page: Page, ms: number) {
  const seen = new Set<string>();
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const shape = await page
      .evaluate(
        () =>
          document
            .querySelector('[data-avatar-state]')
            ?.getAttribute('data-mouth-shape') ?? null,
      )
      .catch(() => null);
    if (shape) seen.add(shape);
    await page.waitForTimeout(60);
  }
  return seen;
}

for (const lang of ['en', 'bn'] as Lang[]) {
  test.describe(`companion proof ${lang}`, () => {
    test.use({ locale: lang === 'bn' ? 'bn-BD' : 'en-US' });

    test(`chooser + voice greeting ${lang}`, async ({ page }, testInfo) => {
      await openCompanion(page, lang);

      // Safety invariant: exactly one visible 999 in the chooser.
      expect(await visible999(page)).toBe(1);
      expect(await hasHorizontalOverflow(page)).toBe(false);
      await capture(page, testInfo, `companion-chooser-${lang}`);

      await chooseCompanion(page, lang);

      // Panel: one 999, composer reachable, no overflow.
      expect(await visible999(page)).toBe(1);
      expect(await hasHorizontalOverflow(page)).toBe(false);
      await capture(page, testInfo, `companion-panel-${lang}`);

      // Voice proof: the first-run greeting starts playback and the
      // avatar enters the speaking state with a live lip-sync clock.
      const avatar = page.locator('[data-avatar-state]').first();
      await expect(avatar).toHaveAttribute('data-avatar-state', 'speaking', {
        timeout: 8_000,
      });
      const shapes = await collectMouthShapes(page, 1_500);
      expect(shapes.size).toBeGreaterThanOrEqual(1);
      await capture(page, testInfo, `companion-speaking-${lang}`);

      // The greeting ends and the mouth closes.
      await expect(avatar).toHaveAttribute('data-avatar-state', 'idle', {
        timeout: 20_000,
      });
      expect(await avatar.getAttribute('data-mouth-shape')).toBe('closed');

      // Phone-width proof at 360px (task requires 360/390 EN+BN).
      await page.setViewportSize({ width: 360, height: 780 });
      await page.waitForTimeout(200);
      expect(await visible999(page)).toBe(1);
      expect(await hasHorizontalOverflow(page)).toBe(false);
      await capture(page, testInfo, `companion-panel-${lang}-360`);
    });
  });
}

/*
 * First-send AI consent + provenance proof. Network is blocked, so
 * declining must still produce a complete on-device reply: no dead
 * end, and the transcript labels it honestly as on device.
 */
for (const lang of ['en', 'bn'] as Lang[]) {
  test.describe(`companion consent proof ${lang}`, () => {
    test.use({ locale: lang === 'bn' ? 'bn-BD' : 'en-US' });

    test(`consent before AI, then on-device reply ${lang}`, async ({
      page,
    }, testInfo) => {
      await openCompanion(page, lang);
      await chooseCompanion(page, lang);

      const box = page.locator('textarea:visible').first();
      await box.fill(
        lang === 'bn'
          ? 'উদ্বেগ হলে গ্রাউন্ডিং কীভাবে সাহায্য করে?'
          : 'How can grounding help when I feel anxious?',
      );
      await page
        .getByRole('button', { name: lang === 'bn' ? 'পাঠান' : 'Send' })
        .click();

      await expect(page.locator('#cp-ai-consent-title')).toBeVisible({
        timeout: 8_000,
      });
      expect(await visible999(page)).toBe(1);
      expect(await hasHorizontalOverflow(page)).toBe(false);
      await capture(page, testInfo, `companion-ai-consent-${lang}`);

      await page
        .getByRole('button', {
          name:
            lang === 'bn'
              ? 'উত্তর এই ডিভাইসেই রাখুন'
              : 'Keep replies on this device',
        })
        .click();

      await expect(
        page.getByText(
          lang === 'bn' ? 'ডিভাইসেই তৈরি উত্তর' : 'On-device reply',
        ),
      ).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('#cp-ai-consent-title')).toHaveCount(0);
      expect(await visible999(page)).toBe(1);
      expect(await hasHorizontalOverflow(page)).toBe(false);
      await capture(page, testInfo, `companion-on-device-${lang}`);
    });
  });
}

/*
 * #210 scroll-shrink proof: scrolling the transcript shrinks the
 * stage header and grows the sheet on mobile (desktop side panel is
 * a no-op), composer/send/999 stay reachable, and a 200%-zoom
 * emulation (half-size viewport) keeps everything on screen.
 * Synthetic spacer only — no real chat content in screenshots.
 */
test.describe('companion scroll shrink #210', () => {
  test('scroll shrinks stage, composer reachable, zoom emulation', async ({
    page,
  }, testInfo) => {
    await openCompanion(page, 'en');
    await chooseCompanion(page, 'en');
    const avatarBox = () =>
      page.evaluate(() => {
        const el = document.querySelector('.cp-stage-avatar > div');
        return el ? el.getBoundingClientRect().height : 0;
      });
    const before = await avatarBox();
    await page.evaluate(() => {
      const log = document.querySelector('.cp-transcript') as HTMLElement;
      const spacer = document.createElement('div');
      spacer.style.height = '1600px';
      spacer.textContent = 'Synthetic scroll spacer';
      log.appendChild(spacer);
      log.scrollTop = 320;
      log.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    await expect(page.locator('.companion-root')).toHaveClass(/cp-scrolled/);
    await page.waitForTimeout(350);
    const after = await avatarBox();
    if (testInfo.project.name === 'mobile') {
      expect(after).toBeLessThan(before);
    }
    expect(await visible999(page)).toBe(1);
    expect(await hasHorizontalOverflow(page)).toBe(false);
    const composer = page.locator('textarea:visible').first();
    await expect(composer).toBeVisible();
    const box = await composer.boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height + 1);
    await capture(page, testInfo, 'companion-scroll-shrunk-en');
    // 200% zoom emulation: half the CSS viewport.
    await page.setViewportSize({
      width: Math.round(viewport!.width / 2),
      height: Math.round(viewport!.height / 2),
    });
    await page.waitForTimeout(300);
    expect(await visible999(page)).toBe(1);
    expect(await hasHorizontalOverflow(page)).toBe(false);
    await expect(composer).toBeVisible();
    await capture(page, testInfo, 'companion-scroll-shrunk-zoom200-en');
  });
});
