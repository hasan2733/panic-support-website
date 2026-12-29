/**
 * Latest panic/anxiety research articles for the Learn library.
 *
 * Live from the Europe PMC REST API (free, no key, CORS-enabled):
 *   https://www.ebi.ac.uk/europepmc/webservices/rest/search
 * Query targets panic/anxiety-disorder literature in PubMed (SRC:MED),
 * sorted by publication date. Results pass through lib/researchIntegrity
 * to deduplicate by DOI/PMID/title, exclude retracted papers, label
 * corrections / expressions of concern, and flag incomplete citations.
 * Summaries are short excerpts derived faithfully from each article's
 * abstract only (never scraped full text). Results are cached locally
 * under the registered psw_latest_articles_v2 key for 12 hours.
 * In Bangla UI mode each card auto-loads a Bangla summary
 * (বাংলা সংক্ষেপ), one article at a time; English mode makes no
 * AI calls and stays uncluttered.
 * generated from the abstract only via lib/learningAi, clearly
 * labelled as AI-generated, cached by article id under the registered
 * psw_latest_articles_bn_v1 key. The English summary, date, source,
 * preprint label and original link always stay visible; if the AI
 * fails, the card says so honestly and keeps that English fallback.
 * Works identically for guests and signed-in users. On error/offline the
 * section shows a calm fallback (no fake articles).
 */
import { useEffect, useRef, useState } from 'react';
import { Card, GhostButton } from './ui';
import { useLanguage } from '../i18n/LanguageContext';
import ArticleReader from './ArticleReader';
import { articleToReaderDocument } from '../data/learning';
import { preferredScrollBehavior } from '../lib/scroll';
import { runLearningAi } from '../lib/learningAi';
import {
  INTEGRITY_CACHE_VERSION,
  citationMissingLabel,
  formatRetractedExcludedNote,
  integrityStatusLabel,
  processEuropePmcResults,
  validateCachedPayload,
  type IntegrityArticle,
} from '../lib/researchIntegrity';

// Keeps the registered dataStores.ts key; payload carries integrityVersion.
const CACHE_KEY = 'psw_latest_articles_v2';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
// Registered in lib/dataStores.ts (device-only, cleared on wipe).
const BN_CACHE_KEY = 'psw_latest_articles_bn_v1';
const BN_CACHE_MAX_ENTRIES = 50;

type BnSummaryState =
  | { status: 'loading' }
  | { status: 'done'; text: string; modelLabel: string }
  | { status: 'error' };

interface BnCacheEntry {
  text: string;
  modelLabel: string;
  savedAt: number;
}

function readBnCache(): Record<string, BnCacheEntry> {
  try {
    const raw = localStorage.getItem(BN_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const entries: Record<string, BnCacheEntry> = {};
    for (const [id, value] of Object.entries(parsed)) {
      const entry = value as Partial<BnCacheEntry> | null;
      if (
        entry &&
        typeof entry.text === 'string' &&
        entry.text.trim() &&
        typeof entry.modelLabel === 'string' &&
        typeof entry.savedAt === 'number'
      ) {
        entries[id] = {
          text: entry.text,
          modelLabel: entry.modelLabel,
          savedAt: entry.savedAt,
        };
      }
    }
    return entries;
  } catch {
    return {};
  }
}

function writeBnCache(id: string, entry: BnCacheEntry): void {
  try {
    const entries = readBnCache();
    entries[id] = entry;
    const pruned = Object.fromEntries(
      Object.entries(entries)
        .sort((a, b) => b[1].savedAt - a[1].savedAt)
        .slice(0, BN_CACHE_MAX_ENTRIES),
    );
    localStorage.setItem(BN_CACHE_KEY, JSON.stringify(pruned));
  } catch {
    /* cache is best-effort */
  }
}
const QUERY =
  '(TITLE:"panic disorder" OR TITLE:"panic attack" OR TITLE:"anxiety disorder" OR TITLE:"anxiety disorders" OR TITLE_ABS:"panic disorder") AND SRC:MED';

function readCache(): {
  articles: IntegrityArticle[];
  retractedExcluded: number;
} | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return validateCachedPayload(parsed, CACHE_TTL_MS);
  } catch {
    return null;
  }
}

