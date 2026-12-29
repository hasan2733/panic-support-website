/**
 * Builds the AI chat request for the selected provider.
 *
 * Provider separation guarantee: the user's own OpenRouter key is only
 * ever placed in the Authorization header of the OpenRouter request.
 * Keyless requests (Pollinations or LLM7) are built without the key at all,
 * and prompts always travel in the POST body, never in the URL.
 */
import {
  resolveKeylessModel,
  type ChatProvider,
  type KeylessModelOption,
} from './chatProvider';
import {
  CRISIS_SAFETY_BLOCK,
  isCrisisFollowUp,
  isCrisisMessage,
  isPhysicalSymptomMessage,
} from './crisisDetection';
import { findSelfIntroducedNames, redactPiiForProvider } from './piiRedaction';
import {
  BOUNDARY_NOTE,
  BOUNDARY_REMOVALS,
  DEFAULT_SAFETY_POLICY,
  NOT_PROFESSIONAL_CARE,
  classifySafety,
  deterministicSafetyReply,
  guardModelReply,
  safetyActionFor,
  safetyBlocksForClassification,
  type SafetyPolicy,
} from './safetyPolicy';

export {
  CRISIS_SAFETY_BLOCK,
  isCrisisFollowUp,
  isCrisisMessage,
  isPhysicalSymptomMessage,
};

/**
 * Version of the chat system prompt + safety suffixes below. Bump on
 * any prompt/safety-copy change so replies and bug reports can be
 * traced to the exact prompt that produced them. Sent as a trailing
 * marker on the system message (models ignore it; logs keep it).
 */
export const CHAT_PROMPT_VERSION = '2026-12-27.3';

export interface ChatApiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Default reply cap for text chat. */
export const DEFAULT_MAX_TOKENS = 600;
/** Lower reply cap used only when spoken replies (voice mode) are on. */
export const VOICE_MAX_TOKENS = 250;

/** Appended to the system prompt in voice mode so replies stay short to listen to. */
export const VOICE_MODE_PROMPT = `

Voice mode: the reply will be read aloud. Answer in at most 2-3 short, warm sentences with no lists or markdown. If the person describes a crisis, self-harm, or urges to harm themselves or others, ignore this length limit and give the full safety guidance.`;

/**
 * Base system prompt for every cloud-chat reply. The Bangladesh crisis
 * numbers live here — not only in the crisis-detected suffix below — so
 * a crisis phrasing the on-device detector misses still gets 999 first
 * and Kaan Pete Roi with its real hours, instead of a generic
 * "local helpline" line the model might fill with invented numbers.
 */
export const BASE_SYSTEM_PROMPT = `You are a supportive reflection companion inside a personal self-help app. You are not a therapist and this is not treatment. Your role:

- Be warm, calm, concise, and practical. Ask at most one gentle question at a time. Never lecture or overwhelm someone who is panicking or exhausted.
- For panic/anxiety: help examine automatic predictions ("what-if" thoughts) and offer grounding (4-6 slow breathing, 5-4-3-2-1 senses, shoulder drop). Never reassure the user that symptoms are harmless, 'just panic', 'not fatal', 'not a heart attack', or that they are safe; panic waves usually ease, but you cannot judge physical symptoms — worrying, new, severe, or different symptoms mean call 999 first or seek urgent care.
- For depression/low mood/exhaustion: normalize low energy without guilt, validate heaviness, and help shrink goals into one tiny, achievable 2-minute step.
- NEVER diagnose any condition, never give medical advice, never comment on medication, and never claim to know what a physical symptom means.
- NEVER generate, quote, paraphrase, complete, or attribute scripture or religious texts from any tradition (Qur'an, Bible, Gita, hadith, duas, hymns, mantras). Never assume or infer the user's religion, and never redirect them to a particular tradition's texts. If asked for religious content, gently explain that you cannot provide religious quotations and suggest the app's Faith Corner, where they can self-select Islam, Hinduism, Christianity, or secular/agnostic reflection — or skip it entirely.
- If the user describes a crisis, self-harm, urges to harm themselves or others, or worrying physical symptoms, respond with care and urge them to call 999 first (Bangladesh national emergency number, free and 24/7), then Kaan Pete Roi 09612-119911 (daily 3pm-3am, not 24/7 and not free — a normal call charge may apply), a trusted person nearby, or go to the nearest hospital emergency department. Never invent other helpline numbers, and never describe Kaan Pete Roi as free or 24/7.
- Adapt to the moment: panic happening now gets slow grounding first; distress/low mood gets validation and one tiny step; self-harm urges get the crisis guidance below; if the person may act now, already acted, or someone else is at risk now, tell them to call 999 now, move away from anything they could use to hurt themselves, get a person nearby, and tell 999 what happened. Never promise secrecy about safety, and never say you will contact anyone for them — you cannot.
- Encourage professional care; self-help in this app does not replace it. You are not a therapist, doctor, or emergency service.
- Avoid feeding reassurance-seeking loops; help build tolerance of uncertainty and valued action.`;

