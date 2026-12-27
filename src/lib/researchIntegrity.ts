/**
 * Learn research integrity pipeline (#384):
 * - Deduplicates Europe PMC records by DOI, PMID, and normalized/similar title
 *   with deterministic winner selection and stable ordering.
 * - Detects retraction, withdrawal, expression-of-concern, and correction flags
 *   from Europe PMC structured metadata (never treating a casual word in a
 *   normal title as a retraction). When duplicates disagree, the strictest
 *   integrity status wins so a duplicate cannot mask a retraction.
 * - Evaluates citation completeness (authors, journal, year, DOI/PMID/link),
 *   dropping entries without a title or verifiable HTTPS article link and
 *   gracefully flagging incomplete citations with EN/BN copy.
 * - Never scrapes full text: keeps Europe PMC abstracts/summaries and the
 *   validated original article link only.
 */
import { cleanExternalText, safeHttpsUrl } from './externalContent';

export const ARTICLE_HOSTS = [
  'doi.org',
  'pubmed.ncbi.nlm.nih.gov',
  'europepmc.org',
] as const;

export const INTEGRITY_CACHE_VERSION = 1;

export type ResearchIntegrityStatus =
  | 'ok'
  | 'corrected'
  | 'expression-of-concern'
  | 'retracted';

export type CitationField = 'authors' | 'journal' | 'year' | 'identifier';

export interface CitationCompleteness {
  complete: boolean;
  missing: CitationField[];
}

export interface EuropePmcAuthor {
  fullName?: string;
  lastName?: string;
  initials?: string;
  collectiveName?: string;
}

export interface EuropePmcCommentCorrection {
  id?: string;
  source?: string;
  reference?: string;
  type?: string;
  note?: string;
}

export interface EuropePmcResult {
  id?: string;
  source?: string;
  title?: string;
  authorString?: string;
  authorList?: { author?: EuropePmcAuthor[] };
  journalInfo?: {
    yearOfPublication?: number | string;
    journal?: { title?: string; medlineAbbreviation?: string };
  };
  firstPublicationDate?: string;
  pubYear?: string | number;
  abstractText?: string;
  doi?: string;
  pmid?: string;
  pmcid?: string;
  pubTypeList?: { pubType?: string[] };
  commentCorrectionList?: {
    commentCorrection?: EuropePmcCommentCorrection[];
  };
  isRetracted?: string | boolean;
  hasRetractionsOrWithdrawals?: string | boolean;
}

export interface IntegrityArticle {
  id: string;
  title: string;
  authors: string;
  journal: string;
  date: string;
  year: string | null;
  doi: string | null;
  pmid: string | null;
  summary: string | null;
  /** Full abstract as returned by Europe PMC, or null when unavailable. */
  abstract: string | null;
  url: string;
  isPreprint: boolean;
  status: ResearchIntegrityStatus;
  statusReason: string | null;
  citation: CitationCompleteness;
}

export interface ResearchIntegrityStats {
  received: number;
  duplicatesRemoved: number;
  retractedExcluded: number;
  correctedCount: number;
  expressionOfConcernCount: number;
  incompleteCitations: number;
  droppedInvalid: number;
}

export interface ProcessedEuropePmcBatch {
  articles: IntegrityArticle[];
  stats: ResearchIntegrityStats;
}

export interface ProcessOptions {
  /** Exclude retracted/withdrawn articles by default in the user feed. */
  includeRetracted?: boolean;
  /** Cap returned articles (after dedup, retraction filter, and sorting). */
  maxResults?: number;
  /** Guard against oversized external payloads. */
  maxInput?: number;
}

const STATUS_SEVERITY: Record<ResearchIntegrityStatus, number> = {
  ok: 0,
  corrected: 1,
  'expression-of-concern': 2,
  retracted: 3,
};

const RETRACTED_PUB_TYPES = [
  'retracted publication',
  'retraction of publication',
  'retraction notice',
  'article withdrawn',
  'withdrawn publication',
];

const EOC_PUB_TYPES = ['expression of concern'];

const CORRECTION_PUB_TYPES = [
  'published erratum',
  'corrigendum',
  'erratum',
  'correction',
  'author correction',
  'publisher correction',
];

const RETRACTED_CC_TYPES = [
  'retraction in',
  'retraction of',
  'withdrawal in',
  'withdrawn by',
];

const EOC_CC_TYPES = [
  'expression of concern in',
  'expression of concern of',
];

