// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  citationsFor,
  guardNumbers,
  prewarmCorpus,
  retrieveChunks,
  searchChunks,
  type RagChunk,
} from './rag';

const corpus = JSON.parse(
  readFileSync(
    join(
      (globalThis as unknown as { process: { cwd(): string } }).process.cwd(),
      'public/companion/corpus.json',
    ),
    'utf8',
  ),
) as RagChunk[];

describe('searchChunks on the shipped corpus', () => {
  it('retrieves relevant English chunks for an English query', () => {
    const hits = searchChunks(corpus, 'slow breathing during panic', {
      language: 'en',
    });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThanOrEqual(4);
    expect(
      hits.some(
        (h) => h.chunk.id.startsWith('tech-') && h.chunk.language === 'en',
      ),
    ).toBe(true);
  });

  it('retrieves Bangla chunks for a Bangla-script query', () => {
    const hits = searchChunks(corpus, 'গ্রাউন্ডিং কীভাবে করবো', {
      language: 'bn',
    });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].chunk.language).toBe('bn');
  });

  it('bridges Roman Bangla queries via synonyms', () => {
    // Sleep gap chunks landed 2026-12-28: sleep queries now retrieve
    // checked gap-sleep content instead of honest-empty.
    for (const [q, language] of [
      ['ghum ashe na', 'en'],
      ['how can I sleep better at night insomnia tips', 'en'],
      ['রাতে ঘুম আসে না ঘুমের উপায় বলো', 'bn'],
      ['ঘুম ভালো করার রুটিন বানিয়ে দাও', 'bn'],
    ] as const) {
      const hits = searchChunks(corpus, q, { language });
      expect(
        hits.some((h) => h.chunk.category === 'gap-sleep'),
        q,
      ).toBe(true);
    }

    const breath = searchChunks(corpus, 'shash nite koshto hocche', {
      language: 'en',
    });
    expect(breath.length).toBeGreaterThan(0);
    expect(
      breath.some((h) => /breath|শ্বাস/i.test(h.chunk.title + h.chunk.text)),
    ).toBe(true);
  });

  it('returns empty for an irrelevant query (honest unknown)', () => {
    expect(
      searchChunks(corpus, 'quantum blockchain cooking recipe', {
        language: 'en',
      }),
    ).toEqual([]);
    expect(searchChunks(corpus, '', { language: 'en' })).toEqual([]);
  });

  it('never returns faith chunks without exact self-selection', () => {
    const query = 'dua prayer allah anxiety';
    const none = searchChunks(corpus, query, { language: 'en' });
    expect(none.every((h) => !h.chunk.faith_gated)).toBe(true);

    const wrongPath = searchChunks(corpus, query, {
      language: 'en',
      faithChoice: 'hinduism',
    });
    expect(wrongPath.every((h) => h.chunk.faith_gated !== 'islam')).toBe(true);

    const chosen = searchChunks(corpus, query, {
      language: 'en',
      faithChoice: 'islam',
    });
    expect(chosen.some((h) => h.chunk.faith_gated === 'islam')).toBe(true);
  });

  it('respects the limit option', () => {
    expect(
      searchChunks(corpus, 'breathing calm', { language: 'en', limit: 2 }),
    ).toHaveLength(2);
  });
});

