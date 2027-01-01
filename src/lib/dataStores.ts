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
  // Prescription vault (lib/prescriptionSync.ts): signed-in verified
  // users sync records + patient profile to their own private tree;
  // guests keep the local IndexedDB vault only. Listed here so
  // export/delete-all cover the cloud rows.
  'prescriptions',
  'prescriptionProfile',
  // Coping feedback ratings (lib/copingFeedback.ts): signed-in sync
  // to the account database; guests keep encrypted local copies
  // only. Listed here so export/delete-all cover the cloud rows.
  'copingFeedback',
  // Consent ledger mirror (lib/consent.ts, Blueprint F24): versioned
  // grant/revoke records, no sensitive text. Local ledger stays
  // authoritative for gating; this copy survives device changes.
  'consents',
  // Account-synced settings docs (trusted contacts, support messages,
  // language, motivational prefs, tombstones, opt-in synced API key).
  // Included so export/delete-all cover them; the API key value itself
  // is redacted on export and never imported.
  'settings',
] as const;

export type LocalStoreKind =
  | 'encrypted-checkins'
  | 'encrypted-contacts'
  | 'encrypted-emergency-contacts'
  | 'encrypted-routine'
  | 'encrypted-support-messages'
  | 'encrypted-journal-draft'
  | 'encrypted-coping-feedback'
  | 'encrypted-coping-conflicts'
  | 'encrypted-guest-safety-plan'
  | 'encrypted-calm-setup'
  | 'encrypted-tool-feedback'
  | 'encrypted-drama-reflections'
  | 'encrypted-faith-choice'
  | 'encrypted-toolbox'
  | 'encrypted-learning-progress'
  | 'pending-sync'
  | 'json'
  | 'string'
  | 'boolean'
  | 'active-slot'
  | 'secret-never-export'
  | 'device-only'
  // sessionStorage flag (tab-scoped, dies with the tab): registered
  // so wipe/logout clear it, never exported or imported.
  | 'session-only';

