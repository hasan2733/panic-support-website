import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LatestArticles from './LatestArticles';
import { LanguageProvider } from '../i18n/LanguageContext';
import sampleFixture from '../lib/__fixtures__/europePmcSample.json';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => '',
}));

function renderLatest() {
  return render(
    <LanguageProvider>
      <LatestArticles />
    </LanguageProvider>,
  );
}

describe('LatestArticles (#384)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      value: vi.fn(),
      configurable: true,
      writable: true,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders deduplicated articles, EN labels, DOI/PMID, and excludes retracted items (guest)', async () => {
    const fetchMock = vi.fn<
      (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
    >(
      async () =>
        new Response(JSON.stringify(sampleFixture), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderLatest();

    expect(
      await screen.findByText(
        'Cognitive behavioral therapy for panic disorder: a randomized controlled trial',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(/2 retracted articles were excluded for accuracy/i),
    ).toBeTruthy();
    expect(
      screen.queryByText(/Unverified biomarker claim for acute panic episodes/i),
    ).toBeNull();
    expect(
      screen.queryByText(/Duplicate masked retraction study/i),
    ).toBeNull();
    expect(
      screen.getByText(/DOI: 10\.1000\/panic\.2026\.001/),
    ).toBeTruthy();
    expect(
      screen.getByText(/Correction published — check original source/),
    ).toBeTruthy();
    // Only the search API is called — never full-text scraping.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      'https://www.ebi.ac.uk/europepmc/webservices/rest/search?',
    );
  });

  it('renders Bengali integrity and retracted-excluded labels when language is bn', async () => {
    localStorage.setItem('psw_language', 'bn');
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify(sampleFixture), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );

    renderLatest();

    expect(
      await screen.findByText(/২টি প্রত্যাহার করা প্রবন্ধ বাদ দেওয়া হয়েছে/),
    ).toBeTruthy();
    expect(
      screen.getByText(/সংশোধনী প্রকাশিত হয়েছে — মূল উৎস যাচাই করুন/),
    ).toBeTruthy();
  });

  it('passes citation provenance metadata into ArticleReader', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify(sampleFixture), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );

    renderLatest();
    const readBtn = await screen.findByRole('button', {
      name: /Read here: Longitudinal follow-up of generalized anxiety/i,
    });
    fireEvent.click(readBtn);
    expect(await screen.findByText(/About this article/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: /About this article/ }),
    );
    expect(await screen.findByText(/DOI: 10\.1000\/panic\.2026\.008/)).toBeTruthy();
    expect(
      screen.getByText(/Correction published — check original source\./),
    ).toBeTruthy();
  });

  it('stays calm and shows no fake articles when offline/failing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );

    renderLatest();
    expect(
      await screen.findByText(/Latest articles could not be loaded right now/i),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /Try again/i })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Original article/i })).toBeNull();
  });
});