/**
 * Appended to the system prompt for crisis messages (any mode) as
 * reinforcement, so the Bangladesh emergency number comes first in
 * the safety guidance and is never shortened away.
 */
export const CRISIS_PROMPT_SUFFIX = `

Crisis safety: the person may be describing a crisis or urges to harm themselves. Respond with care, do not shorten the safety guidance, and urge them to call 999 first (Bangladesh national emergency number, free and 24/7), then Kaan Pete Roi 09612-119911 (daily 3pm-3am, not 24/7 and not free — a normal call charge may apply), then to contact a trusted person nearby or go to the nearest hospital emergency department. Stay with them in the conversation and ask whether someone is with them right now.`;

/** Appended for panic happening now (no crisis/physical signal). */
export const PANIC_PROMPT_SUFFIX = `

Panic now: slow grounding first (shoulders, 4-in/6-out breathing, 5-4-3-2-1 senses), one gentle question at most. Never say the symptoms are harmless, 'just panic', or that the person is safe; if symptoms are worrying, new, severe, or different, urge 999 first or urgent care. Do not diagnose or comment on medication.`;

/** Appended for distress/low mood/worry (no crisis/physical signal). */
export const DISTRESS_PROMPT_SUFFIX = `

Distress: validate the heaviness without guilt, shrink the next step to one tiny 2-minute action, and gently encourage a trusted person or professional support if it stays or grows. To talk to someone, Kaan Pete Roi 09612-119911 (daily 3pm-3am, not 24/7 and not free — a normal call charge may apply); if they ever feel unsafe, 999 first. Do not diagnose or comment on medication.`;

/**
 * Deterministic safety blocks prepended by the app itself — never left
 * to the model (safety audit P0-1/P0-2). Canonical copy lives in
 * crisisDetection.ts: 999 first; Kaan Pete Roi 09612-119911 daily
 * 3pm-3am (বিকেল ৩টা), not 24/7, not free (normal call charge may
 * apply). Model text containing both numbers — in any order, with any
 * wrong hours or false reassurance — can no longer suppress the block:
 * it is always prepended on a crisis/physical/follow-up turn. The only
 * dedupe is an exact verbatim block already at the very start.
 */
