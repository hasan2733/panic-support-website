/**
 * Learning progress store — reader sections read, MCQ scores and the
 * reader font size, kept on this device per account scope.
 *
 * The shape is a versioned JSON object so it is export-friendly:
 * `serializeLearningProgress` returns exactly what an export file should
 * embed, and `parseLearningProgress` validates an imported copy back.
 * At rest it is AES-GCM encrypted (issue #512) via
 * encryptedObjectStore under the same scoped key, so pre-encryption
 * plain JSON migrates in place on first read; a corrupt envelope
 * reads as empty, never a clear-text fallback. While decryption is
 * pending the sync read is empty and callers must not save over it
 * (`learningProgressPending`) — subscribers re-render when the real
 * progress lands.
 *
 * Every save dispatches LEARNING_PROGRESS_EVENT on window so the library
 * list and an open reader stay in sync without prop drilling; other tabs
 * are covered by the native `storage` event (see subscribe helper).
 */
import {
  getActiveDataScope,
  scopedKey,
  type DataScope,
} from './dataStores';
import { createEncryptedObjectStore } from './encryptedObjectStore';

export const LEARNING_PROGRESS_KEY = 'psw_learning_progress_v1';
export const LEARNING_PROGRESS_EVENT = 'psw-learning-progress-changed';

export const FONT_SCALES = [0.9, 1, 1.15, 1.3] as const;
export type FontScale = (typeof FONT_SCALES)[number];

/** One missed MCQ question waiting for a gentle review (#483). */
export interface ReviewDeckItem {
  /** `fixed:<index>` or the source line — never a round index. */
  sourceKey: string;
  lang: 'en' | 'bn';
  missedAt: number;
  /** Resurfaces at/after this time (missed + 1 day). */
  dueAt: number;
  misses: number;
}

export interface DocProgress {
  readSectionIds: string[];
  lastSectionId?: string;
  updatedAt: number;
  mcq: {
    rounds: number;
    lastScore: number;
    lastTotal: number;
    bestScore: number;
    bestTotal: number;
    correctTotal: number;
    questionsTotal: number;
    lastPlayedAt?: number;
    /** Missed-question review deck (#483), capped, oldest dropped. */
    reviewDeck: ReviewDeckItem[];
  };
}

/** Deck cap per document; beyond it the oldest misses drop off. */
export const REVIEW_DECK_CAP = 20;
/** A missed question resurfaces after a day, not immediately. */
export const REVIEW_DUE_MS = 24 * 60 * 60 * 1000;

export interface LearningProgress {
  version: 1;
  fontScale: FontScale;
  docs: Record<string, DocProgress>;
}

export function emptyLearningProgress(): LearningProgress {
  return { version: 1, fontScale: 1, docs: {} };
}

function emptyDoc(now: number): DocProgress {
  return {
    readSectionIds: [],
    updatedAt: now,
    mcq: {
      rounds: 0,
      lastScore: 0,
      lastTotal: 0,
      bestScore: 0,
      bestTotal: 0,
      correctTotal: 0,
      questionsTotal: 0,
      reviewDeck: [],
    },
  };
}

const clampInt = (value: unknown, min: number, max: number): number => {
  const n =
    typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 0;
  return Math.min(max, Math.max(min, n));
};

const cleanId = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= 200
    ? value
    : null;

const cleanDeck = (raw: unknown): ReviewDeckItem[] => {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, ReviewDeckItem>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const sourceKey =
      typeof e.sourceKey === 'string' && e.sourceKey.length > 0 && e.sourceKey.length <= 1000
        ? e.sourceKey
        : null;
    if (!sourceKey) continue;
    const lang = e.lang === 'bn' ? 'bn' : 'en';
    const missedAt = clampInt(e.missedAt, 0, Number.MAX_SAFE_INTEGER);
    const dueAt = clampInt(e.dueAt, 0, Number.MAX_SAFE_INTEGER);
    byKey.set(`${lang}:${sourceKey}`, {
      sourceKey,
      lang,
      missedAt,
      dueAt: dueAt || missedAt + REVIEW_DUE_MS,
      misses: Math.max(1, clampInt(e.misses, 0, 1000)),
    });
  }
  return [...byKey.values()]
    .sort((a, b) => a.dueAt - b.dueAt)
    .slice(-REVIEW_DECK_CAP);
};

/**
 * Validates unknown data (storage, import) into a safe progress object.
 * Migration: progress written before #483 has no `reviewDeck`; it parses
 * to an empty deck with every other field preserved. The deck rides the
 * same learningProgress store, so export/import/delete-all/wipe/logout
 * and signed-in sync cover it exactly like the rest of the store.
 */
