import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LatestArticles from './LatestArticles';
import { LanguageProvider } from '../i18n/LanguageContext';
import sampleFixture from '../lib/__fixtures__/europePmcSample.json';
import { runLearningAi } from '../lib/learningAi';

vi.mock('../lib/learningAi', () => ({
  runLearningAi: vi.fn(),
}));

const runLearningAiMock = vi.mocked(runLearningAi);

function stubArticlesFetch() {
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
}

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
    runLearningAiMock.mockReset();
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

  it('auto-loads Bangla summaries sequentially in Bangla mode, with AI disclosure, and caches by article id (#129)', async () => {
    localStorage.setItem('psw_language', 'bn');
    stubArticlesFetch();
    let active = 0;
    let maxActive = 0;
    runLearningAiMock.mockImplementation(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return {
        text: 'গবেষণায় দেখা গেছে, কাঠামোবদ্ধ থেরাপি প্যানিকের তীব্রতা কমিয়েছে।',
        model: { label: 'Test Model' },
        attempts: [],
        usedOffline: false,
        truncatedInput: false,
      } as unknown as Awaited<ReturnType<typeof runLearningAi>>;
    });

    const { unmount } = renderLatest();

    // No button needed: summaries load on their own in Bangla mode.
    expect(
      (await screen.findAllByText(/গবেষণায় দেখা গেছে, কাঠামোবদ্ধ থেরাপি/))
        .length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByRole('button', { name: /বাংলা সংক্ষেপ:/ }),
    ).toBeNull();
    // Every displayed card gets one, one at a time.
    await waitFor(() =>
      expect(
        screen.getAllByText(/গবেষণায় দেখা গেছে, কাঠামোবদ্ধ থেরাপি/).length,
      ).toBe(
        screen.getAllByRole('link', { name: /মূল প্রবন্ধটি পড়ুন/ }).length,
      ),
    );
    expect(runLearningAiMock.mock.calls.length).toBeGreaterThan(1);
    expect(maxActive).toBe(1);
    // AI disclosure, with the model named.
    expect(screen.getAllByText(/AI-তৈরি/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Test Model/).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/ব্যক্তিগত চিকিৎসা পরামর্শ ভাববেন না/).length,
    ).toBeGreaterThan(0);
    // Date/source journal, original link and English summary stay visible.
    expect(
      screen.getAllByText(/Journal of Anxiety Disorders/).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole('link', { name: /মূল প্রবন্ধটি পড়ুন/ }).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/panic severity over 12 weeks/).length,
    ).toBeGreaterThan(0);
    // Reuses the learningAi BN summary path, abstract only.
    expect(runLearningAiMock.mock.calls[0][0]).toMatchObject({
      kind: 'summary',
      outputLang: 'bn',
    });
    expect(runLearningAiMock.mock.calls[0][0].sourceText).toContain(
      'Panic disorder affects daily functioning',
    );
    // Cached by article id, one entry per summarised article.
    const cached = JSON.parse(
      localStorage.getItem('psw_latest_articles_bn_v1') ?? '{}',
    ) as Record<string, { text: string }>;
    expect(Object.keys(cached).length).toBe(
      runLearningAiMock.mock.calls.length,
    );
    expect(Object.values(cached).map((e) => e.text)).toContain(
      'গবেষণায় দেখা গেছে, কাঠামোবদ্ধ থেরাপি প্যানিকের তীব্রতা কমিয়েছে।',
    );

    // A fresh mount shows cached summaries without new AI calls.
    const callsBefore = runLearningAiMock.mock.calls.length;
    unmount();
    renderLatest();
    expect(
      (await screen.findAllByText(/গবেষণায় দেখা গেছে, কাঠামোবদ্ধ থেরাপি/))
        .length,
    ).toBe(callsBefore);
    expect(runLearningAiMock.mock.calls.length).toBe(callsBefore);
  });

  it('shows an honest error and keeps the English summary + original when Bangla AI fails (#129)', async () => {
    localStorage.setItem('psw_language', 'bn');
    stubArticlesFetch();
    runLearningAiMock.mockResolvedValue({
      text: '',
      model: { label: 'Offline' },
      attempts: [],
      usedOffline: true,
      truncatedInput: false,
    } as unknown as Awaited<ReturnType<typeof runLearningAi>>);

    renderLatest();

    expect(
      (await screen.findAllByText(/বাংলা সংক্ষেপ এখন তৈরি করা যায়নি/)).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(/কিছু তৈরি করা হয়নি/).length).toBeGreaterThan(0);
    // English fallback and original link remain; nothing cached.
    expect(
      screen.getAllByText(/panic severity over 12 weeks/).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole('link', { name: /মূল প্রবন্ধটি পড়ুন/ }).length,
    ).toBeGreaterThan(0);
    expect(localStorage.getItem('psw_latest_articles_bn_v1')).toBeNull();
  });

  it('makes no Bangla AI calls in English UI mode (#129)', async () => {
    stubArticlesFetch();
    renderLatest();
    expect(
      await screen.findByText(
        'Cognitive behavioral therapy for panic disorder: a randomized controlled trial',
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /বাংলা সংক্ষেপ:/ }),
    ).toBeNull();
    expect(screen.queryByText(/বাংলা সংক্ষেপ \(AI\)/)).toBeNull();
    expect(runLearningAiMock).not.toHaveBeenCalled();
  });
});