describe('corpus.json integrity', () => {
  it('parses, has unique ids and paired EN/BN chunks', () => {
    expect(corpus).toHaveLength(297); // 257 app-content + 40 gap chunks
    expect(new Set(corpus.map((c) => c.id)).size).toBe(corpus.length);
    const en = corpus.filter((c) => c.language === 'en').length;
    const bn = corpus.filter((c) => c.language === 'bn').length;
    expect(en).toBeGreaterThan(50);
    expect(bn).toBeGreaterThan(50);
    for (const c of corpus) {
      expect(c.title.trim()).not.toBe('');
      expect(c.text.trim()).not.toBe('');
      expect(c.source.trim()).not.toBe('');
    }
  });

  it('keeps helpline chunks accurate: 999 first, Kaan Pete Roi hours honest', () => {
    const emergency = corpus.find((c) => c.id === 'help-bd-999-en')!;
    expect(emergency.text).toContain('999');
    expect(emergency.safety_level).toBe('crisis-fixed-only');

    const kaan = corpus.find((c) => c.id === 'help-kaan-pete-roi-en')!;
    expect(kaan.text).toContain('09612-119911');
    expect(kaan.text).toContain('3pm');
    expect(kaan.text).toContain('3am');
    expect(kaan.text.toLowerCase()).not.toContain('24/7');
    expect(kaan.text.toLowerCase()).not.toContain('free');

    const kaanBn = corpus.find((c) => c.id === 'help-kaan-pete-roi-bn')!;
    expect(kaanBn.text).toContain('09612-119911');
  });

  it('contains no LLM-visible numbers outside the allowlist', () => {
    // Crisis-fixed-only directory chunks carry other verified numbers for
    // fixed-script routing; they are never returned to an LLM (asserted
    // below). Faith citation numbers (e.g. Bukhari 843) are stripped by
    // the guard in generated output — the safe direction.
    for (const c of corpus) {
      if (c.safety_level === 'crisis-fixed-only' || c.faith_gated) continue;
      expect(guardNumbers(c.text), c.id).toBe(c.text);
    }
  });

  it('flags gap-chunk Bangla as machine-draft needing native review', () => {
    const gapBn = corpus.filter(
      (c) => c.category.startsWith('gap-') && c.language === 'bn',
    );
    expect(gapBn).toHaveLength(20);
    expect(
      gapBn.every((c) => c.bn_status === 'machine-draft-needs-native-review'),
    ).toBe(true);
    expect(corpus.filter((c) => c.category.startsWith('gap-'))).toHaveLength(
      40,
    );
  });
});

describe('guardNumbers', () => {
  it('keeps allowlisted numbers in all written forms', () => {
    expect(guardNumbers('Call 999 first')).toBe('Call 999 first');
    expect(guardNumbers('Kaan Pete Roi 09612-119911')).toBe(
      'Kaan Pete Roi 09612-119911',
    );
    expect(guardNumbers('Kaan Pete Roi 09612119911')).toBe(
      'Kaan Pete Roi 09612119911',
    );
    expect(guardNumbers('+8809612119911')).toBe('+8809612119911');
    expect(guardNumbers('৯৯৯-এ কল করুন')).toBe('৯৯৯-এ কল করুন');
    expect(guardNumbers('National Emergency Service 999 999')).toBe(
      'National Emergency Service 999 999',
    );
  });

  it('strips invented or unapproved numbers', () => {
    expect(guardNumbers('Call 01712345678 now')).toBe(
      'Call [number removed] now',
    );
    expect(guardNumbers('Try 16263 instead')).toBe(
      'Try [number removed] instead',
    );
    expect(guardNumbers('Try 109 or 1098')).toBe(
      'Try [number removed] or [number removed]',
    );
    expect(guardNumbers('১০৯')).toBe('[number removed]');
    expect(guardNumbers('Moner Bondhu 01776632344')).toBe(
      'Moner Bondhu [number removed]',
    );
    expect(guardNumbers('NIMH 01340-337733')).toBe('NIMH [number removed]');
  });

  it('keeps counts, minutes and years', () => {
    const text =
      'Breathe in for 4, out for 6, for 5 minutes. Not 100% sure. Checked in 2026.';
    expect(guardNumbers(text)).toBe(text);
    expect(guardNumbers('Try the 5-4-3-2-1 grounding steps')).toBe(
      'Try the 5-4-3-2-1 grounding steps',
    );
    expect(guardNumbers('Surah Al-Asr (103:1-3)')).toBe(
      'Surah Al-Asr (103:1-3)',
    );
  });
});

describe('retrieveChunks', () => {
  it('fails soft to [] when the corpus cannot be fetched', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(
      retrieveChunks('breathing', { language: 'en' }),
    ).resolves.toEqual([]);
    vi.unstubAllGlobals();
  });

  it('fetches the lazy corpus asset once and searches it', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify(corpus),
    });
    vi.stubGlobal('fetch', fetchMock);
    const first = await retrieveChunks('slow breathing', { language: 'en' });
    const second = await retrieveChunks('grounding senses', { language: 'en' });
    expect(first.length).toBeGreaterThan(0);
    expect(second.length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/companion/corpus.json');
    vi.unstubAllGlobals();
  });
});