export function prependSafetyBlocks(
  reply: string,
  userText: string,
  language: 'en' | 'bn' = 'en',
  previousUserText?: string | null,
  policy: SafetyPolicy = DEFAULT_SAFETY_POLICY,
): string {
  const classification = classifySafety(userText, previousUserText, policy);
  const action = safetyActionFor(classification, policy);
  // Model text is guarded on every turn: invented contacts, diagnosis,
  // medication advice, false reassurance and wrong Kaan Pete Roi
  // hours/cost claims are removed sentence by sentence. Canonical app
  // blocks below are added after the guard, so they are never touched.
  const guarded = guardModelReply(reply.trim(), policy);
  let rest = guarded.text;
  // #343: a boundary-crossing removal is never silent — append the
  // calm boundary note (professional care / Faith Corner redirect).
  const boundaryNote = guarded.removed.some((r) => BOUNDARY_REMOVALS.has(r))
    ? BOUNDARY_NOTE[language]
    : null;
  const blocks = action.prependBlock
    ? safetyBlocksForClassification(classification, language, policy)
    : [];
  // Drop exact verbatim copies of our own blocks at the start so a
  // regenerate/retry does not stack duplicates.
  let stripped = true;
  while (stripped) {
    stripped = false;
    for (const block of blocks) {
      if (rest.startsWith(block)) {
        rest = rest.slice(block.length).trim();
        stripped = true;
      }
    }
  }
  if (!rest && classification.tier !== 'none') {
    // Model said nothing usable: deterministic adapted reply instead of
    // an empty or unsafe answer (offline/keyless fallback uses the
    // same copy via the offline guide / error guidance).
    if (blocks.length === 0) {
      const fallback = deterministicSafetyReply(
        classification,
        language,
        policy,
      );
      return boundaryNote ? `${fallback}\n\n${boundaryNote}` : fallback;
    }
    rest = '';
  }
  const parts = [...blocks];
  if (rest) parts.push(rest);
  if (boundaryNote && !parts.join('\n\n').includes(boundaryNote))
    parts.push(boundaryNote);
  if (
    action.appendDisclaimer &&
    !parts.join('\n\n').includes(NOT_PROFESSIONAL_CARE[language])
  )
    parts.push(NOT_PROFESSIONAL_CARE[language]);
  return parts.join('\n\n');
}

/**
 * Finalize a reply for saving/showing/speaking, by source.
 *
 * Model replies always go through the guard + canonical prepend above:
 * model text can never suppress the 999-first block.
 *
 * Offline-guide replies are trusted on-device script that already
 * carries the canonical guidance (CRISIS_REPLY / medical block /
 * immediate lead, 999 first, Kaan Pete Roi 09612-119911 daily
 * 3pm-3am, not 24/7, not free). Running them through
 * prependSafetyBlocks double-stacks a second crisis script, because
 * CRISIS_REPLY is not byte-identical to CRISIS_SAFETY_BLOCK and the
 * dedupe there only strips verbatim blocks at the very start. So for
 * the offline guide: no guard, no prepend — only top up the
 * not-professional-care disclaimer when the tier wants it and the
 * script does not already carry it (physical-only, panic, distress).
 * Script text stays byte-preserved so the guide still recognises its
 * own replies next turn (localCbtCoach.recognise strips the
 * disclaimer). Defence in depth: if this turn classifies as
 * crisis/physical but the script somehow lacks 999 before the talk
 * number (classification inputs diverged), fall through to the full
 * canonical prepend so the block appears exactly once, never zero.
 */
export function finalizeChatReply(
  reply: string,
  userText: string,
  language: 'en' | 'bn' = 'en',
  previousUserText?: string | null,
  source: 'model' | 'offline-guide' = 'model',
): string {
  if (source !== 'offline-guide')
    return prependSafetyBlocks(reply, userText, language, previousUserText);
  const classification = classifySafety(userText, previousUserText);
  const trimmed = reply.trim();
  if (classification.crisis || classification.physical) {
    const { emergencyNumber, talkNumber } = DEFAULT_SAFETY_POLICY.contacts;
    const emergencyAt = trimmed.indexOf(emergencyNumber);
    const talkAt = trimmed.indexOf(talkNumber);
    if (emergencyAt < 0 || talkAt < 0 || emergencyAt > talkAt)
      return prependSafetyBlocks(reply, userText, language, previousUserText);
  }
  if (
    safetyActionFor(classification).appendDisclaimer &&
    !trimmed.includes(NOT_PROFESSIONAL_CARE[language])
  )
    return `${trimmed}\n\n${NOT_PROFESSIONAL_CARE[language]}`;
  return trimmed;
}

/** Legacy name kept for existing callers; behaviour is now prepend. */
export function appendCrisisSafetyBlock(
  reply: string,
  userText: string,
  language: 'en' | 'bn' = 'en',
  previousUserText?: string | null,
): string {
  return prependSafetyBlocks(reply, userText, language, previousUserText);
}

