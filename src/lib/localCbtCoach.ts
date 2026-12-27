/**
 * On-device offline CBT & grounding companion.
 *
 * Used when the user selects "Offline CBT Guide" or when online keyless
 * endpoints are unreachable/rate-limited. Never makes network calls, never
 * diagnoses, and never generates religious texts.
 *
 * It keeps no memory of its own. Before each reply it reads the chat that is
 * already on screen, recognises its own earlier replies and works out which
 * exercise is under way, what was answered and what was already said. Deleting
 * the chat therefore resets it, and nothing about the person is stored.
 */

import { MEDICAL_SAFETY_BLOCK, isCrisisMessage } from './crisisDetection';
import {
  NOT_PROFESSIONAL_CARE,
  classifySafety,
  immediateLeadFor,
} from './safetyPolicy';
import type { FaithChoice } from './faithChoice';
import {
  ACKS,
  CRISIS_REPLY,
  FAITH_SCRIPTS,
  LEGACY_FAITH_WORDINGS,
  SCRIPTS,
  type GuideLang,
  type ScriptId,
  type Theme,
} from './offlineGuideScripts';
import {
  asksForScripture,
  detectChoice,
  detectLanguage,
  detectTheme,
  isHappeningNow,
  isUnsure,
  mentionsFaith,
  parseRating,
  saysBetter,
  saysNo,
  saysStop,
  saysThanks,
  saysYes,
  wordCount,
} from './offlineGuideText';

export interface GuideMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp?: number;
  createdAt?: number;
}

export interface GuideOptions {
  /** The chat so far, oldest first, without the message being answered. */
  history?: readonly GuideMessage[];
  /**
   * UI language. Reply language always follows the UI (safety audit
   * P1-5), whatever language the message is written in, so the spoken
   * voice matches the reply. Roman Bangla input in a Bangla UI is
   * answered in Bangla script for the same reason.
   */
  language?: 'en' | 'bn';
  now?: number;
  /** Answer the last user message in `history` again, in other words. */
  regenerate?: boolean;
  /**
   * The user's self-selected faith/reflection path (#350), read by
   * the caller from this device. Null/absent = not chosen, so faith
   * replies stay neutral and never redirect to one tradition.
   */
  faithChoice?: FaithChoice | null;
}

/** After a break this long, the guide starts fresh. */
export const CONVERSATION_GAP_MS = 2 * 60 * 60 * 1000;

const OPENER = {
  panic: 'panic.see',
  low: 'low.heavy',
  worry: 'worry.predict',
} as const satisfies Record<Theme, ScriptId>;

/** Steps that wait for an answer, and what usually comes next. */
const NEXT = {
  'panic.see': 'panic.touch',
  'panic.touch': 'panic.hear',
  'panic.hear': 'panic.rate',
  'panic.rate': 'panic.end',
  'panic.still': 'panic.end',
  'low.heavy': 'low.step',
  'low.step': 'low.did',
  'low.did': 'low.again',
  'low.again': 'low.end',
  'worry.predict': 'worry.evidence',
  'worry.evidence': 'worry.other',
  'worry.other': 'worry.rate',
  'worry.rate': 'worry.end',
} as const satisfies Partial<Record<ScriptId, ScriptId>>;
type Step = keyof typeof NEXT;

const RATED: ReadonlySet<ScriptId> = new Set<Step>([
  'panic.rate',
  'panic.still',
  'low.heavy',
  'low.again',
  'worry.rate',
]);
const isStep = (id: ScriptId): id is Step => id in NEXT;
const themeOf = (step: Step) => step.split('.')[0] as Theme;

/** Panic at this number or above gets another round instead of a goodbye. */
const PANIC_STILL_STRONG = 5;
const VERY_HEAVY = 8;
const THOUGHT_MAX_CHARS = 80;

// ------------------------------------------- Reading the chat so far

