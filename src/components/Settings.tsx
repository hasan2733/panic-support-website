/**
 * Settings: Appearance, AI chat provider & key/presets, Safety plan,
 * Trusted relatives/friends contacts, data export, delete-all, and sign out.
 */
import { clearLocalFeatureData } from '../lib/checkin';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  ACCENTS,
  THEMES,
  useAppearance,
  type Accent,
  type Theme,
} from '../context/AppearanceContext';
import { useLanguage, type StringKey } from '../i18n/LanguageContext';
import {
  exportUserData,
  exportUserDataV2,
  getUserDoc,
  importUserDataV2,
  setUserDoc,
  wipeUserData,
} from '../lib/db';
// validateImportData() returns only the Firestore collections, dropping
// the v2 envelope's local section and exportedAt — validateBackup()
// keeps the whole shape, and the raw parsed file is what
// importUserDataV2() restores from.
import {
  DATA_SCOPE_CHANGED_EVENT,
  clearLocalData,
  scopedKey,
} from '../lib/dataStores';
import { readBackupFile } from '../lib/shareImport';
import type { PlanDoc, SupportMessageTemplate, TrustedContact } from '../types';
import {
  SETTINGS_CHANGED_EVENT,
  clearStoredModel,
  clearSyncedSettings,
  getStoredKey,
  getStoredModel,
  getSyncPref,
  notifySettingsChanged,
  pushSyncedSettings,
  setStoredKey,
  setStoredModel,
  setSyncPref,
  useSyncedSettings,
} from '../hooks/useSyncedSettings';
import {
  OPENROUTER_FREE_PRESETS,
  getChatProvider,
  setChatProvider,
  type ChatProvider,
} from '../lib/chatProvider';
import {
  loadTrustedContacts,
  saveTrustedContacts,
} from '../lib/trustedContacts';
import {
  DEFAULT_SUPPORT_MESSAGES,
  loadCustomSupportMessages,
  saveCustomSupportMessages,
  supportMessageLabel,
  supportMessageText,
} from '../lib/supportMessages';
import { IconCheck } from './icons';
import {
  readAmbientBreathing,
  readBreathingAnnounce,
  readGentleVibration,
  readVoiceNavEnabled,
  setAmbientBreathing,
  setBreathingAnnounce,
  setGentleVibration,
  setVoiceNavEnabled,
} from '../lib/comfortPrefs';
import IslamicComfortSettings from './IslamicComfortSettings';
import LanguageSettings from './LanguageSettings';
import { requestOnboardingReplay } from '../lib/onboarding';
import { DataSaverSettings } from './DataSaver';
import PinLockSettings from './PinLockSettings';
import PrivacyCenter from './PrivacyCenter';
import AccessibilitySettings from './AccessibilitySettings';
import LocalInsights from './LocalInsights';
import EmergencyContacts from './EmergencyContacts';
const ClinicianSharePanel = lazy(() => import('./ClinicianSharePanel'));
const E2eeSettings = lazy(() => import('./E2eeSettings'));
const SecureExportCard = lazy(() => import('./SecureExportCard'));
import ShareCards from './ShareCards';
import StorageHealthCard from './StorageHealthCard';
import {
  DEFAULT_REMINDER,
  REMINDER_CHANGED_EVENT,
  isValidReminderTime,
  readCheckInReminder,
  reminderStorageKey,
  saveCheckInReminder,
  type CheckInReminderSettings,
} from '../hooks/useCheckInReminder';
import {
  buildReminderNotification,
  deviceTimeZone,
  inQuietHours,
  nextCheckInFire,
} from '../lib/reminderSettings';
import {
  SUGGESTED_COPING_STEP_ITEMS,
  buildSafetyPlanPrintHtml,
  buildSafetyPlanText,
  copyTextToClipboard,
  formatPlanLines,
  formatPlanSteps,
  isSafetyPlanEmpty,
  loadGuestSafetyPlan,
  saveGuestSafetyPlan,
  parsePlanLines,
  parsePlanSteps,
  type SafetyPlanFields,
} from '../lib/safetyPlan';
import {
  Card,
  Chip,
  Field,
  GhostButton,
  PageHeader,
  PrimaryButton,
  Screen,
  Switch,
} from './ui';

// Key/model storage lives in hooks/useSyncedSettings (single source
// of truth); never write those localStorage keys directly here.
const emergencyContactsStorageKey = (uid: string | null) =>
  `psw_emergency_contacts_${uid ?? 'guest'}`;

/** Accent families (#199 + calm teal/lavender): swatch dot previews
    the family colour; picking applies at once via html[data-accent]. */
const ACCENT_SWATCH: Record<Accent, { dot: string; label: [string, string] }> = {
  sage: { dot: '#3f7659', label: ['Sage — calm green', 'সেজ — শান্ত সবুজ'] },
  teal: { dot: '#25736b', label: ['Teal — cool clarity', 'টিল — শীতল স্বচ্ছতা'] },
  ocean: { dot: '#466d86', label: ['Ocean — deep blue', 'ওশান — গভীর নীল'] },
  lavender: { dot: '#68519c', label: ['Lavender — soft violet', 'ল্যাভেন্ডার — মৃদু বেগুনি'] },
  clay: { dot: '#846337', label: ['Clay — warm earth', 'ক্লে — উষ্ণ মাটির রঙ'] },
};

const THEME_SWATCH: Record<
  Theme,
  { bg: string; card: string; accent: string; dark?: boolean; labelKey: StringKey }
> = {
  day: { bg: '#f7f8f4', card: '#fbfdfb', accent: '#3f7659', labelKey: 'theme.day' },
  sage: { bg: '#f2f6ee', card: '#f8fbf5', accent: '#4a7a41', labelKey: 'theme.sage' },
  ocean: { bg: '#eef5f5', card: '#f8fcfc', accent: '#257a72', labelKey: 'theme.ocean' },
  harbor: { bg: '#edf3f5', card: '#f7fbfc', accent: '#316e80', labelKey: 'theme.harbor' },
  sand: { bg: '#f6f1ea', card: '#fbf8f3', accent: '#7e5b3a', labelKey: 'theme.sand' },
  lavender: { bg: '#f4f1f9', card: '#faf8fd', accent: '#6f5aa3', labelKey: 'theme.lavender' },
  rose: { bg: '#faf2f1', card: '#fff9f8', accent: '#a05260', labelKey: 'theme.rose' },
  read: { bg: '#f4efe2', card: '#faf6eb', accent: '#526a46', labelKey: 'theme.read' },
  night: { bg: '#101713', card: '#1b2920', accent: '#8bc39e', dark: true, labelKey: 'theme.night' },
  moss: { bg: '#111a16', card: '#1b2a23', accent: '#87c0a8', dark: true, labelKey: 'theme.moss' },
  midnight: { bg: '#0c1424', card: '#15263f', accent: '#7fb0dd', dark: true, labelKey: 'theme.midnight' },
  dusk: { bg: '#17131e', card: '#241d2f', accent: '#b29ad8', dark: true, labelKey: 'theme.dusk' },
};

/** Friendly names for on-device stores an export can fail to read (PR #372). */
const LOCAL_STORE_LABELS: Record<string, [string, string]> = {
  dailyCheckinsLocal: ['daily check-ins', 'দৈনিক চেক-ইন'],
  dramaReflections: ['Drama reflections', 'ড্রামা প্রতিফলন'],
  dramaRecent: ['recent Drama items', 'সাম্প্রতিক ড্রামা আইটেম'],
  journalDraft: ['journal draft', 'জার্নালের খসড়া'],
  guestSafetyPlan: ['safety plan', 'নিরাপত্তা পরিকল্পনা'],
  trustedContactsLocal: ['trusted contacts', 'বিশ্বস্ত যোগাযোগ'],
  supportMessagesLocal: ['saved support messages', 'সংরক্ষিত সহায়তার বার্তা'],
  emergencyContacts: ['emergency contacts', 'জরুরি যোগাযোগ'],
  learningProgress: ['learning progress', 'শেখার অগ্রগতি'],
  checkinReminder: ['check-in reminder', 'চেক-ইন রিমাইন্ডার'],
  routineItems: ['routine items', 'রুটিন তালিকা'],
  routineLog: ['routine log', 'রুটিন লগ'],
  copingFeedback: ['coping ratings', 'কোপিং রেটিং'],
  toolFeedback: ['tool feedback', 'টুল মতামত'],
  toolbox: ['toolbox', 'টুলবক্স'],
  faithChoice: ['faith choice', 'বিশ্বাসের পছন্দ'],
  companionChoice: ['companion choice', 'সঙ্গীর পছন্দ'],
  companionPrefs: ['companion settings', 'সঙ্গীর সেটিংস'],
  ambientBreathing: ['ambient breathing setting', 'পরিবেশগত শ্বাস সেটিং'],
  gentleVibration: ['gentle vibration setting', 'হালকা কম্পন সেটিং'],
  breathingAnnounce: ['announce breathing phases setting', 'শ্বাসের ধাপ ঘোষণার সেটিং'],
  backupTooLargeToRestore: [
    'a backup this large cannot be restored by the app yet — please keep this file safe and contact support before deleting anything',
    'এত বড় ব্যাকআপ অ্যাপ এখনো ফিরিয়ে আনতে পারে না — ফাইলটি নিরাপদে রাখুন এবং কিছু মোছার আগে সহায়তায় যোগাযোগ করুন',
  ],
};

interface ImportPreviewState {
  /** Raw parsed backup file, handed unchanged to importUserDataV2. */
  data: unknown;
  counts: Record<string, number>;
  localStores: string[];
}

function SettingsSectionHeading({ id, title }: { id: string; title: string }) {
  return (
    <div id={id} className="scroll-mt-24 px-1 pt-2 first:pt-0">
      <h2 className="font-display text-xl font-medium leading-snug text-mist-50">
        {title}
      </h2>
    </div>
  );
}

type CompanionChoice = 'joya' | 'joy';

/**
 * AI companion (Joya/Joy) settings row. The choice and prefs live
 * only in this device's localStorage, scoped per account exactly
 * like the faith choice (lib/faithChoice.ts precedent): never
 * synced, never sent to an AI provider, nothing pre-selected.
 * Registered in lib/dataStores.ts, so export/delete-all/logout
 * cover them. Rendered only when App passes onOpenCompanion
 * (feature flag on); the companion code itself is never imported
 * here — opening it is a callback, choosing is plain storage.
 */
