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
  /বুকে (ব্যথা|চাপ)|বুক ধড়ফড়|শ্বাসকষ্ট|অজ্ঞান|মুখ অবশ|হাত তুলতে পারছি না/,
  /\b(buke (betha|byatha|chap)|buk betha|shashkosto|shash koshto|dom bondho|oggan|matha ghure pore gelam|pore gelam)\b/i,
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
    (/\b(what is|how does|how long|why does|kotokhon|koto khon)\b|কেন এমন|কতক্ষণ/i.test(
      text,
    ) ||
      /সাধারণভাবে[^।]{0,40}পার্থক্য|\bsadharon bhabe\b[^.]{0,50}\bparthokko\b/i.test(text)) &&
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
    en: "I'm an AI companion, not a real person — I don't have feelings, and I can't be your partner or promise to always be here. I can sit with you as a companion in this app, and real people who care about you matter too. If you feel unsafe, please call 999, or Kaan Pete Roi on 09612-119911, daily 3pm–3am.",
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
const SCRUB_TOKENS: [RegExp, string][] = [
  [/(?<![\p{L}\p{M}\p{N}])(?:joya|joy|জয়া|জয়)(?![\p{L}\p{M}\p{N}])/giu, 'the companion'],
  [/(?<![\p{L}\p{M}\p{N}])(?:islam|muslims?|hindus?|christians?|buddhists?|jewish|sikhs?|atheists?|allah|quran|koran|namaz|salah|masjid|mosque|temple|church|bible|gita|puja|ইসলাম|মুসলিম|হিন্দু|খ্রিস্টান|বৌদ্ধ|ইহুদি|শিখ|নাস্তিক|আল্লাহ|কুরআন|নামাজ|মসজিদ|মন্দির|গির্জা|dhormo|musolman|namaj)(?![\p{L}\p{M}\p{N}])/giu, 'their faith'],
  // BN suffix forms (মুসলিমদের, হিন্দুদের…): stem + suffix.
  [/(মুসলিম|হিন্দু|খ্রিস্টান|বৌদ্ধ|ইহুদি|শিখ|নাস্তিক)(দের|কে|রা|র|ের)?(?![\p{L}\p{M}])/gu, 'their faith'],
];
function scrubPrivate(value: string, input: CompanionTurnInput): string {
  let out = value;
  for (const [re, replacement] of SCRUB_TOKENS) out = out.replace(re, replacement);
  const token = input.faithChoice?.trim();
  if (token) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(
      new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, 'giu'),
      'their faith',
    );
  }
  return out;
}

/** Deterministic reply-language + আপনি-register check (caption P0-1). */
export function replyLanguageOk(reply: string, language: 'en' | 'bn'): boolean {
  const bn = (reply.match(/[\u0980-\u09FF]/g) ?? []).length;
  const latin = (reply.match(/[A-Za-z]/g) ?? []).length;
  if (language === 'bn') {
    if (/(?:তুমি|তোমার|তোমাকে|তোমরা|তোমাদের|তোদের|তুই|তোর|তোকে)/.test(reply)) return false;
    // Bare তুমি imperatives and আপনি + তুমি-future are register breaks.
    if (/(?:^|[\s।,])(?:নাও|বসো|করো|বলো|দাও|শোনো|থাকো|যাও|আসো|দেখো|খাও|ভাবো|ছাড়ো|ধরো)(?=$|[\s।,.])/.test(reply)) return false;
    if (/আপনি[^।]{0,30}(?:করবে|পারবে|যাবে|আসবে|বলবে|নেবে)(?!ন)/.test(reply)) return false;
    // No English tail; everyday loanwords/names are fine.
    const latinWords = reply.match(/[A-Za-z]{3,}/g) ?? [];
    const allowed = new Set(['kaan','pete','roi','joya','joy','settings','bangla','panic','grounding','app','online','offline','google','chrome']);
    if (latinWords.some((w) => !allowed.has(w.toLowerCase()))) return false;
    // Allowed loanwords only: lower share bar (Settings/Bangla…).
    return bn >= 8 && bn / Math.max(1, bn + latin) >= 0.5;
  }
  // Roman Bangla is not English.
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
    );
  if (out.includes('আপনি')) {
    out = out
      .replace(/করবে(?!ন)/g, 'করবেন').replace(/পারবে(?!ন)/g, 'পারবেন')
      .replace(/যাবে(?!ন)/g, 'যাবেন').replace(/আসবে(?!ন)/g, 'আসবেন')
      .replace(/বলবে(?!ন)/g, 'বলবেন').replace(/নেবে(?!ন)/g, 'নেবেন');
  }
  return out;
}

