/**
 * On-device search index over already-decrypted journal, note, episode,
 * reflection, and daily check-in records (#386).
 *
 * Privacy architecture decision (in-memory vs persisted encrypted index):
 * - The inverted index is rebuilt **strictly in memory** from already-
 *   decrypted records and is NEVER written to localStorage, IndexedDB,
 *   Firestore, analytics, or export payloads.
 * - Even an encrypted inverted index leaks token counts, frequency
 *   histograms, and posting-list lengths, and risks stale-index resurrection
 *   after edits or wipes. Rebuilding in memory eliminates all at-rest
 *   leakage and makes wipe/logout/PIN-lock removal instantaneous.
 * - Supports English, Bengali script (keeping conjuncts/vowel signs intact),
 *   and Roman Bangla phonetic tolerance + curated cross-script synonyms.
 */
import type {
  Episode,
  FaithNote,
  Reflection,
  ThoughtRecord,
  WithId,
} from '../types';
import type { DailyCheckIn } from './checkin';
import { hasPin, isUnlockedForSession } from './pinLock';

export type SearchSource =
  | 'journal'
  | 'quick'
  | 'faith'
  | 'reflection'
  | 'episode'
  | 'checkin';

export interface SearchDoc {
  id: string;
  source: SearchSource;
  title: string;
  body: string;
  tags?: readonly string[];
  createdAt: number;
}

export interface SnippetPart {
  text: string;
  match: boolean;
}

export interface SearchResult {
  doc: SearchDoc;
  score: number;
  matchedTerms: string[];
  snippetParts: SnippetPart[];
}

export interface LocalSearchIndex {
  docs: Map<string, SearchDoc>;
  exact: Map<string, Map<string, { tf: number; inTitle: boolean }>>;
  phonetic: Map<string, Set<string>>;
  synonym: Map<string, Set<string>>;
  allTokens: string[];
}

export interface SearchQueryOptions {
  sources?: readonly SearchSource[];
  limit?: number;
  /** When true (PIN lock active), returns [] immediately. */
  locked?: boolean;
}

/** True when a device PIN is configured and not unlocked in this session. */
export function isSearchBlockedByPin(): boolean {
  return hasPin() && !isUnlockedForSession();
}

const TOKEN_RE = /[\u0980-\u09FF]+|[a-z0-9]+/gi;

/** Unicode-aware tokenizer preserving Bengali conjuncts and vowel signs. */
export function tokenize(text: string): string[] {
  if (!text) return [];
  const matches = text.toLowerCase().match(TOKEN_RE);
  if (!matches) return [];
  return matches.filter((tok) => {
    if (/^[\u0980-\u09FF]/.test(tok)) return tok.length >= 1;
    if (/^\d+$/.test(tok)) return tok.length >= 1;
    return tok.length >= 2;
  });
}

/**
 * Deterministic Roman Bangla phonetic normalizer so common spelling
 * variants (e.g. `bhoy`/`voy`/`bhoi`, `ghoom`/`ghum`, `shash`/`shwas`,
 * `bhalo`/`valo`) converge without external libraries or AI calls.
 */
export function romanBanglaKey(token: string): string {
  const lower = token.toLowerCase();
  if (!/^[a-z]{3,}$/.test(lower)) return '';
  return lower
    .replace(/chh/g, 'c')
    .replace(/ch/g, 'c')
    .replace(/bh/g, 'v')
    .replace(/ph/g, 'f')
    .replace(/sh/g, 's')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/dh/g, 'd')
    .replace(/th/g, 't')
    .replace(/zh/g, 'j')
    .replace(/oo/g, 'u')
    .replace(/ee/g, 'i')
    .replace(/ou|ow/g, 'o')
    .replace(/aa/g, 'a')
    .replace(/ei/g, 'e')
    .replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1');
}