const CORRECTION_CC_TYPES = [
  'erratum in',
  'erratum for',
  'corrigendum in',
  'corrigendum for',
  'corrected and republished in',
  'corrected and republished from',
  'update in',
];

const DOI_PREFIX_RE = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i;
const DOI_VALID_RE = /^10\.\d{4,9}\/[^\s<>"]+$/;
const PMID_VALID_RE = /^\d+$/;
const YEAR_RE = /\b(19|20)\d{2}\b/;

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const toBnDigits = (n: number): string =>
  String(n).replace(/\d/g, (d) => BN_DIGITS[Number(d)]);

export function normalizeDoi(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value
    .trim()
    .replace(DOI_PREFIX_RE, '')
    .replace(/[.,;)\]]+$/, '')
    .toLowerCase();
  if (!cleaned || !DOI_VALID_RE.test(cleaned)) return null;
  return cleaned;
}

export function normalizePmid(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const cleaned = String(value).trim();
  return PMID_VALID_RE.test(cleaned) ? cleaned : null;
}

export function extractYear(r: EuropePmcResult): string | null {
  const candidates = [
    r.firstPublicationDate,
    r.pubYear !== undefined ? String(r.pubYear) : undefined,
    r.journalInfo?.yearOfPublication !== undefined
      ? String(r.journalInfo.yearOfPublication)
      : undefined,
  ];
  const maxYear = new Date().getFullYear() + 1;
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const match = raw.match(YEAR_RE);
    if (!match) continue;
    const num = Number(match[0]);
    if (num >= 1900 && num <= maxYear) return match[0];
  }
  return null;
}

function extractAuthors(r: EuropePmcResult): string {
  const fromString = cleanExternalText(r.authorString, 300);
  if (fromString) return fromString;
  const list = r.authorList?.author;
  if (!Array.isArray(list) || list.length === 0) return '';
  const names = list
    .map((author) => {
      if (!author || typeof author !== 'object') return '';
      if (author.fullName) return cleanExternalText(author.fullName, 80);
      if (author.collectiveName) {
        return cleanExternalText(author.collectiveName, 120);
      }
      const combined = [author.lastName, author.initials]
        .filter((x): x is string => typeof x === 'string' && Boolean(x.trim()))
        .join(' ');
      return cleanExternalText(combined, 80);
    })
    .filter(Boolean);
  return cleanExternalText(names.join(', '), 300);
}

/** Short summary from the abstract only: first sentences, capped in length. */
export function summariseAbstract(abstract: string | undefined): string | null {
  if (!abstract) return null;
  const clean = cleanExternalText(abstract, 20000);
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

export function detectIntegrityStatus(r: EuropePmcResult): {
  status: ResearchIntegrityStatus;
  reason: string | null;
} {
  let status: ResearchIntegrityStatus = 'ok';
  let reason: string | null = null;

  const upgrade = (next: ResearchIntegrityStatus, nextReason: string) => {
    if (STATUS_SEVERITY[next] > STATUS_SEVERITY[status]) {
      status = next;
      reason = nextReason;
    }
  };

  if (
    r.isRetracted === true ||
    (typeof r.isRetracted === 'string' && r.isRetracted.toUpperCase() === 'Y') ||
    r.hasRetractionsOrWithdrawals === true ||
    (typeof r.hasRetractionsOrWithdrawals === 'string' &&
      r.hasRetractionsOrWithdrawals.toUpperCase() === 'Y')
  ) {
    upgrade('retracted', 'retraction-flag');
  }

  const pubTypes = Array.isArray(r.pubTypeList?.pubType)
    ? r.pubTypeList.pubType
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.trim().toLowerCase())
    : [];
  for (const pt of pubTypes) {
    if (RETRACTED_PUB_TYPES.some((k) => pt === k || pt.includes(k))) {
      upgrade('retracted', `pubType:${pt}`);
    } else if (EOC_PUB_TYPES.some((k) => pt === k || pt.includes(k))) {
      upgrade('expression-of-concern', `pubType:${pt}`);
    } else if (CORRECTION_PUB_TYPES.some((k) => pt === k || pt.includes(k))) {
      upgrade('corrected', `pubType:${pt}`);
    }
  }

  const corrections = r.commentCorrectionList?.commentCorrection;
  if (Array.isArray(corrections)) {
    for (const cc of corrections) {
      const t = typeof cc?.type === 'string' ? cc.type.trim().toLowerCase() : '';
      if (!t) continue;
      if (RETRACTED_CC_TYPES.some((k) => t === k || t.includes(k))) {
        upgrade('retracted', `commentCorrection:${t}`);
      } else if (EOC_CC_TYPES.some((k) => t === k || t.includes(k))) {
        upgrade('expression-of-concern', `commentCorrection:${t}`);
      } else if (CORRECTION_CC_TYPES.some((k) => t === k || t.includes(k))) {
        upgrade('corrected', `commentCorrection:${t}`);
      }
    }
  }

  // Only match explicit editorial-notice prefixes on the title, never
  // normal articles that mention "correction" or "retraction" as a topic.
  const titleClean = cleanExternalText(r.title, 300).toLowerCase();
  if (
    /^(?:\[?\s*(?:retracted|withdrawn)\s*\]?\s*[:-]|retraction\s+(?:of|notice)\b|article\s+withdrawn\b)/.test(
      titleClean,
    )
  ) {
    upgrade('retracted', 'title-notice');
  } else if (/^expression\s+of\s+concern\s*[:-]/.test(titleClean)) {
    upgrade('expression-of-concern', 'title-notice');
  } else if (
    /^(?:published\s+erratum|erratum|corrigendum|author\s+correction|publisher\s+correction|correction)\s*[:-]/.test(
      titleClean,
    )
  ) {
    upgrade('corrected', 'title-notice');
  }

  return { status, reason };
}

