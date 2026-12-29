/**
 * On-device extractive conversation memory (#341).
 *
 * Older turns that fall outside the verbatim history window are kept as a
 * short, user-visible summary made only from the user's own words and the
 * companion's suggestions. No provider call is made to build it, so it
 * works offline, costs nothing, and cannot invent a diagnosis or label.
 * The stored chat messages themselves are never changed.
 */
import type { ChatApiMessage } from './chatRequest';

export const CHAT_MEMORY_MAX_CHARS = 1200;
export const CHAT_MEMORY_RECENT_WINDOW = 12;

const SNIPPET_CHARS = 180;

function snippet(content: string): string {
  const clean = content.replace(/\s+/g, ' ').trim();
  if (clean.length <= SNIPPET_CHARS) return clean;
  // Keep both ends so Bangla/mixed text keeps its opening context and ask.
  const head = Math.floor(SNIPPET_CHARS * 0.6);
  const tail = SNIPPET_CHARS - head - 1;
  return `${clean.slice(0, head)}…${clean.slice(-tail)}`;
}

/**
 * Builds a compact summary of turns older than the recent verbatim window.
 * Returns '' when there is nothing older to remember. Earliest older turns
 * are kept first (what the person first explained), then the most recent
 * older turns, until the character cap is reached.
 */
export function buildExtractiveChatSummary(
  stored: ReadonlyArray<ChatApiMessage>,
  recentWindow = CHAT_MEMORY_RECENT_WINDOW,
  maxChars = CHAT_MEMORY_MAX_CHARS,
): string {
  if (stored.length <= recentWindow) return '';
  const older = stored.slice(0, stored.length - recentWindow);
  const lines: string[] = [];
  let used = 0;
  const add = (m: ChatApiMessage) => {
    const label =
      m.role === 'user' ? 'Earlier you said' : 'Companion suggested';
    const line = `- ${label}: ${snippet(m.content)}`;
    if (used + line.length + 1 > maxChars) return false;
    lines.push(line);
    used += line.length + 1;
    return true;
  };
  // First half of the budget: earliest context. Second half: latest older.
  const half = Math.floor(older.length / 2);
  for (const m of older.slice(0, half)) {
    if (used > maxChars / 2) break;
    add(m);
  }
  for (const m of older.slice(half)) add(m);
  return lines.join('\n');
}

export function chatMemoryStorageKey(scope: string): string {
  return `psw_chat_memory_v1:${scope}`;
}

function storageFor(scope: string): Storage | null {
  try {
    return scope === 'guest' ? sessionStorage : localStorage;
  } catch {
    return null;
  }
}

/** User-edited summary override, or null when the auto summary applies. */
export function readChatMemoryOverride(scope: string): string | null {
  try {
    return storageFor(scope)?.getItem(chatMemoryStorageKey(scope)) ?? null;
  } catch {
    return null;
  }
}

export function writeChatMemoryOverride(scope: string, value: string): void {
  try {
    storageFor(scope)?.setItem(
      chatMemoryStorageKey(scope),
      value.slice(0, CHAT_MEMORY_MAX_CHARS),
    );
  } catch {
    // Storage full/blocked: memory simply falls back to the auto summary.
  }
}

export function clearChatMemory(scope: string): void {
  try {
    storageFor(scope)?.removeItem(chatMemoryStorageKey(scope));
  } catch {
    // Nothing else to do; the in-memory state is cleared by the caller.
  }
}