const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ['panic', 'panik', 'প্যানিক'],
  ['bhoy', 'voy', 'bhoi', 'fear', 'ভয়', 'ভয়'],
  ['ghoom', 'ghum', 'sleep', 'ঘুম'],
  ['mon', 'mind', 'মন'],
  ['shash', 'shwas', 'nishshash', 'nisshash', 'breath', 'breathing', 'শ্বাস', 'নিঃশ্বাস'],
  ['buk', 'chest', 'বুক'],
  ['matha', 'dizzy', 'head', 'মাথা'],
  ['kanna', 'cry', 'crying', 'কান্না'],
  ['klanto', 'tired', 'exhausted', 'ক্লান্ত'],
  ['shanto', 'shanti', 'calm', 'শান্ত'],
  ['chinta', 'tension', 'worry', 'worried', 'চিন্তা', 'টেনশন'],
  ['osthir', 'anxious', 'anxiety', 'restless', 'অস্থির', 'উদ্বেগ'],
  ['bhalo', 'valo', 'good', 'ভালো'],
  ['kharap', 'bad', 'খারাপ'],
  ['bari', 'home', 'বাড়ি', 'বাড়ি'],
  ['daktar', 'doctor', 'ডাক্তার'],
  ['osudh', 'oshudh', 'medicine', 'ওষুধ'],
  ['sahajjo', 'help', 'সাহায্য'],
  ['bondhu', 'friend', 'বন্ধু'],
  ['maa', 'ma', 'mom', 'mother', 'মা'],
  ['baba', 'dad', 'father', 'বাবা'],
  ['rag', 'angry', 'রাগ'],
  ['dukkho', 'sad', 'দুঃখ'],
];

const SYNONYM_ID_BY_TOKEN = new Map<string, string>();
SYNONYM_GROUPS.forEach((group, idx) => {
  const groupId = `g${idx}`;
  for (const term of group) {
    const lower = term.toLowerCase();
    SYNONYM_ID_BY_TOKEN.set(lower, groupId);
    const pKey = romanBanglaKey(lower);
    if (pKey) SYNONYM_ID_BY_TOKEN.set(pKey, groupId);
  }
});

function synonymGroupFor(token: string): string | null {
  const lower = token.toLowerCase();
  const direct = SYNONYM_ID_BY_TOKEN.get(lower);
  if (direct) return direct;
  const pKey = romanBanglaKey(lower);
  return pKey ? (SYNONYM_ID_BY_TOKEN.get(pKey) ?? null) : null;
}

/**
 * Shared plain-text matcher (#484): does `haystack` match every token
 * of `query` (AND across fields/tokens, not one exact phrase)?
 * A token matches by substring (English/Bengali-script behaviour as
 * before), by Roman Bangla phonetic key (ghum/ghoom, bhoy/voy), or
 * by curated cross-script synonym group (ghum ↔ ঘুম ↔ sleep,
 * shash/nishshash ↔ শ্বাস ↔ breathing, tension/chinta ↔ চিন্তা).
 * Fully on-device, no dependency, no network.
 */
export function textMatchesQuery(haystack: string, query: string): boolean {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return true;
  const hayLower = haystack.toLowerCase();
  const hayTokens = tokenize(haystack);
  const hayPhonetic = new Set(
    hayTokens.map((tok) => romanBanglaKey(tok)).filter(Boolean),
  );
  const hayGroups = new Set(
    hayTokens.map((tok) => synonymGroupFor(tok)).filter(Boolean),
  );
  return qTokens.every((q) => {
    if (hayLower.includes(q)) return true;
    const pKey = romanBanglaKey(q);
    if (pKey && hayPhonetic.has(pKey)) return true;
    const group = synonymGroupFor(q);
    if (group && hayGroups.has(group)) return true;
    if (group) {
      const terms = SYNONYM_GROUPS[Number(group.slice(1))] ?? [];
      if (terms.some((term) => hayLower.includes(term.toLowerCase()))) {
        return true;
      }
    }
    return false;
  });
}