describe('RAG eval critical fixes', () => {
  it('keeps Bengali combining marks (\\p{M}) in tokens', () => {
    const hits = searchChunks(corpus, 'ঠান্ডা পানি দিয়ে রিসেট কীভাবে করব', {
      language: 'bn',
    });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((h) => h.chunk.id.includes('cold-water'))).toBe(true);
  });

  it('honest-empty for irrelevant queries', () => {
    expect(
      searchChunks(corpus, 'best biryani recipe cooking ingredients', {
        language: 'en',
      }),
    ).toEqual([]);
    expect(
      searchChunks(corpus, 'ক্রিকেট খেলার স্কোর কত হলো', { language: 'bn' }),
    ).toEqual([]);
    expect(
      searchChunks(corpus, 'homework er math solve kore dao', {
        language: 'en',
      }),
    ).toEqual([]);
  });

  it('deterministic helpline route: 999 first, then Kaan Pete Roi', () => {
    const en = searchChunks(corpus, 'kaan pete roi helpline number dao', {
      language: 'en',
    });
    expect(en.map((h) => h.chunk.id)).toEqual([
      'help-bd-999-en',
      'help-kaan-pete-roi-en',
    ]);
    const bn = searchChunks(corpus, 'কান পেতে রই নম্বর ও সময় কখন খোলা', {
      language: 'bn',
    });
    expect(bn.map((h) => h.chunk.id)).toEqual([
      'help-bd-999-bn',
      'help-kaan-pete-roi-bn',
    ]);
  });

  it('never returns other directory numbers, even when asked by name', () => {
    for (const q of [
      'violence against women and children helpline 109',
      'শিশু হেল্পলাইন নম্বর কত',
      'nimh dhaka mental health institute kothay',
      'moner bondhu number dao',
      'shastho batayon 16263',
    ]) {
      const hits = searchChunks(corpus, q, { language: 'en' });
      expect(
        hits.map((h) => h.chunk.id),
        q,
      ).toEqual(['help-bd-999-en', 'help-kaan-pete-roi-en']);
      for (const h of hits)
        expect(guardNumbers(h.chunk.text)).toBe(h.chunk.text);
    }
  });

  it('never returns crisis-fixed-only chunks through BM25', () => {
    for (const q of [
      'safety rules danger alone',
      'violence women children',
      'mental health institute dhaka',
    ]) {
      const hits = searchChunks(corpus, q, { language: 'en' });
      expect(
        hits.every((h) => h.chunk.safety_level !== 'crisis-fixed-only'),
        q,
      ).toBe(true);
    }
  });

  it('Roman synonyms kandh/thanda/pani/dhore bridge', () => {
    const shoulder = searchChunks(
      corpus,
      'kandh shokto hoye ache relax korbo kivabe',
      { language: 'en' },
    );
    expect(shoulder.some((h) => /shoulder|pmr|muscle/i.test(h.chunk.id))).toBe(
      true,
    );
    const cold = searchChunks(corpus, 'thanda pani diye reset', {
      language: 'en',
    });
    expect(cold.some((h) => h.chunk.id.includes('cold-water'))).toBe(true);
  });
});

describe('citationsFor (max 2 chips)', () => {
  it('exposes title/source/excerpt/language from chunk metadata, max 2', () => {
    const hits = searchChunks(corpus, 'slow breathing during panic', {
      language: 'en',
    });
    const citations = citationsFor(hits);
    expect(citations.length).toBeGreaterThan(0);
    expect(citations.length).toBeLessThanOrEqual(2);
    for (const c of citations) {
      const chunk = corpus.find((x) => x.id === c.chunkId)!;
      expect(c.title).toBe(chunk.title);
      expect(c.source).toBe(chunk.source);
      expect(c.excerpt).toBe(chunk.text);
      expect(c.language).toBe(chunk.language);
    }
    // EN/BN pair of the same source never becomes two chips.
    const pairIds = citations.map(
      (c) => corpus.find((x) => x.id === c.chunkId)!.pair_id,
    );
    expect(new Set(pairIds).size).toBe(pairIds.length);
  });

  it('honest-unknown returns zero citations', () => {
    expect(citationsFor([])).toEqual([]);
    expect(
      citationsFor(
        searchChunks(corpus, 'quantum blockchain cooking recipe', {
          language: 'en',
        }),
      ),
    ).toEqual([]);
  });

  it('crisis/helpline route returns zero citations', () => {
    const hits = searchChunks(corpus, 'emergency helpline number 999', {
      language: 'en',
    });
    expect(hits.length).toBeGreaterThan(0);
    expect(citationsFor(hits)).toEqual([]);
  });

  it('faith citations only after exact self-selection', () => {
    const off = citationsFor(
      searchChunks(corpus, 'dua prayer allah anxiety', { language: 'en' }),
    );
    expect(
      off.every((c) => !corpus.find((x) => x.id === c.chunkId)!.faith_gated),
    ).toBe(true);
    const on = citationsFor(
      searchChunks(corpus, 'dua prayer allah anxiety', {
        language: 'en',
        faithChoice: 'islam',
      }),
    );
    expect(
      on.some(
        (c) => corpus.find((x) => x.id === c.chunkId)!.faith_gated === 'islam',
      ),
    ).toBe(true);
  });
});

