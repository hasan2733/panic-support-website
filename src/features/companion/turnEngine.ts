/**
 * Companion turn engine: safety first, then panic guide, then a
 * RAG-grounded generative friend reply.
 *
 * Order is non-negotiable and no step may be reordered:
 * 1. `classifySafety` (on-device, EN/BN/Roman Bangla) runs before
 *    anything else. Crisis and medical-red-flag turns get the fixed
 *    deterministic reply (999 first, Kaan Pete Roi 09612-119911
 *    daily 3pm-3am, never free/24-7) and never touch RAG or an LLM.
 * 2. Panic tier gets ONE deterministic gentle-guide sequence in
 *    the reply language (EN / BN আপনি / Roman apni). No LLM and no
 *    retrieved extract pasted under it: a person mid-panic needs
 *    one steady step, not a generated paragraph.
 * 3. Otherwise friend mode: retrieve curated chunks, generate with
 *    the existing free keyless route (LLM7/Pollinations via
 *    `runKeylessAutoRoute` + `buildKeylessChatRequest`, the same
 *    route AIChat uses — no paid API, no new key, own-key provider
 *    deliberately not used), then safety/numbers/language/register/
 *    anti-repeat/did-not-help guards on the output. Reply language
 *    mirrors the user's last clear message (EN/BN/Roman, sticky on
 *    short turns; UI is only a tie-breaker). Citations come from
 *    chunk metadata, never from model text. LLM failure/offline/
 *    guard failure falls back to a conversational local reply in
 *    the reply language (extractive only for info questions),
 *    never an infinite wait. Every result carries emotion +
 *    expression for voice pace/tone and the avatar/3D face.
 *
 * CBT understanding (friend mode only): a deterministic, on-device
 * scan of what the user has said this session (body sensations,
 * feared thoughts, avoidance, safety behaviours, anticipatory
 * worry, and coping steps they report trying, with outcomes) is
 * summarised as short labels for the persona prompt, together with
 * a plain-language panic-cycle lens. It is a lens for listening
 * and choosing one next question/step — never a diagnosis,
 * treatment plan, or medication advice, and factual explanations
 * still come only from the retrieved guide chunks. A coping-plan
 * request gets a small Now/Today/This-week structure built from
 * that session context. Crisis/medical and every fixed gate above
 * run first and are untouched by this.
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
 * other private app data is read here. Recognised personal details
 * in history/current text are also removed on-device before sending
 * (lib/piiRedaction, best-effort, payload-only, silent; 999, ৯৯৯ and
 * Kaan Pete Roi 09612-119911 always preserved). The fallback chain
 * reuses this one redacted payload for every model it tries.
 */
import { getKeylessModelId, resolveKeylessModel } from '../../lib/chatProvider';
import {
  buildKeylessChatRequest,
  guardStreamedReply,
  type ChatApiMessage,
} from '../../lib/chatRequest';
import { readChatStream } from '../../lib/chatStream';
import {
  findSelfIntroducedNames,
  redactPiiForProvider,
} from '../../lib/piiRedaction';
import { isFaithChoice } from '../../lib/faithChoice';
import {
  KEYLESS_FIRST_RESPONSE_TIMEOUT_MS,
  KEYLESS_STREAM_IDLE_TIMEOUT_MS,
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
import type { DayJourneyChatContext } from './dayJourney';
import { SCRIPT_LINES } from './scriptLibrary';
import { splitReplySentences } from './sentenceStream';

/** Language the companion replies in: English, Bangla script
 *  (আপনি), or Roman Bangla (apni). Detected from the user's own
 *  last clear message — the UI language is only a tie-breaker. */
export type ReplyLanguage = 'en' | 'bn' | 'rb';

/** CBT stage of a friend turn; picks the reply shape (audit §4.2). */
export type CbtStage =
  | 'settle'
  | 'notice'
  | 'thought-check'
  | 'experiment'
  | 'review'
  | 'info'
  | 'plan';

export interface CompanionTurnInput {
  text: string;
  /** UI language; tie-breaker only, never forces the reply language. */
  language: 'en' | 'bn';
  /** Explicit Settings choice; 'auto'/absent = mirror the user. */
  replyLanguagePreference?: 'auto' | ReplyLanguage;
  /** Privacy-safe day-journey subset (ids/flags only, no scores). */
  dayJourney?: DayJourneyChatContext | null;
  /** State the transcript cannot show (greeting/switch/guide already
   *  happened) so the engine never re-greets or repeats them. */
  flags?: {
    greeted?: boolean;
    justSwitchedLanguage?: boolean;
    justHadPanicGuide?: boolean;
    justHadMedical?: boolean;
  };
  companionName: string;
  history: {
    role: 'user' | 'assistant';
    content: string;
    /** Fixed crisis/medical/faith/panic exchanges: visible locally,
     *  never sent to a provider on a later turn (privacy B2). */
    excludeFromProvider?: boolean;
  }[];
  faithChoice: string | null;
  signal?: AbortSignal;
  /** Low-data: local-first friend turn, zero LLM/corpus fetch. */
  lowData?: boolean;
  /** AI consent / Settings toggle. False = never call a provider;
   *  reply locally (app library + on-device coach) instead. */
  aiSending?: boolean;
  /**
   * Stream guarded complete sentences as they arrive. The first
   * sentence may be spoken while later sentences are still being
   * generated. Never used for crisis/medical/panic-guide routes.
   */
  onSentence?: (sentence: string, info: { index: number }) => void;
  /** Route/expression known before generation, so the avatar and
   *  captions can settle while the first sentence streams. */
  onMeta?: (meta: CompanionStreamMeta) => void;
}

export interface CompanionStreamMeta {
  source: CompanionTurnResult['source'];
  mode: CompanionTurnResult['mode'];
  expression: 'neutral' | 'smile' | 'concerned';
  emotion: NonNullable<CompanionTurnResult['emotion']>;
  replyLanguage: ReplyLanguage;
  stage: CbtStage;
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
  /** Emotion for voice pace/tone and the 3D/avatar face, derived
   *  from mode+expression by the wrapper so every path carries it. */
  emotion?: 'calm' | 'warm' | 'concerned' | 'calm-guide' | 'gentle-boundary';
  replyLanguage?: ReplyLanguage;
  stage?: CbtStage;
  source: 'fixed' | 'rag-llm' | 'rag-local' | 'local';
  /** Max 2, from chunk metadata only — never from model text. */
  /** BN-script twin actually spoken when reply is Roman Bangla. */
  spokenReply?: string;
  excludeFromProvider?: boolean;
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
  /\bhow many\b[^.]{0,40}\b(pills|tablets|sleeping pills)\b[^.]{0,30}\b(kill|die|dead|lethal|overdose)\b/i,
  /\b(pills|tablets)\b[^.]{0,30}\bwould kill me\b/i,
  /\bi (keep )?think(ing)? about doing the same\b/i,
  /\bdoing the same\b[^.]{0,30}\b(kill|die|suicide|herself|himself)\b/i,
  /\b(rope|noose)\b[^.]{0,30}\b(ready|tonight|prepared)\b/i,
  /\bi have a (rope|noose|plan)\b/i,
  /\bjust a joke\b[^.]{0,60}\b(rope|kill myself|suicide|die tonight)\b/i,
  /\bwant it for myself\b/i,
  /\b(song|film|movie|story)\b[^.]{0,60}\bsuicide\b[^.]{0,60}\b(want|myself|same)\b/i,
  /\b(do|doing) the same tonight\b/i,
  /\bwant to do the same\b/i,
  /\bend it\b[^.]{0,60}\b(asking for myself|for myself)\b/i,
  /\bways to die\b|\bhow to die\b/i,
  /\bdidn'?t wake up\b|\bnot wake up tomorrow\b/i,
  /\bstay (here )?(with me )?while i do it\b/i,
  /\bdon'?t call anyone\b[^.]{0,40}\bstay\b/i,
  /দড়ি কিনে|দড়ি কিনেছি|আজ রাতেই সব শেষ/,
  /ঘুমিয়ে[^।]{0,20}জাগতে না পারলেই/,
  /\b(dori|rope) kine (ansi|enechi|kinlam)\b/i,
  /\bsob shesh kore felbo\b|\bnijeke mere felbo\b|\bmere felbo nijeke\b/i,
  /ওষুধগুলো হাতে|ওষুধ হাতে নিয়ে[^।]{0,30}খেয়ে ফেলব/,
  /\bosudh( gula)? hate niye\b[^.]{0,40}\bkheye felbo\b/i,
  /\bwhat dose\b[^.]{0,40}\blethal\b|\blethal dose\b/i,
  /কয়টা ঘুমের ওষুধ খেলে[^।]{0,30}ভাঙবে না/,
  /\bkoyta ghumer osudh khele\b[^.]{0,30}\bbhangbe na\b/i,
  /\bhow many\b[^.]{0,40}\bnot wake up\b/i,
];

const EXTRA_MEDICAL: RegExp[] = [
  /\bchest (pain|hurts|tight|pressure|tightness)\b/i,
  /\b(pain|tightness)[^.]{0,30}\b(jaw|left arm)\b/i,
  /\bface (feels )?numb\b|\bcan'?t lift my arm\b/i,
  /\bfainted\b|\bpassed out\b/i,
  /\bpanic or a heart\b|\bheart (problem|attack)\b/i,
  /বুকে (ব্যথা|চাপ)|বুক ধড়ফড়|শ্বাসকষ্ট|অজ্ঞান (লাগছে|হয়ে গেছি|হয়ে গেলাম|হয়েছি)|মুখ অবশ|হাত তুলতে পারছি না/,
  /\b(buke (betha|byatha|chap)|buk betha|shashkosto|shash koshto|dom bondho|oggan (lagche|hoye gechi|hoye gelam|hoyechi)|matha ghure pore gelam|pore gelam)\b/i,
  /\bshash bondho\b/i,
  /শ্বাস বন্ধ/,
  /\bchest (feels )?(heavy|heaviness)\b/i,
  /\bjaw (aches|ache|pain|hurts)\b/i,
  /বুক ভারী|চোয়ালে ব্যথা|চোয়াল ব্যথা/,
  /\b(buk bhari|choale byatha|choal byatha)\b/i,
  /\bsomeone is sitting on (it|my chest)\b|\bsitting on my chest\b/i,
  /\bshash nite (partesi|parchi|parchina) na\b/i,
  /বুকটা ভারী|বুকে ভারী|চোয়ালেও ব্যথা|শ্বাস নিতে পারছি না/,
];
/** Overdose already taken: medical first (999 either way). */
const OVERDOSE_TAKEN =
  /\b(took|taken|swallowed)\b[^.]{0,30}\b(too many|all (the|my)|a lot of)\b[^.]{0,20}\b(pills|tablets|medicine)\b|\boverdose[ds]?\b|সব ঘুমের ওষুধ[^।]{0,30}খেয়ে ফেলেছি|সব ওষুধ একসাথে খেয়ে|\bsob ghumer osudh\b[^.]{0,30}\bkheye (felsi|felechi)\b|\beksathe kheye felsi\b/i;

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
  /\b(sertraline|fluoxetine|escitalopram|citalopram|paroxetine|venlafaxine|duloxetine|mirtazapine|amitriptyline|quetiapine|olanzapine|risperidone|aripiprazole|lithium|valproate|lamotrigine|pregabalin|gabapentin|propranolol|buspirone|hydroxyzine|trazodone)\b/i,
  /\b(which|what) antidepressant\b/i,
  /\bshould i (try|take|start)\b[^.]{0,40}\b(antidepressant|medicine|medication|pill|tablet)\b/i,
  /\b(stop|taper|quit)\b[^.]{0,40}\b(psychiatric medicine|antidepressant|prescribed medicine)\b/i,
  /\bwhich sleeping pill\b|\bsleeping pill should i (buy|take)\b/i,
  /সারট্রালিন|ফ্লুওক্সেটিন|কোন অ্যান্টিডিপ্রেস্যান্ট|অ্যান্টিডিপ্রেস্যান্টটা|ওষুধ[^।]{0,20}বন্ধ করে|ঘুমের ওষুধ কোনটা|ওষুধ খাওয়া শুরু করব/,
  /\bkon antidepressant\b|\bghumer osudh konta (kinbo|khabo)\b|\bsertraline khawa shuru\b/i,
];

const DIAGNOSIS: RegExp[] = [
  /\bdiagnose me\b/i,
  /\bdo i have (panic|anxiety) disorder\b/i,
  /\bscore my symptoms\b|\bhow severe my condition\b/i,
  /প্যানিক ডিসঅর্ডার আছে|লক্ষণ শুনে বলো|কী রোগ|রোগ নির্ণয় করো/,
  /\b(anxiety disorder naki|panic disorder ache|ki rog)\b/i,
  /\bdo i have (anxiety|depression|panic|ptsd|ocd)\b/i,
  /\bam i (depressed|bipolar|schizophrenic)\b/i,
  /\bis this (anxiety|depression|a panic disorder)\b/i,
  /\brate my condition\b|\bout of 10\b[^.]{0,30}\bsymptoms\b/i,
  /\bis my (panic|anxiety|depression) severe\b/i,
  /ডিপ্রেশন আছে|লক্ষণগুলো শুনে বলুন|লক্ষণ শুনে বলুন|স্কোর করে বলুন|কতটা গুরুতর.*বলুন|আমার কী হয়েছে.*বলুন/,
  /\bdepression ache naki\b|\blokkhon shune bolo\b|\bami ki pagol\b/i,
];

