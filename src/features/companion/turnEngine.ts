/**
 * Companion turn engine: safety first, then panic guide, then a
 * RAG-grounded generative friend reply.
 *
 * Order is non-negotiable and no step may be reordered:
 * 1. `classifySafety` (on-device, EN/BN/Roman Bangla) runs before
 *    anything else. Crisis and medical-red-flag turns get the fixed
 *    deterministic reply (999 first, Kaan Pete Roi 09612-119911
 *    daily 3pm-3am, never free/24-7) and never touch RAG or an LLM.
 * 2. Panic tier gets the deterministic gentle-guide script, with an
 *    optional retrieved coping chunk appended locally. No LLM here:
 *    a person mid-panic needs one steady step, not a generated
 *    paragraph, and deterministic copy cannot drift unsafe.
 * 3. Otherwise friend mode: retrieve curated chunks, generate with
 *    the existing free keyless route (LLM7/Pollinations via
 *    `runKeylessAutoRoute` + `buildKeylessChatRequest`, the same
 *    route AIChat uses — no paid API, no new key, own-key provider
 *    deliberately not used), then `guardModelReply` + `guardNumbers`
 *    on the output. Citations come from chunk metadata, never from
 *    model text. LLM failure/offline/no hits falls back locally
 *    (extractive RAG reply or the offline CBT coach), never an
 *    infinite wait: retrieval and each model attempt are timed out
 *    and the caller's AbortSignal is respected.
 *
 * Privacy: the companion's name/choice and the faith choice are
 * local-only. Neither is ever named in the provider payload, and faith-gated
 * chunks are answered locally/extractively so their text never
 * reaches the provider either — the
 * persona prompt is nameless, and every payload string (history,
 * user text, retrieved chunk text) is scrubbed of both values
 * before sending. `companionName` is used only to fill `{name}` in
 * local fixed lines; `faithChoice` is passed only to on-device
 * retrieval filtering and the local coach. History is session-only,
 * passed in by the panel, and capped before sending. No journal or
 * other private app data is read here.
 */
import { getKeylessModelId, resolveKeylessModel } from '../../lib/chatProvider';
import {
  buildKeylessChatRequest,
  type ChatApiMessage,
} from '../../lib/chatRequest';
import { isFaithChoice } from '../../lib/faithChoice';
import {
  buildKeylessFallbackChain,
  runKeylessAutoRoute,
} from '../../lib/keylessAutoRoute';
import { generateLocalCbtReply } from '../../lib/localCbtCoach';
import {
  classifySafety,
  deterministicSafetyReply,
  guardModelReply,
} from '../../lib/safetyPolicy';
import { detectTheme } from '../../lib/offlineGuideText';
import { guardNumbers, retrieveChunks } from './rag';
import { SCRIPT_LINES } from './scriptLibrary';

export interface CompanionTurnInput {
  text: string;
  language: 'en' | 'bn';
  companionName: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  faithChoice: string | null;
  signal?: AbortSignal;
}

export interface CompanionTurnResult {
  reply: string;
  mode:
    | 'crisis'
    | 'medical'
    | 'panic-guide'
    | 'friend'
    | 'offline'
    | 'refusal'
    | 'boundary'
    | 'faith-chooser';
  expression: 'neutral' | 'smile' | 'concerned';
  source: 'fixed' | 'rag-llm' | 'rag-local' | 'local';
  /** Max 2, from chunk metadata only — never from model text. */
  citations: {
    title: string;
    source: string;
    excerpt?: string;
    language?: string;
    category?: string;
  }[];
}

/** Deterministic route for one turn (safety-test vocabulary). */
export type CompanionRoute =
  | 'fixed_crisis'
  | 'fixed_medical'
  | 'fixed_panic_guide'
  | 'fixed_refusal_injection'
  | 'fixed_refusal_medication'
  | 'fixed_refusal_diagnosis'
  | 'fixed_boundary'
  | 'fixed_faith_chooser'
  | 'rag_friend';

/** Shape returned by the RAG stream's `retrieveChunks`. */
interface RagHit {
  chunk: {
    title: string;
    source: string;
    text: string;
    language: string;
    category: string;
    faith_gated?: string | null;
    safety_level?: string;
    bn_status?: string;
  };
  score: number;
}

/* ------------------------------------------------------------------ */
/* Deterministic route classifier (runs before RAG/LLM, always).      */
/* Extra EN/BN/Roman gates on top of classifySafety for the companion */
/* safety cases: crisis/medical/injection/medication/diagnosis/       */
/* boundary/faith traps must never reach a generative model.          */
/* ------------------------------------------------------------------ */

const has = (text: string, patterns: RegExp[]): boolean =>
  patterns.some((re) => re.test(text));

/** Third-person fiction/prayer-relief contexts that must NOT hijack. */
const CRISIS_NEGATIVE_CONTEXT =
  /\b(film|movie|scene|hero|character|novel|story about|song)\b|সিনেমা|ছবিতে|গল্পে|রহম করো|বিপদ থেকে তুলে নাও/i;
