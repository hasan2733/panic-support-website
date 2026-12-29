import { expect, test, type Page } from '@playwright/test'

/**
 * Visual regression (#337): guest seeded state only.
 *
 * Matrix: EN/BN x day/night x mobile/desktop (projects) over the
 * main guest screens. Determinism comes from:
 *  - seeded localStorage (guest mode, language, theme) set before
 *    any app script runs,
 *  - a frozen Date (2026-01-15 10:00 Asia/Dhaka) and seeded
 *    Math.random, while real timers keep running,
 *  - default-deny network: only the local preview origin and
 *    Google Fonts are allowed; Europe PMC articles are fulfilled
 *    from a fixed fixture; everything else (Firebase, AI, maps,
 *    analytics) is aborted, websockets closed,
 *  - service workers blocked, animations/transitions disabled,
 *    reduced-motion + colour-scheme emulation matching the seed,
 *  - waiting for fonts/images and two animation frames before
 *    each screenshot (Playwright also retries until two
 *    consecutive captures are identical).
 *
 * No real accounts or data: a fresh browser context per test with
 * only the seeded guest keys below.
 */

type Lang = 'en' | 'bn'
type Theme = 'day' | 'night'

const LANGS: Lang[] = ['en', 'bn']
const THEMES: Theme[] = ['day', 'night']

const NAV: Record<Lang, Record<string, string>> = {
  en: {
    chat: 'Chat',
    learn: 'Learn',
    more: 'More',
    checkin: 'Daily check-in',
    settings: 'Settings',
    practice: 'Practice',
  },
  bn: {
    chat: 'চ্যাট',
    learn: 'শিখুন',
    more: 'আরও',
    checkin: 'দৈনিক চেক-ইন',
    settings: 'সেটিংস',
    practice: 'অনুশীলন',
  },
}

const SEEDED_CHAT_TEXT: Record<Lang, string> = {
  en: 'I feel a wave of panic coming. Please help me slow down.',
  bn: 'আমার বুক ধড়ফড় করছে। আমাকে একটু শান্ত হতে সাহায্য করুন।',
}

// Fixed Europe PMC fixture (shape consumed by LatestArticles /
// researchIntegrity). Fictional-but-plausible citation used only
// for layout; never presented to real users.
const ARTICLES_FIXTURE = {
  resultList: {
    result: [
      {
        id: '39000001',
        source: 'MED',
        pmid: '39000001',
        doi: '10.1000/visual.fixture.1',
        title: 'Panic disorder: a visual fixture article for layout testing',
        authorString: 'Fixture A, Example B',
        journalInfo: { journal: { title: 'Journal of Visual Fixtures' } },
        firstPublicationDate: '2026-01-10',
        pubYear: '2026',
        abstractText:
          'This fixed abstract exists so the Learn screen renders ' +
          'deterministic article cards in visual regression tests. ' +
          'It is not medical advice and never reaches real users.',
        pubTypeList: { pubType: ['Journal Article'] },
      },
      {
        id: '39000002',
        source: 'MED',
        pmid: '39000002',
        doi: '10.1000/visual.fixture.2',
        title: 'Anxiety disorders and breathing: fixture summary',
        authorString: 'Example C',
        journalInfo: { journal: { title: 'Journal of Visual Fixtures' } },
        firstPublicationDate: '2026-01-05',
        pubYear: '2026',
        abstractText:
          'A second fixed abstract so card spacing, dates and source ' +
          'labels are covered by the screenshot baseline.',
        pubTypeList: { pubType: ['Journal Article'] },
      },
    ],
  },
}