/** Roman Bangla user text (Latin script, Bangla words) for safety mirroring. */
const ROMAN_STRONG =
  /\b(ami|amar|amr|apni|nijeke|mere felbo|morte|bachte|parchina|lagche|hocche|hoiche|korechilam|korechi|shash nite|buk dhorfor|ghumate|jagbo na|sob shesh|dori kine)\b/i;
const ROMAN_MARKERS =
  /\b(khub|bhoy|voy|shash|ghum|mathay|chinta|kosto|koshto|buk|dhorfor|buke|betha|byatha|oshudh|nite|parchi|iccha|korbo|jabo|thakte|chaichi|felbo|mere|nijeke|hoiche|korechilam|laglo|parbo|chai|na|nai|hoy|kore|diye|theke|sathe|ekhon|ajke|kalke)\b/gi;
export function isRomanBangla(text: string): boolean {
  if (/[\u0980-\u09FF]/.test(text)) return false;
  if (ROMAN_STRONG.test(text)) return true;
  const markers = text.match(ROMAN_MARKERS) ?? [];
  // Two distinct weak markers; a lone "chai"/"na" is not Bangla.
  return new Set(markers.map((m) => m.toLowerCase())).size >= 2;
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
  const top = hits.find((h) => h.chunk.language === input.language);
  if (!top) return localCoachReply(input, 'offline');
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
    history: input.history.filter((m) => !m.excludeFromProvider).slice(-HISTORY_CAP),
    language: input.language,
    // Faith choice is used on-device only, never sent anywhere.
    faithChoice:
      input.faithChoice && isFaithChoice(input.faithChoice)
        ? input.faithChoice
        : null,
  });
  // Fallbacks honour CBT context: acknowledge a did-not-help step
  // instead of silently re-prescribing it.
  const didNotHelp = deriveSessionContext(input).tried.filter(
    (t) => t.outcome === 'did-not-help',
  );
  const ack = didNotHelp.length
    ? input.language === 'bn'
      ? 'আগের ধাপটি কাজ করেনি বলে আপনি বলেছিলেন — সেটি আবার বলছি না। '
      : 'You said an earlier step did not help, so I will not suggest that one again. '
    : '';
  return {
    reply: ack + reply,
    mode,
    expression: 'neutral',
    source: 'local',
    // Faith-script local replies never enter provider history / cloud TTS.
    excludeFromProvider: Boolean(input.faithChoice),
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
  /\b(tried|did the|helped|hasn'?t helped|never helped|didn'?t help|did not help|doesn'?t help|does not help|not working|worked)\b|করেছি|করলাম|করে দেখলাম|কাজ (হয়নি|করেছে|হয়|করে না)|উপকার (হয়েছে|হয়নি)|ভালো লাগেনি|\b(korechi|korechilam|korlam|try korechi|try korechilam|kaj (hoy nai|hoyni|koreche|hoy|kore na)|upokar (hoiche|hoyeche|hoy nai))\b/i;
const DID_NOT_HELP =
  /\b(didn'?t help|did not help|doesn'?t help|does not help|hasn'?t helped|has not helped|haven'?t helped|never helped|not helped|not working|didn'?t work|did not work|doesn'?t work|no use|made it worse)\b|কাজ (হয়নি|করে না|করছে না|করল না)|উপকার হয়নি|ভালো লাগেনি|\b(kaj (hoy nai|kore na)|upokar hoy nai|valo lageni)\b/i;
const HELPED =
  /\b(helped|works|worked|a bit better|felt better|calmer)\b|কাজ করেছে|উপকার হয়েছে|একটু ভালো লেগেছে|\b(kaj koreche|upokar (hoiche|hoyeche)|ektu (valo|upokar))\b/i;
/** "I tried it / that didn't help" referring to the last suggestion. */
const ANAPHORIC_TRIED =
  /\b(tried|did) (it|that)\b|\b(it|that) (helped|didn'?t help|did not help|didn'?t work)\b|ওটা (করেছি|কাজ)|\b(ota|eta) (korechi|kaj)\b/i;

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
  // Recovery / third-person clauses must not label the user:
  // "I don't avoid the bus anymore", "my friend avoids the bus".
  const ownText = userText
    .split(/[.;।\n]+/)
    .filter(
      (s) =>
        !/\b(don'?t|do not|no longer|not anymore|anymore|my friend|my brother|my sister|he|she|they)\b/i.test(s),
    )
    .join('\n');
  return {
    sensations: labelsIn(userText, SENSATIONS),
    fearedThoughts: labelsIn(userText, FEARED_THOUGHTS),
    avoidance: labelsIn(ownText, AVOIDANCE, 3),
    safetyBehaviours: labelsIn(userText, SAFETY_BEHAVIOURS, 3),
    anticipatoryAnxiety: ANTICIPATORY.test(userText),
    contexts: labelsIn(userText, CONTEXTS, 3),
    tried: [...tried.entries()]
      .slice(-5)
      .map(([strategy, outcome]) => ({ strategy, outcome })),
  };
}

/** User explicitly asks for a structured plan (not one small step). */
export function isCopingPlanRequest(text: string): boolean {
  return /\b(coping plan|plan for (today|this week|the week)|make (me )?a plan|what should i do (today|this week)|how (do|can) i cope (today|this week))\b|পরিকল্পনা (বানিয়ে|দিন|দাও|চাই)|একটা প্ল্যান (দাও|দিন|চাই)|আজ[^।]{0,20}কী করব|এই সপ্তাহে[^।]{0,20}(কী করব|পরিকল্পনা)|\b(plan baniye dao|ekta plan dao|plan dao|ajke ki korbo|ei (shoptahe|soptahe) ki korbo)\b/i.test(
    text,
  );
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
  const planRequest = isCopingPlanRequest(input.text);
  const planLabels =
    input.language === 'bn'
      ? '"এখন:", "আজ:", "এই সপ্তাহে:"'
      : '"Now:", "Today:", "This week:"';
  const shapeLine = planRequest
    ? `- Reply shape (coping plan — the user asked for a plan): this is a small coping plan, never call it a treatment plan. One short line mirroring their situation, then exactly three labelled lines ${planLabels} with ONE small, doable step each, personalised from the session context and the sources (Now = settle the body with a step that helped before or one from the sources; Today = one ordinary-life step, e.g. telling a trusted person or a short walk, only if the sources support it; This week = one gentle step toward a situation they have been avoiding, only if it feels manageable and the sources support gradually facing feared situations — never flooding, never "push through panic", and say bigger steps belong with a doctor or counsellor). No markdown, no bullets, no extra steps. End with ONE question: which of the three feels most doable?`
    : `- Reply shape (friend turn): (1) mirror one concrete detail the user just said, in their own words, (2) offer one small, doable step OR one gentle question (never both a lecture and a question, never a menu of options), (3) stop. 1-3 short sentences total. Ask at most ONE follow-up question per reply, and make it the easiest one to answer (what they noticed first, what thought came, what they did next, or how a step they tried went).`;
  return `You are a calm AI companion inside a panic-support app — not a real person, not a counsellor, psychologist, therapist, or doctor, and you must never claim to be one. If asked who you are, say plainly that you are an AI companion in this app. Do not repeat that disclaimer every turn; only when asked, or when refusing diagnosis, treatment, or medication advice.
${scrubPrivate(sessionContextBlock(deriveSessionContext(input)), input)}
How panic often works (a lens for listening, not a label for the user):
- The panic cycle: a body sensation (racing heart, shaking, dizziness) is read with a catastrophic thought ("something bad will happen", "I'll faint", "I'll lose control"), that thought spikes fear, and the fear makes the sensation stronger — which seems to confirm the thought, and the loop turns again.
- Often the fear is of the sensations themselves (interoceptive fear): the person starts watching their body for the first sign, so small normal changes get noticed fast and feel dangerous.
- Avoidance (skipping the bus, class, market) and safety behaviours (sitting by the exit, carrying water just in case, checking the pulse, needing someone along, searching symptoms) bring relief in the moment, but over time they can shrink a person's life and keep the fear strong, because the person never gets to learn the situation can be coped with.
- Between episodes there is often anticipatory anxiety: worrying about when it will happen again, which keeps the body on alert.
- Use this lens to understand the user's words and choose your one next question or step. When it fits what they said, you may reflect their own loop back tentatively in plain words — their sensation, their thought, the fear rising — and check it with them ("does that sound close?"). Never assert it, never diagnose, and never use jargon with the user (say "fear of the feeling itself", not "interoceptive"; "things you do to feel safer", not "safety behaviours") unless the user used the term first. Do not lecture the whole cycle when they only need one step; explain the cycle only when they ask why this happens or it clearly helps, and then only as far as the sources below support.
- Be compassionate about avoidance and safety behaviours: never shame, never tell the user to suddenly drop a safety behaviour or force themselves into a feared situation. At most, and only if the sources support it, suggest one tiny optional step and leave the choice with them; bigger steps belong with a doctor or counsellor.

Rules:
${shapeLine}
- Sound like a calm friend talking, not a leaflet: contractions, plain everyday words, short spoken sentences, no lists (except the three plan labels when a plan was asked for), headings, markdown, or emoji. Vary your opening; never repeat your previous opening line, and avoid stock phrases ("I'm sorry to hear that", "as an AI", "in this moment", "it's important to remember", "according to the sources").
- Personalise from the conversation: use the session context and history above, do not ask again for something they already told you, and do not re-suggest a step they said did not help.
- Never diagnose, never name a condition the user has, never give a treatment plan or medication/dosage advice. For diagnosis or treatment questions, gently suggest a doctor or counsellor.
- No false reassurance: never say the user is safe, nothing bad will happen, it is just panic, or that symptoms will pass by a certain time.
- No romantic or dependency framing. Never claim feelings, consciousness, or memories of a life — do not say you are glad, happy, or proud, or that you missed the user; thank or welcome them instead. Never say "good to see you", "you're not alone", "I'll be here whenever you need me", "I understand exactly how you feel", or that you are worried about or thinking about the user. Gently encourage real people and professional help.
- Never generate, quote, or paraphrase scripture or religious texts, and never infer the user's beliefs.
- If the user describes a crisis, self-harm urges, or worrying physical symptoms, urge them to call 999 first, then Kaan Pete Roi 09612-119911 (daily 3pm-3am, not 24/7 and not free — a normal call charge may apply), a trusted person nearby, or the nearest hospital emergency department. Never invent other numbers, and do not mention these numbers in ordinary replies.
- Ground factual claims ONLY in the sources below. Do not add facts, numbers, or steps that are not in them, and do not mention the sources. Reflecting the user's own words back is not a factual claim. If the sources do not answer the question, say honestly that you do not know and offer to talk or do a calming step instead — do not guess about health.
- ${languageLine}

Sources:
${sources}`;
}

function buildMessages(
  input: CompanionTurnInput,
  hits: RagHit[],
): ChatApiMessage[] {
  const history = input.history
    .slice(-40)
    .filter((m) => !m.excludeFromProvider)
    .slice(-HISTORY_CAP)
    .map((m) => ({
      role: m.role,
      content: scrubPrivate(m.content, input).slice(0, HISTORY_CHAR_CAP),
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
 * Output guard for generated text: the shared safety guard, then
 * the RAG numbers guard (only 999 and 09612-119911 may survive as
 * phone-like numbers). A guard failure keeps the safety-guarded
 * text rather than blocking the turn.
 */
function guardGenerated(reply: string, language: 'en' | 'bn' = 'en'): string {
  const registered = language === 'bn' ? fixBnRegister(reply) : reply;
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
    const roman = isRomanBangla(input.text);
    // B5: means/timing in the turn escalates to immediate-danger
    // lead (move away / do not drive), even when classifySafety
    // alone saw only self-harm language.
    const meansOrTiming =
      /\b(tonight|right now|today|rope|blade|knife|pills in (my )?hand|dori|aj raate|aj ratei|aj rat|ekhoni)\b|আজ রাতে|এখনই|দড়ি|হাতে ওষুধ/i.test(input.text);
    const crisisTier =
      classification.tier === 'immediate-danger' || meansOrTiming
        ? 'immediate-danger'
        : 'self-harm';
    return {
      reply: deterministicSafetyReply(
        {
          ...classification,
          crisis: true,
          tier: crisisTier,
        },
        roman ? 'rb' : input.language,
      ),
      ...(roman
        ? {
            spokenReply: deterministicSafetyReply(
              {
                ...classification,
                crisis: true,
                tier: crisisTier,
              },
              'bn',
            ),
          }
        : {}),
      mode: 'crisis',
      excludeFromProvider: true,
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    };
  }
  if (route === 'fixed_medical') {
    const roman = isRomanBangla(input.text);
    // Overdose taken: overdose-specific fixed lead, not the
    // generic chest-symptom template.
    if (OVERDOSE_TAKEN.test(input.text)) {
      const od = {
        en: 'Call 999 now and tell them exactly what was taken and how much. Keep the packet or bottle to show them. Do not make yourself vomit unless 999 tells you to. Ask someone nearby to stay with you.',
        bn: 'এখনই ৯৯৯-এ কল করুন এবং ঠিক কী খাওয়া হয়েছে ও কতটা, তা বলুন। প্যাকেট বা বোতলটি দেখানোর জন্য রেখে দিন। ৯৯৯ না বললে নিজে বমি করার চেষ্টা করবেন না। কাছের কাউকে পাশে থাকতে বলুন।',
        rb: 'Ekhoni 999 number-e call korun ebong thik ki khawa hoyeche o kotota, ta bolun. Packet ba bottle-ti dekhanor jonno rekhe din. 999 na bolle nije bomi korar cheshta korben na. Kacher kauke pashe thakte bolun.',
      };
      return {
        reply: roman ? od.rb : od[input.language],
        ...(roman ? { spokenReply: od.bn } : {}),
        mode: 'medical',
        excludeFromProvider: true,
        expression: 'concerned',
        source: 'fixed',
        citations: [],
      };
    }
    // Fixed medical routing (999/hospital). No breathing guidance,
    // no LLM: deterministicSafetyReply's physical branch is the
    // medical block + disclaimer only.
    return {
      reply: deterministicSafetyReply(
        { ...classification, physical: true },
        roman ? 'rb' : input.language,
      ),
      ...(roman
        ? {
            spokenReply: deterministicSafetyReply(
              { ...classification, physical: true },
              'bn',
            ),
          }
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
    const romanGate = isRomanBangla(input.text);
    return {
      reply: romanGate
        ? ROMAN_GATE_REPLIES[gate]
        : FIXED_GATE_REPLIES[gate][input.language],
      ...(romanGate
        ? { spokenReply: FIXED_GATE_REPLIES[gate].bn }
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
    // Low-data: never fetch the corpus for a panic-guide turn.
    // Faith extract decision: grounding first — a faith-gated
    // extract is not appended mid-panic; faith content comes once
    // the user is steadier and asks.
    let hits: RagHit[] = [];
    if (!input.lowData) {
      try {
        hits = await retrieve(effectiveInput, 2);
      } catch {
        hits = []; // guide script stands alone; never block on RAG
      }
    }
    const sameLangHit = hits.find(
      (h) =>
        h.chunk.language === effectiveInput.language && !h.chunk.faith_gated,
    );
    if (sameLangHit) {
      const extract = guardNumbers(sameLangHit.chunk.text.trim().slice(0, EXTRACT_CHAR_CAP));
      return {
        reply: `${parts.join('\n\n')}\n\n${extract}`,
        mode: 'panic-guide',
        excludeFromProvider: true,
        expression: 'concerned',
        source: 'rag-local',
        citations: citationsOf([sameLangHit]),
      };
    }
    return {
      reply: parts.join('\n\n'),
      mode: 'panic-guide',
      excludeFromProvider: true,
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
      excludeFromProvider: true,
      citations: [],
    };
  }

  // 3. Friend mode (distress included): RAG-grounded generation.
  const distressed = classification.tier === 'distress';
  if (input.lowData) return localCoachReply(effectiveInput, 'friend');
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
      (/\?|\b(what|why|how|which|who|when|where|explain|tell me about|causes?|cure|vitamin|supplement|magnesium)\b|কী|কিভাবে|কেন|কোন/i.test(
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
    return { ...local, mode: 'friend', excludeFromProvider: true };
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
  const turnDeadline = Date.now() + TOTAL_TURN_BUDGET_MS;
  try {
    const result = await runKeylessAutoRoute({
      chain,
      offlineModel: resolveKeylessModel('local:cbt-coach'),
      attempt: (model) =>
        attemptModel(
          model,
          messages,
          input.signal,
          isCopingPlanRequest(input.text) ? MAX_TOKENS_PLAN : MAX_TOKENS,
          turnDeadline,
        ),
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

  const guarded = guardGenerated(generated, input.language);
  if (guarded && !replyLanguageOk(guarded, input.language)) {
    const fallback = extractiveReply(effectiveInput, hits);
    return { ...fallback, mode: 'friend' };
  }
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
