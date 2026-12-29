// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isKnownAppRoute } from './appRoutes';

const SITEMAP_ORIGIN = 'https://anotherpanicattack.web.app';

// Public, indexable paths only. isKnownAppRoute alone is too broad for a
// sitemap: it also accepts admin, share and deep-link URLs, which must never
// be advertised to search engines.
const PUBLIC_INDEXABLE_PATHS = new Set(['/']);

function sitemapErrors(xml: string): string[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    return ['sitemap.xml is not well-formed XML'];
  }
  const locs = Array.from(doc.getElementsByTagName('loc')).map((el) =>
    (el.textContent ?? '').trim(),
  );
  if (locs.length === 0) return ['sitemap.xml declares no <loc> entries'];

  const errors: string[] = [];
  const seen = new Set<string>();
  for (const loc of locs) {
    let url: URL;
    try {
      url = new URL(loc);
    } catch {
      errors.push(`sitemap entry "${loc}" is not an absolute URL`);
      continue;
    }
    if (seen.has(url.href)) errors.push(`duplicate sitemap entry "${loc}"`);
    seen.add(url.href);
    if (url.origin !== SITEMAP_ORIGIN) {
      errors.push(`sitemap entry "${loc}" is not on ${SITEMAP_ORIGIN}`);
      continue;
    }
    if (url.search !== '' || url.hash !== '') {
      errors.push(`sitemap entry "${loc}" must not carry a query or fragment`);
      continue;
    }
    const path =
      url.pathname.length > 1
        ? url.pathname.replace(/\/+$/, '')
        : url.pathname;
    if (!PUBLIC_INDEXABLE_PATHS.has(path)) {
      errors.push(`sitemap entry "${loc}" is not a public indexable route`);
      continue;
    }
    if (!isKnownAppRoute(url)) {
      errors.push(`sitemap entry "${loc}" is not a known app route`);
    }
  }
  return errors;
}

const wrap = (loc: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${loc}</loc></url></urlset>`;

describe('sitemap routes', () => {
  it('points every sitemap URL at a real public route', () => {
    const xml = readFileSync(resolve('public/sitemap.xml'), 'utf8');
    expect(sitemapErrors(xml)).toEqual([]);
  });

  it('fails on a deliberately wrong entry', () => {
    expect(
      sitemapErrors(wrap('https://anotherpanicattack.web.app/no-such-route')),
    ).toEqual([
      'sitemap entry "https://anotherpanicattack.web.app/no-such-route" is not a public indexable route',
    ]);
  });

  it('rejects admin and deep-link URLs even though they are known routes', () => {
    for (const loc of [
      'https://anotherpanicattack.web.app/?panic=1',
      'https://anotherpanicattack.web.app/#share=abc',
    ]) {
      expect(isKnownAppRoute(new URL(loc))).toBe(true);
      expect(sitemapErrors(wrap(loc))).not.toEqual([]);
    }
  });

  it('rejects wrong origin, duplicates, empty and malformed sitemaps', () => {
    expect(sitemapErrors(wrap('https://example.com/'))).not.toEqual([]);
    expect(
      sitemapErrors(
        wrap('https://anotherpanicattack.web.app/').replace(
          '</urlset>',
          '<url><loc>https://anotherpanicattack.web.app/</loc></url></urlset>',
        ),
      ),
    ).not.toEqual([]);
    expect(sitemapErrors('<urlset></urlset>')).not.toEqual([]);
    expect(sitemapErrors('<urlset><url>')).not.toEqual([]);
  });

  it('keeps every allowlisted path a known app route', () => {
    for (const path of PUBLIC_INDEXABLE_PATHS) {
      expect(isKnownAppRoute(new URL(path, SITEMAP_ORIGIN))).toBe(true);
    }
  });
});