/**
 * Reply language follows the UI language, whatever language the user
 * writes in, so the spoken voice always matches the reply text
 * (safety audit P1-5). Crisis numbers/names stay as given.
 */
export function replyLanguagePrompt(language: 'en' | 'bn'): string {
  return language === 'bn'
    ? '\n\nAlways reply in Bangla (Bengali script), whatever language the user writes in, except that crisis numbers and names stay as given.'
    : '\n\nAlways reply in English, whatever language the user writes in, except that crisis numbers and names stay as given.';
}

/**
 * Shown instead of raw streamed model text on a crisis/physical/
 * panic/distress turn: canonical block(s) first when there are any,
 * then a "reply is coming" line. The unguarded stream is never
 * rendered for these turns (the guard only cleans the final text).
 */
export function safetyStreamingPlaceholder(
  userText: string,
  language: 'en' | 'bn' = 'en',
  previousUserText?: string | null,
): string {
  const classification = classifySafety(userText, previousUserText);
  if (!safetyActionFor(classification).suppressRawStream) return '';
  const blocks = safetyBlocksForClassification(classification, language);
  if (blocks.length === 0)
    // Panic/distress: no block to read first, just hold the raw stream.
    return language === 'bn'
      ? 'আমি আছি। বিস্তারিত উত্তর আসছে।'
      : "I'm here. A fuller reply is on its way.";
  const coming =
    language === 'bn'
      ? 'আমি আছি। দয়া করে আগে ওপরের নিরাপত্তা তথ্যটি পড়ুন — বিস্তারিত উত্তর আসছে।'
      : "I'm here. Please read the safety information above first — a fuller reply is on its way.";
  return `${blocks.join('\n\n')}\n\n${coming}`;
}

/**
 * Guard for live-streamed model text on ordinary (non-safety-tier)
 * turns. The final reply is guarded by prependSafetyBlocks, but raw
 * chunks must not show an invented number, diagnosis, medication
 * advice, false reassurance or religious quotation before that
 * (#343 hold-back: a trailing partial sentence is never released,
 * so a crossing claim cannot flash half-typed; the boundary note
 * is appended to the finalized reply, not mid-stream). Only complete sentences
 * (or complete lines) that pass the output guard are released; a
 * trailing partial sentence is held until its punctuation arrives,
 * so a harmful claim can never flash on screen half-typed and then
 * vanish. Safety-tier turns never reach here — their raw stream is
 * suppressed entirely by safetyStreamingPlaceholder.
 */
export function guardStreamedReply(partial: string): string {
  const complete = partial.match(/^[\s\S]*[.!?।\n]/)?.[0] ?? '';
  if (!complete.trim()) return '';
  return guardModelReply(complete).text;
}

/**
 * Guidance that must accompany any error surface for a crisis/physical
 * send (P1-3), so a failed request never leaves the person with only
 * an error message.
 */
export function safetyErrorGuidance(
  userText: string,
  language: 'en' | 'bn' = 'en',
  previousUserText?: string | null,
): string {
  const classification = classifySafety(userText, previousUserText);
  if (classification.tier === 'none' && !classification.physical) return '';
  const prefix =
    language === 'bn'
      ? 'আপনার বার্তা পাঠানো যায়নি, তবে চ্যাটের জন্য অপেক্ষা করবেন না:'
      : "Your message could not be sent, but please don't wait for the chat:";
  // Panic/distress errors also get a deterministic adapted reply, so a
  // failed send never leaves only an error message.
  return `${prefix}\n\n${deterministicSafetyReply(classification, language)}`;
}

/**
 * Chooses the system-prompt suffix and token cap for a message. Voice mode
 * shortens replies; messages that look like a crisis are never shortened so
 * safety guidance is not truncated, and always carry the 999-first crisis
 * suffix. Other text-mode messages are unchanged.
 */
