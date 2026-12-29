import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import {
  compareToBaseline,
  flattenViolations,
  formatReport,
  type BaselineEntry,
  type FlattenedViolation,
} from '../a11y/baseline'
import baselineJson from '../a11y/baseline.json' with { type: 'json' }

/**
 * Automated accessibility gate (#490).
 *
 * Key guest screens at 390px, EN + BN, day + night, scanned with
 * axe-core (WCAG 2.0/2.1 A+AA). Serious/critical violations fail
 * unless they are in the shrink-only baseline (baseline.json, each
 * entry with an owner note); stale or duplicate baseline entries
 * also fail. See docs/ACCESSIBILITY_CI.md.
 *
 * Guest seeded state only: no accounts, no personal data, no paid
 * service. Network is default-deny (local preview + Google Fonts,
 * Europe PMC fulfilled from a fixed fixture, everything else —
 * Firebase, AI, maps — aborted), so assertions never depend on
 * live content. Map/canvas: no scanned screen embeds a map; the
 * breathing canvas is decorative motion with a text equivalent, so
 * `canvas` is excluded from the scan (documented in the docs).
 * This complements #337 (visual screenshots) and #339 (manual
 * screen-reader journey); it does not replace either.
 *
 * The suite lives in tests/visual/ so the existing
 * visual-regression CI workflow runs it on every PR (the GitHub
 * App used for snapshot pushes cannot create workflow files).
 * `npm run test:a11y` runs it alone via playwright.a11y.config.ts.
 */

type Lang = 'en' | 'bn'
type Theme = 'day' | 'night'

const LANGS: Lang[] = ['en', 'bn']
const THEMES: Theme[] = ['day', 'night']
const SCREENS = [
  'dashboard',
  'calm',
  'emergency',
  'learn',
  'settings',
  'chat',
] as const
type Screen = (typeof SCREENS)[number]

const NAV: Record<Lang, Record<string, string>> = {
  en: {
    chat: 'Chat',
    learn: 'Learn',
    more: 'More',
    settings: 'Settings',
    reach: 'Reach relative or friend',
  },
  bn: {
    chat: 'চ্যাট',
    learn: 'শিখুন',
    more: 'আরও',
    settings: 'সেটিংস',
    reach: 'কারো সঙ্গে যোগাযোগ করুন',
  },
}

// Fixed Europe PMC fixture (same shape as the visual suite) so the
// Learn screen renders deterministic article cards offline.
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
          'deterministic article cards in accessibility tests. ' +
          'It is not medical advice and never reaches real users.',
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
        localStorage.setItem(
          'psw_data_saver',
          JSON.stringify({ on: false, suggestionDismissed: true }),
        )
        localStorage.setItem(
          'psw_latest_articles_bn_v1',
          JSON.stringify({
            'MED:39000001': {
              text: 'এটি একটি নির্দিষ্ট অ্যাক্সেসিবিলিটি-পরীক্ষার সারাংশ। এটি চিকিৎসা পরামর্শ নয়।',
              modelLabel: 'A11y fixture',
              savedAt: 1768449600000,
            },
          }),
        )
      } catch {
        /* storage unavailable: guest shell still renders */
      }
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
      window.setInterval = (() => 0) as unknown as typeof window.setInterval
      Object.defineProperty(navigator, 'onLine', { get: () => true })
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

/** Click a visible button by exact label (mobile bar + More sheet). */
async function clickButton(page: Page, label: string): Promise<boolean> {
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
    target.scrollIntoView({ block: 'center' })
    target.click()
    return true
  }, label)
}

async function gotoScreen(page: Page, screen: Screen, lang: Lang, theme: Theme) {
  await seedGuest(page, lang, theme)
  await blockNetwork(page)
  await page.emulateMedia({
    colorScheme: theme === 'night' ? 'dark' : 'light',
    reducedMotion: 'reduce',
  })
  await page.goto(screen === 'calm' ? '/?panic=1' : '/', {
    waitUntil: 'domcontentloaded',
  })
  await page.addStyleTag({
    content:
      '*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}',
  })
  await expect(page.locator('#root')).not.toBeEmpty()
  const nav = NAV[lang]

  if (screen === 'chat') {
    expect(await clickButton(page, nav.chat)).toBe(true)
    await expect(page.locator('textarea:visible').first()).toBeVisible()
  } else if (screen === 'learn') {
    expect(await clickButton(page, nav.learn)).toBe(true)
    await expect(
      page.getByText('Panic disorder: a visual fixture article'),
    ).toBeVisible()
  } else if (screen === 'settings') {
    if (!(await clickButton(page, nav.settings))) {
      expect(await clickButton(page, nav.more)).toBe(true)
      await expect
        .poll(() => clickButton(page, nav.settings), { timeout: 10_000 })
        .toBe(true)
    }
    await expect(page.locator('main')).toBeVisible()
  } else if (screen === 'emergency') {
    // Helpline/emergency surface: the reach-out dialog carries the
    // 999-first + Kaan Pete Roi (daily 3pm–3am) block.
    await expect
      .poll(() => clickButton(page, nav.reach), { timeout: 15_000 })
      .toBe(true)
    await expect(
      page.locator('a[href="tel:09612119911"]:visible').first(),
    ).toBeVisible()
  } else if (screen === 'calm') {
    await expect(
      page.locator('a[href^="tel:999"]:visible').first(),
    ).toBeVisible()
  }

  await page
    .waitForLoadState('networkidle', { timeout: 3_000 })
    .catch(() => undefined)
  await page.waitForTimeout(800)
  await page.evaluate(async () => {
    await Promise.race([
      document.fonts.ready.catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 3_000)),
    ])
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    )
  })
}

