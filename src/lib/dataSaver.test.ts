// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
// @ts-expect-error node builtins have no types in this project
import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { PREDEFINED_HELPLINES } from '../data/helplines';
import {
  DATA_SAVER_KEY,
  isDataSaverOn,
  isSlowConnection,
  readDataSaverPreference,
  shouldSuggestDataSaver,
  writeDataSaverPreference,
} from './dataSaver';

describe('data-saver preference (#388)', () => {
  beforeEach(() => localStorage.clear());

  it('defaults off and remembers opt-in + dismissal on this device', () => {
    expect(readDataSaverPreference()).toEqual({
      on: false,
      suggestionDismissed: false,
    });
    writeDataSaverPreference({ on: true });
    expect(isDataSaverOn()).toBe(true);
    writeDataSaverPreference({ suggestionDismissed: true });
    // Patching one field keeps the other (guest and signed-in alike:
    // the preference has no account scope).
    expect(readDataSaverPreference()).toEqual({
      on: true,
      suggestionDismissed: true,
    });
    expect(localStorage.getItem(DATA_SAVER_KEY)).toContain('"on":true');
  });

  it('survives corrupt stored values', () => {
    localStorage.setItem(DATA_SAVER_KEY, 'not json');
    expect(readDataSaverPreference().on).toBe(false);
  });
});

describe('slow-connection detection (#388)', () => {
  it('flags 2G-class and save-data, not unknown or fast links', () => {
    expect(isSlowConnection({ effectiveType: 'slow-2g' })).toBe(true);
    expect(isSlowConnection({ effectiveType: '2g' })).toBe(true);
    expect(isSlowConnection({ effectiveType: '4g', saveData: true })).toBe(true);
    expect(isSlowConnection({ effectiveType: '3g', downlink: 0.2 })).toBe(true);
    expect(isSlowConnection({ effectiveType: '3g', downlink: 1.5 })).toBe(false);
    expect(isSlowConnection({ effectiveType: '4g', downlink: 10 })).toBe(false);
    expect(isSlowConnection(undefined)).toBe(false);
    expect(isSlowConnection(null)).toBe(false);
    expect(isSlowConnection({})).toBe(false);
  });

  it('suggests only when slow, off, and not dismissed', () => {
    const slow = { effectiveType: '2g' };
    expect(
      shouldSuggestDataSaver({ on: false, suggestionDismissed: false }, slow),
    ).toBe(true);
    expect(
      shouldSuggestDataSaver({ on: true, suggestionDismissed: false }, slow),
    ).toBe(false);
    expect(
      shouldSuggestDataSaver({ on: false, suggestionDismissed: true }, slow),
    ).toBe(false);
    expect(
      shouldSuggestDataSaver(
        { on: false, suggestionDismissed: false },
        { effectiveType: '4g' },
      ),
    ).toBe(false);
  });
});

describe('standalone crisis page (#388)', () => {
  const html = readFileSync(resolve('public/crisis.html'), 'utf8');
  const js = readFileSync(resolve('public/crisis.js'), 'utf8');

  it('whole critical path is under the 50KB budget, raw and gzip', () => {
    const raw =
      new TextEncoder().encode(html).length +
      new TextEncoder().encode(js).length;
    const gz = gzipSync(html).length + gzipSync(js).length;
    expect(raw).toBeLessThan(50_000);
    expect(gz).toBeLessThan(50_000);
  });

  it('requests nothing external: no media, AI, maps or fonts', () => {
    // The only subresource is the same-origin bootstrap script.
    expect(html).toContain('<script src="/crisis.js"></script>');
    // SW validates this marker before caching/serving (#542).
    expect(html).toContain('data-standalone-crisis="1"');
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/<img|<audio|<video|<iframe|<link/i);
    expect(js).not.toMatch(/fetch\(|XMLHttpRequest|https?:\/\//);
  });

  it('puts 999 first and lists every verified helpline correctly', () => {
    const first999 = html.indexOf('href="tel:999"');
    const firstOther = html.indexOf('href="tel:09612119911"');
    expect(first999).toBeGreaterThan(-1);
    expect(first999).toBeLessThan(firstOther);
    for (const line of PREDEFINED_HELPLINES) {
      expect(html).toContain(line.phone);
      expect(html).toContain(`href="tel:${line.tel}"`);
      expect(html).toContain(line.hours.en);
      expect(html).toContain(line.hours.bn);
    }
    // Kaan Pete Roi: correct number/hours, never 24/7 or free.
    expect(html).toContain('09612-119911');
    expect(html).toContain('Daily 3pm–3am (not 24 hours)');
    expect(html).toContain('প্রতিদিন বিকেল ৩টা–রাত ৩টা (২৪ ঘণ্টা নয়)');
    expect(html).not.toMatch(/Kaan Pete Roi[^<]*24\/7/);
  });

  it('is complete in EN and BN with toggle and clear exit', () => {
    expect(html).toContain('data-lang="en"');
    expect(html).toContain('data-lang="bn"');
    expect(html).toContain('Slow breathing');
    expect(html).toContain('ধীরে শ্বাস নিন');
    expect(html).toContain('Grounding 5–4–3–2–1');
    expect(html).toContain('গ্রাউন্ডিং ৫–৪–৩–২–১');
    expect(html).toContain('Exit to full app');
    expect(html).toContain('পুরো অ্যাপে ফিরুন');
    expect(html).toContain('id="lang-en"');
    expect(html).toContain('id="lang-bn"');
    // Toggle shares the app language key; turn-off clears the mode.
    expect(js).toContain('psw_language');
    expect(js).toContain('psw_data_saver');
  });

  it('defines visible :focus-visible outlines including forced-colors mode (#808)', () => {
    expect(html).toMatch(/a:focus-visible\s*,\s*button:focus-visible\{[^}]*outline:[^}]*outline-offset:/);
    expect(html).toMatch(/\.call999:focus-visible\{[^}]*outline:[^}]*outline-offset:/);
    expect(html).toMatch(
      /@media \(forced-colors:active\)\{.*a:focus-visible,button:focus-visible\{[^}]*outline:[^}]*Highlight/,
    );
  });
});