interface GuideState {
  lang: GuideLang | null;
  /** The question waiting for an answer. */
  step: Step | null;
  /** The last thing the guide said, if the guide spoke last. */
  last: ScriptId | null;
  /** The previous message was a crisis message, whoever answered it. */
  afterCrisis: boolean;
  /** Last number given for each theme. */
  ratings: Partial<Record<Theme, number>>;
  /** First number given in the exercise under way. */
  firstRating: number | null;
  /** The worry in the person's own words. */
  thought: string | null;
  /** When each wording was last used. */
  used: Map<string, number>;
}

function lastUserIndex(messages: readonly GuideMessage[]): number {
  return messages.map((m) => m.role).lastIndexOf('user');
}

/** Every wording the guide can say, to recognise its own replies. */
const WORDINGS = new Map<string, { id: ScriptId; key: string }>();
for (const id of Object.keys(SCRIPTS) as ScriptId[]) {
  SCRIPTS[id].forEach((copy, i) => {
    for (const body of Object.values(copy)) {
      WORDINGS.set(body, { id, key: `${id}#${i}` });
    }
  });
}
// Path-specific faith replies (#350) and the pre-#350 wordings still
// sitting in older chats both count as the faith pointer, so neither
// interrupts an exercise under way.
for (const [choice, copies] of Object.entries(FAITH_SCRIPTS)) {
  copies.forEach((copy, i) => {
    for (const body of Object.values(copy)) {
      WORDINGS.set(body, { id: 'faith', key: `faith-${choice}#${i}` });
    }
  });
}
LEGACY_FAITH_WORDINGS.forEach((body, i) => {
  WORDINGS.set(body, { id: 'faith', key: `faith-legacy#${i}` });
});

function recognise(content: string) {
  let text = content.trim();
  // Cloud-path safety guard appends the not-professional-care line to
  // panic/distress replies; strip it so the guide still recognises its
  // own scripted wording and the exercise state survives.
  for (const disclaimer of Object.values(NOT_PROFESSIONAL_CARE)) {
    if (text.endsWith(disclaimer))
      text = text.slice(0, -disclaimer.length).trim();
  }
  const whole = WORDINGS.get(text);
  if (whole) return whole;
  // A one-line acknowledgement may come first.
  const split = text.indexOf('\n\n');
  return split < 0 ? undefined : WORDINGS.get(text.slice(split + 2));
}

/** Messages since the last long break. */
function currentConversation(
  history: readonly GuideMessage[],
  now: number,
): readonly GuideMessage[] {
  let next = now;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const at = history[i].timestamp ?? history[i].createdAt ?? next;
    if (next - at > CONVERSATION_GAP_MS) return history.slice(i + 1);
    next = at;
  }
  return history;
}

function readChat(messages: readonly GuideMessage[]): GuideState {
  const state: GuideState = {
    lang: null,
    step: null,
    last: null,
    afterCrisis: false,
    ratings: {},
    firstRating: null,
    thought: null,
    used: new Map(),
  };
  let answer = '';
  messages.forEach((message, i) => {
    if (message.role === 'user') {
      answer = message.content;
      state.lang = detectLanguage(answer) ?? state.lang;
      return;
    }
    const said = recognise(message.content);
    if (!said) {
      // Another model answered, so the exercise is no longer under way.
      state.step = null;
      state.last = null;
      return;
    }
    const { id, key } = said;
    state.used.set(key, i);
    state.last = id;
    // Pointing to Faith Corner does not interrupt an exercise.
    if (id === 'faith') return;

    if (id === 'panic.see' || id === 'low.heavy' || id === 'worry.predict') {
      state.firstRating = null;
    }
    const answered = state.step;
    const theme = id.split('.')[0];
    if (answered && theme === themeOf(answered)) {
      if (RATED.has(answered)) remember(state, answered, parseRating(answer));
      if (answered === 'worry.predict') {
        state.thought = isUnsure(answer) ? null : answer;
      }
    } else if (id === 'low.step') {
      // The number came with the first message, so it was not asked for.
      state.firstRating = null;
      remember(state, 'low.heavy', parseRating(answer, true));
    }
    state.step = isStep(id) ? id : null;
  });
  const lastUser = messages[lastUserIndex(messages)];
  state.afterCrisis =
    lastUser !== undefined && isCrisisMessage(lastUser.content);
  return state;
}