export function parseLearningProgress(raw: unknown): LearningProgress {
  const out = emptyLearningProgress();
  if (!raw || typeof raw !== 'object') return out;
  const data = raw as Record<string, unknown>;
  if ((FONT_SCALES as readonly number[]).includes(data.fontScale as number)) {
    out.fontScale = data.fontScale as FontScale;
  }
  if (!data.docs || typeof data.docs !== 'object') return out;
  for (const [docId, value] of Object.entries(
    data.docs as Record<string, unknown>,
  )) {
    if (!cleanId(docId) || !value || typeof value !== 'object') continue;
    const doc = value as Record<string, unknown>;
    const mcqRaw =
      doc.mcq && typeof doc.mcq === 'object'
        ? (doc.mcq as Record<string, unknown>)
        : {};
    const readSectionIds = Array.isArray(doc.readSectionIds)
      ? [
          ...new Set(
            doc.readSectionIds
              .map(cleanId)
              .filter((x): x is string => Boolean(x)),
          ),
        ].slice(0, 100)
      : [];
    out.docs[docId] = {
      readSectionIds,
      lastSectionId: cleanId(doc.lastSectionId) ?? undefined,
      updatedAt: clampInt(doc.updatedAt, 0, Number.MAX_SAFE_INTEGER),
      mcq: {
        rounds: clampInt(mcqRaw.rounds, 0, 100000),
        lastScore: clampInt(mcqRaw.lastScore, 0, 1000),
        lastTotal: clampInt(mcqRaw.lastTotal, 0, 1000),
        bestScore: clampInt(mcqRaw.bestScore, 0, 1000),
        bestTotal: clampInt(mcqRaw.bestTotal, 0, 1000),
        correctTotal: clampInt(mcqRaw.correctTotal, 0, 1000000),
        questionsTotal: clampInt(mcqRaw.questionsTotal, 0, 1000000),
        lastPlayedAt:
          typeof mcqRaw.lastPlayedAt === 'number' &&
          Number.isFinite(mcqRaw.lastPlayedAt)
            ? mcqRaw.lastPlayedAt
            : undefined,
        reviewDeck: cleanDeck(mcqRaw.reviewDeck),
      },
    };
  }
  return out;
}

/** Export-friendly plain object (deep copy; safe to JSON.stringify). */
export function serializeLearningProgress(
  progress: LearningProgress,
): LearningProgress {
  return parseLearningProgress(JSON.parse(JSON.stringify(progress)) as unknown);
}

export function learningProgressStorageKey(
  scope: DataScope = getActiveDataScope(),
): string {
  return scopedKey(LEARNING_PROGRESS_KEY, scope);
}

const store = createEncryptedObjectStore<LearningProgress>({
  keyId: 'learning-progress-aes-gcm',
  storageKey: learningProgressStorageKey,
  storageKeyPrefix: LEARNING_PROGRESS_KEY,
  parse: parseLearningProgress,
  empty: emptyLearningProgress,
  changedEvent: LEARNING_PROGRESS_EVENT,
});

/** True while encrypted progress for the active scope decrypts. */
export function learningProgressPending(
  scope: DataScope = getActiveDataScope(),
): boolean {
  return store.read(scope).pending;
}

export function loadLearningProgress(
  scope: DataScope = getActiveDataScope(),
): LearningProgress {
  return store.read(scope).value;
}

/** Async read that waits for decryption/migration (export/import). */
export const loadLearningProgressAsync = (
  scope: DataScope = getActiveDataScope(),
): Promise<LearningProgress> => store.readAsync(scope);

export function saveLearningProgress(
  progress: LearningProgress,
  scope: DataScope = getActiveDataScope(),
): void {
  store.write(serializeLearningProgress(progress), scope);
}

export const flushLearningProgressWrites = (
  scope: DataScope = getActiveDataScope(),
): Promise<void> => store.flush(scope);
export const decryptLearningProgress = (
  raw: string,
): Promise<LearningProgress> => store.decryptRaw(raw);
export const clearLearningProgressCache = (scope: DataScope): void =>
  store.clearCache(scope);

/** Calls `onChange` on saves in this tab and on `storage` from other tabs. */
export function subscribeLearningProgress(onChange: () => void): () => void {
  return store.subscribe(onChange);
}

/* ------------------------- pure updates ------------------------- */

export function setFontScale(
  progress: LearningProgress,
  fontScale: FontScale,
): LearningProgress {
  return { ...progress, fontScale };
}

export function stepFontScale(
  progress: LearningProgress,
  direction: 1 | -1,
): LearningProgress {
  const index = FONT_SCALES.indexOf(progress.fontScale);
  const next = Math.min(FONT_SCALES.length - 1, Math.max(0, index + direction));
  return setFontScale(progress, FONT_SCALES[next]);
}

export function markSectionRead(
  progress: LearningProgress,
  docId: string,
  sectionId: string,
  read = true,
  now = Date.now(),
): LearningProgress {
  const doc = progress.docs[docId] ?? emptyDoc(now);
  const readSectionIds = read
    ? [...new Set([...doc.readSectionIds, sectionId])]
    : doc.readSectionIds.filter((id) => id !== sectionId);
  return {
    ...progress,
    docs: {
      ...progress.docs,
      [docId]: {
        ...doc,
        readSectionIds,
        lastSectionId: sectionId,
        updatedAt: now,
      },
    },
  };
}

