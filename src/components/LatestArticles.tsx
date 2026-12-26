/**
 * Latest panic/anxiety research articles for the Learn library.
 *
 * Live from the Europe PMC REST API (free, no key, CORS-enabled):
 *   https://www.ebi.ac.uk/europepmc/webservices/rest/search
 * Query targets panic/anxiety-disorder literature in PubMed (SRC:MED),
 * sorted by publication date. Summaries are short excerpts derived
 * faithfully from each article's abstract and labelled as such; if an
 * abstract is missing we say so instead of inventing a summary.
 * Results are cached in localStorage for 12 hours. On error/offline the
 * section shows a calm fallback and the curated library below still works.
 */
import { useEffect, useRef, useState } from 'react';
import { Card, GhostButton } from './ui';
import { cleanExternalText, safeHttpsUrl } from '../lib/externalContent';
import { useLanguage } from '../i18n/LanguageContext';
import ArticleReader from './ArticleReader';
import { articleToReaderDocument } from '../data/learning';

const ARTICLE_HOSTS = ['doi.org', 'pubmed.ncbi.nlm.nih.gov', 'europepmc.org'] as const;

// v2: cached articles now also keep the full abstract for the in-app reader.
const CACHE_KEY = 'psw_latest_articles_v2';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const QUERY =
  '(TITLE:"panic disorder" OR TITLE:"panic attack" OR TITLE:"anxiety disorder" OR TITLE:"anxiety disorders" OR TITLE_ABS:"panic disorder") AND SRC:MED';

interface Article {
  id: string;
  title: string;
  authors: string;
  journal: string;
  date: string;
  summary: string | null;
  /** Full abstract for the in-app reader; null when Europe PMC has none. */
  abstract: string | null;
  url: string;
  isPreprint: boolean;
}

interface EuropePmcResult {
  id?: string;
  source?: string;
  title?: string;
  authorString?: string;
  journalInfo?: { journal?: { title?: string } };
  firstPublicationDate?: string;
  pubYear?: string;
  abstractText?: string;
  doi?: string;
  pmid?: string;
  pubTypeList?: { pubType?: string[] };
}

function stripHtml(text: string): string {
  return cleanExternalText(text, 20000);
}

/** Short summary from the abstract: first sentences, capped in length. */
function summariseAbstract(abstract: string | undefined): string | null {
  if (!abstract) return null;
  const clean = stripHtml(abstract);
  if (!clean) return null;
  const sentences = clean.match(/[^.!?]+[.!?]+/g) ?? [clean];
  let summary = '';
  for (const sentence of sentences) {
    if (summary && summary.length + sentence.length > 420) break;
    summary += sentence;
    if (summary.length >= 240) break;
  }
  summary = summary.trim();
  if (summary.length > 460) summary = `${summary.slice(0, 457).trimEnd()}…`;
  return summary || null;
}

function toArticle(r: EuropePmcResult): Article | null {
  if (!r.title || typeof r.title !== 'string') return null;
  // Build the link only from validated identifiers, then re-check the
  // final URL against the expected article hosts.
  const rawUrl =
    r.doi && /^10\.\d{4,9}\/\S+$/.test(r.doi)
      ? `https://doi.org/${encodeURI(r.doi)}`
      : r.pmid && /^\d+$/.test(r.pmid)
        ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`
        : r.id && r.source && /^[A-Za-z0-9_-]+$/.test(r.id) && /^[A-Za-z]+$/.test(r.source)
          ? `https://europepmc.org/article/${r.source}/${encodeURIComponent(r.id)}`
          : null;
  const url = rawUrl ? safeHttpsUrl(rawUrl, ARTICLE_HOSTS) : null;
  if (!url) return null;
  const pubTypes = (r.pubTypeList?.pubType ?? []).join(' ').toLowerCase();
  return {
    id: `${r.source ?? ''}:${r.id ?? r.doi ?? r.title}`,
    title: cleanExternalText(r.title, 300),
    authors: cleanExternalText(r.authorString, 300),
    journal: cleanExternalText(r.journalInfo?.journal?.title, 160),
    date: cleanExternalText(r.firstPublicationDate ?? r.pubYear, 32),
    summary: summariseAbstract(r.abstractText),
    abstract: r.abstractText ? cleanExternalText(r.abstractText, 8000) || null : null,
    url,
    isPreprint: r.source === 'PPR' || pubTypes.includes('preprint'),
  };
}