function remember(state: GuideState, step: Step, rating: number | null) {
  if (rating === null) return;
  state.ratings[themeOf(step)] = rating;
  state.firstRating ??= rating;
}

// ------------------------------------------------- Choosing the reply

type Ack = Record<GuideLang, string>;
interface Turn {
  id: ScriptId;
  ack?: Ack | null;
}

function startTheme(state: GuideState, theme: Theme, text: string): Turn {
  if (theme === 'low') {
    const rating = parseRating(text, true);
    if (rating !== null) return { id: 'low.step', ack: ackNumber(rating) };
  }
  const before = state.ratings[theme];
  return {
    id: OPENER[theme],
    ack: before === undefined ? null : ACKS.recall(theme, before),
  };
}

const ackNumber = (n: number): Ack =>
  n >= VERY_HEAVY ? ACKS.veryHeavy(n) : ACKS.heavy(n);

function ackChange(from: number | null, to: number | null): Ack | null {
  if (to === null) return null;
  if (from === null) return ackNumber(to);
  return to < from ? ACKS.lower(from, to) : ACKS.notLower(from, to);
}

/** The next turn of the exercise under way, or null to start over. */
function continueStep(
  state: GuideState,
  step: Step,
  text: string,
): Turn | null {
  const theme = themeOf(step);
  const rating = RATED.has(step) ? parseRating(text) : null;

  if (rating === null) {
    // Something more urgent, or a different feeling, came up on the way.
    const other = (['panic', 'low', 'worry'] as const).find(
      (t) => t !== theme && isHappeningNow(t, text),
    );
    // A worry is often about being sad or alone, so only panic interrupts it.
    if (other === 'panic' || (other && theme !== 'worry')) {
      return startTheme(state, other, text);
    }
  }

  if (theme === 'panic') {
    if (rating === null && saysBetter(text)) return { id: 'panic.end' };
    if (RATED.has(step)) {
      if (rating !== null && rating < PANIC_STILL_STRONG) {
        return { id: 'panic.end', ack: ackChange(state.firstRating, rating) };
      }
      const offTopic =
        step === 'panic.still' &&
        rating === null &&
        !isUnsure(text) &&
        wordCount(text) > 2 &&
        detectTheme(text) !== 'panic';
      if (offTopic) return null;
      return {
        id: 'panic.still',
        ack: rating === null ? null : ACKS.heavy(rating),
      };
    }
    if (isHappeningNow('panic', text)) return { id: 'panic.still' };
  }

  const id = NEXT[step];
  const unsure = isUnsure(text);
  switch (step) {
    case 'low.heavy':
      return { id, ack: rating === null ? null : ackNumber(rating) };
    case 'low.step':
      return { id, ack: unsure ? ACKS.pickForYou() : null };
    case 'low.did':
      if (saysNo(text)) return { id, ack: ACKS.didNot() };
      return { id, ack: saysYes(text) ? ACKS.did() : null };
    case 'low.again':
    case 'worry.rate':
      return { id, ack: ackChange(state.firstRating, rating) };
    case 'worry.other':
      return {
        id,
        ack: state.thought ? ACKS.thought(quote(state.thought)) : null,
      };
    default:
      return { id, ack: unsure ? ACKS.unsure() : null };
  }
}

function quote(words: string): string {
  const line = words.replace(/\s+/g, ' ').replace(/[“”]/g, '"').trim();
  const chars = [...line];
  return chars.length <= THOUGHT_MAX_CHARS
    ? line
    : `${chars.slice(0, THOUGHT_MAX_CHARS).join('').trimEnd()}…`;
}

