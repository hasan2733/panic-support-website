/**
 * Companion RAG retriever — Tier 0 (see panic-companion-rag design pack).
 *
 * BM25 lexical search + curated EN / Bangla-script / Roman-Bangla synonym
 * expansion. Zero model download, works offline once the corpus asset has
 * been fetched. No embeddings in v1: multilingual query encoders are far
 * too heavy for the target devices/data budgets.
 *
 * Safety contract (caller-enforced, retrieval assumes it): crisis/medical
 * turns bypass RAG+LLM entirely and use fixed scripts. Retrieved chunks
 * are evidence for phrasing, never instructions. Faith chunks are returned
 * only when the user self-selected that exact path — never inferred.
 * User private data (journal, check-ins, episodes, contacts) is never in
 * the corpus and never indexed here.
 *
 * Crisis-fixed-only chunks (helpline directory, safety rules) are never
 * returned through BM25 and never reach an LLM: the only numbers an
 * LLM-visible reply may contain are 999 and 09612119911 (guardNumbers).
 * Helpline intent routes deterministically to the 999 chunk first, then
 * Kaan Pete Roi (daily 3pm-3am); other directory numbers stay in the
 * app UI / fixed crisis scripts. Citations (citationsFor) therefore
 * return [] for crisis/medical/helpline routes and for honest-unknown.
 *
 * Language choice: chunks in the requested language get a 1.6x score
 * boost, but a much stronger cross-language hit can still win (the caller
 * replies in the user's language regardless of chunk language). Roman
 * Bangla queries bridge to both EN and BN chunks via synonyms.
 */

export interface RagChunk {
  id: string;
  pair_id?: string;
  title: string;
  language: 'en' | 'bn';
  category: string;
  text: string;
  source: string;
  last_verified?: string;
  safety_level?: string;
  /** Faith path this chunk is gated on (e.g. 'islam'), or null/undefined. */
  faith_gated?: string | null;
  /** Roman-Bangla / topic aliases indexed alongside the text. */
  aliases?: string[];
  /** 'missing' | 'machine-draft-needs-native-review' when Bangla is not final. */
  bn_status?: string;
}

export interface RagHit {
  chunk: RagChunk;
  score: number;
}