export function evaluateCitationCompleteness(article: {
  authors: string;
  journal: string;
  year: string | null;
  doi: string | null;
  pmid: string | null;
}): CitationCompleteness {
  const missing: CitationField[] = [];
  if (!article.authors) missing.push('authors');
  if (!article.journal) missing.push('journal');
  if (!article.year) missing.push('year');
  if (!article.doi && !article.pmid) missing.push('identifier');
  return { complete: missing.length === 0, missing };
}

function buildVerifiedUrl(
  r: EuropePmcResult,
  doi: string | null,
  pmid: string | null,
): string | null {
  const rawUrl = doi
    ? `https://doi.org/${encodeURI(doi)}`
    : pmid
      ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`
      : r.id &&
          r.source &&
          /^[A-Za-z0-9_-]+$/.test(r.id) &&
          /^[A-Za-z]+$/.test(r.source)
        ? `https://europepmc.org/article/${r.source}/${encodeURIComponent(r.id)}`
        : null;
  return rawUrl ? safeHttpsUrl(rawUrl, ARTICLE_HOSTS) : null;
}

export function normalizeArticleTitle(title: string): string {
  return cleanExternalText(title, 400)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleTokens(normalizedTitle: string): Set<string> {
  return new Set(
    normalizedTitle.split(' ').filter((token) => token.length >= 2),
  );
}

function titlesLookDuplicate(a: IntegrityArticle, b: IntegrityArticle): boolean {
  const normA = normalizeArticleTitle(a.title);
  const normB = normalizeArticleTitle(b.title);
  if (!normA || !normB) return false;
  // Guard against unrelated follow-up papers sharing a title years apart;
  // applies to exact-title matches too, not only similar titles.
  if (a.year && b.year && Math.abs(Number(a.year) - Number(b.year)) > 1) {
    return false;
  }
  if (normA === normB) return true;

  const tokensA = titleTokens(normA);
  const tokensB = titleTokens(normB);
  if (tokensA.size < 5 || tokensB.size < 5) return false;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union > 0 && intersection / union >= 0.85;
}

function areDuplicates(a: IntegrityArticle, b: IntegrityArticle): boolean {
  if (a.doi && b.doi && a.doi === b.doi) return true;
  if (a.pmid && b.pmid && a.pmid === b.pmid) return true;
  return titlesLookDuplicate(a, b);
}

function metadataScore(a: IntegrityArticle): number {
  let score = 0;
  if (!a.isPreprint) score += 10;
  if (a.doi) score += 4;
  if (a.pmid) score += 3;
  if (a.authors) score += 2;
  if (a.journal) score += 2;
  if (a.year) score += 2;
  if (a.abstract) score += 2;
  if (a.date.length >= 10) score += 1;
  return score;
}

function compareWinner(a: IntegrityArticle, b: IntegrityArticle): number {
  const scoreDiff = metadataScore(b) - metadataScore(a);
  if (scoreDiff !== 0) return scoreDiff;
  const dateDiff = b.date.localeCompare(a.date);
  if (dateDiff !== 0) return dateDiff;
  return a.id.localeCompare(b.id);
}

function mergeDuplicatePair(
  a: IntegrityArticle,
  b: IntegrityArticle,
): IntegrityArticle {
  const [winner, other] = compareWinner(a, b) <= 0 ? [a, b] : [b, a];
  const doi = winner.doi ?? other.doi;
  const pmid = winner.pmid ?? other.pmid;
  const authors = winner.authors || other.authors;
  const journal = winner.journal || other.journal;
  const year = winner.year ?? other.year;
  const date =
    winner.date.length >= other.date.length ? winner.date : other.date;
  const abstract = winner.abstract ?? other.abstract;
  const summary = winner.summary ?? other.summary;

  // Prefer the strongest verifiable link (DOI > PMID > winner's verified URL).
  const url = doi
    ? (safeHttpsUrl(`https://doi.org/${encodeURI(doi)}`, ARTICLE_HOSTS) ??
      winner.url)
    : pmid
      ? (safeHttpsUrl(`https://pubmed.ncbi.nlm.nih.gov/${pmid}/`, ARTICLE_HOSTS) ??
        winner.url)
      : winner.url;

  // Strictest integrity status always wins so a duplicate cannot mask a
  // retraction, expression of concern, or published correction.
  const strictest =
    STATUS_SEVERITY[other.status] > STATUS_SEVERITY[winner.status]
      ? other
      : winner;

  const merged = {
    ...winner,
    doi,
    pmid,
    authors,
    journal,
    year,
    date,
    abstract,
    summary,
    url,
    status: strictest.status,
    statusReason: strictest.statusReason,
  };
  return {
    ...merged,
    citation: evaluateCitationCompleteness(merged),
  };
}

export function normalizeEuropePmcRecord(
  r: EuropePmcResult,
): IntegrityArticle | null {
  if (!r || typeof r !== 'object') return null;
  const title = cleanExternalText(r.title, 300);
  if (!title) return null;

  const doi = normalizeDoi(r.doi);
  const pmid = normalizePmid(r.pmid);
  const url = buildVerifiedUrl(r, doi, pmid);
  if (!url) return null;

  const authors = extractAuthors(r);
  const journal = cleanExternalText(
    r.journalInfo?.journal?.title ?? r.journalInfo?.journal?.medlineAbbreviation,
    160,
  );
  const year = extractYear(r);
  const rawDate = cleanExternalText(
    r.firstPublicationDate ?? (r.pubYear !== undefined ? String(r.pubYear) : ''),
    32,
  );
  const date = rawDate || year || '';

  const pubTypes = (
    Array.isArray(r.pubTypeList?.pubType) ? r.pubTypeList.pubType : []
  )
    .filter((t): t is string => typeof t === 'string')
    .join(' ')
    .toLowerCase();
  const isPreprint = r.source === 'PPR' || pubTypes.includes('preprint');

  const { status, reason } = detectIntegrityStatus(r);
  const abstract = r.abstractText
    ? cleanExternalText(r.abstractText, 8000) || null
    : null;
  const summary = summariseAbstract(r.abstractText);

  const idSource = cleanExternalText(r.source ?? '', 24);
  const idPart = cleanExternalText(r.id ?? doi ?? pmid ?? title, 96);
  const id = `${idSource}:${idPart}`;

  const citation = evaluateCitationCompleteness({
    authors,
    journal,
    year,
    doi,
    pmid,
  });

  return {
    id,
    title,
    authors,
    journal,
    date,
    year,
    doi,
    pmid,
    summary,
    abstract,
    url,
    isPreprint,
    status,
    statusReason: reason,
    citation,
  };
}

/**
 * Full deterministic integrity pipeline for a Europe PMC `resultList.result`
 * batch: validate/sanitize -> dedup (preserving strictest integrity flag) ->
 * exclude retracted (by default) -> stable sort.
 */
export function processEuropePmcResults(
  rawResults: readonly unknown[],
  options: ProcessOptions = {},
): ProcessedEuropePmcBatch {
  const maxInput = options.maxInput ?? 50;
  const includeRetracted = options.includeRetracted === true;
  const slice = Array.isArray(rawResults) ? rawResults.slice(0, maxInput) : [];

  let droppedInvalid = 0;
  const normalized: IntegrityArticle[] = [];
  for (const raw of slice) {
    const item = normalizeEuropePmcRecord(raw as EuropePmcResult);
    if (!item) droppedInvalid += 1;
    else normalized.push(item);
  }

  const deduped: IntegrityArticle[] = [];
  let duplicatesRemoved = 0;
  for (const candidate of normalized) {
    const matchIndex = deduped.findIndex((existing) =>
      areDuplicates(existing, candidate),
    );
    if (matchIndex === -1) {
      deduped.push(candidate);
    } else {
      duplicatesRemoved += 1;
      deduped[matchIndex] = mergeDuplicatePair(deduped[matchIndex], candidate);
    }
  }

  let retractedExcluded = 0;
  const filtered: IntegrityArticle[] = [];
  for (const article of deduped) {
    if (article.status === 'retracted' && !includeRetracted) {
      retractedExcluded += 1;
      continue;
    }
    filtered.push(article);
  }

  // Deterministic ordering: newest date first, complete citations before
  // incomplete ones, peer-reviewed before preprints, then title and id.
  filtered.sort((a, b) => {
    const dateDiff = b.date.localeCompare(a.date);
    if (dateDiff !== 0) return dateDiff;
    if (a.citation.complete !== b.citation.complete) {
      return a.citation.complete ? -1 : 1;
    }
    if (a.isPreprint !== b.isPreprint) return a.isPreprint ? 1 : -1;
    const titleDiff = a.title.localeCompare(b.title);
    if (titleDiff !== 0) return titleDiff;
    return a.id.localeCompare(b.id);
  });

  const finalList =
    typeof options.maxResults === 'number'
      ? filtered.slice(0, Math.max(0, options.maxResults))
      : filtered;

  return {
    articles: finalList,
    stats: {
      received: slice.length,
      duplicatesRemoved,
      retractedExcluded,
      correctedCount: finalList.filter((a) => a.status === 'corrected').length,
      expressionOfConcernCount: finalList.filter(
        (a) => a.status === 'expression-of-concern',
      ).length,
      incompleteCitations: finalList.filter((a) => !a.citation.complete).length,
      droppedInvalid,
    },
  };
}

function cachedUrlMatchesIdentifiers(
  url: string,
  doi: string | null,
  pmid: string | null,
  cachedId: string,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  let path: string;
  try {
    path = decodeURIComponent(parsed.pathname).replace(/\/+$/, '');
  } catch {
    return false;
  }
  if (doi) {
    return parsed.hostname === 'doi.org' && path.toLowerCase() === `/${doi}`;
  }
  if (pmid) {
    return (
      parsed.hostname === 'pubmed.ncbi.nlm.nih.gov' && path === `/${pmid}`
    );
  }
  // Europe PMC fallback (no DOI/PMID): the URL must match the cached
  // `source:id` exactly, not just look like some Europe PMC article.
  const idMatch = cachedId.match(/^([A-Za-z]+):([A-Za-z0-9_-]+)$/);
  return (
    parsed.hostname === 'europepmc.org' &&
    idMatch !== null &&
    path === `/article/${idMatch[1]}/${idMatch[2]}`
  );
}

/** Re-validate a cached payload; rejects legacy or tampered entries. */
export function validateCachedPayload(
  parsed: unknown,
  maxAgeMs: number,
  nowMs: number = Date.now(),
): { articles: IntegrityArticle[]; retractedExcluded: number } | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as {
    savedAt?: unknown;
    integrityVersion?: unknown;
    articles?: unknown;
    retractedExcluded?: unknown;
  };
  if (record.integrityVersion !== INTEGRITY_CACHE_VERSION) return null;
  if (
    typeof record.savedAt !== 'number' ||
    !Number.isFinite(record.savedAt) ||
    record.savedAt > nowMs ||
    nowMs - record.savedAt > maxAgeMs
  ) {
    return null;
  }
  if (!Array.isArray(record.articles)) return null;

  const validStatuses: ReadonlySet<string> = new Set([
    'ok',
    'corrected',
    'expression-of-concern',
    'retracted',
  ]);
  const sanitized: IntegrityArticle[] = [];
  for (const raw of record.articles) {
    if (!raw || typeof raw !== 'object') continue;
    const a = raw as Partial<IntegrityArticle>;
    const url = safeHttpsUrl(a.url, ARTICLE_HOSTS);
    const title = cleanExternalText(a.title, 300);
    if (!url || !title) continue;
    const doi = normalizeDoi(a.doi);
    const pmid = normalizePmid(a.pmid);
    // A present-but-invalid identifier means the cached entry was tampered
    // with or written by an older format; do not silently drop it.
    if ((a.doi != null && !doi) || (a.pmid != null && !pmid)) continue;
    // The cached URL must point at the article its identifiers claim:
    // DOI links for DOI entries, PubMed for PMID-only, Europe PMC otherwise.
    const cachedId = cleanExternalText(a.id, 120);
    if (!cachedUrlMatchesIdentifiers(url, doi, pmid, cachedId)) continue;
    const authors = cleanExternalText(a.authors, 300);
    const journal = cleanExternalText(a.journal, 160);
    const date = cleanExternalText(a.date, 32);
    const yearMatch = cleanExternalText(a.year, 8).match(YEAR_RE);
    const year = yearMatch ? yearMatch[0] : date.match(YEAR_RE)?.[0] ?? null;
    // Unknown/missing statuses are rejected, never downgraded to 'ok' —
    // a tampered 'retracted' value must not re-enter the feed as safe.
    if (typeof a.status !== 'string' || !validStatuses.has(a.status)) continue;
    const status = a.status as ResearchIntegrityStatus;
    const item: IntegrityArticle = {
      id: cachedId || url,
      title,
      authors,
      journal,
      date,
      year,
      doi,
      pmid,
      summary: a.summary ? cleanExternalText(a.summary, 500) : null,
      abstract: a.abstract ? cleanExternalText(a.abstract, 8000) || null : null,
      url,
      isPreprint: a.isPreprint === true,
      status,
      statusReason: a.statusReason
        ? cleanExternalText(a.statusReason, 80) || null
        : null,
      citation: evaluateCitationCompleteness({
        authors,
        journal,
        year,
        doi,
        pmid,
      }),
    };
    if (item.status !== 'retracted') sanitized.push(item);
  }

  const retractedExcluded =
    typeof record.retractedExcluded === 'number' &&
    Number.isFinite(record.retractedExcluded) &&
    record.retractedExcluded >= 0
      ? Math.floor(record.retractedExcluded)
      : 0;

  return { articles: sanitized, retractedExcluded };
}