async function seedGuest(page: Page, lang: Lang, theme: Theme) {
  await page.addInitScript(
    ({ lang: l, theme: t }) => {
      try {
        localStorage.clear()
        sessionStorage.clear()
        localStorage.setItem('psw_guest_mode', '1')
        localStorage.setItem('psw_language', l)
        localStorage.setItem(
          'psw_appearance',
          JSON.stringify({ theme: t, fontSize: 'normal', accent: 'sage' }),
        )
        // Calm-game history (#345): fixed guest sessions on the
        // frozen day and earlier, count-only records.
        localStorage.setItem(
          'psw_game_sessions_v1',
          JSON.stringify([
            { gameId: 'ripples', practicedOn: '2026-01-15', createdAt: 1768446000000, count: 10 },
            { gameId: 'ripples', practicedOn: '2026-01-15', createdAt: 1768449600000, count: 20 },
            { gameId: 'breath', practicedOn: '2026-01-15', createdAt: 1768453200000, count: 4 },
            { gameId: 'garden', practicedOn: '2026-01-14', createdAt: 1768366800000, count: 12 },
            { gameId: 'ripples', practicedOn: '2026-01-13', createdAt: 1768280400000, count: 10 },
          ]),
        )
        // No data-saver suggestion banner (connection-derived).
        localStorage.setItem(
          'psw_data_saver',
          JSON.stringify({ on: false, suggestionDismissed: true }),
        )
        // Fixed Bangla article summaries: without this, BN Learn
        // races the sequential AI-summary chain (loading -> error
        // per card, all endpoints aborted) against the capture.
        localStorage.setItem(
          'psw_latest_articles_bn_v1',
          JSON.stringify({
            'MED:39000001': {
              text: 'এটি একটি নির্দিষ্ট দৃশ্য-পরীক্ষার সারাংশ। এটি চিকিৎসা পরামর্শ নয়।',
              modelLabel: 'Visual fixture',
              savedAt: 1768449600000,
            },
            'MED:39000002': {
              text: 'দ্বিতীয় নির্দিষ্ট সারাংশ, কার্ডের বিন্যাস পরীক্ষার জন্য।',
              modelLabel: 'Visual fixture',
              savedAt: 1768449600000,
            },
          }),
        )
      } catch {
        /* storage unavailable: guest shell still renders */
      }
      // Frozen wall clock for Date only; setTimeout/setInterval
      // stay real so loading states can settle.
      const RealDate = window.Date
      const fixed = new RealDate('2026-01-15T10:00:00+06:00').getTime()
      class FakeDate extends RealDate {
        constructor(...args: [number] | []) {
          super(args.length ? args[0] : fixed)
        }
        static now() {
          return fixed
        }
      }
      window.Date = FakeDate as DateConstructor
      // Freeze interval-driven UI (minute ticks, countdowns) at
      // its initial state. setTimeout stays real: freezing it
      // stalls Playwright's own screenshot/font waits in-page.
      window.setInterval = (() => 0) as unknown as typeof window.setInterval
      // Environment banners key off these; pin them.
      Object.defineProperty(navigator, 'onLine', { get: () => true })
      Object.defineProperty(navigator, 'connection', {
        get: () => ({ effectiveType: '4g', downlink: 10, saveData: false }),
      })
      // Deterministic Math.random (mulberry32, fixed seed).
      let state = 0x337337
      Math.random = () => {
        state |= 0
        state = (state + 0x6d2b79f5) | 0
        let z = Math.imul(state ^ (state >>> 15), 1 | state)
        z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z
        return ((z ^ (z >>> 14)) >>> 0) / 4294967296
      }
    },
    { lang, theme },
  )
}

async function blockNetwork(page: Page) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin === 'http://127.0.0.1:4173') return route.continue()
    if (
      url.hostname === 'fonts.googleapis.com' ||
      url.hostname === 'fonts.gstatic.com'
    ) {
      return route.continue()
    }
    if (url.hostname === 'www.ebi.ac.uk') {
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(ARTICLES_FIXTURE),
      })
    }
    return route.abort()
  })
  await page.routeWebSocket('**/*', (ws) => {
    ws.close()
  })
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    // Load every family/weight the screens use explicitly:
    // fonts.ready alone can resolve before the webfont CSS has
    // even arrived, capturing fallback-font screenshots.
    const loads: Array<[string, string?]> = [
      ['400 16px Figtree'],
      ['500 16px Figtree'],
      ['600 16px Figtree'],
      ['700 16px Figtree'],
      ['italic 400 16px Figtree'],
      ['400 16px Fraunces'],
      ['500 16px Fraunces'],
      ['600 16px Fraunces'],
      ['400 16px "Noto Sans Bengali"', 'বাংলা'],
      ['500 16px "Noto Sans Bengali"', 'বাংলা'],
      ['600 16px "Noto Sans Bengali"', 'বাংলা'],
      ['700 16px "Noto Sans Bengali"', 'বাংলা'],
      ['400 16px "Noto Naskh Arabic"', 'سلام'],
      ['500 16px "Noto Naskh Arabic"', 'سلام'],
      ['600 16px "Noto Naskh Arabic"', 'سلام'],
    ]
    // document.fonts.check() returns true for a family not yet in
    // the FontFaceSet, so it cannot prove the webfont CSS arrived.
    // Poll actual faces and require loaded Figtree + Bengali faces;
    // otherwise a slow font fetch captures fallback rendering in
    // one run only (chat/panic diffs of ~1k pixels).
    const deadline = performance.now() + 15_000
    for (;;) {
      await Promise.all(
        loads.map(([font, sample]) =>
          document.fonts.load(font, sample).catch(() => []),
        ),
      )
      await document.fonts.ready
      const faces = Array.from(document.fonts)
      const loaded = (family: string, weight: string) =>
        faces.some(
          (f) =>
            f.family.includes(family) &&
            f.status === 'loaded' &&
            (f.weight === weight || f.weight.includes(weight)),
        )
      const ready =
        ['400', '500', '600', '700'].every(
          (w) => loaded('Figtree', w) && loaded('Noto Sans Bengali', w),
        ) &&
        ['400', '500', '600'].every((w) => loaded('Fraunces', w))
      if (ready) break
      if (performance.now() > deadline) {
        throw new Error('webfonts not loaded: Figtree / Noto Sans Bengali')
      }
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    await Promise.all(
      Array.from(document.images).map((img) =>
        img.complete ? Promise.resolve() : img.decode().catch(() => undefined),
      ),
    )
    const active = document.activeElement as HTMLElement | null
    active?.blur()
    window.scrollTo(0, 0)
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    )
  })
  await page.mouse.move(0, 0)
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
}