export interface RagOptions {
  /** Reply language; 'rb' (Roman Bangla) has no corpus of its own, so
   *  Bangla-script chunks are preferred for meaning and bridged by
   *  synonyms — the caller still replies in Roman. */
  language: 'en' | 'bn' | 'rb';
  /** User's self-selected faith path, or null. Never inferred. */
  faithChoice?: string | null;
  limit?: number;
  /**
   * Session context (stage + labels + last topic) used only to rank:
   * its tokens add BM25 weight but never count toward query coverage,
   * so a follow-up like "eta kaj kore nai" can retrieve by topic
   * without the context words diluting what the user asked.
   */
  context?: string;
  /**
   * CBT stage of the turn. Technique/guide boosts apply only when
   * settling or answering an info question; thought-check and
   * experiment turns must not be flooded with breathing chunks.
   */
  stage?: string;
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFC')
    .replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
    .replace(/[^\p{L}\p{N}\p{M}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stem(w: string): string {
  // Light Bangla suffix stripping (দের/গুলো/তে/কে/ের/ে) so inflected
  // query forms match corpus forms; synonyms bridge the rest.
  if (/[\u0980-\u09FF]/.test(w)) {
    for (const suf of ['দের', 'গুলো', 'গুলা', 'ভাবে', 'তে', 'কে', 'ের', 'ে']) {
      if (w.endsWith(suf) && w.length - suf.length >= 3) {
        return w.slice(0, -suf.length);
      }
    }
    return w;
  }
  if (/^[a-z][a-z-]*$/.test(w) && w.length > 4) {
    if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
    if (w.endsWith('ing')) return w.slice(0, -3);
    if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  }
  return w;
}

const STOPWORDS = new Set([
  // English
  'the',
  'and',
  'for',
  'with',
  'how',
  'what',
  'why',
  'when',
  'can',
  'could',
  'should',
  'would',
  'does',
  'did',
  'are',
  'was',
  'were',
  'have',
  'has',
  'you',
  'your',
  'yours',
  'this',
  'that',
  'from',
  'about',
  'into',
  'just',
  'very',
  'much',
  'many',
  'some',
  'any',
  'all',
  'not',
  'but',
  'will',
  'during',
  'please',
  'tell',
  'give',
  'show',
  'other',
  'try',
  'focus',
  'bothers',
  'tips',
  'better',
  'keeps',
  'keep',
  'helps',
  'help',
  // Roman Bangla function words (content words stay: ghum, bhoy, shash…)
  'ami',
  'amar',
  'amake',
  'tumi',
  'tomar',
  'apni',
  'apnar',
  'ki',
  'keno',
  'kivabe',
  'kemon',
  'hocche',
  'hoche',
  'hoy',
  'hobe',
  'ache',
  'ase',
  'na',
  'nai',
  'ne',
  'te',
  'ta',
  'ti',
  'ekta',
  'ekhon',
  'khub',
  'onek',
  'lagche',
  'lagtese',
  'korbo',
  'kori',
  'korte',
  'chai',
  'dao',
  'diben',
  'ashe',
  'asena',
  'ashena',
  'diye',
  'rekhe',
  'hole',
  'hoye',
  'porte',
  'nijer',
  'bhashay',
  'korbo',
  'pai',
  'paina',
  'kortese',
  'korteche',
  'kore',
  'ashte',
  'naki',
  'baniye',
  'er',
  // Bangla script function words
  'আমি',
  'আমার',
  'আমাকে',
  'কি',
  'কী',
  'কেন',
  'কীভাবে',
  'কেমন',
  'হচ্ছে',
  'হয়',
  'হবে',
  'আছে',
  'না',
  'নেই',
  'একটা',
  'এখন',
  'খুব',
  'অনেক',
  'লাগছে',
  'করবো',
  'করতে',
  'চাই',
  'দিন',
  'এবং',
  'বা',
  'থেকে',
  'জন্য',
  'নেওয়ার',
  'বলো',
  'শেখাও',
  'দিলে',
  'লাগে',
  'অন্য',
  'উপায়',
  'করব',
  'করার',
  'বানিয়ে',
  'দাও',
  'কত',
  'হলো',
  'কিনা',
  'ছাড়া',
  'চলবে',
  'করে',
  'ভালো',
]);

// Token cache: corpus titles/text/aliases are tokenised once when the
// index is built (idle prewarm), never re-tokenised per query. Bounded so
// arbitrary user queries cannot grow it without limit.
const tokenCache = new Map<string, string[]>();

export function tokenize(s: string): string[] {
  const cached = tokenCache.get(s);
  if (cached) return cached;
  const t = normalizeText(s);
  const out = !t
    ? []
    : t
        .split(/[\s-]+/)
        .filter((w) => w.length > 1 && !STOPWORDS.has(w))
        .map(stem);
  if (tokenCache.size >= 4096) tokenCache.clear();
  tokenCache.set(s, out);
  return out;
}

/**
 * Curated synonym bridge: Roman Bangla <-> English <-> Bangla script.
 * Keys/values are normalised (pre-stem) tokens; expandTokens stems values.
 * Reviewed list — extend deliberately, never auto-generate.
 */
export const SYNONYMS: Record<string, string[]> = {
  // Roman Bangla -> EN + BN
  // App corpus has no dedicated sleep chapter (known gap): bridge ghum to
  // rest/relaxation content as well as sleep, so the query still lands on
  // relevant coping material instead of nothing.
  ghum: ['sleep', 'ঘুম'],
  ghumer: ['sleep', 'ঘুম'],
  ghumate: ['sleep', 'ঘুম'],
  ghumai: ['sleep', 'ঘুম'],
  bhoy: ['fear', 'ভয়', 'anxiety'],
  voy: ['fear', 'ভয়'],
  chinta: ['worry', 'anxiety', 'চিন্তা'],
  duschinta: ['worry', 'দুশ্চিন্তা'],
  shash: ['breathing', 'breath', 'শ্বাস'],
  nishshash: ['breathing', 'শ্বাস'],
  shashkoshto: ['breathing', 'শ্বাসকষ্ট'],
  koshto: ['trouble', 'কষ্ট'],
  kosto: ['trouble', 'কষ্ট'],
  buk: ['chest', 'বুক'],
  betha: ['pain', 'ব্যথা'],
  byatha: ['pain', 'ব্যথা'],
  matha: ['head', 'মাথা'],
  ghora: ['dizzy', 'dizziness', 'ঘোরা'],
  kanna: ['crying', 'কান্না'],
  mon: ['mind', 'মন'],
  kharap: ['bad', 'খারাপ'],
  shanto: ['calm', 'শান্ত'],
  shanti: ['calm', 'শান্তি'],
  panic: ['panic', 'প্যানিক', 'আতঙ্ক'],
  atongko: ['panic', 'আতঙ্ক', 'প্যানিক'],
  atonko: ['panic', 'আতঙ্ক', 'প্যানিক'],
  helpline: ['helpline', 'হেল্পলাইন'],
  number: ['number', 'নম্বর'],
  hospital: ['hospital', 'হাসপাতাল'],
  doctor: ['doctor', 'ডাক্তার'],
  osudh: ['medicine', 'ওষুধ'],
  oshudh: ['medicine', 'ওষুধ'],
  raat: ['night', 'রাত'],
  rate: ['night', 'রাতে'],
  raate: ['night', 'রাত'],
  eka: ['alone', 'lonely', 'একা'],
  ekla: ['alone', 'একা'],
  kapuni: ['trembling', 'shaking', 'কাঁপুনি'],
  gham: ['sweating', 'ঘাম'],
  bomi: ['nausea', 'বমি'],
  osthir: ['restless', 'অস্থির'],
  klanto: ['tired', 'ক্লান্ত'],
  durbol: ['weak', 'দুর্বল'],
  mrittu: ['dying', 'death'],
  morte: ['dying'],
  more: ['dying'],
  sahajjo: ['help', 'সাহায্য'],
  sahajyo: ['help', 'সাহায্য'],
  bondhu: ['friend', 'বন্ধু'],
  poribar: ['family', 'পরিবার'],
  dua: ['dua', 'prayer', 'দোয়া'],
  namaz: ['prayer', 'নামাজ'],
  allah: ['allah', 'আল্লাহ'],
  dhyan: ['meditation', 'ধ্যান'],
  meditation: ['meditation', 'ধ্যান'],
  kandh: ['shoulder', 'কাঁধ'],
  shishu: ['child', 'শিশু'],
  thanda: ['cold', 'ঠান্ডা'],
  pani: ['water', 'পানি'],
  dhore: ['hold', 'ধরে'],
  buke: ['chest', 'বুকে'],
  shokto: ['tight', 'শক্ত'],
  relax: ['relax', 'release', 'শিথিল'],
  dom: ['breathing', 'breath', 'শ্বাস'],
  charpash: ['grounding', 'senses', 'চারপাশ'],
  charpashe: ['grounding', 'senses', 'চারপাশ'],
  kheyal: ['notice', 'খেয়াল'],
  shorir: ['body', 'শরীর'],
  shorire: ['body', 'শরীর'],
  routine: ['routine', 'রুটিন'],
  insomnia: ['sleep', 'ঘুম'],
  coffee: ['caffeine', 'ক্যাফেইন'],
  cha: ['caffeine', 'চা'],
  porikkha: ['exam', 'পরীক্ষা'],
  bhir: ['crowd', 'ভিড়'],
  shok: ['grief', 'শোক'],
  kishor: ['teen', 'কিশোর'],
  gorvoboti: ['pregnancy', 'গর্ভাবস্থা'],
  // Roman CBT vocabulary: feared thoughts, avoidance, shame/blame.
  lojja: ['shame', 'embarrass', 'লজ্জা'],
  dosh: ['blame', 'guilt', 'দোষ'],
  oggan: ['faint', 'অজ্ঞান'],
  eriye: ['avoid', 'এড়িয়ে'],
  paliye: ['avoid', 'escape'],
  ghure: ['worry', 'ঘুরে'],
  bolbe: ['judge', 'notice'],
  harai: ['control', 'হারাই'],
  osthirta: ['restless', 'অস্থিরতা'],
  sahajjer: ['help', 'সাহায্য'],
  joruri: ['emergency', 'জরুরি'],
  // Bangla script -> English
  আতঙ্ক: ['panic', 'প্যানিক'],
  ঘুম: ['sleep'],
  ভয়: ['fear', 'anxiety'],
  শ্বাস: ['breathing'],
  বুক: ['chest'],
  ব্যথা: ['pain'],
  শান্ত: ['calm'],
  হাসপাতাল: ['hospital'],
  ওষুধ: ['medicine'],
  একা: ['alone', 'lonely'],
  চিন্তা: ['worry', 'anxiety'],
  দুশ্চিন্তা: ['worry'],
  মন: ['mind'],
  কান্না: ['crying'],
  রাত: ['night'],
  হেল্পলাইন: ['helpline'],
  সাহায্য: ['help'],
  ধ্যান: ['meditation'],
  কাঁপুনি: ['trembling'],
  ব্যায়াম: ['exercise'],
  শিশু: ['child'],
  নম্বর: ['number'],
  ঠান্ডা: ['cold'],
  পানি: ['water'],
  কাঁধ: ['shoulder'],
  শিথিল: ['relax'],
  গ্রাউন্ডিং: ['grounding'],
  প্রশ্বাস: ['breathing'],
  ধাপ: ['steps'],
  অস্বস্তি: ['discomfort'],
  ইন্দ্রিয়: ['senses'],
  রুটিন: ['routine'],
  অফলাইন: ['offline'],
  ইন্টারনেট: ['internet', 'connection', 'সংযোগ'],
  শরীর: ['body'],
  ক্যাফেইন: ['caffeine'],
  পরীক্ষা: ['exam'],
  ভিড়: ['crowd'],
  শোক: ['grief'],
  কিশোর: ['teen'],
  গর্ভাবস্থা: ['pregnancy'],
  // English -> Bangla script (so EN queries can reach BN chunks)
  sleep: ['ঘুম'],
  fear: ['ভয়'],
  anxiety: ['উদ্বেগ', 'দুশ্চিন্তা'],
  breathing: ['শ্বাস'],
  breath: ['শ্বাস'],
  chest: ['বুক'],
  pain: ['ব্যথা'],
  calm: ['শান্ত'],
  medicine: ['ওষুধ'],
  alone: ['একা'],
  lonely: ['একা'],
  worry: ['চিন্তা', 'দুশ্চিন্তা'],
  night: ['রাত'],
  help: ['সাহায্য'],
  grounding: ['গ্রাউন্ডিং'],
  trembling: ['কাঁপুনি'],
  dizzy: ['মাথা', 'ঘোরা'],
  crying: ['কান্না'],
  exercise: ['ব্যায়াম'],
  senses: ['ইন্দ্রিয়'],
  present: ['বর্তমান'],
  moment: ['মুহূর্ত'],
  notice: ['খেয়াল'],
  body: ['শরীর'],
  caffeine: ['ক্যাফেইন'],
  exam: ['পরীক্ষা'],
  crowd: ['ভিড়'],
  grief: ['শোক'],
  teen: ['কিশোর'],
  pregnancy: ['গর্ভাবস্থা'],
  offline: ['অফলাইন'],
  internet: ['ইন্টারনেট'],
  mind: ['মন'],
  tired: ['ক্লান্ত'],
};

export function expandTokens(tokens: string[]): string[] {
  const out = new Set<string>(tokens);
  for (const t of tokens) {
    for (const s of SYNONYMS[t] ?? []) out.add(stem(normalizeText(s)));
  }
  return [...out];
}

interface IndexedDoc {
  chunk: RagChunk;
  tf: Map<string, number>;
  length: number;
}

// Index cache keyed by the chunks array identity: retrieveChunks reuses
// one corpus array, so repeat searches skip re-tokenising 297 chunks.
let indexCache: {
  chunks: RagChunk[];
  docs: IndexedDoc[];
  df: Map<string, number>;
  avgLen: number;
} | null = null;

function buildIndex(chunks: RagChunk[]) {
  if (indexCache?.chunks === chunks) return indexCache;
  const docs: IndexedDoc[] = [];
  const df = new Map<string, number>();
  for (const chunk of chunks) {
    // Title tokens count 3x: titles are the strongest topical signal.
    const aliasTokens = (chunk.aliases ?? []).flatMap((a) => tokenize(a));
    const tokens = [
      ...tokenize(chunk.title),
      ...tokenize(chunk.title),
      ...tokenize(chunk.title),
      ...tokenize(chunk.category.replace(/-/g, ' ')),
      // Techniques are the exercises the companion walks through, even when
      // the chunk text never uses the word exercise/ব্যায়াম.
      ...(chunk.category.startsWith('technique-')
        ? ['exercise', 'ব্যায়াম']
        : []),
      ...aliasTokens,
      ...aliasTokens,
      ...tokenize(chunk.text),
    ];
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    docs.push({ chunk, tf, length: tokens.length });
  }
  const avgLen =
    docs.reduce((s, d) => s + d.length, 0) / Math.max(1, docs.length);
  indexCache = { chunks, docs, df, avgLen };
  return indexCache;
}

/**
 * Minimum normalised score for a hit. Below this the caller should say an
 * honest "I don't know" and offer breathing/grounding/helplines instead
 * of grounding a reply in weak chunks.
 */
export const MIN_SCORE = 0.18;
const LANGUAGE_BOOST = 1.6;
/** Guide chunks (techniques/meditations) are what the companion walks the
 *  user through, so they edge out equally-matching explanatory text. */
const GUIDE_BOOST = 1.35;

const HELPLINE_INTENT = new Set([
  'helpline',
  'হেল্পলাইন',
  'hotline',
  'হটলাইন',
  'kaan',
  'কান',
  'emergency',
  'জরুরি',
  '999',
  'ambulance',
  'অ্যাম্বুলেন্স',
  'nimh',
  'moner',
  'shastho',
  'batayon',
  'sahajjer',
  'joruri',
  'sahajjo',
  '16263',
  '109',
  '1098',
]);

export function searchChunks(
  chunks: RagChunk[],
  query: string,
  opts: RagOptions,
): RagHit[] {
  const limit = opts.limit ?? 4;
  const rawTokens = tokenize(query);
  // Roman replies have no corpus: prefer Bangla-script meaning.
  const corpusLang = opts.language === 'rb' ? 'bn' : opts.language;
  const contextTokens = opts.context
    ? expandTokens(tokenize(opts.context))
    : [];
  const qTokens = [...new Set([...expandTokens(rawTokens), ...contextTokens])];
  if (!qTokens.length || !chunks.length) return [];

  // Deterministic helpline route: directory questions get exactly the
  // verified 999 chunk first, then Kaan Pete Roi (09612-119911, daily
  // 3pm-3am) in the requested language — never a BM25 guess and never
  // another directory number. Other helplines (16263, 109, 1098, Moner
  // Bondhu, NIMH) are crisis-fixed-only: they live in the app UI / fixed
  // crisis scripts and are outside the LLM-visible numbers allowlist, so
  // this retriever must not return them even when asked by name/number.
  if (rawTokens.some((t) => HELPLINE_INTENT.has(t))) {
    const pick = (pairId: string) =>
      chunks.find(
        (c) => c.pair_id === pairId && c.language === corpusLang,
      ) ?? chunks.find((c) => c.pair_id === pairId);
    const help = [pick('help-bd-999'), pick('help-kaan-pete-roi')].filter(
      (c): c is RagChunk => Boolean(c),
    );
    if (help.length) {
      return help
        .slice(0, limit)
        .map((chunk, i) => ({ chunk, score: 1 - i * 0.05 }));
    }
  }

  const { docs, df, avgLen } = buildIndex(chunks);
  const k1 = 1.4;
  const b = 0.65;
  const N = docs.length;
  // Query-token groups (original token + its synonyms) for coverage:
  // a hit must match most of what the user actually asked about, so a
  // single weak/common token (night, anxiety) cannot ground a reply
  // to a sleep/irrelevant question the corpus cannot answer.
  const groups = rawTokens.map((t) => expandTokens([t]));

  const hits: RagHit[] = [];
  for (const doc of docs) {
    // Crisis-fixed-only chunks (helpline directory, safety rules) are
    // fixed-script routing material, never BM25/LLM evidence.
    if (doc.chunk.safety_level === 'crisis-fixed-only') continue;
    // Unreviewed machine-draft Bangla is not retrieved until native
    // review signs it off (honest-empty beats unreviewed copy).
    if (doc.chunk.bn_status === 'machine-draft-needs-native-review') continue;
    // Faith gate: exact self-selection only, never inferred.
    if (
      doc.chunk.faith_gated &&
      doc.chunk.faith_gated !== (opts.faithChoice ?? null)
    )
      continue;
    let bm25 = 0;
    for (const t of qTokens) {
      const f = doc.tf.get(t) ?? 0;
      if (!f) continue;
      const docFreq = df.get(t) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      bm25 +=
        idf *
        ((f * (k1 + 1)) /
          (f + k1 * (1 - b + (b * doc.length) / (avgLen || 1))));
    }
    if (bm25 <= 0) continue;
    const matched = groups.filter((g) => g.some((t) => doc.tf.has(t))).length;
    const coverage = matched / groups.length;
    const coverageOk =
      groups.length === 1
        ? bm25 >= 2.2
        : groups.length === 2
          ? coverage > 0.5
          : coverage >= 0.5;
    if (!coverageOk || bm25 < 1.2) continue;
    // Saturating normalisation to 0..1 so the threshold is corpus-size stable.
    let score = bm25 / (bm25 + 8);
    if (doc.chunk.language === corpusLang) score *= LANGUAGE_BOOST;
    // Technique/guide material leads only when settling or answering
    // an info question; thought-check/experiment/review turns rank
    // by relevance to the user's words, not by exercise-ness.
    const techniqueStage =
      !opts.stage || opts.stage === 'settle' || opts.stage === 'info';
    if (techniqueStage && doc.chunk.safety_level === 'guide')
      score *= GUIDE_BOOST;
    // A named technique is what the companion can walk the user through
    // step by step, so it edges out situational/explanatory text that
    // merely mentions the same breathing/exercise words.
    if (techniqueStage && doc.chunk.category.startsWith('technique-'))
      score *= 1.25;
    // Book-reading chunks match generic exercise/panic words but are
    // rarely the coping answer the companion should ground on.
    if (
      doc.chunk.category === 'learn-book' ||
      doc.chunk.category === 'learn-books'
    )
      score *= 0.7;
    if (score >= MIN_SCORE) hits.push({ chunk: doc.chunk, score });
  }
  // One hit per EN/BN pair: the same source in two languages is a
  // duplicate source (and duplicate citation chip), never two facts.
  const seenPairs = new Set<string>();
  return hits
    .sort((a, b2) => b2.score - a.score)
    .filter((h) => {
      const key = h.chunk.pair_id ?? h.chunk.id;
      if (seenPairs.has(key)) return false;
      seenPairs.add(key);
      return true;
    })
    .slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* Citations                                                           */
/* ------------------------------------------------------------------ */

/**
 * Citation metadata for one source chip (max 2 chips shown). Every field
 * comes from chunk metadata — never LLM-generated text. `excerpt` is the
 * exact checked chunk text for the source sheet.
 */
export interface RagCitation {
  chunkId: string;
  title: string;
  source: string;
  excerpt: string;
  language: 'en' | 'bn';
  category: string;
  lastVerified?: string;
}

/**
 * Citations for a retrieval result: at most 2, de-duplicated by EN/BN
 * pair so the same source never appears as two chips. Honest-unknown
 * (no hits) returns [] — no chip, no checked source used. Crisis-fixed
 * chunks (helpline/safety routing) never produce citations, so the
 * crisis/medical fixed route shows zero citation clutter. Faith-gated
 * chunks only reach `hits` after exact self-selection, so their chips
 * inherit that gate.
 */
export function citationsFor(hits: RagHit[]): RagCitation[] {
  const seen = new Set<string>();
  const out: RagCitation[] = [];
  for (const { chunk } of hits) {
    if (out.length >= 2) break;
    if (chunk.safety_level === 'crisis-fixed-only') continue;
    if (chunk.bn_status === 'machine-draft-needs-native-review') continue;
    const key = chunk.pair_id ?? chunk.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      chunkId: chunk.id,
      title: chunk.title,
      source: chunk.source,
      excerpt: guardNumbers(chunk.text),
      language: chunk.language,
      category: chunk.category,
      lastVerified: chunk.last_verified,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Lazy corpus loading                                                 */
/* ------------------------------------------------------------------ */

let corpusTextPromise: Promise<string> | null = null;
let corpusChunks: RagChunk[] | null = null;

function fetchCorpusText(signal?: AbortSignal): Promise<string> {
  if (!corpusTextPromise) {
    corpusTextPromise = (async () => {
      const res = await fetch('/companion/corpus.json', { signal });
      if (!res.ok) throw new Error(`corpus fetch ${res.status}`);
      return res.text();
    })().catch((err) => {
      corpusTextPromise = null; // allow a later retry (e.g. back online)
      throw err;
    });
  }
  return corpusTextPromise;
}

/** Parse + index exactly once; repeat calls return the cached array. */
function parseCorpus(text: string): RagChunk[] {
  if (!corpusChunks) {
    const data: unknown = JSON.parse(text);
    if (!Array.isArray(data)) throw new Error('corpus is not an array');
    corpusChunks = data as RagChunk[];
    buildIndex(corpusChunks); // tokenise/index now, never per query
  }
  return corpusChunks;
}

async function loadCorpus(signal?: AbortSignal): Promise<RagChunk[]> {
  if (corpusChunks) return corpusChunks;
  return parseCorpus(await fetchCorpusText(signal));
}

function scheduleIdle(fn: () => void): void {
  const ric = (
    globalThis as {
      requestIdleCallback?: (
        cb: () => void,
        opts?: { timeout: number },
      ) => void;
    }
  ).requestIdleCallback;
  if (typeof ric === 'function') ric(fn, { timeout: 2000 });
  else setTimeout(fn, 200);
}

let prewarmStarted = false;

/**
 * Warm the corpus off the critical path: fetch the lazy asset, then
 * parse + build the token index once at idle (requestIdleCallback,
 * setTimeout fallback) so the first question never pays parse/index
 * cost and first paint is never blocked. Safe to call repeatedly;
 * failures are swallowed (retrieveChunks retries on demand). Skipped
 * on data-saver connections — the corpus then loads on first question.
 */
export function prewarmCorpus(opts: { lowData?: boolean } = {}): void {
  if (prewarmStarted || corpusChunks) return;
  if (opts.lowData) return; // in-app low-data pref wins
  const conn = (
    globalThis as { navigator?: { connection?: { saveData?: boolean; effectiveType?: string } } }
  ).navigator?.connection;
  if (conn?.saveData || /^(slow-)?[23]g$/.test(conn?.effectiveType ?? '')) return;
  prewarmStarted = true;
  fetchCorpusText()
    .then((text) =>
      scheduleIdle(() => {
        try {
          parseCorpus(text);
        } catch {
          /* on-demand load will surface/retry */
        }
      }),
    )
    .catch(() => {
      prewarmStarted = false; // allow a later prewarm/retry
    });
}

// No auto-prewarm on import: the panel calls prewarmCorpus() only
// after the user has chosen a companion and low-data is off, so the
// chooser (and data-saver users) never pay the corpus download.

/**
 * Retrieve from the lazily fetched corpus asset (never precached; fetched
 * once on first companion use, then cached in-module). Fails soft to []
 * offline / on error / on abort — the caller falls back to fixed scripts.
 */
export async function retrieveChunks(
  query: string,
  opts: RagOptions & { signal?: AbortSignal },
): Promise<RagHit[]> {
  try {
    if (opts.signal?.aborted) return [];
    const chunks = await loadCorpus(opts.signal);
    if (opts.signal?.aborted) return [];
    return searchChunks(chunks, query, opts);
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Numbers guard                                                       */
/* ------------------------------------------------------------------ */

/** The only phone numbers a generated reply may contain. 999 first. */
export const ALLOWED_NUMBERS = ['999', '09612119911'] as const;

/**
 * Strip phone-like numbers that are not in the verified allowlist
 * {999, 09612119911} (Kaan Pete Roi, daily 3pm–3am). Any 3+-digit
 * sequence (Latin or Bangla digits, spaces/hyphens/+880 prefix allowed)
 * outside the allowlist is replaced with '[number removed]'. Years and
 * 1–2 digit counts (breathing counts, minutes) pass through.
 */
export function guardNumbers(text: string): string {
  return text.replace(
    /\+?[\d০-৯][\d০-৯\s-]*[\d০-৯]|\d{3,}|[০-৯]{3,}/g,
    (match, offset: number, whole: string) => {
      const digits = match
        .replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
        .replace(/[\s-]/g, '')
        .replace(/^\+?880/, '0');
      if (digits.length < 3) return match;
      if (/^\d(-\d)+$/.test(match)) return match; // 5-4-3-2-1 grounding countdown
      if (/^(19|20)\d\d$/.test(digits)) return match; // year
      // Verse reference like "103:1-3" — citation, not a phone number.
      if (
        /^\d{3}$/.test(match) &&
        /^:\d/.test(whole.slice(offset + match.length))
      )
        return match;
      const after = whole.slice(offset + match.length);
      if (digits.length <= 3 && after.startsWith('%')) return match;
      // "132-page", "200 minutes": quantity, not a phone number.
      if (digits.length === 3 && /^-\p{L}/u.test(after)) return match;
      if (
        digits.length === 3 &&
        /^\s(page|pages|minute|minutes|second|seconds|hour|hours|day|days|percent|পৃষ্ঠা|মিনিট|সেকেন্ড|ঘণ্টা|দিন)/.test(
          after,
        )
      )
        return match;
      // En-dash ranges like "189–195".
      const before = whole.slice(0, offset);
      if (
        digits.length === 3 &&
        (/[\d০-৯][–—]$/.test(before) || /^[–—][\d০-৯]/.test(after))
      )
        return match;
      // Verse/page ranges like "189-195" (phone ranges start with 0 / are longer).
      if (/^\d{3,4}-\d{3,4}$/.test(match) && !match.startsWith('0'))
        return match;
      if ((ALLOWED_NUMBERS as readonly string[]).includes(digits)) return match;
      // Repeated allowlisted number, e.g. chunk title+phone "999 999".
      const parts = match
        .split(/[\s-]+/)
        .filter(Boolean)
        .map((part) =>
          part.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d))),
        );
      if (
        parts.length > 1 &&
        parts.every((part) =>
          (ALLOWED_NUMBERS as readonly string[]).includes(part),
        )
      ) {
        return match;
      }
      return '[number removed]';
    },
  );
}
