/**
 * Cursor pagination for signed-in chat history (#520).
 *
 * The live subscription loads only the most recent
 * CHAT_HISTORY_LIMIT messages. Older pages are fetched on demand,
 * one bounded page at a time, with a Firestore document-snapshot
 * cursor (`startAfter(oldestLoadedDoc)`) — never an offset scan and
 * never a second orderBy that would need a composite index. The
 * snapshot cursor also handles createdAt ties exactly, because
 * Firestore's implicit document-id ordering is part of the cursor.
 *
 * Guest chat never reaches this module: it stays session-only.
 * Export / delete-all / clear-chat read or delete the whole
 * collection in lib/db.ts, so paged-in messages need no special
 * handling there; the caller only has to drop its paged state (and
 * ignore in-flight pages) when history is cleared or the account
 * changes, so nothing older resurrects.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
} from 'firebase/firestore';
import { db } from './firestore';
import type { ChatMessage } from '../types';

export interface PagedChatMessage extends ChatMessage {
  id: string;
  source?: string;
  sourceLabel?: string;
}

/** Messages per older-history page. Bounded reads per tap. */
export const CHAT_HISTORY_PAGE_SIZE = 100;

export interface OlderChatPage {
  /** Page messages, oldest first. */
  messages: PagedChatMessage[];
  /** True when no older messages remain beyond this page. */
  exhausted: boolean;
}

function messageTime(m: PagedChatMessage): number {
  return m.timestamp ?? m.createdAt ?? 0;
}

/**
 * Merge a fetched older page into the already-loaded messages.
 * Dedupes by document id (the live window and a page can overlap
 * when new messages arrive between taps) and returns chronological
 * order, matching the transcript sort in AIChat.
 */
export function mergeChatHistory(
  loaded: readonly PagedChatMessage[],
  older: readonly PagedChatMessage[],
): PagedChatMessage[] {
  const byId = new Map<string, PagedChatMessage>();
  for (const m of older) byId.set(m.id, m);
  // Loaded (live) copy wins on overlap: it is the fresher snapshot.
  for (const m of loaded) byId.set(m.id, m);
  return [...byId.values()].sort(
    (a, b) =>
      messageTime(a) - messageTime(b) ||
      (a.createdAt ?? 0) - (b.createdAt ?? 0) ||
      a.id.localeCompare(b.id),
  );
}

/**
 * Fetch the page of messages immediately older than `oldestId`.
 * Reads at most pageSize + 1 documents: the extra probe document
 * tells us honestly whether history is exhausted, and is not kept
 * (the next tap re-reads it as part of its page, so the cursor
 * always advances from a kept message).
 */
export async function fetchOlderChatPage(
  uid: string,
  oldestId: string,
  pageSize: number = CHAT_HISTORY_PAGE_SIZE,
): Promise<OlderChatPage> {
  const cursorSnap = await getDoc(
    doc(db, 'users', uid, 'chatMessages', oldestId),
  );
  if (!cursorSnap.exists()) {
    // Cursor document was deleted (e.g. clear-chat raced the tap):
    // there is no stable place to page from, so stop honestly
    // instead of guessing an offset.
    return { messages: [], exhausted: true };
  }
  const snap = await getDocs(
    query(
      collection(db, 'users', uid, 'chatMessages'),
      orderBy('createdAt', 'desc'),
      startAfter(cursorSnap),
      limit(pageSize + 1),
    ),
  );
  const docs = snap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<PagedChatMessage, 'id'>),
  }));
  const exhausted = docs.length <= pageSize;
  const page = exhausted ? docs : docs.slice(0, pageSize);
  return { messages: page.reverse(), exhausted };
}
