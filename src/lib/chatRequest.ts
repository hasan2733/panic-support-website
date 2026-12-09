/**
 * Builds the AI chat request for the selected provider.
 *
 * Provider separation guarantee: the user's own OpenRouter key is only
 * ever placed in the Authorization header of the OpenRouter request.
 * The keyless (Pollinations) request is built without the key at all,
 * and prompts always travel in the POST body, never in the URL.
 */
import type { ChatProvider } from './chatProvider';

export interface ChatApiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  url: string;
  init: RequestInit;
}

export function buildChatRequest(
  provider: ChatProvider,
  ownKey: string,
  model: string,
  messages: ChatApiMessage[],
  origin: string,
): ChatRequest {
  if (provider === 'keyless') {
    return {
      url: 'https://text.pollinations.ai/openai',
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'openai', messages, max_tokens: 600 }),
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
      body: JSON.stringify({ model, messages, max_tokens: 600 }),
    },
  };
}
