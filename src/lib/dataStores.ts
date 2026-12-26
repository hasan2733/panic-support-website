/**
 * dataStores — the single registry of every place user data lives.
 *
 * Export (v2), import validation, delete-all, logout cleanup and
 * account scoping all derive from this list, so a new store added here
 * is automatically exported, validated on import and wiped. Before
 * this registry existed, export was Firestore-only (Drama reflections,
 * local prefs and local-only check-ins were silently missing) and
 * delete-all left local stores behind.
 *
 * This module intentionally has NO static imports: it is reached from
 * AuthContext (entry chunk), so Firestore and the encrypted-store
 * modules are only pulled in through dynamic import() inside the
 * async helpers. Key names below are the registry's source of truth;
 * the owning modules import their scoped-key helpers from here where
 * they can, and a test pins the remaining literal constants to these.
 */

/* ------------------------------------------------------------------ */
/* Account scope                                                       */
/* ------------------------------------------------------------------ */

/** A data scope: a signed-in uid, or null for the guest scope. */
export type DataScope = string | null;

export const scopeName = (scope: DataScope): string => scope ?? 'guest';

/**
 * Scoped localStorage key for a store whose guest copy keeps the
 * historical unscoped key (so existing guest data is still found) and
 * whose signed-in copies live under `<base>_<uid>`. Legacy unscoped
 * values therefore belong to the guest scope only — they are never
 * adopted into an account, so one person's prefs cannot leak into
 * another account on a shared device.
 */
export const scopedKey = (base: string, scope: DataScope): string =>
  scope ? `${base}_${scope}` : base;

/** Key that always carries the scope suffix, guest included. */
export const alwaysScopedKey = (base: string, scope: DataScope): string =>
  `${base}_${scopeName(scope)}`;

let activeScope: DataScope = null;

/** The scope whose data the UI is currently showing. */
export function getActiveDataScope(): DataScope {
  return activeScope;
}

export const DATA_SCOPE_CHANGED_EVENT = 'psw-data-scope-changed';

/**
 * Stores whose working copy lives in an unscoped "active slot" because
 * existing call sites (Settings) write the unscoped key directly.
 * On a scope switch the slot is stashed under the old scope and the
 * new scope's stash (if any) is restored, so an API key entered by
 * one account is never visible to the next.
 */
const ACTIVE_SLOT_KEYS = [
  'psw_openrouter_key',
  'psw_openrouter_model',
  'psw_sync_key',
] as const;

function swapActiveSlots(from: DataScope, to: DataScope): void {
  try {
    for (const base of ACTIVE_SLOT_KEYS) {
      const current = localStorage.getItem(base);
      const stashKey = alwaysScopedKey(base, from);
      if (current === null) localStorage.removeItem(stashKey);
      else localStorage.setItem(stashKey, current);
      const next = localStorage.getItem(alwaysScopedKey(base, to));
      if (next === null) localStorage.removeItem(base);
      else localStorage.setItem(base, next);
    }
  } catch {
    /* storage unavailable: nothing to swap */
  }
}

/**
 * Point the app at a new account scope. Called by AuthContext on
 * every auth-state change BEFORE the user state is published, so
 * components mounting for the new account read only its data.
 * Idempotent for the same scope.
 */
export function activateDataScope(scope: DataScope): void {
  if (scope === activeScope) return;
  const from = activeScope;
  activeScope = scope;
  swapActiveSlots(from, scope);
  try {
    window.dispatchEvent(
      new CustomEvent(DATA_SCOPE_CHANGED_EVENT, { detail: { scope } }),
    );
  } catch {
    /* non-DOM environment */
  }
}

/** Test-only reset of the module scope (does not touch storage). */
export function __resetActiveDataScopeForTests(): void {
  activeScope = null;
}

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

/** Every Firestore collection under users/{uid}/. */
export const FIRESTORE_COLLECTIONS = [
  'thoughtRecords',
  'episodes',
  'reflections',
  'practiceSessions',
  'favorites',
  'faithNotes',
  'chatMessages',
  'plans',
  'copingCards',
  'moodLogs',
  'sleepLogs',
  'dailyCheckins',
  'exposureSteps',
  // Medicine/routine reminders (lib/routine.ts): signed-in sync to
  // the account database; guests keep encrypted local copies only.
  'routineItems',
  'routineLog',
  // Account-synced settings docs (trusted contacts, support messages,
  // language, motivational prefs, tombstones, opt-in synced API key).
  // Included so export/delete-all cover them; the API key value itself
  // is redacted on export and never imported.
  'settings',
] as const;

export type FirestoreCollection = (typeof FIRESTORE_COLLECTIONS)[number];

export type LocalStoreKind =
  | 'encrypted-checkins'
  | 'encrypted-contacts'
  | 'encrypted-emergency-contacts'
  | 'encrypted-routine'
  | 'encrypted-support-messages'
  | 'pending-sync'
  | 'json'
  | 'string'
  | 'boolean'
  | 'active-slot'
  | 'secret-never-export'
  | 'device-only';

export interface LocalStore {
  /** Stable id used in the export file's `local` section. */
  id: string;
  kind: LocalStoreKind;
  /** localStorage key for a scope, or null when not a plain key. */
  key: (scope: DataScope) => string | null;
  /** Include the value in exports (secrets and caches: no). */
  exportable: boolean;
  /**
   * Clear this store for a scope on delete-all / account deletion.
   * Device-only stores (language, appearance, PIN) survive an account
   * wipe only when `clearOnWipe` is false; PIN is cleared because a
   * deleted account should not leave a lock behind.
   */
  clearOnWipe: boolean;
  /**
   * Clear on logout. Encrypted, account-scoped stores that may hold
   * not-yet-synced data (check-ins, pending sync) are retained so
   * signing back in can finish syncing instead of losing entries;
   * they are encrypted and scoped, so nothing leaks to another
   * account. Everything plaintext or sensitive is cleared.
   */
  clearOnLogout: boolean;
}

const guestBase = (base: string) => (scope: DataScope) =>
  scopedKey(base, scope);
const always = (base: string) => (scope: DataScope) =>
  alwaysScopedKey(base, scope);