export function buildLocalSearchIndex(
  docs: readonly SearchDoc[],
): LocalSearchIndex {
  const docMap = new Map<string, SearchDoc>();
  const exact = new Map<string, Map<string, { tf: number; inTitle: boolean }>>();
  const phonetic = new Map<string, Set<string>>();
  const synonym = new Map<string, Set<string>>();

  const addExact = (token: string, docId: string, inTitle: boolean) => {
    let postings = exact.get(token);
    if (!postings) {
      postings = new Map();
      exact.set(token, postings);
    }
    const prev = postings.get(docId);
    if (prev) {
      prev.tf += 1;
      if (inTitle) prev.inTitle = true;
    } else {
      postings.set(docId, { tf: 1, inTitle });
    }
  };

  const addPosting = (
    map: Map<string, Set<string>>,
    key: string,
    docId: string,
  ) => {
    let set = map.get(key);
    if (!set) {
      set = new Set();
      map.set(key, set);
    }
    set.add(docId);
  };

  const pKeyCache = new Map<string, string>();
  const cachedPhonetic = (tok: string): string => {
    let cached = pKeyCache.get(tok);
    if (cached === undefined) {
      cached = romanBanglaKey(tok);
      pKeyCache.set(tok, cached);
    }
    return cached;
  };
  const synCache = new Map<string, string | null>();
  const cachedSyn = (tok: string): string | null => {
    if (synCache.has(tok)) return synCache.get(tok)!;
    const direct = SYNONYM_ID_BY_TOKEN.get(tok);
    const val = direct ?? (cachedPhonetic(tok) ? (SYNONYM_ID_BY_TOKEN.get(cachedPhonetic(tok)) ?? null) : null);
    synCache.set(tok, val);
    return val;
  };

  for (const doc of docs) {
    docMap.set(doc.id, doc);
    const titleTokens = tokenize(doc.title);
    const bodyTokens = tokenize(
      [doc.body, ...(doc.tags ?? [])].filter(Boolean).join(' '),
    );
    for (const tok of titleTokens) {
      addExact(tok, doc.id, true);
      const pKey = cachedPhonetic(tok);
      if (pKey) addPosting(phonetic, pKey, doc.id);
      const syn = cachedSyn(tok);
      if (syn) addPosting(synonym, syn, doc.id);
    }
    for (const tok of bodyTokens) {
      addExact(tok, doc.id, false);
      const pKey = cachedPhonetic(tok);
      if (pKey) addPosting(phonetic, pKey, doc.id);
      const syn = cachedSyn(tok);
      if (syn) addPosting(synonym, syn, doc.id);
    }
  }

  return {
    docs: docMap,
    exact,
    phonetic,
    synonym,
    allTokens: [...exact.keys()],
  };
}

export interface IndexBuildProgress {
  done: number;
  total: number;
}

/**
 * Chunked async index build (#441): yields to the event loop between
 * chunks so a large journal never freezes the panel, reports progress,
 * and honours AbortSignal (returns null when cancelled — the caller
 * keeps the previous index). Result is identical to the sync builder.
 */