function readCache(): Article[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt: number; articles: Article[] };
    if (Date.now() - parsed.savedAt > CACHE_TTL_MS) return null;
    if (!Array.isArray(parsed.articles)) return null;
    // Re-validate cached entries: a tampered cache must not be able to
    // smuggle unsafe links or markup back into the page.
    return parsed.articles
      .map((a) => {
        const url = safeHttpsUrl(a?.url, ARTICLE_HOSTS);
        const title = cleanExternalText(a?.title, 300);
        if (!url || !title) return null;
        return {
          id: cleanExternalText(a.id, 120) || url,
          title,
          authors: cleanExternalText(a.authors, 300),
          journal: cleanExternalText(a.journal, 160),
          date: cleanExternalText(a.date, 32),
          summary: a.summary ? cleanExternalText(a.summary, 500) : null,
          abstract: a.abstract ? cleanExternalText(a.abstract, 8000) || null : null,
          url,
          isPreprint: a.isPreprint === true,
        } satisfies Article;
      })
      .filter((a): a is Article => a !== null);
  } catch {
    return null;
  }
}

export default function LatestArticles() {
  const { tr } = useLanguage();
  const [articles, setArticles] = useState<Article[] | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [readingId, setReadingId] = useState<string | null>(null);
  const sectionRef = useRef<HTMLDivElement>(null);

  const openReader = (id: string) => {
    setReadingId(id);
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const load = async (force = false) => {
    if (!force) {
      const cached = readCache();
      if (cached) {
        setArticles(cached);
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
        pageSize: '10',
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
        resultList?: { result?: EuropePmcResult[] };
      };
      const rawResults = Array.isArray(data?.resultList?.result)
        ? data.resultList.result.slice(0, 25)
        : [];
      const results = rawResults
        .map(toArticle)
        .filter((a): a is Article => a !== null)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 5);
      setArticles(results);
      setStatus('ready');
      try {
        localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({ savedAt: Date.now(), articles: results }),
        );
      } catch {
        /* cache is best-effort */
      }
    } catch {
      // Offline or API unavailable: keep any cached copy, else calm error.
      const cached = readCache();
      if (cached) {
        setArticles(cached);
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
            reading,
            (articles ?? []).filter((a) => a.id !== reading.id).map((a) => a.abstract),
          )}
          onBack={() => {
            setReadingId(null);
            sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
          <GhostButton onClick={() => void load(true)}>{tr('Try again', 'আবার চেষ্টা করুন')}</GhostButton>
        </Card>
      )}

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
            {articles.map((a) => (
              <Card key={a.id}>
                <h3 className="break-words font-semibold leading-snug text-mist-100 [overflow-wrap:anywhere]">{a.title}</h3>
                <p className="mt-1 break-words text-[13px] leading-relaxed text-mist-600">
                  {[a.date, a.journal, a.isPreprint ? tr('Preprint — not yet peer reviewed', 'প্রিপ্রিন্ট — এখনও পিয়ার রিভিউ হয়নি') : '']
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {a.authors && (
                  <p className="mt-0.5 line-clamp-2 break-words text-[13px] leading-relaxed text-mist-600">{a.authors}</p>
                )}
                <p className="mt-2 break-words text-sm leading-relaxed text-mist-300 [overflow-wrap:anywhere]">
                  {a.summary ? (
                    <>
                      <span className="font-medium text-mist-100">{tr('Summary: ', 'সংক্ষেপ: ')}</span>
                      {a.summary}
                    </>
                  ) : (
                    tr('Abstract unavailable — open the article to read it at the source.', 'সারাংশ পাওয়া যায়নি — উৎসে পড়তে প্রবন্ধটি খুলুন।')
                  )}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
                  <button
                    type="button"
                    onClick={() => openReader(a.id)}
                    className="inline-flex min-h-11 items-center text-sm font-medium text-glow-300"
                    aria-label={tr(`Read here: ${a.title}`, `এখানে পড়ুন: ${a.title}`)}
                  >
                    {tr('Read here →', 'এখানে পড়ুন →')}
                  </button>
                  <a
                    href={a.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center text-sm text-mist-500 underline decoration-mist-600/40 underline-offset-2 hover:text-glow-300"
                    aria-label={tr(`Read original article: ${a.title}`, `মূল প্রবন্ধটি পড়ুন: ${a.title}`)}
                  >
                    {tr('Original article ↗', 'মূল প্রবন্ধ ↗')}
                  </a>
                </div>
              </Card>
            ))}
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
