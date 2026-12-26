import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ArticleReader from './ArticleReader';
import { LanguageProvider } from '../i18n/LanguageContext';
import type { ReaderDocument } from '../data/learning';
import { resetKeylessHealth } from '../lib/keylessAutoRoute';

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

beforeEach(() => {
  localStorage.clear();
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
      screen.getByText('Tap a section to jump straight to it.'),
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