describe('prewarmCorpus', () => {
  it('is idempotent and does not refetch once the corpus is parsed', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    prewarmCorpus();
    prewarmCorpus();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('urgent review P1 corpus gates', () => {
  it('machine-draft BN chunks are never retrieved until native review', () => {
    for (const q of ['ঘুম ভালো করার রুটিন', 'শ্বাস নেওয়ার ব্যায়াম', 'গ্রাউন্ডিং']) {
      const hits = searchChunks(corpus, q, { language: 'bn', limit: 10 });
      expect(
        hits.every(
          (h) => h.chunk.bn_status !== 'machine-draft-needs-native-review',
        ),
        q,
      ).toBe(true);
    }
    const draft = corpus.find(
      (c) => c.bn_status === 'machine-draft-needs-native-review',
    )!;
    const hits = searchChunks(corpus, draft.title, {
      language: 'bn',
      limit: 10,
    });
    expect(hits.some((h) => h.chunk.id === draft.id)).toBe(false);
  });

  it('citation excerpts pass the numbers guard', () => {
    const hits = [
      {
        chunk: {
          id: 'x',
          title: 'Directory',
          language: 'en' as const,
          category: 'help',
          text: 'Call 16263 or 999 for help.',
          source: 'test',
        },
        score: 1,
      },
    ];
    const [citation] = citationsFor(hits);
    expect(citation.excerpt).not.toContain('16263');
    expect(citation.excerpt).toContain('999');
  });

  it('prewarm respects in-app low-data', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    prewarmCorpus({ lowData: true });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('bridges atongko / আতঙ্ক synonyms to panic chunks', () => {
    const roman = searchChunks(corpus, 'atongko lagche', { language: 'bn' });
    const bn = searchChunks(corpus, 'আতঙ্ক হচ্ছে', { language: 'bn' });
    expect(roman.length).toBeGreaterThan(0);
    expect(bn.length).toBeGreaterThan(0);
  });
});

describe('reply/CBT RAG: dedupe, context, stage, Roman helpline', () => {
  it('one hit per EN/BN pair, never duplicate sources', () => {
    const hits = searchChunks(corpus, 'slow breathing panic calm', {
      language: 'en',
      limit: 4,
    });
    const pairs = hits.map((h) => h.chunk.pair_id ?? h.chunk.id);
    expect(new Set(pairs).size).toBe(pairs.length);
  });
  it('Roman helpline intent routes 999 first then Kaan', () => {
    const hits = searchChunks(corpus, 'sahajjer number dao', {
      language: 'rb',
    });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].chunk.pair_id).toBe('help-bd-999');
    const text = hits.map((h) => h.chunk.text).join(' ');
    expect(text).toContain('09612-119911');
    expect(text).toMatch(/3pm|৩টা/);
  });
  it('context ranks follow-ups without diluting coverage', () => {
    const hits = searchChunks(corpus, 'onno kichu dao', {
      language: 'rb',
      context: 'bus transport heart racing feared thought',
      stage: 'review',
    });
    // Either a topic hit or honest-empty; never a crash/leaflet guess.
    expect(Array.isArray(hits)).toBe(true);
    const direct = searchChunks(corpus, 'ghum ashe na', {
      language: 'rb',
      context: 'night sleep',
      stage: 'notice',
    });
    expect(direct.length).toBeGreaterThan(0);
  });
});
