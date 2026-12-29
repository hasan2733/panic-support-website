import { defineConfig } from '@playwright/test'

/**
 * Automated accessibility gate (#490): axe-core over the key guest
 * screens at a mobile viewport, EN + BN, day + night.
 * See docs/ACCESSIBILITY_CI.md.
 *
 * Guest seeded state only — no accounts, no personal data. The
 * fake Firebase config mirrors playwright.visual.config.ts so the
 * suite can never touch the real project; the suite itself also
 * default-denies non-local network.
 */
export default defineConfig({
  testDir: './tests/visual',
  // Deliberately not *.spec.ts / *.test.ts so Vitest never picks
  // the suite up during `npm test` (baseline.test.ts is the unit
  // test for the comparison logic and does run under Vitest).
  testMatch: /a11y\.suite\.ts/,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [
        ['github'],
        ['list'],
        ['html', { open: 'never', outputFolder: 'playwright-a11y-report' }],
      ]
    : [
        ['list'],
        ['html', { open: 'never', outputFolder: 'playwright-a11y-report' }],
      ],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    serviceWorkers: 'block',
    timezoneId: 'Asia/Dhaka',
    deviceScaleFactor: 1,
    trace: 'retain-on-failure',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  },
  webServer: {
    command:
      'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: {
      // Fake Firebase config: a11y tests must never touch the real
      // project (same values as the visual suite).
      VITE_FIREBASE_API_KEY: 'visual-test',
      VITE_FIREBASE_AUTH_DOMAIN: 'visual-test.invalid',
      VITE_FIREBASE_PROJECT_ID: 'visual-test',
      VITE_FIREBASE_STORAGE_BUCKET: 'visual-test.invalid',
      VITE_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
      VITE_FIREBASE_APP_ID: '1:000000000000:web:visualtest',
      VITE_FIREBASE_APPCHECK_SITE_KEY: 'visual-test-disabled',
    },
  },
})
