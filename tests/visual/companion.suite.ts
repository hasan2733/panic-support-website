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
 *  - phone geometry is three filled bands (large face plate,
 *    chips/caption middle band, short sheet) with the face clear
 *    of the speaking stack, while the desktop side panel is
 *    unchanged,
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

/**
 * Phone geometry proof (screenshot bug 2026-12-29): on a phone the
 * chat sheet must stay short and the speaking pill/caption/Stop-Talk
 * stack must not cover the avatar's face. On desktop the side panel
 * geometry must be unchanged. Returns null when elements are absent.
 */
async function layoutGeometry(page: Page) {
  return page.evaluate(() => {
    const rect = (sel: string) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: r.height, width: r.width };
    };
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      panel: rect('.cp-panel'),
      avatar: rect('.cp-stage-avatar > div'),
      caption: rect('.cp-caption-wrap'),
      chips: rect('.cp-chips'),
      composer: rect('textarea'),
    };
  });
}

async function expectLayoutGeometry(page: Page) {
  const g = await layoutGeometry(page);
  expect(g.panel).not.toBeNull();
  expect(g.composer).not.toBeNull();
  // Composer fully inside the viewport in every layout.
  expect(g.composer!.bottom).toBeLessThanOrEqual(g.vh + 1);
  expect(g.composer!.top).toBeGreaterThanOrEqual(0);
  if (g.vw <= 767) {
    const speaking = !!g.caption && g.caption.height > 0;
    if (speaking) {
      // Speaking: subtitle overlay — panel is footer only
      // (safety + composer), no chat sheet over the face.
      expect(g.panel!.height).toBeLessThanOrEqual(g.vh * 0.27);
    } else {
      // Idle phone: short sheet (36dvh), not 52/65dvh.
      expect(g.panel!.height).toBeLessThanOrEqual(g.vh * 0.44);
      expect(g.panel!.height).toBeGreaterThanOrEqual(g.vh * 0.34);
    }
    expect(g.avatar).not.toBeNull();
    // Face first: wide plate below the topbar, face larger than
    // the #626 plate (78vw / 34dvh); taller still while speaking
    // behind the subtitle bar.
    expect(g.avatar!.top).toBeGreaterThanOrEqual(44);
    expect(g.avatar!.height).toBeGreaterThanOrEqual(g.vh * (speaking ? 0.52 : 0.43));
    expect(g.avatar!.height).toBeLessThanOrEqual(g.vh * (speaking ? 0.60 : 0.49));
    expect(g.avatar!.width).toBeGreaterThanOrEqual(g.vw * 1.20);
    expect(g.avatar!.width).toBeLessThanOrEqual(g.vw * 1.34);
    if (g.caption && g.caption.height > 0) {
      // Subtitle stack sits below the chin: its top stays in the
      // lower part of the portrait, never over eyes/mouth/chin
      // (upper 55% of the plate stays clear), and above the
      // safety/composer footer.
      expect(g.caption.top).toBeGreaterThanOrEqual(
        g.avatar!.top + g.avatar!.height * 0.55,
      );
    }
  } else if (g.vw >= 1024) {
    // Desktop unchanged: full-height side panel, not a bottom sheet.
    expect(g.panel!.height).toBeGreaterThanOrEqual(g.vh * 0.9);
    expect(g.panel!.width).toBeLessThanOrEqual(520);
  }
}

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
      // Speaking state is the screenshot state: face clear on phone,
      // desktop side panel unchanged, composer + one 999 visible.
      await expectLayoutGeometry(page);
      expect(await visible999(page)).toBe(1);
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
      await expectLayoutGeometry(page);
      if (testInfo.project.name === 'mobile') {
        // Idle middle band is filled: chips sit above the sheet,
        // close under the portrait — no empty gap band.
        const g = await layoutGeometry(page);
        expect(g.chips).not.toBeNull();
        expect(g.chips!.height).toBeGreaterThanOrEqual(44);
        expect(g.chips!.bottom).toBeLessThanOrEqual(g.panel!.top);
        expect(g.chips!.top - g.avatar!.bottom).toBeLessThanOrEqual(48);
      }
      await capture(page, testInfo, `companion-idle-${lang}-360`);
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
 * #210 scroll-shrink proof, reconciled with #626/#629/#647:
 * scrolling the transcript shrinks the stage header and grows the
 * sheet to transcript-open geometry on phone (avatar .36 / sheet
 * .68, no middle gap, chips hidden), desktop side panel is a
 * no-op, and scrolled+speaking keeps the #629 subtitle overlay
 * (56dvh face plate, caption below the chin, footer-only panel)
 * instead of the shrunk geometry. Exactly one visible tel:999,
 * Kaan 09612-119911 and the composer stay reachable throughout;
 * 200%-zoom emulation (half viewport) keeps them on screen.
 * Synthetic spacer only — no real chat content in screenshots.
 */