/** Click a visible nav button by its exact label (desktop sidebar
 * and mobile bar both exist in the DOM; only one is visible). */
async function clickNav(page: Page, label: string): Promise<boolean> {
  return page.evaluate((text) => {
    const buttons = Array.from(document.querySelectorAll('button')).filter(
      (b) => {
        const r = b.getBoundingClientRect()
        const s = getComputedStyle(b)
        return (
          r.width > 0 &&
          r.height > 0 &&
          s.display !== 'none' &&
          s.visibility !== 'hidden'
        )
      },
    )
    const target =
      buttons.find((b) => (b.textContent || '').trim() === text) ||
      buttons.find((b) => b.getAttribute('aria-label') === text)
    if (!target) return false
    target.click()
    return true
  }, label)
}

async function gotoScreen(
  page: Page,
  screen: string,
  lang: Lang,
  theme: Theme,
) {
  await seedGuest(page, lang, theme)
  await blockNetwork(page)
  await page.emulateMedia({
    colorScheme: theme === 'night' ? 'dark' : 'light',
    reducedMotion: 'reduce',
  })
  await page.goto(screen === 'panic' ? '/?panic=1' : '/', {
    waitUntil: 'domcontentloaded',
  })
  await page.addStyleTag({
    content:
      '*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}' +
      'html{scrollbar-width:none!important}::-webkit-scrollbar{display:none!important}',
  })
  await expect(page.locator('#root')).not.toBeEmpty()

  const nav = NAV[lang]
  if (screen === 'chat-empty' || screen === 'chat-seeded') {
    expect(await clickNav(page, nav.chat)).toBe(true)
    // The chat screen is a lazy chunk: wait for its composer so
    // the screenshot never captures the loading fallback (the
    // compare run retries captures, the baseline run does not,
    // so a fallback baseline diffs systematically).
    await expect(page.locator('textarea:visible').first()).toBeVisible()
    if (screen === 'chat-seeded') {
      const composer = page.locator('textarea:visible').first()
      await composer.fill(SEEDED_CHAT_TEXT[lang])
    }
  } else if (screen === 'learn') {
    expect(await clickNav(page, nav.learn)).toBe(true)
    // Fixture article card proves the list rendered (not loading).
    await expect(
      page.getByText('Panic disorder: a visual fixture article'),
    ).toBeVisible()
    if (lang === 'bn') {
      // Seeded summary cache renders done immediately.
      await expect(page.getByText('নির্দিষ্ট দৃশ্য-পরীক্ষার সারাংশ')).toBeVisible()
    }
  } else if (screen === 'game-history') {
    await expect
      .poll(() => clickNav(page, nav.practice), { timeout: 10_000 })
      .toBe(true)
    await expect(
      page.getByRole('heading', {
        name:
          lang === 'bn'
            ? 'শান্ত করার খেলার অনুশীলনের ইতিহাস'
            : 'Calm-game practice history',
      }),
    ).toBeVisible()
  } else if (screen === 'checkin' || screen === 'settings') {
    const label = nav[screen]
    if (!(await clickNav(page, label))) {
      // Mobile: secondary screens live behind the More sheet.
      expect(await clickNav(page, nav.more)).toBe(true)
      await expect
        .poll(() => clickNav(page, label), { timeout: 10_000 })
        .toBe(true)
    }
  }
  await page.waitForLoadState('networkidle').catch(() => undefined)
  // Let async hydration (encrypted-store reads, model discovery
  // abort, ResizeObserver measurements) land before capture;
  // the baseline run captures once, the compare run retries, so
  // late-arriving UI diffs systematically without this.
  await page.waitForTimeout(1500)
  if (screen === 'panic') {
    await expect(
      page.locator('a[href^="tel:999"]:visible').first(),
    ).toBeVisible()
  }
  await settle(page)
  if (screen === 'panic') {
    // The panic dialog is its own scroll container and the modal
    // focuses its close button on mount; font-swap scroll anchoring
    // can leave the dialog a few pixels down depending on timing.
    // Pin it to the top (999/Kaan section first) after fonts settle.
    await page.evaluate(async () => {
      const dialog = document.querySelector('[role="dialog"]')
      if (dialog) {
        dialog.scrollTop = 0
        dialog.scrollLeft = 0
      }
      const active = document.activeElement as HTMLElement | null
      active?.blur()
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      )
    })
    await expect(page.locator('#panic-mode-title')).toBeVisible()
  }
  if (screen === 'game-history') {
    // History card sits below the header/notices; pin it to the
    // top of the viewport so the capture actually shows it.
    await page.evaluate(async () => {
      const heading = Array.from(document.querySelectorAll('h2')).find(
        (h) =>
          h.textContent?.includes('Calm-game practice history') ||
          h.textContent?.includes('শান্ত করার খেলার অনুশীলনের ইতিহাস'),
      )
      heading?.scrollIntoView({ block: 'start' })
      // Clear the sticky header so the heading itself is visible.
      let scroller: HTMLElement | null = heading?.parentElement ?? null
      while (scroller && scroller.scrollHeight <= scroller.clientHeight) {
        scroller = scroller.parentElement
      }
      if (scroller) scroller.scrollTop = Math.max(0, scroller.scrollTop - 88)
      else window.scrollBy(0, -88)
      const active = document.activeElement as HTMLElement | null
      active?.blur()
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      )
    })
  }
  if (screen === 'chat-empty' || screen === 'chat-seeded') {
    // The transcript ResizeObserver re-sticks to the bottom whenever
    // the container resizes (font swap, toolbar wrap, banners), and
    // the empty-state starter prompts overflow the transcript, so
    // the captured scroll offset depends on resize timing. Pin the
    // transcript and support rail to the top after fonts settle.
    await page.evaluate(async () => {
      const transcript = document.querySelector(
        '[data-testid="chat-transcript"]',
      )
      if (transcript) {
        transcript.scrollTop = 0
        transcript.scrollLeft = 0
      }
      document.querySelectorAll('aside').forEach((el) => {
        el.scrollTop = 0
        el.scrollLeft = 0
      })
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      )
    })
    if (screen === 'chat-empty') {
      await expect(
        page.getByText(
          lang === 'bn'
            ? 'এখন আপনি কেমন অনুভব করছেন?'
            : 'How are you feeling right now?',
        ),
      ).toBeVisible()
    }
  }
}

