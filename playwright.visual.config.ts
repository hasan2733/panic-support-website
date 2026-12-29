import { defineConfig } from '@playwright/test'

/**
 * Visual-regression suite (#337).
 *
 * Baselines are generated and compared ONLY in GitHub Actions
 * (ubuntu-24.04 + pinned Chromium) so rendering, fonts and
 * anti-aliasing match. Local runs are for debugging the flow;
 * never commit locally generated snapshots — use the
 * "Update visual baselines" workflow instead.
 * See docs/VISUAL_REGRESSION.md.
 */
export default defineConfig({
  testDir: './tests/visual',
  // Deliberately not *.spec.ts / *.test.ts so Vitest never picks
  // these files up during `npm test`. Both the pixel matrix
  // (`visual.suite.ts`) and the companion screenshot + voice proof
  // (`companion.suite.ts`) run here.
  testMatch: /.*\.suite\.ts/,
  timeout: 90_000,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: {
      // 0.01 (was 0.001): CI rendering is nondeterministic at
      // ~0.2% of pixels (font/anti-aliasing jitter) — different
      // screens failed each run while regenerated baselines were
      // identical. 1% still catches real layout regressions.
      maxDiffPixelRatio: 0.01,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
    },
  },
  fullyParallel: true,
  workers: 2,
    // Retry flaky screenshot comparisons in CI only; a real
  // regression fails every attempt.
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI
    ? [
        ['github'],
        ['list'],
        ['html', { open: 'never', outputFolder: 'playwright-report' }],
      ]
    : [
        ['list'],
        ['html', { open: 'never', outputFolder: 'playwright-report' }],
      ],
  // Platform is intentionally omitted: CI is the only renderer
  // whose snapshots are committed.
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}-{projectName}.png',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    serviceWorkers: 'block',
    timezoneId: 'Asia/Dhaka',
    deviceScaleFactor: 1,
    trace: 'retain-on-failure',
    // Companion voice proof plays the first-run greeting inside the
    // Continue click. The click is a real gesture, but the greeting
    // audio is created asynchronously, so relax autoplay for the
    // proof run (no effect on the pixel matrix).
    launchOptions: {
      args: ['--autoplay-policy=no-user-gesture-required'],
    },
  },
  projects: [
    {
      name: 'mobile',
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'desktop',
      use: { viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    command:
      'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: {
      // Fake Firebase config: visual tests must never touch the
      // real project. All non-local network is also blocked in
      // the suite itself (guest seeded state only).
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