for (const lang of ['en', 'bn'] as Lang[]) {
  test.describe(`companion scroll shrink #210 ${lang}`, () => {
    test.use({ locale: lang === 'bn' ? 'bn-BD' : 'en-US' });

    test(`scroll shrinks stage, speaking overlay wins ${lang}`, async ({
      page,
    }, testInfo) => {
      await openCompanion(page, lang);
      await chooseCompanion(page, lang);
      const avatar = page.locator('[data-avatar-state]').first();
      // Greeting speaks first, then finishes so the sheet scrolls.
      await expect(avatar).toHaveAttribute('data-avatar-state', 'speaking', {
        timeout: 8_000,
      });
      await expect(avatar).toHaveAttribute('data-avatar-state', 'idle', {
        timeout: 25_000,
      });
      const before = await layoutGeometry(page);
      await page.evaluate(() => {
        const log = document.querySelector('.cp-transcript') as HTMLElement;
        const spacer = document.createElement('div');
        spacer.style.height = '1600px';
        spacer.textContent = 'Synthetic scroll spacer';
        log.appendChild(spacer);
        // Phone: .cp-panel-scroll is the scroller (transcript is
        // overflow:visible); desktop: transcript scrolls itself.
        // Scroll both — whichever actually scrolls feeds the shrink.
        const panel = document.querySelector(
          '.cp-panel-scroll',
        ) as HTMLElement;
        log.scrollTop = 320;
        panel.scrollTop = 320;
        log.dispatchEvent(new Event('scroll', { bubbles: true }));
        panel.dispatchEvent(new Event('scroll', { bubbles: true }));
      });
      await expect(page.locator('.companion-root')).toHaveClass(/cp-scrolled/);
      await page.waitForTimeout(350);
      const g = await layoutGeometry(page);
      expect(await visible999(page)).toBe(1);
      expect(
        await page.locator('a[href="tel:+8809612119911"]:visible').count(),
      ).toBe(1);
      const kaanText = await page
        .locator('a[href="tel:+8809612119911"]:visible')
        .first()
        .innerText();
      expect(kaanText).toContain('09612-119911');
      expect(await hasHorizontalOverflow(page)).toBe(false);
      const composer = page.locator('textarea:visible').first();
      await expect(composer).toBeVisible();
      expect(g.composer!.bottom).toBeLessThanOrEqual(g.vh + 1);
      if (testInfo.project.name === 'mobile') {
        // Shrunk phone geometry = transcript-open (.36 / .68).
        expect(g.avatar!.height).toBeLessThan(before.avatar!.height);
        expect(g.avatar!.height).toBeGreaterThanOrEqual(g.vh * 0.33);
        expect(g.avatar!.height).toBeLessThanOrEqual(g.vh * 0.39);
        expect(g.panel!.height).toBeGreaterThanOrEqual(g.vh * 0.64);
        expect(g.panel!.height).toBeLessThanOrEqual(g.vh * 0.72);
        // No empty middle gap: sheet top overlaps the portrait.
        expect(g.panel!.top).toBeLessThanOrEqual(g.avatar!.bottom);
        // Chips band is hidden while scrolled.
        expect(!g.chips || g.chips.height === 0).toBe(true);
      } else {
        // Desktop: side panel unchanged, no shrink.
        expect(g.panel!.height).toBeGreaterThanOrEqual(g.vh * 0.9);
        expect(Math.abs(g.avatar!.height - before.avatar!.height)).toBeLessThan(
          2,
        );
      }
      await capture(page, testInfo, `companion-scroll-shrunk-${lang}`);

      // Scrolled + speaking: replay the greeting; the #629 subtitle
      // overlay must win over the shrunk geometry on phone. The
      // fixed-date seed freezes the audio replay clock, so restore
      // the real Date constructor (FakeDate's superclass) first.
      await page.evaluate(() => {
        (window as unknown as { Date: DateConstructor }).Date =
          Object.getPrototypeOf(window.Date) as DateConstructor;
      });
      await page
        .getByRole('button', {
          name: lang === 'bn' ? 'আরও নিয়ন্ত্রণ' : 'More controls',
        })
        .click();
      await page
        .getByRole('button', {
          name: lang === 'bn' ? 'শুভেচ্ছা শুনুন' : 'Hear greeting',
        })
        .click();
      await expect(avatar).toHaveAttribute('data-avatar-state', 'speaking', {
        timeout: 8_000,
      });
      await expect(page.locator('.companion-root')).toHaveClass(/cp-scrolled/);
      await expect(page.locator('.companion-root')).toHaveClass(/cp-live/);
      await page.waitForTimeout(350);
      const live = await layoutGeometry(page);
      expect(await visible999(page)).toBe(1);
      await expect(composer).toBeVisible();
      expect(live.composer!.bottom).toBeLessThanOrEqual(live.vh + 1);
      if (testInfo.project.name === 'mobile') {
        // Face plate back to 56dvh, panel footer-only, subtitle
        // stack below the chin (upper 55% of plate clear).
        expect(live.avatar!.height).toBeGreaterThanOrEqual(live.vh * 0.52);
        expect(live.avatar!.height).toBeLessThanOrEqual(live.vh * 0.6);
        expect(live.panel!.height).toBeLessThanOrEqual(live.vh * 0.27);
        expect(live.caption).not.toBeNull();
        expect(live.caption!.height).toBeGreaterThan(0);
        expect(live.caption!.top).toBeGreaterThanOrEqual(
          live.avatar!.top + live.avatar!.height * 0.55,
        );
        await expect(page.locator('.cp-caption-card:visible')).toHaveCount(1);
      }
      await capture(
        page,
        testInfo,
        `companion-scroll-shrunk-speaking-${lang}`,
      );

      // After speaking, shrunk geometry returns; then 200% zoom
      // emulation (half CSS viewport) keeps safety + composer.
      await expect(avatar).toHaveAttribute('data-avatar-state', 'idle', {
        timeout: 25_000,
      });
      await page.waitForTimeout(350);
      if (testInfo.project.name === 'mobile') {
        const back = await layoutGeometry(page);
        expect(back.panel!.height).toBeGreaterThanOrEqual(back.vh * 0.64);
        expect(back.panel!.height).toBeLessThanOrEqual(back.vh * 0.72);
      }
      const viewport = page.viewportSize()!;
      await page.setViewportSize({
        width: Math.round(viewport.width / 2),
        height: Math.round(viewport.height / 2),
      });
      await page.waitForTimeout(300);
      expect(await visible999(page)).toBe(1);
      expect(await hasHorizontalOverflow(page)).toBe(false);
      await expect(composer).toBeVisible();
      await capture(page, testInfo, `companion-scroll-shrunk-zoom200-${lang}`);
    });
  });
}