/** Remember where the reader stopped, so reopening resumes that chapter. */
export function setLastSection(
  progress: LearningProgress,
  docId: string,
  sectionId: string,
  now = Date.now(),
): LearningProgress {
  const doc = progress.docs[docId] ?? emptyDoc(now);
  if (doc.lastSectionId === sectionId) return progress;
  return {
    ...progress,
    docs: {
      ...progress.docs,
      [docId]: { ...doc, lastSectionId: sectionId, updatedAt: now },
    },
  };
}

export function recordMcqResult(
  progress: LearningProgress,
  docId: string,
  score: number,
  total: number,
  now = Date.now(),
): LearningProgress {
  const safeTotal = clampInt(total, 0, 1000);
  const safeScore = Math.min(safeTotal, clampInt(score, 0, 1000));
  if (safeTotal === 0) return progress;
  const doc = progress.docs[docId] ?? emptyDoc(now);
  const bestRatio = doc.mcq.bestTotal
    ? doc.mcq.bestScore / doc.mcq.bestTotal
    : -1;
  const isBest = safeScore / safeTotal >= bestRatio;
  return {
    ...progress,
    docs: {
      ...progress.docs,
      [docId]: {
        ...doc,
        updatedAt: now,
        mcq: {
          ...doc.mcq,
          rounds: doc.mcq.rounds + 1,
          lastScore: safeScore,
          lastTotal: safeTotal,
          bestScore: isBest ? safeScore : doc.mcq.bestScore,
          bestTotal: isBest ? safeTotal : doc.mcq.bestTotal,
          correctTotal: doc.mcq.correctTotal + safeScore,
          questionsTotal: doc.mcq.questionsTotal + safeTotal,
          lastPlayedAt: now,
        },
      },
    },
  };
}

export interface McqOutcome {
  sourceKey: string;
  lang: 'en' | 'bn';
  correct: boolean;
}

/**
 * Fold one finished round's outcomes into the review deck (#483):
 * a correct answer retires the question; a miss adds/reschedules it
 * for tomorrow. No streaks, no score pressure — the deck is capped
 * and the oldest misses drop off first.
 */
export function updateReviewDeck(
  progress: LearningProgress,
  docId: string,
  outcomes: readonly McqOutcome[],
  now = Date.now(),
): LearningProgress {
  if (outcomes.length === 0) return progress;
  const doc = progress.docs[docId] ?? emptyDoc(now);
  const byKey = new Map(
    doc.mcq.reviewDeck.map((item) => [`${item.lang}:${item.sourceKey}`, item]),
  );
  for (const outcome of outcomes) {
    if (!outcome.sourceKey) continue;
    const key = `${outcome.lang}:${outcome.sourceKey}`;
    if (outcome.correct) {
      byKey.delete(key);
    } else {
      const existing = byKey.get(key);
      byKey.set(key, {
        sourceKey: outcome.sourceKey,
        lang: outcome.lang,
        missedAt: now,
        dueAt: now + REVIEW_DUE_MS,
        misses: (existing?.misses ?? 0) + 1,
      });
    }
  }
  const reviewDeck = [...byKey.values()]
    .sort((a, b) => a.dueAt - b.dueAt || a.missedAt - b.missedAt)
    .slice(-REVIEW_DECK_CAP);
  return {
    ...progress,
    docs: {
      ...progress.docs,
      [docId]: {
        ...doc,
        updatedAt: now,
        mcq: { ...doc.mcq, reviewDeck },
      },
    },
  };
}

/** Deck items due for review now (oldest due first). */
export function dueReviewItems(
  progress: LearningProgress,
  docId: string,
  now = Date.now(),
): ReviewDeckItem[] {
  return (progress.docs[docId]?.mcq.reviewDeck ?? []).filter(
    (item) => item.dueAt <= now,
  );
}

/** Total due review questions across every document (Learn entry). */
export function dueReviewCount(
  progress: LearningProgress,
  now = Date.now(),
): number {
  return Object.values(progress.docs).reduce(
    (sum, doc) =>
      sum + doc.mcq.reviewDeck.filter((item) => item.dueAt <= now).length,
    0,
  );
}

/** Percent of a document's sections marked read (0–100, rounded). */
export function docProgressPercent(
  progress: LearningProgress,
  docId: string,
  sectionIds: readonly string[],
): number {
  if (sectionIds.length === 0) return 0;
  const read = new Set(progress.docs[docId]?.readSectionIds ?? []);
  const done = sectionIds.filter((id) => read.has(id)).length;
  return Math.round((done / sectionIds.length) * 100);
}