export async function buildLocalSearchIndexAsync(
  docs: readonly SearchDoc[],
  options: {
    chunkSize?: number;
    onProgress?: (progress: IndexBuildProgress) => void;
    signal?: AbortSignal;
  } = {},
): Promise<LocalSearchIndex | null> {
  const chunkSize = Math.max(1, options.chunkSize ?? 250);
  const merged: LocalSearchIndex = {
    docs: new Map(),
    exact: new Map(),
    phonetic: new Map(),
    synonym: new Map(),
    allTokens: [],
  };
  const mergeSets = (
    into: Map<string, Set<string>>,
    from: Map<string, Set<string>>,
  ) => {
    for (const [key, ids] of from) {
      let set = into.get(key);
      if (!set) {
        set = new Set();
        into.set(key, set);
      }
      for (const id of ids) set.add(id);
    }
  };
  for (let start = 0; start < docs.length; start += chunkSize) {
    if (options.signal?.aborted) return null;
    const part = buildLocalSearchIndex(docs.slice(start, start + chunkSize));
    for (const [id, doc] of part.docs) merged.docs.set(id, doc);
    for (const [token, postings] of part.exact) {
      let into = merged.exact.get(token);
      if (!into) {
        into = new Map();
        merged.exact.set(token, into);
      }
      for (const [docId, posting] of postings) {
        const prev = into.get(docId);
        if (prev) {
          prev.tf += posting.tf;
          prev.inTitle = prev.inTitle || posting.inTitle;
        } else {
          into.set(docId, { ...posting });
        }
      }
    }
    mergeSets(merged.phonetic, part.phonetic);
    mergeSets(merged.synonym, part.synonym);
    options.onProgress?.({
      done: Math.min(start + chunkSize, docs.length),
      total: docs.length,
    });
    if (start + chunkSize < docs.length) {
      // Yield so progress paints and Cancel can be tapped.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  if (options.signal?.aborted) return null;
  merged.allTokens = [...merged.exact.keys()];
  return merged;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Produces structured snippet segments (never raw HTML) centered around
 * the first matched term.
 */
export function buildSnippetParts(
  text: string,
  matchTokens: readonly string[],
  maxLength = 140,
): SnippetPart[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const terms = [...new Set(matchTokens.filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  );
  if (terms.length === 0) {
    return [
      {
        text:
          clean.length > maxLength
            ? `${clean.slice(0, maxLength - 1).trimEnd()}…`
            : clean,
        match: false,
      },
    ];
  }

  const pattern = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
  const firstMatch = pattern.exec(clean);
  const start =
    firstMatch && firstMatch.index > 40
      ? Math.max(0, firstMatch.index - 36)
      : 0;
  const end = Math.min(clean.length, start + maxLength);
  const sliced = clean.slice(start, end);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';

  const parts: SnippetPart[] = [];
  pattern.lastIndex = 0;
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(sliced)) !== null) {
    if (m.index > cursor) {
      parts.push({ text: sliced.slice(cursor, m.index), match: false });
    }
    parts.push({ text: m[0], match: true });
    cursor = m.index + m[0].length;
    if (m[0].length === 0) break;
  }
  if (cursor < sliced.length) {
    parts.push({ text: sliced.slice(cursor), match: false });
  }
  if (prefix) {
    if (parts.length > 0 && !parts[0].match) parts[0].text = prefix + parts[0].text;
    else parts.unshift({ text: prefix, match: false });
  }
  if (suffix) {
    const last = parts[parts.length - 1];
    if (last && !last.match) last.text += suffix;
    else parts.push({ text: suffix, match: false });
  }
  return parts;
}

export function queryLocalSearch(
  index: LocalSearchIndex,
  rawQuery: string,
  options: SearchQueryOptions = {},
): SearchResult[] {
  if (options.locked) return [];
  const qTokens = [...new Set(tokenize(rawQuery))];
  if (qTokens.length === 0) return [];

  const allowedSources =
    options.sources && options.sources.length > 0
      ? new Set(options.sources)
      : null;

  const scores = new Map<string, number>();
  const matchedByDoc = new Map<string, Set<string>>();
  const highlightByDoc = new Map<string, Set<string>>();

  const credit = (
    docId: string,
    qTerm: string,
    points: number,
    highlightTerm: string,
  ) => {
    const doc = index.docs.get(docId);
    if (!doc) return;
    if (allowedSources && !allowedSources.has(doc.source)) return;
    scores.set(docId, (scores.get(docId) ?? 0) + points);
    let m = matchedByDoc.get(docId);
    if (!m) {
      m = new Set();
      matchedByDoc.set(docId, m);
    }
    m.add(qTerm);
    let h = highlightByDoc.get(docId);
    if (!h) {
      h = new Set();
      highlightByDoc.set(docId, h);
    }
    h.add(highlightTerm);
  };

  for (const q of qTokens) {
    const exactHitDocs = new Set<string>();
    const exactPostings = index.exact.get(q);
    if (exactPostings) {
      for (const [docId, info] of exactPostings) {
        exactHitDocs.add(docId);
        const tfBoost = Math.min(4, Math.max(0, info.tf - 1));
        credit(docId, q, 10 + (info.inTitle ? 3 : 0) + tfBoost, q);
      }
    }

    // Prefix matches (e.g. "breath" -> "breathing")
    if (q.length >= 2) {
      for (const tok of index.allTokens) {
        if (tok === q || !tok.startsWith(q)) continue;
        const postings = index.exact.get(tok);
        if (!postings) continue;
        for (const docId of postings.keys()) {
          if (exactHitDocs.has(docId)) continue;
          credit(docId, q, 5, tok);
        }
      }
    }

    // Roman Bangla phonetic tolerance
    const pKey = romanBanglaKey(q);
    if (pKey) {
      const pDocs = index.phonetic.get(pKey);
      if (pDocs) {
        for (const docId of pDocs) {
          if (matchedByDoc.get(docId)?.has(q)) continue;
          credit(docId, q, 3.5, q);
        }
      }
    }

    // Cross-script Bengali / Roman Bangla / English synonyms
    const synId = synonymGroupFor(q);
    if (synId) {
      const groupTerms = SYNONYM_GROUPS[Number(synId.slice(1))];
      const sDocs = index.synonym.get(synId);
      if (sDocs) {
        for (const docId of sDocs) {
          if (matchedByDoc.get(docId)?.has(q)) continue;
          const doc = index.docs.get(docId);
          if (!doc) continue;
          const sample =
            groupTerms.find((t) =>
              `${doc.title} ${doc.body}`.toLowerCase().includes(t.toLowerCase()),
            ) ?? q;
          credit(docId, q, 3, sample);
        }
      }
    }
  }

  const results: SearchResult[] = [];
  for (const [docId, baseScore] of scores) {
    const doc = index.docs.get(docId)!;
    const matched = matchedByDoc.get(docId)!;
    const allTermsMatched = matched.size === qTokens.length && qTokens.length > 1;
    const score = baseScore + (allTermsMatched ? 8 : 0);
    const highlights = [...(highlightByDoc.get(docId) ?? [])];
    const snippetSource = [doc.body, ...(doc.tags ?? [])]
      .filter(Boolean)
      .join(' · ');
    results.push({
      doc,
      score,
      matchedTerms: [...matched],
      snippetParts: buildSnippetParts(snippetSource || doc.title, highlights),
    });
  }

  results.sort(
    (a, b) =>
      b.score - a.score ||
      b.doc.createdAt - a.doc.createdAt ||
      a.doc.id.localeCompare(b.doc.id),
  );

  const limit = options.limit ?? 50;
  return results.slice(0, Math.max(0, limit));
}

/* ------------------------------------------------------------------ */
/* Read-only adapters from existing decrypted records                  */
/* ------------------------------------------------------------------ */

export function thoughtRecordsToSearchDocs(
  items: readonly WithId<ThoughtRecord>[],
): SearchDoc[] {
  return items.map((item) => ({
    id: `thought:${item.id}`,
    source: item.entryMode === 'quick' ? 'quick' : 'journal',
    title: item.situation || item.automaticThought || (item.entryMode === 'quick' ? 'Quick check-in' : 'CBT note'),
    body: [
      item.situation,
      item.automaticThought,
      item.evidenceFor,
      item.evidenceAgainst,
      item.alternativeThought,
      item.balancedResponse,
      item.nextAction,
    ]
      .filter(Boolean)
      .join(' '),
    tags: [
      ...(item.feelings ?? []),
      ...(item.thoughtTags ?? []),
      ...(item.behaviors ?? []),
    ],
    createdAt: item.createdAt,
  }));
}

export function faithNotesToSearchDocs(
  items: readonly WithId<FaithNote>[],
): SearchDoc[] {
  return items.map((item) => ({
    id: `faith:${item.id}`,
    source: 'faith',
    title: item.kind === 'gratitude' ? 'Gratitude note' : 'Faith note',
    body: item.text,
    tags: [item.kind],
    createdAt: item.createdAt,
  }));
}

export function reflectionsToSearchDocs(
  items: readonly WithId<Reflection>[],
): SearchDoc[] {
  return items.map((item) => ({
    id: `reflection:${item.id}`,
    source: 'reflection',
    title: item.kind === 'weekly' ? 'Weekly reflection' : 'Reflection',
    body: item.text,
    tags: [item.kind],
    createdAt: item.createdAt,
  }));
}

export function episodesToSearchDocs(
  items: readonly WithId<Episode>[],
): SearchDoc[] {
  return items.map((item) => ({
    id: `episode:${item.id}`,
    source: 'episode',
    title: item.context || 'Episode entry',
    body: [item.context, item.afterwards].filter(Boolean).join(' '),
    tags: [...(item.symptoms ?? []), item.classification],
    createdAt: item.createdAt,
  }));
}

export function checkInsToSearchDocs(
  items: readonly DailyCheckIn[],
): SearchDoc[] {
  return items
    .filter(
      (item) =>
        Boolean(item.note?.trim()) ||
        Boolean(item.panic?.place?.trim()) ||
        Boolean(item.panic?.fearedThought?.trim()) ||
        Boolean(item.panic?.whatHelped?.trim()) ||
        Object.values(item.followUps ?? {}).some((v) => Boolean(v?.trim())),
    )
    .map((item) => ({
      id: `checkin:${item.date}`,
      source: 'checkin',
      title: `Check-in ${item.date}`,
      body: [
        item.note,
        item.panic?.place,
        item.panic?.sensation,
        item.panic?.fearedThought,
        item.panic?.whatHelped,
        ...Object.values(item.followUps ?? {}),
      ]
        .filter(Boolean)
        .join(' '),
      createdAt: item.createdAt || Date.parse(`${item.date}T12:00:00Z`) || 0,
    }));
}