export interface LocalStore {
  /** Stable id used in the export file's `local` section. */
  id: string;
  kind: LocalStoreKind;
  /**
   * Storage key for a scope, or null when not a plain key.
   * localStorage, except 'session-only' stores, which live in
   * sessionStorage.
   */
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
    // F14 Calm Rehearsal practice marker (count + last time only,
    // practice:true — never an episode, excluded from reports).
    id: 'calmRehearsals',
    kind: 'json',
    key: always('psw_calm_rehearsals'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // F25 feature-flag kill-switch cache (lib/featureFlags.ts):
    // admin-published booleans only, no user data. Device-only and
    // never exported; survives wipe/logout so a published kill
    // switch keeps applying for guests on this device.
    id: 'featureFlagsCache',
    kind: 'device-only',
    key: () => 'psw_feature_flags_cache_v1',
    exportable: false,
    clearOnWipe: false,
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
    // Pending role-signup intent (roleProfile.ts): chosen role +
    // specialty/qualification held device-locally until email
    // verification lets the roleProfiles doc be created. Never
    // exported; cleared on wipe/logout so another account on this
    // device cannot inherit the intent.
    id: 'pendingRoleSignup',
    kind: 'json',
    key: () => 'psw_pending_role_signup',
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'dramaReflections',
    kind: 'encrypted-drama-reflections',
    // AES-GCM encrypted envelope (#377) under the historical key:
    // guest base, uid copies `<base>:<uid>` (dramaTriangle.
    // scopedStorageKey); legacy plaintext migrates on read.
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
    // In-progress CBT draft (lib/journalDraft.ts): AES-GCM encrypted
    // envelope under the always-scoped key psw_journal_draft_<scope>
    // (pre-encryption plain JSON migrates on read). The legacy
    // unscoped key is in LEGACY_LOCAL_KEYS below.
    id: 'journalDraft',
    kind: 'encrypted-journal-draft',
    key: always('psw_journal_draft'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Guest safety plan (lib/safetyPlan.ts): AES-GCM encrypted,
    // device-local, guest scope only — a signed-in user's plan lives
    // in Firestore `plans`, so the key is null for uid scopes and a
    // signed-in logout/wipe never touches the guest plan.
    id: 'guestSafetyPlan',
    kind: 'encrypted-guest-safety-plan',
    key: (scope) => (scope ? null : 'psw_guest_safety_plan'),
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
    // Parallel store (lib/learningProgress.ts): AES-GCM encrypted
    // envelope (#512) under the historical scoped key; legacy plain
    // JSON migrates on read.
    id: 'learningProgress',
    kind: 'encrypted-learning-progress',
    key: guestBase('psw_learning_progress_v1'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Guest calm-game sessions (#345, lib/gameSessions.ts): game id,
    // day, timestamp, action count only — never typed text. Guest
    // scope only; signed-in sessions sync via practiceSessions, so a
    // signed-in wipe/logout never touches the guest record.
    id: 'guestGameSessions',
    kind: 'json',
    key: (scope) => (scope ? null : 'psw_game_sessions_v1'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Legacy pre-#350 opt-in boolean: plain religious-belief data.
    // Never written or exported again (#512); registered so wipe /
    // logout remove any residue and old backups still import.
    id: 'islamicComfortOptIn',
    kind: 'boolean',
    key: guestBase('psw_islamic_comfort_opt_in'),
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Self-selected faith/reflection path (#350, lib/faithChoice.ts):
    // device-local only, never synced to Firestore (unlike the
    // faithNotes a signed-in user explicitly saves), AES-GCM
    // encrypted at rest (#512). Not exportable: a readable backup
    // file must not carry a plain faith choice (companionChoice
    // precedent); old plain backups still import into the encrypted
    // store. Registered so import/delete-all/logout cover it.
    id: 'faithChoice',
    kind: 'encrypted-faith-choice',
    key: guestBase('psw_faith_choice'),
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  // AI companion choice + prefs: device-local only, never synced or
  // sent to a provider (faithChoice precedent); registered so
  // export/import/delete-all/logout cover them.
  ...(
    [
      ['companionChoice', 'string', 'psw_companion_choice'],
      ['companionPrefs', 'json', 'psw_companion_prefs'],
      ['companionMicConsent', 'string', 'psw_companion_mic_consent_v1'],
      ['companionLiveConsent', 'string', 'psw_companion_live_consent_v1'],
      ['companionBetaAck', 'string', 'psw_companion_beta_ack'],
      // Day-wise journey progress (companion/dayJourney.ts): dates,
      // completion, homework ticks and optional check-in ratings only,
      // device-local per scope, never synced/exported.
      ['companionDayJourney', 'json', 'psw_companion_day_journey_v1'],
      // Dismissed no-voice notice languages (CompanionPrototype).
      [
        'companionVoiceNotice',
        'json',
        'psw_companion_voice_notice_dismissed_v1',
      ],
    ] as const
  ).map(([id, kind, key]) => ({
    id,
    kind,
    key: guestBase(key),
    // Not exportable: choice/prefs/mic consent are sensitive by
    // inference and trivial to re-choose after an import; a backup
    // file must not carry them.
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  })),
  // Local-only Community prototype state: never synced or exported,
  // cleared on delete-all and logout like other device-local prefs.
  {
    id: 'communityPrototype',
    kind: 'json',
    key: guestBase('psw_community_prototype_v1'),
    exportable: false,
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
    // Opaque reminder dedup keys and last clock/timezone snapshot
    // (lib/routineSchedule.ts): no health content, never exported,
    // cleared on wipe and logout alongside routineItems/routineLog.
    id: 'routineFiredLedger',
    kind: 'device-only',
    key: always('psw_routine_fired_v1'),
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Offline last hospital search (#477, lib/hospitalCache.ts):
    // result list + timestamp + coarse area only, never coordinates,
    // never exported or synced; cleared on wipe and logout.
    id: 'lastHospitalSearch',
    kind: 'device-only',
    key: guestBase('psw_last_hospital_search_v1'),
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'routineClockState',
    kind: 'device-only',
    key: always('psw_routine_clock_v1'),
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Opaque clinician share packet metadata + revoked UUIDs (#387):
    // zero health content, zero encryption keys, never exported, cleared
    // on wipe and logout so delete-all leaves no trace.
    id: 'sharePacketsMeta',
    kind: 'device-only',
    key: always('psw_share_packets_v1'),
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    id: 'shareRevokedIds',
    kind: 'device-only',
    key: always('psw_share_revoked_v1'),
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Consent ledger (lib/consent.ts): {records:[...]} grant/revoke
    // history, no sensitive text. Exportable so a backup carries the
    // user's choices; wiped with the account/guest data.
    id: 'consents',
    kind: 'json',
    key: always('psw_consents'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Coping feedback (lib/copingFeedback.ts): before/after distress
    // ratings, AES-GCM encrypted local cache; signed-in entries also
    // sync to users/{uid}/copingFeedback. Retained on logout like
    // check-ins so signing back in does not lose ratings or queued
    // writes; guest entries stay in the guest scope, device-only.
    // (The pre-unification plain-JSON adaptive counts key is
    // migration-read only; see clearLocalData.)
    id: 'copingFeedback',
    kind: 'encrypted-coping-feedback',
    key: always('psw_coping_feedback'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: false,
  },
  {
    // Unresolved coping delete-vs-edit clashes (#448): encrypted,
    // account-scoped snapshots awaiting the user's choice. Never
    // exported (a backup must not resurrect a deleted rating or
    // its prompt) and never imported; cleared on wipe, retained
    // on logout like the ratings so the choice survives sign-in.
    id: 'copingConflicts',
    kind: 'encrypted-coping-conflicts',
    key: always('psw_coping_conflicts'),
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: false,
  },
  {
    // Pinned tools (lib/toolbox.ts): AES-GCM encrypted envelope
    // (#512) under the historical scoped key; legacy plain JSON
    // migrates on read.
    id: 'toolbox',
    kind: 'encrypted-toolbox',
    key: guestBase('psw_toolbox'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // My calm plan + communication card (lib/calmSetup.ts): AES-GCM
    // encrypted envelope under the historical scoped key (guest
    // base / `<base>_<uid>`); pre-encryption plain JSON migrates on
    // read. Export decrypts, import re-encrypts (issue #381).
    id: 'calmSetup',
    kind: 'encrypted-calm-setup',
    key: guestBase('psw_calm_setup'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Tool feedback marks + on-device open counts (lib/feedback.ts,
    // F34/F32): AES-GCM encrypted, device-local only, never synced
    // or shown to admins/moderators. Guest base key / `<base>_<uid>`.
    id: 'toolFeedback',
    kind: 'encrypted-tool-feedback',
    key: guestBase('psw_tool_feedback'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Care-partner one-pager draft (lib/shareCard.ts): device-local
    // only, never uploaded; guest keeps the base key, signed-in
    // copies are `<base>_<uid>` so accounts never see each other's.
    id: 'carePartnerCard',
    kind: 'json',
    key: guestBase('psw_care_partner_card'),
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Calm Skills Path 14-day progress (features/skillsPath): guest
    // stays device-local under psw_calm_skills_path_guest; signed-in
    // syncs to users/{uid}/settings/calmSkillsPath. Cleared on logout
    // so reflections never leak on a shared device.
    id: 'calmSkillsPath',
    kind: 'json',
    key: always('psw_calm_skills_path'),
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
    // Conversation memory summary override (#341): user-edited older-turn
    // summary, scoped per account; guest copy lives in sessionStorage.
    id: 'chatMemory',
    kind: 'string',
    key: (scope) => `psw_chat_memory_v1:${scopeName(scope)}`,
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
    // One-hand Panic Mode thumb side: device accessibility
    // preference, like appearance/language.
    id: 'oneHandSide',
    kind: 'device-only',
    key: () => 'psw_one_hand',
    exportable: true,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    // Voice conversation preferences (#344): recognition-language
    // override + auto-send opt-in, device-only like appearance.
    id: 'voiceLanguage',
    kind: 'device-only',
    key: () => 'psw_voice_lang',
    exportable: true,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    id: 'voiceAutoSend',
    kind: 'device-only',
    key: () => 'psw_voice_autosend',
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
    // First-run onboarding (#202): seen flag + first coping tool.
    // Device-only like appearance/language; cleared on delete-all
    // so a wiped device starts fresh, kept across logout.
    id: 'onboardingSeen',
    kind: 'device-only',
    key: () => 'psw_onboarding_seen_v1',
    exportable: true,
    clearOnWipe: true,
    clearOnLogout: false,
  },
  {
    id: 'onboardingCopingTool',
    kind: 'device-only',
    key: () => 'psw_onboarding_coping_tool_v1',
    exportable: true,
    clearOnWipe: true,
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
    // Sound Garden volume 0-100 (#323), independent of the mute flag.
    id: 'soundGardenVolume',
    kind: 'device-only',
    key: () => 'panic-sound-garden-volume',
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
    // AI Bangla summaries of latest articles, cached by article id:
    // public-content cache like the one above, never exported.
    id: 'latestArticlesBnCache',
    kind: 'device-only',
    key: () => 'psw_latest_articles_bn_v1',
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: false,
  },
  {
    // Guest motivational-note preferences (components/MotivationalNotes):
    // same guest-only pattern as the safety plan above.
    id: 'guestMotivationalNotes',
    kind: 'json',
    key: (scope) => (scope ? null : 'psw_motivational_notes_guest'),
    exportable: true,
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
    id: 'pinLastActivity',
    kind: 'device-only',
    key: () => 'psw_pin_last_activity',
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: false,
  },
  {
    // Remember-me choice (lib/authPersistence): device preference,
    // not account data; survives logout so the choice sticks.
    id: 'authPersistenceChoice',
    kind: 'device-only',
    key: () => 'psw_auth_persistence',
    exportable: false,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    // Emergency quick-action auto-email cooldown (timestamp only, no
    // recipient data): never exported, cleared on wipe and logout so
    // delete-all leaves no trace of the last emergency email attempt.
    id: 'emergencyEmailCooldown',
    kind: 'device-only',
    key: always('psw_emergency_email_cooldown'),
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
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
    // Header day/night theme pair (components/AppHeader.tsx): device
    // preference like appearance/language, exported with them and kept
    // across wipe/logout.
    id: 'headerThemePair',
    kind: 'json',
    key: () => 'psw_header_theme_pair',
    exportable: true,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    // "Continue as guest" flag (lib/guestMode.ts): device state, not
    // user data. Registered so the registry is complete; never
    // exported, and kept across wipe/logout so the device stays in
    // the shell the user chose.
    id: 'guestMode',
    kind: 'device-only',
    key: () => 'psw_guest_mode',
    exportable: false,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    // Data-saver crisis mode preference (lib/dataSaver.ts, #388):
    // device state, not user data. Kept across wipe/logout so a
    // weak-connection device keeps its light crisis path; never
    // exported or synced.
    id: 'dataSaver',
    kind: 'device-only',
    key: () => 'psw_data_saver',
    exportable: false,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    // Comfort toggles (lib/comfortPrefs.ts, #195/#197): device-only
    // preferences like appearance/language.
    id: 'ambientBreathing',
    kind: 'device-only',
    key: () => 'psw_ambient_breathing',
    exportable: true,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    id: 'gentleVibration',
    kind: 'device-only',
    key: () => 'psw_gentle_vibration',
    exportable: true,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    id: 'breathingAnnounce',
    kind: 'device-only',
    key: () => 'psw_breathing_announce',
    exportable: true,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    // #455 offline voice navigation opt-in: device-only preference.
    // No audio or transcript is ever stored.
    id: 'voiceNav',
    kind: 'device-only',
    key: () => 'psw_voice_nav',
    exportable: true,
    clearOnWipe: false,
    clearOnLogout: false,
  },
  {
    // #394 approved directory overrides cache: public crisis
    // numbers + provenance only, no personal data. Derived cache,
    // never exported in a backup; refreshed from Firestore.
    id: 'directoryOverridesCache',
    kind: 'device-only',
    key: () => 'psw_directory_overrides_v1',
    exportable: false,
    clearOnWipe: false,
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
  {
    // Guest Calm-space intent (App.tsx): sessionStorage '1' so a
    // reload (incl. offline) returns to Calm space; closing the tab
    // clears it. Transient UI state, not user data: never exported
    // or imported (a backup must not reopen Calm space), and cleared
    // on wipe/logout so delete-all or sign-out on a shared device
    // leaves no trace that Calm space was open. Unscoped: the flag
    // belongs to the tab, not to an account.
    id: 'panicIntent',
    kind: 'session-only',
    key: () => 'psw_panic_intent',
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Stale-chunk recovery loop guard (pwa/staleChunkRecovery.ts,
    // #332): sessionStorage timestamp of the one recovery reload.
    // Transient device state, never exported; cleared on
    // wipe/logout like panicIntent.
    id: 'staleChunkReload',
    kind: 'session-only',
    key: () => 'psw_stale_chunk_reload_at',
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
  },
  {
    // Calm-session resume checkpoint (lib/calmSession.ts, #375):
    // sessionStorage tool+step only, owner-tagged, two-hour TTL.
    // Transient UI state, never exported or imported (a backup must
    // not reopen a half-finished exercise), cleared on wipe/logout
    // so sign-out or delete-all leaves no trace of the session.
    id: 'calmSession',
    kind: 'session-only',
    key: () => 'psw_calm_session_v1',
    exportable: false,
    clearOnWipe: true,
    clearOnLogout: true,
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
    import('./apiKeyStorage').then((m) => m.clearApiKeyCache(scope)),
    import('./emergencyContacts').then((m) =>
      m.clearEmergencyContactsCache(scope),
    ),
    import('./journalDraft').then((m) => m.clearJournalDraftCache(scope)),
    import('./calmSetup').then((m) => m.clearCalmSetupCache(scope)),
    import('./feedback').then((m) => m.clearFeedbackCache(scope)),
    import('./faithChoice').then((m) => m.clearFaithChoiceCache(scope)),
    import('./toolbox').then((m) => m.clearToolboxCache(scope)),
    import('./learningProgress').then((m) =>
      m.clearLearningProgressCache(scope),
    ),
    import('./dramaReflectionStore').then((m) =>
      m.clearDramaReflectionCache(scope),
    ),
    // Coping feedback is retained on logout (account-scoped, unsynced
    // ratings survive); wipe removes it. The prescription vault local
    // cache is cleared on BOTH logout and wipe: signed-in records live
    // in the account's private Firestore tree and re-sync on sign-in,
    // so no prescription data stays on a shared device after sign-out
    // or an account switch. (A large attachment that only exists
    // locally is disclosed in the vault UI as device-only.)
    import('./prescriptions').then((m) => m.clearPrescriptionVault(scope)),
    ...(reason === 'wipe'
      ? [
          import('./copingFeedback').then((m) =>
            m.clearCopingFeedbackCache(scope),
          ),
        ]
      : []),
    import('./safetyPlan').then((m) => {
      if (!scope) m.clearGuestSafetyPlanCache();
    }),
    import('./routine').then((m) => {
      m.clearRoutineCache(scope);
      // The pending-sync queue is deliberately NOT touched here. On
      // wipe clearLocalData has already removed its key and
      // clearCheckInCache (above) drops the in-memory copy + bumps
      // the write generation, so no queued op can flush afterwards.
      // The old code re-read the queue from memory here, stripped
      // only routine ops and re-wrote the rest — resurrecting the
      // just-wiped check-in/episode ops. On logout the encrypted
      // queue is retained (like check-ins) so unsynced rows still
      // reach the account on next sign-in.
      void reason;
    }),
    ...[...registeredCacheClearers.values()].map(async (clear) => {
      await clear(scope);
    }),
  ];
  await Promise.allSettled(jobs);
}

/** Purge every companion offline-pack version (URLs reveal choice). */
export async function purgeCompanionCaches(): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith('psw-companion-'))
        .map((k) => caches.delete(k)),
    );
  } catch {
    /* Cache Storage unavailable */
  }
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
  const keys: string[] = [
    ...LEGACY_LOCAL_KEYS,
    ...legacyScopedKeys(scope),
    // Pre-unification adaptive helped counts (plain JSON). Normally
    // already migrated into copingFeedback and deleted; if not yet
    // migrated, wipe/logout clears it for this scope exactly like
    // the old adaptiveFeedback store did (clearOnLogout: true).
    // Migrated counts inside copingFeedback follow that store's
    // retained-on-logout posture.
    scopedKey('psw_adaptive_feedback', scope),
  ];
  const sessionKeys: string[] = [];
  for (const store of LOCAL_STORES) {
    const clear = reason === 'wipe' ? store.clearOnWipe : store.clearOnLogout;
    if (!clear) continue;
    // A guest delete-all removes guest-scope data only. Device-only
    // stores (PIN lock/attempts, public caches, resend stamp) belong
    // to the device/account, not the guest: a guest must not be able
    // to remove the PIN lock or reset its lockout counter. Every
    // registered guest store is scope-keyed, so registry-driven
    // guest wipe still covers stores added later (e.g. a registered
    // guest safety plan).
    if (scope === null && reason === 'wipe' && store.kind === 'device-only') {
      continue;
    }
    if (scope === null && reason === 'wipe' && store.id === 'pinLock') {
      continue;
    }
    const k = store.key(scope);
    if (k) keys.push(k);
    // Session-only stores live in sessionStorage; the localStorage
    // removal above only sweeps a stray copy. Unlike device-only
    // stores, a guest wipe clears them: the panic intent is the
    // guest's own tab state, not device security bookkeeping.
    if (store.kind === 'session-only' && k) sessionKeys.push(k);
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
          // Journal drafts are transient and unsynced: a delete-all
          // removes this scope's draft. Other scopes' drafts are
          // theirs — one account's wipe must not destroy another
          // account's unsynced draft on a shared device.
          // Guest wipe keeps rate/PIN/resend bookkeeping (device state).
          (k === `psw_journal_draft_${scopeName(scope)}` ||
            (scope !== null &&
              (k.startsWith('psw_rate_') ||
                k === 'psw_pin_attempts' ||
                k === 'psw_verify_resend_at' ||
                k.startsWith('psw_latest_articles'))))
        ) {
          extra.push(k);
        }
      }
      keys.push(...extra);
    } catch {
      /* ignore */
    }
    try {
      if (scope !== null) sessionStorage.removeItem('psw_pin_unlocked');
    } catch {
      /* ignore */
    }
  }
  // Invalidate the API key's memory cache and any in-flight encrypt
  // BEFORE removing its slot, so a late async write cannot resurrect
  // a wiped/logged-out key after the removal below.
  await import('./apiKeyStorage')
    .then((m) => m.clearApiKeyCache(scope))
    .catch(() => {
      /* module unavailable: slot removal below still applies */
    });
  removeKeys(keys);
  try {
    for (const k of sessionKeys) sessionStorage.removeItem(k);
  } catch {
    /* storage unavailable */
  }
  // Companion offline pack (Cache Storage, device-global): cached
  // URLs reveal companion+language, so wipe AND logout purge it.
  await purgeCompanionCaches();
  if (reason === 'wipe') {
    // Learn offline packs (#486) are public audio, kept across
    // logout, but delete-all-data removes them too.
    await import('./learnOfflinePacks')
      .then((m) => m.purgeLearnPackCaches())
      .catch(() => undefined);
  }
  await clearMemoryCaches(scope, reason);
  if (reason === 'wipe') {
    // Delete encryption keys whose ciphertext is now fully gone
    // (keys are shared across scopes, so families with another
    // scope's ciphertext remaining keep their key).
    await import('./encryptionKeys')
      .then((m) => m.deleteUnusedEncryptionKeys())
      .catch(() => undefined);
  }
  try {
    window.dispatchEvent(new Event('psw-contacts-changed'));
    window.dispatchEvent(new Event('psw-support-messages-changed'));
    window.dispatchEvent(new Event('psw-checkin-reminder-changed'));
    window.dispatchEvent(new Event('psw-settings-changed'));
    window.dispatchEvent(new Event('psw-emergency-contacts-changed'));
    window.dispatchEvent(new Event('psw-learning-progress-changed'));
    window.dispatchEvent(new Event('psw-routine-changed'));
    window.dispatchEvent(new Event('psw-faith-choice-changed'));
    window.dispatchEvent(new Event('psw-companion-choice-changed'));
    window.dispatchEvent(new Event('psw-coping-feedback-changed'));
    window.dispatchEvent(new Event('psw-calm-setup-changed'));
    window.dispatchEvent(new Event('psw-toolbox-changed'));
  } catch {
    /* non-DOM */
  }
}

/**
 * Signed-in stores that exist ONLY on this device (never synced):
 * signing out clears them (registry policy), so the sign-out flow
 * warns first when any hold data instead of silently destroying
 * drama reflections, a journal draft, learning progress, toolbox
 * pins or chat prefs. Returns the ids present for the scope.
 */
export const LOCAL_ONLY_STORE_IDS = [
  'dramaReflections',
  'dramaRecent',
  'journalDraft',
  'calmSetup',
  'learningProgress',
  'toolbox',
  'islamicComfortOptIn',
  'faithChoice',
  'companionChoice',
  'companionPrefs',
  'companionMicConsent',
  'companionBetaAck',
  'companionDayJourney',
  'companionVoiceNotice',
  'checkinReminder',
  'chatProvider',
  'keylessModel',
  'openrouterModel',
  // Routine rows are cleared from the device on sign-out (the
  // encrypted queue is retained and re-pushes on next sign-in, but
  // the local list itself goes) — warn like the other stores.
  'routineItems',
  'routineLog',
] as const;

export function localOnlyStoresPresent(scope: DataScope): string[] {
  if (!scope) return [];
  const present: string[] = [];
  for (const store of LOCAL_STORES) {
    if (!(LOCAL_ONLY_STORE_IDS as readonly string[]).includes(store.id)) {
      continue;
    }
    const k = store.key(scope);
    if (!k) continue;
    try {
      const raw = localStorage.getItem(k);
      if (raw !== null && raw !== '' && raw !== '[]' && raw !== '{}') {
        present.push(store.id);
      }
    } catch {
      /* storage unavailable */
    }
  }
  return present;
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
/**
 * Total Firestore rows accepted in one backup. Export is unbounded
 * and import writes in 400-op batches, so the cap only guards
 * against pathological files — it must stay well above what a
 * long-lived account (years of check-ins + chat) legitimately
 * exports, or the app produces backups it cannot restore.
 */
export const MAX_IMPORT_ROWS = 50000;
const MAX_ROWS = MAX_IMPORT_ROWS;
/** Total cloud rows across all collections (PR #372): a long-lived
 * account's own export must always be restorable. */
const MAX_FIRESTORE_ROWS = 100000;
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
      minutesToNormal: { type: 'number', min: 0, max: 1440 },
      source: { type: 'string', enum: ['tracker', 'checkin'] },
      localDate: { type: 'string' },
      timezone: { type: 'string' },
      linkedCheckinDate: { type: 'string' },
      checkinPanic: { type: 'any' },
      reflection: { type: 'any' },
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
      kind: {
        type: 'string',
        enum: ['technique', 'meditation', 'small-step', 'game'],
      },
      minutes: { type: 'number', min: 0, max: 10000 },
      count: { type: 'number', min: 0, max: 100000 },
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
      mood: { type: 'number', min: 0, max: 10 },
      anxietyAvg: { type: 'number', min: 0, max: 10 },
      anxietyPeak: { type: 'number', min: 0, max: 10 },
      anxietyNow: { type: 'number', min: 0, max: 10 },
      panic: { type: 'any' },
      note: { type: 'string' },
      sleepQuality: { type: 'string', enum: ['poor', 'okay', 'good', 'great'] },
      timezone: { type: 'string' },
      // First-logged provenance for honest backfill (#500).
      loggedAt: { type: 'number', min: 0 },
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
      days: { type: 'any' }, // validated below (ints 0-6)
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
  copingFeedback: {
    required: {
      techniqueId: { type: 'string', max: 64 },
      kind: { type: 'string', enum: ['technique', 'meditation'] },
    },
    optional: {
      // Null is allowed (schema check skips null); the explicit
      // validateRow branch enforces int 0-10 / null exactly.
      distressBefore: { type: 'number', min: 0, max: 10 },
      distressAfter: { type: 'number', min: 0, max: 10 },
      helpful: { type: 'string', enum: ['yes', 'somewhat', 'no'] },
      source: {
        type: 'string',
        enum: ['practice', 'panic-adaptive', 'panic', 'manual'],
      },
      updatedAt: { type: 'number', min: 0 },
    },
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
  // Nested shapes the flat schema cannot express: poison values here
  // distort report/trend math or poison the sync queue (P1-6).
  const numIn = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
  if (collection === 'dailyCheckins') {
    if (row.time !== undefined) {
      if (
        !isPlainObject(row.time) ||
        Object.values(row.time).some((v) => !numIn(v, 0, 24))
      ) {
        fail('A daily check-in row has invalid time allocations.');
      }
    }
    if (row.followUps !== undefined) {
      if (
        !isPlainObject(row.followUps) ||
        Object.values(row.followUps).some((v) => typeof v !== 'string')
      ) {
        fail('A daily check-in row has invalid follow-ups.');
      }
    }
    if (row.egogram !== undefined) {
      if (
        !isPlainObject(row.egogram) ||
        Object.values(row.egogram).some((v) => v !== null && !numIn(v, 0, 4))
      ) {
        fail('A daily check-in row has invalid egogram values.');
      }
    }
    if (row.panic !== undefined) {
      const panic = row.panic;
      if (
        !isPlainObject(panic) ||
        typeof panic.hadEpisode !== 'boolean' ||
        (panic.intensity != null && !numIn(panic.intensity, 0, 10)) ||
        (panic.minutesToNormal != null &&
          !numIn(panic.minutesToNormal, 0, 1440)) ||
        (panic.beliefPeak != null && !numIn(panic.beliefPeak, 0, 100)) ||
        (panic.beliefAfter != null && !numIn(panic.beliefAfter, 0, 100))
      ) {
        fail('A daily check-in row has invalid panic fields.');
      }
    }
  }
  if (collection === 'episodes' && row.checkinPanic !== undefined) {
    if (!isPlainObject(row.checkinPanic)) {
      fail('An episode row has invalid check-in panic fields.');
    }
  }
  if (collection === 'episodes' && row.reflection !== undefined) {
    // Reflective-check summary: plain object with bounded chip lists;
    // sanitizeReflection re-derives the result on read, so a poison
    // row must still not carry unbounded or wrong-typed payloads.
    const r = row.reflection;
    if (
      !isPlainObject(r) ||
      ['thoughts', 'triggers', 'actions', 'redFlags', 'reasons'].some(
        (field) =>
          r[field] !== undefined &&
          (!Array.isArray(r[field]) ||
            (r[field] as unknown[]).length > 50 ||
            (r[field] as unknown[]).some((v) => typeof v !== 'string')),
      ) ||
      (r.thoughtText !== undefined && typeof r.thoughtText !== 'string')
    ) {
      fail('An episode row has invalid reflection fields.');
    }
  }
  if (collection === 'exposureSteps' && row.attempts !== undefined) {
    if (
      !Array.isArray(row.attempts) ||
      row.attempts.length > 1000 ||
      row.attempts.some(
        (a) =>
          !isPlainObject(a) ||
          !numIn(a.before, 0, 10) ||
          !numIn(a.after, 0, 10) ||
          typeof a.at !== 'number',
      )
    ) {
      fail('An exposure step row has invalid attempts.');
    }
  }
  if (collection === 'routineItems' && row.days !== undefined) {
    if (
      !Array.isArray(row.days) ||
      row.days.some(
        (d) => !Number.isInteger(d) || (d as number) < 0 || (d as number) > 6,
      )
    ) {
      fail('A routine item row has invalid days.');
    }
  }
  if (collection === 'copingFeedback') {
    // Exact entry shape (mirrors firestore.rules validCopingFeedback):
    // a poison row here would be rules-denied on sync/import and
    // could poison the pending-sync queue.
    if (
      typeof row.techniqueId !== 'string' ||
      !/^[a-z0-9][a-z0-9-]{0,63}$/.test(row.techniqueId)
    ) {
      fail('A coping feedback row has an invalid techniqueId.');
    }
    if (row.kind !== 'technique' && row.kind !== 'meditation') {
      fail('A coping feedback row has an invalid kind.');
    }
    for (const field of ['distressBefore', 'distressAfter'] as const) {
      const v = row[field];
      if (
        v !== undefined &&
        v !== null &&
        !(typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 10)
      ) {
        fail('A coping feedback row has an invalid distress rating.');
      }
    }
    if (
      row.helpful !== undefined &&
      row.helpful !== null &&
      row.helpful !== 'yes' &&
      row.helpful !== 'somewhat' &&
      row.helpful !== 'no'
    ) {
      fail('A coping feedback row has an invalid helpful answer.');
    }
    if (
      row.source !== undefined &&
      row.source !== 'practice' &&
      row.source !== 'panic-adaptive' &&
      row.source !== 'panic' &&
      row.source !== 'manual'
    ) {
      fail('A coping feedback row has an invalid source.');
    }
    if (
      row.source === 'panic-adaptive' &&
      ((row.distressBefore ?? null) !== null ||
        (row.distressAfter ?? null) !== null ||
        (row.helpful !== 'yes' && row.helpful !== 'no'))
    ) {
      fail(
        'A panic-adaptive coping row must have null distress and a yes/no answer.',
      );
    }
    if (typeof row.id === 'string' && row.id.length > 128) {
      fail('A coping feedback row has an invalid id.');
    }
    if (
      typeof row.createdAt === 'number' &&
      typeof row.updatedAt === 'number' &&
      row.updatedAt < row.createdAt
    ) {
      fail('A coping feedback row has updatedAt before createdAt.');
    }
  }
  if (collection === 'settings') {
    for (const mapField of ['dates', 'ids'] as const) {
      const map = row[mapField];
      if (
        map !== undefined &&
        (!isPlainObject(map) ||
          Object.values(map).some((v) => typeof v !== 'number'))
      ) {
        fail('A settings row has an invalid tombstone map.');
      }
    }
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
 * Legacy adaptive helped counts ({techniqueId: {helped,
 * notHelped}}): the pre-unification store's shape, still accepted
 * in backups (as copingFeedback.legacyCounts, or as a whole
 * adaptiveFeedback local entry from an older export) and merged
 * into the canonical coping store on import.
 */
export function isValidLegacyCounts(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  for (const [techniqueId, raw] of Object.entries(value)) {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(techniqueId)) return false;
    if (!isPlainObject(raw)) return false;
    for (const field of ['helped', 'notHelped'] as const) {
      const v = raw[field];
      if (
        v !== undefined &&
        (typeof v !== 'number' || !Number.isFinite(v) || v < 0)
      ) {
        return false;
      }
    }
  }
  return true;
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
      if (
        store.id === 'faithChoice' &&
        !['islam', 'hinduism', 'christianity', 'secular'].includes(
          value as string,
        )
      ) {
        bad();
      }
      if (
        store.id === 'companionChoice' &&
        value !== 'joya' &&
        value !== 'joy'
      ) {
        bad();
      }
      if (
        (store.id === 'companionMicConsent' ||
          store.id === 'companionBetaAck') &&
        value !== '1'
      ) {
        bad();
      }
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
      if (store.id === 'soundGardenVolume') {
        const volume = Number(value);
        if (!/^\d{1,3}$/.test(value as string) || volume < 0 || volume > 100) {
          bad();
        }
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
        if (
          r.mood !== undefined &&
          r.mood !== null &&
          (typeof r.mood !== 'number' || r.mood < 0 || r.mood > 10)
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
        if (
          !isPlainObject(row) ||
          typeof row.id !== 'string' ||
          !row.id ||
          row.id.includes('/')
        )
          bad();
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
    case 'encrypted-coping-feedback': {
      // v2 object {version, entries, legacyCounts}; a bare entries
      // array is the v1 export shape and still imports.
      const rows: unknown = Array.isArray(value)
        ? value
        : isPlainObject(value)
          ? value.entries
          : null;
      if (!Array.isArray(rows) || rows.length > 1000) bad();
      if (
        isPlainObject(value) &&
        value.legacyCounts !== undefined &&
        !isValidLegacyCounts(value.legacyCounts)
      ) {
        bad();
      }
      for (const row of rows as unknown[]) {
        if (!isPlainObject(row)) bad();
        const r = row as Record<string, unknown>;
        if (
          typeof r.id !== 'string' ||
          !r.id ||
          typeof r.techniqueId !== 'string' ||
          !/^[a-z0-9][a-z0-9-]{0,63}$/.test(r.techniqueId) ||
          (r.kind !== 'technique' && r.kind !== 'meditation') ||
          typeof r.createdAt !== 'number' ||
          !Number.isFinite(r.createdAt) ||
          r.createdAt <= 0
        ) {
          bad();
        }
        for (const field of ['distressBefore', 'distressAfter'] as const) {
          const v = r[field];
          if (
            v !== undefined &&
            v !== null &&
            (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 10)
          ) {
            bad();
          }
        }
        if (
          r.helpful !== undefined &&
          r.helpful !== null &&
          r.helpful !== 'yes' &&
          r.helpful !== 'somewhat' &&
          r.helpful !== 'no'
        ) {
          bad();
        }
        if (
          r.source !== undefined &&
          r.source !== 'practice' &&
          r.source !== 'panic-adaptive' &&
          r.source !== 'panic' &&
          r.source !== 'manual'
        ) {
          bad();
        }
      }
      return;
    }
    case 'encrypted-journal-draft':
    case 'encrypted-guest-safety-plan': {
      if (!isPlainObject(value)) bad();
      const fields =
        store.kind === 'encrypted-journal-draft'
          ? [
              'situation',
              'automaticThought',
              'evidenceFor',
              'evidenceAgainst',
              'alternativeThought',
              'balancedResponse',
              'nextAction',
            ]
          : ['steps', 'contacts', 'emergency'];
      for (const field of fields) {
        const v = (value as Record<string, unknown>)[field];
        if (v !== undefined && typeof v !== 'string') bad();
      }
      return;
    }
    case 'encrypted-calm-setup': {
      if (!isPlainObject(value)) bad();
      const v = value as Record<string, unknown>;
      if (
        v.plan !== undefined &&
        (!Array.isArray(v.plan) ||
          v.plan.length > 5 ||
          v.plan.some((step) => typeof step !== 'string'))
      ) {
        bad();
      }
      if (v.cardMessage !== undefined && typeof v.cardMessage !== 'string') {
        bad();
      }
      for (const field of ['preferNonBreathing', 'discreet'] as const) {
        if (v[field] !== undefined && typeof v[field] !== 'boolean') bad();
      }
      if (v.rehearsalReflection !== undefined && v.rehearsalReflection !== null) {
        if (!isPlainObject(v.rehearsalReflection)) bad();
        const reflection = v.rehearsalReflection as Record<string, unknown>;
        if (
          typeof reflection.step !== 'string' ||
          ![
            'orient',
            'grounding',
            'breathing',
            'non-breathing',
            'card',
            'contact',
          ].includes(reflection.step) ||
          (reflection.savedAt !== undefined &&
            (typeof reflection.savedAt !== 'number' ||
              !Number.isFinite(reflection.savedAt) ||
              reflection.savedAt < 0))
        ) {
          bad();
        }
      }
      if (
        v.a11yProfile !== undefined &&
        ![
          'standard',
          'low-stimulation',
          'large-text',
          'high-contrast',
          'screen-reader',
          'custom',
        ].includes(v.a11yProfile as string)
      ) {
        bad();
      }
      if (v.sensory !== undefined) {
        if (!isPlainObject(v.sensory)) bad();
        for (const field of [
          'reduceMotion',
          'largeText',
          'highContrast',
          'minimalWords',
          'noSound',
          'lowDensity',
          'srFriendly',
        ] as const) {
          const flag = (v.sensory as Record<string, unknown>)[field];
          if (flag !== undefined && typeof flag !== 'boolean') bad();
        }
      }
      return;
    }
    case 'encrypted-tool-feedback': {
      if (!isPlainObject(value)) bad();
      const v = value as Record<string, unknown>;
      if (
        v.sharingConsent !== undefined &&
        typeof v.sharingConsent !== 'boolean'
      ) {
        bad();
      }
      if (v.entries !== undefined) {
        if (!Array.isArray(v.entries) || v.entries.length > 200) bad();
        for (const row of v.entries as unknown[]) {
          if (!isPlainObject(row)) bad();
          const r = row as Record<string, unknown>;
          if (
            typeof r.id !== 'string' ||
            !['breathing', 'grounding', 'games', 'coping-card'].includes(
              r.tool as string,
            ) ||
            !['helpful', 'not-for-me'].includes(r.rating as string) ||
            typeof r.at !== 'number' ||
            !Number.isFinite(r.at) ||
            r.at <= 0
          ) {
            bad();
          }
        }
      }
      if (v.usage !== undefined) {
        if (!isPlainObject(v.usage)) bad();
        for (const n of Object.values(v.usage as Record<string, unknown>)) {
          if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) bad();
        }
      }
      return;
    }
    case 'encrypted-drama-reflections': {
      if (!Array.isArray(value) || value.length > MAX_ROWS) bad();
      for (const row of value as unknown[]) {
        if (!isPlainObject(row) || typeof row.id !== 'string') bad();
      }
      return;
    }
    case 'encrypted-faith-choice': {
      // Only old plain backups carry this (new exports omit it);
      // the value must still be one of the four self-selected paths.
      if (
        typeof value !== 'string' ||
        !['islam', 'hinduism', 'christianity', 'secular'].includes(value)
      ) {
        bad();
      }
      return;
    }
    case 'encrypted-toolbox': {
      if (
        !Array.isArray(value) ||
        value.length > 1000 ||
        value.some((v) => typeof v !== 'string')
      ) {
        bad();
      }
      return;
    }
    case 'encrypted-learning-progress': {
      if (!isPlainObject(value)) bad();
      const v = value as Record<string, unknown>;
      if (v.docs !== undefined && !isPlainObject(v.docs)) bad();
      return;
    }
    case 'json': {
      if (store.id === 'dramaRecent') {
        if (
          !Array.isArray(value) ||
          value.length > 1000 ||
          value.some((v) => typeof v !== 'string')
        ) {
          bad();
        }
        return;
      }
      if (store.id === 'guestGameSessions') {
        // Array of count-only calm-game records (#345): game id, day,
        // timestamp, optional action count. Any extra field (e.g.
        // typed text) makes the backup malformed.
        if (!Array.isArray(value) || value.length > 2000) bad();
        const gameIds = [
          'reset', 'ripples', 'breath', 'match', 'grid', 'garden',
          'worry', 'dot', 'colour', 'countback', 'drama',
        ];
        for (const row of value as unknown[]) {
          if (!isPlainObject(row)) bad();
          const r = row as Record<string, unknown>;
          if (
            Object.keys(r).some(
              (k) => !['gameId', 'practicedOn', 'createdAt', 'count'].includes(k),
            ) ||
            typeof r.gameId !== 'string' ||
            !gameIds.includes(r.gameId) ||
            typeof r.practicedOn !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(r.practicedOn) ||
            typeof r.createdAt !== 'number' ||
            !Number.isFinite(r.createdAt) ||
            r.createdAt <= 0 ||
            (r.count !== undefined &&
              (typeof r.count !== 'number' ||
                !Number.isFinite(r.count) ||
                r.count < 0 ||
                r.count > 100000))
          ) {
            bad();
          }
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
      if (store.id === 'calmSkillsPath') {
        const v = value as Record<string, unknown>;
        if (v.v !== undefined && v.v !== 1) bad();
        if (v.completedDays !== undefined) {
          if (!isPlainObject(v.completedDays)) bad();
          for (const [dayKey, entry] of Object.entries(
            v.completedDays as Record<string, unknown>,
          )) {
            const n = Number(dayKey);
            if (!Number.isInteger(n) || n < 1 || n > 14 || !isPlainObject(entry)) {
              bad();
            }
          }
        }
        if (v.reflections !== undefined && !isPlainObject(v.reflections)) bad();
      }
      if (
        store.id === 'companionPrefs' &&
        Object.values(value as Record<string, unknown>).some(
          (v) => typeof v !== 'boolean',
        )
      ) {
        bad();
      }
      if (store.id === 'consents') {
        const v = value as Record<string, unknown>;
        if (
          !Array.isArray(v.records) ||
          v.records.length > 500 ||
          v.records.some(
            (r) =>
              !isPlainObject(r) ||
              typeof r.id !== 'string' ||
              typeof r.purpose !== 'string' ||
              typeof r.grantedAt !== 'number',
          )
        ) {
          bad();
        }
      }
      if (store.id === 'checkinReminder') {
        const v = value as Record<string, unknown>;
        const timeOk = (x: unknown) =>
          typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
        if (v.enabled !== undefined && typeof v.enabled !== 'boolean') bad();
        if (v.time !== undefined && !timeOk(v.time)) bad();
        // v2 fields (F29/F37): days, quiet hours, pause, discreet, zone.
        if (
          v.days !== undefined &&
          (!Array.isArray(v.days) ||
            v.days.length > 7 ||
            v.days.some(
              (d) =>
                typeof d !== 'number' ||
                !Number.isInteger(d) ||
                d < 0 ||
                d > 6,
            ))
        ) {
          bad();
        }
        if (
          v.quietHours !== undefined &&
          v.quietHours !== null &&
          (!isPlainObject(v.quietHours) ||
            !timeOk(v.quietHours.start) ||
            !timeOk(v.quietHours.end))
        ) {
          bad();
        }
        if (
          v.pausedUntil !== undefined &&
          v.pausedUntil !== null &&
          (typeof v.pausedUntil !== 'string' ||
            Number.isNaN(Date.parse(v.pausedUntil)))
        ) {
          bad();
        }
        if (v.discreet !== undefined && typeof v.discreet !== 'boolean') {
          bad();
        }
        if (
          v.timeZone !== undefined &&
          (typeof v.timeZone !== 'string' || v.timeZone.length > 80)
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
    if (total > MAX_FIRESTORE_ROWS)
      fail('That backup file is too large to import safely.');
    // Duplicate ids (or duplicate dailyCheckins dates, which import
    // rewrites to id=date) inside one file: keep the NEWEST row, so
    // file order cannot resurrect a stale copy (P1-6).
    const byKey = new Map<string, ImportRow>();
    const rowTs = (r: ImportRow) =>
      typeof r.updatedAt === 'number'
        ? r.updatedAt
        : typeof r.createdAt === 'number'
          ? r.createdAt
          : 0;
    for (const row of rows) {
      const valid = validateRow(col, row);
      const id =
        typeof valid.id === 'string' && valid.id
          ? valid.id
          : deterministicImportId(col, valid);
      const key =
        col === 'dailyCheckins' && typeof valid.date === 'string'
          ? `date:${valid.date}`
          : `id:${id}`;
      const cur = byKey.get(key);
      if (!cur || rowTs(valid) >= rowTs(cur)) {
        byKey.set(key, { ...valid, id });
      }
    }
    firestore[col] = [...byKey.values()];
  }
  const local: Record<string, unknown> = {};
  if (data.local !== undefined && !isPlainObject(data.local)) {
    fail('The on-device section of that backup is malformed.');
  }
  if (isPlainObject(data.local)) {
    const byId = new Map(
      LOCAL_STORES.filter(
        (s) =>
          s.exportable || s.id === 'faithChoice' || s.id === 'islamicComfortOptIn',
      ).map((s) => [s.id, s]),
    );
    for (const [rawK, v] of Object.entries(data.local)) {
      // Older exports registered the guest motivational prefs twice;
      // the alias collapses into the one canonical store id.
      const k =
        rawK === 'motivationalNotesGuest' ? 'guestMotivationalNotes' : rawK;
      // Pre-unification exports carry adaptive helped counts as
      // their own store; import merges them into copingFeedback's
      // legacyCounts instead of resurrecting the plain-JSON store.
      if (k === 'adaptiveFeedback') {
        checkNoDangerousKeys(v, `local.${k}`, 0, MAX_ROWS);
        if (!isValidLegacyCounts(v)) {
          fail('The "adaptiveFeedback" data in the backup is malformed.');
        }
        local[k] = v;
        continue;
      }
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
/**
 * Readers return empty both for an empty store and for one they cannot
 * decrypt. False only for the second (PR #372): saved text exists but
 * is not a readable encrypted envelope.
 */
async function isReadable(
  raw: string | null,
  decrypt: (raw: string) => Promise<unknown>,
): Promise<boolean> {
  if (!raw) return true;
  try {
    const parsed = JSON.parse(raw) as {
      v?: number;
      iv?: string;
      data?: string;
    };
    if ((parsed.v !== 1 && parsed.v !== 2) || !parsed.iv || !parsed.data) return false;
    await decrypt(raw);
    return true;
  } catch {
    return false;
  }
}

export interface ExportLocalReport {
  data: Record<string, unknown>;
  /** Store ids omitted because they could not be read/decoded. */
  failedStores: string[];
}

export async function exportLocalDataWithReport(
  scope: DataScope,
): Promise<ExportLocalReport> {
  const out: Record<string, unknown> = {};
  const failedStores: string[] = [];
  for (const store of LOCAL_STORES) {
    if (!store.exportable) continue;
    // One corrupt/unreadable store must not fail the whole export:
    // omit that store, export everything else.
    try {
      switch (store.kind) {
        case 'encrypted-checkins': {
          const { decryptCheckIns, readLocalCheckIns } =
            await import('./checkinStorage');
          const entries = await readLocalCheckIns(scope);
          if (entries.length) out[store.id] = entries;
          else if (
            !(await isReadable(readRaw(store.key(scope)), decryptCheckIns))
          )
            failedStores.push(store.id);
          break;
        }
        case 'encrypted-contacts': {
          const { decryptContacts, readLocalTrustedContacts } =
            await import('./trustedContacts');
          const contacts = await readLocalTrustedContacts(scope);
          if (contacts.length) out[store.id] = contacts;
          else if (
            !(await isReadable(readRaw(store.key(scope)), decryptContacts))
          )
            failedStores.push(store.id);
          break;
        }
        case 'encrypted-emergency-contacts': {
          const { decryptState, readEmergencyContactsStateAsync } =
            await import('./emergencyContacts');
          const state = await readEmergencyContactsStateAsync(scope);
          if (state.contacts.length || state.hiddenPredefinedIds.length) {
            out[store.id] = state;
          } else if (
            !(await isReadable(readRaw(store.key(scope)), decryptState))
          ) {
            failedStores.push(store.id);
          }
          break;
        }
        case 'encrypted-routine': {
          const { decryptRows, readRoutineItemsAsync, readRoutineLogAsync } =
            await import('./routine');
          const rows =
            store.id === 'routineItems'
              ? await readRoutineItemsAsync(scope)
              : await readRoutineLogAsync(scope);
          const kind = store.id === 'routineItems' ? 'items' : 'log';
          if (rows.length) out[store.id] = rows;
          else if (
            !(await isReadable(readRaw(store.key(scope)), (raw) =>
              decryptRows(kind, raw),
            ))
          )
            failedStores.push(store.id);
          break;
        }
        case 'encrypted-support-messages': {
          const { decryptMessages, readLocalCustomSupportMessages } =
            await import('./supportMessages');
          const messages = await readLocalCustomSupportMessages(scope);
          if (messages.length) out[store.id] = messages;
          else if (
            !(await isReadable(readRaw(store.key(scope)), decryptMessages))
          )
            failedStores.push(store.id);
          break;
        }
        case 'encrypted-coping-feedback': {
          const { decryptCopingFeedback, readCopingFeedbackStateAsync } =
            await import('./copingFeedback');
          // Async read also runs the legacy adaptive-counts
          // migration, so an export never misses unmigrated counts.
          const state = await readCopingFeedbackStateAsync(scope);
          if (state.entries.length || Object.keys(state.legacyCounts).length) {
            out[store.id] = state;
          } else if (
            !(await isReadable(
              readRaw(store.key(scope)),
              decryptCopingFeedback,
            ))
          )
            failedStores.push(store.id);
          break;
        }
        case 'encrypted-journal-draft': {
          const {
            readJournalDraftAsync,
            isJournalDraftEmpty,
            decryptJournalDraft,
          } = await import('./journalDraft');
          const draft = await readJournalDraftAsync(scope);
          if (!isJournalDraftEmpty(draft)) out[store.id] = draft;
          else if (
            !(await isReadable(readRaw(store.key(scope)), decryptJournalDraft))
          )
            failedStores.push(store.id);
          break;
        }
        case 'encrypted-guest-safety-plan': {
          if (!scope) {
            const {
              loadGuestSafetyPlanAsync,
              isSafetyPlanEmpty,
              decryptGuestSafetyPlan,
            } = await import('./safetyPlan');
            const plan = await loadGuestSafetyPlanAsync();
            if (!isSafetyPlanEmpty(plan)) out[store.id] = plan;
            else if (
              !(await isReadable(
                readRaw(store.key(scope)),
                decryptGuestSafetyPlan,
              ))
            )
              failedStores.push(store.id);
          }
          break;
        }
        case 'encrypted-calm-setup': {
          const { readCalmSetupAsync, isCalmSetupEmpty, decryptCalmSetup } =
            await import('./calmSetup');
          const setup = await readCalmSetupAsync(scope);
          if (!isCalmSetupEmpty(setup)) out[store.id] = setup;
          else if (
            !(await isReadable(readRaw(store.key(scope)), decryptCalmSetup))
          )
            failedStores.push(store.id);
          break;
        }
        case 'encrypted-tool-feedback': {
          const { readFeedbackAsync, isFeedbackEmpty, decryptFeedback } =
            await import('./feedback');
          const feedback = await readFeedbackAsync(scope);
          if (!isFeedbackEmpty(feedback)) out[store.id] = feedback;
          else if (
            !(await isReadable(readRaw(store.key(scope)), decryptFeedback))
          )
            failedStores.push(store.id);
          break;
        }
        case 'encrypted-drama-reflections': {
          const {
            readDramaReflectionsAsync,
            decryptDramaReflections,
          } = await import('./dramaReflectionStore');
          const entries = await readDramaReflectionsAsync(scope);
          if (entries.length) out[store.id] = entries;
          else if (
            !(await isReadable(
              readRaw(store.key(scope)),
              decryptDramaReflections,
            ))
          )
            failedStores.push(store.id);
          break;
        }
        case 'encrypted-toolbox': {
          const { readToolboxAsync, decryptToolbox } =
            await import('./toolbox');
          const pinned = await readToolboxAsync(scope);
          if (pinned.length) out[store.id] = pinned;
          else if (
            !(await isReadable(readRaw(store.key(scope)), decryptToolbox))
          )
            failedStores.push(store.id);
          break;
        }
        case 'encrypted-learning-progress': {
          const {
            loadLearningProgressAsync,
            decryptLearningProgress,
          } = await import('./learningProgress');
          const progress = await loadLearningProgressAsync(scope);
          if (Object.keys(progress.docs).length || progress.fontScale !== 1) {
            out[store.id] = progress;
          } else if (
            !(await isReadable(
              readRaw(store.key(scope)),
              decryptLearningProgress,
            ))
          )
            failedStores.push(store.id);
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
              // Corrupt local value: omit rather than export garbage,
              // but report it so the export is not called complete.
              failedStores.push(store.id);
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
      // One unreadable store must not fail the whole export, but it
      // must not be silent either: callers surface failedStores.
      failedStores.push(store.id);
    }
  }
  return { data: out, failedStores };
}

export async function exportLocalData(
  scope: DataScope,
): Promise<Record<string, unknown>> {
  return (await exportLocalDataWithReport(scope)).data;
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
    if (id === 'adaptiveFeedback') {
      // Pre-unification helped counts; merged into copingFeedback
      // after the main loop (below), whatever order the backup
      // lists the two in.
      if (!isValidLegacyCounts(value)) {
        fail('The "adaptiveFeedback" data in the backup is malformed.');
      }
      continue;
    }
    const store = byId.get(id);
    if (
      store?.exportable ||
      id === 'faithChoice' ||
      id === 'islamicComfortOptIn'
    ) {
      validateLocalValue(store as LocalStore, value);
    }
  }
  for (const [id, value] of Object.entries(local)) {
    const store = byId.get(id);
    // faithChoice / islamicComfortOptIn are not exportable any more
    // (#512) but old plain backups carrying them still import, into
    // the encrypted store; the tail below applies them.
    if (!store || (!store.exportable && id !== 'faithChoice' && id !== 'islamicComfortOptIn')) continue;
    // Guest-only stores (key null for a uid) are not adopted into an
    // account on import, matching the registry scoping rule.
    if (!store.key(scope)) continue;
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
            // Same forDate on two devices: newer updatedAt wins the
            // content, but loggedAt keeps the earliest known
            // first-logged time (#500 provenance never moves later).
            const loggedCandidates = [
              cur?.loggedAt ?? cur?.createdAt,
              typeof row.loggedAt === 'number'
                ? row.loggedAt
                : typeof row.createdAt === 'number'
                  ? row.createdAt
                  : undefined,
            ].filter(
              (v): v is number =>
                typeof v === 'number' && Number.isFinite(v) && v > 0,
            );
            merged.set(date, {
              ...row,
              ...(loggedCandidates.length
                ? { loggedAt: Math.min(...loggedCandidates) }
                : {}),
            } as never);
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
      case 'encrypted-coping-feedback': {
        // v2 object {entries, legacyCounts} or v1 bare entries
        // array; validateLocalValue already shape-checked it.
        // Merge entries by id through the encrypted store (newer
        // updatedAt wins) and legacy counts by max, so re-import
        // is idempotent. Sanitising drops unknown fields. Rows a
        // delete tombstone covers are skipped (a backup made
        // before a delete must not resurrect the rating), and
        // signed-in imports queue cloud upserts for what landed.
        const coping = await import('./copingFeedback');
        const {
          mergeLegacyCounts,
          parseCopingEntries,
          parseCopingFeedbackState,
        } = await import('./copingEffectiveness');
        const imported = parseCopingFeedbackState(value);
        const existing = await coping.readCopingFeedbackStateAsync(scope);
        let tombstones: Record<string, number> = {};
        if (scope) {
          try {
            const { readPendingSync } = await import('./checkinStorage');
            tombstones = {
              ...((await readPendingSync(scope)).deletedCopingIds ?? {}),
            };
          } catch {
            /* local tombstones best-effort */
          }
          try {
            const { getUserDoc } = await import('./db');
            const remote = await getUserDoc<{ ids?: Record<string, number> }>(
              scope,
              'settings',
              'deletedCopingFeedback',
            );
            for (const [tid, at] of Object.entries(remote?.ids ?? {})) {
              if (typeof at === 'number') {
                tombstones[tid] = Math.max(tombstones[tid] ?? 0, at);
              }
            }
          } catch {
            /* cloud tombstones best-effort; sync merge still guards */
          }
        }
        const merged = new Map(existing.entries.map((e) => [e.id, e]));
        const landed: typeof imported.entries = [];
        for (const entry of imported.entries) {
          if ((tombstones[entry.id] ?? 0) >= entry.updatedAt) continue;
          const cur = merged.get(entry.id);
          if (!cur || entry.updatedAt >= cur.updatedAt) {
            merged.set(entry.id, entry);
            landed.push(entry);
          }
        }
        const nextEntries = parseCopingEntries([...merged.values()]);
        coping.writeCopingFeedbackState(
          {
            version: 2,
            entries: nextEntries,
            legacyCounts: mergeLegacyCounts(
              existing.legacyCounts,
              imported.legacyCounts,
            ),
          },
          scope,
        );
        await coping.flushCopingFeedbackWrites(scope);
        if (scope && landed.length) {
          const landedIds = new Set(nextEntries.map((e) => e.id));
          const ops = landed
            .filter((e) => landedIds.has(e.id))
            .map((entry) => ({
              collection: coping.COPING_FEEDBACK_COLLECTION,
              docId: entry.id,
              kind: 'replace' as const,
              data: entry as unknown as Record<string, unknown>,
            }));
          if (ops.length) {
            void coping.queueCopingOps(scope, ops).catch(() => undefined);
          }
        }
        applied.push(id);
        break;
      }
      case 'encrypted-journal-draft': {
        if (!isRecord(value))
          fail('The journal draft in the backup is malformed.');
        // Written back through the encrypted store, never raw JSON.
        const { writeJournalDraft, flushJournalDraftWrites } =
          await import('./journalDraft');
        writeJournalDraft(value as never, scope);
        await flushJournalDraftWrites(scope);
        applied.push(id);
        break;
      }
      case 'encrypted-guest-safety-plan': {
        if (!isRecord(value))
          fail('The guest safety plan in the backup is malformed.');
        if (!scope) {
          const { saveGuestSafetyPlan, flushGuestSafetyPlanWrites } =
            await import('./safetyPlan');
          saveGuestSafetyPlan(value as never);
          await flushGuestSafetyPlanWrites();
          applied.push(id);
        }
        break;
      }
      case 'encrypted-calm-setup': {
        if (!isRecord(value))
          fail('The calm plan setup in the backup is malformed.');
        // Written back through the encrypted store, never raw JSON,
        // so an imported card message is never plaintext at rest.
        const { saveCalmSetup, flushCalmSetupWrites } =
          await import('./calmSetup');
        saveCalmSetup(value as never, scope);
        await flushCalmSetupWrites(scope);
        applied.push(id);
        break;
      }
      case 'encrypted-tool-feedback': {
        if (!isRecord(value))
          fail('The tool feedback in the backup is malformed.');
        // Written back through the encrypted store, never raw JSON.
        const { saveFeedback, flushFeedbackWrites } =
          await import('./feedback');
        saveFeedback(value as never, scope);
        await flushFeedbackWrites(scope);
        applied.push(id);
        break;
      }
      case 'encrypted-drama-reflections': {
        if (!Array.isArray(value))
          fail('Drama reflections in the backup are malformed.');
        // Merge by id through the encrypted store, never raw JSON,
        // so imported reflections are never plaintext at rest and
        // re-import creates no duplicates.
        const drama = await import('./dramaReflectionStore');
        const existing = await drama.readDramaReflectionsAsync(scope);
        const merged = new Map(existing.map((e) => [e.id, e]));
        for (const row of value as Record<string, unknown>[]) {
          if (isRecord(row) && typeof row.id === 'string') {
            merged.set(row.id, row as never);
          }
        }
        drama.writeDramaReflections([...merged.values()], scope);
        await drama.flushDramaReflectionWrites(scope);
        applied.push(id);
        break;
      }
      case 'encrypted-toolbox': {
        if (!Array.isArray(value))
          fail('The toolbox data in the backup is malformed.');
        // Written back through the encrypted store, never raw JSON.
        const { saveToolbox, flushToolboxWrites } = await import('./toolbox');
        saveToolbox(value as never, scope);
        await flushToolboxWrites(scope);
        applied.push(id);
        break;
      }
      case 'encrypted-learning-progress': {
        if (!isRecord(value))
          fail('The learning progress in the backup is malformed.');
        // Merge per-document progress; newer updatedAt wins per doc.
        // Written back through the encrypted store, never raw JSON.
        const learning = await import('./learningProgress');
        const existing = await learning.loadLearningProgressAsync(scope);
        const imported = learning.parseLearningProgress(value);
        const docs = { ...existing.docs };
        for (const [docId, doc] of Object.entries(imported.docs)) {
          const cur = docs[docId];
          if (!cur || doc.updatedAt >= cur.updatedAt) docs[docId] = doc;
        }
        learning.saveLearningProgress(
          { ...existing, fontScale: imported.fontScale, docs },
          scope,
        );
        await learning.flushLearningProgressWrites(scope);
        applied.push(id);
        break;
      }
      case 'encrypted-faith-choice':
      case 'boolean': {
        // Applied in the tail below (faith choice + legacy boolean
        // together, whichever the old backup carried).
        if (id === 'faithChoice' || id === 'islamicComfortOptIn') break;
        writeRaw(
          store.key(scope),
          String(value === true || value === 'true' || value === 1),
        );
        applied.push(id);
        break;
      }
      case 'json': {
        if (id === 'calmSkillsPath' && isRecord(value)) {
          // Union-merge completed days so backup imports never drop progress.
          const raw = readRaw(store.key(scope));
          let existing: Record<string, unknown> = {};
          try {
            const parsed: unknown = raw ? JSON.parse(raw) : {};
            if (isRecord(parsed)) existing = parsed;
          } catch {
            /* start fresh */
          }
          const completedDays: Record<string, unknown> = {
            ...(isRecord(existing.completedDays) ? existing.completedDays : {}),
          };
          const incomingCompleted = isRecord(value.completedDays)
            ? value.completedDays
            : {};
          const existingUpdatedAt =
            typeof existing.updatedAt === 'number' ? existing.updatedAt : 0;
          const incomingUpdatedAt =
            typeof value.updatedAt === 'number' ? value.updatedAt : 0;
          for (const [k, entry] of Object.entries(incomingCompleted)) {
            const cur = completedDays[k];
            if (!cur || incomingUpdatedAt >= existingUpdatedAt) {
              completedDays[k] = entry;
            }
          }
          const reflections: Record<string, unknown> = {
            ...(isRecord(existing.reflections) ? existing.reflections : {}),
            ...(isRecord(value.reflections) ? value.reflections : {}),
          };
          writeRaw(
            store.key(scope),
            JSON.stringify({
              v: 1,
              completedDays,
              reflections,
              updatedAt: Math.max(existingUpdatedAt, incomingUpdatedAt),
              lastOpenedDay: value.lastOpenedDay ?? existing.lastOpenedDay ?? null,
            }),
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
  // Pre-unification adaptive helped counts from an older backup:
  // max-merge into the canonical store's legacyCounts (never
  // fabricated entries, never the plain-JSON key again).
  if ('adaptiveFeedback' in local) {
    const coping = await import('./copingFeedback');
    const { mergeLegacyCounts, sanitizeLegacyCounts } =
      await import('./copingEffectiveness');
    const existing = await coping.readCopingFeedbackStateAsync(scope);
    coping.writeCopingFeedbackState(
      {
        version: 2,
        entries: existing.entries,
        legacyCounts: mergeLegacyCounts(
          existing.legacyCounts,
          sanitizeLegacyCounts(local.adaptiveFeedback),
        ),
      },
      scope,
    );
    await coping.flushCopingFeedbackWrites(scope);
    if (!applied.includes('copingFeedback')) applied.push('copingFeedback');
  }
  // Restore the #350 faith choice from an old plain backup,
  // whichever of the two fields it carried (the choice itself, or
  // only the legacy Islamic opt-in boolean). It lands in the
  // encrypted store (#512); the plain legacy boolean is removed,
  // never rewritten. New exports omit both fields entirely.
  if ('faithChoice' in local && typeof local.faithChoice === 'string') {
    const { writeFaithChoice, flushFaithChoiceWrites } =
      await import('./faithChoice');
    writeFaithChoice(local.faithChoice as never, scope);
    await flushFaithChoiceWrites(scope);
    if (!applied.includes('faithChoice')) applied.push('faithChoice');
  } else if ('islamicComfortOptIn' in local) {
    const { writeFaithChoice, flushFaithChoiceWrites } =
      await import('./faithChoice');
    writeFaithChoice(local.islamicComfortOptIn === true ? 'islam' : null, scope);
    await flushFaithChoiceWrites(scope);
    if (!applied.includes('faithChoice')) applied.push('faithChoice');
  }
  try {
    window.dispatchEvent(new Event('psw-contacts-changed'));
    window.dispatchEvent(new Event('psw-support-messages-changed'));
    window.dispatchEvent(new Event('psw-checkin-reminder-changed'));
    window.dispatchEvent(new Event('psw-emergency-contacts-changed'));
    window.dispatchEvent(new Event('psw-learning-progress-changed'));
    window.dispatchEvent(new Event('psw-faith-choice-changed'));
    window.dispatchEvent(new Event('psw-companion-choice-changed'));
    window.dispatchEvent(new Event('psw-coping-feedback-changed'));
    window.dispatchEvent(new Event('psw-toolbox-changed'));
    window.dispatchEvent(new Event(DATA_SCOPE_CHANGED_EVENT));
  } catch {
    /* non-DOM */
  }
  return applied;
}
