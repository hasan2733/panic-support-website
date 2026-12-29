import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchOlderChatPage,
  mergeChatHistory,
  type PagedChatMessage,
} from './chatHistoryPaging';

/**
 * #520 cursor pagination: bounded pages, snapshot cursor (no offset
 * scan), honest exhaustion, dedupe on overlap.
 */

const fs = vi.hoisted(() => ({
  cursorExists: true,
  // Documents the fake query returns, newest first (desc order).
  pageDocs: [] as { id: string; data: () => Record<string, unknown> }[],
  queryArgs: [] as unknown[],
  limitArg: null as number | null,
  startAfterArg: null as unknown,
}));

vi.mock('./firestore', () => ({ db: { fake: true } }));
vi.mock('firebase/firestore', () => ({
  collection: (...args: unknown[]) => ({ kind: 'collection', args }),
  doc: (...args: unknown[]) => ({ kind: 'doc', args }),
  getDoc: async () => ({
    exists: () => fs.cursorExists,
    id: 'cursor-doc',
  }),
  getDocs: async (q: unknown) => {
    fs.queryArgs = [q];
    return { docs: fs.pageDocs };
  },
  limit: (n: number) => {
    fs.limitArg = n;
    return { kind: 'limit', n };
  },
  orderBy: (field: string, dir: string) => ({ kind: 'orderBy', field, dir }),
  query: (...args: unknown[]) => ({ kind: 'query', args }),
  startAfter: (cursor: unknown) => {
    fs.startAfterArg = cursor;
    return { kind: 'startAfter', cursor };
  },
}));

const msg = (
  id: string,
  createdAt: number,
  content = `message ${id}`,
): PagedChatMessage => ({
  id,
  role: 'user',
  content,
  createdAt,
  timestamp: createdAt,
});

const fakeDoc = (m: PagedChatMessage) => ({
  id: m.id,
  data: () => ({
    role: m.role,
    content: m.content,
    createdAt: m.createdAt,
    timestamp: m.timestamp,
  }),
});

describe('mergeChatHistory (#520)', () => {
  it('prepends an older page in chronological order', () => {
    const loaded = [msg('m3', 3), msg('m4', 4)];
    const older = [msg('m1', 1), msg('m2', 2)];
    expect(mergeChatHistory(loaded, older).map((m) => m.id)).toEqual([
      'm1',
      'm2',
      'm3',
      'm4',
    ]);
  });

  it('dedupes overlap and keeps the live copy', () => {
    const loaded = [msg('m2', 2, 'live copy'), msg('m3', 3)];
    const older = [msg('m1', 1), msg('m2', 2, 'stale copy')];
    const merged = mergeChatHistory(loaded, older);
    expect(merged.map((m) => m.id)).toEqual(['m1', 'm2', 'm3']);
    expect(merged[1].content).toBe('live copy');
  });

  it('orders createdAt ties by id, matching the transcript sort', () => {
    const merged = mergeChatHistory([msg('b', 5)], [msg('a', 5)]);
    expect(merged.map((m) => m.id)).toEqual(['a', 'b']);
  });
});

describe('fetchOlderChatPage (#520)', () => {
  beforeEach(() => {
    fs.cursorExists = true;
    fs.pageDocs = [];
    fs.limitArg = null;
    fs.startAfterArg = null;
  });

  it('pages with a snapshot cursor and a bounded limit', async () => {
    fs.pageDocs = [fakeDoc(msg('m2', 2)), fakeDoc(msg('m1', 1))];
    const page = await fetchOlderChatPage('u1', 'm3', 100);
    expect(fs.limitArg).toBe(101); // page + exhaustion probe
    expect(fs.startAfterArg).toMatchObject({ id: 'cursor-doc' });
    expect(page.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(page.exhausted).toBe(true);
  });

  it('reports not-exhausted and drops the probe document', async () => {
    // Desc order from Firestore: newest of the older page first.
    fs.pageDocs = [fakeDoc(msg('m3', 3)), fakeDoc(msg('m2', 2)), fakeDoc(msg('m1', 1))];
    const page = await fetchOlderChatPage('u1', 'm4', 2);
    expect(page.messages.map((m) => m.id)).toEqual(['m2', 'm3']);
    expect(page.exhausted).toBe(false);
  });

  it('stops honestly when the cursor document is gone (clear-chat race)', async () => {
    fs.cursorExists = false;
    const page = await fetchOlderChatPage('u1', 'gone', 100);
    expect(page).toEqual({ messages: [], exhausted: true });
  });

  it('multi-page walk reaches the start and then stops', async () => {
    const all = [msg('m1', 1), msg('m2', 2), msg('m3', 3), msg('m4', 4), msg('m5', 5)];
    let loaded = [all[4]];
    let exhausted = false;
    let guard = 0;
    while (!exhausted && guard < 10) {
      guard += 1;
      const oldest = loaded[0];
      const olderDesc = all
        .filter((m) => m.createdAt < oldest.createdAt)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 3) // pageSize 2 + probe
        .map(fakeDoc);
      fs.pageDocs = olderDesc;
      const page = await fetchOlderChatPage('u1', oldest.id, 2);
      loaded = mergeChatHistory(loaded, page.messages);
      exhausted = page.exhausted;
    }
    expect(loaded.map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    expect(exhausted).toBe(true);
  });
});