/** Crisis safety on every scanned screen: one visible tel:999, and
 * it precedes any visible Kaan Pete Roi link. */
async function assertCrisisSafety(page: Page, screen: Screen) {
  const links = await page.evaluate(() => {
    const visible = Array.from(
      document.querySelectorAll<HTMLAnchorElement>('a[href^="tel:"]'),
    ).filter((a) => {
      const r = a.getBoundingClientRect()
      const s = getComputedStyle(a)
      return (
        r.width > 0 &&
        r.height > 0 &&
        s.display !== 'none' &&
        s.visibility !== 'hidden'
      )
    })
    return visible.map((a) => a.getAttribute('href'))
  })
  const emergency = links.filter((h) => h === 'tel:999')
  // Calm, emergency and chat carry the always-visible crisis bar:
  // exactly one tel:999 there. Dashboard/Learn/Settings reach 999
  // through the Calm space / reach-out entry (existing design), so
  // they must never show a duplicate, and Kaan Pete Roi may never
  // appear without 999 before it.
  const crisisBarScreens: Screen[] = ['calm', 'emergency', 'chat']
  if (crisisBarScreens.includes(screen)) {
    expect(
      emergency.length,
      `${screen}: exactly one visible tel:999 (saw ${links.join(', ')})`,
    ).toBe(1)
  } else {
    expect(
      emergency.length,
      `${screen}: at most one visible tel:999 (saw ${links.join(', ')})`,
    ).toBeLessThanOrEqual(1)
  }
  const kaanIndex = links.indexOf('tel:09612119911')
  if (kaanIndex >= 0) {
    expect(
      links.indexOf('tel:999'),
      `${screen}: 999 must come before Kaan Pete Roi`,
    ).toBeLessThan(kaanIndex)
  }
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  )
  expect(overflow, `${screen}: no horizontal overflow`).toBeLessThanOrEqual(1)
}

test('axe gate: guest screens EN/BN day/night at 390px (#490)', async ({
  browser,
}, testInfo) => {
  test.setTimeout(600_000)
  const baseline = baselineJson as BaselineEntry[]
  const found: FlattenedViolation[] = []

  for (const lang of LANGS) {
    for (const theme of THEMES) {
      for (const screen of SCREENS) {
        const context: BrowserContext = await browser.newContext({
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
          locale: lang === 'bn' ? 'bn-BD' : 'en-US',
          serviceWorkers: 'block',
          timezoneId: 'Asia/Dhaka',
        })
        const page = await context.newPage()
        try {
          await gotoScreen(page, screen, lang, theme)
          await assertCrisisSafety(page, screen)
          const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
            // Breathing canvas is decorative motion; the same
            // guidance is present as text (see docs).
            .exclude('canvas')
            .analyze()
          found.push(
            ...flattenViolations(screen, lang, theme, results.violations),
          )
          await testInfo.attach(`axe-${screen}-${lang}-${theme}.json`, {
            body: JSON.stringify(results.violations, null, 2),
            contentType: 'application/json',
          })
        } finally {
          await context.close()
        }
      }
    }
  }

  const comparison = compareToBaseline(found, baseline)
  const report = formatReport(found, comparison)
  mkdirSync('a11y-report', { recursive: true })
  writeFileSync('a11y-report/axe-report.md', report)
  writeFileSync(
    'a11y-report/axe-violations.json',
    JSON.stringify({ found, comparison }, null, 2),
  )
  await testInfo.attach('axe-report.md', {
    body: report,
    contentType: 'text/markdown',
  })

  expect(
    comparison.duplicateEntries,
    `duplicate baseline entries:\n${report}`,
  ).toEqual([])
  expect(
    comparison.newViolations,
    `new serious/critical axe violations:\n${report}`,
  ).toEqual([])
  expect(
    comparison.staleEntries,
    `stale baseline entries (remove them, baseline is shrink-only):\n${report}`,
  ).toEqual([])
})

test('360px: dashboard + chat stay clean EN/BN day/night (#490)', async ({
  browser,
}, testInfo) => {
  test.setTimeout(300_000)
  for (const lang of LANGS) {
    for (const theme of THEMES) {
      for (const screen of ['dashboard', 'chat'] as const) {
        const context = await browser.newContext({
          viewport: { width: 360, height: 740 },
          isMobile: true,
          hasTouch: true,
          locale: lang === 'bn' ? 'bn-BD' : 'en-US',
          serviceWorkers: 'block',
          timezoneId: 'Asia/Dhaka',
        })
        const page = await context.newPage()
        try {
          await gotoScreen(page, screen, lang, theme)
          await assertCrisisSafety(page, screen)
          await testInfo.attach(`a11y-360-${screen}-${lang}-${theme}.png`, {
            body: await page.screenshot(),
            contentType: 'image/png',
          })
        } finally {
          await context.close()
        }
      }
    }
  }
})
