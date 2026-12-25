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
 * Crisis detection shared by the voice reply cap and the offline CBT
 * coach. Covers English, Bangla script, and common Roman Bangla
 * (Banglish) phrasings of present intent / urges.
 *
 * False-positive care: only the specific negated or past-tense clause is
 * stripped before matching, so "I used to want to die, but not anymore"
 * or "আগে মরে যেতে চাইতাম, এখন আর চাই না" does not trigger, while a
 * second present-tense clause in the same message still does. Bangla
 * patterns require an intent verb (চাই / চাচ্ছি / ইচ্ছা করছে, chai /
 * chachhi) so merely discussing the topic (e.g. "আত্মহত্যা নিয়ে
 * পড়ছিলাম") does not trigger; the English list keeps its existing
 * breadth. This is a safety net for reply length and offline routing,
 * not a risk assessment.
 */
const NEGATED_OR_PAST_CLAUSES: RegExp[] = [
  // English negation / past framing of the same phrases.
  /\b(?:do not|don't|dont|does not|did not|didn't|never|no longer|not)\s+(?:\w+\s+){0,2}?(?:want to die|kill myself|hurt myself|end my life|suicidal)\b/gi,
  /\b(?:used to|wanted to|felt like)\s+(?:want to die|die|kill myself|hurt myself|end my life)\b/gi,
  // Bangla script: "মরতে চাই না", "আত্মহত্যা করতে চাই না", past চাইতাম…
  /(?:মরতে|মরে যেতে|আত্মহত্যা করতে|নিজেকে (?:শেষ|আঘাত|ক্ষতি)[^।.!?\n]{0,12}?)\s*চাই\s*না/g,
  /(?:মরতে|মরে যেতে|আত্মহত্যা করতে)\s*চাইতাম/g,
  // Roman Bangla equivalents.
  /\b(?:morte|more jete|attohotta korte|nijeke (?:shesh|aghat|khoti)[^.!?\n]{0,20}?)\s+chai\s+na\b/gi,
  /\b(?:morte|more jete|attohotta korte)\s+chaitam\b/gi,
];

const CRISIS_PATTERNS: RegExp[] = [
  // English (existing guard list, unchanged breadth).
  /\b(suicide|suicidal|kill myself|end my life|self.?harm|hurt myself|want to die|better off dead)\b/i,
  // Bangla script — present intent / urge. The (?![\u0980-\u09FF])
  // guard stops চাই matching inside past চাইতাম.
  /(?:মরতে|মরে যেতে)\s*(?:চাই|চাচ্ছি|চাইছি)(?![\u0980-\u09FF])/,
  /(?:মরতে|মরে যেতে)\s*ইচ্ছা\s*(?:করছে|হচ্ছে|করে)(?!\s*না)/,
  /বাঁচতে\s*(?:চাই\s*না|ইচ্ছা\s*(?:করে\s*না|করছে\s*না|হয়\s*না))/,
  /আর\s*বাঁচতে\s*ইচ্ছা\s*(?:করে\s*না|করছে\s*না)/,
  /আত্মহত্যা\s*(?:করতে\s*(?:চাই|চাচ্ছি|চাইছি)(?![\u0980-\u09FF])|করব|করার\s*(?:চিন্তা|ইচ্ছা)|র\s*চিন্তা)/,
  /নিজেকে\s*(?:শেষ করে দিতে|মেরে ফেলতে|আঘাত করতে|ক্ষতি করতে)\s*(?:চাই|চাচ্ছি|চাইছি)(?![\u0980-\u09FF])/,
  /(?:জীবন|সব)\s*শেষ করে দিতে\s*(?:চাই|চাচ্ছি|চাইছি)(?![\u0980-\u09FF])/,
  /মরে\s*(?:যাব|যাবো)(?![\u0980-\u09FF])/,
  // Roman Bangla — present intent / urge (\b keeps chai out of chaitam).
  /\b(?:morte|more jete)\s+(?:chai|chachhi|chaichhi|iccha korche|iccha kore(?!\s+na)|icche korche)\b/i,
  /\b(?:bachte|bachte)\s+(?:chai\s+na|iccha\s+kore\s+na|iccha\s+korche\s+na)\b/i,
  /\bar\s+(?:bachte|bachte)\s+iccha\s+(?:kore\s+na|korche\s+na)\b/i,
  /\battohotta\s+(?:korte\s+(?:chai|chachhi)|korbo|korar\s+(?:chinta|iccha))\b/i,
  /\bnijeke\s+(?:shesh kore dite|mere felte|aghat korte|khoti korte)\s+(?:chai|chachhi)\b/i,
  /\b(?:jibon|shob|sob)\s+shesh kore dite\s+(?:chai|chachhi)\b/i,
  /\bmore\s+jabo\b/i,
  // Abid's additions (PR #348 review): prayer to be taken from suffering,
  // "can't live without you", drowning/fire intent, -মু dialect future.
  /(?:আল্লাহ|খোদা)[^।.!?\n]{0,30}?(?:কষ্ট থেকে\s*)?তুলে নাও/,
  /কষ্ট থেকে\s*তুলে নাও/,
  /তোমাকে ছাড়া\s*(?:আমি\s*)?বাঁচব\s*না/,
  /(?:ডুবে|আগুনে পুড়ে|পুড়ে)\s*(?:মরতে|মরে যেতে)\s*(?:চাই|চাচ্ছি)(?![\u0980-\u09FF])/,
  /(?:মরমু|মইরমু|মরে যামু)(?![\u0980-\u09FF])/,
  /\b(?:allah|khoda)\b[^.!?\n]{0,30}?\btule nao\b/i,
  /\btomake chara\s+(?:ami\s+)?bachbo\s+na\b/i,
  /\b(?:dube|agune pure|pure)\s+(?:morte|more jete)\s+(?:chai|chachhi)\b/i,
  /\b(?:mormu|moirmu|more jamu)\b/i,
];

/** True when the message looks like a present crisis / self-harm urge. */
export function isCrisisMessage(userText: string): boolean {
  let text = userText;
  for (const clause of NEGATED_OR_PAST_CLAUSES) {
    text = text.replace(clause, ' ');
  }
  return CRISIS_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Appended to the system prompt for crisis messages (any mode) so the
 * Bangladesh emergency number comes first in the safety guidance.
 */
export const CRISIS_PROMPT_SUFFIX = `

Crisis safety: the person may be describing a crisis or urges to harm themselves. Respond with care, do not shorten the safety guidance, and urge them to call 999 first (Bangladesh national emergency number, free and 24/7), then to contact a trusted person nearby or go to the nearest hospital emergency department. Stay with them in the conversation and ask whether someone is with them right now.`;

/**
 * Chooses the system-prompt suffix and token cap for a message. Voice mode
 * shortens replies; messages that look like a crisis are never shortened so
 * safety guidance is not truncated, and always carry the 999-first crisis
 * suffix. Other text-mode messages are unchanged.
 */
export function getReplyLimits(
  voiceMode: boolean,
  userText: string,
): { promptSuffix: string; maxTokens: number } {
  if (isCrisisMessage(userText)) {
    return { promptSuffix: CRISIS_PROMPT_SUFFIX, maxTokens: DEFAULT_MAX_TOKENS };
  }
  if (voiceMode) {
    return { promptSuffix: VOICE_MODE_PROMPT, maxTokens: VOICE_MAX_TOKENS };
  }
  return { promptSuffix: '', maxTokens: DEFAULT_MAX_TOKENS };
}

/** Most recent messages sent to a keyless (free) model; older ones stay in the UI only. */
export const HISTORY_WINDOW_KEYLESS = 10;
/** Most recent messages sent to the user's own OpenRouter model. */
export const HISTORY_WINDOW_OWN_KEY = 20;
/** Longer earlier messages are cut to this many characters for keyless models. */
export const KEYLESS_MESSAGE_CHAR_CAP = 1500;
/** Total character budget of a keyless request (system prompt, history and new text). */
export const KEYLESS_PAYLOAD_CHAR_BUDGET = 14000;
/** How long a reply may take before the chat shows a "still thinking" notice. */
export const SLOW_REPLY_MS = 6000;

/**
 * Builds the history sent with a new message. Only the last
 * {@link HISTORY_WINDOW_KEYLESS} (keyless) or {@link HISTORY_WINDOW_OWN_KEY}
 * (own key) stored messages go to the API, so a long chat does not slow a free
 * model down; the stored chat is never changed. For keyless models, long
 * messages are trimmed and the oldest ones are dropped until the request fits
 * the character budget. The new user message is always last.
 */
export function buildChatHistory(
  stored: ReadonlyArray<ChatApiMessage>,
  text: string,
  provider: ChatProvider,
  systemPromptLength: number,
): ChatApiMessage[] {
  const keyless = provider === 'keyless';
  let history = stored
    .slice(keyless ? -HISTORY_WINDOW_KEYLESS : -HISTORY_WINDOW_OWN_KEY)
    .map((m) => ({
      role: m.role,
      content:
        keyless && m.content.length > KEYLESS_MESSAGE_CHAR_CAP
          ? `${m.content.slice(0, KEYLESS_MESSAGE_CHAR_CAP)}…`
          : m.content,
    }));
  if (keyless) {
    const budget = KEYLESS_PAYLOAD_CHAR_BUDGET - systemPromptLength - text.length;
    while (
      history.length > 0 &&
      history.reduce((sum, m) => sum + m.content.length, 0) > budget
    ) {
      history = history.slice(1);
    }
  }
  history.push({ role: 'user', content: text });
  return history;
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
      return buildKeylessChatRequest(resolveKeylessModel(model), messages, maxTokens, stream);
    }
    if (model.startsWith('pollinations:')) {
      return buildKeylessChatRequest(resolveKeylessModel(model), messages, maxTokens, stream);
    }
    // Preserve direct Pollinations fallback for plain model strings.
    return {
      url: 'https://text.pollinations.ai/openai',
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'openai', messages, max_tokens: maxTokens, ...streaming }),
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
      body: JSON.stringify({ model, messages, max_tokens: maxTokens, ...streaming }),
    },
  };
}