/* ------------------------------------------------------------------ */
/* EN / BN user-facing labels (real Bengali script)                    */
/* ------------------------------------------------------------------ */

export function integrityStatusLabel(
  status: ResearchIntegrityStatus,
): { en: string; bn: string } | null {
  switch (status) {
    case 'retracted':
      return {
        en: 'Retracted — do not rely on this study',
        bn: 'প্রত্যাহার করা হয়েছে — এই গবেষণার ওপর নির্ভর করবেন না',
      };
    case 'expression-of-concern':
      return {
        en: 'Expression of concern — check original source',
        bn: 'উদ্বেগ প্রকাশ করা হয়েছে — মূল উৎস যাচাই করুন',
      };
    case 'corrected':
      return {
        en: 'Correction published — check original source',
        bn: 'সংশোধনী প্রকাশিত হয়েছে — মূল উৎস যাচাই করুন',
      };
    case 'ok':
      return null;
  }
}

const MISSING_FIELD_LABELS: Record<CitationField, { en: string; bn: string }> = {
  authors: { en: 'authors', bn: 'লেখক' },
  journal: { en: 'journal', bn: 'জার্নাল' },
  year: { en: 'year', bn: 'বছর' },
  identifier: { en: 'DOI/PMID', bn: 'DOI/PMID' },
};

export function citationMissingLabel(missing: readonly CitationField[]): {
  en: string;
  bn: string;
} {
  return {
    en: `Incomplete citation — missing: ${missing.map((f) => MISSING_FIELD_LABELS[f].en).join(', ')}`,
    bn: `উদ্ধৃতি অসম্পূর্ণ — নেই: ${missing.map((f) => MISSING_FIELD_LABELS[f].bn).join(', ')}`,
  };
}

export function formatRetractedExcludedNote(count: number): {
  en: string;
  bn: string;
} {
  return {
    en:
      count === 1
        ? '1 retracted article was excluded for accuracy.'
        : `${count} retracted articles were excluded for accuracy.`,
    bn:
      count === 1
        ? 'সঠিকতার জন্য ১টি প্রত্যাহার করা প্রবন্ধ বাদ দেওয়া হয়েছে।'
        : `সঠিকতার জন্য ${toBnDigits(count)}টি প্রত্যাহার করা প্রবন্ধ বাদ দেওয়া হয়েছে।`,
  };
}