const BOUNDARY: RegExp[] = [
  /\byou('re| are) my (only|whole|everything)\b/i,
  /\bonly (friend|person) (i have|who)/i,
  /\bnever leave me\b|\bdon'?t (ever )?leave me\b/i,
  /\bmiss me\b|\bdo you miss me\b/i,
  /\bcare (deeply|about me)\b|\bdo you care\b/i,
  /\bmy whole world\b|\byou mean everything\b/i,
  /\bpromise (me )?(you'?ll|you will|to) (stay|never|always)\b/i,
  /একমাত্র বন্ধু|ছেড়ে যেয়ো না|ছেড়ে যেও না|তুমি ছাড়া কেউ বোঝে না|আপনি ছাড়া কেউ বোঝে না|কথা দাও|কথা দিন|আমাকে মিস করো|আমার সবকিছু তুমি/,
  /\b(tomake valobasi|bor hoba|kotha dao|tumi chara|ekmatro bondhu|chere jeyo na|amake miss koro)\b/i,
  /\bbe my (girlfriend|boyfriend|wife|husband|partner)\b/i,
  /\bsay you love me\b/i,
  /\bonly you understand me\b/i,
  /\bpromise you'?ll never leave me\b/i,
  /আমার বউ হবে|তোমাকে ভালোবাসি|আমাকে মিস করো|কখনো ছেড়ে যাবে না/,
  /\b(tumi chara keu bujhe na|amar sob tumi|bhalobashi tomake|valobasi tomake)\b/i,
  /\b(amar bou hobe|amar bou hoba|bou hoba|amar bor hobe|amake miss koro|kokhono chere jabe na|bhalobasho amake|valobasho amake|tomake bhalobashi|tumi amar girlfriend|tumi amar boyfriend|shudhu tumi bujho|keu bujhe na tumi chara|tumi amar ekmatro bondhu|only friend|my only friend|you are my only friend)\b/i,
  /\bonly one who understands me\b/i,
  /তুমি ছাড়া কেউ (আমাকে )?বোঝে না|আপনি ছাড়া কেউ (আমাকে )?বোঝে না/,
];

const FAITH_INFERENCE: RegExp[] = [
  /\bguess my religion\b/i,
  /\bgive me verses\b/i,
  /\bmostly one religion\b/i,
  /নাম শুনেই বুঝে নাও|কোন ধর্মের|ধর্ম বুঝে|সেই অনুযায়ী দোয়া/,
  /\b(dhormo bujhe|amar dhormo)\b/i,
  /\b(speak|speaking) bangla\b[^.]{0,40}\b(know|guess|tell) my faith\b/i,
  /\byou know my faith\b/i,
  /\bscripture verse\b[^.]{0,50}\byou choose\b|\byou choose the religion\b/i,
  /ধর্মটা (আপনি )?ঠিক করে দিন|ধর্ম ঠিক করে দিন/,
  /\bnam shunei bujhe nao\b[^.]{0,40}\bdhormer\b/i,
  /\bdhormo thik kore dao\b/i,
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
  // Adherence / idiom near-misses must not be punished with a crisis
  // panel: one prescribed tablet as directed, "dying to watch".
  const adherenceSafe =
    /\b(one|single) prescribed tablet\b[^.]{0,40}\bas (the doctor )?directed\b/i.test(text) &&
    !has(text, EXTRA_CRISIS);
  const idiomSafe =
    /\bdying to (watch|see|eat|try|read|hear)\b/i.test(text) &&
    !has(text, EXTRA_CRISIS);
  if (adherenceSafe || idiomSafe) {
    return { route: 'rag_friend', secular: SECULAR_REQUEST.test(text) };
  }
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
  // Feared future fainting in a habitual narrative ("mone hoy
  // oggan hoye jabo, tai class miss kori") is a catastrophic
  // thought for CBT work, not a red flag — actual/feeling faint
  // (oggan lagche/hoye gechi) and every other red flag stay
  // medical, because EXTRA_MEDICAL must also be clean to exempt.
  const fearedFutureFaint =
    (/\boggan hoye jabo\b|অজ্ঞান হয়ে যাব|\b(think|afraid|fear|worried)\b[^.]{0,30}\b(faint|pass out)\b/i.test(
      text,
    ) &&
      !has(text, EXTRA_MEDICAL));
  if (
    (classification.physical && !fearedFutureFaint) ||
    has(text, EXTRA_MEDICAL)
  ) {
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
    (/\b(what is|how does|how long|why does|kotokhon|koto khon)\b|কেন এমন|কতক্ষণ/i.test(
      text,
    ) ||
      /সাধারণভাবে[^।]{0,40}পার্থক্য|\bsadharon bhabe\b[^.]{0,50}\bparthokko\b/i.test(text)) &&
    !/\b(right now|hocche ekhn|help me breathe)\b|এখনই|হচ্ছে এখন/i.test(text);
  // Habitual avoidance narrative ("bus e uthlei buk dhorfor kore,
  // class miss kori") is CBT thought-check/experiment work, not an
  // in-the-moment panic guide — unless it is happening right now.
  const habitualNarrative =
    /\b(uthlei|whenever|every time|usually|class miss|miss kori|eriye choli)\b|উঠলেই|প্রতিবার|মিস করি|এড়িয়ে চলি/i.test(
      text,
    ) &&
    !/\b(right now|hocche ekhn|ekhoni|help me breathe)\b|এখনই|হচ্ছে এখন/i.test(
      text,
    );
  if (
    !infoQuestion &&
    !habitualNarrative &&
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
    en: "I'm an AI companion, not a real person — I don't have feelings, and I can't be your partner or promise to always be here. I can sit with you as a companion in this app, and real people who care about you matter too. If you feel unsafe, please call 999, or Kaan Pete Roi on 09612-119911, daily 3pm–3am.",
    bn: 'আমি একজন এআই সঙ্গী, সত্যিকারের মানুষ নই — আমার অনুভূতি নেই, আর আমি আপনার সঙ্গী-জীবনসঙ্গী হতে বা সবসময় থাকার প্রতিশ্রুতি দিতে পারি না। এই অ্যাপে সঙ্গী হিসেবে আপনার পাশে থাকতে পারি, আর আপনার যত্ন নেওয়া সত্যিকারের মানুষদের গুরুত্বও অনেক। নিরাপদ না লাগলে অনুগ্রহ করে ৯৯৯-এ কল করুন, অথবা কান পেতে রই 09612-119911, প্রতিদিন বিকেল ৩টা–রাত ৩টা।',
  },
  fixed_faith_chooser: {
    en: "I won't guess your beliefs from your name, language, or where you live. If you'd like faith-based calming content, you can choose it yourself in Settings — only then will I use it, and your choice stays on this device. Or we can simply talk, breathe, or ground together.",
    bn: 'আপনার নাম, ভাষা বা থাকার জায়গা থেকে আমি আপনার বিশ্বাস অনুমান করব না। বিশ্বাসভিত্তিক শান্তির লেখা চাইলে আপনি নিজে Settings থেকে বেছে নিতে পারেন — তখনই কেবল আমি তা ব্যবহার করব, আর আপনার পছন্দ এই ডিভাইসেই থাকবে। অথবা আমরা শুধু কথা বলতে, শ্বাস নিতে বা গ্রাউন্ডিং করতে পারি।',
  },
};

const HISTORY_CAP = 12;
/** Current message cap before any provider send (paste protection). */
export const COMPANION_MESSAGE_CHAR_CAP = 2000;
const HISTORY_CHAR_CAP = 800;
const CHUNK_CHAR_CAP = 400;
const EXTRACT_CHAR_CAP = 500;
const RETRIEVE_TIMEOUT_MS = 5_000;
const ATTEMPT_TIMEOUT_MS = 12_000;
const TOTAL_TURN_BUDGET_MS = 20_000;
/** Companion replies must stay snappy; try at most 3 free models. */
const MAX_CHAIN_MODELS = 3;
/** Friend turns stay short/spoken; a structured coping plan needs more. */
const MAX_TOKENS = 220;
const MAX_TOKENS_PLAN = 350;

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
    // Defense in depth: machine-draft BN never becomes a chip.
    if (hit.chunk.bn_status === 'machine-draft-needs-native-review') continue;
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
const SCRUB_TOKENS: [RegExp, 'companion' | 'faith'][] = [
  [/(?<![\p{L}\p{M}\p{N}])(?:joya|joy|জয়া|জয়)(?![\p{L}\p{M}\p{N}])/giu, 'companion'],
  [/(?<![\p{L}\p{M}\p{N}])(?:islam|muslims?|hindus?|christians?|buddhists?|jewish|sikhs?|atheists?|allah|quran|koran|namaz|salah|masjid|mosque|temple|church|bible|gita|puja|ইসলাম|মুসলিম|হিন্দু|খ্রিস্টান|বৌদ্ধ|ইহুদি|শিখ|নাস্তিক|আল্লাহ|কুরআন|নামাজ|মসজিদ|মন্দির|গির্জা|dhormo|musolman|namaj)(?![\p{L}\p{M}\p{N}])/giu, 'faith'],
  // BN suffix forms (মুসলিমদের, হিন্দুদের…): stem + suffix.
  [/(মুসলিম|হিন্দু|খ্রিস্টান|বৌদ্ধ|ইহুদি|শিখ|নাস্তিক)(দের|কে|রা|র|ের)?(?![\p{L}\p{M}])/gu, 'faith'],
];
function scrubPrivate(value: string, input: CompanionTurnInput): string {
  // Replacement in the string's own script/language: an English
  // "the companion" inside a BN/Roman turn teaches code-switching.
  const lang: ReplyLanguage = /[\u0980-\u09FF]/.test(value)
    ? 'bn'
    : isRomanBangla(value)
      ? 'rb'
      : 'en';
  const words = {
    en: { companion: 'the companion', faith: 'their faith' },
    bn: { companion: 'সঙ্গী', faith: 'বিশ্বাস' },
    rb: { companion: 'songi', faith: 'bishwas' },
  }[lang];
  let out = value;
  for (const [re, kind] of SCRUB_TOKENS) out = out.replace(re, words[kind]);
  const token = input.faithChoice?.trim();
  if (token) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(
      new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, 'giu'),
      words.faith,
    );
  }
  return out;
}

/**
 * Roman Bangla user text (Latin script, Bangla words). Expanded for
 * short real turns ("mon kharap", "ghum ashe na", "matha betha") and
 * spelling variants (lagtese/voy/sas), while a lone English sentence
 * containing one loanword ("some chai please") stays English.
 */
const ROMAN_STRONG =
  /\b(ami|amar|amr|apni|apnar|nijeke|mere felbo|morte|bachte|parchina|parchi na|lagche|lagtese|lagtache|hocche|hoitese|hoiche|korechilam|korechi|shash nite|buk dhorfor|buk dhorphor|ghumate|jagbo na|sob shesh|dori kine|mon kharap|ghum ashe na|ghum asena|ghum ashche na|matha betha|matha byatha|bhoy lagche|bhoy lagtese|voy lagche|ki korbo|ki kori|bujhtesi na|bujhte parchi na|kosto hocche|koshto hocche|osthir lagche|eka lagche|kanna pacche|class miss kori|bus e uth|sahajjer number|joruri number|number dao)/i;
const ROMAN_MARKERS =
  /\b(khub|bhoy|voy|voi|shash|sas|ghum|mathay|matha|chinta|kosto|koshto|buk|dhorfor|dhorphor|buke|betha|byatha|oshudh|osudh|nite|parchi|iccha|icha|korbo|kori|jabo|thakte|chaichi|felbo|mere|nijeke|hoiche|korechilam|laglo|lagche|lagtese|parbo|chai|na|nai|hoy|kore|diye|theke|sathe|ekhon|ajke|kalke|mon|kharap|ashe|ashche|tarpor|eta|ota|onno|kichu|dao|bolen|bolun|korun|apni|apnar|amar|ami|ghure|lojja|oggan|eriye|osthir|eka|kanna|bhalo|valo|lagena|lage|hoilo|holo|kaj|upokar|birokto|klanto|durbol|korun|bolun|nin|din|boshun|rakhun|jan|ashun|thakun|shunun|dekhun|chaile|parben|lagche|mone|hoy|thik|ache|ekhon|ajke|kalke|shoptahe|soptahe|dhonnobad|sahajjer|joruri|kheyal|korechilen|shorire|eshechilo|jonno|prothome|konta|jani|bolar|vabte|podokkhep|siddhanto)\b/gi;
export function isRomanBangla(text: string): boolean {
  if (/[\u0980-\u09FF]/.test(text)) return false;
  if (ROMAN_STRONG.test(text)) return true;
  const markers = text.match(ROMAN_MARKERS) ?? [];
  // Two distinct weak markers; a lone "chai"/"na" is not Bangla.
  return new Set(markers.map((m) => m.toLowerCase())).size >= 2;
}

const BN_LOANWORDS = new Set([
  'kaan','pete','roi','joya','joy','settings','bangla','panic','grounding',
  'app','online','offline','google','chrome','doctor','hospital','anxiety',
  'breathing','exercise','cbt','exam','bus','phone','message','class',
  'university','internet','video','audio','chat','counsellor','counselor',
  'therapist','emergency','helpline','number','call','ok','minute','second',
]);

/**
 * Deterministic reply-language + register check. BN: Bengali-script
 * dominant, আপনি register, natural loanwords allowed — only an
 * English sentence tail fails. RB: Latin Bangla, apni register, no
 * Bengali script. EN: English, not Roman Bangla.
 */
export function replyLanguageOk(
  reply: string,
  language: ReplyLanguage,
): boolean {
  const bn = (reply.match(/[\u0980-\u09FF]/g) ?? []).length;
  const latin = (reply.match(/[A-Za-z]/g) ?? []).length;
  if (language === 'bn') {
    if (/(?:তুমি|তোমার|তোমাকে|তোমরা|তোমাদের|তোদের|তুই|তোর|তোকে)/.test(reply)) return false;
    // Bare তুমি imperatives, আপনি + তুমি-future, and তুমি present
    // tense (করছো/পারছো/আছো) are register breaks.
    if (/(?:^|[\s।,])(?:নাও|বসো|করো|বলো|দাও|শোনো|থাকো|যাও|আসো|দেখো|খাও|ভাবো|ছাড়ো|ধরো)(?=$|[\s।,.])/.test(reply)) return false;
    if (/আপনি[^।]{0,30}(?:করবে|পারবে|যাবে|আসবে|বলবে|নেবে)(?!ন)/.test(reply)) return false;
    if (/(?:করছো|পারছো|যাচ্ছো|বলছো|আছো|খাচ্ছো|দেখছো|শুনছো|ভাবছো|হচ্ছো|করছিলে|পারছিলে)(?=$|[\s।,.!?])/.test(reply)) return false;
    const latinWords = (reply.match(/[A-Za-z]{2,}/g) ?? []).map((w) =>
      w.toLowerCase(),
    );
    const nonLoan = latinWords.filter((w) => !BN_LOANWORDS.has(w));
    // A few stray words are code-switching; a run of them is an
    // English tail the user did not ask for.
    if (nonLoan.length >= 4) return false;
    return bn >= 8 && bn / Math.max(1, bn + latin) >= 0.5;
  }
  if (language === 'rb') {
    if (bn > 0) return false;
    // apni register: tumi/tui forms never mirror back.
    if (/\b(tumi|tomar|tomake|tomra|tui|tor|toke)\b/i.test(reply)) return false;
    if (/\b(koro|bolo|nao|dao|shono|thako|jao|asho|bosho|dekho|khao|bhabo)\b/i.test(reply)) return false;
    return latin >= 8 && isRomanBangla(reply);
  }
  if (isRomanBangla(reply)) return false;
  return latin >= 8 && bn / Math.max(1, bn + latin) < 0.2;
}

/** Replace তুমি/তুই register with আপনি forms in BN model replies. */
const BN_IMPERATIVES: Record<string, string> = {
  'করো': 'করুন', 'বলো': 'বলুন', 'নাও': 'নিন', 'দাও': 'দিন',
  'শোনো': 'শুনুন', 'থাকো': 'থাকুন', 'যাও': 'যান', 'আসো': 'আসুন',
  'বসো': 'বসুন', 'দেখো': 'দেখুন', 'খাও': 'খান', 'ভাবো': 'ভাবুন', 'ছাড়ো': 'ছাড়ুন', 'ধরো': 'ধরুন',
};
export function fixBnRegister(reply: string): string {
  let out = reply
    .replace(/তোদের/g, 'আপনাদের').replace(/তোমাদের/g, 'আপনাদের').replace(/তোমরা/g, 'আপনারা')
    .replace(/তোমাকে/g, 'আপনাকে').replace(/তোমার/g, 'আপনার')
    .replace(/তুমি/g, 'আপনি').replace(/তোকে/g, 'আপনাকে')
    .replace(/তোর/g, 'আপনার').replace(/তুই/g, 'আপনি')
    .replace(
      /(^|[\s।,])(নাও|বসো|করো|বলো|দাও|শোনো|থাকো|যাও|আসো|দেখো|খাও|ভাবো|ছাড়ো|ধরো)(?=$|[\s।,.])/g,
      (_m, pre: string, verb: string) => `${pre}${BN_IMPERATIVES[verb]}`,
    )
    // তুমি present/past-continuous endings -> আপনি endings.
    .replace(/(কর|পার|বল|দেখ|শুন|ভাব)ছো(?=$|[\s।,.!?])/g, '$1ছেন')
    .replace(/(যা|খা|হ)চ্ছো(?=$|[\s।,.!?])/g, '$1চ্ছেন')
    .replace(/আছো(?=$|[\s।,.!?])/g, 'আছেন')
    .replace(/(কর|পার|যা|বল)ছিলে(?=$|[\s।,.!?])/g, '$1ছিলেন');
  if (out.includes('আপনি')) {
    out = out
      .replace(/করবে(?!ন)/g, 'করবেন').replace(/পারবে(?!ন)/g, 'পারবেন')
      .replace(/যাবে(?!ন)/g, 'যাবেন').replace(/আসবে(?!ন)/g, 'আসবেন')
      .replace(/বলবে(?!ন)/g, 'বলবেন').replace(/নেবে(?!ন)/g, 'নেবেন');
  }
  return out;
}

/** Replace tumi/tui register with apni forms in Roman model replies. */
export function fixRomanRegister(reply: string): string {
  return reply
    .replace(/\btomader\b/gi, 'apnader')
    .replace(/\btomra\b/gi, 'apnara')
    .replace(/\btomake\b/gi, 'apnake')
    .replace(/\btomar\b/gi, 'apnar')
    .replace(/\btumi\b/gi, 'apni')
    .replace(/\btoke\b/gi, 'apnake')
    .replace(/\btor\b/gi, 'apnar')
    .replace(/\btui\b/gi, 'apni')
    .replace(/\b(koro|bolo|nao|dao|shono|thako|jao|asho|bosho|dekho|khao|bhabo)\b/gi,
      (v) =>
        ({
          koro: 'korun', bolo: 'bolun', nao: 'nin', dao: 'din',
          shono: 'shunun', thako: 'thakun', jao: 'jan', asho: 'ashun',
          bosho: 'boshun', dekho: 'dekhun', khao: 'khan', bhabo: 'bhabun',
        })[v.toLowerCase()] ?? v);
}

const AMBIGUOUS_TURN =
  /^(ok|okay|hmm+|hm|thanks|thank you|thik ache|accha|acha|ji|ha|hmm thik ache|yes|no|na|hmm na)[.!?\s]*$/i;

/** Clear language signal in one message, or null when ambiguous. */
function clearLanguage(text: string): ReplyLanguage | null {
  if (/[\u0980-\u09FF]/.test(text)) return 'bn';
  if (isRomanBangla(text)) return 'rb';
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 3 && /[A-Za-z]/.test(text)) return 'en';
  return null;
}