function CompanionSettingsCard({
  uid,
  onOpenCompanion,
}: {
  uid: string | null;
  onOpenCompanion: () => void;
}) {
  const { tr } = useLanguage();
  const choiceKey = scopedKey('psw_companion_choice', uid);
  const prefsKey = scopedKey('psw_companion_prefs', uid);
  const readChoice = useCallback((): CompanionChoice | null => {
    try {
      const stored = localStorage.getItem(choiceKey);
      return stored === 'joya' || stored === 'joy' ? stored : null;
    } catch {
      return null;
    }
  }, [choiceKey]);
  const readLowData = useCallback((): boolean => {
    try {
      const raw = localStorage.getItem(prefsKey);
      if (!raw) return false;
      const parsed: unknown = JSON.parse(raw);
      return (
        typeof parsed === 'object' &&
        parsed !== null &&
        (parsed as { lowData?: unknown }).lowData === true
      );
    } catch {
      return false;
    }
  }, [prefsKey]);
  const [choice, setChoice] = useState<CompanionChoice | null>(readChoice);
  const [lowData, setLowData] = useState<boolean>(readLowData);

  // Stay in step if the choice changes on the companion screen, an
  // import/wipe clears it, or the account scope switches.
  useEffect(() => {
    const sync = () => {
      setChoice(readChoice());
      setLowData(readLowData());
    };
    sync();
    window.addEventListener('psw-companion-choice-changed', sync);
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, sync);
    return () => {
      window.removeEventListener('psw-companion-choice-changed', sync);
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, sync);
    };
  }, [readChoice, readLowData]);

  const writeChoice = (next: CompanionChoice | null) => {
    setChoice(next);
    try {
      if (next === null) localStorage.removeItem(choiceKey);
      else localStorage.setItem(choiceKey, next);
    } catch {
      /* storage unavailable: choice applies to this visit only */
    }
    try {
      window.dispatchEvent(new Event('psw-companion-choice-changed'));
    } catch {
      /* non-DOM environment */
    }
  };

  const writeLowData = (next: boolean) => {
    setLowData(next);
    try {
      const raw = localStorage.getItem(prefsKey);
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      const prefs =
        typeof parsed === 'object' && parsed !== null
          ? { ...(parsed as Record<string, unknown>) }
          : {};
      prefs.lowData = next;
      localStorage.setItem(prefsKey, JSON.stringify(prefs));
    } catch {
      /* storage unavailable: pref applies to this visit only */
    }
  };

  const choiceLabel =
    choice === 'joya'
      ? tr('Joya', 'জয়া')
      : choice === 'joy'
        ? tr('Joy', 'জয়')
        : tr('Not chosen yet', 'এখনো বেছে নেওয়া হয়নি');

  return (
    <Card>
      <h3 className="mb-1 font-display text-lg text-mist-50">
        {tr('Try the AI companion (beta)', 'এআই সঙ্গী ব্যবহার করে দেখুন (বেটা)')}
      </h3>
      <p className="mb-3 text-xs leading-relaxed text-mist-400">
        {tr(
          'A calm voice companion, not a counsellor or emergency service. Your companion choice stays on this device and is not synced to your account or named to the AI service. Avatar and voice files load only when you open the companion, so they use no data before that.',
          'একটি শান্ত ভয়েস সঙ্গী, পরামর্শদাতা বা জরুরি সেবা নয়। আপনার পছন্দ শুধু এই ডিভাইসেই থাকে — কখনো সিঙ্ক বা শেয়ার হয় না। অ্যাভাটার ও ভয়েস ফাইল শুধু সঙ্গী খুললেই লোড হয়, তার আগে কোনো ডেটা খরচ হয় না।',
        )}
      </p>
      <p className="mb-3 text-sm text-mist-100">
        {tr('Current companion:', 'বর্তমান সঙ্গী:')}{' '}
        <span className="font-semibold text-mist-50">{choiceLabel}</span>
      </p>
      <div
        className="mb-3 flex flex-wrap gap-2"
        role="group"
        aria-label={tr('Choose your companion', 'আপনার সঙ্গী বেছে নিন')}
      >
        {(
          [
            { id: 'joya', label: tr('Joya', 'জয়া') },
            { id: 'joy', label: tr('Joy', 'জয়') },
          ] as const
        ).map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={choice === option.id}
            onClick={() => writeChoice(option.id)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold ${
              choice === option.id
                ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                : 'border-night-600/60 text-mist-300 hover:border-glow-400/40 hover:text-mist-100'
            }`}
          >
            {option.label}
            {choice === option.id && <IconCheck className="h-4 w-4" />}
          </button>
        ))}
        {choice !== null && (
          <GhostButton onClick={() => writeChoice(null)}>
            {tr('Clear choice', 'পছন্দ মুছে ফেলুন')}
          </GhostButton>
        )}
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-mist-100">
          {tr('Low-data mode', 'কম ডেটা মোড')}
          <span className="block text-xs leading-relaxed text-mist-400">
            {tr(
              'Asks the companion to prefer lighter visuals and audio.',
              'সঙ্গীকে হালকা ছবি ও অডিও ব্যবহার করতে বলে।',
            )}
          </span>
        </span>
        <Switch
          checked={lowData}
          onChange={writeLowData}
          label={tr('Low-data mode', 'কম ডেটা মোড')}
        />
      </div>
      <GhostButton onClick={onOpenCompanion}>
        {tr('Meet Joya and Joy', 'জয়া ও জয়ের সঙ্গে পরিচিত হোন')}
      </GhostButton>
    </Card>
  );
}

/**
 * Shoulder-surfing mask for the signed-in email (#322): first letter
 * of the local part plus the domain, e.g. `a***@example.com`. Enough
 * to recognise which account is signed in, not enough to read or
 * copy the address. The full email is not rendered at all while
 * masked, so it is absent from the DOM and from screen-reader output.
 */
function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return email ? `${email[0]}***` : email;
  return `${email[0]}***@${email.slice(at + 1)}`;
}

export default function Settings({
  onSignIn,
  onOpenCompanion,
  onOpenHelp,
}: {
  /** Guest state: where the account card's Sign-in button goes. */
  onSignIn?: () => void;
  /**
   * Navigate to the AI companion (Joya/Joy) screen. Absent = the
   * companion settings card is hidden (feature flag off in App).
   */
  onOpenCompanion?: () => void;
  /** Open the public, guest-safe help centre without leaving Settings state behind. */
  onOpenHelp?: () => void;
} = {}) {
  const { user, logOut, updateNickname, deleteAccount } = useAuth();
  const {
    theme,
    fontSize,
    accent,
    readingSpacing,
    lowStimulation,
    setTheme,
    setFontSize,
    setAccent,
    setReadingSpacing,
    setLowStimulation,
  } = useAppearance();
  const { t, tr, language } = useLanguage();
  const uid = user?.uid ?? null;
  const { enabled: syncedSettings, error: syncError } = useSyncedSettings(uid);

  const [key, setKey] = useState('');
  const [keySaved, setKeySaved] = useState(false);
  const [model, setModel] = useState('');
  const [modelMsg, setModelMsg] = useState('');
  const [sync, setSync] = useState(() => Boolean(uid) && getSyncPref());
  const [syncActionError, setSyncActionError] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  // Account email starts masked (#322); component-local state, so
  // leaving Settings (unmount) or switching account resets it.
  const [emailRevealed, setEmailRevealed] = useState(false);
  useEffect(() => {
    setEmailRevealed(false);
  }, [uid]);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError('');
    try {
      await logOut();
    } catch {
      setSigningOut(false);
      setSignOutError(
        tr(
          'Sign-out did not finish. Check your connection and try again.',
          'সাইন আউট শেষ হয়নি। সংযোগ দেখে আবার চেষ্টা করুন।',
        ),
      );
    }
  };
  const modelInputRef = useRef<HTMLInputElement>(null);
  const modelDirtyRef = useRef(false);
  const [ambientBreathing, setAmbientBreathingState] =
    useState<boolean>(readAmbientBreathing);
  const [gentleVibration, setGentleVibrationState] =
    useState<boolean>(readGentleVibration);
  const [breathingAnnounce, setBreathingAnnounceState] =
    useState<boolean>(readBreathingAnnounce);
  const [voiceNav, setVoiceNavState] =
    useState<boolean>(readVoiceNavEnabled);
  const [chatProvider, setChatProviderState] = useState<ChatProvider>(() =>
    getChatProvider(),
  );

  // Nickname editing
  const [nickname, setNickname] = useState(user?.displayName ?? '');
  const [nicknameSaving, setNicknameSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileMsgKind, setProfileMsgKind] = useState<'status' | 'alert'>('status');

  // Structured Trusted Relatives & Friends
  const [trustedList, setTrustedList] = useState<TrustedContact[]>([]);
  const [contactName, setContactName] = useState('');
  const [contactRelation, setContactRelation] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [contactBusy, setContactBusy] = useState(false);
  const [contactsStatus, setContactsStatus] = useState('');
  const [contactsError, setContactsError] = useState('');
  // Which contact field contactsError belongs to ('phone-or-email' marks
  // both), so it is announced with the field via aria-invalid +
  // aria-describedby; null for save/remove failures (plain alert).
  const [contactsErrorField, setContactsErrorField] = useState<
    'name' | 'phone-or-email' | 'email' | null
  >(null);

  // Reusable custom support messages for trusted circle outreach
  const [customMessages, setCustomMessages] = useState<SupportMessageTemplate[]>([]);
  const [msgLabel, setMsgLabel] = useState('');
  const [msgText, setMsgText] = useState('');
  const [msgBusy, setMsgBusy] = useState(false);
  const [msgFeedback, setMsgFeedback] = useState('');
  const [msgError, setMsgError] = useState('');

  // Safety plan
  const [steps, setSteps] = useState(() => (uid ? '' : loadGuestSafetyPlan().steps));
  const [contacts, setContacts] = useState(() => (uid ? '' : loadGuestSafetyPlan().contacts));
  const [emergency, setEmergency] = useState(() => (uid ? '' : loadGuestSafetyPlan().emergency));
  const [newStepText, setNewStepText] = useState('');
  const [editingStepIdx, setEditingStepIdx] = useState<number | null>(null);
  const [editingStepText, setEditingStepText] = useState('');
  const [newEmergencyText, setNewEmergencyText] = useState('');
  const [editingEmergencyIdx, setEditingEmergencyIdx] = useState<number | null>(null);
  const [editingEmergencyText, setEditingEmergencyText] = useState('');
  const [showBackupNotes, setShowBackupNotes] = useState(false);
  const [confirmClearPlan, setConfirmClearPlan] = useState(false);
  const [planMsg, setPlanMsg] = useState('');
  // Persistent last-saved time (#315): set after a successful save and
  // from the cloud doc's updatedAt on load, so it outlives the 3s
  // transient planMsg. Guest saves are session-only (no extra stored
  // timestamp beside the encrypted plan).
  const [planLastSavedAt, setPlanLastSavedAt] = useState<number | null>(null);
  // Safety-plan load guard (same pattern as the coping card in
  // PanicMode): editing stays paused until the saved plan has loaded
  // successfully, so a failed/malformed load can never overwrite the
  // cloud plan with a blank one. Signed-out has no cloud plan to lose.
  const [planLoaded, setPlanLoaded] = useState(() => !uid);
  const [planLoadFailed, setPlanLoadFailed] = useState(false);

  const [exportMsg, setExportMsg] = useState('');
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState('');
  const [wipeBusy, setWipeBusy] = useState(false);
  const [wipeError, setWipeError] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [importPreview, setImportPreview] =
    useState<ImportPreviewState | null>(null);
  // Deleted-after-backup items an import skipped. They are restored
  // only if the user explicitly asks — never silently resurrected.
  const [pendingResurrect, setPendingResurrect] = useState<{
    data: unknown;
    skippedDeleted: number;
  } | null>(null);
  const [importMsg, setImportMsg] = useState('');
  const [deleteWord, setDeleteWord] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [wipeWord, setWipeWord] = useState('');
  const [reminder, setReminder] = useState<CheckInReminderSettings>(() =>
    readCheckInReminder(),
  );
  const [reminderMsg, setReminderMsg] = useState('');
  const [reminderMsgKind, setReminderMsgKind] = useState<'status' | 'alert'>('status');

  // Latest uid for async completions: a save/load started under
  // account A must not write its result into account B's screen.
  const uidRef = useRef(uid);
  // Latest tr for loadSafetyPlan, whose identity must stay stable:
  // depending on tr would reload (and overwrite unsaved edits to)
  // the safety plan whenever the language switches on this screen.
  const trRef = useRef(tr);
  useEffect(() => {
    trRef.current = tr;
  }, [tr]);
  // Bumped on every local contacts/messages mutation so a slow
  // initial load cannot overwrite a just-saved list with stale data.
  const contactsVersionRef = useRef(0);
  const messagesVersionRef = useRef(0);
  useEffect(() => {
    uidRef.current = uid;
  }, [uid]);

  // Cross-account reset: when the signed-in account changes (shared
  // device, multi-tab sign-in), drop the previous account's safety
  // plan, trusted contacts and support messages — including form
  // drafts and editing ids — before anything for the new account
  // renders, so nothing of A's can be shown or saved into B.
  const [stateUid, setStateUid] = useState(uid);
  if (uid !== stateUid) {
    setStateUid(uid);
    setNickname(user?.displayName ?? '');
    // AI-chat + reminder state is account-scoped too: a typed API-key
    // draft, provider/model choice or reminder time from account A
    // must never be shown to — or saved into — account B. (Auth
    // activates B's data scope before this render, so the re-reads
    // below already see B's stored values.)
    setKey('');
    setKeySaved(getStoredKey().length > 0);
    setModel(getStoredModel());
    setModelMsg('');
    setSync(getSyncPref());
    setSyncActionError('');
    setSyncBusy(false);
    setChatProviderState(getChatProvider());
    setReminder(readCheckInReminder());
    setReminderMsg('');
    setProfileMsg('');
    setExportMsg('');
    setExportError('');
    setTrustedList([]);
    setContactName('');
    setContactRelation('');
    setContactPhone('');
    setContactEmail('');
    setContactMessage('');
    setEditingContactId(null);
    setContactBusy(false);
    setContactsStatus('');
    setContactsError('');
    setCustomMessages([]);
    setMsgLabel('');
    setMsgText('');
    setMsgBusy(false);
    setMsgFeedback('');
    setMsgError('');
    setSteps('');
    setContacts('');
    setEmergency('');
    setNewStepText('');
    setEditingStepIdx(null);
    setEditingStepText('');
    setNewEmergencyText('');
    setEditingEmergencyIdx(null);
    setEditingEmergencyText('');
    setShowBackupNotes(false);
    setConfirmClearPlan(false);
    setPlanMsg('');
    setPlanLastSavedAt(null);
    setPlanError('');
    setPlanBusy(false);
    setPlanLoaded(!uid);
    setPlanLoadFailed(false);
    setImportPreview(null);
    setPendingResurrect(null);
    setImportMsg('');
    setDeleteWord('');
    setDeletePassword('');
    setDeleteBusy(false);
    setDeleteError('');
    setConfirmWipe(false);
    setWipeWord('');
    setWipeBusy(false);
    setWipeError('');
    setExportBusy(false);
  }

  const planEditingPaused = Boolean(uid) && !planLoaded;

  const planLoadSeqRef = useRef(0);
  const loadSafetyPlan = useCallback(async (forUid: string) => {
    const seq = ++planLoadSeqRef.current;
    const stale = () =>
      uidRef.current !== forUid || planLoadSeqRef.current !== seq;
    try {
      const p = await getUserDoc<PlanDoc>(forUid, 'plans', 'safety-plan');
      if (stale()) return;
      if (!p) {
        // No saved plan yet: a blank plan is the real state.
        setSteps('');
        setContacts('');
        setEmergency('');
        setShowBackupNotes(false);
        setPlanLastSavedAt(null);
        setPlanLoadFailed(false);
        setPlanLoaded(true);
        return;
      }
      const parsed: unknown = JSON.parse(p.body);
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed) ||
        ['steps', 'contacts', 'emergency'].some((field) => {
          const value = (parsed as Record<string, unknown>)[field];
          return value !== undefined && typeof value !== 'string';
        })
      ) {
        throw new Error('Malformed safety plan');
      }
      const plan = parsed as SafetyPlanFields;
      setSteps(plan.steps ?? '');
      setContacts(plan.contacts ?? '');
      setEmergency(plan.emergency ?? '');
      setShowBackupNotes(Boolean(plan.contacts?.trim()));
      setPlanLastSavedAt(
        typeof p.updatedAt === 'number' && p.updatedAt > 0 ? p.updatedAt : null,
      );
      setPlanError('');
      setPlanLoadFailed(false);
      setPlanLoaded(true);
    } catch {
      if (stale()) return;
      // Failed or malformed load: keep editing paused (planLoaded
      // stays false) so the saved cloud plan is not overwritten.
      setPlanLoaded(false);
      setPlanLoadFailed(true);
      setPlanError(
        trRef.current(
          'Your saved safety plan could not be loaded. Editing is paused so it is not overwritten — check your connection and try again.',
          'আপনার সংরক্ষিত নিরাপত্তা পরিকল্পনা লোড করা যায়নি। যাতে আগেরটির ওপর নতুন করে লেখা না হয়, সম্পাদনা থামিয়ে রাখা হয়েছে — সংযোগ দেখে আবার চেষ্টা করুন।',
        ),
      );
    }
  }, []);

  useEffect(() => {
    setKeySaved(getStoredKey().length > 0);
    setModel(getStoredModel());
    let active = true;
    // loadTrustedContacts writes the local cache, which dispatches
    // 'psw-contacts-changed' — without an in-flight guard that event
    // reloads, writes, dispatches again, and loops forever.
    let contactsLoadInFlight = false;
    const reloadTrustedContacts = () => {
      if (contactsLoadInFlight) return;
      contactsLoadInFlight = true;
      const version = contactsVersionRef.current;
      void loadTrustedContacts(uid)
        .then((list) => {
          if (active && contactsVersionRef.current === version) {
            setTrustedList(list);
          }
        })
        .finally(() => {
          contactsLoadInFlight = false;
        });
    };
    reloadTrustedContacts();
    const messagesVersion = messagesVersionRef.current;
    void loadCustomSupportMessages(uid).then((list) => {
      if (active && messagesVersionRef.current === messagesVersion) {
        setCustomMessages(list);
      }
    });
    const onContactsChanged = reloadTrustedContacts;
    window.addEventListener('psw-contacts-changed', onContactsChanged);
    if (uid) void loadSafetyPlan(uid);
    return () => {
      active = false;
      window.removeEventListener('psw-contacts-changed', onContactsChanged);
    };
  }, [uid, loadSafetyPlan]);

  useEffect(() => {
    setNickname(user?.displayName ?? '');
  }, [user?.displayName]);

  useEffect(() => {
    setSync(syncedSettings);
    setKeySaved(getStoredKey().length > 0);
    setModel(getStoredModel());
  }, [syncedSettings]);

  // Key/model/provider/sync can change outside this screen (AI chat,
  // another tab, a key synced from another device, account switch):
  // re-read the single stored source so this screen never shows —
  // or overwrites with — a stale copy. An unsaved model draft being
  // typed is left alone.
  useEffect(() => {
    const refreshAiSettings = () => {
      setKeySaved(getStoredKey().length > 0);
      setChatProviderState(getChatProvider());
      setSync(Boolean(uid) && getSyncPref());
      if (
        !modelDirtyRef.current &&
        document.activeElement !== modelInputRef.current
      ) {
        setModel(getStoredModel());
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key.startsWith('psw_openrouter_') ||
        event.key.startsWith('psw_chat_provider') ||
        event.key.startsWith('psw_sync_key')
      ) {
        refreshAiSettings();
      }
    };
    window.addEventListener(SETTINGS_CHANGED_EVENT, refreshAiSettings);
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, refreshAiSettings);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SETTINGS_CHANGED_EVENT, refreshAiSettings);
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, refreshAiSettings);
      window.removeEventListener('storage', onStorage);
    };
  }, [uid]);

  useEffect(() => {
    const syncReminder = () => setReminder(readCheckInReminder());
    const onStorage = (e: StorageEvent) => {
      // Signed-in reminders live under the account-scoped key; the
      // unscoped key alone missed every cross-tab change.
      if (
        e.key === null ||
        e.key === reminderStorageKey() ||
        e.key.startsWith('psw_checkin_reminder')
      ) {
        syncReminder();
      }
    };
    syncReminder();
    window.addEventListener('storage', onStorage);
    window.addEventListener(REMINDER_CHANGED_EVENT, syncReminder);
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, syncReminder);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(REMINDER_CHANGED_EVENT, syncReminder);
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, syncReminder);
    };
  }, [uid]);

  const toggleReminder = async (on: boolean) => {
    setReminderMsg('');
    if (!on) {
      saveCheckInReminder({ ...readCheckInReminder(), enabled: false });
      return;
    }
    if (!('Notification' in window)) {
      setReminderMsgKind('alert');
      setReminderMsg(tr('Notifications are not supported in this browser.', 'এই ব্রাউজারে নোটিফিকেশন সমর্থিত নয়।'));
      return;
    }
    let permission = Notification.permission;
    if (permission === 'default') permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setReminderMsgKind('alert');
      setReminderMsg(tr('Notification permission was not granted, so the reminder stays off.', 'নোটিফিকেশনের অনুমতি দেওয়া হয়নি, তাই রিমাইন্ডার বন্ধই থাকবে।'));
      return;
    }
    // Re-read after the permission prompt: the time may have been
    // changed (here or in another tab) while it was open.
    const fresh = readCheckInReminder();
    const time = isValidReminderTime(fresh.time)
      ? fresh.time
      : DEFAULT_REMINDER.time;
    saveCheckInReminder({ ...fresh, enabled: true, time });
    setReminderMsgKind('status');
    setReminderMsg(tr('Calm check-in reminder is on. It fires from an open tab and can arrive a little late. Missing one does nothing — no streak, no guilt.', 'শান্ত চেক-ইন রিমাইন্ডার চালু হয়েছে। এটি খোলা ট্যাব থেকে আসে এবং কিছুটা দেরি হতে পারে। একটি মিস হলে কিছুই হয় না — কোনো স্ট্রিক বা অপরাধবোধ নয়।'));
  };

  const changeReminderTime = (time: string) => {
    setReminder((prev) => ({ ...prev, time }));
    if (!isValidReminderTime(time)) return;
    // Base on the stored value, not possibly-stale state, so changing
    // the time can never flip enabled back on/off by accident.
    saveCheckInReminder({ ...readCheckInReminder(), time });
  };

  const updateReminder = (patch: Partial<CheckInReminderSettings>) => {
    saveCheckInReminder({ ...readCheckInReminder(), ...patch });
    setReminder(readCheckInReminder());
  };

  const saveKey = async () => {
    const trimmed = key.trim();
    if (!trimmed) return;
    await setStoredKey(trimmed); // encrypts at rest + broadcasts
    setKey('');
    setKeySaved(true);
    setSyncActionError('');
    if (sync) {
      try {
        await pushSyncedSettings(uid, trimmed, getStoredModel());
      } catch (error) {
        setSyncActionError(
          tr(
            `Key saved on this device, but could not sync: ${
              error instanceof Error ? error.message : 'Unknown error.'
            }`,
            `কী এই ডিভাইসে সংরক্ষিত হয়েছে, কিন্তু সিঙ্ক করা যায়নি: ${
              error instanceof Error ? error.message : 'অজানা ত্রুটি।'
            }`,
          ),
        );
      }
    }
  };

  const clearKey = async () => {
    setSyncActionError('');
    if (sync) {
      try {
        await clearSyncedSettings(uid);
        setSync(false);
        setSyncPref(false);
      } catch (error) {
        setSyncActionError(
          tr(
            `Could not remove the synced key: ${
              error instanceof Error ? error.message : 'Unknown error.'
            }`,
            `সিঙ্ক করা কী সরানো যায়নি: ${
              error instanceof Error ? error.message : 'অজানা ত্রুটি।'
            }`,
          ),
        );
        return;
      }
    }
    await setStoredKey('');
    setKeySaved(false);
  };

  const saveModel = async (overrideModel?: string) => {
    const value = (overrideModel ?? model).trim() || getStoredModel();
    modelDirtyRef.current = false;
    setModel(value);
    setStoredModel(value); // writes + broadcasts to AI chat etc.
    setSyncActionError('');
    setModelMsg(tr('Model saved.', 'মডেল সংরক্ষিত হয়েছে।'));
    window.setTimeout(() => setModelMsg(''), 2500);
    if (sync) {
      try {
        await pushSyncedSettings(uid, getStoredKey(), value);
      } catch (error) {
        setSyncActionError(
          tr(
            `Model saved on this device, but could not sync: ${
              error instanceof Error ? error.message : 'Unknown error.'
            }`,
            `মডেল এই ডিভাইসে সংরক্ষিত হয়েছে, কিন্তু সিঙ্ক করা যায়নি: ${
              error instanceof Error ? error.message : 'অজানা ত্রুটি।'
            }`,
          ),
        );
      }
    }
  };

  const toggleSync = async (on: boolean) => {
    if (!uid || syncBusy) return;
    setSyncActionError('');
    setSyncBusy(true);
    try {
      if (on) {
        // Push FIRST, flip the pref only on success: the old order
        // let a no-doc snapshot switch sync back off mid-enable
        // (and the push then silently no-opped on the pref guard).
        await pushSyncedSettings(uid, getStoredKey(), getStoredModel(), {
          force: true,
        });
        setSyncPref(true);
        setSync(true);
      } else {
        await clearSyncedSettings(uid);
        setSyncPref(false);
        setSync(false);
      }
    } catch (error) {
      setSyncActionError(
        tr(
          `Could not ${on ? 'enable' : 'disable'} account sync: ${
            error instanceof Error ? error.message : 'Unknown error.'
          }`,
          `অ্যাকাউন্ট সিঙ্ক ${on ? 'চালু' : 'বন্ধ'} করা যায়নি: ${
            error instanceof Error ? error.message : 'অজানা ত্রুটি।'
          }`,
        ),
      );
    } finally {
      setSyncBusy(false);
    }
  };

  const saveNickname = async () => {
    if (!uid || !nickname.trim()) return;
    setNicknameSaving(true);
    try {
      await updateNickname(nickname.trim());
      setNicknameSaving(false);
      setProfileMsgKind('status');
      setProfileMsg(tr('Name saved.', 'নাম সংরক্ষিত হয়েছে।'));
      window.setTimeout(() => setProfileMsg(''), 3000);
    } catch (error) {
      setNicknameSaving(false);
      setProfileMsgKind('alert');
      setProfileMsg(
        tr(
          `Failed to save nickname: ${
            error instanceof Error ? error.message : 'Unknown error.'
          }`,
          `নাম সংরক্ষণ করা যায়নি: ${
            error instanceof Error ? error.message : 'অজানা ত্রুটি।'
          }`,
        ),
      );
    }
  };

  const failContactField = (
    field: 'name' | 'phone-or-email' | 'email',
    message: string,
  ) => {
    setContactsError(message);
    setContactsErrorField(field);
    document
      .getElementById(
        field === 'name'
          ? 'settings-contact-name'
          : field === 'email'
            ? 'settings-contact-email'
            : 'settings-contact-phone',
      )
      ?.focus();
  };

  const resetContactForm = () => {
    setEditingContactId(null);
    setContactName('');
    setContactRelation('');
    setContactPhone('');
    setContactEmail('');
    setContactMessage('');
    setContactsError('');
    setContactsErrorField(null);
  };

  const startEditContact = (contact: TrustedContact) => {
    setContactsError('');
    setContactsErrorField(null);
    setContactsStatus('');
    setEditingContactId(contact.id);
    setContactName(contact.name);
    setContactRelation(contact.relation ?? '');
    setContactPhone(contact.phone ?? '');
    setContactEmail(contact.email ?? '');
    setContactMessage(contact.message ?? '');
  };

  const saveContactForm = async () => {
    if (contactBusy) return;
    setContactsError('');
    setContactsErrorField(null);
    setContactsStatus('');
    if (!contactName.trim()) {
      failContactField('name', tr('Please enter the person’s name.', 'অনুগ্রহ করে ব্যক্তির নাম লিখুন।'));
      return;
    }
    if (!contactPhone.trim() && !contactEmail.trim()) {
      failContactField('phone-or-email', tr('Please add a phone/WhatsApp number or an email address.', 'অনুগ্রহ করে ফোন/WhatsApp নম্বর বা ইমেইল ঠিকানা যোগ করুন।'));
      return;
    }
    if (
      contactEmail.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())
    ) {
      failContactField('email', tr(`Check this email address: ${contactEmail.trim()}`, `এই ইমেইল ঠিকানাটি দেখে নিন: ${contactEmail.trim()}`));
      return;
    }
    const updatedContact: TrustedContact = {
      id: editingContactId ?? `c-${Date.now()}`,
      name: contactName.trim(),
      ...(contactRelation.trim() ? { relation: contactRelation.trim() } : {}),
      ...(contactPhone.trim() ? { phone: contactPhone.trim() } : {}),
      ...(contactEmail.trim() ? { email: contactEmail.trim() } : {}),
      ...(contactMessage.trim() ? { message: contactMessage.trim() } : {}),
    };
    const isEditing = editingContactId !== null;
    const next = isEditing
      ? trustedList.map((c) => (c.id === editingContactId ? updatedContact : c))
      : [...trustedList, updatedContact];
    const forUid = uid;
    contactsVersionRef.current += 1;
    setContactBusy(true);
    try {
      await saveTrustedContacts(forUid, next);
      if (uidRef.current !== forUid) return;
      setTrustedList(next);
      resetContactForm();
      setContactsStatus(
        isEditing
          ? tr('Contact updated and synced.', 'যোগাযোগ হালনাগাদ ও সিঙ্ক হয়েছে।')
          : tr('Contact added and synced.', 'যোগাযোগ যোগ ও সিঙ্ক হয়েছে।'),
      );
      window.setTimeout(() => setContactsStatus(''), 3000);
    } catch {
      if (uidRef.current === forUid) {
        setContactsError(tr('Could not save contact right now. Please try again.', 'এখন যোগাযোগ সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।'));
      }
    } finally {
      if (uidRef.current === forUid) setContactBusy(false);
    }
  };

  const removeTrustedContact = async (id: string) => {
    setContactsError('');
    setContactsErrorField(null);
    setContactsStatus('');
    try {
      const forUid = uid;
      contactsVersionRef.current += 1;
      const next = trustedList.filter((c) => c.id !== id);
      await saveTrustedContacts(forUid, next);
      if (uidRef.current !== forUid) return;
      setTrustedList(next);
      if (editingContactId === id) resetContactForm();
      setContactsStatus(tr('Contact removed.', 'যোগাযোগ সরানো হয়েছে।'));
      window.setTimeout(() => setContactsStatus(''), 3000);
    } catch {
      if (uidRef.current === uid) {
        setContactsError(tr('Could not remove contact right now.', 'এখন যোগাযোগ সরানো যায়নি।'));
      }
    }
  };

  const addCustomSupportMessage = async () => {
    if (msgBusy) return;
    setMsgError('');
    setMsgFeedback('');
    if (!msgText.trim()) {
      setMsgError(tr('Write a short message to save.', 'সংরক্ষণের জন্য একটি ছোট বার্তা লিখুন।'));
      return;
    }
    const created: SupportMessageTemplate = {
      id: `msg-${Date.now()}`,
      label:
        msgLabel.trim() ||
        tr(
          `Saved message ${customMessages.length + 1}`,
          `সংরক্ষিত বার্তা ${customMessages.length + 1}`,
        ),
      text: msgText.trim(),
    };
    const forUid = uid;
    messagesVersionRef.current += 1;
    setMsgBusy(true);
    try {
      const next = [...customMessages, created];
      await saveCustomSupportMessages(forUid, next);
      if (uidRef.current !== forUid) return;
      setCustomMessages(next);
      setMsgLabel('');
      setMsgText('');
      setMsgFeedback(tr('Message saved for trusted person outreach.', 'বিশ্বস্ত ব্যক্তির সঙ্গে যোগাযোগের জন্য বার্তা সংরক্ষিত হয়েছে।'));
      window.setTimeout(() => setMsgFeedback(''), 3000);
    } catch {
      if (uidRef.current === forUid) {
        setMsgError(tr('Could not save message right now. Please try again.', 'এখন বার্তা সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।'));
      }
    } finally {
      if (uidRef.current === forUid) setMsgBusy(false);
    }
  };

  const removeCustomSupportMessage = async (id: string) => {
    setMsgError('');
    setMsgFeedback('');
    try {
      const forUid = uid;
      messagesVersionRef.current += 1;
      const next = customMessages.filter((item) => item.id !== id);
      await saveCustomSupportMessages(forUid, next);
      if (uidRef.current !== forUid) return;
      setCustomMessages(next);
      setMsgFeedback(tr('Saved message removed.', 'সংরক্ষিত বার্তা সরানো হয়েছে।'));
      window.setTimeout(() => setMsgFeedback(''), 3000);
    } catch {
      if (uidRef.current === uid) {
        setMsgError(tr('Could not remove message right now.', 'এখন বার্তা সরানো যায়নি।'));
      }
    }
  };

  const persistPlan = async (
    nextPlan: SafetyPlanFields,
    successText: string,
  ) => {
    if (planEditingPaused) {
      setPlanError(
        tr(
          'Your saved safety plan has not loaded yet. Editing is paused so it is not overwritten — check your connection and try again.',
          'আপনার সংরক্ষিত নিরাপত্তা পরিকল্পনা এখনো লোড হয়নি। যাতে আগেরটির ওপর নতুন করে লেখা না হয়, সম্পাদনা থামিয়ে রাখা হয়েছে — সংযোগ দেখে আবার চেষ্টা করুন।',
        ),
      );
      return;
    }
    const forUid = uid;
    planLoadSeqRef.current += 1;
    setSteps(nextPlan.steps);
    setContacts(nextPlan.contacts);
    setEmergency(nextPlan.emergency);
    setPlanError('');
    setPlanMsg('');
    if (!forUid) {
      saveGuestSafetyPlan(nextPlan);
      setPlanLastSavedAt(Date.now());
      setPlanMsg(successText);
      window.setTimeout(() => setPlanMsg(''), 3000);
      return;
    }
    setPlanBusy(true);
    try {
      const savedAt = Date.now();
      await setUserDoc(forUid, 'plans', 'safety-plan', {
        title: 'Safety plan',
        body: JSON.stringify(nextPlan),
        updatedAt: savedAt,
      });
      if (uidRef.current !== forUid) return;
      setPlanLastSavedAt(savedAt);
      setPlanMsg(successText);
      window.setTimeout(() => setPlanMsg(''), 3000);
    } catch {
      if (uidRef.current === forUid) {
        setPlanError(
          tr(
            'Your safety plan could not be saved. Your changes are still visible — please try again.',
            'আপনার নিরাপত্তা পরিকল্পনা সংরক্ষণ করা যায়নি। আপনার পরিবর্তনগুলো এখনো দেখা যাচ্ছে — আবার চেষ্টা করুন।',
          ),
        );
      }
    } finally {
      if (uidRef.current === forUid) setPlanBusy(false);
    }
  };

  const stepItems = parsePlanSteps(steps);
  const emergencyItems = parsePlanLines(emergency);

  const addPlanStep = async (rawText = newStepText) => {
    if (planEditingPaused) return;
    const clean = rawText.replace(/\s*\n+\s*/g, ' ').trim();
    if (!clean) {
      setPlanError(tr('Write a coping step first before adding.', 'যোগ করার আগে প্রথমে একটি সামলে ওঠার ধাপ লিখুন।'));
      return;
    }
    const nextSteps = formatPlanSteps([...stepItems, clean]);
    if (rawText === newStepText) setNewStepText('');
    await persistPlan({ steps: nextSteps, contacts, emergency }, tr('Coping step added and saved.', 'সামলে ওঠার ধাপ যোগ ও সংরক্ষিত হয়েছে।'));
  };

  const saveEditedStep = async () => {
    if (planEditingPaused) return;
    if (editingStepIdx === null) return;
    const clean = editingStepText.replace(/\s*\n+\s*/g, ' ').trim();
    if (!clean) {
      await removePlanStep(editingStepIdx);
      setEditingStepIdx(null);
      setEditingStepText('');
      return;
    }
    const updated = stepItems.map((item, idx) => (idx === editingStepIdx ? clean : item));
    setEditingStepIdx(null);
    setEditingStepText('');
    await persistPlan({ steps: formatPlanSteps(updated), contacts, emergency }, tr('Coping step updated.', 'সামলে ওঠার ধাপ হালনাগাদ হয়েছে।'));
  };

  const removePlanStep = async (index: number) => {
    if (planEditingPaused) return;
    const remaining = stepItems.filter((_, idx) => idx !== index);
    if (editingStepIdx === index) {
      setEditingStepIdx(null);
      setEditingStepText('');
    }
    await persistPlan({ steps: formatPlanSteps(remaining), contacts, emergency }, tr('Coping step removed.', 'সামলে ওঠার ধাপ সরানো হয়েছে।'));
  };

  const addEmergencyItem = async () => {
    if (planEditingPaused) return;
    const clean = newEmergencyText.replace(/\s*\n+\s*/g, ' ').trim();
    if (!clean) {
      setPlanError(tr('Enter an emergency number, clinic, or backup note first.', 'প্রথমে জরুরি নম্বর, ক্লিনিক বা ব্যাকআপ নোট লিখুন।'));
      return;
    }
    setNewEmergencyText('');
    await persistPlan(
      { steps, contacts, emergency: formatPlanLines([...emergencyItems, clean]) },
      tr('Emergency note added and saved.', 'জরুরি নোট যোগ ও সংরক্ষিত হয়েছে।'),
    );
  };

  const saveEditedEmergencyItem = async () => {
    if (planEditingPaused) return;
    if (editingEmergencyIdx === null) return;
    const clean = editingEmergencyText.replace(/\s*\n+\s*/g, ' ').trim();
    if (!clean) {
      await removeEmergencyItem(editingEmergencyIdx);
      setEditingEmergencyIdx(null);
      setEditingEmergencyText('');
      return;
    }
    const updated = emergencyItems.map((item, idx) => (idx === editingEmergencyIdx ? clean : item));
    setEditingEmergencyIdx(null);
    setEditingEmergencyText('');
    await persistPlan(
      { steps, contacts, emergency: formatPlanLines(updated) },
      tr('Emergency note updated.', 'জরুরি নোট হালনাগাদ হয়েছে।'),
    );
  };

  const removeEmergencyItem = async (index: number) => {
    if (planEditingPaused) return;
    const remaining = emergencyItems.filter((_, idx) => idx !== index);
    if (editingEmergencyIdx === index) {
      setEditingEmergencyIdx(null);
      setEditingEmergencyText('');
    }
    await persistPlan(
      { steps, contacts, emergency: formatPlanLines(remaining) },
      tr('Emergency note removed.', 'জরুরি নোট সরানো হয়েছে।'),
    );
  };

  const clearBackupNotes = async () => {
    if (planEditingPaused) return;
    setShowBackupNotes(false);
    await persistPlan({ steps, contacts: '', emergency }, tr('Backup contact notes cleared.', 'ব্যাকআপ যোগাযোগের নোট মুছে ফেলা হয়েছে।'));
  };

  const clearEntirePlan = async () => {
    if (planEditingPaused) return;
    setConfirmClearPlan(false);
    setEditingStepIdx(null);
    setEditingEmergencyIdx(null);
    setNewStepText('');
    setNewEmergencyText('');
    setShowBackupNotes(false);
    await persistPlan({ steps: '', contacts: '', emergency: '' }, tr('Safety plan cleared.', 'নিরাপত্তা পরিকল্পনা মুছে ফেলা হয়েছে।'));
  };

  const savePlan = async () => {
    if (planBusy || planEditingPaused) return;
    await persistPlan({ steps, contacts, emergency }, tr('Safety plan saved.', 'নিরাপত্তা পরিকল্পনা সংরক্ষিত হয়েছে।'));
  };

  const currentPlan = (): SafetyPlanFields => ({ steps, contacts, emergency });
  // Print/copy include trusted people's numbers by default so the
  // offline plan actually works; explicit toggle to leave them out.
  const [includePlanContacts, setIncludePlanContacts] = useState(true);
  const planExportOptions = () => ({
    contacts: trustedList.map((c) => ({
      name: c.name,
      relation: c.relation,
      phone: c.phone,
      email: c.email,
    })),
    includeContacts: includePlanContacts,
  });

  const printPlan = () => {
    setPlanMsg('');
    setPlanError('');
    const win = window.open('', '_blank', 'width=860,height=900');
    if (!win) {
      setPlanError(tr('Your browser blocked the print window. Allow pop-ups for this site and try again.', 'আপনার ব্রাউজার ছাপার উইন্ডো আটকে দিয়েছে। এই সাইটের জন্য পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।'));
      return;
    }
    const dateStr = new Date().toLocaleDateString(
      language === 'bn' ? 'bn-BD' : undefined,
      { year: 'numeric', month: 'long', day: 'numeric' },
    );
    win.document.write(
      buildSafetyPlanPrintHtml(currentPlan(), dateStr, language, planExportOptions()),
    );
    win.document.close();
    win.opener = null;
    win.focus();
    win.onafterprint = () => { try { win.close(); } catch { /* already closed */ } };
    win.print();
  };

  const copyPlan = async () => {
    setPlanMsg('');
    setPlanError('');
    const copied = await copyTextToClipboard(
      buildSafetyPlanText(currentPlan(), language, planExportOptions()),
    );
    if (copied) {
      setPlanMsg(tr('Safety plan copied as text.', 'নিরাপত্তা পরিকল্পনা টেক্সট হিসেবে কপি হয়েছে।'));
      window.setTimeout(() => setPlanMsg(''), 3000);
    } else {
      setPlanError(tr('Could not copy automatically. Use Print instead, or copy the crisis numbers above by hand: 999 first; Kaan Pete Roi 09612-119911 (daily 3pm–3am, not 24/7; normal call charge may apply).', 'নিজে থেকে কপি করা যায়নি। প্রিন্ট ব্যবহার করুন, অথবা ওপরের জরুরি নম্বরগুলো হাতে লিখে নিন: প্রথমে 999; কান পেতে রই 09612-119911 (প্রতিদিন বিকেল ৩টা–রাত ৩টা, ২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)।'));
    }
  };

  const doExport = async () => {
    // Guests export their on-device (registry) data too; uid null
    // exports local stores only, no account records.
    if (exportBusy) return;
    setExportBusy(true);
    setExportError('');
    setExportMsg('');
    let url = '';
    try {
      const data = await exportUserDataV2(uid);
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `panic-support-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      const warnings = (data as { exportWarnings?: string[] }).exportWarnings;
      if (warnings?.length) {
        // Partial export: name what is missing instead of plain success.
        const missing = warnings
          .map((id) => {
            const label = LOCAL_STORE_LABELS[id];
            return label ? tr(label[0], label[1]) : id;
          })
          .join(', ');
        setExportError(
          tr(
            `Your backup was downloaded, but some on-device data could not be read and was left out: ${missing}. The rest of your data is in the file.`,
            `আপনার ব্যাকআপ ডাউনলোড হয়েছে, কিন্তু ডিভাইসের কিছু ডেটা পড়া যায়নি তাই বাদ পড়েছে: ${missing}। বাকি ডেটা ফাইলে আছে।`,
          ),
        );
      } else {
        setExportMsg(tr('Downloaded your data as JSON.', 'আপনার ডেটা JSON হিসেবে ডাউনলোড হয়েছে।'));
        window.setTimeout(() => setExportMsg(''), 3000);
      }
    } catch {
      setExportError(
        uid
          ? tr('Your data could not be exported. Please check your connection and try again.', 'আপনার ডেটা রপ্তানি করা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।')
          : tr('Your guest data could not be exported. Please try again.', 'আপনার অতিথি ডেটা রপ্তানি করা যায়নি। আবার চেষ্টা করুন।'),
      );
    } finally {
      if (url) URL.revokeObjectURL(url);
      setExportBusy(false);
    }
  };

  const doExportCsv = async () => {
    if (!uid || exportBusy) return;
    setExportBusy(true);
    setExportError('');
    setExportMsg('');
    let url = '';
    try {
      const data = await exportUserData(uid);
      const cell = (v: unknown) => {
        const text = Array.isArray(v) ? v.join('; ') : v == null ? '' : String(v);
        return `"${text.replace(/"/g, '""')}"`;
      };
      const dateOf = (row: Record<string, unknown>) =>
        typeof row.createdAt === 'number' ? new Date(row.createdAt).toISOString() : '';
      const lines: string[] = ['collection,date,intensity_or_mood,symptoms_or_context,details'];
      for (const row of (data.episodes ?? []) as Record<string, unknown>[]) {
        lines.push(['episodes', dateOf(row), row.intensity ?? '', row.symptoms ?? '', row.context ?? ''].map(cell).join(','));
      }
      for (const row of (data.moodLogs ?? []) as Record<string, unknown>[]) {
        lines.push(['moodLogs', dateOf(row), row.mood ?? '', row.note ?? '', ''].map(cell).join(','));
      }
      const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
      url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `panic-support-export-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setExportMsg(tr('Downloaded episodes and mood logs as CSV.', 'এপিসোড ও মেজাজের লগ CSV হিসেবে ডাউনলোড হয়েছে।'));
      window.setTimeout(() => setExportMsg(''), 3000);
    } catch {
      setExportError(tr('Your data could not be exported. Please check your connection and try again.', 'আপনার ডেটা রপ্তানি করা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।'));
    } finally {
      if (url) URL.revokeObjectURL(url);
      setExportBusy(false);
    }
  };

  const onImportFile = async (file: File | undefined) => {
    const forUid = uid;
    setImportMsg('');
    setExportError('');
    setImportPreview(null);
    setPendingResurrect(null);
    if (!file) return;
    try {
      // Malicious-file guards first (#391): size/type/encoding/magic
      // checks before parse, then full-shape validation (Firestore
      // collections + local section); keep the raw parsed file so
      // importUserDataV2 can restore both.
      const { data: parsed, validated } = await readBackupFile(file);
      if (uidRef.current !== forUid) return;
      setImportPreview({
        data: parsed,
        // Preview only what import will actually attempt: the
        // synced-key and tombstone settings docs are never imported.
        counts: Object.fromEntries(
          Object.entries(validated.firestore).map(([k, v]) => [
            k,
            k === 'settings'
              ? v.filter(
                  (r) => r.id !== 'openrouter' && r.id !== 'dataTombstones',
                ).length
              : v.length,
          ]),
        ),
        localStores: Object.keys(validated.local),
      });
    } catch (e) {
      if (uidRef.current === forUid) {
        setExportError(e instanceof Error ? e.message : tr('That file could not be read as a JSON backup.', 'ওই ফাইলটি JSON ব্যাকআপ হিসেবে পড়া যায়নি।'));
      }
    }
  };

  const runImport = async (
    data: unknown,
    allowResurrectDeleted: boolean,
    onlyResurrectDeleted = false,
  ): Promise<boolean> => {
    // Guests restore on-device data only; account records in a
    // backup are not restored without signing in (preview says so).
    if (exportBusy) return false;
    const forUid = uid;
    setExportBusy(true);
    setExportError('');
    try {
      const result = await importUserDataV2(forUid, data, {
        allowResurrectDeleted,
        onlyResurrectDeleted,
      });
      if (uidRef.current !== forUid) return true;
      const total = Object.values(result.counts).reduce((a, b) => a + b, 0);
      const countsText = Object.entries(result.counts)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      const parts: string[] = forUid
        ? [
            tr(
              `Restored ${total} records (${countsText || 'no account records'}).`,
              `${total}টি রেকর্ড ফিরিয়ে আনা হয়েছে (${countsText || 'অ্যাকাউন্টের কোনো রেকর্ড নেই'})।`,
            ),
          ]
        : [];
      if (result.localStores.length > 0) {
        parts.push(
          tr(
            `Restored on-device data: ${result.localStores.join(', ')}.`,
            `ডিভাইসের ডেটা ফিরিয়ে আনা হয়েছে: ${result.localStores.join(', ')}।`,
          ),
        );
      } else if (!forUid) {
        parts.push(
          tr(
            'No on-device guest data was in that backup, so nothing was restored. Account records in a backup need sign-in to restore.',
            'ওই ব্যাকআপে ডিভাইসের অতিথি ডেটা ছিল না, তাই কিছুই ফিরিয়ে আনা হয়নি। ব্যাকআপের অ্যাকাউন্ট রেকর্ড ফিরিয়ে আনতে সাইন ইন লাগবে।',
          ),
        );
      }
      if (result.skippedNewer > 0) {
        parts.push(
          tr(
            `${result.skippedNewer} record${result.skippedNewer === 1 ? '' : 's'} in this backup ${result.skippedNewer === 1 ? 'was' : 'were'} older than your current data and ${result.skippedNewer === 1 ? 'was' : 'were'} kept as-is.`,
            `এই ব্যাকআপের ${result.skippedNewer}টি রেকর্ড আপনার বর্তমান ডেটার চেয়ে পুরোনো ছিল, তাই সেগুলো আগের মতোই রাখা হয়েছে।`,
          ),
        );
      }
      if (result.skippedDeleted > 0 && !allowResurrectDeleted) {
        parts.push(
          tr(
            `${result.skippedDeleted} item${result.skippedDeleted === 1 ? '' : 's'} deleted after this backup ${result.skippedDeleted === 1 ? 'was' : 'were'} not restored.`,
            `এই ব্যাকআপের পরে মোছা ${result.skippedDeleted}টি আইটেম ফিরিয়ে আনা হয়নি।`,
          ),
        );
        setPendingResurrect({ data, skippedDeleted: result.skippedDeleted });
      } else {
        setPendingResurrect(null);
      }
      setImportMsg(parts.join(' '));
      // Refresh what this screen shows so restored contacts, messages
      // and safety plan appear without a reload.
      // Via the event so the effect's in-flight guard applies (a
      // direct load would re-trigger itself through the local-cache
      // write event and loop).
      contactsVersionRef.current += 1;
      messagesVersionRef.current += 1;
      window.dispatchEvent(new Event('psw-contacts-changed'));
      const messagesVersion = messagesVersionRef.current;
      void loadCustomSupportMessages(forUid).then((list) => {
        if (
          uidRef.current === forUid &&
          messagesVersionRef.current === messagesVersion
        ) {
          setCustomMessages(list);
        }
      });
      if (forUid) {
        void loadSafetyPlan(forUid);
      } else {
        const plan = loadGuestSafetyPlan();
        setSteps(plan.steps);
        setContacts(plan.contacts);
        setEmergency(plan.emergency);
      }
      setReminder(readCheckInReminder());
      notifySettingsChanged();
      return true;
    } catch {
      if (uidRef.current === forUid) {
        setExportError(
          forUid
            ? tr('Restore failed part-way. Check your connection and try again — restoring again will not duplicate records, and deleted items stay deleted unless you explicitly choose to bring them back.', 'ফিরিয়ে আনা মাঝপথে ব্যর্থ হয়েছে। সংযোগ দেখে আবার চেষ্টা করুন — আবার ফিরিয়ে আনলে রেকর্ড দ্বিগুণ হবে না, আর মোছা আইটেম মোছাই থাকবে, নিজে স্পষ্টভাবে ফিরিয়ে আনতে না চাইলে।')
            : tr('Restore failed part-way. Please try again — restoring again will not duplicate records.', 'ফিরিয়ে আনা মাঝপথে ব্যর্থ হয়েছে। আবার চেষ্টা করুন — আবার ফিরিয়ে আনলে রেকর্ড দ্বিগুণ হবে না।'),
        );
      }
      return false;
    } finally {
      if (uidRef.current === forUid) setExportBusy(false);
    }
  };

  const doImport = async () => {
    if (!importPreview) return;
    const forUid = uid;
    // First pass never resurrects deleted items.
    if (
      (await runImport(importPreview.data, false)) &&
      uidRef.current === forUid
    ) {
      setImportPreview(null);
    }
  };

  const restoreDeletedAnyway = async () => {
    if (!pendingResurrect) return;
    // Only the skipped-deleted subset, never the whole stale backup.
    await runImport(pendingResurrect.data, true, true);
  };

  const doDeleteAccount = async () => {
    if (!uid || deleteBusy || deleteWord !== 'DELETE') return;
    const forUid = uid;
    setDeleteBusy(true);
    setDeleteError('');
    // deleteAccount re-authenticates FIRST, then runs beforeDelete
    // (the data wipe), then deletes the account. Track the stage so
    // the error copy says honestly what did and did not happen: a
    // wrong password / cancelled prompt deletes nothing.
    let stage: 'verify' | 'wipe' | 'delete' = 'verify';
    try {
      await deleteAccount(deletePassword || undefined, {
        beforeDelete: async () => {
          stage = 'wipe';
          // No tombstone is kept — the account itself is about to
          // stop existing.
          await wipeUserData(forUid, { keepTombstone: false });
          clearLocalFeatureData(forUid);
          planLoadSeqRef.current += 1;
          if (uidRef.current !== forUid) {
            stage = 'delete';
            return;
          }
          // Data is gone; stop showing it even if deleting the
          // account itself needs a retry.
          contactsVersionRef.current += 1;
          messagesVersionRef.current += 1;
          setTrustedList([]);
          setCustomMessages([]);
          resetContactForm();
          setMsgLabel('');
          setMsgText('');
          setSteps('');
          setContacts('');
          setEmergency('');
          setNewStepText('');
          setNewEmergencyText('');
          setEditingStepIdx(null);
          setEditingEmergencyIdx(null);
          setShowBackupNotes(false);
          setPlanLoaded(true);
          setPlanLoadFailed(false);
          setKeySaved(false);
          setSync(false);
          setSyncPref(false);
          setImportPreview(null);
          setPendingResurrect(null);
          stage = 'delete';
        },
      });
    } catch (e) {
      if (uidRef.current !== forUid) return;
      const detail = e instanceof Error ? e.message : tr('unknown error', 'অজানা ত্রুটি');
      setDeleteError(
        stage === 'verify'
          ? tr(
              `Nothing was deleted. We could not verify it is you (${detail}) Check your password, or finish the sign-in prompt, and try again.`,
              `কিছুই মোছা হয়নি। আপনি-ই যে, তা যাচাই করা যায়নি (${detail}) পাসওয়ার্ড দেখুন, বা সাইন-ইন প্রম্পট শেষ করে আবার চেষ্টা করুন।`,
            )
          : stage === 'wipe'
            ? tr(
                'Your identity was verified, but your stored data could not be fully deleted, so the account was NOT deleted. Check your connection and try again.',
                'আপনার পরিচয় যাচাই হয়েছে, কিন্তু সংরক্ষিত ডেটা পুরোপুরি মোছা যায়নি, তাই অ্যাকাউন্টটি মোছা হয়নি। সংযোগ দেখে আবার চেষ্টা করুন।',
              )
            : tr(
                `Your stored data was deleted, but the account itself could not be deleted yet (${detail}) Sign in again and retry to finish deleting the empty account.`,
                `আপনার সংরক্ষিত ডেটা মোছা হয়েছে, কিন্তু অ্যাকাউন্টটি এখনো মোছা যায়নি (${detail}) আবার সাইন ইন করে খালি অ্যাকাউন্টটি মোছা শেষ করুন।`,
              ),
      );
      setDeleteBusy(false);
    }
  };

  const doWipe = async () => {
    if (wipeBusy) return;
    const forUid = uid;
    setWipeBusy(true);
    setWipeError('');
    try {
      if (forUid) {
        await wipeUserData(forUid);
        await clearSyncedSettings(forUid);
      } else {
        // Guest delete-all: registry-driven wipe of the guest scope
        // only (covers every registered guest store, present and
        // future). Account data and device PIN/language/appearance
        // are untouched.
        await clearLocalData(null, { reason: 'wipe' });
      }
    } catch {
      if (uidRef.current === forUid) {
        setWipeError(
          forUid
            ? tr(
                'Delete did not finish, so some data may still remain. Please check your connection and try again.',
                'মোছা শেষ হয়নি, তাই কিছু ডেটা এখনো থেকে যেতে পারে। সংযোগ দেখে আবার চেষ্টা করুন।',
              )
            : tr(
                'Delete did not finish, so some guest data may still remain on this device. Please try again.',
                'মোছা শেষ হয়নি, তাই কিছু অতিথি ডেটা এই ডিভাইসে থেকে যেতে পারে। আবার চেষ্টা করুন।',
              ),
        );
        setWipeBusy(false);
      }
      return;
    }
    planLoadSeqRef.current += 1;
    if (uidRef.current !== forUid) return;
    setConfirmWipe(false);
    setWipeWord('');
    setStoredKey('');
    clearStoredModel();
    // Scoped variants too: removing only the unscoped keys left the
    // signed-in account's provider/model/reminder choices behind.
    localStorage.removeItem('psw_chat_provider');
    if (forUid) localStorage.removeItem(`psw_chat_provider_${forUid}`);
    localStorage.removeItem('psw_keyless_model');
    if (forUid) localStorage.removeItem(`psw_keyless_model_${forUid}`);
    localStorage.removeItem(emergencyContactsStorageKey(forUid));
    localStorage.removeItem(`psw_trusted_contacts_${forUid ?? 'guest'}`);
    localStorage.removeItem(`psw_trusted_contacts_enc_${forUid ?? 'guest'}`);
    localStorage.removeItem(`psw_support_messages_enc_${forUid ?? 'guest'}`);
    localStorage.removeItem(reminderStorageKey(forUid));
    modelDirtyRef.current = false;
    setModel(getStoredModel());
    setChatProviderState(getChatProvider());
    clearLocalFeatureData(forUid);
    window.dispatchEvent(new Event(REMINDER_CHANGED_EVENT));
    setReminder({ ...DEFAULT_REMINDER });
    contactsVersionRef.current += 1;
    messagesVersionRef.current += 1;
    setTrustedList([]);
    setCustomMessages([]);
    resetContactForm();
    setMsgLabel('');
    setMsgText('');
    setSteps('');
    setContacts('');
    setEmergency('');
    setNewStepText('');
    setNewEmergencyText('');
    setEditingStepIdx(null);
    setEditingEmergencyIdx(null);
    setShowBackupNotes(false);
    setConfirmClearPlan(false);
    setPlanError('');
    setPlanLoaded(true);
    setPlanLoadFailed(false);
    setImportPreview(null);
    setPendingResurrect(null);
    setKeySaved(false);
    setSync(false);
    // Guest wipe already removed the stored pref; writing 'false'
    // back would recreate a guest key right after deleting it.
    if (forUid) setSyncPref(false);
    setWipeBusy(false);
    notifySettingsChanged();
  };

  return (
    // Settings is a form column, not a dashboard: cap it narrower than
    // the shared Screen so it stays centred beside the sidebar instead
    // of stretching edge to edge, but let it grow on desktop/laptop
    // widths so it does not float in empty space on wide screens.
    <Screen className="!max-w-4xl xl:!max-w-5xl 2xl:!max-w-7xl">
      <PageHeader
        kicker={uid ? tr('Account', 'অ্যাকাউন্ট') : tr('Guest · This device', 'অতিথি · এই ডিভাইস')}
        title={tr('Settings', 'সেটিংস')}
      />
      {onOpenHelp ? (
        <button
          type="button"
          onClick={onOpenHelp}
          className="card-surface mb-6 inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium text-glow-300 hover:border-glow-400/50 hover:bg-glow-500/10"
        >
          {tr('Open help centre', 'সহায়তা কেন্দ্র খুলুন')}
        </button>
      ) : null}

      {/* Quick jump: sticky calm bar on laptop/desktop, no long scroll-hunting. */}
      <nav
        aria-label={tr('Settings sections', 'সেটিংসের অংশসমূহ')}
        className="mb-6 flex flex-wrap gap-2 lg:sticky lg:top-[3.75rem] lg:z-20 lg:-mx-2 lg:rounded-2xl lg:bg-night-950/90 lg:px-2 lg:py-2.5 lg:backdrop-blur-md"
      >
        {(
          [
            ['settings-look', tr('Look & language', 'রূপ ও ভাষা')],
            ['settings-comfort', tr('Comfort & reminders', 'সান্ত্বনা ও রিমাইন্ডার')],
            ['settings-privacy', tr('Privacy', 'গোপনীয়তা')],
            ['settings-ai', tr('AI chat', 'AI চ্যাট')],
            ['settings-people', tr('People & safety', 'ব্যক্তি ও নিরাপত্তা')],
            ['settings-data', tr('Data & account', 'ডেটা ও অ্যাকাউন্ট')],
          ] as const
        ).map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className="card-surface inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium text-mist-100 hover:border-glow-400/50 hover:text-mist-50"
          >
            {label}
          </a>
        ))}
      </nav>

      {/* One stacked column in quick-jump order. A two-column split
          (Look/AI/Profile left, People/Data right) left a blank
          half-page once the shorter column ended, because the
          People/Data forms are far taller and grow with the user's
          contacts and safety plan. */}
      <div className="space-y-5">
        <div className="space-y-5">
          <SettingsSectionHeading
            id="settings-look"
            title={tr('Look & language', 'রূপ ও ভাষা')}
          />
          {/* Appearance */}
          <Card>
            <h3 className="mb-4 font-display text-lg text-mist-50">
              {tr('Appearance & reading', 'থিম ও পড়া')}
            </h3>
            <fieldset className="mb-5">
              <legend className="mb-2 text-sm font-medium text-mist-300">{t('theme.legend')}</legend>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {THEMES.map((option) => {
                  const swatch = THEME_SWATCH[option];
                  const selected = theme === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setTheme(option)}
                      aria-pressed={selected}
                      className={`flex min-h-16 items-center gap-3 rounded-2xl p-3 text-left transition-colors ${
                        selected
                          ? 'border-2 border-glow-400 bg-glow-500/12'
                          : 'border border-night-600/70 bg-night-950/50 hover:border-glow-400/40 hover:bg-night-900/70'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="relative flex h-11 w-14 shrink-0 flex-col justify-between overflow-hidden rounded-xl border border-night-600/60 p-1.5"
                        style={{ background: swatch.bg }}
                      >
                        <span
                          className="h-3 w-full rounded-md"
                          style={{ background: swatch.card, border: `1px solid ${swatch.accent}55` }}
                        />
                        <span className="flex items-center gap-1">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ background: swatch.accent }}
                          />
                          <span
                            className="h-1.5 flex-1 rounded-full"
                            style={{ background: `${swatch.accent}55` }}
                          />
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium leading-snug text-mist-100">
                          {t(swatch.labelKey)}
                        </span>
                        <span className="mt-0.5 block text-[11px] font-medium text-mist-500">
                          {swatch.dark
                            ? tr('Dark · low light', 'ডার্ক · কম আলো')
                            : tr('Light · calm day', 'লাইট · শান্ত দিন')}
                        </span>
                      </span>
                      {selected && <IconCheck className="h-4 w-4 shrink-0 text-glow-300" />}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <fieldset className="mb-5">
              <legend className="mb-2 text-sm font-medium text-mist-300">
                {tr('Accent colour', 'অ্যাকসেন্ট রঙ')}
              </legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                {ACCENTS.map((option) => {
                  const swatch = ACCENT_SWATCH[option];
                  const selected = accent === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setAccent(option)}
                      aria-pressed={selected}
                      className={`flex min-h-14 items-center gap-3 rounded-2xl p-3 text-left transition-colors ${
                        selected
                          ? 'border-2 border-glow-400 bg-glow-500/12'
                          : 'border border-night-600/70 bg-night-950/50 hover:border-glow-400/40 hover:bg-night-900/70'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="h-8 w-8 shrink-0 rounded-full border-2 border-night-600/60"
                        style={{ background: swatch.dot }}
                      />
                      <span className="flex-1 text-sm font-medium leading-snug text-mist-100">
                        {tr(swatch.label[0], swatch.label[1])}
                      </span>
                      {selected && (
                        <IconCheck className="h-4 w-4 shrink-0 text-glow-300" />
                      )}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <fieldset className="mb-5">
              <legend className="mb-2 text-sm font-medium text-mist-300">{tr('Text size', 'লেখার আকার')}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {(['normal', 'large', 'larger'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFontSize(f)}
                    aria-pressed={fontSize === f}
                    className={`flex items-center gap-3 rounded-xl p-3 text-left transition-colors ${
                      fontSize === f
                        ? 'border-2 border-glow-300 bg-gradient-to-r from-glow-400/20 to-glow-500/5 shadow-[0_0_0_2px_rgba(151,190,144,0.08)]'
                        : 'border border-night-600/60 bg-night-950/60 hover:border-glow-400/30 hover:bg-night-900/80'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`shrink-0 font-display font-semibold text-mist-300 ${
                        f === 'normal'
                          ? 'text-sm'
                          : f === 'large'
                            ? 'text-base'
                            : 'text-lg'
                      }`}
                    >
                      Aa
                    </span>
                    <span className="flex-1 text-sm font-medium text-mist-100">
                      {f === 'normal'
                        ? tr('Normal (16px)', 'সাধারণ (16px)')
                        : f === 'large'
                          ? tr('Large (18px)', 'বড় (18px)')
                          : tr('Extra large (20px)', 'অতিরিক্ত বড় (20px)')}
                    </span>
                    {fontSize === f && <IconCheck className="h-4 w-4 text-glow-300" />}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-mist-300">
                {tr('Reading spacing', 'পড়ার ফাঁক')}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(['default', 'relaxed'] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setReadingSpacing(option)}
                    aria-pressed={readingSpacing === option}
                    className={`flex items-center gap-3 rounded-xl p-3 text-left transition-colors ${
                      readingSpacing === option
                        ? 'border-2 border-glow-300 bg-gradient-to-r from-glow-400/20 to-glow-500/5 shadow-[0_0_0_2px_rgba(151,190,144,0.08)]'
                        : 'border border-night-600/60 bg-night-950/60 hover:border-glow-400/30 hover:bg-night-900/80'
                    }`}
                  >
                    <span className="flex-1 text-sm font-medium text-mist-100">
                      {option === 'default'
                        ? tr('Default', 'সাধারণ')
                        : tr('Relaxed', 'আরামদায়ক')}
                    </span>
                    {readingSpacing === option && (
                      <IconCheck className="h-4 w-4 text-glow-300" />
                    )}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-mist-400">
                {tr(
                  'Relaxed adds more space between lines and words in reading text. It can make longer passages easier to follow.',
                  'আরামদায়ক বেছে নিলে পড়ার লেখায় লাইন ও শব্দের মাঝে বেশি ফাঁক থাকে। লম্বা লেখা অনুসরণ করা সহজ হতে পারে।',
                )}
              </p>
            </fieldset>
            {/* Low-stimulation (#375): the single Settings entry.
                Device-local Appearance preference; Panic Mode shows
                fewer cards in one column, motion/decoration still.
                999 and Kaan Pete Roi are never hidden by it. */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-night-700/70 pt-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-mist-100">
                  {tr('Low stimulation', 'কম উদ্দীপনা')}
                </p>
                <p className="text-xs leading-relaxed text-mist-400">
                  {tr(
                    'Fewer cards, one column, no background movement or decoration in the calm space. Emergency numbers stay visible. Saved only on this device.',
                    'শান্ত জায়গায় কম কার্ড, এক কলাম, পটভূমির নড়াচড়া বা সাজসজ্জা ছাড়া। জরুরি নম্বর সবসময় দেখা যাবে। শুধু এই ডিভাইসেই সংরক্ষিত থাকে।',
                  )}
                </p>
              </div>
              <Switch
                checked={lowStimulation}
                onChange={setLowStimulation}
                label={tr('Low stimulation', 'কম উদ্দীপনা')}
              />
            </div>
          </Card>

          {/* Accessibility profiles (F12, #375): the one Settings
              entry; writes the calm-plan sensory profile. */}
          <AccessibilitySettings />

          {/* Language (#78): English / Bangla core UI */}
          <LanguageSettings />

          {/* Onboarding replay (#202): the first-run intro, on demand */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">
              {tr('Welcome introduction', 'স্বাগতম পরিচিতি')}
            </h3>
            <p className="mb-3 text-sm leading-relaxed text-mist-400">
              {tr(
                'See the short 3-screen introduction again — language, theme, emergency contact and a first coping tool.',
                'ছোট্ট ৩-ধাপের পরিচিতিটি আবার দেখুন — ভাষা, থিম, জরুরি যোগাযোগ আর প্রথম শান্ত হওয়ার উপায়।',
              )}
            </p>
            <GhostButton onClick={requestOnboardingReplay}>
              {tr('Replay introduction', 'পরিচিতি আবার দেখুন')}
            </GhostButton>
          </Card>

          {/* Data-saver crisis mode (#388): text-first crisis page */}
          <DataSaverSettings />

          <SettingsSectionHeading
            id="settings-comfort"
            title={tr('Comfort & reminders', 'সান্ত্বনা ও রিমাইন্ডার')}
          />
          {/* Faith/reflection chooser (#350): device-local, nothing pre-selected */}
          <IslamicComfortSettings />

          {/* Voice companion choice/prefs: device-local, nothing
              pre-selected; hidden entirely when the flag is off. */}
          {onOpenCompanion && (
            <CompanionSettingsCard uid={uid} onOpenCompanion={onOpenCompanion} />
          )}

          {/* Daily check-in reminder */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">
              {tr('Calm check-in reminder', 'শান্ত চেক-ইন রিমাইন্ডার')}
            </h3>
            <p className="mb-3 text-xs leading-relaxed text-mist-400">
              {tr(
                'Works only while this tab is open in the background. Nothing is sent to a server.',
                'শুধু এই ট্যাব পেছনে খোলা থাকলেই কাজ করে। সার্ভারে কিছুই পাঠানো হয় না।',
              )}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-mist-100">
                {tr('Remind me at', 'মনে করিয়ে দেওয়ার সময়')}
                <input
                  type="time"
                  value={reminder.time}
                  onChange={(e) => changeReminderTime(e.target.value)}
                  onBlur={() => setReminder(readCheckInReminder())}
                  aria-label={tr('Daily check-in reminder time', 'দৈনিক চেক-ইন রিমাইন্ডারের সময়')}
                  className="!w-auto"
                />
              </label>
              <Switch
                checked={reminder.enabled}
                onChange={(next) => void toggleReminder(next)}
                label={tr('Calm check-in reminder', 'শান্ত চেক-ইন রিমাইন্ডার')}
              />
            </div>
            {reminderMsg && (
              <p
                role={reminderMsgKind}
                className="mt-2 text-xs leading-relaxed text-mist-400"
              >
                {reminderMsg}
              </p>
            )}
            {/* F29: chosen days, quiet hours, pause — opt-in, calm. */}
            <div className="mt-4 space-y-3">
              <div>
                <p className="mb-1.5 text-sm text-mist-100">
                  {tr('Days', 'দিন')} ·{' '}
                  <span className="text-mist-400">
                    {tr('none selected = every day', 'কিছু না বাছলে প্রতিদিন')}
                  </span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    tr('Sun', 'রবি'),
                    tr('Mon', 'সোম'),
                    tr('Tue', 'মঙ্গল'),
                    tr('Wed', 'বুধ'),
                    tr('Thu', 'বৃহস্পতি'),
                    tr('Fri', 'শুক্র'),
                    tr('Sat', 'শনি'),
                  ].map((label, day) => (
                    <Chip
                      key={day}
                      active={reminder.days.includes(day)}
                      onClick={() =>
                        updateReminder({
                          days: reminder.days.includes(day)
                            ? reminder.days.filter((d) => d !== day)
                            : [...reminder.days, day].sort((a, b) => a - b),
                        })
                      }
                    >
                      {label}
                    </Chip>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Switch
                  checked={reminder.quietHours !== null}
                  onChange={(on) =>
                    updateReminder({
                      quietHours: on ? { start: '22:00', end: '07:00' } : null,
                    })
                  }
                  label={tr('Quiet hours', 'নীরব সময়')}
                />
                <span className="text-sm text-mist-100">
                  {tr('Quiet hours', 'নীরব সময়')}
                </span>
                {reminder.quietHours && (
                  <>
                    <input
                      type="time"
                      value={reminder.quietHours.start}
                      aria-label={tr('Quiet hours start', 'নীরব সময়ের শুরু')}
                      className="!w-auto"
                      onChange={(e) =>
                        isValidReminderTime(e.target.value) &&
                        updateReminder({
                          quietHours: {
                            start: e.target.value,
                            end: reminder.quietHours!.end,
                          },
                        })
                      }
                    />
                    <span aria-hidden="true">–</span>
                    <input
                      type="time"
                      value={reminder.quietHours.end}
                      aria-label={tr('Quiet hours end', 'নীরব সময়ের শেষ')}
                      className="!w-auto"
                      onChange={(e) =>
                        isValidReminderTime(e.target.value) &&
                        updateReminder({
                          quietHours: {
                            start: reminder.quietHours!.start,
                            end: e.target.value,
                          },
                        })
                      }
                    />
                  </>
                )}
              </div>
              {reminder.enabled &&
                inQuietHours(reminder.time, reminder.quietHours) && (
                  <p
                    role="status"
                    className="text-xs leading-relaxed text-mist-400"
                  >
                    {tr(
                      'Your reminder time is inside quiet hours, so it will not ring. Move the time or the quiet hours.',
                      'আপনার রিমাইন্ডারের সময় নীরব সময়ের ভেতরে, তাই এটি বাজবে না। সময় বা নীরব সময় বদলে দিন।',
                    )}
                  </p>
                )}
              <div className="flex flex-wrap items-center gap-2">
                {reminder.pausedUntil &&
                Date.parse(reminder.pausedUntil) > Date.now() ? (
                  <>
                    <span className="text-sm text-mist-100">
                      {tr('Paused until', 'বিরতি চলবে')}{' '}
                      {new Date(reminder.pausedUntil).toLocaleString(
                        language === 'bn' ? 'bn-BD' : undefined,
                      )}
                    </span>
                    <GhostButton
                      className="!w-auto"
                      onClick={() => updateReminder({ pausedUntil: null })}
                    >
                      {tr('Resume', 'আবার চালু করুন')}
                    </GhostButton>
                  </>
                ) : (
                  <GhostButton
                    className="!w-auto"
                    onClick={() =>
                      updateReminder({
                        pausedUntil: new Date(
                          Date.now() + 24 * 60 * 60_000,
                        ).toISOString(),
                      })
                    }
                  >
                    {tr('Pause for a day', 'এক দিনের বিরতি')}
                  </GhostButton>
                )}
                <span className="text-xs text-mist-400">
                  {tr('Timezone', 'টাইমজোন')}: {reminder.timeZone}
                  {reminder.timeZone !== deviceTimeZone()
                    ? ` · ${tr('device', 'ডিভাইস')}: ${deviceTimeZone()}`
                    : ''}
                </span>
              </div>
              {reminder.enabled && nextCheckInFire(reminder) && (
                <p className="text-xs text-mist-400">
                  {tr('Next reminder', 'পরের রিমাইন্ডার')}:{' '}
                  {nextCheckInFire(reminder)!.toLocaleString(
                    language === 'bn' ? 'bn-BD' : undefined,
                    { timeZone: reminder.timeZone },
                  )}{' '}
                  ({reminder.timeZone})
                </p>
              )}
              {/* F37: discreet lock-screen text + honest preview. */}
              <div className="flex flex-wrap items-center gap-3 border-t border-night-700/70 pt-3">
                <Switch
                  checked={reminder.discreet}
                  onChange={(on) => updateReminder({ discreet: on })}
                  label={tr('Discreet notifications', 'গোপনীয় নোটিফিকেশন')}
                />
                <span className="text-sm text-mist-100">
                  {tr('Discreet notifications', 'গোপনীয় নোটিফিকেশন')}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-mist-400">
                {tr('Preview: ', 'প্রিভিউ: ')}“
                {
                  buildReminderNotification(
                    'checkin',
                    reminder.discreet,
                    language,
                  ).title
                }{' '}
                —{' '}
                {
                  buildReminderNotification(
                    'checkin',
                    reminder.discreet,
                    language,
                  ).body
                }
                ”
              </p>
              <p className="text-xs leading-relaxed text-mist-400">
                {tr(
                  'Discreet text shows no medicine name, note or health detail on the lock screen; detail opens only inside the app. Your phone settings still decide lock-screen preview, so check them too. Missing a reminder does nothing — no streak, no guilt.',
                  'গোপনীয় লেখায় লক স্ক্রিনে ওষুধের নাম, নোট বা স্বাস্থ্যের বিবরণ দেখায় না; বিবরণ শুধু অ্যাপের ভেতরে খোলে। লক স্ক্রিনের প্রিভিউ আপনার ফোনের সেটিংসই ঠিক করে, তাই সেটিও দেখে নিন। একটি রিমাইন্ডার মিস হলে কিছুই হয় না — কোনো স্ট্রিক বা অপরাধবোধ নয়।',
                )}
              </p>
            </div>
          </Card>

          {/* Comfort toggles (#195 ambient breathing, #197 haptics):
              device-local only. Ambient defaults on; vibration is
              opt-in and defaults off. */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">
              {tr('Calm motion & touch', 'শান্ত নড়াচড়া ও স্পর্শ')}
            </h3>
            <div className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-mist-100">
                  {tr('Ambient breathing', 'পরিবেশের শ্বাস')}
                </p>
                <p className="text-xs leading-relaxed text-mist-400">
                  {tr(
                    'The dashboard background breathes very slowly. Off, or reduced-motion, keeps it still.',
                    'ড্যাশবোর্ডের পটভূমি খুব ধীরে শ্বাস নেয়। বন্ধ থাকলে বা reduced-motion থাকলে স্থির থাকে।',
                  )}
                </p>
              </div>
              <Switch
                checked={ambientBreathing}
                onChange={(next) => {
                  setAmbientBreathingState(next);
                  setAmbientBreathing(next);
                }}
                label={tr('Ambient breathing', 'পরিবেশের শ্বাস')}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-mist-100">
                  {tr('Gentle vibration', 'মৃদু কম্পন')}
                </p>
                <p className="text-xs leading-relaxed text-mist-400">
                  {tr(
                    'A soft pulse on breathing phases and grounding steps. Off by default; some phones do not support it.',
                    'শ্বাসের ধাপ ও গ্রাউন্ডিং ধাপে নরম কম্পন। ডিফল্ট বন্ধ; কিছু ফোনে এটি কাজ করে না।',
                  )}
                </p>
              </div>
              <Switch
                checked={gentleVibration}
                onChange={(next) => {
                  setGentleVibrationState(next);
                  setGentleVibration(next);
                }}
                label={tr('Gentle vibration', 'মৃদু কম্পন')}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-mist-100">
                  {tr('Announce breathing phases', 'শ্বাসের ধাপ ঘোষণা করুন')}
                </p>
                <p className="text-xs leading-relaxed text-mist-400">
                  {tr(
                    'Screen readers politely announce breathe in, hold and breathe out. Off by default.',
                    'স্ক্রিন রিডার ভদ্রভাবে শ্বাস নিন, ধরে রাখুন ও শ্বাস ছাড়ুন ঘোষণা করবে। ডিফল্ট বন্ধ।',
                  )}
                </p>
              </div>
              <Switch
                checked={breathingAnnounce}
                onChange={(next) => {
                  setBreathingAnnounceState(next);
                  setBreathingAnnounce(next);
                }}
                label={tr('Announce breathing phases', 'শ্বাসের ধাপ ঘোষণা করুন')}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-mist-100">
                  {tr('Offline voice navigation', 'অফলাইন ভয়েস নেভিগেশন')}
                </p>
                <p className="text-xs leading-relaxed text-mist-400">
                  {tr(
                    'Off by default. When on, a mic button appears; it listens only after you tap, only on this device, and only where the browser can guarantee offline recognition — otherwise it says so and never sends your voice to a server.',
                    'ডিফল্ট বন্ধ। চালু করলে মাইক বোতাম আসবে; এটি শুধু আপনার স্পর্শের পর শোনে, শুধু এই ডিভাইসে, আর শুধু যেখানে ব্রাউজার অফলাইন চেনার নিশ্চয়তা দিতে পারে — না হলে তা জানিয়ে দেবে, আপনার কণ্ঠ কখনো সার্ভারে পাঠাবে না।',
                  )}
                </p>
              </div>
              <Switch
                checked={voiceNav}
                onChange={(next) => {
                  setVoiceNavState(next);
                  setVoiceNavEnabled(next);
                }}
                label={tr('Offline voice navigation', 'অফলাইন ভয়েস নেভিগেশন')}
              />
            </div>
          </Card>

          <SettingsSectionHeading
            id="settings-privacy"
            title={tr('Privacy', 'গোপনীয়তা')}
          />
          {/* PIN lock (#80): optional, device-local, off by default */}
          <PinLockSettings />

          {/* F32/F34 (#375): private on-device insights + feedback
              sharing consent (nothing is sent today). */}
          <LocalInsights />

          {/* E2EE cloud sync (#331 phase 1 pilot): opt-in only */}
          <Suspense fallback={null}>
            <E2eeSettings uid={uid} />
          </Suspense>
          {/* Privacy Center + consent ledger (Blueprint F17/F24) */}
          <PrivacyCenter uid={uid} onExport={() => void doExport()} exportBusy={exportBusy} />

          <SettingsSectionHeading
            id="settings-ai"
            title={tr('AI chat', 'AI চ্যাট')}
          />
          {/* AI Chat Settings */}
          <Card>
            <h3 className="mb-3 font-display text-lg text-mist-50">{tr('AI chat provider', 'AI চ্যাট প্রোভাইডার')}</h3>
            <div
              className="mb-4 grid gap-2 sm:grid-cols-2"
              role="group"
              aria-label={tr('Choose AI chat provider', 'AI চ্যাট প্রোভাইডার বেছে নিন')}
            >
              {(
                [
                  { id: 'keyless', label: 'Keyless AI', hint: tr('No key needed · multiple free models', 'কী লাগে না · একাধিক ফ্রি মডেল') },
                  { id: 'own-key', label: tr('My own API key', 'আমার নিজের API কী'), hint: tr('OpenRouter key below', 'নিচে OpenRouter কী') },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={chatProvider === option.id}
                  onClick={() => {
                    setChatProviderState(option.id);
                    setChatProvider(option.id);
                    notifySettingsChanged();
                  }}
                  className={`rounded-2xl border p-3 text-left ${
                    chatProvider === option.id
                      ? 'border-glow-400/50 bg-glow-500/15'
                      : 'border-night-600/60 hover:bg-night-850'
                  }`}
                >
                  <span className="block text-sm font-semibold text-mist-50">
                    {option.label}
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-mist-400">
                    {option.hint}
                  </span>
                </button>
              ))}
            </div>

            <h4 className="mb-1 text-sm font-semibold text-mist-100">
              {tr('OpenRouter API key', 'OpenRouter API কী')}
            </h4>
            <p className="mb-3 text-xs leading-relaxed text-mist-400">
              {tr(
                'Encrypted on this device by default with a device-only key — that protects a copied browser storage, not an unlocked device. If sync is on, the synced copy is stored unencrypted in your account database. Never sent to keyless providers.',
                'সাধারণত এই ডিভাইসেই শুধু এই ডিভাইসের কী দিয়ে এনক্রিপ্ট করে রাখা হয় — এটি কপি করা ব্রাউজার স্টোরেজ থেকে রক্ষা করে, আনলক করা ডিভাইস থেকে নয়। সিঙ্ক চালু থাকলে সিঙ্ক করা কপি আপনার অ্যাকাউন্ট ডাটাবেসে এনক্রিপ্ট ছাড়াই থাকে। কী-ছাড়া প্রোভাইডারদের কাছে কখনো পাঠানো হয় না।',
              )}
            </p>
            {keySaved ? (
              <div className="mb-3 flex items-center justify-between gap-2">
                <span role="status" className="text-sm text-glow-300">{tr('●●●●●●●● saved ✓', '●●●●●●●● সংরক্ষিত ✓')}</span>
                <button
                  onClick={clearKey}
                  className="inline-flex min-h-11 items-center px-2 text-xs font-medium text-rosesoft-300"
                >
                  {tr('Remove key', 'কী সরান')}
                </button>
              </div>
            ) : (
              <div className="mb-3 flex gap-2">
                <input
                  type="password"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder="sk-or-v1-…"
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-label={tr('OpenRouter API key', 'OpenRouter API কী')}
                  enterKeyHint="done"
                />
                <button
                  onClick={saveKey}
                  disabled={!key.trim()}
                  className="shrink-0 rounded-2xl bg-glow-400 px-4 font-semibold text-on-accent hover:bg-glow-300 disabled:opacity-50"
                >
                  {tr('Save', 'সংরক্ষণ করুন')}
                </button>
              </div>
            )}

            <Field label={tr('OpenRouter model', 'OpenRouter মডেল')}>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {OPENROUTER_FREE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={model === preset.id}
                    onClick={() => void saveModel(preset.id)}
                    className={`inline-flex min-h-11 items-center rounded-full border px-3 py-1 text-xs font-medium ${
                      model === preset.id
                        ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                        : 'border-night-600 text-mist-400 hover:text-mist-100'
                    }`}
                  >
                    {tr(preset.label, preset.labelBn)}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  ref={modelInputRef}
                  value={model}
                  onChange={(e) => {
                    modelDirtyRef.current = true;
                    setModel(e.target.value);
                  }}
                  placeholder="openai/gpt-oss-20b:free"
                  enterKeyHint="done"
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => void saveModel()}
                  className="min-h-11 shrink-0 rounded-2xl border border-night-700/70 px-4 text-sm font-medium text-mist-300 hover:bg-night-850 hover:text-mist-100"
                >
                  {tr('Save', 'সংরক্ষণ করুন')}
                </button>
              </div>
              {modelMsg && (
                <span role="status" className="mt-1.5 block text-xs font-medium text-glow-300">
                  {modelMsg}
                </span>
              )}
            </Field>

            <div className="mt-4 rounded-2xl border border-night-600/50 p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-mist-100">{tr('Sync key across devices', 'সব ডিভাইসে কী সিঙ্ক করুন')}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-mist-400">
                    {tr(
                      'Stores your OpenRouter key + model under your signed-in account, unencrypted in the account database (only your account can read it). Prefer a spend-limited key.',
                      'আপনার OpenRouter কী + মডেল সাইন-ইন করা অ্যাকাউন্টের ডাটাবেসে এনক্রিপ্ট ছাড়াই সংরক্ষণ করে (শুধু আপনার অ্যাকাউন্টই পড়তে পারে)। খরচের সীমা দেওয়া কী ব্যবহার করা ভালো।',
                    )}
                  </p>
                </div>
                <Switch
                  checked={sync}
                  disabled={!uid || syncBusy}
                  onChange={(next) => void toggleSync(next)}
                  label={tr('Sync AI chat settings across devices', 'সব ডিভাইসে AI চ্যাট সেটিংস সিঙ্ক করুন')}
                />
              </div>
              {!uid && (
                <p className="mt-2 text-xs leading-relaxed text-mist-400">
                  {tr(
                    'Sign in to sync your key across devices.',
                    'সব ডিভাইসে কী সিঙ্ক করতে সাইন ইন করুন।',
                  )}
                </p>
              )}
            </div>
            {(syncError || syncActionError) && (
              <p role="alert" className="mt-2 text-xs text-rosesoft-300">
                {syncActionError || tr(`Could not load synced chat settings: ${syncError}`, `সিঙ্ক করা চ্যাট সেটিংস লোড করা যায়নি: ${syncError}`)}
              </p>
            )}
          </Card>

          {/* Profile */}
          <Card>
            <h3 className="mb-3 font-display text-lg text-mist-50">{tr('Profile', 'প্রোফাইল')}</h3>
            <Field label={tr('Dashboard name', 'ড্যাশবোর্ডের নাম')}>
              <input
                type="text"
                required
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder={tr('Your name', 'আপনার নাম')}
                enterKeyHint="done"
                className={nicknameSaving ? 'opacity-50' : ''}
              />
            </Field>
            {profileMsg && (
              <p
                role={profileMsgKind}
                className={`mb-2 text-sm ${
                  profileMsgKind === 'status' ? 'text-glow-300' : 'text-rosesoft-300'
                }`}
              >
                {profileMsg}
              </p>
            )}
            {!uid && (
              <p className="mb-2 text-xs leading-relaxed text-mist-400">
                {tr(
                  'Sign in to save a dashboard name.',
                  'ড্যাশবোর্ডের নাম সংরক্ষণ করতে সাইন ইন করুন।',
                )}
              </p>
            )}
            <PrimaryButton
              onClick={saveNickname}
              disabled={!uid || nicknameSaving || !nickname.trim()}
            >
              {nicknameSaving ? tr('Saving...', 'সংরক্ষণ হচ্ছে...') : tr('Save name', 'নাম সংরক্ষণ করুন')}
            </PrimaryButton>
          </Card>
        </div>

        <div className="space-y-5">
          <SettingsSectionHeading
            id="settings-people"
            title={tr('People & safety', 'ব্যক্তি ও নিরাপত্তা')}
          />
          <EmergencyContacts />
          {/* Trusted Relatives & Friends */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">
              {tr('Trusted relatives & friends', 'বিশ্বস্ত আত্মীয় ও বন্ধু')}
            </h3>
            <p className="mb-3 text-xs leading-relaxed text-mist-400">
              {tr(
                'People you can call or message in 1 tap from “Reach someone”.',
                '“কারো সঙ্গে যোগাযোগ করুন” থেকে ১ ট্যাপে কল বা বার্তা পাঠানোর মানুষ।',
              )}
            </p>

            {/* Saved contacts list */}
            {trustedList.length === 0 ? (
              <p className="mb-4 rounded-2xl border border-dashed border-night-600/80 px-3 py-3 text-xs text-mist-400">
                {tr(
                  'No trusted people yet. Add someone below.',
                  'এখনো কোনো বিশ্বস্ত ব্যক্তি নেই। নিচে কাউকে যোগ করুন।',
                )}
              </p>
            ) : (
              <div className="mb-4 grid gap-2.5 lg:grid-cols-2">
                {trustedList.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-2xl border border-night-600/80 bg-night-950/50 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-mist-100">
                          {c.name}
                          {c.relation && (
                            <span className="ml-2 rounded-full border border-night-600 px-2 py-0.5 text-xs font-normal text-mist-400">
                              {c.relation}
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 break-all text-xs text-mist-400">
                          {[c.phone, c.email].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEditContact(c)}
                          aria-label={tr(`Edit trusted contact ${c.name}`, `বিশ্বস্ত যোগাযোগ সম্পাদনা করুন: ${c.name}`)}
                          className="min-h-11 rounded-lg px-2.5 text-xs font-medium text-glow-300 hover:bg-glow-500/10"
                        >
                          {tr('Edit', 'সম্পাদনা করুন')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeTrustedContact(c.id)}
                          aria-label={tr(`Remove trusted contact ${c.name}`, `বিশ্বস্ত যোগাযোগ সরান: ${c.name}`)}
                          className="min-h-11 rounded-lg px-2.5 text-xs font-medium text-rosesoft-300 hover:bg-rosesoft-300/10"
                        >
                          {tr('Remove', 'সরান')}
                        </button>
                      </div>
                    </div>
                    {c.message && (
                      <p className="mt-2 rounded-xl border border-night-600/70 bg-night-900/60 px-2.5 py-2 text-xs leading-relaxed text-mist-300">
                        <span className="font-semibold text-mist-400">{tr('Personal message: ', 'ব্যক্তিগত বার্তা: ')}</span>
                        {c.message}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Add / Edit Contact Form */}
            <div className="rounded-2xl border border-night-600/80 bg-night-950/35 p-3.5">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-glow-300">
                  {editingContactId ? tr('Edit trusted person', 'বিশ্বস্ত ব্যক্তি সম্পাদনা করুন') : tr('Add a trusted person', 'বিশ্বস্ত ব্যক্তি যোগ করুন')}
                </p>
                {editingContactId && (
                  <button
                    type="button"
                    onClick={resetContactForm}
                    className="inline-flex min-h-11 items-center text-xs text-mist-400 underline hover:text-mist-100"
                  >
                    {tr('Cancel edit', 'সম্পাদনা বাতিল করুন')}
                  </button>
                )}
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-xs text-mist-400">{tr('Name *', 'নাম *')}</span>
                  <input
                    id="settings-contact-name"
                    aria-required="true"
                    aria-invalid={contactsErrorField === 'name' ? true : undefined}
                    aria-describedby={contactsErrorField === 'name' ? 'settings-contact-error' : undefined}
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder={tr('e.g. Mom, Ali', 'যেমন: মা, আলি')}
                    aria-label={tr('Trusted contact name', 'বিশ্বস্ত যোগাযোগের নাম')}
                    enterKeyHint="next"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-mist-400">{tr('Relation (optional)', 'সম্পর্ক (ঐচ্ছিক)')}</span>
                  <input
                    value={contactRelation}
                    onChange={(e) => setContactRelation(e.target.value)}
                    placeholder={tr('e.g. Mother, Friend', 'যেমন: মা, বন্ধু')}
                    aria-label={tr('Trusted contact relation', 'বিশ্বস্ত যোগাযোগের সম্পর্ক')}
                    enterKeyHint="next"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-mist-400">{tr('Phone / WhatsApp', 'ফোন / WhatsApp')}</span>
                  <input
                    id="settings-contact-phone"
                    type="tel"
                    aria-invalid={contactsErrorField === 'phone-or-email' ? true : undefined}
                    aria-describedby={contactsErrorField === 'phone-or-email' ? 'settings-contact-error' : undefined}
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder={tr('e.g. +8801...', 'যেমন: +8801...')}
                    aria-label={tr('Trusted contact phone', 'বিশ্বস্ত যোগাযোগের ফোন')}
                    inputMode="tel"
                    enterKeyHint="next"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-mist-400">{tr('Email (optional)', 'ইমেইল (ঐচ্ছিক)')}</span>
                  <input
                    id="settings-contact-email"
                    type="email"
                    aria-invalid={contactsErrorField === 'email' || contactsErrorField === 'phone-or-email' ? true : undefined}
                    aria-describedby={contactsErrorField === 'email' || contactsErrorField === 'phone-or-email' ? 'settings-contact-error' : undefined}
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="name@example.com"
                    aria-label={tr('Trusted contact email', 'বিশ্বস্ত যোগাযোগের ইমেইল')}
                    inputMode="email"
                    enterKeyHint="done"
                  />
                </label>
              </div>

              <div className="mt-2.5">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="contact-custom-msg" className="text-xs text-mist-400">
                    {tr('Message for this person (optional)', 'এই ব্যক্তির জন্য বার্তা (ঐচ্ছিক)')}
                  </label>
                  {contactMessage.trim() && (
                    <button
                      type="button"
                      onClick={() => setContactMessage('')}
                      className="inline-flex min-h-11 items-center text-xs text-rosesoft-300 underline"
                    >
                      {tr('Clear message', 'বার্তা মুছুন')}
                    </button>
                  )}
                </div>
                <div className="mb-1.5 flex flex-wrap gap-1.5">
                  {DEFAULT_SUPPORT_MESSAGES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setContactMessage(supportMessageText(tpl, language))}
                      className="inline-flex min-h-11 items-center rounded-full border border-night-600 px-3 py-1 text-xs font-medium text-mist-300 hover:border-glow-400/50 hover:text-mist-100"
                    >
                      + {supportMessageLabel(tpl, language)}
                    </button>
                  ))}
                </div>
                <textarea
                  id="contact-custom-msg"
                  rows={2}
                  maxLength={500}
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  placeholder={tr("Optional personal note sent when you reach this person (e.g. Mom, I'm having a panic wave right now, please call me).", "এই ব্যক্তির সঙ্গে যোগাযোগের সময় পাঠানো ঐচ্ছিক ব্যক্তিগত নোট (যেমন: মা, আমার এখন প্যানিকের ঢেউ আসছে, দয়া করে আমাকে কল করো)।")}
                  aria-label={tr('Personal message for this trusted person', 'এই বিশ্বস্ত ব্যক্তির জন্য ব্যক্তিগত বার্তা')}
                />
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <PrimaryButton
                  onClick={() => void saveContactForm()}
                  disabled={contactBusy}
                >
                  {contactBusy
                    ? tr('Saving…', 'সংরক্ষণ হচ্ছে…')
                    : editingContactId
                      ? tr('Save contact changes', 'যোগাযোগের পরিবর্তন সংরক্ষণ করুন')
                      : tr('Add trusted contact', 'বিশ্বস্ত যোগাযোগ যোগ করুন')}
                </PrimaryButton>
                {editingContactId && (
                  <GhostButton onClick={resetContactForm}>{tr('Cancel', 'বাতিল করুন')}</GhostButton>
                )}
              </div>
            </div>

            {contactsStatus && (
              <p role="status" className="mt-2 text-sm text-glow-300">
                {contactsStatus}
              </p>
            )}
            {contactsError && (
              <p
                id="settings-contact-error"
                role={contactsErrorField ? undefined : 'alert'}
                className="mt-2 text-sm text-rosesoft-300"
              >
                {contactsError}
              </p>
            )}

            {/* Reusable messages for trusted circle */}
            <div className="mt-4 border-t border-night-600/70 pt-4">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-mist-400">
                {tr('Saved messages for trusted person', 'বিশ্বস্ত ব্যক্তির জন্য সংরক্ষিত বার্তা')}
              </p>
              <p className="mb-3 text-xs leading-relaxed text-mist-400">
                {tr(
                  'Custom one-tap messages for “Reach someone”.',
                  '“কারো সঙ্গে যোগাযোগ করুন”-এর জন্য নিজের এক-ট্যাপ বার্তা।',
                )}
              </p>

              {customMessages.length > 0 && (
                <div className="mb-3 grid gap-2 lg:grid-cols-2">
                  {customMessages.map((item, itemIdx) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-2 rounded-2xl border border-night-600/80 bg-night-950/45 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-glow-300">{supportMessageLabel(item, language, itemIdx)}</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-mist-300">{supportMessageText(item, language)}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void removeCustomSupportMessage(item.id)}
                        aria-label={tr(`Remove saved message ${item.label}`, `সংরক্ষিত বার্তা সরান: ${supportMessageLabel(item, language, itemIdx)}`)}
                        className="min-h-11 shrink-0 rounded-lg px-2.5 text-xs text-rosesoft-300 hover:bg-rosesoft-300/10"
                      >
                        {tr('Remove', 'সরান')}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-2xl border border-night-600/70 bg-night-950/30 p-3">
                <div className="grid gap-2">
                  <input
                    value={msgLabel}
                    onChange={(e) => setMsgLabel(e.target.value)}
                    placeholder={tr('Short label (e.g. Need a calm call)', 'ছোট লেবেল (যেমন: শান্ত কল দরকার)')}
                    aria-label={tr('Custom message label', 'নিজের বার্তার লেবেল')}
                    enterKeyHint="done"
                  />
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    placeholder={tr('Write a message you want ready in 1 tap when reaching out…', 'পৌঁছানোর সময় ১ ট্যাপে তৈরি রাখতে চান এমন বার্তা লিখুন…')}
                    aria-label={tr('Custom message text', 'নিজের বার্তার লেখা')}
                  />
                </div>
                <PrimaryButton
                  onClick={() => void addCustomSupportMessage()}
                  disabled={msgBusy}
                  className="mt-2.5"
                >
                  {msgBusy ? tr('Saving…', 'সংরক্ষণ হচ্ছে…') : tr('Add message template', 'বার্তার টেমপ্লেট যোগ করুন')}
                </PrimaryButton>
                {msgFeedback && (
                  <p role="status" className="mt-2 text-xs text-glow-300">
                    {msgFeedback}
                  </p>
                )}
                {msgError && (
                  <p role="alert" className="mt-2 text-xs text-rosesoft-300">
                    {msgError}
                  </p>
                )}
              </div>
            </div>
          </Card>

          {/* Safety plan */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">{tr('Safety plan', 'নিরাপত্তা পরিকল্পনা')}</h3>
            <p className="mb-4 text-xs leading-relaxed text-mist-400">
              {tr(
                'Write this while calm.',
                'শান্ত থাকা অবস্থায় এটি লিখুন।',
              )}
            </p>
            {planEditingPaused && (
              <div className="mb-4 rounded-2xl border border-rosesoft-300/30 p-3">
                <p
                  role={planLoadFailed ? undefined : 'status'}
                  className="text-sm leading-relaxed text-rosesoft-300"
                >
                  {planLoadFailed
                    ? tr(
                        'Your saved safety plan could not be loaded, so editing is paused to avoid overwriting it.',
                        'আপনার সংরক্ষিত নিরাপত্তা পরিকল্পনা লোড করা যায়নি, তাই আগেরটির ওপর লেখা এড়াতে সম্পাদনা থামিয়ে রাখা হয়েছে।',
                      )
                    : tr(
                        'Loading your saved safety plan… editing is paused until it arrives.',
                        'আপনার সংরক্ষিত নিরাপত্তা পরিকল্পনা লোড হচ্ছে… এটি না আসা পর্যন্ত সম্পাদনা থামিয়ে রাখা হয়েছে।',
                      )}
                </p>
                {planLoadFailed && uid && (
                  <GhostButton
                    onClick={() => void loadSafetyPlan(uid)}
                    className="mt-2"
                  >
                    {tr('Try loading again', 'আবার লোড করার চেষ্টা করুন')}
                  </GhostButton>
                )}
              </div>
            )}

            {/* 1. Coping steps list (Add / Edit / Remove) */}
            <div className="mb-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-mist-400">
                {tr(
                  `My coping steps (${stepItems.length})`,
                  `আমার সামলে ওঠার ধাপ (${stepItems.length})`,
                )}
              </p>

              {stepItems.length === 0 ? (
                <p className="mb-3 rounded-2xl border border-dashed border-night-600/80 px-3 py-3 text-xs text-mist-400">
                  {tr(
                    'No coping steps yet. Add one below.',
                    'এখনো কোনো সামলে ওঠার ধাপ নেই। নিচে একটি যোগ করুন।',
                  )}
                </p>
              ) : (
                <ol className="mb-3 grid gap-2 lg:grid-cols-2">
                  {stepItems.map((step, idx) => (
                    <li
                      key={`${idx}-${step.slice(0, 24)}`}
                      className="rounded-2xl border border-night-600/80 bg-night-950/50 p-3"
                    >
                      {editingStepIdx === idx ? (
                        <div className="space-y-2">
                          <textarea
                            rows={3}
                            value={editingStepText}
                            onChange={(e) => setEditingStepText(e.target.value)}
                            disabled={planEditingPaused}
                            aria-label={tr(`Edit coping step ${idx + 1}`, `সামলে ওঠার ধাপ সম্পাদনা করুন: ${idx + 1}`)}
                          />
                          <div className="flex flex-wrap gap-2">
                            <PrimaryButton onClick={() => void saveEditedStep()} disabled={planEditingPaused}>
                              {tr('Save step', 'ধাপ সংরক্ষণ করুন')}
                            </PrimaryButton>
                            <GhostButton
                              onClick={() => {
                                setEditingStepIdx(null);
                                setEditingStepText('');
                              }}
                            >
                              {tr('Cancel', 'বাতিল করুন')}
                            </GhostButton>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-3">
                          <p className="min-w-0 text-sm leading-relaxed text-mist-100">
                            <span className="mr-1.5 font-semibold text-glow-300">{idx + 1}.</span>
                            {step}
                          </p>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStepIdx(idx);
                                setEditingStepText(step);
                              }}
                              disabled={planEditingPaused}
                            aria-label={tr(`Edit coping step ${idx + 1}`, `সামলে ওঠার ধাপ সম্পাদনা করুন: ${idx + 1}`)}
                              className="min-h-11 rounded-lg px-2.5 text-xs font-medium text-glow-300 hover:bg-glow-500/10"
                            >
                              {tr('Edit', 'সম্পাদনা করুন')}
                            </button>
                            <button
                              type="button"
                              onClick={() => void removePlanStep(idx)}
                              disabled={planEditingPaused}
                              aria-label={tr(`Remove coping step ${idx + 1}`, `সামলে ওঠার ধাপ সরান: ${idx + 1}`)}
                              className="min-h-11 rounded-lg px-2.5 text-xs font-medium text-rosesoft-300 hover:bg-rosesoft-300/10"
                            >
                              {tr('Remove', 'সরান')}
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}

              {/* Add coping step form */}
              <div className="rounded-2xl border border-night-600/70 bg-night-950/35 p-3">
                <label
                  htmlFor="new-safety-step"
                  className="mb-1.5 block text-xs font-medium text-mist-400"
                >
                  {tr('Add a coping step', 'সামলে ওঠার ধাপ যোগ করুন')}
                </label>
                <textarea
                  id="new-safety-step"
                  disabled={planEditingPaused}
                  rows={2}
                  value={newStepText}
                  onChange={(e) => setNewStepText(e.target.value)}
                  placeholder={tr('e.g. Breathe in 4s, out 6s; sit somewhere cool and quiet.', 'যেমন: 4s শ্বাস নিন, 6s ছাড়ুন; ঠান্ডা ও নিরিবিলি জায়গায় বসুন।')}
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  <PrimaryButton onClick={() => void addPlanStep()} disabled={planBusy || planEditingPaused}>
                    {planBusy ? tr('Saving…', 'সংরক্ষণ হচ্ছে…') : tr('Add step', 'ধাপ যোগ করুন')}
                  </PrimaryButton>
                </div>

                {SUGGESTED_COPING_STEP_ITEMS.some(
                  (suggestion) =>
                    !stepItems.some(
                      (existing) =>
                        existing.toLowerCase() === suggestion.en.toLowerCase() ||
                        existing === suggestion.bn,
                    ),
                ) && (
                  <div className="mt-3">
                    <p className="mb-1.5 text-xs text-mist-400">{tr('Quick suggestions:', 'দ্রুত পরামর্শ:')}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {SUGGESTED_COPING_STEP_ITEMS.filter(
                        (suggestion) =>
                          !stepItems.some(
                            (existing) =>
                              existing.toLowerCase() ===
                                suggestion.en.toLowerCase() ||
                              existing === suggestion.bn,
                          ),
                      ).map((suggestion) => (
                        <button
                          key={suggestion.en}
                          type="button"
                          disabled={planEditingPaused}
                        onClick={() =>
                          void addPlanStep(tr(suggestion.en, suggestion.bn))
                        }
                          className="inline-flex min-h-11 items-center rounded-full border border-night-600 px-3 py-1 text-left text-xs font-medium text-mist-300 hover:border-glow-400/50 hover:text-mist-100"
                        >
                          + {tr(suggestion.en, suggestion.bn)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 2. Trusted circle summary (no duplicate phone box!) + optional backup notes */}
            <div className="mb-4 rounded-2xl border border-night-600/70 bg-night-950/35 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-mist-400">
                  {tr('Trusted people on your plan', 'আপনার পরিকল্পনায় বিশ্বস্ত ব্যক্তি')}
                </p>
                {!showBackupNotes && (
                  <button
                    type="button"
                    disabled={planEditingPaused}
                    onClick={() => setShowBackupNotes(true)}
                    className="inline-flex min-h-11 items-center text-xs text-glow-300 underline"
                  >
                    {tr('+ Add extra backup contact note', '+ অতিরিক্ত ব্যাকআপ যোগাযোগের নোট যোগ করুন')}
                  </button>
                )}
              </div>
              {trustedList.length > 0 ? (
                <p className="mt-1.5 text-xs leading-relaxed text-mist-300">
                  {tr(
                    'Linked from “Trusted relatives & friends” above:',
                    'উপরে “বিশ্বস্ত আত্মীয় ও বন্ধু” থেকে যুক্ত:',
                  )}{' '}
                  <span className="font-medium text-mist-100">
                    {trustedList
                      .map((c) => `${c.name}${c.relation ? ` (${c.relation})` : ''}`)
                      .join(', ')}
                  </span>
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-mist-400">
                  {tr(
                    'Add people above for 1-tap calls and messages.',
                    '১-ট্যাপ কল ও বার্তার জন্য উপরে ব্যক্তি যোগ করুন।',
                  )}
                </p>
              )}

              {showBackupNotes && (
                <div className="mt-3 border-t border-night-600/60 pt-2.5">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label htmlFor="safety-backup-contacts" className="text-xs text-mist-400">
                      {tr(
                        'Extra backup contact notes (for Print / Copy)',
                        'অতিরিক্ত ব্যাকআপ যোগাযোগের নোট (ছাপা / কপির জন্য)',
                      )}
                    </label>
                    {(contacts.trim() || showBackupNotes) && (
                      <button
                        type="button"
                        disabled={planEditingPaused}
                      onClick={() => void clearBackupNotes()}
                        className="inline-flex min-h-11 items-center text-xs text-rosesoft-300 underline"
                      >
                        {tr('Remove notes', 'নোট সরান')}
                      </button>
                    )}
                  </div>
                  <textarea
                    id="safety-backup-contacts"
                    disabled={planEditingPaused}
                    rows={2}
                    value={contacts}
                    onChange={(e) => setContacts(e.target.value)}
                    placeholder={tr('Optional offline backup numbers or doctor name for printing.', 'ছাপার জন্য ঐচ্ছিক অফলাইন ব্যাকআপ নম্বর বা ডাক্তারের নাম।')}
                  />
                </div>
              )}
            </div>

            {/* 3. Emergency notes list (Add / Remove) */}
            <div className="mb-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-mist-400">
                {tr(
                  `Emergency & doctor notes (${emergencyItems.length})`,
                  `জরুরি ও ডাক্তারের নোট (${emergencyItems.length})`,
                )}
              </p>

              {emergencyItems.length > 0 && (
                <ul className="mb-2.5 grid gap-2 lg:grid-cols-2">
                  {emergencyItems.map((note, idx) => (
                    <li
                      key={`${idx}-${note.slice(0, 24)}`}
                      className="rounded-2xl border border-night-600/80 bg-night-950/50 px-3 py-2.5"
                    >
                      {editingEmergencyIdx === idx ? (
                        <div className="space-y-2">
                          <input
                            value={editingEmergencyText}
                            onChange={(e) => setEditingEmergencyText(e.target.value)}
                            enterKeyHint="done"
                            disabled={planEditingPaused}
                            aria-label={tr(`Edit emergency note ${idx + 1}`, `জরুরি নোট সম্পাদনা করুন: ${idx + 1}`)}
                          />
                          <div className="flex flex-wrap gap-2">
                            <PrimaryButton onClick={() => void saveEditedEmergencyItem()} disabled={planEditingPaused}>
                              {tr('Save note', 'নোট সংরক্ষণ করুন')}
                            </PrimaryButton>
                            <GhostButton
                              onClick={() => {
                                setEditingEmergencyIdx(null);
                                setEditingEmergencyText('');
                              }}
                            >
                              {tr('Cancel', 'বাতিল করুন')}
                            </GhostButton>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <p className="min-w-0 text-sm text-mist-100">{note}</p>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingEmergencyIdx(idx);
                                setEditingEmergencyText(note);
                              }}
                              disabled={planEditingPaused}
                            aria-label={tr(`Edit emergency note ${idx + 1}`, `জরুরি নোট সম্পাদনা করুন: ${idx + 1}`)}
                              className="min-h-11 rounded-lg px-2.5 text-xs font-medium text-glow-300 hover:bg-glow-500/10"
                            >
                              {tr('Edit', 'সম্পাদনা করুন')}
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeEmergencyItem(idx)}
                              disabled={planEditingPaused}
                              aria-label={tr(`Remove emergency note ${idx + 1}`, `জরুরি নোট সরান: ${idx + 1}`)}
                              className="min-h-11 rounded-lg px-2.5 text-xs font-medium text-rosesoft-300 hover:bg-rosesoft-300/10"
                            >
                              {tr('Remove', 'সরান')}
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  value={newEmergencyText}
                  onChange={(e) => setNewEmergencyText(e.target.value)}
                  placeholder={tr('e.g. National emergency: 999 or nearest hospital', 'যেমন: জাতীয় জরুরি: 999 বা কাছের হাসপাতাল')}
                  disabled={planEditingPaused}
                  aria-label={tr('Add emergency note', 'জরুরি নোট যোগ করুন')}
                  enterKeyHint="done"
                />
                <GhostButton
                  disabled={planEditingPaused}
                  onClick={() => void addEmergencyItem()}
                  className="sm:w-auto sm:shrink-0"
                >
                  {tr('Add note', 'নোট যোগ করুন')}
                </GhostButton>
              </div>
            </div>

            {showBackupNotes && (
              <PrimaryButton onClick={() => void savePlan()} disabled={planBusy || planEditingPaused} className="mb-2">
                {planBusy ? tr('Saving…', 'সংরক্ষণ হচ্ছে…') : tr('Save safety plan', 'নিরাপত্তা পরিকল্পনা সংরক্ষণ করুন')}
              </PrimaryButton>
            )}

            <label className="mb-2 flex items-start gap-2 text-xs leading-relaxed text-mist-300">
              <input
                type="checkbox"
                checked={includePlanContacts}
                onChange={(e) => setIncludePlanContacts(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                {tr(
                  "Print/copy includes your trusted people's names and phone numbers so the plan works offline. Only print or share it where you are comfortable with those numbers being seen.",
                  'প্রিন্ট/কপিতে বিশ্বস্ত মানুষদের নাম ও ফোন নম্বর থাকবে, যাতে পরিকল্পনাটি অফলাইনেও কাজ করে। যেখানে এই নম্বরগুলো দেখা যাওয়ায় আপনি স্বস্তি বোধ করেন, শুধু সেখানেই প্রিন্ট বা শেয়ার করুন।',
                )}
              </span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <GhostButton onClick={printPlan} disabled={planEditingPaused}>{tr('Print', 'ছাপুন')}</GhostButton>
              <GhostButton onClick={() => void copyPlan()} disabled={planEditingPaused}>{tr('Copy as text', 'টেক্সট হিসেবে কপি করুন')}</GhostButton>
            </div>

            {!isSafetyPlanEmpty(currentPlan()) && (
              <div className="mt-2">
                {!confirmClearPlan ? (
                  <GhostButton danger disabled={planEditingPaused} onClick={() => setConfirmClearPlan(true)}>
                    {tr('Remove entire safety plan', 'পুরো নিরাপত্তা পরিকল্পনা সরান')}
                  </GhostButton>
                ) : (
                  <div className="rounded-2xl border border-rosesoft-300/30 p-3">
                    <p className="mb-2 text-xs text-rosesoft-300">
                      {tr(
                        'Clear all coping steps and notes from your safety plan?',
                        'আপনার নিরাপত্তা পরিকল্পনা থেকে সব সামলে ওঠার ধাপ ও নোট মুছে ফেলবেন?',
                      )}
                    </p>
                    <div className="flex gap-2">
                      <GhostButton onClick={() => setConfirmClearPlan(false)}>
                        {tr('Cancel', 'বাতিল করুন')}
                      </GhostButton>
                      <GhostButton danger disabled={planEditingPaused} onClick={() => void clearEntirePlan()}>
                        {tr('Yes, clear safety plan', 'হ্যাঁ, নিরাপত্তা পরিকল্পনা মুছুন')}
                      </GhostButton>
                    </div>
                  </div>
                )}
              </div>
            )}

            <p className="mt-2 text-xs leading-relaxed text-mist-400">
              {tr(
                'Print and copy include the steps and notes on this device.',
                'ছাপা ও কপিতে এই ডিভাইসের ধাপ ও নোট থাকে।',
              )}
            </p>
            {planError && (
              <p role="alert" className="mt-2 text-sm text-rosesoft-300">
                {planError}
              </p>
            )}
            {planMsg && (
              <p role="status" className="mt-2 text-sm text-glow-300">
                {planMsg}
              </p>
            )}
            {planLastSavedAt !== null && (
              <p className="mt-2 text-xs text-mist-400">
                {tr('Last saved', 'শেষ সংরক্ষিত')}:{' '}
                <time dateTime={new Date(planLastSavedAt).toISOString()}>
                  {new Intl.DateTimeFormat(
                    language === 'bn' ? 'bn-BD' : 'en-GB',
                    { dateStyle: 'medium', timeStyle: 'short' },
                  ).format(planLastSavedAt)}
                </time>
              </p>
            )}
          </Card>

          {/* F31/F39 free alternatives: local summary + care-partner
              cards (print/copy/download), no share-link backend. */}
          <ShareCards uid={uid} plan={currentPlan()} trustedList={trustedList} />

          <SettingsSectionHeading
            id="settings-data"
            title={tr('Data & account', 'ডেটা ও অ্যাকাউন্ট')}
          />
          {/* Data controls */}
          <Suspense fallback={null}>
            <ClinicianSharePanel />
          </Suspense>

          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">{tr('Your data', 'আপনার ডেটা')}</h3>
            <p className="mb-3 text-xs leading-relaxed text-mist-400">
              {uid
                ? tr(
                    'Stored under your account only. Deletion is permanent.',
                    'শুধু আপনার অ্যাকাউন্টেই সংরক্ষিত। মোছা স্থায়ী।',
                  )
                : tr(
                    'Guest data is stored on this device only. It is not moved into an account if you sign in. Deletion is permanent.',
                    'অতিথি ডেটা শুধু এই ডিভাইসেই সংরক্ষিত। সাইন ইন করলে তা কোনো অ্যাকাউন্টে চলে যায় না। মোছা স্থায়ী।',
                  )}
            </p>
            <div className="space-y-2">
              <div className="grid gap-2 sm:grid-cols-2">
                <GhostButton onClick={doExport} disabled={exportBusy}>
                  {exportBusy
                    ? tr('Preparing export…', 'রপ্তানি তৈরি হচ্ছে…')
                    : uid
                      ? tr('Export all data (JSON)', 'সব ডেটা রপ্তানি করুন (JSON)')
                      : tr('Export guest data (JSON)', 'অতিথি ডেটা রপ্তানি করুন (JSON)')}
                </GhostButton>
                <GhostButton onClick={doExportCsv} disabled={!uid || exportBusy}>
                  {tr('Export episodes & mood logs (CSV)', 'এপিসোড ও মেজাজের লগ রপ্তানি করুন (CSV)')}
                </GhostButton>
              </div>
              {!uid && (
                <p className="text-xs leading-relaxed text-mist-400">
                  {tr(
                    'The episodes & mood CSV needs an account. Guest check-ins are included in the guest JSON export above.',
                    'এপিসোড ও মেজাজের CSV-এর জন্য অ্যাকাউন্ট লাগবে। অতিথি চেক-ইন উপরের অতিথি JSON রপ্তানিতে থাকে।',
                  )}
                </p>
              )}
              <label className="block text-sm text-mist-300">
                {tr('Restore from a JSON backup', 'JSON ব্যাকআপ থেকে ফিরিয়ে আনুন')}
                <input
                  type="file"
                  accept="application/json,.json"
                  className="mt-1.5 block w-full text-sm"
                  onChange={(e) => void onImportFile(e.target.files?.[0])}
                />
              </label>
              {importPreview && (
                <div className="rounded-2xl border border-glow-400/30 p-3.5">
                  <p className="mb-2 text-sm leading-relaxed text-mist-100">
                    {tr(
                      `Backup contains: ${
                        [
                          ...Object.entries(importPreview.counts).map(
                            ([k, v]) => `${k}: ${v}`,
                          ),
                          ...(importPreview.localStores.length > 0
                            ? [
                                `on-device data (${importPreview.localStores.join(', ')})`,
                              ]
                            : []),
                        ].join(', ') || 'nothing'
                      }. ${
                        uid
                          ? 'Restoring merges into your account and will not duplicate records. Anything you deleted after this backup was made stays deleted, unless you explicitly choose to bring it back afterwards.'
                          : 'As a guest, only the on-device data in this backup is restored on this device; account records in it are not restored without signing in. Restoring will not duplicate records.'
                      }`,
                      `ব্যাকআপে আছে: ${
                        [
                          ...Object.entries(importPreview.counts).map(
                            ([k, v]) => `${k}: ${v}`,
                          ),
                          ...(importPreview.localStores.length > 0
                            ? [
                                `ডিভাইসের ডেটা (${importPreview.localStores.join(', ')})`,
                              ]
                            : []),
                        ].join(', ') || 'কিছুই নেই'
                      }। ${
                        uid
                          ? 'ফিরিয়ে আনলে আপনার অ্যাকাউন্টে মিশে যাবে, রেকর্ড দ্বিগুণ হবে না। এই ব্যাকআপের পরে যা মুছেছেন তা মোছাই থাকবে, পরে নিজে স্পষ্টভাবে ফিরিয়ে আনতে না চাইলে।'
                          : 'অতিথি হিসেবে এই ব্যাকআপের শুধু ডিভাইসের ডেটা এই ডিভাইসে ফিরিয়ে আনা হবে; সাইন ইন ছাড়া এতে থাকা অ্যাকাউন্ট রেকর্ড ফিরিয়ে আনা হবে না। ফিরিয়ে আনলে রেকর্ড দ্বিগুণ হবে না।'
                      }`,
                    )}
                  </p>
                  <div className="flex gap-2">
                    <GhostButton onClick={() => setImportPreview(null)}>{tr('Cancel', 'বাতিল করুন')}</GhostButton>
                    <PrimaryButton onClick={() => void doImport()} disabled={exportBusy}>
                      {exportBusy ? tr('Restoring…', 'ফিরিয়ে আনা হচ্ছে…') : tr('Restore backup', 'ব্যাকআপ ফিরিয়ে আনুন')}
                    </PrimaryButton>
                  </div>
                </div>
              )}
              {importMsg && <p role="status" className="text-sm text-glow-300">{importMsg}</p>}
              {pendingResurrect && (
                <div className="rounded-2xl border border-rosesoft-300/30 p-3.5">
                  <p className="mb-2 text-sm leading-relaxed text-mist-100">
                    {tr(
                      `${pendingResurrect.skippedDeleted} deleted item${pendingResurrect.skippedDeleted === 1 ? ' was' : 's were'} left out. Restoring ${pendingResurrect.skippedDeleted === 1 ? 'it' : 'them'} will bring back data you deleted after this backup. Only do this if that is what you want.`,
                      `${pendingResurrect.skippedDeleted}টি মোছা আইটেম বাদ রাখা হয়েছে। সেগুলো ফিরিয়ে আনলে এই ব্যাকআপের পরে মোছা ডেটা ফিরে আসবে। শুধু সত্যিই চাইলে তবেই করুন।`,
                    )}
                  </p>
                  <div className="flex gap-2">
                    <GhostButton
                      onClick={() => setPendingResurrect(null)}
                      disabled={exportBusy}
                    >
                      {tr('Keep them deleted', 'মোছাই রাখুন')}
                    </GhostButton>
                    <PrimaryButton
                      onClick={() => void restoreDeletedAnyway()}
                      disabled={exportBusy}
                    >
                      {exportBusy ? tr('Restoring…', 'ফিরিয়ে আনা হচ্ছে…') : tr('Restore deleted items anyway', 'তবুও মোছা আইটেম ফিরিয়ে আনুন')}
                    </PrimaryButton>
                  </div>
                </div>
              )}
              {exportError && (
                <p role="alert" className="text-sm text-rosesoft-300">
                  {exportError}
                </p>
              )}
              {exportMsg && (
                <p role="status" className="text-sm text-glow-300">
                  {exportMsg}
                </p>
              )}
              {!confirmWipe ? (
                <GhostButton danger onClick={() => setConfirmWipe(true)}>
                  {uid
                    ? tr('Delete all my data…', 'আমার সব ডেটা মুছুন…')
                    : tr(
                        'Delete guest data on this device…',
                        'এই ডিভাইসের অতিথি ডেটা মুছুন…',
                      )}
                </GhostButton>
              ) : (
                <div className="rounded-2xl border border-rosesoft-300/30 p-3.5">
                  <p className="mb-3 text-sm leading-relaxed text-rosesoft-300">
                    {uid
                      ? tr(
                          'This permanently deletes every journal entry, episode, note and message. This cannot be undone.',
                          'এটি প্রতিটি জার্নাল এন্ট্রি, এপিসোড, নোট ও বার্তা স্থায়ীভাবে মুছে ফেলে। এটি ফেরানো যাবে না।',
                        )
                      : tr(
                          'This permanently deletes the guest data saved on this device — check-ins, medicine list, contacts and guest settings. Account data on this device, and device language and appearance, are not deleted. This cannot be undone.',
                          'এটি এই ডিভাইসে সংরক্ষিত অতিথি ডেটা স্থায়ীভাবে মুছে ফেলে — চেক-ইন, ওষুধের তালিকা, কন্টাক্ট ও অতিথি সেটিংস। এই ডিভাইসের অ্যাকাউন্ট ডেটা এবং ডিভাইসের ভাষা ও রূপ মোছা হবে না। এটি ফেরানো যাবে না।',
                        )}
                  </p>
                  <p className="mb-1.5 text-xs text-mist-400">
                    {tr('Type', 'নিশ্চিত করতে')}{' '}
                    <span className="font-semibold text-mist-100">DELETE</span>{' '}
                    {tr('to confirm.', 'লিখুন।')}
                  </p>
                  <input
                    type="text"
                    value={wipeWord}
                    onChange={(event) => setWipeWord(event.target.value)}
                    placeholder="DELETE"
                    enterKeyHint="done"
                    autoComplete="off"
                    spellCheck={false}
                    className="mb-3 w-full"
                  />
                  <div className="flex gap-2">
                    <GhostButton
                      disabled={wipeBusy}
                      onClick={() => {
                        setConfirmWipe(false);
                        setWipeWord('');
                        setWipeError('');
                      }}
                    >
                      {tr('Cancel', 'বাতিল করুন')}
                    </GhostButton>
                    <button
                      onClick={doWipe}
                      disabled={wipeWord !== 'DELETE' || wipeBusy}
                      className="w-full rounded-2xl bg-rosesoft-300 px-4 py-2.5 text-sm font-semibold text-on-accent hover:bg-rosesoft-300/85 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {wipeBusy
                        ? tr('Deleting…', 'মোছা হচ্ছে…')
                        : uid
                          ? tr('Yes, delete everything', 'হ্যাঁ, সবকিছু মুছুন')
                          : tr('Yes, delete guest data', 'হ্যাঁ, অতিথি ডেটা মুছুন')}
                    </button>
                  </div>
                  {wipeError && (
                    <p role="alert" className="mt-3 text-sm text-rosesoft-300">
                      {wipeError}
                    </p>
                  )}
                </div>
              )}
            </div>
          </Card>

          {/* On-device storage health (#515): usage + eviction
              protection, requested only from its explicit button. */}
          <StorageHealthCard />

          <Suspense fallback={null}>
            <SecureExportCard uid={uid} />
          </Suspense>

          {/* Disclaimer + Account */}
          <Card>
            <h3 className="mb-2 font-display text-lg text-mist-50">{tr('Important', 'গুরুত্বপূর্ণ')}</h3>
            <p className="text-sm leading-relaxed text-mist-300">
              {tr(
                'This app is a personal support tool. It is not medical advice, not a diagnosis, and not a replacement for professional treatment. If you notice new or severe physical symptoms, seek urgent medical evaluation rather than assuming they are anxiety.',
                'এই অ্যাপটি ব্যক্তিগত সহায়তার একটি টুল। এটি চিকিৎসা পরামর্শ নয়, রোগ নির্ণয় নয় এবং পেশাদার চিকিৎসার বিকল্পও নয়। নতুন বা গুরুতর শারীরিক লক্ষণ দেখলে উদ্বেগ ধরে না নিয়ে জরুরি চিকিৎসা মূল্যায়ন নিন।',
              )}
            </p>
          </Card>

          <Card>
            {user ? (
              <>
                <p className="mb-1 text-sm text-mist-400">{tr('Signed in as', 'সাইন ইন করা আছে')}</p>
                <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p className="break-all text-sm font-medium text-mist-100">
                    {user.email
                      ? emailRevealed
                        ? user.email
                        : maskEmail(user.email)
                      : null}
                  </p>
                  {user.email && (
                    <button
                      type="button"
                      onClick={() => setEmailRevealed((shown) => !shown)}
                      aria-pressed={emailRevealed}
                      aria-label={
                        emailRevealed
                          ? tr('Hide email address', 'ইমেইল ঠিকানা লুকান')
                          : tr('Show email address', 'ইমেইল ঠিকানা দেখান')
                      }
                      className="min-h-11 rounded-full px-2 text-sm font-medium text-mist-300 underline decoration-mist-500 underline-offset-4 hover:text-mist-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mist-100"
                    >
                      {emailRevealed ? tr('Hide', 'লুকান') : tr('Show', 'দেখান')}
                    </button>
                  )}
                </div>
                <GhostButton onClick={() => void handleSignOut()} disabled={signingOut}>
                  {signingOut ? tr('Signing out…', 'সাইন আউট হচ্ছে…') : tr('Sign out', 'সাইন আউট করুন')}
                </GhostButton>
                {signOutError && (
                  <p role="alert" className="mt-2 text-xs leading-relaxed text-rosesoft-300">{signOutError}</p>
                )}
              </>
            ) : (
              <>
                <p className="mb-4 text-sm leading-relaxed text-mist-300">
                  {tr(
                    'You are browsing as a guest. Sign in to sync settings and data across devices.',
                    'আপনি অতিথি হিসেবে দেখছেন। সেটিংস ও ডেটা সব ডিভাইসে সিঙ্ক করতে সাইন ইন করুন।',
                  )}
                </p>
                {onSignIn && (
                  <GhostButton onClick={onSignIn}>{tr('Sign in', 'সাইন ইন করুন')}</GhostButton>
                )}
              </>
            )}
            {user && (
            <div className="mt-5 rounded-2xl border border-rosesoft-300/30 p-3.5">
              <h4 className="mb-1 text-sm font-semibold text-rosesoft-300">{tr('Delete my account', 'আমার অ্যাকাউন্ট মুছুন')}</h4>
              <p className="mb-3 text-xs leading-relaxed text-mist-400">
                {tr(
                  'First we verify it is you — your password, or a sign-in prompt for Google/GitHub. Only after that succeeds are your stored data and then the account itself deleted. If verification fails, nothing is deleted. This cannot be undone.',
                  'প্রথমে আমরা যাচাই করি আপনি-ই কিনা — আপনার পাসওয়ার্ড, বা Google/GitHub-এর সাইন-ইন প্রম্পট দিয়ে। তা সফল হলেই আপনার সংরক্ষিত ডেটা ও তারপর অ্যাকাউন্টটি মোছা হয়। যাচাই ব্যর্থ হলে কিছুই মোছা হয় না। এটি ফেরানো যাবে না।',
                )}
              </p>
              <input
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder={tr('Your password (email sign-in only)', 'আপনার পাসওয়ার্ড (শুধু ইমেইল সাইন-ইনের জন্য)')}
                autoComplete="current-password"
                aria-label={tr('Your password', 'আপনার পাসওয়ার্ড')}
                enterKeyHint="done"
                className="mb-2 w-full"
              />
              <input
                type="text"
                value={deleteWord}
                onChange={(e) => setDeleteWord(e.target.value)}
                placeholder={tr('Type DELETE to confirm', 'নিশ্চিত করতে DELETE লিখুন')}
                autoComplete="off"
                spellCheck={false}
                aria-label={tr('Type DELETE to confirm account deletion', 'অ্যাকাউন্ট মোছা নিশ্চিত করতে DELETE লিখুন')}
                enterKeyHint="done"
                className="mb-3 w-full"
              />
              <button
                type="button"
                onClick={() => void doDeleteAccount()}
                disabled={deleteWord !== 'DELETE' || deleteBusy}
                className="w-full rounded-2xl bg-rosesoft-300 px-4 py-2.5 text-sm font-semibold text-on-accent hover:bg-rosesoft-300/85 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {deleteBusy ? tr('Deleting…', 'মোছা হচ্ছে…') : tr('Delete my account permanently', 'আমার অ্যাকাউন্ট স্থায়ীভাবে মুছুন')}
              </button>
              {deleteError && <p role="alert" className="mt-3 text-sm text-rosesoft-300">{deleteError}</p>}
            </div>
            )}
          </Card>
        </div>
      </div>

    </Screen>
  );
}
