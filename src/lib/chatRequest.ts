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
import { isCrisisMessage } from './crisisDetection';

export { isCrisisMessage };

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
    return {
      promptSuffix: CRISIS_PROMPT_SUFFIX,
      maxTokens: DEFAULT_MAX_TOKENS,
    };
  }
  if (voiceMode) {
    return { promptSuffix: VOICE_MODE_PROMPT, maxTokens: VOICE_MAX_TOKENS };
  }
  return { promptSuffix: '', maxTokens: DEFAULT_MAX_TOKENS };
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
): ChatApiMessage[] {
  const keyless = provider === 'keyless';
  let history = stored
    .slice(keyless ? -HISTORY_WINDOW_KEYLESS : -HISTORY_WINDOW_OWN_KEY)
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
      content: keyless
        ? trimMiddle(m.content, KEYLESS_MESSAGE_CHAR_CAP)
        : m.content,
    }));
  if (keyless) {
    const budget =
      KEYLESS_PAYLOAD_CHAR_BUDGET - systemPromptLength - text.length;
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