export const LOCAL_STORES: readonly LocalStore[] = [
  {
    id: 'dailyCheckinsLocal',
    kind: 'encrypted-checkins',
    key: always('psw_daily_checkins'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: false,
  },
  {
    id: 'checkinLearned',
    kind: 'boolean',
    key: always('psw_checkin_learned'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'pendingSync',
    kind: 'pending-sync',
    key: always('psw_pending_sync'),
    // Queued writes are already represented by their source records;
    // exporting the queue would re-apply stale writes on import.
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: false,
  },
  {
    id: 'dramaReflections',
    kind: 'json',
    // Drama guest copy keeps the historical base key; uid copies are
    // `<base>:<uid>` (see dramaTriangle.scopedStorageKey).
    key: (scope) =>
      scope
        ? `psw_drama_triangle_reflections_v1:${encodeURIComponent(scope)}`
        : 'psw_drama_triangle_reflections_v1',
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'dramaRecent',
    kind: 'json',
    key: (scope) =>
      scope
        ? `psw_drama_triangle_recent_v1:${encodeURIComponent(scope)}`
        : 'psw_drama_triangle_recent_v1',
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'journalDraft',
    kind: 'json',
    key: always('psw_journal_draft'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'trustedContactsLocal',
    kind: 'encrypted-contacts',
    key: always('psw_trusted_contacts_enc'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'supportMessagesLocal',
    kind: 'encrypted-support-messages',
    key: always('psw_support_messages_enc'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Parallel store (lib/emergencyContacts.ts): AES-GCM encrypted
    // record {version, contacts, hiddenPredefinedIds, updatedAt}
    // (pre-encryption plain-JSON values migrate on read). Registered
    // here so export/import/delete-all/logout cover it; the legacy
    // psw_emergency_contacts_<scope> plaintext key is separate (below).
    id: 'emergencyContacts',
    kind: 'encrypted-emergency-contacts',
    key: always('psw_emergency_contacts_v1'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Parallel store (lib/learningProgress.ts): versioned JSON object,
    // guest keeps the base key (scopedKey convention of that module).
    id: 'learningProgress',
    kind: 'json',
    key: guestBase('psw_learning_progress_v1'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'islamicComfortOptIn',
    kind: 'boolean',
    key: guestBase('psw_islamic_comfort_opt_in'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'checkinReminder',
    kind: 'json',
    key: guestBase('psw_checkin_reminder'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Medicine/routine reminders (lib/routine.ts): AES-GCM encrypted
    // local cache, always account-scoped (guest included); signed-in
    // rows also sync to users/{uid}/routineItems.
    id: 'routineItems',
    kind: 'encrypted-routine',
    key: always('psw_routine_items'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'routineLog',
    kind: 'encrypted-routine',
    key: always('psw_routine_log'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'toolbox',
    kind: 'json',
    key: guestBase('psw_toolbox'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'chatProvider',
    kind: 'string',
    key: guestBase('psw_chat_provider'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'keylessModel',
    kind: 'string',
    key: guestBase('psw_keyless_model'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'openrouterModel',
    kind: 'active-slot',
    key: always('psw_openrouter_model'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'openrouterKey',
    kind: 'secret-never-export',
    key: always('psw_openrouter_key'),
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'syncKeyPref',
    kind: 'active-slot',
    key: always('psw_sync_key'),
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'appearance',
    kind: 'device-only',
    key: () => 'psw_appearance',
    exportable: true,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    id: 'language',
    kind: 'device-only',
    key: () => 'psw_language',
    exportable: true,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    id: 'summaryLanguage',
    kind: 'device-only',
    key: () => 'psw_summary_lang',
    exportable: true,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    id: 'soundGardenMuted',
    kind: 'device-only',
    key: () => 'panic-sound-garden-muted',
    exportable: true,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    // Public-content caches + auth resend timestamp: not user data,
    // never exported, cleared on wipe so delete-all leaves nothing.
    id: 'deviceCaches',
    kind: 'device-only',
    key: () => 'psw_timed_quran_cache_v1',
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: false,
  },
  {
    id: 'latestArticlesCache',
    kind: 'device-only',
    key: () => 'psw_latest_articles_v2',
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: false,
  },
  {
    // PIN throttling bookkeeping: wiped with the account, kept on
    // logout so signing out cannot reset the lockout counter.
    id: 'pinAttempts',
    kind: 'device-only',
    key: () => 'psw_pin_attempts',
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: false,
  },
  {
    id: 'verifyResendAt',
    kind: 'device-only',
    key: () => 'psw_verify_resend_at',
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: false,
  },
  {
    id: 'pinLock',
    kind: 'secret-never-export',
    key: () => 'psw_pin_lock',
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: false,
  },
];

/** Legacy/plaintext keys that must never survive a wipe or logout. */
export const LEGACY_LOCAL_KEYS = [
  'psw_daily_checkins',
  'psw_checkin_learned',
  'psw_journal_draft',
  'psw_drama_triangle_reflections',
  'psw_drama_triangle_recent',
  // Unscoped pre-registry copies: nothing reads them any more, but a
  // wipe must not leave plaintext contacts/messages behind.
  'psw_trusted_contacts',
  'psw_emergency_contacts',
  'psw_support_messages_enc',
  'psw_pending_sync',
  'psw_latest_articles_v1',
] as const;

const legacyScopedKeys = (scope: DataScope): string[] => [
  `psw_trusted_contacts_${scopeName(scope)}`,
  `psw_emergency_contacts_${scopeName(scope)}`,
  // Pre-v1 Drama keys (checkin.dramaReflectionKey format).
  `psw_drama_triangle_reflections_${scopeName(scope)}`,
  `psw_drama_triangle_recent_${scopeName(scope)}`,
];

/* ------------------------------------------------------------------ */
/* Clearing                                                            */
/* ------------------------------------------------------------------ */

function removeKeys(keys: Iterable<string>): void {
  try {
    for (const k of keys) localStorage.removeItem(k);
  } catch {
    /* storage unavailable */
  }
}

/**
 * Clear module-level memory caches for a scope so deleted trusted
 * contacts / support messages / check-ins cannot resurrect from RAM
 * (the original wipe bug: storage was removed but the in-memory copy
 * was re-uploaded on next load).
 */
type MemoryCacheClearer = (scope: DataScope) => void | Promise<void>;
const registeredCacheClearers = new Map<string, MemoryCacheClearer>();

/**
 * Extension point for new stores (reachOut, games, ...): a module
 * that keeps an in-memory copy of user data registers its clearer
 * here (id = its LOCAL_STORES id) so delete-all/logout cannot leave
 * a RAM copy that resurrects on the next save. Registering the same
 * id twice replaces the clearer. Returns an unregister function.
 * Coordinator checklist for a new store: (1) add a LOCAL_STORES entry
 * with its exact key, (2) register a cache clearer if it caches in
 * memory, (3) if it is a Firestore collection, also add it to
 * FIRESTORE_COLLECTIONS *and* firestore.rules isKnownCollection in
 * the same change — registering a collection the rules deny would
 * break export/wipe for everyone.
 */
export function registerMemoryCacheClearer(
  id: string,
  clearer: MemoryCacheClearer,
): () => void {
  registeredCacheClearers.set(id, clearer);
  return () => {
    if (registeredCacheClearers.get(id) === clearer) {
      registeredCacheClearers.delete(id);
    }
  };
}

export async function clearMemoryCaches(
  scope: DataScope,
  reason: 'wipe' | 'logout' = 'wipe',
): Promise<void> {
  // Each clearer is isolated: one failing dynamic import must not
  // stop the others (or make a completed key wipe look failed).
  const jobs: Promise<void>[] = [
    import('./trustedContacts').then((m) => m.clearTrustedContactsCache(scope)),
    import('./supportMessages').then((m) => m.clearSupportMessagesCache(scope)),
    import('./checkinStorage').then((m) => m.clearCheckInCache(scope)),
    import('./emergencyContacts').then((m) =>
      m.clearEmergencyContactsCache(scope),
    ),
    import('./routine').then(async (m) => {
      m.clearRoutineCache(scope);
      // On wipe, strip queued routine writes so delete-all cannot
      // be undone by a pending op flushing afterwards. On logout the
      // encrypted queue is retained (like check-ins) so unsynced
      // rows still reach the account on next sign-in; the local
      // cache itself is cleared above.
      if (scope && reason === 'wipe') {
        const { readPendingSync, writePendingSync } =
          await import('./checkinStorage');
        const state = await readPendingSync(scope);
        const queue = state.queue.filter(
          (op) =>
            op.collection !== 'routineItems' && op.collection !== 'routineLog',
        );
        if (queue.length !== state.queue.length) {
          state.queue = queue;
          await writePendingSync(scope, state);
        }
      }
    }),
    ...[...registeredCacheClearers.values()].map(async (clear) => {
      await clear(scope);
    }),
  ];
  await Promise.allSettled(jobs);
}

export interface ClearLocalOptions {
  /** 'wipe' = delete-all/account deletion; 'logout' = sign-out. */
  reason: 'wipe' | 'logout';
}

/**
 * Remove one scope's local data according to the registry, plus
 * legacy plaintext keys and (for the active scope) the API-key
 * active slot. Other scopes and device prefs are untouched.
 */
export async function clearLocalData(
  scope: DataScope,
  { reason }: ClearLocalOptions,
): Promise<void> {
  const keys: string[] = [...LEGACY_LOCAL_KEYS, ...legacyScopedKeys(scope)];
  for (const store of LOCAL_STORES) {
    const clear = reason === 'wipe' ? store.clearOnWipe : store.clearOnLogout;
    if (!clear) continue;
    const k = store.key(scope);
    if (k) keys.push(k);
    // Active-slot stores also have a working copy in the unscoped key
    // while this scope is active.
    if (store.kind === 'active-slot' || store.kind === 'secret-never-export') {
      if (scope === activeScope && k) {
        const suffix = `_${scopeName(scope)}`;
        keys.push(k.endsWith(suffix) ? k.slice(0, -suffix.length) : k);
      }
    }
  }
  if (reason === 'wipe') {
    // Rate-limit stamps and PIN attempts are per-device bookkeeping
    // tied to the wiped account's activity.
    try {
      const extra: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (
          k &&
          (k.startsWith('psw_rate_') ||
            k === 'psw_pin_attempts' ||
            k === 'psw_verify_resend_at' ||
            k.startsWith('psw_latest_articles'))
        ) {
          extra.push(k);
        }
      }
      keys.push(...extra);
    } catch {
      /* ignore */
    }
    try {
      sessionStorage.removeItem('psw_pin_unlocked');
    } catch {
      /* ignore */
    }
  }
  removeKeys(keys);
  await clearMemoryCaches(scope, reason);
  try {
    window.dispatchEvent(new Event('psw-contacts-changed'));
    window.dispatchEvent(new Event('psw-support-messages-changed'));
    window.dispatchEvent(new Event('psw-checkin-reminder-changed'));
    window.dispatchEvent(new Event('psw-settings-changed'));
    window.dispatchEvent(new Event('psw-emergency-contacts-changed'));
    window.dispatchEvent(new Event('psw-learning-progress-changed'));
    window.dispatchEvent(new Event('psw-routine-changed'));
  } catch {
    /* non-DOM */
  }
}

/* ------------------------------------------------------------------ */
/* Tombstones (import must not resurrect deleted records)              */
/* ------------------------------------------------------------------ */

/** Stable non-cryptographic hash (cyrb53) for ids/content fingerprints. */
export function stableHash(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
}

/** Fingerprint of a deleted record, safe to keep after deletion. */
export const tombstoneHash = (collection: string, id: string): string =>
  stableHash(`${collection}/${id}`);

export interface DataTombstones {
  wipedAt: number;
  /** Hashes of `collection/id` deleted by a wipe (never raw ids). */
  deletedHashes: string[];
}

/* ------------------------------------------------------------------ */
/* Import schema validation                                            */
/* ------------------------------------------------------------------ */

export type ImportRow = Record<string, unknown>;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROWS = 5000;
// Aligned with the plans.body schema cap: a smaller cap here made a
// legitimately exported long safety plan un-importable.
const MAX_STRING = 100000;

function fail(message: string): never {
  throw new Error(`${message} Nothing was imported.`);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function checkNoDangerousKeys(
  value: unknown,
  path: string,
  depth = 0,
  maxArray = 1000,
): void {
  if (depth > 8) fail(`Backup is nested too deeply at ${path}.`);
  if (Array.isArray(value)) {
    if (value.length > maxArray)
      fail(`A list in the backup is too large at ${path}.`);
    value.forEach((v, i) =>
      checkNoDangerousKeys(v, `${path}[${i}]`, depth + 1, maxArray),
    );
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [k, v] of Object.entries(value)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
      fail(`Backup contains a forbidden field "${k}".`);
    }
    if (typeof v === 'string' && v.length > MAX_STRING) {
      fail(`A text field in the backup is too long at ${path}.${k}.`);
    }
    checkNoDangerousKeys(v, `${path}.${k}`, depth + 1, maxArray);
  }
}

type FieldRule =
  | { type: 'string'; max?: number; enum?: readonly string[] }
  | { type: 'number'; min?: number; max?: number }
  | { type: 'boolean' }
  | { type: 'string[]'; max?: number }
  | { type: 'any' };

/**
 * Known-field rules per collection. Unknown fields are allowed (the
 * app adds fields over time) but known fields must have the right
 * shape — a shallow "is it an object" check let corrupt rows in
 * before. Required fields are the minimum every real writer sets.
 */
const COLLECTION_SCHEMAS: Record<
  string,
  { required: Record<string, FieldRule>; optional: Record<string, FieldRule> }
> = {
  thoughtRecords: {
    required: {
      situation: { type: 'string' },
      automaticThought: { type: 'string' },
    },
    optional: {
      evidenceFor: { type: 'string' },
      evidenceAgainst: { type: 'string' },
      alternativeThought: { type: 'string' },
      balancedResponse: { type: 'string' },
      nextAction: { type: 'string' },
      entryMode: { type: 'string', enum: ['quick', 'cbt'] },
      feelings: { type: 'string[]', max: 100 },
      thoughtTags: { type: 'string[]', max: 100 },
      behaviors: { type: 'string[]', max: 100 },
      intensity: { type: 'number', min: 0, max: 10 },
    },
  },
  episodes: {
    required: {
      symptoms: { type: 'string[]', max: 100 },
      intensity: { type: 'number', min: 0, max: 10 },
      classification: { type: 'string', enum: ['yes', 'no', 'unsure'] },
    },
    optional: {
      context: { type: 'string' },
      afterwards: { type: 'string' },
      minutesToNormal: { type: 'any' },
      source: { type: 'string', enum: ['tracker', 'checkin'] },
      localDate: { type: 'string' },
      timezone: { type: 'string' },
      linkedCheckinDate: { type: 'string' },
      checkinPanic: { type: 'any' },
      updatedAt: { type: 'number', min: 0 },
    },
  },
  reflections: {
    required: {
      kind: { type: 'string', enum: ['weekly', 'general'] },
      text: { type: 'string' },
    },
    optional: {},
  },
  practiceSessions: {
    required: { techniqueId: { type: 'string' } },
    optional: {
      kind: { type: 'string', enum: ['technique', 'meditation', 'small-step'] },
      minutes: { type: 'number', min: 0, max: 10000 },
      practicedOn: { type: 'string' },
    },
  },
  favorites: {
    required: {
      kind: { type: 'string', enum: ['resource', 'book'] },
      refId: { type: 'string' },
    },
    optional: {
      note: { type: 'string' },
      progress: { type: 'number', min: 0, max: 100 },
    },
  },
  faithNotes: {
    required: {
      kind: { type: 'string', enum: ['gratitude', 'note'] },
      text: { type: 'string' },
    },
    optional: {},
  },
  chatMessages: {
    required: {
      role: { type: 'string', enum: ['user', 'assistant'] },
      content: { type: 'string' },
    },
    optional: { timestamp: { type: 'number', min: 0 } },
  },
  plans: {
    required: {
      title: { type: 'string', max: 200 },
      body: { type: 'string', max: 100000 },
    },
    optional: { updatedAt: { type: 'number', min: 0 } },
  },
  copingCards: {
    required: {
      title: { type: 'string', max: 200 },
      steps: { type: 'string', max: 20000 },
    },
    optional: { updatedAt: { type: 'number', min: 0 } },
  },
  moodLogs: {
    required: {
      mood: {
        type: 'string',
        enum: ['calm', 'okay', 'anxious', 'tense', 'low'],
      },
    },
    optional: {
      score: { type: 'number', min: 0, max: 10 },
      source: { type: 'string', enum: ['dashboard', 'checkin'] },
      localDate: { type: 'string' },
      timezone: { type: 'string' },
      linkedCheckinDate: { type: 'string' },
      updatedAt: { type: 'number', min: 0 },
      note: { type: 'string' },
    },
  },
  sleepLogs: {
    required: {
      date: { type: 'string' },
      hours: { type: 'number', min: 0, max: 24 },
    },
    optional: {
      quality: { type: 'string', enum: ['poor', 'okay', 'good', 'great'] },
      source: { type: 'string', enum: ['sleep-log', 'checkin'] },
      localDate: { type: 'string' },
      timezone: { type: 'string' },
      linkedCheckinDate: { type: 'string' },
      updatedAt: { type: 'number', min: 0 },
    },
  },
  dailyCheckins: {
    required: {
      date: { type: 'string' },
      sleepHours: { type: 'number', min: 0, max: 24 },
    },
    optional: {
      time: { type: 'any' },
      followUps: { type: 'any' },
      egogram: { type: 'any' },
      mood: { type: 'any' },
      anxietyAvg: { type: 'any' },
      anxietyPeak: { type: 'any' },
      anxietyNow: { type: 'any' },
      panic: { type: 'any' },
      note: { type: 'string' },
      sleepQuality: { type: 'string', enum: ['poor', 'okay', 'good', 'great'] },
      timezone: { type: 'string' },
      updatedAt: { type: 'number', min: 0 },
    },
  },
  exposureSteps: {
    required: {
      title: { type: 'string' },
      fear: { type: 'number', min: 0, max: 10 },
    },
    optional: { order: { type: 'number' }, attempts: { type: 'any' } },
  },
  routineItems: {
    required: {
      name: { type: 'string', max: 80 },
      type: {
        type: 'string',
        enum: ['medicine', 'exercise', 'breathing', 'routine'],
      },
      times: { type: 'string[]', max: 6 },
    },
    optional: {
      food: { type: 'string', enum: ['before', 'after', 'with'] },
      days: { type: 'any' },
      startDate: { type: 'string' },
      endDate: { type: 'string' },
      note: { type: 'string', max: 200 },
      enabled: { type: 'boolean' },
      updatedAt: { type: 'number', min: 0 },
    },
  },
  routineLog: {
    required: {
      itemId: { type: 'string' },
      scheduledFor: { type: 'string', max: 20 },
      status: { type: 'string', enum: ['taken', 'skipped'] },
      at: { type: 'string' },
    },
    optional: { snoozedUntil: { type: 'string' } },
  },
  settings: {
    required: {},
    optional: { updatedAt: { type: 'number', min: 0 } },
  },
};

function checkField(
  collection: string,
  field: string,
  value: unknown,
  rule: FieldRule,
): void {
  const where = `"${collection}.${field}"`;
  switch (rule.type) {
    case 'any':
      return;
    case 'string':
      if (typeof value !== 'string') fail(`Field ${where} must be text.`);
      if (rule.max && (value as string).length > rule.max) {
        fail(`Field ${where} is too long.`);
      }
      if (rule.enum && !rule.enum.includes(value as string)) {
        fail(`Field ${where} has an unknown value.`);
      }
      return;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        fail(`Field ${where} must be a number.`);
      }
      if (rule.min !== undefined && value < rule.min)
        fail(`Field ${where} is out of range.`);
      if (rule.max !== undefined && value > rule.max)
        fail(`Field ${where} is out of range.`);
      return;
    case 'boolean':
      if (typeof value !== 'boolean')
        fail(`Field ${where} must be true or false.`);
      return;
    case 'string[]':
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
        fail(`Field ${where} must be a list of text.`);
      }
      if (rule.max && value.length > rule.max)
        fail(`Field ${where} has too many items.`);
      return;
  }
}

/** YYYY-MM-DD and a real calendar day (2026-99-99 is not a date). */
export function isRealDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function validateRow(collection: string, row: unknown): ImportRow {
  if (!isPlainObject(row)) fail(`A row in "${collection}" is malformed.`);
  checkNoDangerousKeys(row, collection);
  if (Object.keys(row).length > 40) {
    fail(`A row in "${collection}" has too many fields.`);
  }
  const schema = COLLECTION_SCHEMAS[collection];
  if (schema) {
    for (const [field, rule] of Object.entries(schema.required)) {
      if (!(field in row))
        fail(`A row in "${collection}" is missing "${field}".`);
      checkField(collection, field, row[field], rule);
    }
    for (const [field, rule] of Object.entries(schema.optional)) {
      if (field in row && row[field] !== null && row[field] !== undefined) {
        checkField(collection, field, row[field], rule);
      }
    }
  }
  if (
    'id' in row &&
    (typeof row.id !== 'string' ||
      !row.id ||
      row.id.length > 200 ||
      row.id.includes('/'))
  ) {
    fail(`A row in "${collection}" has an invalid id.`);
  }
  if (
    'createdAt' in row &&
    (typeof row.createdAt !== 'number' ||
      !Number.isFinite(row.createdAt) ||
      row.createdAt <= 0)
  ) {
    fail(`A row in "${collection}" has an invalid createdAt.`);
  }
  if (collection === 'dailyCheckins' && !isRealDate(row.date)) {
    fail('A daily check-in row has an invalid date.');
  }
  if (collection === 'sleepLogs' && !isRealDate(row.date)) {
    fail('A sleep log row has an invalid date.');
  }
  return row;
}

/** Canonical JSON (sorted keys) for content fingerprints. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Deterministic document id for an imported row that has none, so
 * importing the same backup twice writes the same documents instead
 * of duplicating every row (the old code used random ids).
 */
export function deterministicImportId(
  collection: string,
  row: ImportRow,
): string {
  const { id: _id, ...fields } = row;
  return `imp_${stableHash(`${collection}:${canonicalJson(fields)}`)}`;
}

export interface ValidatedBackup {
  schemaVersion: 1 | 2;
  exportedAt: number | null;
  firestore: Record<string, ImportRow[]>;
  local: Record<string, unknown>;
}

/**
 * Shape-check one local-section value against its store kind, so a
 * malformed local section fails validation *before* anything is
 * written (previously it could fail mid-import, after the Firestore
 * section had already been restored, or silently write garbage a
 * reader then had to survive). Unknown extra fields inside records
 * are allowed, matching the collection-schema policy.
 */
export function validateLocalValue(store: LocalStore, value: unknown): void {
  const where = `local.${store.id}`;
  const bad = (): never =>
    fail(`The "${store.id}" data in the backup is malformed.`);
  switch (store.kind) {
    case 'boolean':
      if (typeof value !== 'boolean') bad();
      return;
    case 'string':
    case 'active-slot':
      if (typeof value !== 'string' || value.length > 500) bad();
      return;
    case 'device-only': {
      // Device prefs export as their raw stored string.
      if (typeof value !== 'string' || value.length > 2000) bad();
      if (
        (store.id === 'language' || store.id === 'summaryLanguage') &&
        value !== 'en' &&
        value !== 'bn'
      ) {
        bad();
      }
      if (
        store.id === 'soundGardenMuted' &&
        value !== 'true' &&
        value !== 'false'
      ) {
        bad();
      }
      if (store.id === 'appearance') {
        try {
          if (!isPlainObject(JSON.parse(value as string))) bad();
        } catch {
          bad();
        }
      }
      return;
    }
    case 'encrypted-checkins': {
      if (!Array.isArray(value) || value.length > MAX_ROWS) bad();
      for (const row of value as unknown[]) {
        if (!isPlainObject(row)) bad();
        const r = row as Record<string, unknown>;
        if (!isRealDate(r.date)) bad();
        if (
          r.sleepHours !== undefined &&
          (typeof r.sleepHours !== 'number' ||
            !Number.isFinite(r.sleepHours) ||
            r.sleepHours < 0 ||
            r.sleepHours > 24)
        ) {
          bad();
        }
      }
      return;
    }
    case 'encrypted-contacts':
    case 'encrypted-support-messages': {
      if (!Array.isArray(value) || value.length > 1000) bad();
      const textField = store.kind === 'encrypted-contacts' ? 'name' : 'text';
      for (const row of value as unknown[]) {
        if (
          !isPlainObject(row) ||
          typeof row.id !== 'string' ||
          !row.id ||
          typeof row[textField] !== 'string'
        ) {
          bad();
        }
      }
      return;
    }
    case 'encrypted-emergency-contacts': {
      if (!isPlainObject(value)) bad();
      const v = value as Record<string, unknown>;
      if (v.contacts !== undefined && !Array.isArray(v.contacts)) bad();
      if (
        Array.isArray(v.contacts) &&
        v.contacts.some(
          (c) =>
            !isPlainObject(c) ||
            typeof c.id !== 'string' ||
            typeof c.name !== 'string' ||
            typeof c.phone !== 'string',
        )
      ) {
        bad();
      }
      if (
        v.hiddenPredefinedIds !== undefined &&
        (!Array.isArray(v.hiddenPredefinedIds) ||
          v.hiddenPredefinedIds.some((x) => typeof x !== 'string'))
      ) {
        bad();
      }
      return;
    }
    case 'encrypted-routine': {
      if (!Array.isArray(value) || value.length > MAX_ROWS) bad();
      for (const row of value as unknown[]) {
        if (!isPlainObject(row) || typeof row.id !== 'string' || !row.id) bad();
        const r = row as Record<string, unknown>;
        if (store.id === 'routineItems') {
          if (typeof r.name !== 'string' || !Array.isArray(r.times)) bad();
        } else if (
          typeof r.itemId !== 'string' ||
          typeof r.scheduledFor !== 'string' ||
          (r.status !== 'taken' && r.status !== 'skipped')
        ) {
          bad();
        }
      }
      return;
    }
    case 'json': {
      if (store.id === 'toolbox' || store.id === 'dramaRecent') {
        if (
          !Array.isArray(value) ||
          value.length > 1000 ||
          value.some((v) => typeof v !== 'string')
        ) {
          bad();
        }
        return;
      }
      if (store.id === 'dramaReflections') {
        if (!Array.isArray(value) || value.length > MAX_ROWS) bad();
        for (const row of value as unknown[]) {
          if (!isPlainObject(row) || typeof row.id !== 'string') bad();
        }
        return;
      }
      // Object-shaped JSON stores: journalDraft, checkinReminder,
      // learningProgress (and future json stores default to this;
      // array-shaped ones must be listed above).
      if (!isPlainObject(value)) bad();
      if (store.id === 'learningProgress') {
        const v = value as Record<string, unknown>;
        if (v.docs !== undefined && !isPlainObject(v.docs)) bad();
      }
      if (store.id === 'checkinReminder') {
        const v = value as Record<string, unknown>;
        if (v.enabled !== undefined && typeof v.enabled !== 'boolean') bad();
        if (
          v.time !== undefined &&
          (typeof v.time !== 'string' ||
            !/^([01]\d|2[0-3]):[0-5]\d$/.test(v.time))
        ) {
          bad();
        }
      }
      void where;
      return;
    }
    default:
      return;
  }
}

/**
 * Validate a whole backup file (v1 flat collections, or v2 envelope
 * with `firestore` + `local` sections; the hybrid export also keeps
 * top-level collection keys for older readers). Throws with a calm
 * message and imports nothing on any problem.
 */
export function validateBackup(data: unknown): ValidatedBackup {
  if (!isPlainObject(data))
    fail('That file is not a panic-support JSON backup.');
  if (
    data.schemaVersion !== undefined &&
    data.schemaVersion !== 1 &&
    data.schemaVersion !== 2
  ) {
    fail(
      `That backup uses schema version ${String(data.schemaVersion)}, which this version of the app does not understand. Update the app and try again.`,
    );
  }
  if (data.app !== undefined && data.app !== 'panic-support-website') {
    fail('That file is not a panic-support JSON backup.');
  }
  if (data.schemaVersion === 2 && !isPlainObject(data.firestore)) {
    fail('That backup file is malformed (missing its data section).');
  }
  const isV2 = data.schemaVersion === 2 && isPlainObject(data.firestore);
  const rawCollections: Record<string, unknown> = isV2
    ? (data.firestore as Record<string, unknown>)
    : {};
  if (!isV2) {
    for (const [k, v] of Object.entries(data)) {
      if (
        k === 'schemaVersion' ||
        k === 'exportedAt' ||
        k === 'app' ||
        k === 'local'
      ) {
        continue;
      }
      rawCollections[k] = v;
    }
  }
  const firestore: Record<string, ImportRow[]> = {};
  let total = 0;
  for (const [col, rows] of Object.entries(rawCollections)) {
    if (!(FIRESTORE_COLLECTIONS as readonly string[]).includes(col)) {
      fail(`Unknown collection "${col}" in backup file.`);
    }
    if (!Array.isArray(rows)) fail(`Collection "${col}" is not a list.`);
    total += rows.length;
    if (total > MAX_ROWS)
      fail('That backup file is too large to import safely.');
    const seen = new Set<string>();
    firestore[col] = rows
      .map((row): ImportRow | null => {
        const valid = validateRow(col, row);
        const id =
          typeof valid.id === 'string' && valid.id
            ? valid.id
            : deterministicImportId(col, valid);
        // Duplicate ids inside one file: keep one copy, once.
        if (seen.has(id)) return null;
        seen.add(id);
        return { ...valid, id };
      })
      .filter((r): r is ImportRow => r !== null);
  }
  const local: Record<string, unknown> = {};
  if (data.local !== undefined && !isPlainObject(data.local)) {
    fail('The on-device section of that backup is malformed.');
  }
  if (isPlainObject(data.local)) {
    const byId = new Map(
      LOCAL_STORES.filter((s) => s.exportable).map((s) => [s.id, s]),
    );
    for (const [k, v] of Object.entries(data.local)) {
      const store = byId.get(k);
      if (!store) fail(`Unknown local store "${k}" in backup file.`);
      // Local check-ins can legitimately exceed 1000 rows (years of
      // daily entries); the per-store shape check caps them at MAX_ROWS.
      checkNoDangerousKeys(v, `local.${k}`, 0, MAX_ROWS);
      validateLocalValue(store, v);
      local[k] = v;
    }
  }
  if (Object.keys(firestore).length === 0 && Object.keys(local).length === 0) {
    fail('That backup file is empty.');
  }
  return {
    schemaVersion: isV2 ? 2 : 1,
    exportedAt:
      typeof data.exportedAt === 'number' &&
      Number.isFinite(data.exportedAt) &&
      data.exportedAt > 0
        ? data.exportedAt
        : null,
    firestore,
    local,
  };
}

/* ------------------------------------------------------------------ */
/* Local export / import (registry-driven)                             */
/* ------------------------------------------------------------------ */

function readRaw(key: string | null): string | null {
  if (!key) return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Every exportable local store for a scope, decrypted where needed.
 * Secrets (API key, PIN) and the pending-sync queue are never
 * exported. This is what makes export v2 complete: Drama
 * reflections, local prefs and local-only check-ins included.
 */
export async function exportLocalData(
  scope: DataScope,
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const store of LOCAL_STORES) {
    if (!store.exportable) continue;
    // One corrupt/unreadable store must not fail the whole export:
    // omit that store, export everything else.
    try {
      switch (store.kind) {
        case 'encrypted-checkins': {
          const { readLocalCheckIns } = await import('./checkinStorage');
          const entries = await readLocalCheckIns(scope);
          if (entries.length) out[store.id] = entries;
          break;
        }
        case 'encrypted-contacts': {
          const { readLocalTrustedContacts } =
            await import('./trustedContacts');
          const contacts = await readLocalTrustedContacts(scope);
          if (contacts.length) out[store.id] = contacts;
          break;
        }
        case 'encrypted-emergency-contacts': {
          const { readEmergencyContactsStateAsync } =
            await import('./emergencyContacts');
          const state = await readEmergencyContactsStateAsync(scope);
          if (state.contacts.length || state.hiddenPredefinedIds.length) {
            out[store.id] = state;
          }
          break;
        }
        case 'encrypted-routine': {
          const { readRoutineItemsAsync, readRoutineLogAsync } =
            await import('./routine');
          const rows =
            store.id === 'routineItems'
              ? await readRoutineItemsAsync(scope)
              : await readRoutineLogAsync(scope);
          if (rows.length) out[store.id] = rows;
          break;
        }
        case 'encrypted-support-messages': {
          const { readLocalCustomSupportMessages } =
            await import('./supportMessages');
          const messages = await readLocalCustomSupportMessages(scope);
          if (messages.length) out[store.id] = messages;
          break;
        }
        case 'active-slot': {
          // Model lives in the active slot while this scope is active,
          // otherwise in its per-scope stash.
          const stash = readRaw(store.key(scope));
          const slot =
            scope === activeScope ? readRaw('psw_openrouter_model') : null;
          const value = slot ?? stash;
          if (value) out[store.id] = value;
          break;
        }
        case 'json': {
          const raw = readRaw(store.key(scope));
          if (raw) {
            try {
              out[store.id] = JSON.parse(raw) as unknown;
            } catch {
              /* corrupt local value: omit rather than export garbage */
            }
          }
          break;
        }
        case 'boolean': {
          const raw = readRaw(store.key(scope));
          // checkinLearned is stored as '1', islamicComfort as 'true'.
          if (raw !== null) out[store.id] = raw === 'true' || raw === '1';
          break;
        }
        default: {
          const raw = readRaw(store.key(scope));
          if (raw !== null) out[store.id] = raw;
        }
      }
    } catch {
      /* corrupt store omitted rather than failing the export */
    }
  }
  return out;
}

function writeRaw(key: string | null, value: string): void {
  if (!key) return;
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * Restore the local section of a backup into a scope. Merges
 * record stores by id/date (newer updatedAt wins) so re-importing
 * the same file changes nothing; preference stores are overwritten
 * with the backed-up value. Returns the store ids applied.
 */
export async function importLocalData(
  scope: DataScope,
  local: Record<string, unknown>,
): Promise<string[]> {
  const applied: string[] = [];
  const byId = new Map(LOCAL_STORES.map((s) => [s.id, s]));
  // Validate everything first: a malformed store must not leave a
  // half-restored local section behind.
  for (const [id, value] of Object.entries(local)) {
    const store = byId.get(id);
    if (store?.exportable) validateLocalValue(store, value);
  }
  for (const [id, value] of Object.entries(local)) {
    const store = byId.get(id);
    if (!store || !store.exportable) continue;
    switch (store.kind) {
      case 'encrypted-checkins': {
        if (!Array.isArray(value))
          fail('Local check-ins in the backup are malformed.');
        const { readLocalCheckIns, writeLocalCheckIns, readPendingSync } =
          await import('./checkinStorage');
        const deleted = (await readPendingSync(scope)).deletedCheckinDates;
        const existing = await readLocalCheckIns(scope);
        const merged = new Map(existing.map((c) => [c.date, c]));
        for (const row of value as Record<string, unknown>[]) {
          if (!isRecord(row) || typeof row.date !== 'string') {
            fail('A local check-in in the backup is malformed.');
          }
          const date = row.date as string;
          const updatedAt =
            typeof row.updatedAt === 'number' ? row.updatedAt : 0;
          if ((deleted[date] ?? 0) > updatedAt) continue; // deleted: no resurrect
          const cur = merged.get(date);
          if (!cur || updatedAt >= (cur.updatedAt ?? 0)) {
            merged.set(date, row as never);
          }
        }
        await writeLocalCheckIns(
          scope,
          [...merged.values()].sort((a, b) => a.date.localeCompare(b.date)),
        );
        applied.push(id);
        break;
      }
      case 'encrypted-contacts': {
        if (!Array.isArray(value))
          fail('Trusted contacts in the backup are malformed.');
        const { readLocalTrustedContacts, saveTrustedContacts } =
          await import('./trustedContacts');
        const existing = await readLocalTrustedContacts(scope);
        const merged = new Map(existing.map((c) => [c.id, c]));
        for (const c of value as Record<string, unknown>[]) {
          if (
            isRecord(c) &&
            typeof c.id === 'string' &&
            typeof c.name === 'string'
          ) {
            merged.set(c.id, c as never);
          }
        }
        await saveTrustedContacts(scope, [...merged.values()]);
        applied.push(id);
        break;
      }
      case 'encrypted-support-messages': {
        if (!Array.isArray(value))
          fail('Support messages in the backup are malformed.');
        const { readLocalCustomSupportMessages, saveCustomSupportMessages } =
          await import('./supportMessages');
        const existing = await readLocalCustomSupportMessages(scope);
        const merged = new Map(existing.map((m) => [m.id, m]));
        for (const m of value as Record<string, unknown>[]) {
          if (
            isRecord(m) &&
            typeof m.id === 'string' &&
            typeof m.text === 'string'
          ) {
            merged.set(m.id, m as never);
          }
        }
        await saveCustomSupportMessages(scope, [...merged.values()]);
        applied.push(id);
        break;
      }
      case 'encrypted-emergency-contacts': {
        if (!isRecord(value))
          fail('Emergency contacts in the backup are malformed.');
        // Merge own-contacts by id (imported copy wins per contact),
        // union hidden predefined ids; never drop existing contacts.
        // Written back through the encrypted store, never raw JSON.
        const {
          readEmergencyContactsStateAsync,
          writeEmergencyContactsState,
          flushEmergencyContactsWrites,
          parseEmergencyContactsState,
        } = await import('./emergencyContacts');
        const existing = await readEmergencyContactsStateAsync(scope);
        const imported = parseEmergencyContactsState(value);
        const byContactId = new Map(existing.contacts.map((c) => [c.id, c]));
        for (const c of imported.contacts) byContactId.set(c.id, c);
        writeEmergencyContactsState(
          {
            version: 1,
            contacts: [...byContactId.values()],
            hiddenPredefinedIds: [
              ...new Set([
                ...existing.hiddenPredefinedIds,
                ...imported.hiddenPredefinedIds,
              ]),
            ],
            updatedAt: Date.now(),
          },
          scope,
        );
        await flushEmergencyContactsWrites(scope);
        applied.push(id);
        break;
      }
      case 'encrypted-routine': {
        if (!Array.isArray(value))
          fail('Medicine/routine data in the backup is malformed.');
        // Merge by id through the encrypted store (newer wins); the
        // write queues cloud sync when signed in. Never raw JSON.
        const routine = await import('./routine');
        if (id === 'routineItems') {
          const existing = await routine.readRoutineItemsAsync(scope);
          const merged = new Map(existing.map((i) => [i.id, i]));
          for (const row of value as unknown[]) {
            const item = routine.sanitizeRoutineItem(row);
            if (!item) continue;
            const cur = merged.get(item.id);
            if (!cur || item.updatedAt >= cur.updatedAt) {
              merged.set(item.id, item);
            }
          }
          routine.writeRoutineItems([...merged.values()], scope);
        } else {
          const existing = await routine.readRoutineLogAsync(scope);
          const keyOf = (e: { itemId: string; scheduledFor: string }) =>
            `${e.itemId}|${e.scheduledFor}`;
          const merged = new Map(existing.map((e) => [keyOf(e), e]));
          for (const row of value as unknown[]) {
            const entry = routine.sanitizeRoutineLogEntry(row);
            if (!entry) continue;
            const cur = merged.get(keyOf(entry));
            if (!cur || entry.at >= cur.at) merged.set(keyOf(entry), entry);
          }
          routine.writeRoutineLog([...merged.values()], scope);
        }
        await routine.flushRoutineWrites(scope);
        applied.push(id);
        break;
      }
      case 'json': {
        if (id === 'learningProgress' && isRecord(value)) {
          // Merge per-document progress; newer updatedAt wins per doc.
          const raw = readRaw(store.key(scope));
          let existing: Record<string, unknown> = {};
          try {
            const parsed: unknown = raw ? JSON.parse(raw) : {};
            if (isRecord(parsed)) existing = parsed;
          } catch {
            /* start fresh */
          }
          const docs: Record<string, unknown> = {
            ...(isRecord(existing.docs) ? existing.docs : {}),
          };
          if (isRecord(value.docs)) {
            for (const [docId, doc] of Object.entries(value.docs)) {
              const cur = docs[docId];
              const curAt =
                isRecord(cur) && typeof cur.updatedAt === 'number'
                  ? cur.updatedAt
                  : 0;
              const newAt =
                isRecord(doc) && typeof doc.updatedAt === 'number'
                  ? doc.updatedAt
                  : 0;
              if (!cur || newAt >= curAt) docs[docId] = doc;
            }
          }
          writeRaw(
            store.key(scope),
            JSON.stringify({ ...existing, ...value, docs }),
          );
        } else if (id === 'dramaReflections' && Array.isArray(value)) {
          // Drama reflections merge by entry id; other JSON prefs overwrite.
          const raw = readRaw(store.key(scope));
          let existing: Record<string, unknown>[] = [];
          try {
            const parsed: unknown = raw ? JSON.parse(raw) : [];
            if (Array.isArray(parsed))
              existing = parsed as Record<string, unknown>[];
          } catch {
            /* start fresh */
          }
          const merged = new Map(
            existing.filter(isRecord).map((e) => [String(e.id), e]),
          );
          for (const e of value as unknown[]) {
            if (isRecord(e) && typeof e.id === 'string') merged.set(e.id, e);
          }
          writeRaw(
            store.key(scope),
            JSON.stringify([...merged.values()].slice(-200)),
          );
        } else {
          writeRaw(store.key(scope), JSON.stringify(value));
        }
        applied.push(id);
        break;
      }
      case 'boolean':
        writeRaw(
          store.key(scope),
          String(value === true || value === 'true' || value === 1),
        );
        applied.push(id);
        break;
      case 'active-slot':
        if (typeof value === 'string') {
          writeRaw(store.key(scope), value);
          if (scope === activeScope) writeRaw('psw_openrouter_model', value);
          applied.push(id);
        }
        break;
      default:
        if (typeof value === 'string') {
          writeRaw(store.key(scope), value);
          applied.push(id);
        }
    }
  }
  try {
    window.dispatchEvent(new Event('psw-contacts-changed'));
    window.dispatchEvent(new Event('psw-support-messages-changed'));
    window.dispatchEvent(new Event('psw-checkin-reminder-changed'));
    window.dispatchEvent(new Event('psw-emergency-contacts-changed'));
    window.dispatchEvent(new Event('psw-learning-progress-changed'));
    window.dispatchEvent(new Event(DATA_SCOPE_CHANGED_EVENT));
  } catch {
    /* non-DOM */
  }
  return applied;
}