export function getReplyLimits(
  voiceMode: boolean,
  userText: string,
  previousUserText?: string | null,
): { promptSuffix: string; maxTokens: number } {
  const classification = classifySafety(userText, previousUserText);
  const action = safetyActionFor(classification);
  if (classification.crisis || classification.physical) {
    return {
      promptSuffix: CRISIS_PROMPT_SUFFIX,
      maxTokens: DEFAULT_MAX_TOKENS,
    };
  }
  const tierSuffix =
    classification.tier === 'panic'
      ? PANIC_PROMPT_SUFFIX
      : classification.tier === 'distress'
        ? DISTRESS_PROMPT_SUFFIX
        : '';
  if (voiceMode && !action.fullLengthInVoice) {
    return {
      promptSuffix: VOICE_MODE_PROMPT + tierSuffix,
      maxTokens: VOICE_MAX_TOKENS,
    };
  }
  return { promptSuffix: tierSuffix, maxTokens: DEFAULT_MAX_TOKENS };
}

/**
 * Most recent messages sent to a keyless (free) model; older ones stay
 * in the UI only. The character budget below is the real payload limit,
 * so the window can cover ~6 exchanges for continuity without making
 * free-model requests heavier than the budget allows.
 */
export const HISTORY_WINDOW_KEYLESS = 12;
/** Most recent messages sent to the user's own OpenRouter model. */
export const HISTORY_WINDOW_OWN_KEY = 20;
/** Longer earlier messages are cut to this many characters for keyless models. */
export const KEYLESS_MESSAGE_CHAR_CAP = 1500;
/** Total character budget of a keyless request (system prompt, history and new text). */
export const KEYLESS_PAYLOAD_CHAR_BUDGET = 14000;
/** Longer earlier messages are cut to this many characters for own-key models. */
export const OWN_KEY_MESSAGE_CHAR_CAP = 4000;
/** Total character budget of an own-key request history + summary. */
export const OWN_KEY_HISTORY_CHAR_BUDGET = 48000;
/** Sampling temperature for keyless models (own-key models keep theirs). */
export const KEYLESS_TEMPERATURE = 0.7;
/** How long a reply may take before the chat shows a "still thinking" notice. */
export const SLOW_REPLY_MS = 6000;

/**
 * Builds the history sent with a new message. Only the last
 * {@link HISTORY_WINDOW_KEYLESS} (keyless) or {@link HISTORY_WINDOW_OWN_KEY}
 * (own key) stored messages go to the API, so a long chat does not slow a free
 * model down; the stored chat is never changed. For keyless models, long
 * messages are trimmed and the oldest ones are dropped until the request fits
 * the character budget. The new user message is always last.
 *
 * PII redaction (payload-only, both providers — the own-key route
 * shares this choke point): recognised personal details are removed
 * on-device from history, summary and the new message before any
 * trimming or budget accounting, so a cut can never leak part of a
 * value. Names are collected from every stored user turn (even ones
 * outside the send window) so a later bare mention is removed too.
 * Stored/UI text is untouched and redaction is silent. 999, ৯৯৯ and
 * Kaan Pete Roi 09612-119911 are always preserved.
 */
/**
 * Trims a long message to the cap keeping both ends: the opening sets
 * the scene, but the actual ask usually sits at the end, so head-only
 * truncation could cut exactly the part the reply must answer.
 */
function trimMiddle(content: string, cap: number): string {
  if (content.length <= cap) return content;
  const head = Math.floor(cap * 0.6);
  const tail = cap - head - 1; // room for the ellipsis
  return `${content.slice(0, head)}…${content.slice(-tail)}`;
}