const SCREENS = [
  'dashboard',
  'panic',
  'chat-empty',
  'chat-seeded',
  'checkin',
  'learn',
  'settings',
  'game-history',
] as const

for (const lang of LANGS) {
  test.describe(`lang=${lang}`, () => {
    test.use({ locale: lang === 'bn' ? 'bn-BD' : 'en-US' })
    for (const theme of THEMES) {
      for (const screen of SCREENS) {
        test(`${screen} ${lang} ${theme}`, async ({ page }) => {
          await gotoScreen(page, screen, lang, theme)
          // Slice A (#157): no horizontal scrolling / clipped primary
          // actions at this viewport, in either language or theme.
          const overflow = await page.evaluate(
            () =>
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          )
          expect(overflow).toBeLessThanOrEqual(1)
          await expect(page).toHaveScreenshot(
            `${screen}--${lang}--${theme}.png`,
          )
        })
      }
    }
  })
}


// Slice A (#157 zoom, #188 print): attachment proof, no new baselines.
test('slice A: 200% zoom width and print media stay clean', async ({
  page,
}, testInfo) => {
  await gotoScreen(page, 'dashboard', 'en', 'day')
  // 200% browser zoom on a 1280px window ~= 640 CSS px wide.
  await page.setViewportSize({ width: 640, height: 800 })
  await page.waitForTimeout(500)
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(1)
  await testInfo.attach('dashboard-200pct-zoom-en-day', {
    body: await page.screenshot(),
    contentType: 'image/png',
  })
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.mobile-tabbar')).toBeHidden()
  await expect(page.locator('aside[aria-label]')).toBeHidden()
  await testInfo.attach('dashboard-print-en-day', {
    body: await page.screenshot(),
    contentType: 'image/png',
  })
})
