import { expect, test, type Page } from '@playwright/test';

/**
 * Guest panic-flow smoke test (#428): home -> Calm space with 999
 * visible, in EN and BN, on the mobile + desktop projects. No
 * screenshots (visual baselines live in visual.suite.ts); this pins
 * the flow itself — a guest with no account and no network beyond
 * the local preview must reach Calm space and see exactly the
 * crisis numbers, Kaan Pete Roi 09612-119911 daily 3pm-3am.
 */

async function seedGuest(page: Page, lang: 'en' | 'bn') {
  await page.addInitScript((l) => {
    try {
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem('psw_guest_mode', '1');
      localStorage.setItem('psw_language', l);
      localStorage.setItem(
        'psw_data_saver',
        JSON.stringify({ on: false, suggestionDismissed: true }),
      );
    } catch {
      /* storage unavailable: guest shell still renders */
    }
  }, lang);
  // Default-deny network: only the local preview origin.
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://127.0.0.1:4173') return route.continue();
    return route.abort();
  });
  await page.routeWebSocket('**/*', (ws) => {
    ws.close();
  });
}

for (const lang of ['en', 'bn'] as const) {
  test(`guest panic flow (${lang}): home to Calm space, 999 visible`, async ({
    page,
  }) => {
    await seedGuest(page, lang);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#root')).not.toBeEmpty();

    // The calm-space entry is reachable without an account.
    const entry = page.getByRole('button', {
      name:
        lang === 'bn'
          ? /আমার এখন শান্ত জায়গা দরকার|শান্ত জায়গা/
          : /I need calm space now|calm space/i,
    });
    await entry.first().click();

    // Calm space opens with a visible tel:999 link.
    const call999 = page.locator('a[href="tel:999"]:visible').first();
    await expect(call999).toBeVisible({ timeout: 15_000 });

    // Kaan Pete Roi with honest hours is present in Calm space.
    await expect(page.getByText(/09612-119911/).first()).toBeVisible();
    await expect(
      page.getByText(lang === 'bn' ? /বিকেল ৩টা|3pm/ : /3pm/).first(),
    ).toBeVisible();

    // No horizontal overflow at this viewport.
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
}