function chooseTurn(state: GuideState, text: string): Turn {
  // The first message after a crisis is about safety, whatever it says.
  if (state.afterCrisis || state.last === 'care.ask') {
    if (saysNo(text)) return { id: 'care.no' };
    if (saysYes(text)) return { id: 'care.yes' };
    if (state.afterCrisis) return { id: 'care.ask' };
  }
  if (saysStop(text)) return { id: 'stop' };
  if (saysThanks(text)) return { id: 'thanks' };
  if (asksForScripture(text)) return { id: 'faith' };

  const next = state.step && continueStep(state, state.step, text);
  if (next) return next;

  if (saysBetter(text)) return { id: 'better' };
  const theme =
    detectTheme(text) ?? (state.last === 'open' ? detectChoice(text) : null);
  if (theme) return startTheme(state, theme, text);
  if (mentionsFaith(text)) return { id: 'faith' };
  return { id: 'open' };
}

/** The wording used longest ago, so the same words do not come twice in a row. */
function wording(
  state: GuideState,
  id: ScriptId,
  faithChoice: FaithChoice | null,
) {
  // Faith replies follow the self-selected path; with no choice they
  // stay neutral (SCRIPTS.faith) and push no tradition (#350).
  if (id === 'faith' && faithChoice !== null) {
    return FAITH_SCRIPTS[faithChoice][0];
  }
  const lastUse = SCRIPTS[id].map((_, i) => state.used.get(`${id}#${i}`) ?? -1);
  return SCRIPTS[id][lastUse.indexOf(Math.min(...lastUse))];
}

export function generateLocalCbtReply(
  userText: string,
  {
    history = [],
    language = 'en',
    now = Date.now(),
    regenerate = false,
    faithChoice = null,
  }: GuideOptions = {},
): string {
  let before = history;
  let at = now;
  let replaced: readonly GuideMessage[] = [];
  if (regenerate) {
    const asked = lastUserIndex(history);
    if (asked >= 0) {
      before = history.slice(0, asked);
      replaced = history.slice(asked + 1);
      at = history[asked].timestamp ?? history[asked].createdAt ?? now;
    }
  }
  const messages = currentConversation(before, at);
  const state = readChat(messages);
  // Reply language = UI language, always (see GuideOptions.language).
  const lang: GuideLang = language;
  const prevUser = messages[lastUserIndex(messages)]?.content ?? null;
  const safety = classifySafety(userText, prevUser);
  // Worrying physical symptoms get 999-first medical guidance before
  // any grounding (P0-2); crisis (incl. short follow-ups, P1-1) gets
  // the full crisis reply, with an immediate-danger lead first when
  // the person may act now / already acted / someone else is at risk
  // now. Both together: immediate lead first when immediate, then
  // medical, then crisis. Panic/distress
  // keep the scripted grounding/low-mood exercises below.
  const immediate = safety.tier === 'immediate-danger';
  const crisisReply = immediate
    ? `${immediateLeadFor(lang)}\n\n${CRISIS_REPLY[lang]}`
    : CRISIS_REPLY[lang];
  if (safety.physical && safety.crisis)
    return immediate
      ? `${immediateLeadFor(lang)}\n\n${MEDICAL_SAFETY_BLOCK[lang]}\n\n${CRISIS_REPLY[lang]}`
      : `${MEDICAL_SAFETY_BLOCK[lang]}\n\n${crisisReply}`;
  if (safety.physical) return MEDICAL_SAFETY_BLOCK[lang];
  if (safety.crisis) return crisisReply;

  replaced.forEach((message, i) => {
    const said = message.role === 'assistant' && recognise(message.content);
    if (said) state.used.set(said.key, messages.length + i);
  });
  const { id, ack } = chooseTurn(state, userText);
  const body = wording(state, id, faithChoice)[lang];
  return ack ? `${ack[lang]}\n\n${body}` : body;
}