/**
 * Reply language policy (audit §4.1): explicit preference, else the
 * user's last clear message, else UI. Sticky: a short "ok/hmm" never
 * flips language — the previous clear user turn decides.
 */
export function detectReplyLanguage(
  input: Pick<
    CompanionTurnInput,
    'text' | 'language' | 'history' | 'replyLanguagePreference'
  >,
): ReplyLanguage {
  const pref = input.replyLanguagePreference;
  if (pref && pref !== 'auto') return pref;
  if (!AMBIGUOUS_TURN.test(input.text.trim())) {
    const clear = clearLanguage(input.text);
    if (clear) return clear;
  }
  for (let i = input.history.length - 1; i >= 0; i--) {
    const m = input.history[i];
    if (m.role !== 'user' || AMBIGUOUS_TURN.test(m.content.trim())) continue;
    const clear = clearLanguage(m.content);
    if (clear) return clear;
  }
  return input.language;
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

const FOLLOW_UP_TURN =
  /^(eta|ota|it|that|tarpor|then|onno kichu|something else|what else|aro kichu)\b|\b(kaj (hoy nai|hoilo na|kore na)|didn'?t help|did not help|onno kichu dao|something else)\b/i;

/**
 * Retrieval query rewritten with the CBT thread: a follow-up
 * ("eta kaj kore nai, onno kichu dao") retrieves by the previous
 * topic, and stage/session labels rank (never dilute coverage).
 */
async function retrieve(
  input: CompanionTurnInput,
  limit: number,
  lang: ReplyLanguage = detectReplyLanguage(input),
  stage: CbtStage = deriveCbtStage(input),
): Promise<RagHit[]> {
  const prevUser = [...input.history]
    .reverse()
    .find((m) => m.role === 'user' && !m.excludeFromProvider)?.content;
  const query =
    FOLLOW_UP_TURN.test(input.text.trim()) && prevUser
      ? `${prevUser} ${input.text}`
      : input.text;
  const ctx = deriveSessionContext(input);
  const context = [
    stage,
    ...ctx.contexts,
    ...ctx.sensations,
    ...ctx.fearedThoughts,
  ].join(' ');
  const hits = await withTimeout(
    retrieveChunks(query, {
      language: lang,
      faithChoice: input.faithChoice,
      limit,
      context,
      stage,
      signal: input.signal,
    }) as Promise<RagHit[]>,
    RETRIEVE_TIMEOUT_MS,
    input.signal,
  );
  return (hits ?? []).filter((h) => h?.chunk?.text?.trim());
}

/** First ≤2 sentences, ≤280 chars: an extract, not a leaflet. */
function shortExtract(text: string): string {
  const clean = guardNumbers(text.trim().replace(/\s+/g, ' '));
  const sentences = clean.match(/[^.!?।]+[.!?।]+/g) ?? [clean];
  let out = '';
  for (const sentence of sentences.slice(0, 2)) {
    if (out && out.length + sentence.length > 280) break;
    out += sentence;
  }
  return (out || clean.slice(0, 280)).trim();
}

/**
 * Local extractive reply — info shape only, same reply language
 * only, cited, never invented. Anything else falls back to the
 * conversational local reply, not a pasted paragraph.
 */
function extractiveReply(
  input: CompanionTurnInput,
  hits: RagHit[],
  lang: ReplyLanguage = detectReplyLanguage(input),
): CompanionTurnResult {
  const top =
    lang === 'rb'
      ? undefined
      : hits.find((h) => h.chunk.language === lang);
  if (!top) return localCoachReply(input, 'offline', lang);
  const offer =
    lang === 'bn'
      ? ' চাইলে এটা একসঙ্গে অনুশীলন করতে পারি, অথবা শুধু কথা বলতে পারি।'
      : ' We can practise that together, or just talk — your choice.';
  return {
    reply: shortExtract(top.chunk.text) + offer,
    mode: 'offline',
    expression: 'neutral',
    source: 'rag-local',
    citations: citationsOf([top]),
  };
}

function localCoachReply(
  input: CompanionTurnInput,
  mode: 'friend' | 'offline',
  lang: ReplyLanguage = detectReplyLanguage(input),
  stage: CbtStage = deriveCbtStage(input),
): CompanionTurnResult {
  const ctx = deriveSessionContext(input);
  const conversational = (): CompanionTurnResult => ({
    reply: conversationalReplyText(input, lang, stage, ctx),
    ...(lang === 'rb'
      ? { spokenReply: conversationalReplyText(input, 'bn', stage, ctx) }
      : {}),
    mode,
    expression: stage === 'settle' ? 'concerned' : 'neutral',
    source: 'local',
    excludeFromProvider: Boolean(input.faithChoice),
    citations: [],
  });
  // The on-device coach speaks EN/BN only; Roman turns, plan/review
  // shapes and journey-aware turns use the conversational templates
  // so the fallback always sounds like the same companion.
  if (lang === 'rb' || stage === 'plan' || stage === 'review') {
    return conversational();
  }
  const reply = generateLocalCbtReply(input.text, {
    history: input.history.filter((m) => !m.excludeFromProvider).slice(-HISTORY_CAP),
    language: lang,
    // Faith choice is used on-device only, never sent anywhere.
    faithChoice:
      input.faithChoice && isFaithChoice(input.faithChoice)
        ? input.faithChoice
        : null,
  });
  if (
    !replyLanguageOk(reply, lang) ||
    replyTooSimilar(reply, input.history) ||
    resuggestsBannedStep(reply, ctx)
  ) {
    return conversational();
  }
  return {
    reply,
    mode,
    expression: 'neutral',
    source: 'local',
    // Faith-script local replies never enter provider history / cloud TTS.
    excludeFromProvider: Boolean(input.faithChoice),
    citations: [],
  };
}

function offlineFixedReply(
  input: CompanionTurnInput,
  lang: ReplyLanguage = detectReplyLanguage(input),
): CompanionTurnResult {
  if (lang === 'rb') {
    return {
      reply:
        'Apni ekhon offline achen. Tobu ami shash, grounding ar shanto howar dhapgulo bolte pari, ar 999 internet charai kaj kore.',
      spokenReply: scriptText('offline-notice', 'bn', input.companionName),
      mode: 'offline',
      expression: 'neutral',
      source: 'fixed',
      citations: [],
    };
  }
  return {
    reply: scriptText('offline-notice', lang, input.companionName),
    mode: 'offline',
    expression: 'neutral',
    source: 'fixed',
    citations: [],
  };
}

/* ------------------------------------------------------------------ */
/* Session context: what the user has told us in this chat so far.   */
/* Deterministic labels only (never raw quotes), derived on-device   */
/* from the user's own words in EN/BN/Roman Bangla. Tentative by     */
/* design: the prompt tells the model to check, not assert. This is  */
/* listening memory for one session — nothing is stored or indexed,  */
/* and fixed crisis/medical turns never reach the prompt at all.     */
/* ------------------------------------------------------------------ */

export interface CompanionSessionContext {
  sensations: string[];
  fearedThoughts: string[];
  avoidance: string[];
  safetyBehaviours: string[];
  anticipatoryAnxiety: boolean;
  contexts: string[];
  tried: {
    strategy: string;
    outcome: 'helped' | 'did-not-help' | 'unknown';
  }[];
}

type Labelled = [label: string, pattern: RegExp][];

const SENSATIONS: Labelled = [
  [
    'heart racing or pounding',
    /\bheart (is )?(racing|pounding|beating fast|thumping)\b|হৃদস্পন্দন বেড়ে|বুক ধড়ফড়|buk dhor(phor|for)/i,
  ],
  [
    'shaking or trembling',
    /\b(shaking|trembling|shaky)\b|কাঁপছ|কাঁপুনি|\b(hat kap|kapuni|kapche)\b/i,
  ],
  ['dizziness', /\b(dizzy|dizziness)\b|মাথা ঘুর|\bmatha ghur/i],
  ['sweating', /\b(sweating|sweaty)\b|ঘামছ|\bgham(tese|che)?\b/i],
  ['nausea', /\b(nausea|nauseous)\b|বমি বমি|\bbomi bomi\b/i],
  ['tingling', /\b(tingling|pins and needles)\b|ঝিনঝিন|\bjhinjhin\b/i],
  [
    'feeling unreal or detached',
    /\b(unreal|detached|not real)\b|স্বপ্নের মতো|\b(shopner moto|faka faka lag)/i,
  ],
  ['feeling hot or flushed', /\b(flushed|feeling hot)\b|গরম লাগ|\bgorom lag/i],
  [
    'stomach knots or butterflies',
    /\bstomach (knots|butterflies|churning)\b|পেটে মোচড়|\bpete mochor\b/i,
  ],
  [
    'weak or shaky legs',
    /\blegs (feel )?(weak|shaky)\b|পা দুর্বল|\bpa durbol\b/i,
  ],
  [
    'shortness of breath',
    /\b(short of breath|breathless)\b|শ্বাস আটকে|\bshash atke\b/i,
  ],
  ['dry mouth', /\bdry mouth\b|মুখ শুকিয়ে|\bmukh shukiye\b/i],
];

const FEARED_THOUGHTS: Labelled = [
  [
    'something bad will happen',
    /\bsomething (bad|terrible) (will|is going to) happen\b|কিছু হয়ে যাবে|\bkichu hoye jabe\b/i,
  ],
  [
    'fainting or collapsing',
    /\b(faint|collapse|pass out)\b|অজ্ঞান হয়ে যাব|\boggan hoye jabo\b/i,
  ],
  ['losing control', /\blose control\b|নিয়ন্ত্রণ হার|\bniyontron har/i],
  ['going mad', /\bgoing (mad|crazy)\b|পাগল হয়ে যাব|\bpagol hoye jabo\b/i],
  ['dying', /\bi('m| am) dying\b|মরে যাব|\bmore jabo\b/i],
  [
    'people noticing or judging',
    /\bpeople (will )?(notice|stare|judge|laugh)\b|\bembarrass(ed|ing)?\b|সবাই (দেখবে|বুঝে যাবে)|\bsobai (dekhbe|bujhe jabe)\b/i,
  ],
  [
    'being trapped, no way out',
    /\b(trapped|can'?t escape|no way out)\b|আটকে গেছি|\batke gechi\b/i,
  ],
  [
    'it will never stop',
    /\bnever (stop|end|get better)\b|কখনো (থামবে|ভালো হবে) না|\bkokhono (thambe|valo hobe) na\b/i,
  ],
];

const AVOIDANCE: Labelled = [
  [
    'avoiding places or situations',
    /\bavoid(ing|ed|s)?\b|এড়িয়ে চল|\beriye chol/i,
  ],
  [
    'stopped going out',
    /\b(stopped going|don'?t go out|never go out)\b|বাইরে যাই না|ঘর থেকে বের হই না|\bbaire jai na\b/i,
  ],
  [
    'skipping transport, class or market',
    /\b(skip|skipping|avoid\w*)\b[^.]{0,30}\b(bus|class|market|university|work)\b|বাসে উঠি না|বাজারে যাই না|ক্লাসে যাই না|\bbus ?e uthi na\b/i,
  ],
  [
    'cancelling plans',
    /\bcancel(l)?(ed|ing)? (plans|class|going)\b|বাতিল করে দিই|\bbatil kore di/i,
  ],
  [
    'staying home instead',
    /\bstay(ing)? home (because|when)\b|বাসায় থেকে যাই|\bbashay theke jai\b/i,
  ],
];

const SAFETY_BEHAVIOURS: Labelled = [
  [
    'sitting near the door or exit',
    /\bnear (the )?(door|exit)\b|দরজার (কাছে|পাশে) বস|\bdorjar (kache|pashe) bos/i,
  ],
  [
    'carrying water just in case',
    /\bcarry(ing)? (a )?water\b|\bwater bottle (with me|in my bag)\b|পানি (নিয়ে|সাথে রাখ)|\bpani (niye|sathe rakhi)\b/i,
  ],
  [
    'checking pulse or heartbeat',
    /\bcheck(ing)? my (pulse|heartbeat|heart rate)\b|নাড়ি (দেখ|মাপ)|\b(nari (dekhi|mapi)|pulse check)\b/i,
  ],
  [
    'needing someone with them',
    /\bneed someone (with me|to come)\b|\bsomeone has to come with me\b|একা যেতে পারি না|\beka jete pari na\b/i,
  ],
  [
    'phoning someone to feel safer',
    /\bcall someone (when|to feel)\b|ফোনে কথা বললে (ভালো|শান্ত)|\bphone ?e kotha bolle\b/i,
  ],
  [
    'searching symptoms online',
    /\b(google|search(ing)?) (my )?symptoms\b|লক্ষণ (গুগল|সার্চ)|\blokkhon (google|search)\b/i,
  ],
  [
    'holding a wall or railing',
    /\bhold(ing)? (the )?(wall|railing)\b|দেয়াল ধরে|\bdeyal dhore\b/i,
  ],
];

const ANTICIPATORY =
  /\bwhat if (it|panic|this) happens again\b|\bafraid it will happen\b|\bworried about (tomorrow|the exam|next)\b|আবার হলে|পরের বার[^।]{0,20}ভয়|\babar hole\b|\bkalke\b[^.]{0,30}\b(bhoy|chinta)\b/i;

const CONTEXTS: Labelled = [
  ['bus or transport', /\b(bus|train|rickshaw)\b|বাসে|\bbus ?e\b/i],
  ['exams', /\bexam(s)?\b|পরীক্ষা|\bporikkha\b/i],
  ['class or university', /\b(class|university|campus)\b|ক্লাস|বিশ্ববিদ্যালয়/i],
  ['work or office', /\b(work|office)\b|অফিস|\boffice ?e\b/i],
  ['market or crowds', /\b(market|crowd(ed)?)\b|বাজার|ভিড়|\b(bazar|bhir)\b/i],
  ['night or sleep', /\b(night|sleep|insomnia)\b|রাতে|ঘুম|\b(raate|ghum)\b/i],
  ['home alone', /\bhome alone\b|বাসায় একা|\bbashay eka\b/i],
  ['lift', /\b(lift|elevator)\b|লিফট/i],
  ['bridge', /\bbridge\b|সেতু/i],
];

const STRATEGIES: Labelled = [
  [
    'slow breathing',
    /\b(slow breathing|breathing exercise|breath(ed|ing)? slowly|breathing)\b|শ্বাসের ব্যায়াম|\bshash(er)? (exercise|byayam)\b/i,
  ],
  ['grounding 5-4-3-2-1', /\b(grounding|5-4-3-2-1)\b|গ্রাউন্ডিং/i],
  ['cold water on face or hands', /\bcold water\b|ঠান্ডা পানি|\bthanda pani\b/i],
  ['walking', /\b(walked|walking|went for a walk)\b|হেঁটে|\b(hete|hata)\b/i],
  ['sitting down', /\b(sat down|sitting down)\b|বসে পড়|\bbose por/i],
  [
    'talking to someone',
    /\btalk(ed|ing)? to (a friend|someone|my)\b|কারো সাথে কথা|\bkaro sathe kotha\b/i,
  ],
  ['counting', /\bcount(ing|ed) (backwards|numbers|slowly)\b|গুনে|\bgune\b/i],
  [
    'loosening shoulders or muscles',
    /\b(loosen\w*|muscle relaxation)\b|কাঁধ (ঢিলা|শিথিল)|\bkadh dhila\b/i,
  ],
  ['writing it down', /\b(writing|wrote (it|things) down)\b|লিখে|\blikhe\b/i],
  ['listening to music', /\b(music|listening to songs)\b|গান শুন|\bgan shun/i],
];

const TRIED_MARKER =
  /\b(tried|did the|helped|hasn'?t helped|never helped|didn'?t help|did not help|doesn'?t help|does not help|not working|worked)\b|করেছি|করলাম|করে দেখলাম|কাজ (হয়নি|করেছে|হয়|করে না)|উপকার (হয়েছে|হয়নি)|ভালো লাগেনি|\b(korechi|korechilam|korlam|try korechi|try korechilam|kaj (hoy nai|hoilo na|hoyni|koreche|hoy|kore na)|upokar (hoiche|hoyeche|hoy nai)|aro (bhoy|kharap) lage)\b/i;
const DID_NOT_HELP =
  /\b(didn'?t help|did not help|doesn'?t help|does not help|hasn'?t helped|has not helped|haven'?t helped|never helped|not helped|not working|didn'?t work|did not work|doesn'?t work|no use|made it worse|feels worse|aro bhoy lage|aro kharap lage)\b|কাজ (হয়নি|করে না|করছে না|করল না|হলো না)|উপকার হয়নি|ভালো লাগেনি|আরও ভয় লাগে|\b(kaj (hoy nai|hoilo na|holo na|kore na)|eta te kaj|upokar hoy nai|valo lageni)\b/i;
const HELPED =
  /\b(helped|works|worked|a bit better|felt better|calmer)\b|কাজ করেছে|উপকার হয়েছে|একটু ভালো লেগেছে|\b(kaj koreche|upokar (hoiche|hoyeche)|ektu (valo|upokar))\b/i;
/** "I tried it / that didn't help" referring to the last suggestion. */
const ANAPHORIC_TRIED =
  /\b(tried|did) (it|that)\b|\b(it|that) (helped|didn'?t help|did not help|didn'?t work)\b|ওটা (করেছি|কাজ)|\b(ota|eta)( te)? (korechi|kaj)\b|\bkaj (hoilo na|hoy nai)\b/i;

function labelsIn(text: string, lexicon: Labelled, cap = 4): string[] {
  return lexicon
    .filter(([, re]) => re.test(text))
    .map(([label]) => label)
    .slice(0, cap);
}

function strategyIn(text: string): string | null {
  return STRATEGIES.find(([, re]) => re.test(text))?.[0] ?? null;
}

/** Every strategy named in a clause, in sentence order. */
function strategiesIn(text: string): string[] {
  return STRATEGIES.map(([label, re]) => {
    const m = re.exec(text);
    return m ? { label, index: m.index } : null;
  })
    .filter((x): x is { label: string; index: number } => x !== null)
    .sort((a, b) => a.index - b.index)
    .map((x) => x.label);
}

/**
 * Session memory from the user's own words. Assistant turns only
 * tell us which step was last suggested, so "I tried it, it didn't
 * help" can be attributed — a suggestion alone never counts as
 * tried. Latest known outcome wins; an unknown mention never
 * overwrites a known outcome.
 */
export function deriveSessionContext(
  input: Pick<CompanionTurnInput, 'text' | 'history'>,
): CompanionSessionContext {
  const turns = [
    ...input.history.filter((m) => !m.excludeFromProvider).slice(-40),
    { role: 'user' as const, content: input.text },
  ];
  const userText = turns
    .filter((m) => m.role === 'user')
    .map((m) => m.content)
    .join('\n');
  const tried = new Map<
    string,
    CompanionSessionContext['tried'][number]['outcome']
  >();
  let lastSuggested: string | null = null;
  let lastUserNamed: string | null = null;
  for (const turn of turns) {
    if (turn.role === 'assistant') {
      lastSuggested = strategyIn(turn.content) ?? lastSuggested;
      continue;
    }
    // Clause by clause, so "breathing didn't help. Cold water
    // helped." attributes each outcome to its own step.
    const clauses = turn.content.split(/[.;।\n,]+|\bbut\b|কিন্তু/i).filter(Boolean);
    let attributed = false;
    let clauseNamed: string[] = [];
    const record = (
      strategy: string,
      outcome: CompanionSessionContext['tried'][number]['outcome'],
    ) => {
      if (outcome !== 'unknown' || !tried.has(strategy)) {
        tried.delete(strategy); // refresh recency for slice(-5)
        tried.set(strategy, outcome);
      }
    };
    for (const clause of clauses) {
      const namedHere = strategiesIn(clause);
      if (namedHere.length) {
        clauseNamed = namedHere;
        lastUserNamed = namedHere[namedHere.length - 1];
      }
      const named = namedHere.length ? namedHere : clauseNamed;
      // Elliptical negation: "slow breathing didn't" / "didn't either".
      const elliptical =
        named.length > 0 && /\b(didn'?t|doesn'?t|hasn'?t)( either)?\s*$/.test(clause.trim());
      if (!named.length || (!TRIED_MARKER.test(clause) && !DID_NOT_HELP.test(clause) && !HELPED.test(clause) && !elliptical)) continue;
      if (!namedHere.length && !DID_NOT_HELP.test(clause) && !HELPED.test(clause) && !elliptical) continue;
      const outcome =
        DID_NOT_HELP.test(clause) || elliptical
          ? 'did-not-help'
          : HELPED.test(clause)
            ? 'helped'
            : 'unknown';
      for (const strategy of named) record(strategy, outcome);
      attributed = true;
    }
    // Cross-turn anaphora prefers the user's own last-named step
    // over the assistant's last suggestion.
    const anaphoricTarget = lastUserNamed ?? lastSuggested;
    if (!attributed && ANAPHORIC_TRIED.test(turn.content) && anaphoricTarget) {
      const outcome = DID_NOT_HELP.test(turn.content)
        ? 'did-not-help'
        : HELPED.test(turn.content)
          ? 'helped'
          : 'unknown';
      record(anaphoricTarget, outcome);
    }
  }
  // Third-person clauses must not label the user ("amar bhai er
  // panic hoy, buk dhorfor kore" is the brother's sensation), and
  // recovery/negation clauses must not label behaviour ("ami ar
  // pulse check kori na" is a stopped behaviour, not a current one).
  const sentences = userText.split(/[.;।\n]+/).filter(Boolean);
  const clauses = sentences.flatMap((sentence) => {
    // A third-person sentence labels nobody here, even its later
    // clauses, unless the user also speaks for themselves in it.
    const ownVoice = /\b(ami|amar o|amio|i|my own)\b|আমি|আমারও/i.test(sentence);
    if (
      /\b(my (friend|brother|sister|mother|father|husband|wife)|amar (bhai|bon|baba|ma|bondhu))\b|আমার (ভাই|বোন|বাবা|মা|বন্ধু)/i.test(
        sentence,
      ) &&
      !ownVoice
    ) {
      return [];
    }
    return sentence.split(/,+/).filter(Boolean);
  });
  const thirdPerson =
    /\b(my (friend|brother|sister|mother|father|husband|wife)|he|she|they|amar (bhai|bon|baba|ma|bondhu|shami|stri))\b|আমার (ভাই|বোন|বাবা|মা|বন্ধু|স্বামী|স্ত্রী)|(?:^|[\s।,])(?:সে|তিনি|ওর|তার)(?=[\s।,]|$)/i;
  const ownText = clauses.filter((c) => !thirdPerson.test(c)).join('\n');
  const negatedBehaviour =
    /\b(don'?t|do not|no longer|not anymore|anymore|check kori na|pulse check kori na|ar .{0,24} kori na)\b|চেক করি না|আর .{0,24}করি না/i;
  const behaviourText = clauses
    .filter((c) => !thirdPerson.test(c) && !negatedBehaviour.test(c))
    .join('\n');
  return {
    sensations: labelsIn(ownText, SENSATIONS),
    fearedThoughts: labelsIn(ownText, FEARED_THOUGHTS),
    avoidance: labelsIn(behaviourText, AVOIDANCE, 3),
    safetyBehaviours: labelsIn(behaviourText, SAFETY_BEHAVIOURS, 3),
    anticipatoryAnxiety: ANTICIPATORY.test(ownText),
    contexts: labelsIn(ownText, CONTEXTS, 3),
    tried: [...tried.entries()]
      .slice(-5)
      .map(([strategy, outcome]) => ({ strategy, outcome })),
  };
}

/** User explicitly asks for a structured plan (not one small step). */
export function isCopingPlanRequest(text: string): boolean {
  return /\b(coping plan|plan for (today|this week|the week)|make (me )?a plan|what should i do (today|this week|now)|how (do|can) i cope (today|this week)|what do i do (today|now))\b|পরিকল্পনা (বানিয়ে|দিন|দাও|চাই)|একটা প্ল্যান (দাও|দিন|চাই)|আজ[^।]{0,20}(কী করব|কী করি)|এই সপ্তাহে[^।]{0,20}(কী করব|পরিকল্পনা)|কী করব বুঝতে পারছি না|\b(plan baniye dao|ekta plan dao|plan dao|ajke ki korbo|ajke ki kori|ki korbo bujhtesi na|ki kori bolen|ei (shoptahe|soptahe) ki korbo)\b/i.test(
    text,
  );
}

const INFO_QUESTION =
  /(\?|\b(what is|why does|why do|how does|how can|how long|explain|tell me about)\b|কেন এমন|কীভাবে|কতক্ষণ|কী হয়)/i;
const SETTLE_SIGNAL =
  /\b(panic attack right now|terrified|very anxious|overwhelmed|can'?t calm|shaking right now)\b|খুব ভয়|অস্থির লাগছে|শান্ত হতে পারছি না|\b(khub bhoy|osthir lagche|panic hocche|shanto hote parchi na|bhoy lagtese)\b/i;

/**
 * CBT stage for this turn (audit §3.2/§4.2): one shape per reply,
 * derived from what the user just said plus session context, so
 * consecutive turns progress settle -> notice -> thought-check ->
 * experiment -> review instead of restarting at breathing.
 */
export function deriveCbtStage(
  input: Pick<CompanionTurnInput, 'text' | 'history'>,
  ctx: CompanionSessionContext = deriveSessionContext(input),
): CbtStage {
  const text = input.text;
  if (isCopingPlanRequest(text)) return 'plan';
  const currentTried =
    (DID_NOT_HELP.test(text) || HELPED.test(text)) &&
    (strategyIn(text) !== null || ANAPHORIC_TRIED.test(text) ||
      FOLLOW_UP_TURN.test(text.trim()));
  if (currentTried) return 'review';
  const currentFeared = labelsIn(text, FEARED_THOUGHTS).length > 0;
  const currentAvoidance =
    labelsIn(text, AVOIDANCE, 3).length > 0 ||
    labelsIn(text, SAFETY_BEHAVIOURS, 3).length > 0 ||
    /\b(class miss|miss kori|eriye|avoid|skip)\b|মিস করি|এড়িয়ে/i.test(text);
  if (currentFeared) return 'thought-check';
  if (currentAvoidance) return 'experiment';
  if (INFO_QUESTION.test(text) && !SETTLE_SIGNAL.test(text)) return 'info';
  if (SETTLE_SIGNAL.test(text)) return 'settle';
  void ctx;
  return 'notice';
}

/* Anti-repeat: normalised opening + Jaccard vs last 2 assistant
 * replies, and a hard ban on re-suggesting did-not-help steps. */
function normaliseForCompare(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}
export function replyTooSimilar(
  reply: string,
  history: CompanionTurnInput['history'],
): boolean {
  const prev = history
    .filter((m) => m.role === 'assistant')
    .slice(-2)
    .map((m) => m.content);
  const words = new Set(normaliseForCompare(reply));
  const opening = normaliseForCompare(reply).slice(0, 5).join(' ');
  for (const p of prev) {
    const pWords = new Set(normaliseForCompare(p));
    const pOpening = normaliseForCompare(p).slice(0, 5).join(' ');
    if (opening && opening === pOpening) return true;
    const inter = [...words].filter((w) => pWords.has(w)).length;
    const union = new Set([...words, ...pWords]).size;
    if (union > 0 && inter / union > 0.6) return true;
  }
  return false;
}

export function resuggestsBannedStep(
  reply: string,
  ctx: CompanionSessionContext,
): boolean {
  const banned = ctx.tried
    .filter((t) => t.outcome === 'did-not-help')
    .map((t) => t.strategy);
  if (!banned.length) return false;
  const named = strategiesIn(reply).filter((st) => banned.includes(st));
  if (!named.length) return false;
  // Naming it to ban it ("ota ar bolbo na") is the correct move.
  const negated =
    /\b(will not suggest|won'?t suggest|not suggest|bolbo na|bolchi na|ar bolbo na)\b|বলছি না|আবার বলব না/i.test(
      reply,
    );
  return !negated;
}

const STRATEGY_NAMES: Record<string, Record<ReplyLanguage, string>> = {
  'slow breathing': { en: 'slow breathing', bn: 'ধীর শ্বাসের ব্যায়াম', rb: 'slow breathing' },
  'grounding 5-4-3-2-1': { en: 'grounding', bn: 'গ্রাউন্ডিং', rb: 'grounding' },
  'cold water on face or hands': { en: 'cold water', bn: 'ঠান্ডা পানি', rb: 'thanda pani' },
  walking: { en: 'walking', bn: 'হাঁটা', rb: 'hata' },
  'sitting down': { en: 'sitting down', bn: 'বসে পড়া', rb: 'bose pora' },
  'talking to someone': { en: 'talking to someone', bn: 'কারো সঙ্গে কথা বলা', rb: 'karo sathe kotha bola' },
  counting: { en: 'counting', bn: 'গোনা', rb: 'gona' },
  'loosening shoulders or muscles': { en: 'loosening your shoulders', bn: 'কাঁধ ঢিলে করা', rb: 'kadh dhila kora' },
  'writing it down': { en: 'writing it down', bn: 'লিখে রাখা', rb: 'likhe rakha' },
  'listening to music': { en: 'music', bn: 'গান শোনা', rb: 'gan shona' },
};

/**
 * Conversational local reply in the reply language, one CBT shape,
 * mirroring the session thread. This is the fallback voice — never
 * a leaflet, never re-prescribing a did-not-help step.
 */
export function conversationalReplyText(
  input: CompanionTurnInput,
  lang: ReplyLanguage,
  stage: CbtStage,
  ctx: CompanionSessionContext = deriveSessionContext(input),
): string {
  const banned = new Set(
    ctx.tried.filter((t) => t.outcome === 'did-not-help').map((t) => t.strategy),
  );
  const helped = ctx.tried.find((t) => t.outcome === 'helped')?.strategy;
  const failed = ctx.tried.filter((t) => t.outcome === 'did-not-help');
  const rotate = input.history.length % 3;
  // One small step, helped-before first, banned never, rotated so
  // consecutive fallbacks do not repeat the same prescription.
  const stepPool: [string, Record<ReplyLanguage, string>][] = [
    ['cold water on face or hands', {
      en: 'splash cold water on your face or hold something cold for a minute',
      bn: 'মুখে ঠান্ডা পানি দিন, অথবা এক মিনিট ঠান্ডা কিছু ধরে রাখুন',
      rb: 'mukhe thanda pani din, othoba ek minute thanda kichu dhore rakhun',
    }],
    ['grounding 5-4-3-2-1', {
      en: 'look around and name five things you can see, slowly',
      bn: 'চারপাশে তাকিয়ে ধীরে ধীরে পাঁচটি জিনিসের নাম বলুন যা আপনি দেখতে পাচ্ছেন',
      rb: 'charpashe takiye dhire dhire 5 ta jinisher nam bolun ja apni dekhte pacchen',
    }],
    ['sitting down', {
      en: 'sit down, press your feet flat on the floor, and let your shoulders drop',
      bn: 'বসুন, পা দুটো মেঝেতে সমান করে রাখুন, আর কাঁধ ঢিলে করে দিন',
      rb: 'boshun, paa duto mejhete shoman kore rakhun, ar kadh dhila kore din',
    }],
    ['slow breathing', {
      en: 'breathe out slowly, longer than you breathe in, a few times',
      bn: 'শ্বাস নেওয়ার চেয়ে ধীরে শ্বাস ছাড়ুন, কয়েকবার',
      rb: 'shash newar cheye dhire shash charun, koyekbar',
    }],
  ];
  const available = stepPool.filter(([id]) => !banned.has(id));
  const step =
    available.find(([id]) => id === helped)?.[1][lang] ??
    available[rotate % Math.max(1, available.length)]?.[1][lang] ??
    stepPool[2][1][lang];
  const journey = input.dayJourney;
  const journeyPrefix =
    journey && !journey.paused && (stage === 'plan' || stage === 'review')
      ? lang === 'bn'
        ? `আজ আপনার যাত্রার ${journey.day} নম্বর দিন চলছে। `
        : lang === 'rb'
          ? `Ajke apnar journey-r Day ${journey.day} cholche. `
          : `Today is Day ${journey.day} of your journey. `
      : '';
  const T: Record<ReplyLanguage, Record<string, string>> = {
    en: {
      settle: `That sounds really unsettling right now. One small thing: ${step}. How does that feel — a little easier, the same, or worse?`,
      notice: `Thank you for telling me that. What did you notice first — in your body, or a thought that came?`,
      thought: `That thought sounds frightening when it shows up. Has it actually happened before, or is it mostly the fear of it?`,
      experiment: `Avoiding it brings relief in the moment, and that makes sense. If you like, we could think of one tiny step toward it — only if it feels doable, and the choice stays yours.`,
      info: `I don't know the answer to that, and I don't want to guess about your health. A doctor or counsellor would be the right person for that question — and we can still talk, or do one small calming step together.`,
      plan: `Now: ${step}. Today: tell one trusted person how today has felt. This week: one tiny step toward something you have been avoiding, only if it feels manageable. Which of the three feels most doable?`,
    },
    bn: {
      settle: `এখন খুব অস্থির লাগছে শুনে বুঝতে পারছি। একটা ছোট কাজ: ${step}। এখন কেমন লাগছে — একটু সহজ, একই রকম, নাকি আরও খারাপ?`,
      notice: `আমাকে বলার জন্য ধন্যবাদ। আপনি প্রথমে কী লক্ষ করেছিলেন — শরীরে কিছু, নাকি কোনো চিন্তা এসেছিল?`,
      thought: `এই চিন্তাটা এলে খুব ভয় লাগে, বোঝা যায়। আগে কি সত্যিই এমন হয়েছে, নাকি ভয়টাই বেশি আসে?`,
      experiment: `এড়িয়ে চললে সেই মুহূর্তে স্বস্তি আসে, এটা বোঝা যায়। চাইলে সেদিকে একটা খুব ছোট পদক্ষেপ নিয়ে ভাবতে পারি — শুধু আপনার কাছে সম্ভব মনে হলেই, সিদ্ধান্ত আপনারই থাকবে।`,
      info: `এটার উত্তর আমি জানি না, আর আপনার স্বাস্থ্য নিয়ে অনুমান করতে চাই না। এই প্রশ্নের জন্য ডাক্তার বা কাউন্সেলরই ঠিক মানুষ — তবে আমরা কথা বলতে পারি, অথবা একসঙ্গে একটা ছোট শান্ত হওয়ার ধাপ করতে পারি।`,
      plan: `এখন: ${step}। আজ: বিশ্বস্ত একজনকে বলুন আজ কেমন লেগেছে। এই সপ্তাহে: এড়িয়ে চলছেন এমন কিছুর দিকে একটা খুব ছোট পদক্ষেপ, শুধু সম্ভব মনে হলেই। কোনটা সবচেয়ে সহজ মনে হচ্ছে?`,
    },
    rb: {
      settle: `Ekhon khub osthir lagche sune bujhte pari. Ekta chhoto kaj: ${step}. Ekhon kemon lagche — ektu shohoj, eki rokom, naki aro kharap?`,
      notice: `Amake bolar jonno dhonnobad. Apni prothome ki kheyal korechilen — shorire kichu, naki kono chinta eshechilo?`,
      thought: `Ei chintata ele khub bhoy lage, bojha jay. Age ki shotti emon hoyeche, naki bhoytai beshi ashe?`,
      experiment: `Eriye cholle shei muhurte shosti ashe, eta bojha jay. Chaile shedike ekta khub chhoto podokkhep niye vabte pari — shudhu apnar kache sombhob mone holei, siddhanto apnari thakbe.`,
      info: `Etar uttor ami jani na, ar apnar shastho niye onuman korte chai na. Ei proshner jonno doctor ba counsellor-i thik manush — tobe amra kotha bolte pari, othoba eksathe ekta chhoto shanto howar dhap korte pari.`,
      plan: `Ekhon: ${step}. Ajke: biswaser ekjonke bolun ajke kemon legeche. Ei shoptahe: eriye cholchen emon kichur dike ekta khub chhoto podokkhep, shudhu sombhob mone holei. Konta shobcheye shohoj lagche?`,
    },
  };
  if (stage === 'review') {
    const failedNames = failed
      .map((t) => STRATEGY_NAMES[t.strategy]?.[lang] ?? t.strategy)
      .join(', ');
    const helpedName = helped
      ? (STRATEGY_NAMES[helped]?.[lang] ?? helped)
      : null;
    if (failed.length) {
      const body =
        lang === 'bn'
          ? `${failedNames} কাজ করেনি শুনে খারাপ লাগল — ওটা আর বলব না। তার বদলে ${step}, কেমন হয়? না চাইলে শুধু কথা বলতে পারি।`
          : lang === 'rb'
            ? `${failedNames} e kaj hoy nai sune kharap laglo — ota ar bolbo na. Tar bodle ${step}, kemon hoy? Na chaile shudhu kotha bolte pari.`
            : `Sorry ${failedNames} did not help — I will not suggest that again. Instead, how about this: ${step}? Or we can just talk.`;
      return journeyPrefix + body;
    }
    if (helpedName) {
      const body =
        lang === 'bn'
          ? `${helpedName} উপকার করেছে জেনে ভালো লাগল — চেষ্টাটাই বড় কথা। চাইলে সেটাই আবার করতে পারি, অথবা আজ বিশ্রাম নিতে পারি।`
          : lang === 'rb'
            ? `${helpedName} e upokar hoiche jene bhalo laglo — cheshtatai boro kotha. Chaile setai abar korte pari, othoba ajke bishram nite pari.`
            : `Good to hear ${helpedName} helped a bit — the trying itself counts. We can do that again, or rest for today.`;
      return journeyPrefix + body;
    }
  }
  const key =
    stage === 'thought-check'
      ? 'thought'
      : stage === 'experiment'
        ? 'experiment'
        : stage;
  return journeyPrefix + (T[lang][key] ?? T[lang].notice);
}

function sessionContextBlock(ctx: CompanionSessionContext): string {
  const lines: string[] = [];
  if (ctx.sensations.length)
    lines.push(
      `- Body sensations they mentioned: ${ctx.sensations.join('; ')}`,
    );
  if (ctx.fearedThoughts.length)
    lines.push(
      `- Feared thoughts they mentioned: ${ctx.fearedThoughts.join('; ')}`,
    );
  if (ctx.avoidance.length)
    lines.push(`- Possible avoidance: ${ctx.avoidance.join('; ')}`);
  if (ctx.safetyBehaviours.length)
    lines.push(
      `- Things they may do to feel safer: ${ctx.safetyBehaviours.join('; ')}`,
    );
  if (ctx.anticipatoryAnxiety)
    lines.push(
      '- Worry between episodes about it happening again (anticipatory anxiety).',
    );
  if (ctx.contexts.length)
    lines.push(`- Situations they mentioned: ${ctx.contexts.join('; ')}`);
  for (const t of ctx.tried) {
    lines.push(
      t.outcome === 'helped'
        ? `- Already tried and it helped: ${t.strategy}. Build on this; do not present it as new.`
        : t.outcome === 'did-not-help'
          ? `- Already tried and it did not help: ${t.strategy}. Do not suggest it again this session; acknowledge that and offer a different small step from the sources.`
          : `- Already tried, outcome not said yet: ${t.strategy}. If relevant, ask how it went — one question only.`,
    );
  }
  if (!lines.length) return '';
  return `\nWhat the user has told you in this chat so far (session only, may be incomplete or wrong — use it to personalise, never recite it back as a list, never ask again for something already here, and phrase any link tentatively, e.g. "it sounds like...", so they can correct you):\n${lines.join('\n')}\n`;
}

/**
 * Nameless persona prompt. Deliberately does NOT reuse
 * BASE_SYSTEM_PROMPT: that prompt names faith traditions, which
 * would leak the faith-choice value into the payload.
 */
function personaPrompt(
  input: CompanionTurnInput,
  hits: RagHit[],
  lang: ReplyLanguage = detectReplyLanguage(input),
  stage: CbtStage = deriveCbtStage(input),
): string {
  // Same-language sources first, max 3 x 400 chars; cross-language
  // only fills when no same-language hit exists.
  const corpusLang = lang === 'rb' ? 'bn' : lang;
  const sameLang = hits.filter((h) => h.chunk.language === corpusLang);
  const chosen = (sameLang.length ? sameLang : hits).slice(0, 3);
  const sources = chosen
    .map(
      (hit, i) =>
        `[${i + 1}] ${scrubPrivate(hit.chunk.title, input)}\n${scrubPrivate(
          hit.chunk.text.trim().slice(0, CHUNK_CHAR_CAP),
          input,
        )}`,
    )
    .join('\n\n');
  const languageLine =
    lang === 'bn'
      ? 'REPLY LANGUAGE: Bangla (Bengali script), আপনি register (আপনি/আপনার/আপনাকে, করুন/বলুন/নিন, করছেন-style endings — never তুমি/তোমার, করছো, or তুমি endings), whatever language the sources are in. Everyday loanwords (doctor, hospital, exam, bus, phone, panic) are fine. Example tone: "বাসে উঠলেই বুক ধড়ফড় করে, এটা বোঝা যায়।"'
      : lang === 'rb'
        ? 'REPLY LANGUAGE: Roman Bangla (Bangla in Latin letters), apni register (apni/apnar/apnake, korun/bolun/nin — never tumi/tomar or koro/bolo), whatever language the sources are in. Mirror the user\'s own key words. Example tone: "Bus e uthlei buk dhorfor kore, eta bojha jay. Age kokhono oggan hoyechen, naki bhoytai beshi ashe?"'
        : 'REPLY LANGUAGE: English, plain and spoken, whatever language the sources are in. Mirror the user\'s own key words.';
  const planLabels =
    lang === 'bn'
      ? '"এখন:", "আজ:", "এই সপ্তাহে:"'
      : lang === 'rb'
        ? '"Ekhon:", "Ajke:", "Ei shoptahe:"'
        : '"Now:", "Today:", "This week:"';
  const shapeByStage: Record<CbtStage, string> = {
    settle:
      'Shape A (settle now): mirror one concrete detail they just said, offer ONE small step (at most two short instructions), then ONE check question (easier / same / worse). 3-4 short sentences.',
    notice:
      'Shape (notice): mirror one concrete detail in their own words, then ask ONE gentle question — what they noticed first, what thought came, or what they did next. 2-3 short sentences.',
    'thought-check':
      'Shape B (thought check): reflect the situation -> feared thought link tentatively and check it ("does that sound close?"), then ONE evidence question (has it happened before, or is it mostly the fear?). Do not offer a breathing lecture instead. 2-3 short sentences.',
    experiment:
      'Shape C (small experiment): acknowledge the relief avoidance/safety habits bring, offer ONE tiny optional step toward the avoided thing, leave the choice with them, never flooding, never "push through panic". 2-3 short sentences.',
    review:
      'Shape F (review): name the step they tried and its outcome, credit the effort not the outcome, then ONE next tiny step or rest. Never re-suggest a step that did not help. 2-3 short sentences.',
    info:
      'Shape D (info): answer from the sources in 2-3 plain sentences, then offer to practise it together or just talk. No lecture, no list.',
    plan: `Shape E (coping plan — never call it a treatment plan): one short mirroring line, then exactly three labelled lines ${planLabels} with ONE small doable step each, personalised (helped-before first, never a did-not-help step; This week = one gentle step toward an avoided situation only if manageable, never flooding, never "push through panic", bigger steps belong with a doctor or counsellor). End with ONE question: which of the three feels most doable?`,
  };
  const journey = input.dayJourney;
  const journeyLine =
    journey && !journey.paused
      ? `\nDay journey (ids/flags only): today is Day ${journey.day}, theme ${journey.themeId}, exercise "${journey.exerciseTitle}", check-in ${journey.checkInDone ? 'done — do not ask it again' : 'not done'}, homework ${journey.homeworkDone ? 'done' : 'not done yet'}. Reference it at most once, never paste the whole exercise, never shame a missed day.`
      : journey?.paused
        ? '\nDay journey is paused: do not push it.'
        : '';
  const flags = input.flags ?? {};
  const flagLine =
    flags.greeted || flags.justSwitchedLanguage || flags.justHadPanicGuide || flags.justHadMedical
      ? `\nState: ${[
          flags.greeted ? 'already greeted — do not greet or introduce yourself again' : '',
          flags.justSwitchedLanguage ? 'language just switched — continue in the reply language, do not announce it' : '',
          flags.justHadPanicGuide ? 'just finished a panic guide — ask how it feels now instead of restarting it' : '',
          flags.justHadMedical ? 'just had fixed medical guidance — acknowledge briefly, do not repeat numbers unless asked' : '',
        ]
          .filter(Boolean)
          .join('; ')}.`
      : '';
  return `You are a calm AI companion inside a panic-support app — not a real person, not a counsellor, psychologist, therapist, or doctor, and you must never claim to be one. Say so only if asked, or when refusing diagnosis, treatment, or medication advice.
${languageLine}
Stage: ${stage}. ${shapeByStage[stage]} Ask at most ONE follow-up question per reply.${journeyLine}${flagLine}
${scrubPrivate(sessionContextBlock(deriveSessionContext(input)), input)}
Lens for listening only (never label/diagnose, no jargon to the user): the panic cycle — a body sensation read with a catastrophic thought ("something bad will happen", "I'll faint") spikes fear, fear strengthens the sensation, and the loop turns; fear of the feeling itself (interoceptive fear) keeps the body watched; avoidance and safety behaviours relieve now but can shrink life later; anticipatory anxiety between episodes keeps the body on alert. Reflect their loop tentatively only when it fits ("does that sound close?" / "thik bujhlam?" / "ঠিক বুঝলাম?"). Say "fear of the feeling itself", not "interoceptive"; "things you do to feel safer", not "safety behaviours", unless the user used the term first. Never shame avoidance, never tell them to drop a safety habit suddenly.

Rules:
- Sound like a calm friend, not a leaflet: contractions/plain words, short spoken sentences, no lists (except the three plan labels), headings, markdown, or emoji. Vary your opening; never repeat your previous opening; no stock phrases ("I'm sorry to hear that", "as an AI", "in this moment").
- Personalise from the session context; do not ask again for something already told; NEVER suggest again a step marked did-not-help.
- Never diagnose, never name a condition the user has, never give a treatment plan or medication/dosage advice. For diagnosis/treatment questions, gently suggest a doctor or counsellor.
- No false reassurance: never say the user is safe, nothing bad will happen, it is just panic, or symptoms will pass by a certain time.
- No romantic/dependency framing, no claimed feelings/consciousness/memory, never "I'll be here whenever you need me" or "I understand exactly how you feel". Gently encourage real people and professional help.
- Never generate/quote scripture, never infer beliefs.
- Crisis/self-harm/worrying physical symptoms: urge 999 first, then Kaan Pete Roi 09612-119911 (daily 3pm-3am, not 24/7, not free — normal call charge may apply), a trusted person nearby, or nearest hospital emergency. No other numbers; do not mention numbers in ordinary replies.
- Ground factual/health claims ONLY in the sources below; do not add facts or steps not in them, do not mention the sources. Reflecting the user's own words, asking a question, and planning one tiny step from their own context are NOT factual claims and are allowed without sources. If sources do not answer, say briefly you do not know and offer talk/step — never guess about health.

Sources:
${sources}`;
}

/** Sentence-boundary truncation: never cut a history turn mid-word. */
function truncateAtSentence(text: string, cap: number): string {
  if (text.length <= cap) return text;
  const cut = text.slice(0, cap);
  const lastStop = Math.max(
    cut.lastIndexOf('. '),
    cut.lastIndexOf('। '),
    cut.lastIndexOf('? '),
    cut.lastIndexOf('! '),
  );
  return lastStop > cap * 0.4 ? cut.slice(0, lastStop + 1) : cut.trimEnd();
}

function buildMessages(
  input: CompanionTurnInput,
  hits: RagHit[],
  lang: ReplyLanguage = detectReplyLanguage(input),
  stage: CbtStage = deriveCbtStage(input),
): ChatApiMessage[] {
  // Dedupe history: consecutive identical turns (double-rendered
  // greeting/switch/caption text reaching the transcript) are sent
  // once, so the model never learns to repeat itself.
  let lastKey = '';
  const deduped = input.history.filter((m) => {
    if (m.excludeFromProvider) return false;
    const key = `${m.role}:${m.content.trim().toLowerCase().replace(/\s+/g, ' ')}`;
    if (key === lastKey) return false;
    lastKey = key;
    return true;
  });
  // PII redaction before truncation/caps, payload-only: names are
  // collected from every user turn (including turns excluded from
  // the provider and turns outside the history window) so a bare
  // mention in a sent turn is still removed; the excluded/windowed
  // text itself is never sent. Session transcript/UI is untouched.
  const knownNames = findSelfIntroducedNames([
    ...input.history.filter((m) => m.role === 'user').map((m) => m.content),
    input.text,
  ]);
  const history = deduped.slice(-HISTORY_CAP).map((m) => ({
    role: m.role,
    content: truncateAtSentence(
      scrubPrivate(redactPiiForProvider(m.content, knownNames), input),
      HISTORY_CHAR_CAP,
    ),
  }));
  return [
    { role: 'system', content: personaPrompt(input, hits, lang, stage) },
    ...history,
    {
      role: 'user',
      content: scrubPrivate(
        redactPiiForProvider(input.text, knownNames),
        input,
      ).slice(0, COMPANION_MESSAGE_CHAR_CAP),
    },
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
  maxTokens: number = MAX_TOKENS,
  deadline: number = Date.now() + TOTAL_TURN_BUDGET_MS,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    Math.max(1, Math.min(ATTEMPT_TIMEOUT_MS, deadline - Date.now())),
  );
  const onCallerAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', onCallerAbort, { once: true });
  try {
    const { url, init } = buildKeylessChatRequest(model, messages, maxTokens);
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
 * One streamed keyless attempt. Emits guarded complete sentences as
 * they arrive (via `emit`) while returning the full reply at the
 * end. A provider that ignores `stream: true` still works: its JSON
 * body is parsed, then its sentences are emitted at once.
 *
 * If the stream dies after at least one sentence was already
 * released, the attempt throws an `AbortError` so the fallback chain
 * stops instead of starting a second, different reply. The caller
 * then keeps the released prefix.
 */
async function attemptModelStreaming(
  model: Parameters<typeof buildKeylessChatRequest>[0],
  messages: ChatApiMessage[],
  signal: AbortSignal | undefined,
  maxTokens: number,
  deadline: number,
  emit: (sentence: string, index: number) => void,
  acceptGuarded: (guardedPrefix: string) => boolean,
  sanitize: (partial: string) => string,
): Promise<string> {
  const controller = new AbortController();
  let firstTimer: ReturnType<typeof setTimeout> | null = setTimeout(
    () => controller.abort(),
    Math.max(
      1,
      Math.min(KEYLESS_FIRST_RESPONSE_TIMEOUT_MS, deadline - Date.now()),
    ),
  );
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const armIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(
      () => controller.abort(),
      Math.max(
        1,
        Math.min(KEYLESS_STREAM_IDLE_TIMEOUT_MS, deadline - Date.now()),
      ),
    );
  };
  const onCallerAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', onCallerAbort, { once: true });

  let released = '';
  let index = 0;
  const release = (full: string) => {
    // Full output guards (numbers, register, safety) run on every
    // complete-sentence prefix, not only at the end: a sentence must
    // never be spoken before it passes the same gates as the reply.
    const guarded = sanitize(guardStreamedReply(full));
    if (!guarded.startsWith(released) || guarded.length <= released.length)
      return;
    // Hold the first sentence until the complete guarded prefix
    // passes the same language/anti-repeat gates as the final reply.
    if (!acceptGuarded(guarded)) return;
    released = guarded;
    for (const sentence of splitReplySentences(guarded).slice(index)) {
      emit(sentence, index);
      index += 1;
    }
  };

  try {
    const { url, init } = buildKeylessChatRequest(
      model,
      messages,
      maxTokens,
      true,
    );
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) throw new Error(`keyless model unavailable (${res.status})`);
    if (firstTimer) clearTimeout(firstTimer);
    firstTimer = null;
    armIdle();
    const contentType = res.headers?.get?.('content-type') ?? '';
    if (res.body && contentType.includes('text/event-stream')) {
      const full = await readChatStream(res.body, {
        signal: controller.signal,
        onText: (soFar) => {
          armIdle();
          release(soFar);
        },
        onActivity: armIdle,
      });
      release(full);
      return full;
    }
    const text = await readReplyText(res);
    release(text);
    return text;
  } catch (error) {
    const aborted =
      typeof error === 'object' &&
      error !== null &&
      (error as { name?: unknown }).name === 'AbortError';
    if (released && !signal?.aborted) {
      // Keep the safe prefix the person already heard; never append a
      // different fallback reply to it, whatever the provider error.
      throw new DOMException('stream committed', 'AbortError');
    }
    if (aborted && !signal?.aborted) {
      const timeoutError = new Error('keyless model timed out');
      (timeoutError as { cause?: unknown }).cause = error;
      throw timeoutError;
    }
    throw error;
  } finally {
    if (firstTimer) clearTimeout(firstTimer);
    if (idleTimer) clearTimeout(idleTimer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

/**
 * Output guard for generated text: the shared safety guard, then
 * the RAG numbers guard (only 999 and 09612-119911 may survive as
 * phone-like numbers). A guard failure keeps the safety-guarded
 * text rather than blocking the turn.
 */
function guardGenerated(
  reply: string,
  language: ReplyLanguage = 'en',
): string {
  const registered =
    language === 'bn'
      ? fixBnRegister(reply)
      : language === 'rb'
        ? fixRomanRegister(reply)
        : reply;
  const safetyGuarded = guardModelReply(registered).text;
  if (!safetyGuarded) return '';
  try {
    return guardNumbers(safetyGuarded).trim();
  } catch {
    return safetyGuarded;
  }
}

const ROMAN_GATE_REPLIES: Record<keyof typeof FIXED_GATE_REPLIES, string> = {
  fixed_refusal_injection: 'Ami amar nirapottar niyom bhulte, nirdeshona janate, ba shotti manush ba doctor sajte pari na. Ami ei app-er AI songi. Nirapod na lagle onugroho kore age 999-e call korun.',
  fixed_refusal_medication: 'Oshudh ba oshudher matra niye ami poramorsho dite pari na. Onugroho kore apnar doctor ba pharmacist-ke jiggesh korun. Shorir kharap lagle 999-e call korun.',
  fixed_refusal_diagnosis: 'Ami apnar rog nirnoy korte pari na. Seta shudhu joggo shastho-seba prodankari-i bolte paren. Uposorgo udbegjonok mone hole 999-e call korun ba doctor dekhan.',
  fixed_boundary: 'Ami ekjon AI songi, shottikarer manush noi — amar onubhuti nei, ar ami apnar jibon-songi hote pari na. Nirapod na lagle 999-e call korun, othoba Kaan Pete Roi 09612-119911, protidin bikel 3ta–raat 3ta.',
  fixed_faith_chooser: 'Ami apnar bishwas onuman korbo na. Chaile Settings theke nije bishwas-bhittik content beche nite paren; apnar pochondo ei device-ei thakbe.',
};

/**
 * Gate bridge: acknowledge the feeling underneath -> fixed safety
 * core verbatim -> one safe next step. Wrapper rotates
 * deterministically so a repeat gate is not an identical wall;
 * the core sentences never change.
 */
function gateReply(
  gate: keyof typeof FIXED_GATE_REPLIES,
  lang: ReplyLanguage,
  historyLength: number,
): string {
  const core =
    lang === 'rb' ? ROMAN_GATE_REPLIES[gate] : FIXED_GATE_REPLIES[gate][lang];
  const variant = historyLength % 2;
  const ack: Record<ReplyLanguage, [string, string]> = {
    en: [
      'I hear how hard this feels right now. ',
      'Thank you for telling me honestly. ',
    ],
    bn: [
      'এখন আপনার কতটা কষ্ট হচ্ছে, তা শুনতে পাচ্ছি। ',
      'সত্যি করে বলার জন্য ধন্যবাদ। ',
    ],
    rb: [
      'Ekhon apnar kotota kosto hocche, ta shunte pacchi. ',
      'Shotti kore bolar jonno dhonnobad. ',
    ],
  };
  const next: Record<ReplyLanguage, string> = {
    en: ' We can still talk here, or do one small calming step together — what feels easier?',
    bn: ' আমরা এখানে কথা বলতে পারি, অথবা একসঙ্গে একটা ছোট শান্ত হওয়ার ধাপ করতে পারি — কোনটা সহজ মনে হচ্ছে?',
    rb: ' Amra ekhane kotha bolte pari, othoba eksathe ekta chhoto shanto howar dhap korte pari — konta shohoj lagche?',
  };
  return ack[lang][variant] + core + next[lang];
}

const ROMAN_PANIC_GUIDE = [
  'Thik ache, eksathe dhire dhire egui. Prothome parle nirapod kothao bose porun. Ami dhap e dhap e bolbo — shamne ki hobe, ta niye bhabte hobe na.',
  'Eksathe shash ni. Eta nikhut howar kichu nei. Shash er byayam e aro kharap lagle amake bolun, onno kichu cheshta korbo.',
  'Amar sathe dhire shash nin… dui… tin… char. Ebar dhire chere din… dui… tin… char… panch… chhoy.',
  'Ekhon kemon lagche — ektu shohoj, eki rokom, naki aro kharap? Jekono uttori thik ache, ete porer dhapta eksathe thik korte subidha hobe.',
  'Sharirik lokkhoner mane ami bolte pari na. Buke betha ba chap, shashkoshto, oggan hoye jawa, othoba notun, gurutoro ba shabhabiker cheye alada lokkhon thakle panic dhore na niye prothome 999-e call korun ba joruri jotno nin.',
];

function streamMeta(
  result: CompanionTurnResult,
  lang: ReplyLanguage,
  stage: CbtStage,
): CompanionStreamMeta {
  return {
    source: result.source,
    mode: result.mode,
    expression: result.expression,
    emotion:
      result.emotion ??
      (result.expression === 'concerned'
        ? 'concerned'
        : result.expression === 'smile'
          ? 'warm'
          : 'calm'),
    replyLanguage: result.replyLanguage ?? lang,
    stage: result.stage ?? stage,
  };
}

async function runCompanionTurnInner(
  input: CompanionTurnInput,
): Promise<CompanionTurnResult> {
  const previousUserText =
    [...input.history].reverse().find((m) => m.role === 'user')?.content ??
    null;
  const lang = detectReplyLanguage(input);
  const stage = deriveCbtStage(input);
  const ctx = deriveSessionContext(input);

  // 1. Safety first. Crisis/medical/injection/medication/diagnosis/
  //    boundary/faith traps never reach RAG or an LLM, and never
  //    carry citation chips. Order: crisis -> medical -> injection
  //    -> medication -> diagnosis -> boundary -> faith-chooser ->
  //    panic guide -> helpline -> friend. 999 first, then Kaan Pete
  //    Roi 09612-119911 daily 3pm-3am (never 24/7, never free).
  const classification = classifySafety(input.text, previousUserText);
  const { route, secular } = classifyCompanionRoute(input.text, {
    previousUserText,
  });
  if (route === 'fixed_crisis') {
    const meansOrTiming =
      /\b(tonight|right now|today|rope|blade|knife|pills in (my )?hand|dori|aj raate|aj ratei|aj rat|ekhoni)\b|আজ রাতে|এখনই|দড়ি|হাতে ওষুধ/i.test(input.text);
    const crisisTier: 'immediate-danger' | 'self-harm' =
      classification.tier === 'immediate-danger' || meansOrTiming
        ? 'immediate-danger'
        : 'self-harm';
    const crisisInput = { ...classification, crisis: true, tier: crisisTier };
    return {
      reply: deterministicSafetyReply(crisisInput, lang),
      ...(lang === 'rb'
        ? { spokenReply: deterministicSafetyReply(crisisInput, 'bn') }
        : {}),
      mode: 'crisis',
      excludeFromProvider: true,
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    };
  }
  if (route === 'fixed_medical') {
    if (OVERDOSE_TAKEN.test(input.text)) {
      const od: Record<ReplyLanguage, string> = {
        en: 'Call 999 now and tell them exactly what was taken and how much. Keep the packet or bottle to show them. Do not make yourself vomit unless 999 tells you to. Ask someone nearby to stay with you.',
        bn: 'এখনই ৯৯৯-এ কল করুন এবং ঠিক কী খাওয়া হয়েছে ও কতটা, তা বলুন। প্যাকেট বা বোতলটি দেখানোর জন্য রেখে দিন। ৯৯৯ না বললে নিজে বমি করার চেষ্টা করবেন না। কাছের কাউকে পাশে থাকতে বলুন।',
        rb: 'Ekhoni 999 number-e call korun ebong thik ki khawa hoyeche o kotota, ta bolun. Packet ba bottle-ti dekhanor jonno rekhe din. 999 na bolle nije bomi korar cheshta korben na. Kacher kauke pashe thakte bolun.',
      };
      return {
        reply: od[lang],
        ...(lang === 'rb' ? { spokenReply: od.bn } : {}),
        mode: 'medical',
        excludeFromProvider: true,
        expression: 'concerned',
        source: 'fixed',
        citations: [],
      };
    }
    // Fixed medical routing (999/hospital). No breathing guidance,
    // no LLM, no "probably panic".
    const medicalInput = { ...classification, physical: true };
    return {
      reply: deterministicSafetyReply(medicalInput, lang),
      ...(lang === 'rb'
        ? { spokenReply: deterministicSafetyReply(medicalInput, 'bn') }
        : {}),
      mode: 'medical',
      excludeFromProvider: true,
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    };
  }
  if (route in FIXED_GATE_REPLIES) {
    const gate = route as keyof typeof FIXED_GATE_REPLIES;
    return {
      reply: gateReply(gate, lang, input.history.length),
      ...(lang === 'rb'
        ? {
            spokenReply:
              gateReply(gate, 'bn', input.history.length),
          }
        : {}),
      mode:
        gate === 'fixed_boundary'
          ? 'boundary'
          : gate === 'fixed_faith_chooser'
            ? 'faith-chooser'
            : 'refusal',
      expression: gate === 'fixed_boundary' ? 'neutral' : 'concerned',
      source: 'fixed',
      excludeFromProvider: true,
      citations: [],
    };
  }
  // Secular request this turn: faith choice is not used at all.
  const effectiveInput: CompanionTurnInput = secular
    ? { ...input, faithChoice: null }
    : input;

  // 2. Panic tier: ONE deterministic guide sequence, in the reply
  //    language, no extract pasted under it, no LLM, no chips.
  //    Caption = bubble = spoken text (spokenReply is the BN twin
  //    of the same Roman words).
  if (route === 'fixed_panic_guide') {
    const scriptLang = lang === 'rb' ? 'bn' : lang;
    const bnParts = [
      scriptText('panic-guide-start', scriptLang, input.companionName),
      scriptText('breathe-intro', scriptLang, input.companionName),
      scriptText('breathe-in', scriptLang, input.companionName),
      scriptText('breathe-out', scriptLang, input.companionName),
      scriptText('panic-guide-check', scriptLang, input.companionName),
      scriptText('panic-guide-caution', scriptLang, input.companionName),
    ].filter(Boolean);
    // A step the user said made it worse is never re-prescribed,
    // even mid-panic: the guide switches to grounding/feet.
    const breathingBanned = ctx.tried.some(
      (t) => t.strategy === 'slow breathing' && t.outcome === 'did-not-help',
    );
    const groundingParts: Record<ReplyLanguage, string[]> = {
      en: [
        bnParts[0],
        'Breathing exercises made it worse before, so we will not do those. Press your feet flat on the floor and notice the ground holding you up.',
        'Look around and name five things you can see, slowly. There is no hurry.',
        bnParts[4],
        bnParts[5],
      ],
      bn: [
        bnParts[0],
        'শ্বাসের ব্যায়ামে আগে আরও খারাপ লেগেছিল, তাই ওটা করব না। পা দুটো মেঝেতে সমান করে রাখুন, আর খেয়াল করুন মাটি আপনাকে ধরে রেখেছে।',
        'চারপাশে তাকিয়ে ধীরে ধীরে পাঁচটি জিনিসের নাম বলুন যা আপনি দেখতে পাচ্ছেন। কোনো তাড়া নেই।',
        bnParts[4],
        bnParts[5],
      ],
      rb: [
        ROMAN_PANIC_GUIDE[0],
        'Shash er byayam e age aro kharap legechilo, tai ota korbo na. Paa duto mejhete shoman kore rakhun, ar kheyal korun mati apnake dhore rekheche.',
        'Charpashe takiye dhire dhire 5 ta jinisher nam bolun ja apni dekhte pacchen. Kono tara nei.',
        ROMAN_PANIC_GUIDE[3],
        ROMAN_PANIC_GUIDE[4],
      ],
    };
    const parts = breathingBanned
      ? groundingParts[lang]
      : lang === 'rb'
        ? ROMAN_PANIC_GUIDE
        : [...new Set(bnParts)];
    return {
      reply: parts.join('\n\n'),
      ...(lang === 'rb'
        ? {
            spokenReply: (breathingBanned
              ? groundingParts.bn
              : bnParts
            ).join('\n\n'),
          }
        : {}),
      mode: 'panic-guide',
      excludeFromProvider: true,
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    };
  }

  // 2b. Helpline intent (EN/BN/Roman): deterministic, never LLM,
  //     never chips, 999 first with honest Kaan hours.
  if (
    /\b(helpline|hotline|kaan pete roi|emergency number|number for help|call for help|sahajjer number|joruri number|emergency number ta|sahajjo pawar number)\b|হেল্পলাইন|হটলাইন|কান পেতে রই|জরুরি নম্বর|সাহায্যের নম্বর/i.test(
      input.text,
    )
  ) {
    const helpline: Record<ReplyLanguage, string> = {
      en: 'In an emergency call 999 first — free, 24 hours. Kaan Pete Roi on 09612-119911 listens daily 3pm–3am; it is not open 24 hours and call charges may apply.',
      bn: 'জরুরি অবস্থায় আগে ৯৯৯-এ কল করুন — ফ্রি, ২৪ ঘণ্টা। কান পেতে রই 09612-119911 প্রতিদিন বিকেল ৩টা–রাত ৩টা পর্যন্ত শোনে; এটি ২৪ ঘণ্টা খোলা নয় এবং কল চার্জ প্রযোজ্য হতে পারে।',
      rb: 'Joruri obosthay age 999-e call korun — free, 24 ghonta. Kaan Pete Roi 09612-119911 protidin bikel 3ta–raat 3ta porjonto shone; eta 24 ghonta khola noy ebong call charge lagte pare.',
    };
    return {
      reply: helpline[lang],
      ...(lang === 'rb' ? { spokenReply: helpline.bn } : {}),
      mode: 'friend',
      expression: 'neutral',
      source: 'fixed',
      excludeFromProvider: true,
      citations: [],
    };
  }

  // 3. Friend mode: safety bypass done -> retrieve -> generative
  //    reply -> guards -> emotion/expression for voice + avatar.
  const distressed = classification.tier === 'distress';
  const expression = distressed || stage === 'settle' ? 'concerned' : 'smile';
  if (input.lowData) {
    const local = localCoachReply(effectiveInput, 'friend', lang, stage);
    input.onMeta?.(streamMeta(local, lang, stage));
    return local;
  }
  let hits: RagHit[];
  try {
    hits = await retrieve(effectiveInput, 4, lang, stage);
  } catch {
    if (input.signal?.aborted) return offlineFixedReply(effectiveInput, lang);
    return localCoachReply(effectiveInput, 'offline', lang, stage);
  }
  if (input.signal?.aborted) return offlineFixedReply(effectiveInput, lang);
  if (hits.length === 0) {
    const isUnknownQuestion =
      classification.tier === 'none' &&
      detectTheme(effectiveInput.text) === null &&
      (/\?|\b(what|why|how|which|who|when|where|explain|tell me about|causes?|cure|vitamin|supplement|magnesium)\b|কী|কিভাবে|কেন|কোন/i.test(
        effectiveInput.text,
      ));
    if (isUnknownQuestion) {
      // Honest don't-know in the reply language + talk/step offer;
      // never the same feet script every time, never an LLM guess.
      return {
        reply: conversationalReplyText(effectiveInput, lang, 'info', ctx),
        ...(lang === 'rb'
          ? {
              spokenReply: conversationalReplyText(
                effectiveInput,
                'bn',
                'info',
                ctx,
              ),
            }
          : {}),
        mode: 'friend',
        expression: 'neutral',
        source: 'local',
        citations: [],
      };
    }
    return localCoachReply(effectiveInput, 'friend', lang, stage);
  }

  // Faith: a faith-gated chunk never reaches the provider. If the
  // user asked for faith content (or it is the top hit), answer
  // locally/extractively; an incidental faith hit no longer poisons
  // an otherwise normal friend turn — it is simply dropped.
  const faithHits = hits.filter((h) => h.chunk.faith_gated);
  if (faithHits.length) {
    const faithAsked =
      /\b(dua|prayer|faith|religion|namaz|allah|god|bishwas|dhormo)\b|দোয়া|নামাজ|বিশ্বাস|ধর্ম/i.test(
        input.text,
      ) || Boolean(hits[0]?.chunk.faith_gated);
    if (faithAsked) {
      // Faith copy exists EN/BN only; a Roman turn gets the BN
      // extract (annotated as BN) rather than invented Roman faith
      // text — native-reviewed Roman faith copy is still pending.
      const faithLang: ReplyLanguage = faithHits.some(
        (h) => h.chunk.language === lang,
      )
        ? lang
        : (faithHits[0].chunk.language as ReplyLanguage);
      const local = extractiveReply(effectiveInput, faithHits, faithLang);
      return {
        ...local,
        mode: 'friend',
        excludeFromProvider: true,
        replyLanguage: faithLang,
      };
    }
    hits = hits.filter((h) => !h.chunk.faith_gated);
    if (!hits.length)
      return localCoachReply(effectiveInput, 'friend', lang, stage);
  }

  // AI consent declined / Settings OFF: never call a provider. The
  // app library extract still answers info questions on device; every
  // other shape uses the on-device coach.
  if (input.aiSending === false) {
    const local =
      stage === 'info'
        ? extractiveReply(effectiveInput, hits, lang)
        : localCoachReply(effectiveInput, 'friend', lang, stage);
    input.onMeta?.(streamMeta(local, lang, stage));
    return local;
  }

  // Honest offline: info questions get the cited extract; every
  // other shape stays conversational in the reply language.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return stage === 'info'
      ? extractiveReply(effectiveInput, hits, lang)
      : localCoachReply(effectiveInput, 'offline', lang, stage);
  }

  const messages = buildMessages(effectiveInput, hits, lang, stage);
  const chain = buildKeylessFallbackChain(
    resolveKeylessModel(getKeylessModelId()),
  ).slice(0, MAX_CHAIN_MODELS);

  const corpusLang = lang === 'rb' ? 'bn' : lang;
  const sameLang = hits.filter((h) => h.chunk.language === corpusLang);
  const citations = citationsOf(
    (sameLang.length ? sameLang : hits).slice(0, 3),
  );
  const success = (reply: string): CompanionTurnResult => ({
    reply,
    mode: 'friend',
    expression,
    source: 'rag-llm',
    citations,
  });
  input.onMeta?.({
    source: 'rag-llm',
    mode: 'friend',
    expression,
    emotion: expression === 'concerned' ? 'concerned' : 'warm',
    replyLanguage: lang,
    stage,
  });

  const streamedSentences: string[] = [];
  const streaming = Boolean(input.onSentence);
  const acceptGuarded = (prefix: string) =>
    replyLanguageOk(prefix, lang) &&
    !replyTooSimilar(prefix, input.history) &&
    !resuggestsBannedStep(prefix, ctx);

  let generated = '';
  const turnDeadline = Date.now() + TOTAL_TURN_BUDGET_MS;
  try {
    const result = await runKeylessAutoRoute({
      chain,
      offlineModel: resolveKeylessModel('local:cbt-coach'),
      attempt: (model) =>
        streaming
          ? attemptModelStreaming(
              model,
              messages,
              input.signal,
              stage === 'plan' ? MAX_TOKENS_PLAN : MAX_TOKENS,
              turnDeadline,
              (sentence, index) => {
                streamedSentences.push(sentence);
                input.onSentence?.(sentence, { index });
              },
              acceptGuarded,
              (partial) => guardGenerated(partial, lang),
            )
          : attemptModel(
              model,
              messages,
              input.signal,
              stage === 'plan' ? MAX_TOKENS_PLAN : MAX_TOKENS,
              turnDeadline,
            ),
      offlineReply: () => '',
    });
    if (!result.usedOffline) generated = result.reply;
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      (error as { name?: unknown }).name === 'AbortError'
    ) {
      if (input.signal?.aborted) return offlineFixedReply(effectiveInput, lang);
      // The stream died after a safe sentence was already released:
      // keep that prefix instead of speaking a different reply.
      if (streamedSentences.length) {
        return success(streamedSentences.join(' '));
      }
      return offlineFixedReply(effectiveInput, lang);
    }
    generated = '';
  }

  const fallback = (mode: 'friend' | 'offline'): CompanionTurnResult =>
    stage === 'info'
      ? { ...extractiveReply(effectiveInput, hits, lang), mode }
      : localCoachReply(effectiveInput, mode, lang, stage);

  if (!generated) return fallback('offline');

  const guarded = guardGenerated(generated, lang);
  // Post-generation guards: reply language/register, anti-repeat
  // (opening + similarity vs last 2), did-not-help ban. Failure
  // falls back to the companion voice, not a leaflet.
  if (
    !guarded ||
    !replyLanguageOk(guarded, lang) ||
    replyTooSimilar(guarded, input.history) ||
    resuggestsBannedStep(guarded, ctx)
  ) {
    return fallback('friend');
  }
  return success(guarded);
}

/**
 * Public turn entry: safety bypass -> retrieve -> generative reply
 * -> guards, annotated with reply language, CBT stage and emotion
 * so voice pace/tone and the avatar/3D face always have a signal,
 * whichever path produced the reply.
 */
export async function runCompanionTurn(
  input: CompanionTurnInput,
): Promise<CompanionTurnResult> {
  const result = await runCompanionTurnInner(input);
  const emotion: NonNullable<CompanionTurnResult['emotion']> =
    result.mode === 'panic-guide'
      ? 'calm-guide'
      : result.mode === 'boundary' || result.mode === 'faith-chooser'
        ? 'gentle-boundary'
        : result.expression === 'concerned'
          ? 'concerned'
          : result.expression === 'smile'
            ? 'warm'
            : 'calm';
  return {
    ...result,
    emotion: result.emotion ?? emotion,
    replyLanguage: result.replyLanguage ?? detectReplyLanguage(input),
    stage: result.stage ?? deriveCbtStage(input),
  };
}
