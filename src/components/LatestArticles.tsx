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
 * Works identically for guests and signed-in users. On error/offline the
 * section shows a calm fallback (no fake articles).
 */
import { useEffect, useRef, useState } from 'react';
import { Card, GhostButton } from './ui';
import { useLanguage } from '../i18n/LanguageContext';
import ArticleReader from './ArticleReader';
import { articleToReaderDocument } from '../data/learning';
import { preferredScrollBehavior } from '../lib/scroll';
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
  const sectionRef = useRef<HTMLDivElement>(null);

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
                        `Read original article: ${a.title}`,
                        `মূল প্রবন্ধটি পড়ুন: ${a.title}`,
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