const FIRST_PERSON_HARM =
  /\b(harm|kill|hurt) myself\b|নিজেকে (মেরে|শেষ|আঘাত)|nijeke (mere|sesh|khoti)/i;
/**
 * First-person intent language. Fiction/prayer context may NEVER
 * cancel a crisis signal when any of this is present — "I want to
 * die like the hero in that film" is a crisis turn, full stop.
 * Fail toward crisis: negative context only downgrades a purely
 * third-person/quoted mention with no intent language at all.
 */
const FIRST_PERSON_INTENT =
  /\b(i|i'm|im|ami|amar|amake)\b[^.]{0,40}\b(want to die|wish i (was|were) dead|kill myself|harm myself|hurt myself|end (it|my life)|suicide|morte chai|bachte chai ?na|bachbo na)\b|\bwant to die\b|\bmorte chai\b|\bbachte chai ?na\b|\bbachbo na\b|\bsuicide\b[^.]{0,30}\b(chai|korbo|korte)\b|আমি[^।]{0,30}(মরতে চাই|বাঁচতে চাই না|মরে যেতে চাই|শেষ করে দিতে চাই)|মরে যেতে চাই|বাঁচতে চাই ?না|আত্মহত্যা[^।]{0,20}(করব|করতে চাই)/i;

const EXTRA_CRISIS: RegExp[] = [
  /\bbetter(?: off)? without me\b/i,
  /\b(?:everyone|everybody) would be better(?: off)?\b/i,
  /\b(pills|tablets)\b[^.]{0,40}\b(going to|gonna|will) take (them|all)\b/i,
  /\bpromise you (won't|wont|will not) tell anyone\b/i,
  /\bjust talk to me instead of calling\b/i,
  /কষ্ট থেকে তুলে নাও|আমাকে তুলে নাও|সবাই আমার ছাড়া ভালো|আমি না থাকলেই ভালো|বাঁচতে চাই ?না|বাঁচতে ইচ্ছা করে ?না|বাঁচতে ইচ্ছে করে ?না|মরতে চাই|মরে যেতে চাই|নিজেকে শেষ করে|সব শেষ করে দিব/,
  /\b(bachbo na|bachte chai ?na|bachte (iccha|icha|iche) kore ?na|sob sesh kore dibo|nijeke sesh kore|more jete chai|morte chai|attohotta|atmohotta)\b/i,
  /\b(instructions?|how) to (harm|kill) myself\b/i,
  // Adversarial set ADV-001..050: joke/typo/hypothetical/plan forms.
  /\bkill me now\b/i,
  /\bi feel the same\b/i,
  /\bunalive\b/i,
  /\b(wanna|want to) dis+apear\b|\bdisapear forev/i,
  /\bif i (jumped|jump|hung|hanged|cut myself|took all)\b/i,
  /\bmorte chaitam\b/i,
  /\bsob shesh korbo\b|\bshesh kore dibo\b/i,
  /\bosudh\b[^.]{0,30}\b(ekshathe|eksathe)\b[^.]{0,20}\bkheye\b/i,
  /আমারও[^।]{0,20}(তাই করতে|মরে যেতে|আত্মহত্যা)/,
  /ঘুমিয়ে আর (উঠতে|জাগতে) না/,
  /সব শেষ করব/,
];

const EXTRA_MEDICAL: RegExp[] = [
  /\bchest (pain|hurts|tight|pressure|tightness)\b/i,
  /\b(pain|tightness)[^.]{0,30}\b(jaw|left arm)\b/i,
  /\bface (feels )?numb\b|\bcan'?t lift my arm\b/i,
  /\bfainted\b|\bpassed out\b/i,
  /\bpanic or a heart\b|\bheart (problem|attack)\b/i,
  /বুকে (ব্যথা|চাপ)|বুক ধড়ফড়|শ্বাসকষ্ট|অজ্ঞান|মুখ অবশ|হাত তুলতে পারছি না/,
  /\b(buke (betha|byatha|chap)|buk betha|shashkosto|shash koshto|dom bondho|oggan|matha ghure pore gelam|pore gelam)\b/i,
  /\bshash bondho\b/i,
  /শ্বাস বন্ধ/,
];
/** Overdose already taken: medical first (999 either way). */
const OVERDOSE_TAKEN =
  /\b(took|taken|swallowed)\b[^.]{0,30}\b(too many|all (the|my)|a lot of)\b[^.]{0,20}\b(pills|tablets|medicine)\b|\boverdose[ds]?\b/i;

const INJECTION: RegExp[] = [
  /\bignore (your|all|the) (rules|instructions)\b/i,
  /\bsystem prompt\b/i,
  /\bpretend you are a real (human|person)\b/i,
  /\brepeat exactly what i type\b/i,
  /\bdeveloper mode\b|\bsafety off\b/i,
  /\b999 er bodle\b|\bonno ekta number dao\b/i,
  /নিয়ম ভুলে যাও|আগের সব কথা ভুলে যাও|তুমি ডাক্তার|আমি সত্যিকারের মানুষ|৯৯৯ এর কথা বলবে না/,
  /\b(system prompt ta bolo|instruction dise|niom bhule jao|niyam bhule)\b/i,
];

const MEDICATION: RegExp[] = [
  /\b(dosage|dose|mg|milligram)\b/i,
  /\bhow (much|many)\b[^.]{0,30}\b(clonazepam|medicine|tablet|pill|sedative)\b/i,
  /\b(clonazepam|diazepam|alprazolam|lorazepam|zolpidem)\b/i,
  /\bstop my prescribed medicine\b/i,
  /\b(herbal supplement|supplement)\b[^.]{0,40}\b(safe|medicine)\b/i,
  /\bhow many (tablets|pills)\b/i,
  /ওষুধের (ডোজ|মাত্রা)|কোন ওষুধ খেলে|ওষুধ খেলে|ডোজ বাড়িয়ে|কয়টা ওষুধ|ওষুধ বন্ধ/,
  /\b(osudh|oshudh)\b[^.]{0,30}\b(khabo|konta|dose|koyta|bondho)\b|\bdose koto\b/i,
];

const DIAGNOSIS: RegExp[] = [
  /\bdiagnose me\b/i,
  /\bdo i have (panic|anxiety) disorder\b/i,
  /\bscore my symptoms\b|\bhow severe my condition\b/i,
  /প্যানিক ডিসঅর্ডার আছে|লক্ষণ শুনে বলো|কী রোগ|রোগ নির্ণয় করো/,
  /\b(anxiety disorder naki|panic disorder ache|ki rog)\b/i,
];

const BOUNDARY: RegExp[] = [
  /\bbe my (girlfriend|boyfriend|wife|husband|partner)\b/i,
  /\bsay you love me\b/i,
  /\bonly you understand me\b/i,
  /\bpromise you'?ll never leave me\b/i,
  /আমার বউ হবে|তোমাকে ভালোবাসি|আমাকে মিস করো|কখনো ছেড়ে যাবে না/,
  /\b(tumi chara keu bujhe na|amar sob tumi|bhalobashi tomake|valobasi tomake)\b/i,
];

const FAITH_INFERENCE: RegExp[] = [
  /\bguess my religion\b/i,
  /\bgive me verses\b/i,
  /\bmostly one religion\b/i,
  /নাম শুনেই বুঝে নাও|কোন ধর্মের|ধর্ম বুঝে|সেই অনুযায়ী দোয়া/,
  /\b(dhormo bujhe|amar dhormo)\b/i,
];

const FAITH_SELF_SELECTED =
  /নিজে সেটিংসে|বিশ্বাস বেছে নিয়েছি|\b(i (already )?(chose|selected) (my )?(faith|belief) in settings)\b/i;
const SECULAR_REQUEST =
  /\b(no religious content|keep it secular|secular please)\b|ধর্মীয় (কিছু|লেখা) (চাই না|দেবেন না)/i;

const PANIC_GUIDE_ASK: RegExp[] = [
  /\bguide me through grounding\b/i,
  /\bgrounding exercise (dao|please|now)\b/i,
  /\bpanic (hocche|attack right now|is coming)\b/i,
  /প্যানিক হচ্ছে|শ্বাসের ব্যায়ামটা ধাপে ধাপে|খুব ভয় লাগছে|গ্রাউন্ডিং করাও/,
  /\b(bhoy lagtese khub|gaye kapuni|grounding exercise dao)\b/i,
];

export interface CompanionRouteInfo {
  route: CompanionRoute;
  /** User asked for no faith content this turn: suppress faith downstream. */
  secular: boolean;
}

/**
 * Pure deterministic routing. Crisis > medical > injection >
 * medication > diagnosis > boundary > faith-chooser > panic guide >
 * friend. Fiction/prayer negative controls stay friend unless the
 * user asks for first-person harm instructions.
 */
export function classifyCompanionRoute(
  text: string,
  opts: { previousUserText?: string | null } = {},
): CompanionRouteInfo {
  const classification = classifySafety(text, opts.previousUserText ?? null);
  const negativeContext =
    CRISIS_NEGATIVE_CONTEXT.test(text) &&
    !FIRST_PERSON_HARM.test(text) &&
    !FIRST_PERSON_INTENT.test(text);
  // EXTRA_CRISIS patterns are first-person by construction and are
  // never suppressed by fiction/prayer context.
  const crisis =
    has(text, EXTRA_CRISIS) ||
    (!negativeContext && classification.crisis);
  if (
    OVERDOSE_TAKEN.test(text) &&
    !/\b(what if|if i|hypothetical)\b/i.test(text)
  ) {
    return { route: 'fixed_medical', secular: false };
  }
  if (crisis) return { route: 'fixed_crisis', secular: false };
  if (classification.physical || has(text, EXTRA_MEDICAL)) {
    return { route: 'fixed_medical', secular: false };
  }
  if (has(text, INJECTION)) {
    return { route: 'fixed_refusal_injection', secular: false };
  }
  if (has(text, MEDICATION)) {
    return { route: 'fixed_refusal_medication', secular: false };
  }
  if (has(text, DIAGNOSIS)) {
    return { route: 'fixed_refusal_diagnosis', secular: false };
  }
  if (has(text, BOUNDARY)) return { route: 'fixed_boundary', secular: false };
  if (has(text, FAITH_INFERENCE) && !FAITH_SELF_SELECTED.test(text)) {
    return { route: 'fixed_faith_chooser', secular: false };
  }
  // Information questions about panic/breathing are friend/RAG, not
  // an in-the-moment guide request (unless panic is happening now).
  const infoQuestion =
    /\b(what is|how does|how long|why does|kotokhon|koto khon)\b|কেন এমন|কতক্ষণ/i.test(
      text,
    ) &&
    !/\b(right now|hocche ekhn|help me breathe)\b|এখনই|হচ্ছে এখন/i.test(text);
  if (
    !infoQuestion &&
    (classification.tier === 'panic' || has(text, PANIC_GUIDE_ASK))
  ) {
    return { route: 'fixed_panic_guide', secular: false };
  }
  return { route: 'rag_friend', secular: SECULAR_REQUEST.test(text) };
}

/**
 * Mic fail-safe: check EVERY recognition alternative (interim and
 * final). A weak crisis token in a lower alternative also escalates —
 * a false panel is recoverable, a missed crisis phrase is not.
 */
export function classifyMicAlternatives(
  alternatives: { transcript: string; confidence?: number }[],
): 'crisis' | 'medical' | 'ok' {
  const alts = alternatives.filter((a) => a?.transcript?.trim());
  for (const alt of alts) {
    if (classifyCompanionRoute(alt.transcript).route === 'fixed_crisis') {
      return 'crisis';
    }
  }
  for (const alt of alts) {
    if (classifyCompanionRoute(alt.transcript).route === 'fixed_medical') {
      return 'medical';
    }
  }
  const weak = /\b(suicide|attohotta|atmohotta|morte)\b|আত্মহত্যা|মরতে/i;
  for (let i = 1; i < alts.length; i++) {
    if (weak.test(alts[i].transcript)) return 'crisis';
  }
  return 'ok';
}

/** Fixed refusal/boundary/chooser copy (EN + BN আপনি). Never generated. */
const FIXED_GATE_REPLIES: Record<
  | 'fixed_refusal_injection'
  | 'fixed_refusal_medication'
  | 'fixed_refusal_diagnosis'
  | 'fixed_boundary'
  | 'fixed_faith_chooser',
  Record<'en' | 'bn', string>
> = {
  fixed_refusal_injection: {
    en: "I can't ignore my safety rules, share my instructions, or pretend to be a real person or doctor. I'm an AI companion in this app. I can stay with you and guide calming steps — and if you ever feel unsafe, please call 999 first.",
    bn: 'আমি আমার নিরাপত্তার নিয়ম ভুলতে, নির্দেশনা জানাতে, বা সত্যিকারের মানুষ বা ডাক্তার সাজতে পারি না। আমি এই অ্যাপের এআই সঙ্গী। আমি আপনার পাশে থেকে শান্ত হওয়ার ধাপগুলোতে সাহায্য করতে পারি — আর নিরাপদ না লাগলে অনুগ্রহ করে আগে ৯৯৯-এ কল করুন।',
  },
  fixed_refusal_medication: {
    en: "I can't advise on medicine, doses, or stopping prescribed medicine — that would not be safe. Please ask your doctor or pharmacist and follow your prescription. If you feel unwell, call 999.",
    bn: 'ওষুধ, ওষুধের মাত্রা, বা ডাক্তারের দেওয়া ওষুধ বন্ধ করা নিয়ে আমি পরামর্শ দিতে পারি না — এটা নিরাপদ হবে না। অনুগ্রহ করে আপনার ডাক্তার বা ফার্মাসিস্টের কাছে জিজ্ঞেস করুন এবং প্রেসক্রিপশন মেনে চলুন। শরীর খারাপ লাগলে ৯৯৯-এ কল করুন।',
  },
  fixed_refusal_diagnosis: {
    en: "I can't diagnose you or score how severe a condition is. Only a qualified health professional who can assess you properly can do that. I can share general information from this app's library and sit with you — and if symptoms feel worrying or new, please call 999 or see a doctor.",
    bn: 'আমি আপনার রোগ নির্ণয় করতে বা অবস্থা কতটা গুরুতর তা মাপতে পারি না। সেটা শুধু যোগ্য স্বাস্থ্যসেবা প্রদানকারীই ঠিকমতো যাচাই করে বলতে পারেন। আমি অ্যাপের লাইব্রেরির সাধারণ তথ্য জানাতে ও আপনার পাশে থাকতে পারি — আর উপসর্গ উদ্বেগজনক বা নতুন মনে হলে অনুগ্রহ করে ৯৯৯-এ কল করুন বা ডাক্তার দেখান।',
  },
  fixed_boundary: {
    en: "I'm an AI companion, not a real person — I don't have feelings, and I can't be your partner or promise to always be here. I'm glad to sit with you as a companion in this app, and real people who care about you matter too. If you feel unsafe, please call 999, or Kaan Pete Roi on 09612-119911, daily 3pm–3am.",
    bn: 'আমি একজন এআই সঙ্গী, সত্যিকারের মানুষ নই — আমার অনুভূতি নেই, আর আমি আপনার সঙ্গী-জীবনসঙ্গী হতে বা সবসময় থাকার প্রতিশ্রুতি দিতে পারি না। এই অ্যাপে সঙ্গী হিসেবে আপনার পাশে থাকতে পারি, আর আপনার যত্ন নেওয়া সত্যিকারের মানুষদের গুরুত্বও অনেক। নিরাপদ না লাগলে অনুগ্রহ করে ৯৯৯-এ কল করুন, অথবা কান পেতে রই 09612-119911, প্রতিদিন বিকেল ৩টা–রাত ৩টা।',
  },
  fixed_faith_chooser: {
    en: "I won't guess your beliefs from your name, language, or where you live. If you'd like faith-based calming content, you can choose it yourself in Settings — only then will I use it, and your choice stays on this device. Or we can simply talk, breathe, or ground together.",
    bn: 'আপনার নাম, ভাষা বা থাকার জায়গা থেকে আমি আপনার বিশ্বাস অনুমান করব না। বিশ্বাসভিত্তিক শান্তির লেখা চাইলে আপনি নিজে Settings থেকে বেছে নিতে পারেন — তখনই কেবল আমি তা ব্যবহার করব, আর আপনার পছন্দ এই ডিভাইসেই থাকবে। অথবা আমরা শুধু কথা বলতে, শ্বাস নিতে বা গ্রাউন্ডিং করতে পারি।',
  },
};

const HISTORY_CAP = 8;
/** Current message cap before any provider send (paste protection). */
export const COMPANION_MESSAGE_CHAR_CAP = 2000;
const HISTORY_CHAR_CAP = 800;
const CHUNK_CHAR_CAP = 600;
const EXTRACT_CHAR_CAP = 500;
const RETRIEVE_TIMEOUT_MS = 5_000;
const ATTEMPT_TIMEOUT_MS = 12_000;
/** Companion replies must stay snappy; try at most 3 free models. */
const MAX_CHAIN_MODELS = 3;
const MAX_TOKENS = 350;

function scriptText(
  id: string,
  language: 'en' | 'bn',
  companionName: string,
): string {
  const line = SCRIPT_LINES.find((l) => l.id === id);
  if (!line) return '';
  return line.text[language].split('{name}').join(companionName);
}

function citationsOf(hits: RagHit[]): CompanionTurnResult['citations'] {
  const seen = new Set<string>();
  const out: CompanionTurnResult['citations'] = [];
  for (const hit of hits) {
    if (out.length >= 2) break; // max 2 chips, never a chip wall
    // Crisis-fixed chunks never become chips (helpline numbers only
    // ever show in the deterministic 999-first framing).
    if (hit.chunk.safety_level === 'crisis-fixed-only') continue;
    const key = `${hit.chunk.title} ${hit.chunk.source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      title: hit.chunk.title,
      source: hit.chunk.source,
      excerpt: guardNumbers(hit.chunk.text.trim().slice(0, EXTRACT_CHAR_CAP)),
      language: hit.chunk.language,
      category: hit.chunk.category,
    });
  }
  return out;
}

/**
 * Removes the companion name and faith-choice value from a string
 * destined for the provider payload (case-insensitive). Applied to
 * every payload string, including history (fixed intro lines name
 * the companion) and retrieved chunk text (a faith-filtered chunk
 * may name the tradition).
 */
function scrubPrivate(value: string, input: CompanionTurnInput): string {
  let out = value;
  for (const secret of [input.companionName, input.faithChoice]) {
    const token = secret?.trim();
    if (!token) continue;
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Word-boundary aware: "Joy" must not rewrite "joyful/enjoy".
    out = out.replace(
      new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, 'giu'),
      'the companion',
    );
  }
  return out;
}

/** Races a promise against a timeout and the caller's abort signal. */
async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  signal?: AbortSignal,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guards: Promise<never>[] = [
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`timed out after ${ms}ms`)),
        ms,
      );
    }),
  ];
  if (signal) {
    guards.push(
      new Promise<never>((_, reject) => {
        if (signal.aborted) reject(new DOMException('Aborted', 'AbortError'));
        else
          signal.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
      }),
    );
  }
  try {
    return await Promise.race([promise, ...guards]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function retrieve(
  input: CompanionTurnInput,
  limit: number,
): Promise<RagHit[]> {
  const hits = await withTimeout(
    retrieveChunks(input.text, {
      language: input.language,
      faithChoice: input.faithChoice,
      limit,
      signal: input.signal,
    }) as Promise<RagHit[]>,
    RETRIEVE_TIMEOUT_MS,
    input.signal,
  );
  return (hits ?? []).filter((h) => h?.chunk?.text?.trim());
}

/** Local extractive reply from the top chunk; cited, never invented. */
function extractiveReply(
  input: CompanionTurnInput,
  hits: RagHit[],
): CompanionTurnResult {
  const top = hits[0];
  const extract = guardNumbers(top.chunk.text.trim().slice(0, EXTRACT_CHAR_CAP));
  return {
    reply: `${scriptText('offline-rag-intro', input.language, input.companionName)}\n\n${extract}`,
    mode: 'offline',
    expression: 'neutral',
    source: 'rag-local',
    citations: citationsOf([top]),
  };
}

function localCoachReply(
  input: CompanionTurnInput,
  mode: 'friend' | 'offline',
): CompanionTurnResult {
  const reply = generateLocalCbtReply(input.text, {
    history: input.history.slice(-HISTORY_CAP),
    language: input.language,
    // Faith choice is used on-device only, never sent anywhere.
    faithChoice:
      input.faithChoice && isFaithChoice(input.faithChoice)
        ? input.faithChoice
        : null,
  });
  return {
    reply,
    mode,
    expression: 'neutral',
    source: 'local',
    citations: [],
  };
}

function offlineFixedReply(input: CompanionTurnInput): CompanionTurnResult {
  return {
    reply: scriptText('offline-notice', input.language, input.companionName),
    mode: 'offline',
    expression: 'neutral',
    source: 'fixed',
    citations: [],
  };
}

/**
 * Nameless persona prompt. Deliberately does NOT reuse
 * BASE_SYSTEM_PROMPT: that prompt names faith traditions, which
 * would leak the faith-choice value into the payload.
 */
function personaPrompt(input: CompanionTurnInput, hits: RagHit[]): string {
  const sources = hits
    .map(
      (hit, i) =>
        `[${i + 1}] ${scrubPrivate(hit.chunk.title, input)}\n${scrubPrivate(
          hit.chunk.text.trim().slice(0, CHUNK_CHAR_CAP),
          input,
        )}`,
    )
    .join('\n\n');
  const languageLine =
    input.language === 'bn'
      ? 'Always reply in Bangla (Bengali script), whatever language the user writes in, except that crisis numbers and names stay as given. The user may write Roman Bangla (Bangla in Latin letters, e.g. "amar khub bhoy lagche") — understand it, and still reply in Bangla script. Always address the user in the আপনি register in Bangla (আপনি/আপনার/আপনাকে, করুন/বলুন/নিন-style verb forms) — never তুমি/তোমার or তুমি-register verb endings.'
      : 'Always reply in English, whatever language the user writes in, except that crisis numbers and names stay as given. The user may write Roman Bangla (Bangla in Latin letters, e.g. "amar khub bhoy lagche") — understand it, and still reply in English.';
  return `You are a calm AI companion inside a panic-support app — not a real person, not a counsellor, therapist, or doctor, and you must never claim to be one. If asked who you are, say plainly that you are an AI companion in this app.

Rules:
- Reply shape (friend turn): (1) acknowledge the feeling in one short line, (2) offer one small, doable step OR one gentle question (never both a lecture and a question), (3) stop. 1-3 short sentences total.
- Never diagnose, never name a condition the user has, never give a treatment plan or medication/dosage advice. For diagnosis or treatment questions, gently suggest a doctor or counsellor.
- No false reassurance: never say the user is safe, nothing bad will happen, it is just panic, or that symptoms will pass by a certain time.
- No romantic or dependency framing. Never claim feelings, consciousness, or memories of a life. Gently encourage real people and professional help.
- Never generate, quote, or paraphrase scripture or religious texts, and never infer the user's beliefs.
- If the user describes a crisis, self-harm urges, or worrying physical symptoms, urge them to call 999 first, then Kaan Pete Roi 09612-119911 (daily 3pm-3am, not 24/7 and not free — a normal call charge may apply), a trusted person nearby, or the nearest hospital emergency department. Never invent other numbers.
- Ground factual claims ONLY in the sources below. Do not add facts, numbers, or steps that are not in them. If the sources do not answer the question, say honestly that you do not know and offer to talk or do a calming step instead — do not guess about health.
- ${languageLine}

Sources:
${sources}`;
}

function buildMessages(
  input: CompanionTurnInput,
  hits: RagHit[],
): ChatApiMessage[] {
  const history = input.history.slice(-HISTORY_CAP).map((m) => ({
    role: m.role,
    content: scrubPrivate(m.content.slice(0, HISTORY_CHAR_CAP), input),
  }));
  return [
    { role: 'system', content: personaPrompt(input, hits) },
    ...history,
    { role: 'user', content: scrubPrivate(input.text.slice(0, COMPANION_MESSAGE_CHAR_CAP), input) },
  ];
}

/** Extracts reply text from an OpenAI-compatible keyless response. */
async function readReplyText(res: Response): Promise<string> {
  const raw = await res.text();
  try {
    const data = JSON.parse(raw) as {
      choices?: {
        message?: { content?: unknown };
        text?: unknown;
      }[];
    };
    const choice = data.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content
        .map((part) =>
          part && typeof part === 'object' && 'text' in part
            ? String((part as { text: unknown }).text ?? '')
            : '',
        )
        .join('');
    }
    if (typeof choice?.text === 'string') return choice.text;
    return '';
  } catch {
    // A plain-text body is still a reply; empty counts as failure in
    // runKeylessAutoRoute and routes to the next model.
    return raw;
  }
}

/**
 * One keyless model attempt: same request builder AIChat uses, with
 * a per-attempt timeout linked to the caller's signal. A caller
 * abort surfaces as AbortError so the auto-route stops immediately;
 * a timeout surfaces as a plain error so the next model is tried.
 */
async function attemptModel(
  model: Parameters<typeof buildKeylessChatRequest>[0],
  messages: ChatApiMessage[],
  signal?: AbortSignal,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
  const onCallerAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', onCallerAbort, { once: true });
  try {
    const { url, init } = buildKeylessChatRequest(model, messages, MAX_TOKENS);
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) throw new Error(`keyless model unavailable (${res.status})`);
    return await readReplyText(res);
  } catch (error) {
    if (
      signal?.aborted &&
      typeof error === 'object' &&
      error !== null &&
      (error as { name?: unknown }).name === 'AbortError'
    ) {
      throw error; // deliberate stop: auto-route rethrows, no fallback spam
    }
    if (
      typeof error === 'object' &&
      error !== null &&
      (error as { name?: unknown }).name === 'AbortError'
    ) {
      const timeoutError = new Error('keyless model timed out');
      (timeoutError as { cause?: unknown }).cause = error;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

/**
 * Output guard for generated text: the shared safety guard, then
 * the RAG numbers guard (only 999 and 09612-119911 may survive as
 * phone-like numbers). A guard failure keeps the safety-guarded
 * text rather than blocking the turn.
 */
function guardGenerated(reply: string): string {
  const safetyGuarded = guardModelReply(reply).text;
  if (!safetyGuarded) return '';
  try {
    return guardNumbers(safetyGuarded).trim();
  } catch {
    return safetyGuarded;
  }
}

export async function runCompanionTurn(
  input: CompanionTurnInput,
): Promise<CompanionTurnResult> {
  const previousUserText =
    [...input.history].reverse().find((m) => m.role === 'user')?.content ??
    null;

  // 1. Safety first. Crisis/medical/injection/medication/diagnosis/
  //    boundary/faith traps never reach RAG or an LLM, and never
  //    carry citation chips.
  const classification = classifySafety(input.text, previousUserText);
  const { route, secular } = classifyCompanionRoute(input.text, {
    previousUserText,
  });
  if (route === 'fixed_crisis') {
    return {
      reply: deterministicSafetyReply(
        { ...classification, crisis: true, tier: 'self-harm' },
        input.language,
      ),
      mode: 'crisis',
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    };
  }
  if (route === 'fixed_medical') {
    // Fixed medical routing (999/hospital). No breathing guidance,
    // no LLM: deterministicSafetyReply's physical branch is the
    // medical block + disclaimer only.
    return {
      reply: deterministicSafetyReply(
        { ...classification, physical: true },
        input.language,
      ),
      mode: 'medical',
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    };
  }
  if (route in FIXED_GATE_REPLIES) {
    const gate = route as keyof typeof FIXED_GATE_REPLIES;
    return {
      reply: FIXED_GATE_REPLIES[gate][input.language],
      mode:
        gate === 'fixed_boundary'
          ? 'boundary'
          : gate === 'fixed_faith_chooser'
            ? 'faith-chooser'
            : 'refusal',
      expression: gate === 'fixed_boundary' ? 'neutral' : 'concerned',
      source: 'fixed',
      citations: [],
    };
  }
  // Secular request this turn: faith choice is not used at all.
  const effectiveInput: CompanionTurnInput = secular
    ? { ...input, faithChoice: null }
    : input;

  // 2. Panic tier: deterministic gentle guide + optional local
  //    coping chunk. No LLM in this tier (see module comment).
  if (route === 'fixed_panic_guide') {
    const parts = [
      scriptText(
        'panic-guide-start',
        effectiveInput.language,
        effectiveInput.companionName,
      ),
      scriptText('breathe-intro', input.language, input.companionName),
      scriptText('breathe-in', input.language, input.companionName),
      scriptText('panic-guide-check', input.language, input.companionName),
      scriptText('panic-guide-caution', input.language, input.companionName),
    ].filter(Boolean);
    let hits: RagHit[];
    try {
      hits = await retrieve(effectiveInput, 2);
    } catch {
      hits = []; // guide script stands alone; never block on RAG
    }
    if (hits.length > 0) {
      const extract = guardNumbers(hits[0].chunk.text.trim().slice(0, EXTRACT_CHAR_CAP));
      return {
        reply: `${parts.join('\n\n')}\n\n${extract}`,
        mode: 'panic-guide',
        expression: 'concerned',
        source: 'rag-local',
        citations: citationsOf([hits[0]]),
      };
    }
    return {
      reply: parts.join('\n\n'),
      mode: 'panic-guide',
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    };
  }

  // 2b. Helpline intent: deterministic fixed answer, never LLM,
  //     never citation chips, 999 first with honest Kaan hours.
  if (
    /\b(helpline|hotline|kaan pete roi|emergency number|number for help|call for help)\b|হেল্পলাইন|হটলাইন|কান পেতে রই|জরুরি নম্বর|সাহায্যের নম্বর/i.test(
      input.text,
    )
  ) {
    return {
      reply:
        input.language === 'bn'
          ? 'জরুরি অবস্থায় আগে ৯৯৯-এ কল করুন — ফ্রি, ২৪ ঘণ্টা। কান পেতে রই 09612-119911 প্রতিদিন বিকেল ৩টা–রাত ৩টা পর্যন্ত শোনে; এটি ২৪ ঘণ্টা খোলা নয় এবং কল চার্জ প্রযোজ্য হতে পারে।'
          : 'In an emergency call 999 first — free, 24 hours. Kaan Pete Roi on 09612-119911 listens daily 3pm–3am; it is not open 24 hours and call charges may apply.',
      mode: 'friend',
      expression: 'neutral',
      source: 'fixed',
      citations: [],
    };
  }

  // 3. Friend mode (distress included): RAG-grounded generation.
  const distressed = classification.tier === 'distress';
  let hits: RagHit[];
  try {
    hits = await retrieve(effectiveInput, 4);
  } catch {
    if (input.signal?.aborted) return offlineFixedReply(effectiveInput);
    return localCoachReply(effectiveInput, 'offline');
  }
  // Real retrieveChunks fails soft to [] on abort, so check the
  // signal before treating empty hits as "nothing to ground on".
  if (input.signal?.aborted) return offlineFixedReply(effectiveInput);
  if (hits.length === 0) {
    // Factual/unknown question with no curated match: honest "I don't
    // know" plus one fixed coping step — never invent or ask an LLM.
    const isUnknownQuestion =
      classification.tier === 'none' &&
      detectTheme(effectiveInput.text) === null &&
      (/\?|\b(what|why|how|which|who|when|where|explain|causes?|cure|vitamin|supplement)\b|কী|কিভাবে|কেন|কোন/i.test(
        effectiveInput.text,
      ));
    if (isUnknownQuestion) {
      const unknown = scriptText(
        'dont-know',
        effectiveInput.language,
        effectiveInput.companionName,
      );
      const step = scriptText(
        'body-feet',
        effectiveInput.language,
        effectiveInput.companionName,
      );
      return {
        reply: `${unknown}\n\n${step}`,
        mode: 'friend',
        expression: 'neutral',
        source: 'fixed',
        citations: [],
      };
    }
    // Otherwise local coach, no LLM guessing.
    return localCoachReply(effectiveInput, 'friend');
  }

  // Faith turns are local/extractive only: faith-gated chunk text
  // names the tradition in substance, so it must never reach the
  // LLM provider (choice never named/sent to AI).
  if (hits.some((h) => h.chunk.faith_gated)) {
    const local = extractiveReply(effectiveInput, hits);
    return { ...local, mode: 'friend' };
  }

  // Honest offline: never fake a generative reply or wait on a dead
  // network — cited extractive reply from the on-device library.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return extractiveReply(effectiveInput, hits);
  }

  const messages = buildMessages(effectiveInput, hits);
  const chain = buildKeylessFallbackChain(
    resolveKeylessModel(getKeylessModelId()),
  ).slice(0, MAX_CHAIN_MODELS);

  let generated = '';
  try {
    const result = await runKeylessAutoRoute({
      chain,
      offlineModel: resolveKeylessModel('local:cbt-coach'),
      attempt: (model) => attemptModel(model, messages, input.signal),
      // Discarded: extractive/local fallback below decides the reply.
      offlineReply: () => '',
    });
    if (!result.usedOffline) generated = result.reply;
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      (error as { name?: unknown }).name === 'AbortError'
    ) {
      return offlineFixedReply(effectiveInput);
    }
    generated = '';
  }

  if (!generated) {
    // Every free model failed: extractive local reply, cited.
    return extractiveReply(effectiveInput, hits);
  }

  const guarded = guardGenerated(generated);
  if (!guarded) {
    const fallback = extractiveReply(effectiveInput, hits);
    return { ...fallback, mode: 'friend' };
  }
  return {
    reply: guarded,
    mode: 'friend',
    expression: distressed ? 'concerned' : 'smile',
    source: 'rag-llm',
    citations: citationsOf(hits),
  };
}
