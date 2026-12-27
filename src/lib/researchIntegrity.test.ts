import { afterEach, describe, expect, it, vi } from 'vitest';
import sampleFixture from './__fixtures__/europePmcSample.json';
import {
  INTEGRITY_CACHE_VERSION,
  citationMissingLabel,
  detectIntegrityStatus,
  formatRetractedExcludedNote,
  integrityStatusLabel,
  normalizeDoi,
  processEuropePmcResults,
  validateCachedPayload,
} from './researchIntegrity';

describe('researchIntegrity Europe PMC pipeline (#384)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('runs completely offline with zero network calls', () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('CI fixture test must never hit the network');
    });
    vi.stubGlobal('fetch', fetchSpy);

    const processed = processEuropePmcResults(sampleFixture.resultList.result);
    expect(processed.articles.length).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('normalizes DOIs and collapses duplicates by DOI, PMID, and title', () => {
    expect(normalizeDoi('https://doi.org/10.1000/PANIC.2026.001.')).toBe(
      '10.1000/panic.2026.001',
    );
    expect(normalizeDoi('doi: 10.1000/AbC')).toBe('10.1000/abc');
    expect(normalizeDoi('javascript:alert(1)')).toBeNull();

    const { articles, stats } = processEuropePmcResults(
      sampleFixture.resultList.result,
    );

    // 16 raw inputs: 1 invalid dropped (bad!), 4 duplicate pairs collapsed
    // (DOI, PMID, title, retracted-pair), 2 unique retracted excluded.
    expect(stats.received).toBe(16);
    expect(stats.droppedInvalid).toBe(1);
    expect(stats.duplicatesRemoved).toBe(4);
    expect(stats.retractedExcluded).toBe(2);

    // DOI duplicate kept the peer-reviewed record over the preprint.
    const cbt = articles.find((a) => a.doi === '10.1000/panic.2026.001');
    expect(cbt).toBeDefined();
    expect(cbt!.isPreprint).toBe(false);
    expect(cbt!.journal).toBe('Journal of Anxiety Disorders');
    expect(cbt!.pmid).toBe('40000101');

    // PMID duplicate merged DOI + richer abstract from PMC copy.
    const intero = articles.find((a) => a.pmid === '40000102');
    expect(intero).toBeDefined();
    expect(intero!.doi).toBe('10.1000/bmjopen.2026.102');
    expect(intero!.url).toBe('https://doi.org/10.1000/bmjopen.2026.102');
    expect(intero!.authors).toBe('Hasan M, Begum T.');

    // Title duplicate collapsed to one entry keeping the abstract and identifiers.
    const breathing = articles.filter((a) =>
      a.title.toLowerCase().includes('breathing retraining'),
    );
    expect(breathing).toHaveLength(1);
    expect(breathing[0].doi).toBe('10.1000/panic.2026.003');
    expect(breathing[0].abstract).toContain('hyperventilation');

    // Similar but distinct studies (adults vs adolescents) MUST stay separate.
    expect(articles.some((a) => a.pmid === '40000104')).toBe(true);
    expect(articles.some((a) => a.pmid === '40000105')).toBe(true);
  });

  it('excludes retracted papers and propagates retraction across duplicates', () => {
    const { articles, stats } = processEuropePmcResults(
      sampleFixture.resultList.result,
    );
    expect(stats.retractedExcluded).toBe(2);
    expect(articles.some((a) => a.pmid === '40000106')).toBe(false);
    // Masked duplicate pair (normal MED + retracted PMC) must NOT appear.
    expect(articles.some((a) => a.pmid === '40000107')).toBe(false);

    // When explicitly included for auditing, status carries EN/BN warning label.
    const audit = processEuropePmcResults(sampleFixture.resultList.result, {
      includeRetracted: true,
    });
    const retracted = audit.articles.find((a) => a.pmid === '40000107');
    expect(retracted?.status).toBe('retracted');
    const label = integrityStatusLabel('retracted');
    expect(label?.en).toMatch(/retracted/i);
    expect(label?.bn).toContain('প্রত্যাহার');

    const excludedNote = formatRetractedExcludedNote(2);
    expect(excludedNote.en).toContain('2 retracted articles');
    expect(excludedNote.bn).toContain('২টি');
  });

  it('labels corrected and expression-of-concern papers without false positives', () => {
    const { articles, stats } = processEuropePmcResults(
      sampleFixture.resultList.result,
    );
    expect(stats.correctedCount).toBe(1);
    expect(stats.expressionOfConcernCount).toBe(1);

    const corrected = articles.find((a) => a.pmid === '40000108');
    expect(corrected?.status).toBe('corrected');
    expect(integrityStatusLabel('corrected')?.bn).toContain('সংশোধনী');

    const eoc = articles.find((a) => a.pmid === '40000109');
    expect(eoc?.status).toBe('expression-of-concern');
    expect(integrityStatusLabel('expression-of-concern')?.bn).toContain(
      'উদ্বেগ',
    );

    // Normal paper mentioning "correction" in title stays 'ok'.
    const normal = articles.find((a) => a.pmid === '40000110');
    expect(normal?.status).toBe('ok');
    expect(integrityStatusLabel('ok')).toBeNull();

    // Explicit editorial notice prefix is still caught.
    expect(
      detectIntegrityStatus({
        title: 'Retraction of: Previous panic study',
      }).status,
    ).toBe('retracted');
    expect(
      detectIntegrityStatus({
        title: 'Author Correction: Panic disorder trial',
      }).status,
    ).toBe('corrected');
  });

  it('flags incomplete citations gracefully and strips HTML markup', () => {
    const { articles, stats } = processEuropePmcResults(
      sampleFixture.resultList.result,
    );
    expect(stats.incompleteCitations).toBe(1);

    const incomplete = articles.find((a) => a.id === 'MED:40000111');
    expect(incomplete).toBeDefined();
    expect(incomplete!.title).not.toContain('<script>');
    expect(incomplete!.url).toBe('https://europepmc.org/article/MED/40000111');
    expect(incomplete!.citation.complete).toBe(false);
    expect(incomplete!.citation.missing).toEqual([
      'authors',
      'journal',
      'identifier',
    ]);

    const label = citationMissingLabel(incomplete!.citation.missing);
    expect(label.en).toContain('authors, journal, DOI/PMID');
    expect(label.bn).toContain('লেখক, জার্নাল, DOI/PMID');
  });

  it('maintains deterministic newest-first ordering with verifiable links', () => {
    const forward = processEuropePmcResults(sampleFixture.resultList.result);
    const reversed = processEuropePmcResults(
      [...sampleFixture.resultList.result].reverse(),
    );

    expect(forward.articles.map((a) => a.id)).toEqual(
      reversed.articles.map((a) => a.id),
    );
    for (const a of forward.articles) {
      expect(a.url).toMatch(
        /^https:\/\/(doi\.org|pubmed\.ncbi\.nlm\.nih\.gov|europepmc\.org)\//,
      );
    }
    const dates = forward.articles.map((a) => a.date);
    expect(dates).toEqual([...dates].sort((a, b) => b.localeCompare(a)));
  });

  it('rejects legacy cache payloads and tampered URLs', () => {
    const now = 1_700_000_000_000;
    // Legacy v2 cache without integrityVersion must be invalidated.
    expect(
      validateCachedPayload(
        { savedAt: now, articles: [{ title: 'Old', url: 'https://doi.org/10.1/a' }] },
        60_000,
        now,
      ),
    ).toBeNull();

    const valid = validateCachedPayload(
      {
        savedAt: now,
        integrityVersion: INTEGRITY_CACHE_VERSION,
        retractedExcluded: 1,
        articles: [
          {
            id: 'MED:1',
            title: 'Safe article',
            authors: 'A B',
            journal: 'J Test',
            date: '2026-10-01',
            year: '2026',
            doi: '10.1000/safe',
            pmid: '123',
            summary: 'Short',
            abstract: 'Short abstract',
            url: 'https://doi.org/10.1000/safe',
            isPreprint: false,
            status: 'corrected',
          },
          {
            id: 'evil',
            title: 'Evil',
            url: 'javascript:alert(1)',
          },
          {
            id: 'MED:ret',
            title: 'Retracted cached',
            url: 'https://doi.org/10.1000/ret',
            status: 'retracted',
          },
        ],
      },
      60_000,
      now,
    );
    expect(valid).not.toBeNull();
    expect(valid!.retractedExcluded).toBe(1);
    expect(valid!.articles.map((a) => a.id)).toEqual(['MED:1']);
  });

  it('rejects invalid cached statuses, future timestamps, and URL/identifier mismatches', () => {
    const now = 1_700_000_000_000;
    const base = {
      id: 'MED:1', title: 'Safe article', authors: 'A B', journal: 'J',
      date: '2023-01-01', year: '2023', doi: '10.1000/safe', pmid: '123',
      url: 'https://doi.org/10.1000/safe', status: 'ok',
    };
    const payload = (articles: unknown[], savedAt = now) => ({
      savedAt, integrityVersion: INTEGRITY_CACHE_VERSION, articles,
    });
    // Invalid/missing status must not downgrade to 'ok'.
    expect(validateCachedPayload(payload([{ ...base, status: 'retracted-ish' }]), 60_000, now)!.articles).toEqual([]);
    expect(validateCachedPayload(payload([{ ...base, status: undefined }]), 60_000, now)!.articles).toEqual([]);
    // Future timestamp rejected outright.
    expect(validateCachedPayload(payload([base], now + 1), 60_000, now)).toBeNull();
    // URL pointing at a different article than the DOI/PMID claims.
    expect(validateCachedPayload(payload([{ ...base, url: 'https://doi.org/10.1000/other' }]), 60_000, now)!.articles).toEqual([]);
    expect(validateCachedPayload(payload([{ ...base, doi: null, url: 'https://pubmed.ncbi.nlm.nih.gov/999/' }]), 60_000, now)!.articles).toEqual([]);
    expect(validateCachedPayload(payload([{ ...base, doi: null, pmid: null, url: 'https://doi.org/10.1000/safe' }]), 60_000, now)!.articles).toEqual([]);
    // Matching PMID-only and Europe PMC entries still pass.
    expect(validateCachedPayload(payload([{ ...base, doi: null, url: 'https://pubmed.ncbi.nlm.nih.gov/123/' }]), 60_000, now)!.articles).toHaveLength(1);
    expect(validateCachedPayload(payload([{ ...base, id: 'MED:123', doi: null, pmid: null, url: 'https://europepmc.org/article/MED/123' }]), 60_000, now)!.articles).toHaveLength(1);
    // Europe PMC fallback URL must match the cached source:id, not another article.
    expect(validateCachedPayload(payload([{ ...base, doi: null, pmid: null, url: 'https://europepmc.org/article/MED/123' }]), 60_000, now)!.articles).toEqual([]);
  });

  it('does not dedup exact titles published years apart', () => {
    const mk = (year: string, doi: string) => ({
      title: 'Annual review of panic disorder treatment outcomes',
      doi, pubYear: year, authorString: 'A B',
      journalInfo: { journal: { title: 'J Test' } },
    });
    const out = processEuropePmcResults([mk('2020', '10.1000/a'), mk('2026', '10.1000/b')]);
    expect(out.articles).toHaveLength(2);
    expect(out.stats.duplicatesRemoved).toBe(0);
  });
});