export default function LatestArticles() {
  const { tr, language } = useLanguage();
  const [articles, setArticles] = useState<IntegrityArticle[] | null>(null);
  const [retractedExcluded, setRetractedExcluded] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [readingId, setReadingId] = useState<string | null>(null);
  const [bnSummaries, setBnSummaries] = useState<
    Record<string, BnSummaryState>
  >(() =>
    Object.fromEntries(
      Object.entries(readBnCache()).map(
        ([id, entry]): [string, BnSummaryState] => [
          id,
          { status: 'done', text: entry.text, modelLabel: entry.modelLabel },
        ],
      ),
    ),
  );
  const bnControllersRef = useRef(new Map<string, AbortController>());
  const bnAttemptedRef = useRef(new Set<string>());
  const sectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controllers = bnControllersRef.current;
    return () => {
      controllers.forEach((controller) => controller.abort());
      controllers.clear();
    };
  }, []);

  const requestBnSummary = async (article: IntegrityArticle) => {
    if (bnAttemptedRef.current.has(article.id)) return;
    bnAttemptedRef.current.add(article.id);
    const sourceText = (article.abstract || article.summary || '').trim();
    if (!sourceText) {
      setBnSummaries((prev) => ({
        ...prev,
        [article.id]: { status: 'error' },
      }));
      return;
    }
    const controller = new AbortController();
    bnControllersRef.current.set(article.id, controller);
    setBnSummaries((prev) => ({
      ...prev,
      [article.id]: { status: 'loading' },
    }));
    try {
      const result = await runLearningAi({
        kind: 'summary',
        outputLang: 'bn',
        sourceText,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const text = result.text.trim();
      if (result.usedOffline || !text) {
        // Honest failure: no fake Bangla text; the English summary and
        // original link on the card remain the fallback.
        setBnSummaries((prev) => ({
          ...prev,
          [article.id]: { status: 'error' },
        }));
        return;
      }
      writeBnCache(article.id, {
        text,
        modelLabel: result.model.label,
        savedAt: Date.now(),
      });
      setBnSummaries((prev) => ({
        ...prev,
        [article.id]: {
          status: 'done',
          text,
          modelLabel: result.model.label,
        },
      }));
    } catch {
      if (controller.signal.aborted) return;
      setBnSummaries((prev) => ({
        ...prev,
        [article.id]: { status: 'error' },
      }));
    } finally {
      bnControllersRef.current.delete(article.id);
    }
  };

  // Bangla mode: auto-load each card's Bangla summary sequentially
  // (concurrency 1, cached articles skipped, failures not retried
  // until the next visit). English mode makes no AI calls.
  useEffect(() => {
    if (language !== 'bn' || status !== 'ready' || !articles) return;
    let cancelled = false;
    void (async () => {
      for (const article of articles) {
        if (cancelled) break;
        if (readBnCache()[article.id]) continue;
        await requestBnSummary(article);
      }
    })();
    return () => {
      cancelled = true;
    };
    // requestBnSummary is stable in effect via refs/state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, status, articles]);

  const openReader = (id: string) => {
    setReadingId(id);
    sectionRef.current?.scrollIntoView?.({ behavior: preferredScrollBehavior(), block: 'start' });
  };

  const load = async (force = false) => {
    if (!force) {
      const cached = readCache();
      if (cached) {
        setArticles(cached.articles);
        setRetractedExcluded(cached.retractedExcluded);
        setStatus('ready');
        return;
      }
    }
    setStatus('loading');
    try {
      const params = new URLSearchParams({
        query: QUERY,
        format: 'json',
        resultType: 'core',
        pageSize: '20',
        sort: 'P_PDATE_D desc',
      });
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 15000);
      const res = await fetch(
        `https://www.ebi.ac.uk/europepmc/webservices/rest/search?${params.toString()}`,
        { signal: controller.signal },
      );
      window.clearTimeout(timeout);
      if (!res.ok) throw new Error(`Europe PMC ${res.status}`);
      const data = (await res.json()) as {
        resultList?: { result?: unknown[] };
      };
      const rawResults = Array.isArray(data?.resultList?.result)
        ? data.resultList.result
        : [];
      const processed = processEuropePmcResults(rawResults, {
        maxInput: 50,
        maxResults: 5,
      });
      setArticles(processed.articles);
      setRetractedExcluded(processed.stats.retractedExcluded);
      setStatus('ready');
      try {
        localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({
            savedAt: Date.now(),
            integrityVersion: INTEGRITY_CACHE_VERSION,
            articles: processed.articles,
            retractedExcluded: processed.stats.retractedExcluded,
          }),
        );
      } catch {
        /* cache is best-effort */
      }
    } catch {
      // Offline or API unavailable: keep any validated cached copy, else calm error.
      const cached = readCache();
      if (cached) {
        setArticles(cached.articles);
        setRetractedExcluded(cached.retractedExcluded);
        setStatus('ready');
      } else {
        setStatus('error');
      }
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const reading = articles?.find((a) => a.id === readingId) ?? null;
  if (reading) {
    return (
      <div className="mb-10 scroll-mt-24" ref={sectionRef}>
        <ArticleReader
          doc={articleToReaderDocument(
            {
              ...reading,
              integrityStatus: reading.status,
              missingCitation: reading.citation.missing,
            },
            (articles ?? [])
              .filter((a) => a.id !== reading.id)
              .map((a) => a.abstract),
          )}
          onBack={() => {
            setReadingId(null);
            sectionRef.current?.scrollIntoView?.({ behavior: preferredScrollBehavior(), block: 'start' });
          }}
        />
      </div>
    );
  }

  return (
    <div className="mb-10 scroll-mt-24" ref={sectionRef}>
      <p className="mb-4 text-sm leading-relaxed text-mist-500">
        {tr(
          "Latest panic and anxiety research from Europe PMC / PubMed, with a short summary from each article's abstract — tap Read here to read the abstract inside the app. Research summaries only — not personal medical advice.",
          'Europe PMC / PubMed থেকে প্যানিক ও উদ্বেগ নিয়ে সর্বশেষ গবেষণা, প্রতিটি প্রবন্ধের সারাংশ থেকে ছোট সংক্ষেপসহ — সারাংশটি অ্যাপের ভেতরে পড়তে “এখানে পড়ুন” ট্যাপ করুন। শুধু গবেষণার সংক্ষেপ — ব্যক্তিগত চিকিৎসা পরামর্শ নয়।',
        )}
      </p>

      {status === 'loading' && (
        <Card>
          <p className="text-sm text-mist-500" role="status">
            {tr('Loading latest articles…', 'সর্বশেষ প্রবন্ধ লোড হচ্ছে…')}
          </p>
        </Card>
      )}

      {status === 'error' && (
        <Card>
          <p className="mb-3 text-sm leading-relaxed text-mist-300" role="alert">
            {tr(
              'Latest articles could not be loaded right now (you may be offline). The curated library below still works.',
              'সর্বশেষ প্রবন্ধ এখন লোড করা যায়নি (আপনি অফলাইনে থাকতে পারেন)। নিচের বাছাই করা লাইব্রেরি এখনও কাজ করছে।',
            )}
          </p>
          <GhostButton onClick={() => void load(true)}>
            {tr('Try again', 'আবার চেষ্টা করুন')}
          </GhostButton>
        </Card>
      )}

      {status === 'ready' && retractedExcluded > 0 && (() => {
        const note = formatRetractedExcludedNote(retractedExcluded);
        return (
          <p role="status" className="mb-3 text-xs text-mist-500">
            {language === 'bn' ? note.bn : note.en}
          </p>
        );
      })()}

      {status === 'ready' && articles !== null && articles.length === 0 && (
        <Card>
          <p className="text-sm text-mist-500">
            {tr(
              'No recent articles found right now. The curated library below still works.',
              'এখন কোনো সাম্প্রতিক প্রবন্ধ পাওয়া যায়নি। নিচের বাছাই করা লাইব্রেরি এখনও কাজ করছে।',
            )}
          </p>
        </Card>
      )}

      {status === 'ready' && articles !== null && articles.length > 0 && (
        <>
          <div className="space-y-3">
            {articles.map((a) => {
              const statusLabel = integrityStatusLabel(a.status);
              const missingLabel = a.citation.complete
                ? null
                : citationMissingLabel(a.citation.missing);
              const ids = [
                a.doi ? `DOI: ${a.doi}` : '',
                a.pmid ? `PMID: ${a.pmid}` : '',
              ]
                .filter(Boolean)
                .join(' · ');
              const bn = bnSummaries[a.id];

              return (
                <Card key={a.id}>
                  <h3 className="break-words font-semibold leading-snug text-mist-100 [overflow-wrap:anywhere]">
                    {a.title}
                  </h3>
                  {statusLabel && (
                    <p
                      role="note"
                      className="mt-1.5 inline-block rounded-lg border border-night-700/80 bg-night-900/60 px-2.5 py-1 text-xs font-medium text-mist-100"
                    >
                      {language === 'bn' ? statusLabel.bn : statusLabel.en}
                    </p>
                  )}
                  <p className="mt-1 break-words text-[13px] leading-relaxed text-mist-600">
                    {[
                      a.date,
                      a.journal,
                      a.isPreprint
                        ? tr(
                            'Preprint — not yet peer reviewed',
                            'প্রিপ্রিন্ট — এখনও পিয়ার রিভিউ হয়নি',
                          )
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {a.authors && (
                    <p className="mt-0.5 line-clamp-2 break-words text-[13px] leading-relaxed text-mist-600">
                      {a.authors}
                    </p>
                  )}
                  {ids && (
                    <p className="mt-0.5 break-all text-xs text-mist-500">
                      {ids}
                    </p>
                  )}
                  {missingLabel && (
                    <p className="mt-1 text-xs text-mist-500">
                      {language === 'bn' ? missingLabel.bn : missingLabel.en}
                    </p>
                  )}
                  <p className="mt-2 break-words text-sm leading-relaxed text-mist-300 [overflow-wrap:anywhere]">
                    {a.summary ? (
                      <>
                        <span className="font-medium text-mist-100">
                          {tr('Summary: ', 'সংক্ষেপ: ')}
                        </span>
                        {a.summary}
                      </>
                    ) : (
                      tr(
                        'Abstract unavailable — open the article to read it at the source.',
                        'সারাংশ পাওয়া যায়নি — উৎসে পড়তে প্রবন্ধটি খুলুন।',
                      )
                    )}
                  </p>
                  {language === 'bn' && bn?.status === 'loading' && (
                    <p role="status" className="mt-2 text-sm text-mist-500">
                      {tr(
                        'Making the Bangla summary with a free AI model — this can take a little while…',
                        'ফ্রি AI মডেল দিয়ে বাংলা সংক্ষেপ তৈরি হচ্ছে — একটু সময় লাগতে পারে…',
                      )}
                    </p>
                  )}
                  {language === 'bn' && bn?.status === 'error' && (
                    <p
                      role="alert"
                      className="mt-2 text-sm leading-relaxed text-mist-300"
                    >
                      {tr(
                        'The Bangla summary could not be made right now (you may be offline, or the free AI models have hit their limit). Nothing was generated — the English summary above and the original article below still work. It will try again on your next visit.',
                        'বাংলা সংক্ষেপ এখন তৈরি করা যায়নি (আপনি অফলাইনে থাকতে পারেন, বা ফ্রি AI মডেলগুলো সীমায় পৌঁছেছে)। কিছু তৈরি করা হয়নি — ওপরের ইংরেজি সংক্ষেপ আর নিচের মূল প্রবন্ধ এখনও কাজ করছে। পরের বার এলে আবার চেষ্টা করা হবে।',
                      )}
                    </p>
                  )}
                  {language === 'bn' && bn?.status === 'done' && (
                    <div className="mt-2 rounded-xl border border-night-700/80 bg-night-900/60 px-3 py-2.5">
                      <p className="text-sm leading-relaxed text-mist-300">
                        <span className="font-medium text-mist-100">
                          বাংলা সংক্ষেপ (AI):{' '}
                        </span>
                        <span lang="bn">{bn.text}</span>
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-mist-500">
                        {tr(
                          `AI-generated by a free AI model (${bn.modelLabel}) from this article's abstract only. It can make mistakes — check it against the original article, and do not treat it as personal medical advice.`,
                          `শুধু এই প্রবন্ধের সারাংশ থেকে ফ্রি AI মডেল (${bn.modelLabel}) দিয়ে AI-তৈরি। ভুল থাকতে পারে — মূল প্রবন্ধের সঙ্গে মিলিয়ে দেখুন, আর এটিকে ব্যক্তিগত চিকিৎসা পরামর্শ ভাববেন না।`,
                        )}
                      </p>
                      <p className="mt-0.5 break-words text-xs text-mist-600">
                        {[
                          a.date,
                          a.journal,
                          a.isPreprint
                            ? tr(
                                'Preprint — not yet peer reviewed',
                                'প্রিপ্রিন্ট — এখনও পিয়ার রিভিউ হয়নি',
                              )
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
                    <button
                      type="button"
                      onClick={() => openReader(a.id)}
                      className="inline-flex min-h-11 items-center text-sm font-medium text-glow-300"
                      aria-label={tr(
                        `Read here: ${a.title}`,
                        `এখানে পড়ুন: ${a.title}`,
                      )}
                    >
                      {tr('Read here →', 'এখানে পড়ুন →')}
                    </button>
                    <a
                      href={a.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center text-sm text-mist-500 underline decoration-mist-600/40 underline-offset-2 hover:text-glow-300"
                      aria-label={tr(
                        `Read original article: ${a.title} (opens in a new tab)`,
                        `মূল প্রবন্ধটি পড়ুন: ${a.title} (নতুন ট্যাবে খুলবে)`,
                      )}
                    >
                      {tr('Original article ↗', 'মূল প্রবন্ধ ↗')}
                    </a>
                  </div>
                </Card>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void load(true)}
            className="mt-3 inline-flex min-h-11 items-center rounded-2xl border border-glow-400/30 bg-glow-500/10 px-4 text-sm font-medium text-glow-300 hover:bg-glow-500/20"
          >
            {tr('Refresh articles', 'প্রবন্ধ হালনাগাদ করুন')}
          </button>
        </>
      )}
    </div>
  );
}