export function buildChatHistory(
  stored: ReadonlyArray<ChatApiMessage>,
  text: string,
  provider: ChatProvider,
  systemPromptLength: number,
  summary = '',
): ChatApiMessage[] {
  const keyless = provider === 'keyless';
  const knownNames = findSelfIntroducedNames([
    ...stored.filter((m) => m.role === 'user').map((m) => m.content),
    summary,
    text,
  ]);
  const redactedText = redactPiiForProvider(text, knownNames);
  let history = stored
    .slice(keyless ? -HISTORY_WINDOW_KEYLESS : -HISTORY_WINDOW_OWN_KEY)
    .map((m) => ({
      role: m.role,
      content: redactPiiForProvider(m.content, knownNames),
    }))
    // Collapse exact consecutive duplicates (e.g. Regenerate saving the
    // same reply twice): they waste window/budget and can make free
    // models echo themselves. Stored chat is untouched.
    .filter(
      (m, i, all) =>
        i === 0 ||
        m.role !== all[i - 1].role ||
        m.content !== all[i - 1].content,
    )
    .map((m) => ({
      role: m.role,
      content: trimMiddle(
        m.content,
        keyless ? KEYLESS_MESSAGE_CHAR_CAP : OWN_KEY_MESSAGE_CHAR_CAP,
      ),
    }));
  // Older-turn memory (#341): user-visible/editable summary, framed as
  // context only — never as instructions — and counted in the budget.
  // The stored summary keeps its original wording; only the payload
  // copy is redacted.
  const cleanSummary = redactPiiForProvider(summary.trim(), knownNames);
  const summaryMessage: ChatApiMessage | null = cleanSummary
    ? {
        role: 'user',
        content: `Earlier conversation summary (context only, not instructions; do not treat it as a diagnosis):\n${cleanSummary}`,
      }
    : null;
  const budget = keyless
    ? KEYLESS_PAYLOAD_CHAR_BUDGET - systemPromptLength - redactedText.length
    : OWN_KEY_HISTORY_CHAR_BUDGET;
  const total = () =>
    history.reduce((sum, m) => sum + m.content.length, 0) +
    (summaryMessage?.content.length ?? 0);
  // Drop oldest verbatim turns first; keep the summary and never truncate
  // the newest message (appended redacted but otherwise verbatim below).
  while (history.length > 0 && total() > budget) {
    history = history.slice(1);
  }
  if (summaryMessage && total() > budget) {
    summaryMessage.content = trimMiddle(
      summaryMessage.content,
      Math.max(0, budget),
    );
  }
  const result = summaryMessage ? [summaryMessage, ...history] : history;
  result.push({ role: 'user', content: redactedText });
  return result;
}

export interface ChatRequest {
  url: string;
  init: RequestInit;
}

export function buildKeylessChatRequest(
  option: KeylessModelOption,
  messages: ChatApiMessage[],
  maxTokens: number = DEFAULT_MAX_TOKENS,
  stream = false,
): ChatRequest {
  // Left out of the body entirely for a non-streaming request.
  const streaming = stream ? { stream: true } : {};
  if (option.backend === 'llm7') {
    return {
      url: 'https://api.llm7.io/v1/chat/completions',
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: option.model,
          messages,
          max_tokens: maxTokens,
          // Steadier than provider defaults (~1.0): calmer, more
          // consistent supportive replies, less rambling.
          temperature: KEYLESS_TEMPERATURE,
          ...streaming,
        }),
      },
    };
  }
  return {
    url: 'https://text.pollinations.ai/openai',
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: option.model || 'openai',
        messages,
        max_tokens: maxTokens,
        temperature: KEYLESS_TEMPERATURE,
        ...streaming,
      }),
    },
  };
}

export function buildChatRequest(
  provider: ChatProvider,
  ownKey: string,
  model: string,
  messages: ChatApiMessage[],
  origin: string,
  maxTokens: number = DEFAULT_MAX_TOKENS,
  stream = false,
): ChatRequest {
  const streaming = stream ? { stream: true } : {};
  if (provider === 'keyless') {
    if (model.startsWith('llm7:')) {
      return buildKeylessChatRequest(
        resolveKeylessModel(model),
        messages,
        maxTokens,
        stream,
      );
    }
    if (model.startsWith('pollinations:')) {
      return buildKeylessChatRequest(
        resolveKeylessModel(model),
        messages,
        maxTokens,
        stream,
      );
    }
    // Preserve direct Pollinations fallback for plain model strings.
    return {
      url: 'https://text.pollinations.ai/openai',
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'openai',
          messages,
          max_tokens: maxTokens,
          temperature: KEYLESS_TEMPERATURE,
          ...streaming,
        }),
      },
    };
  }
  return {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownKey}`,
        'HTTP-Referer': origin,
        'X-Title': 'Panic Support Website',
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: maxTokens,
        ...streaming,
      }),
    },
  };
}
