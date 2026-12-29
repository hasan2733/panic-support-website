import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import ArticleReader from './ArticleReader';
import { LanguageProvider } from '../i18n/LanguageContext';
import type { ReaderDocument } from '../data/learning';
import { resetKeylessHealth } from '../lib/keylessAutoRoute';
import {
  clearLearningProgressCache,
  emptyLearningProgress,
  saveLearningProgress,
  setLastSection,
} from '../lib/learningProgress';

vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => '',
}));

// LanguageProvider reads the signed-in user for account language sync.
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

const doc: ReaderDocument = {
  id: 'test-doc',
  kind: 'resource',
  title: 'Understanding Panic',
  subtitle: 'A short test document',
  sourceLabel: 'Test source',
  sections: [
    {
      id: 'what',
      titleEn: 'What panic feels like',
      titleBn: 'প্যানিক কেমন লাগে',
      paragraphsEn: [
        'Panic can make breathing feel fast and shallow for a while.',
        'The feeling usually peaks within about ten minutes.',
      ],
      paragraphsBn: ['প্যানিকে শ্বাস দ্রুত মনে হতে পারে।'],
    },
    {
      id: 'calm',
      titleEn: 'Calming the body',
      titleBn: 'শরীর শান্ত করা',
      paragraphsEn: ['Slow breathing can help the body settle again.'],
      paragraphsBn: [],
    },
  ],
  mcqSourceEn: [
    'Panic can make breathing feel fast and shallow.',
    'The feeling usually peaks within about ten minutes.',
    'Slow breathing can help the body settle again.',
    'Panic feelings are uncomfortable but not dangerous.',
  ],
  mcqDistractorEn: [
    'Panic always needs emergency surgery.',
    'Holding your breath cures panic instantly.',
    'Panic only happens to weak people.',
    'Caffeine always stops a panic attack.',
  ],
  mcqSourceBn: [],
  mcqDistractorBn: [],
  mcqFixed: [],
};

function renderReaderWithSource() {
  return render(
    <LanguageProvider>
      <ArticleReader
        doc={{ ...doc, sourceUrl: 'https://example.org/panic-source' }}
        onBack={() => undefined}
      />
    </LanguageProvider>,
  );
}

function renderReader() {
  return render(
    <LanguageProvider>
      <ArticleReader doc={doc} onBack={() => undefined} />
    </LanguageProvider>,
  );
}

const encoder = new TextEncoder();
function sseResponse(text: string): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encoder.encode(
          `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: null }] })}\n\n`,
        ),
      );
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

beforeAll(() => installFakeIndexedDb());
beforeEach(() => {
  localStorage.clear();
  // Encrypted store (#512) caches in memory; drop it between tests.
  clearLearningProgressCache(null);
  resetKeylessHealth();
  vi.unstubAllGlobals();
});

describe('ArticleReader clarity', () => {
  it('renders contents links in a defined, readable colour (not mist-200)', () => {
    renderReader();
    const link = screen.getByRole('button', {
      name: /What panic feels like/,
    });
    expect(link.className).toContain('text-mist-100');
    expect(link.className).not.toContain('mist-200');
    expect(
      screen.getByText(/Read one chapter at a time/),
    ).toBeTruthy();
  });

  it('highlights search matches strongly in the text', () => {
    const { container } = renderReader();
    fireEvent.change(screen.getByPlaceholderText(/Search a word/), {
      target: { value: 'breathing' },
    });
    expect(screen.getByText(/match\(es\)/)).toBeTruthy();
    const marks = container.querySelectorAll('mark');
    expect(marks.length).toBeGreaterThan(0);
    expect(marks[0].className).toContain('font-semibold');
    expect(marks[0].className).toContain('underline');
    expect(marks[0].className).not.toContain('mist-200');
  });

  it('labels quiz answers clearly after answering', () => {
    renderReader();
    fireEvent.click(screen.getByRole('button', { name: 'Start quiz' }));
    expect(screen.getByText(/Question 1 of/)).toBeTruthy();
    const wrong = doc.mcqDistractorEn
      .map((text) =>
        screen.queryByRole('button', { name: new RegExp(text.slice(0, 24)) }),
      )
      .find(Boolean);
    expect(wrong).toBeTruthy();
    fireEvent.click(wrong as HTMLElement);
    expect(screen.getByText('✗ Your answer')).toBeTruthy();
    expect(screen.getByText('✓ Correct answer')).toBeTruthy();
    expect(screen.getByText(/Not quite/)).toBeTruthy();
    expect(screen.getByText(/From the text:/)).toBeTruthy();
  });
});

describe('ArticleReader one language model', () => {
  it('article follows app language, ignoring stale separate reader preference', () => {
    localStorage.setItem('psw_language', 'bn');
    localStorage.setItem('psw_summary_lang', 'en');
    renderReader();
    expect(screen.getByText('অধ্যায়সমূহ')).toBeTruthy();
    expect(screen.queryByText('Chapters')).toBeNull();
    expect(screen.getAllByText('প্যানিক কেমন লাগে').length).toBeGreaterThan(0);
    // Switching in the reader switches the whole app language too.
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByText('Chapters')).toBeTruthy();
    expect(localStorage.getItem('psw_language')).toBe('en');
  });
});

describe('ArticleReader AI help', () => {
  it('shows a streamed AI summary with an honest AI badge', async () => {
    const fetchFn = vi.fn<
      (url: string, init?: RequestInit) => Promise<Response>
    >(async () => sseResponse('Panic peaks, then settles.'));
    vi.stubGlobal('fetch', fetchFn);
    renderReader();
    fireEvent.click(
      screen.getByRole('button', { name: /AI summary of this text/ }),
    );
    expect(await screen.findByText('Panic peaks, then settles.')).toBeTruthy();
    expect(screen.getByText(/AI · Mistral Nemo/)).toBeTruthy();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchFn.mock.calls[0][1]?.body));
    expect(body.stream).toBe(true);
  });

  it('falls back to a labelled offline extract when every model is limited', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: 'limited' }), { status: 429 }),
    );
    vi.stubGlobal('fetch', fetchFn);
    renderReader();
    fireEvent.click(
      screen.getByRole('button', { name: /AI summary of this text/ }),
    );
    expect(await screen.findByText('Offline extract — not AI')).toBeTruthy();
    expect(screen.getByText(/Nothing was generated/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try AI again' })).toBeTruthy();
    // Every keyless model was tried before giving up.
    expect(fetchFn.mock.calls.length).toBe(5);
  });
});

describe('ArticleReader chapters', () => {
  it('shows one chapter at a time with diagram and prev/next', () => {
    renderReader();
    expect(screen.getAllByText(/Chapter 1 of 2/).length).toBeGreaterThan(0);
    // Chapter-specific flowchart diagram carries this chapter's key ideas.
    expect(
      screen.getByRole('img', { name: /Key ideas: What panic feels like/i }),
    ).toBeTruthy();
    expect(
      screen.queryByText('Slow breathing can help the body settle again.'),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Next chapter/ }));
    expect(screen.getAllByText(/Chapter 2 of 2/).length).toBeGreaterThan(0);
    expect(
      screen.getByText('Slow breathing can help the body settle again.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Previous chapter/ }));
    expect(screen.getAllByText(/Chapter 1 of 2/).length).toBeGreaterThan(0);
  });

  it('resumes at the last chapter read', () => {
    saveLearningProgress(
      setLastSection(emptyLearningProgress(), doc.id, 'calm'),
    );
    renderReader();
    expect(screen.getAllByText(/Chapter 2 of 2/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Welcome back/)).toBeTruthy();
  });

  it('chapter AI summary sends only this chapter', async () => {
    const fetchFn = vi.fn<
      (url: string, init?: RequestInit) => Promise<Response>
    >(async () => sseResponse('Chapter summary.'));
    vi.stubGlobal('fetch', fetchFn);
    renderReader();
    fireEvent.click(
      screen.getByRole('button', { name: /AI summary of this chapter/ }),
    );
    expect(await screen.findByText('Chapter summary.')).toBeTruthy();
    const body = JSON.parse(String(fetchFn.mock.calls[0][1]?.body));
    const sent = JSON.stringify(body);
    expect(sent).toContain('What panic feels like');
    expect(sent).not.toContain('Slow breathing can help');
  });
});

describe('ArticleReader MCQ review + chapter time (#480, #476)', () => {
  it('shows about-read/listen time in the chapter list', () => {
    renderReader();
    expect(
      screen.getAllByText(/about 1 min read · 1 min listen/).length,
    ).toBeGreaterThan(0);
  });

  it('end-of-round review shows right and wrong answers with explanations', () => {
    renderReader();
    fireEvent.click(screen.getByRole('button', { name: 'Start quiz' }));
    for (let step = 0; step < 8; step += 1) {
      if (screen.queryByText(/You scored/)) break;
      const pool =
        step === 0 ? doc.mcqDistractorEn : doc.mcqSourceEn;
      const option = pool
        .map((text) =>
          screen.queryByRole('button', {
            name: new RegExp(
              text.slice(0, 24).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
            ),
          }),
        )
        .find(Boolean);
      expect(option, `option at step ${step}`).toBeTruthy();
      fireEvent.click(option as HTMLElement);
      fireEvent.click(
        screen.getByRole('button', { name: /Next question|See score/ }),
      );
    }
    expect(screen.getByText(/You scored/)).toBeTruthy();
    expect(screen.getByText('Review your answers')).toBeTruthy();
    expect(screen.getByText(/✗ Missed — your answer:/)).toBeTruthy();
    expect(screen.getAllByText(/✓ Correct — your answer:/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Correct answer:/)).toBeTruthy();
    expect(screen.getAllByText(/From the text:/).length).toBeGreaterThan(0);
    expect(
      screen.getByRole('button', { name: 'Play another round' }),
    ).toBeTruthy();
  });
});

describe('Learn citation/source links (#422)', () => {
  it('official-source link opens safely: target _blank + rel noopener noreferrer', () => {
    renderReaderWithSource();
    const link = screen.getByRole('link', {
      name: /Open the official source/,
    });
    expect(link).toHaveAttribute('href', 'https://example.org/panic-source');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.getAttribute('rel')).toContain('noreferrer');
  });
});
