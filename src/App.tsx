/**
 * App shell: auth gating, bottom tab navigation, Panic Mode overlay,
 * and a floating "need help now" button visible on every screen.
 * Also listens for emergency alert events.
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import AuthScreen from './components/AuthScreen';
import { needsEmailVerification } from './lib/emailVerification';
import TabBar from './components/TabBar';
import { AppearanceProvider } from './context/AppearanceContext';
import { IslamicComfortProvider } from './context/IslamicComfortContext';
import { LanguageProvider, useLanguage } from './i18n/LanguageContext';
import AppHeader from './components/AppHeader';
import { CrisisFallback, LogoMark, SkeletonCard } from './components/ui';
import type { MoreView, TabId } from './types';
import { EmergencyNotification } from './components/EmergencyNotification';
import {
  readCheckInReminder,
  useCheckInReminder,
} from './hooks/useCheckInReminder';
import { useModalDialog } from './hooks/useModalDialog';
import { useRoutineReminders } from './hooks/useRoutineReminders';
import {
  buildReminderNotification,
  isDiscreetPayloadSafe,
} from './lib/reminderSettings';
import {
  SNOOZE_MINUTES,
  logOccurrence,
  routineJobId,
  snoozeOccurrence,
  type RoutineOccurrence,
} from './lib/routine';
import {
  DATA_SCOPE_CHANGED_EVENT,
  getActiveDataScope,
  purgeCompanionCaches,
  type DataScope,
} from './lib/dataStores';
import OfflineNotice from './components/OfflineNotice';
import FeatureUnavailable from './components/FeatureUnavailable';
import { FeatureFlagsProvider, useFeatureFlags } from './context/FeatureFlagsContext';
import type { VoiceNavTarget } from './lib/voiceNavigation';
import { isDataSaverOn, openCrisisPage } from './lib/dataSaver';
import AppFooter from './components/AppFooter';
import ErrorBoundary from './components/ErrorBoundary';
import { useDocumentTitle } from './hooks/useDocumentTitle';
import { useKeyboardViewport } from './hooks/useKeyboardViewport';
import { screenTitleKey } from './lib/screenTitle';
import {
  PIN_LOCK_EVENT,
  clearPin,
  hasPin,
  isPinIdleExpired,
  isUnlockedForSession,
  lockNow,
  markUnlocked,
  touchPinActivity,
} from './lib/pinLock';
import { isAdminLocation } from './lib/admin';
import { isAboutLocation } from './lib/aboutRoute';
import { isHelpLocation } from './lib/helpRoute';
import {
  isShareLocation,
  roleHomeFromLocation,
  wantsCommunityDeepLink,
  wantsCompanionDeepLink,
  wantsPanicDeepLink,
  wantsSkillsPathDeepLink,
} from './lib/appRoutes';
import {
  homeHashForRole,
  isProfessionalRole,
  type UserRole,
} from './lib/roleProfile';
import type { PracticeTarget } from './features/skillsPath/calmSkillsContent';
import type { CompanionExitKind } from './features/companion/companionTypes';
import { readGuestMode, writeGuestMode } from './lib/guestMode';
import {
  COMPANION_PREFS_CHANGED_EVENT,
  readCompanionEnabled,
} from './lib/companionEnabled';
import GuestSignInPrompt from './components/GuestSignInPrompt';
import KeyboardShortcutHelp from './components/KeyboardShortcutHelp';
import { runScreenTransition, skipScreenTransition } from './lib/viewTransition';
import {
  ONBOARDING_REPLAY_EVENT,
  isNewToDevice,
  markOnboardingSeen,
} from './lib/onboarding';

// Heavier screens (including the signed-in Dashboard, which pulls in
// Firestore) are split into their own chunks and only downloaded when
// first opened, so the sign-in/guest first screen ships less JS (#123).
const Dashboard = lazy(() => import('./components/Dashboard'));
// Doctor/psychologist home: lazy like Dashboard so patient/guest
// first paint never downloads the professional profile view.
const RoleHome = lazy(() => import('./components/RoleHome'));
// #455 voice navigation UI: lazy so the opt-in (default off) feature
// stays out of the entry chunk.
const VoiceNav = lazy(() => import('./components/VoiceNav'));
const VerifyEmailScreen = lazy(() => import('./components/VerifyEmailScreen'));
const PinLockScreen = lazy(() => import('./components/PinLockScreen'));
const PanicMode = lazy(() => import('./components/PanicMode'));
const EpisodeTracker = lazy(() => import('./components/EpisodeTracker'));
const DailyCheckIn = lazy(() => import('./components/DailyCheckIn'));
const RoutineReminders = lazy(() => import('./components/RoutineReminders'));
const FaithCorner = lazy(() => import('./components/FaithCorner'));
const LearningLibrary = lazy(() => import('./components/LearningLibrary'));
const PracticeStudio = lazy(() => import('./components/PracticeStudio'));
const Settings = lazy(() => import('./components/Settings'));
const ThoughtJournal = lazy(() => import('./components/ThoughtJournal'));
const AIChat = lazy(() => import('./components/AIChat'));
const EmergencyMap = lazy(() =>
  import('./components/EmergencyMap').then((m) => ({ default: m.EmergencyMap })),
);
const AdminConsole = lazy(() => import('./components/AdminConsole'));
const AboutPage = lazy(() => import('./components/AboutPage'));
const HelpCentre = lazy(() => import('./components/HelpCentre'));
const SharePacketViewer = lazy(() => import('./components/SharePacketViewer'));
const ShareImportStaging = lazy(
  () => import('./components/ShareImportStaging'),
);
const CalmSetupScreen = lazy(() => import('./components/CalmSetup'));
// Accessibility profile (F12, #375): mirrors sensory switches onto
// <html> data attributes; lazy, renders nothing.
const AccessibilityProfileApplier = lazy(
  () => import('./components/AccessibilityProfileApplier'),
);
// First-run onboarding (#202): lazy so returning users never
// download it; shown once per device, replayable from Settings.
const Onboarding = lazy(() => import('./components/Onboarding'));
// Slow-connection suggestion (#388) is not first-paint critical, so it
// stays out of the entry chunk; the preference check itself is tiny.
const DataSaverSuggestion = lazy(() =>
  import('./components/DataSaver').then((m) => ({
    default: m.DataSaverSuggestion,
  })),
);
// AI companion (Joya/Joy): guest-accessible own lazy screen, entered
// from Chat, Calm space and Settings, plus the ?companion=1 deep
// link. Lazy so companion code/assets stay out of the entry chunk
// and the precache (see src/pwa/precache.ts guard).
const CompanionHost = lazy(
  () => import('./features/companion/CompanionHost'),
);
// Community (/?community=1): signed-in viewers use the live Firestore
// backend; guests keep the device-local prototype. Lazy-loaded and
// excluded from the SW precache (see src/pwa/precache.ts guard).
const CommunityHost = lazy(
  () => import('./features/community/CommunityHost'),
);
// Calm Skills Path (/?skills=1): 14-day guided CBT-style journey,
// lazy-loaded and guest-accessible (no duplicate practice engines).
const CalmSkillsPath = lazy(
  () => import('./features/skillsPath/CalmSkillsPath'),
);

/** Single rollback flag for the Community route. */
export const COMMUNITY_ENABLED = true;

/**
 * Single rollback flag for the companion: set to false and every
 * entry point (Chat card, Calm space button, Settings card) plus
 * the in-app screen and the ?companion=1 deep link disappear,
 * because entry components only render their entry when App passes
 * them the onOpenCompanion callback. Nothing else changes.
 */
export const COMPANION_ENABLED = true;

function LoadingFallback() {
  const { tr } = useLanguage();
  return (
    <div role="status" aria-label={tr('Loading', 'লোড হচ্ছে')} className="mx-auto max-w-3xl px-4 pt-10 lg:max-w-5xl xl:max-w-6xl">
      <div className="mb-6 flex items-center gap-3">
        <LogoMark size="md" />
        <p className="text-mist-500 text-sm">{tr('Settling into your space…', 'আপনার জায়গায় গুছিয়ে নেওয়া হচ্ছে…')}</p>
      </div>
      <div className="space-y-3">
        <SkeletonCard lines={3} />
        <SkeletonCard lines={2} />
      </div>
    </div>
  );
}

const PANIC_INTENT_KEY = 'psw_panic_intent';

function readPanicIntent(): boolean {
  try { return sessionStorage.getItem(PANIC_INTENT_KEY) === '1'; } catch { return false; }
}

function Shell() {
  // Shared mobile-keyboard viewport vars + data-keyboard-open (#338).
  useKeyboardViewport();
  const { user, loading, authError, logOut, roleProfile, roleLoading } =
    useAuth();
  const { t, tr, language } = useLanguage();
  const featureFlags = useFeatureFlags();
  const [tab, setTab] = useState<TabId>('home');
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreView, setMoreView] = useState<MoreView>(null);
  const [navExpanded, setNavExpanded] = useState(true);
  const [panicOpen, setPanicOpen] = useState(false);
  // Companion is its own full-screen overlay (like Panic Mode), not
  // a tab/moreView: reachable from Chat/Calm/Settings for guests and
  // signed-in users alike, and only rendered inside the main shell
  // below, so the auth/PIN-lock gates above it apply unchanged.
  const [companionOpen, setCompanionOpen] = useState(false);
  // Companion on/off (#209): device-local pref, default on. Off hides
  // every companion entry point + deep link; chat/voice untouched.
  // Settings card stays reachable so it can be turned back on.
  const [companionEnabled, setCompanionEnabled] = useState(() =>
    readCompanionEnabled(getActiveDataScope()),
  );
  useEffect(() => {
    const sync = () => {
      const next = readCompanionEnabled(user?.uid ?? getActiveDataScope());
      setCompanionEnabled(next);
      if (!next) setCompanionOpen(false);
    };
    sync();
    window.addEventListener(COMPANION_PREFS_CHANGED_EVENT, sync);
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, sync);
    return () => {
      window.removeEventListener(COMPANION_PREFS_CHANGED_EVENT, sync);
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, sync);
    };
  }, [user]);
  // Rollback flag off: purge the companion offline pack so cached
  // URLs cannot reveal a previous companion/language choice.
  useEffect(() => {
    if (!COMPANION_ENABLED) void purgeCompanionCaches();
  }, []);
  const [neutralOpen, setNeutralOpen] = useState(false);
  // Onboarding (#202): once per device for genuinely new devices
  // (prior guest/language/appearance signals count as existing
  // users). Rendered only inside the main shell below, and never
  // over Panic Mode / emergency / companion.
  const [onboardingOpen, setOnboardingOpen] = useState(() =>
    isNewToDevice(),
  );
  useEffect(() => {
    const replay = () => setOnboardingOpen(true);
    window.addEventListener(ONBOARDING_REPLAY_EVENT, replay);
    return () =>
      window.removeEventListener(ONBOARDING_REPLAY_EVENT, replay);
  }, []);
  const [screenAnnouncement, setScreenAnnouncement] = useState('');
  const mainRef = useRef<HTMLElement>(null);
  const prevScreenRef = useRef<string | null>(null);
  const [guestPanicOpen, setGuestPanicOpen] = useState(() => wantsPanicDeepLink() || readPanicIntent());
  // Data-saver crisis mode (#388): when opted in, panic entry points
  // open the standalone text-first page instead of the overlay.
  const openGuestPanic = () => {
    if (isDataSaverOn()) openCrisisPage();
    else setGuestPanicOpen(true);
  };
  useEffect(() => {
    if (guestPanicOpen && isDataSaverOn()) openCrisisPage();
    // Only the initial deep-link/intent opening is redirected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Guest mode: the full shell without an account (Panic Mode,
  // breathing/grounding, games, helplines, hospitals, learning, chat,
  // local contacts, basic settings). Account-only screens show a
  // sign-in prompt instead of dead controls. Persisted so a reload
  // returns to the guest shell; cleared once a verified user is in,
  // so signing out lands on the sign-in screen (guest data itself is
  // never wiped — see lib/guestMode).
  const [guestMode, setGuestMode] = useState(() => readGuestMode());
  // A guest who taps "Sign in" inside the app sees AuthScreen over
  // the guest shell, with a way back.
  const [authOpen, setAuthOpen] = useState(false);
  const isGuest = !user && guestMode && !authOpen;
  const [showEmergencyAlert, setShowEmergencyAlert] = useState(false);
  // Scope-tagged: a due banner belongs to the account/guest scope it
  // fired in. It is cleared on any scope/auth change and its actions
  // re-check the scope, so a previous account's medicine name is
  // never shown to (or logged into) the next scope on this device.
  const [routineDue, setRoutineDue] = useState<{
    occurrence: RoutineOccurrence;
    scope: DataScope;
  } | null>(null);
  const [adminRoute, setAdminRoute] = useState(() => isAdminLocation());
  const [aboutRoute, setAboutRoute] = useState(() => isAboutLocation());
  const [helpRoute, setHelpRoute] = useState(() => isHelpLocation());
  const [shareRoute, setShareRoute] = useState(() => isShareLocation());
  const [companionRoute, setCompanionRoute] = useState(() =>
    wantsCompanionDeepLink(),
  );
  const [communityRoute, setCommunityRoute] = useState(() =>
    wantsCommunityDeepLink(),
  );
  const [skillsRoute, setSkillsRoute] = useState(() =>
    wantsSkillsPathDeepLink(),
  );
  // Role home deep link (#/patient|#/doctor|#/psychologist).
  const [roleRoute, setRoleRoute] = useState<UserRole | null>(() =>
    roleHomeFromLocation(),
  );
  // Set when a deep link named another role and we redirected to
  // this account's own home; shown as a dismissible notice.
  const [roleRedirectFrom, setRoleRedirectFrom] = useState<UserRole | null>(
    null,
  );
  const [practiceLaunch, setPracticeLaunch] = useState<{
    section?: 'all' | 'meditations' | 'techniques' | 'games';
    search?: string;
    seq: number;
  }>({ seq: 0 });
  // Optional device PIN lock (#80): locked on fresh load until unlocked
  // for this tab session. Guest calm tools stay reachable while locked.
  const [pinLocked, setPinLocked] = useState(
    () => hasPin() && !isUnlockedForSession(),
  );

  useEffect(() => {
    if (!wantsPanicDeepLink()) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('panic');
    if (url.hash === '#panic') url.hash = '';
    window.history.replaceState({}, '', url);
  }, []);

  // Reload (incl. offline) while Calm space is open returns to Calm
  // space, not Home: the deep-link param is cleaned above, so persist
  // the intent for this tab session only. Closing clears it.
  useEffect(() => {
    try {
      if (guestPanicOpen) sessionStorage.setItem(PANIC_INTENT_KEY, '1');
      else sessionStorage.removeItem(PANIC_INTENT_KEY);
    } catch { /* private mode: deep link still works for this load */ }
  }, [guestPanicOpen]);

  useEffect(() => {
    const onLockNow = () => {
      setPinLocked(hasPin());
      // Companion must be unreachable while PIN-locked, and must not
      // silently reappear on unlock either.
      setCompanionOpen(false);
    };
    window.addEventListener(PIN_LOCK_EVENT, onLockNow);
    return () => window.removeEventListener(PIN_LOCK_EVENT, onLockNow);
  }, []);

  // PIN idle auto-lock (F18): re-lock an unlocked signed-in session
  // after 15 idle minutes. Panic Mode / emergency alert are exempt —
  // help is never interrupted or blocked — and activity there counts
  // as activity. Guest mode has no PIN session to lock.
  useEffect(() => {
    if (!user || pinLocked || !hasPin()) return;
    const onActivity = () => touchPinActivity();
    const checkIdle = () => {
      if (panicOpen || guestPanicOpen || showEmergencyAlert) {
        touchPinActivity();
        return;
      }
      if (isPinIdleExpired()) {
        lockNow();
        setPinLocked(true);
      }
    };
    window.addEventListener('pointerdown', onActivity);
    window.addEventListener('keydown', onActivity);
    document.addEventListener('visibilitychange', checkIdle);
    const timer = window.setInterval(checkIdle, 30_000);
    return () => {
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
      document.removeEventListener('visibilitychange', checkIdle);
      window.clearInterval(timer);
    };
  }, [user, pinLocked, panicOpen, guestPanicOpen, showEmergencyAlert]);

  useEffect(() => {
    const syncRoute = () => {
      setAdminRoute(isAdminLocation());
      setAboutRoute(isAboutLocation());
      setHelpRoute(isHelpLocation());
      setShareRoute(isShareLocation());
      setCompanionRoute(wantsCompanionDeepLink());
      setCommunityRoute(wantsCommunityDeepLink());
      setSkillsRoute(wantsSkillsPathDeepLink());
      setRoleRoute(roleHomeFromLocation());
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);


  // Role routing: after sign-in, land on the stored role's home
  // (doctor/psychologist -> RoleHome at #/doctor|#/psychologist,
  // patient -> Dashboard at the plain root). A deep link naming a
  // different role redirects to the account's own home with a
  // notice. Guests are untouched: no role, guest shell as before.
  const routedUidRef = useRef<string | null>(null);
  const prevRoleRouteRef = useRef<UserRole | null>(roleRoute);
  useEffect(() => {
    const roleRouteChanged = prevRoleRouteRef.current !== roleRoute;
    prevRoleRouteRef.current = roleRoute;
    if (!user) {
      routedUidRef.current = null;
      return;
    }
    if (
      adminRoute ||
      needsEmailVerification(user) ||
      pinLocked ||
      roleLoading ||
      !roleProfile ||
      roleProfile.uid !== user.uid
    ) {
      return;
    }
    const role = roleProfile.role;
    const replaceRoleHash = () => {
      const url = new URL(window.location.href);
      url.hash = homeHashForRole(role);
      window.history.replaceState(
        {},
        '',
        `${url.pathname}${url.search}${url.hash}`,
      );
      setRoleRoute(role === 'patient' ? null : role);
      prevRoleRouteRef.current = role === 'patient' ? null : role;
    };
    if (roleRoute && roleRoute !== role) {
      // Wrong-role deep link: own home + explanation, never the
      // other role's view.
      replaceRoleHash();
      setRoleRedirectFrom(roleRoute);
      setTab('home');
      setMoreView(null);
      routedUidRef.current = user.uid;
      return;
    }
    if (routedUidRef.current !== user.uid) {
      // First landing for this account in this tab.
      routedUidRef.current = user.uid;
      setTab('home');
      setMoreView(null);
      if (isProfessionalRole(role) && roleRoute !== role) replaceRoleHash();
      if (role === 'patient' && roleRoute === 'patient') replaceRoleHash();
      return;
    }
    if (roleRouteChanged && roleRoute === role) {
      // Own-role deep link opened while already signed in.
      setTab('home');
      setMoreView(null);
      if (role === 'patient') replaceRoleHash();
    }
  }, [user, adminRoute, pinLocked, roleLoading, roleProfile, roleRoute]);

  useEffect(() => {
    if (user && !needsEmailVerification(user)) {
      setAuthOpen(false);
      if (guestMode) {
        writeGuestMode(false);
        setGuestMode(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- guestMode read once per sign-in
  }, [user]);

  useEffect(() => {
    if (user && !adminRoute && !needsEmailVerification(user)) {
      // Firestore-backed directory sync is not needed for the first
      // (sign-in/guest) screen; load it only after sign-in (#123).
      void import('./lib/adminSync')
        .then((m) => m.syncOwnDirectorySummary(user))
        .catch(() => {});
    }
  }, [user, adminRoute]);

  // Local-only reminder; guests who opted in on this device get it too.
  useCheckInReminder(Boolean(user) || isGuest, (settings) => {
    if ('Notification' in window && Notification.permission === 'granted') {
      // F37: discreet by default — generic lock-screen text, detail
      // only inside the app. Payload is audited before it is shown.
      const text = buildReminderNotification(
        'checkin',
        settings.discreet,
        language,
      );
      if (settings.discreet && !isDiscreetPayloadSafe(text)) return;
      const notification = new Notification(text.title, {
        body: text.body,
        tag: 'psw-checkin-reminder',
        lang: language === 'bn' ? 'bn-BD' : 'en',
      });
      notification.onclick = () => {
        window.focus();
        // Never close Panic Mode or an emergency alert from a reminder tap.
        setMoreOpen(false);
        setTab('more');
        setMoreView('checkin');
        notification.close();
      };
    }
  });

  // Medicine/routine reminders: guests included (device-only);
  // signed-in rows sync to the account database. Hidden tab +
  // permission → system notification; visible → in-app banner below.
  // Notification body stays generic: no medicine name on a lock
  // screen (F37 discreet mode is fully generic).
  useRoutineReminders(
    Boolean(user) || isGuest,
    ({ occurrence, notified }) => {
      if (!notified) {
        setRoutineDue({ occurrence, scope: getActiveDataScope() });
      }
    },
    (occurrence) => {
      if (!('Notification' in window) || Notification.permission !== 'granted') {
        return false;
      }
      // F37: never the medicine name/note on a lock screen, in
      // either mode; discreet mode is fully generic. The tag is the
      // job id (includes scheduleVersion) with no sensitive text.
      const discreet = readCheckInReminder().discreet;
      const text = buildReminderNotification('routine', discreet, language);
      if (
        discreet &&
        !isDiscreetPayloadSafe(text, [
          occurrence.item.name,
          occurrence.item.note ?? '',
        ])
      ) {
        return false;
      }
      const notification = new Notification(text.title, {
        body: text.body,
        tag: `psw-routine-${routineJobId(occurrence)}`,
        lang: language === 'bn' ? 'bn-BD' : 'en',
      });
      notification.onclick = () => {
        window.focus();
        // Never close Panic Mode or an emergency alert from a reminder tap.
        setMoreOpen(false);
        // After logout the previous account's detail must not open:
        // only enter the routine screen in a live guest/account
        // scope, otherwise land on the neutral home screen.
        if (user || isGuest) {
          setTab('more');
          setMoreView('routine');
        } else {
          setTab('home');
          setMoreView(null);
        }
        notification.close();
      };
      return true;
    },
  );

  // Drop any due banner the moment the data scope or signed-in
  // identity changes (sign-out, account switch, guest -> sign-in):
  // it names the previous scope's medicine.
  const routineScopeUid = user?.uid ?? null;
  useEffect(() => {
    // Mismatch only: an unconditional clear would also wipe a banner
    // that legitimately fired for the current scope on mount, or
    // one the reminder hook just fired for the new scope.
    setRoutineDue((current) =>
      current && current.scope !== routineScopeUid ? null : current,
    );
  }, [routineScopeUid, isGuest]);
  useEffect(() => {
    const clearDue = () =>
      setRoutineDue((current) =>
        current && current.scope !== getActiveDataScope() ? null : current,
      );
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, clearDue);
    return () =>
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, clearDue);
  }, []);

  // Signed-in medicine/routine sync: pull the account database copy
  // and flush queued writes; retry on reconnect. Guest rows are
  // never adopted into the account (see lib/routine).
  // Failure (offline / rules not published) keeps local data working.
  useEffect(() => {
    if (!user || needsEmailVerification(user)) return;
    const uid = user.uid;
    let retryTimer: number | undefined;
    const run = () => {
      void import('./lib/routine')
        .then((m) => m.syncRoutineWithCloud(uid))
        .then(({ remaining }) => {
          if (remaining > 0) {
            window.clearTimeout(retryTimer);
            retryTimer = window.setTimeout(run, 15000);
          }
        })
        .catch(() => {});
    };
    run();
    window.addEventListener('online', run);
    return () => {
      window.removeEventListener('online', run);
      window.clearTimeout(retryTimer);
    };
  }, [user]);

  // Signed-in coping-feedback sync: pull the account copy and
  // flush queued rating writes; retry on reconnect. Guest ratings
  // are never adopted into the account (see lib/copingFeedback).
  // Failure (offline / rules not published yet) keeps the encrypted
  // local ratings working and the queue retrying.
  useEffect(() => {
    if (!user || needsEmailVerification(user)) return;
    const uid = user.uid;
    let retryTimer: number | undefined;
    const run = () => {
      void import('./lib/copingFeedback')
        .then((m) => m.syncCopingFeedbackWithCloud(uid))
        .then(({ remaining }) => {
          if (remaining > 0) {
            window.clearTimeout(retryTimer);
            retryTimer = window.setTimeout(run, 15000);
          }
        })
        .catch(() => {});
    };
    run();
    window.addEventListener('online', run);
    return () => {
      window.removeEventListener('online', run);
      window.clearTimeout(retryTimer);
    };
  }, [user]);

  // Signed-in prescription vault sync: pull the account's private
  // Firestore copy and push local records; retry on reconnect.
  // Guest vault records are never adopted into the account.
  // Failure (offline / rules not published yet) keeps the local
  // IndexedDB cache working.
  useEffect(() => {
    if (!user || needsEmailVerification(user)) return;
    const uid = user.uid;
    let retryTimer: number | undefined;
    const run = () => {
      void import('./lib/prescriptionSync')
        .then((m) => m.syncPrescriptionsWithCloud(uid))
        .then(({ remaining }) => {
          if (remaining > 0) {
            window.clearTimeout(retryTimer);
            retryTimer = window.setTimeout(run, 15000);
          }
        })
        .catch(() => {});
    };
    run();
    window.addEventListener('online', run);
    return () => {
      window.removeEventListener('online', run);
      window.clearTimeout(retryTimer);
    };
  }, [user]);

  useEffect(() => {
    const handleEmergencyAlert = () => {
      setShowEmergencyAlert(true);
    };
    window.addEventListener('open-emergency-alert', handleEmergencyAlert);
    return () => {
      window.removeEventListener('open-emergency-alert', handleEmergencyAlert);
    };
  }, []);

  // Panic and emergency screens never wait for a screen transition.
  useLayoutEffect(() => {
    if (panicOpen || showEmergencyAlert) skipScreenTransition();
  }, [panicOpen, showEmergencyAlert]);

  const titleKey = screenTitleKey({
    about: aboutRoute,
    panic: panicOpen || guestPanicOpen,
    tab,
    moreView,
  });
  // only app screens are titled; sign-in, admin and loading keep the base title
  const signedInScreen =
    !loading &&
    !adminRoute &&
    ((!!user && !needsEmailVerification(user) && !pinLocked) || isGuest);
  useDocumentTitle(aboutRoute || signedInScreen || guestPanicOpen ? (titleKey ? t(titleKey) : null) : null);

  // Screen changes (accessibility P0-3): move focus to the main container
  // and announce the new screen politely. Suppressed on first mount and
  // while a modal (Panic / emergency) owns focus; preventScroll keeps the
  // existing scroll-to-top behaviour in goTab/goMore. This runs after
  // TabBar's More-sheet selection handler (which refocuses its trigger),
  // so the final focus lands on the new screen, not back on the trigger.
  const screenId = `${tab}:${moreView ?? ''}`;
  useEffect(() => {
    if (prevScreenRef.current === null) {
      prevScreenRef.current = screenId;
      return;
    }
    if (prevScreenRef.current === screenId) return;
    prevScreenRef.current = screenId;
    if (!signedInScreen || panicOpen || guestPanicOpen || showEmergencyAlert) return;
    const nameKey =
      screenTitleKey({ about: false, panic: false, tab, moreView }) ?? 'nav.home';
    // Clear first so returning to a screen with the same name as the
    // last announcement still re-announces (#339).
    setScreenAnnouncement('');
    const announce = window.requestAnimationFrame(() =>
      setScreenAnnouncement(t(nameKey)),
    );
    mainRef.current?.focus({ preventScroll: true });
    return () => window.cancelAnimationFrame(announce);
  }, [screenId, tab, moreView, signedInScreen, panicOpen, guestPanicOpen, showEmergencyAlert, t]);

  // The companion entry inside Calm space is offered only from the
  // normal guest/signed-in shell: never while auth is loading, on
  // the sign-in/verify screens, or while PIN-locked, where this
  // guest rendering must not reach account-scoped screens.
  const openCompanion =
    COMPANION_ENABLED && companionEnabled && signedInScreen
      ? () => setCompanionOpen(true)
      : undefined;
  // Settings always gets the callback (flag permitting) so the card —
  // and the on/off switch — stays reachable while companion is off.
  const openCompanionFromSettings =
    COMPANION_ENABLED && signedInScreen
      ? () => setCompanionOpen(true)
      : undefined;
  const companionScreen = (
    onClose?: () => void,
    overlay = true,
    exitKind: CompanionExitKind = 'back',
  ) => (
    <ErrorBoundary>
      <Suspense
        fallback={<CrisisFallback />}
      >
        <CompanionHost onClose={onClose} overlay={overlay} exitKind={exitKind} />
      </Suspense>
    </ErrorBoundary>
  );
  const openCompanionFrom = (close: () => void) =>
    openCompanion
      ? () => {
          close();
          openCompanion();
        }
      : undefined;
  const openHelp = () => {
    window.history.pushState({}, '', '/help');
    setHelpRoute(true);
    setMoreView(null);
    setMoreOpen(false);
    window.scrollTo({ top: 0 });
  };

  const guestPanicOverlay = guestPanicOpen ? (
    <ErrorBoundary>
      <Suspense
        fallback={
          <div className="fixed inset-0 z-50 bg-night-950/95">
            <LoadingFallback />
          </div>
        }
      >
        <PanicMode
          guest
          allowPersonalCard={false}
          onClose={() => setGuestPanicOpen(false)}
          onCompanion={openCompanionFrom(() => setGuestPanicOpen(false))}
        />
      </Suspense>
    </ErrorBoundary>
  ) : null;

  if (helpRoute) {
    return (
      <>
        <AppHeader variant="public" />
        <OfflineNotice />
        <ErrorBoundary>
          <Suspense fallback={<LoadingFallback />}>
            <HelpCentre
              onExit={() => {
                window.history.pushState({}, '', '/');
                setHelpRoute(false);
                window.scrollTo({ top: 0 });
              }}
            />
          </Suspense>
        </ErrorBoundary>
        <AppFooter />
      </>
    );
  }

  if (loading) {
    // Auth can take seconds (or time out at 10s) offline. Calm space
    // must not wait for it: precached, guest-rendered, no AI/sign-in.
    return (
      <>
        <OfflineNotice />
        <LoadingFallback />
        <div className="mx-auto max-w-3xl px-4 lg:max-w-5xl">
          <button
            type="button"
            onClick={openGuestPanic}
            className="inline-flex min-h-11 items-center rounded-full border border-glow-400/40 bg-glow-400/10 px-4 text-sm font-semibold text-glow-300"
          >
            {tr('I need calm space now', 'আমার এখন শান্ত জায়গা দরকার')}
          </button>
        </div>
        {guestPanicOverlay}
      </>
    );
  }

  if (shareRoute) {
    return (
      <>
        <AppHeader variant="public" />
        <OfflineNotice />
        <ErrorBoundary>
          <Suspense fallback={<LoadingFallback />}>
            <SharePacketViewer
              onExit={() => {
                window.history.pushState({}, '', '/');
                setShareRoute(false);
                window.scrollTo({ top: 0 });
              }}
            />
          </Suspense>
        </ErrorBoundary>
      </>
    );
  }

  if (aboutRoute) {
    return (
      <>
        <AppHeader variant="public" />
        <OfflineNotice />
        <ErrorBoundary>
        <Suspense fallback={<LoadingFallback />}>
          <AboutPage
            onExit={() => {
              window.history.pushState({}, '', '/');
              setAboutRoute(false);
              window.scrollTo({ top: 0 });
            }}
          />
        </Suspense>
        </ErrorBoundary>
      </>
    );
  }

  // Companion deep link: guest-first, no account needed, and no
  // guest-mode flag is set by arriving (shared link must not change
  // device mode). PIN lock is the one gate not bypassed. Email-
  // unverified users deliberately reach it too (guest feature;
  // gating would wall off a person in distress) — choice persists
  // under uid scope, no chooser repeat after verifying.
  if (COMPANION_ENABLED && companionEnabled && !(user && pinLocked) && companionRoute) {
    const exitKind: CompanionExitKind = !user
      ? 'guest'
      : needsEmailVerification(user)
        ? 'verify'
        : 'back';
    const exitCompanion = () => {
      if (!user) {
        writeGuestMode(true);
        setGuestMode(true);
        setAuthOpen(false);
      }
      const url = new URL(window.location.href);
      url.searchParams.delete('companion');
      window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
      setCompanionRoute(false);
      window.scrollTo({ top: 0 });
    };
    // No OfflineNotice: companion crisis bar is the single tel:999.
    return <>{companionScreen(exitCompanion, false, exitKind)}</>;
  }

  // Community (/?community=1): guest-accessible and PIN-lock gated like
  // CompanionHost. Signed-in viewers use the live Firestore backend; guests
  // keep the device-local prototype. No OfflineNotice because CommunityHost
  // keeps the single visible tel:999 pill in its header.
  if (COMMUNITY_ENABLED && !(user && pinLocked) && communityRoute) {
    const exitCommunity = () => {
      const url = new URL(window.location.href);
      url.searchParams.delete('community');
      window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
      setCommunityRoute(false);
      window.scrollTo({ top: 0 });
    };
    return (
      <ErrorBoundary>
        <Suspense fallback={<CrisisFallback />}>
          <CommunityHost onClose={exitCommunity} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Calm Skills Path (/?skills=1): guest-accessible 14-day journey,
  // PIN-lock gated like Community/Companion. No OfflineNotice because
  // CalmSkillsPath keeps the single CrisisPillStrip (1 tel:999 + Kaan).
  if (!(user && pinLocked) && skillsRoute) {
    const exitSkills = () => {
      const url = new URL(window.location.href);
      url.searchParams.delete('skills');
      window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
      setSkillsRoute(false);
      window.scrollTo({ top: 0 });
    };
    const handleOpenSkillsPractice = (target: PracticeTarget) => {
      exitSkills();
      if (!user) {
        writeGuestMode(true);
        setGuestMode(true);
        setAuthOpen(false);
      }
      if (target.kind === 'practice-technique') {
        setPracticeLaunch((prev) => ({
          section: 'techniques',
          search: target.searchHint,
          seq: prev.seq + 1,
        }));
        goTab('practice');
      } else if (target.kind === 'practice-meditation') {
        setPracticeLaunch((prev) => ({
          section: 'meditations',
          search: target.searchHint,
          seq: prev.seq + 1,
        }));
        goTab('practice');
      } else if (target.kind === 'practice-games') {
        setPracticeLaunch((prev) => ({
          section: 'games',
          search: '',
          seq: prev.seq + 1,
        }));
        goTab('practice');
      } else if (target.kind === 'tab') {
        goTab(target.tab);
      } else if (target.kind === 'more') {
        goMore(target.view);
      }
    };
    return (
      <ErrorBoundary>
        <Suspense fallback={<LoadingFallback />}>
          <CalmSkillsPath
            onClose={exitSkills}
            onOpenPractice={handleOpenSkillsPractice}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (adminRoute) {
    return (
      <>
        <OfflineNotice />
        <ErrorBoundary>
        <Suspense fallback={<LoadingFallback />}>
          <AdminConsole
            onExit={() => {
              if (window.location.pathname !== '/') {
                window.history.pushState({}, '', '/');
              } else if (window.location.hash) {
                window.history.pushState({}, '', '/');
              }
              setAdminRoute(false);
            }}
          />
        </Suspense>
        </ErrorBoundary>
      </>
    );
  }

  if (!user && !isGuest) {
    return (
      <>
        <AppHeader variant="public" />
        <OfflineNotice />
        <AuthScreen
          startupError={authError}
          onGuestHelp={openGuestPanic}
          onContinueAsGuest={() => {
            writeGuestMode(true);
            setGuestMode(true);
            setAuthOpen(false);
          }}
          onBackToGuest={
            guestMode ? () => setAuthOpen(false) : undefined
          }
        />
        {guestPanicOverlay}
      </>
    );
  }

  if (needsEmailVerification(user)) {
    return (
      <>
        <AppHeader variant="public" />
        <OfflineNotice />
        <ErrorBoundary>
          <Suspense fallback={<CrisisFallback />}>
            <VerifyEmailScreen onGuestHelp={openGuestPanic} />
          </Suspense>
        </ErrorBoundary>
        <AppFooter />
        {guestPanicOverlay}
      </>
    );
  }

  if (user && pinLocked) {
    return (
      <>
        <AppHeader variant="public" />
        <OfflineNotice />
        <ErrorBoundary><Suspense fallback={<CrisisFallback />}><PinLockScreen
          onUnlock={() => {
            markUnlocked();
            setPinLocked(false);
          }}
          onGuestHelp={openGuestPanic}
          onForgotPin={() => {
            // Recovery needs the account password: remove the device PIN
            // and sign out, so no private data is exposed.
            clearPin();
            setPinLocked(false);
            void logOut();
          }}
        /></Suspense></ErrorBoundary>
        <AppFooter />
        {guestPanicOverlay}
      </>
    );
  }

  const goTab = (t: TabId) =>
    runScreenTransition(() => {
      setTab(t);
      setMoreView(null);
      setMoreOpen(false);
      window.scrollTo({ top: 0 });
    });

  const goMore = (v: Exclude<MoreView, null>) => {
    const show = () => {
      setTab('more');
      setMoreView(v);
      setMoreOpen(false);
      window.scrollTo({ top: 0 });
    };
    if (v === 'emergency-map') {
      // Someone looking for a hospital should not wait for an animation.
      skipScreenTransition();
      show();
    } else {
      runScreenTransition(show);
    }
  };

  const openPanic = () => {
    if (isDataSaverOn()) openCrisisPage();
    else setPanicOpen(true);
  };

  const openCommunity = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('community', '1');
    window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
    setCommunityRoute(true);
    window.scrollTo({ top: 0 });
  };

  const renderMore = () => {
    switch (moreView) {
      case 'checkin':
        return <DailyCheckIn />;
      case 'routine':
        return <RoutineReminders />;
      case 'episodes':
        return isGuest ? (
          <GuestSignInPrompt
            title={tr('Episode tracker needs an account', 'এপিসোড ট্র্যাকারের জন্য অ্যাকাউন্ট লাগবে')}
            body={tr(
              'Episode history is saved to your account so patterns stay private and follow you across devices. As a guest, today’s check-in still keeps notes on this device.',
              'এপিসোডের ইতিহাস আপনার অ্যাকাউন্টে সংরক্ষিত হয়, যাতে ধাঁচগুলো ব্যক্তিগত থাকে এবং সব ডিভাইসে পাওয়া যায়। অতিথি হিসেবে আজকের চেক-ইন এই ডিভাইসেই নোট রাখে।',
            )}
            onSignIn={() => setAuthOpen(true)}
            onGuestTools={() => goMore('checkin')}
          />
        ) : (
          <EpisodeTracker />
        );
      case 'faith':
        return <FaithCorner onSignIn={() => setAuthOpen(true)} />;
      case 'settings':
        return (
          <Settings
            onSignIn={() => setAuthOpen(true)}
            onOpenCompanion={openCompanionFromSettings}
            onOpenHelp={openHelp}
          />
        );
      case 'emergency-map':
        // F25 kill switch: map tiles off -> honest unavailable + alternatives.
        return featureFlags.mapTiles ? (
          <EmergencyMap />
        ) : (
          <FeatureUnavailable
            titleEn="Hospital map temporarily unavailable"
            titleBn="হাসপাতালের মানচিত্র সাময়িকভাবে পাওয়া যাচ্ছে না"
            alternativeEn="You can still call 999 for urgent help, or open Panic Mode below for breathing, grounding and your trusted contacts."
            alternativeBn="জরুরি সাহায্যের জন্য এখনো 999 নম্বরে কল করতে পারেন, অথবা শ্বাস, গ্রাউন্ডিং ও বিশ্বস্ত যোগাযোগের জন্য নিচে প্যানিক মোড খুলতে পারেন।"
            onPanic={openPanic}
          />
        );
      case 'calm-plan':
        return (
          <CalmSetupScreen
            onQuickExit={() => setNeutralOpen(true)}
            onEmergency={() => setShowEmergencyAlert(true)}
            trustedScope={user?.uid ?? null}
            sidebarExpanded={navExpanded}
          />
        );
      default:
        return null;
    }
  };

  const renderTab = () => {
    if (moreView) return renderMore();
    switch (tab) {
      case 'home': {
        // Signed-in home is role-shaped: doctor/psychologist get
        // RoleHome, patient (and guest) keep the existing
        // Dashboard. While the role loads, show the loading
        // fallback instead of flashing the patient home at a
        // professional account.
        if (user && roleLoading) return <LoadingFallback />;
        if (
          user &&
          roleProfile &&
          roleProfile.uid === user.uid &&
          isProfessionalRole(roleProfile.role)
        ) {
          return (
            <RoleHome
              profile={roleProfile}
              onTab={goTab}
              onMore={goMore}
              onCommunity={COMMUNITY_ENABLED ? openCommunity : undefined}
              onPanic={openPanic}
            />
          );
        }
        return (
          <Dashboard
            onTab={goTab}
            onMore={goMore}
            onPanic={openPanic}
            onEmergency={() => setShowEmergencyAlert(true)}
          />
        );
      }
      case 'journal':
        return isGuest ? (
          <GuestSignInPrompt
            title={tr('Thought journal needs an account', 'ভাবনার জার্নালের জন্য অ্যাকাউন্ট লাগবে')}
            body={tr(
              'Journal entries are saved to your account so they stay private and follow you across devices.',
              'জার্নালের লেখা আপনার অ্যাকাউন্টে সংরক্ষিত হয়, যাতে তা ব্যক্তিগত থাকে এবং সব ডিভাইসে পাওয়া যায়।',
            )}
            onSignIn={() => setAuthOpen(true)}
            onGuestTools={() => goTab('practice')}
          />
        ) : (
          <ThoughtJournal />
        );
      case 'practice':
        return (
          <PracticeStudio
            onSignIn={() => setAuthOpen(true)}
            onOpenSkillsPath={() => {
              const url = new URL(window.location.href);
              url.searchParams.set('skills', '1');
              window.history.pushState(
                {},
                '',
                `${url.pathname}${url.search}${url.hash}`,
              );
              setSkillsRoute(true);
              window.scrollTo({ top: 0 });
            }}
            initialSection={practiceLaunch.section}
            initialSearch={practiceLaunch.search}
            launchSeq={practiceLaunch.seq}
          />
        );
      case 'learn':
        return <LearningLibrary />;
      case 'chat':
        // F25 kill switch: cloud AI off -> honest unavailable; offline
        // tools and Panic Mode are never flaggable.
        if (!featureFlags.aiChat) {
          return (
            <FeatureUnavailable
              titleEn="AI chat temporarily unavailable"
              titleBn="AI চ্যাট সাময়িকভাবে পাওয়া যাচ্ছে না"
              alternativeEn="Breathing, grounding, the offline guide in Panic Mode and your safety plan still work without internet."
              alternativeBn="শ্বাস, গ্রাউন্ডিং, প্যানিক মোডের অফলাইন গাইড ও আপনার সেফটি প্ল্যান ইন্টারনেট ছাড়াই কাজ করবে।"
              onPanic={openPanic}
            />
          );
        }
        return (
          <AIChat
            onSettings={() => goMore('settings')}
            onPanic={openPanic}
            onEmergency={() => setShowEmergencyAlert(true)}
            onOpenCompanion={openCompanion}
            sidebarExpanded={navExpanded}
          />
        );
      case 'more':
        return null;
    }
  };

  const onChatScreen = tab === 'chat' && !moreView;

  return (
    <div
      className={`transition-[padding] ${navExpanded ? 'lg:pl-64 xl:pl-72' : 'lg:pl-20'} ${
        onChatScreen
          ? // Chat is a viewport-height app shell: the transcript and the
            // side rail scroll inside it, so the page itself must not scroll
            // (a 100dvh chat plus an in-flow footer left a blank scroll
            // block and clipped the rail). Bottom padding reserves room for
            // the fixed mobile tab bar; desktop uses a sidebar instead.
            'chat-shell flex h-dvh flex-col overflow-hidden pb-[calc(3.25rem+env(safe-area-inset-bottom))] lg:pb-0 [@media(max-height:600px)]:[&>header]:hidden'
          : 'min-h-dvh'
      }`}
    >
      {/* Hidden until focused; moves focus to the main landmark (#184). Handled in
          script, not as a plain #hash link, so the URL hash (admin route) stays untouched. */}
      <a
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          const main = document.getElementById('main-content');
          main?.focus();
          main?.scrollIntoView?.({ block: 'start' });
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-full focus:border focus:border-glow-400/50 focus:bg-night-900 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-mist-50"
      >
        {t('nav.skipToMain')}
      </a>
      {/* Sticky header on every screen (desktop included): current
          screen title plus Bangla/English and day/night toggles.
          Inside the lg:pl-* shell padding, so it spans the content
          area beside the floating sidebar, not over it. On the chat
          shell it is a flex child and the transcript shrinks. */}
      <AppHeader
        compact={onChatScreen}
        title={
          titleKey === 'nav.routine'
            ? t('header.routineShort')
            : titleKey === 'nav.hospitals'
              ? t('header.hospitalsShort')
              : titleKey
                ? t(titleKey)
                : null
        }
        guest={isGuest}
        onSignIn={() => setAuthOpen(true)}
        onPanic={openPanic}
        onEmergency={() => setShowEmergencyAlert(true)}
      />

      {!companionOpen && <OfflineNotice />}
      {/* #455 offline voice navigation: renders nothing unless the
          user opted in in Settings (default off). Emergency/helpline
          show the 999 screen; voice never auto-dials and can never
          dismiss crisis guidance (leaving needs on-screen confirm
          inside VoiceNav). */}
      {!companionOpen && (
        <Suspense fallback={null}>
        <VoiceNav
          crisisOpen={panicOpen || guestPanicOpen || showEmergencyAlert}
          onNavigate={(target: VoiceNavTarget) => {
            if (target === 'emergency' || target === 'helpline') {
              setShowEmergencyAlert(true);
            } else if (target === 'home') {
              setPanicOpen(false);
              setGuestPanicOpen(false);
              setShowEmergencyAlert(false);
              goTab('home');
            } else if (target === 'journal') {
              setPanicOpen(false);
              setGuestPanicOpen(false);
              setShowEmergencyAlert(false);
              goTab('journal');
            } else {
              // breathing / grounding live in Practice.
              setPanicOpen(false);
              setGuestPanicOpen(false);
              setShowEmergencyAlert(false);
              goTab('practice');
            }
          }}
        />
        </Suspense>
      )}
      <KeyboardShortcutHelp onOpenCheckIn={() => goMore('checkin')} />
      <Suspense fallback={null}>
        <DataSaverSuggestion />
      </Suspense>
      {/* Polite screen-change announcement (EN/BN via t()); focus itself
          moves to <main> in the effect above. */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {screenAnnouncement}
      </div>
      {/* TabBar is fixed-positioned, so DOM order is free: placing it
          before <main> makes keyboard order match the visual nav-first
          order instead of navigation-last (accessibility P0-3). The skip
          link above stays the first focusable element. */}
      <TabBar
        tab={tab}
        moreView={moreView}
        onTab={goTab}
        moreOpen={moreOpen}
        onMoreOpen={setMoreOpen}
        onMoreSelect={goMore}
        navExpanded={navExpanded}
        onNavToggle={() => setNavExpanded((expanded) => !expanded)}
        onPanic={openPanic}
        onEmergency={() => setShowEmergencyAlert(true)}
        onCommunity={COMMUNITY_ENABLED ? openCommunity : undefined}
        emergencyUid={user?.uid ?? null}
        emergencySenderName={user?.displayName ?? undefined}
        emergencySenderEmail={user?.email ?? undefined}
        emergencyGetIdToken={user ? () => user.getIdToken() : undefined}
        guest={isGuest}
        compact={onChatScreen}
      />
      <Suspense fallback={null}>
        <AccessibilityProfileApplier
          enabled={
            isGuest ||
            (!!user && !pinLocked && !needsEmailVerification(user))
          }
        />
      </Suspense>
      <main
        ref={mainRef}
        id="main-content"
        tabIndex={-1}
        className={`outline-none focus-visible:outline-none focus-visible:shadow-none ${onChatScreen ? 'min-h-0 flex-1' : ''}`}
      >
        {user && roleRedirectFrom && roleProfile && (
          <div
            role="status"
            className="mx-auto mt-4 flex max-w-3xl items-start gap-3 rounded-2xl border border-glow-400/30 bg-glow-400/10 px-4 py-3 text-sm leading-relaxed text-mist-100 lg:max-w-5xl"
          >
            <p className="flex-1">
              {tr(
                `That link was for the ${roleRedirectFrom} home. You are signed in as a ${roleProfile.role}, so we brought you to your own home.`,
                `ওই লিংকটি ${roleRedirectFrom === 'doctor' ? 'চিকিৎসকের' : roleRedirectFrom === 'psychologist' ? 'মনোবিজ্ঞানীর' : 'রোগীর'} হোমের জন্য ছিল। আপনি ${roleProfile.role === 'doctor' ? 'চিকিৎসক' : roleProfile.role === 'psychologist' ? 'মনোবিজ্ঞানী' : 'রোগী'} হিসেবে সাইন ইন করেছেন, তাই আপনাকে আপনার নিজের হোমে নিয়ে এসেছি।`,
              )}
            </p>
            <button
              type="button"
              onClick={() => setRoleRedirectFrom(null)}
              className="min-h-11 shrink-0 rounded-full border border-night-700/70 px-3.5 text-sm font-medium text-mist-100 transition hover:bg-night-850"
            >
              {tr('Dismiss', 'বন্ধ করুন')}
            </button>
          </div>
        )}
        {/* Inner boundary: a lazy-chunk/render failure in one screen shows
            ErrorBoundary's reload + calm-space recovery inside <main> only,
            leaving header/nav (and thus PanicMode) reachable. Keyed by
            screen so navigating away clears the crashed screen. */}
        <ErrorBoundary key={screenId}>
          <Suspense fallback={<LoadingFallback />}>{renderTab()}</Suspense>
        </ErrorBoundary>
      </main>
      {/* No footer on the chat shell: it would sit below the fold and force
          page scroll. Footer links stay on every other screen. */}
      {!onChatScreen && <AppFooter />}

      {/* Routine reminder due while the tab is visible. */}
      {routineDue &&
        routineDue.scope === getActiveDataScope() &&
        !panicOpen &&
        !showEmergencyAlert && (
        <div
          role="status"
          className="reminder-toast card-surface fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 rounded-3xl p-4 lg:inset-x-auto lg:bottom-6 lg:right-6 lg:w-96"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-glow-300">
            {tr('Reminder', 'রিমাইন্ডার')}
          </p>
          <p className="mt-1 font-medium text-mist-50">{routineDue.occurrence.item.name}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="min-h-11 rounded-full bg-glow-400 px-4 text-sm font-semibold text-on-accent hover:bg-glow-300"
              onClick={() => {
                // Scope guard: log only into the scope the banner
                // fired in, and only if that scope is still active.
                if (getActiveDataScope() === routineDue.scope) {
                  logOccurrence(
                    routineDue.occurrence.itemId,
                    routineDue.occurrence.scheduledFor,
                    'taken',
                    routineDue.scope,
                  );
                }
                setRoutineDue(null);
              }}
            >
              {routineDue.occurrence.item.type === 'medicine'
                ? tr('Taken', 'নেওয়া হয়েছে')
                : tr('Done', 'করা হয়েছে')}
            </button>
            <button
              type="button"
              className="min-h-11 rounded-full border border-night-700/70 px-4 text-sm font-medium text-mist-300 hover:bg-night-850 hover:text-mist-100"
              onClick={() => {
                if (getActiveDataScope() === routineDue.scope) {
                  snoozeOccurrence(
                    routineDue.occurrence.itemId,
                    routineDue.occurrence.scheduledFor,
                    SNOOZE_MINUTES,
                    routineDue.scope,
                  );
                }
                setRoutineDue(null);
              }}
            >
              {tr('Snooze 10 min', '১০ মিনিট পরে')}
            </button>
            <button
              type="button"
              className="min-h-11 rounded-full border border-night-700/70 px-4 text-sm font-medium text-mist-300 hover:bg-night-850 hover:text-mist-100"
              onClick={() => setRoutineDue(null)}
            >
              {tr('Dismiss', 'বন্ধ করুন')}
            </button>
          </div>
        </div>
      )}

      {neutralOpen && (
        <QuickExitDialog onClose={() => setNeutralOpen(false)} />
      )}

      {/* Emergency Alert Modal - shown when reach out button is clicked */}
      {showEmergencyAlert && (
        <EmergencyNotification
          onClose={() => setShowEmergencyAlert(false)}
          onOpenSettings={() => {
            setShowEmergencyAlert(false);
            goMore('settings');
          }}
        />
      )}

      {panicOpen && (
        <ErrorBoundary>
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-night-950/95">
              <LoadingFallback />
            </div>
          }
        >
          <PanicMode
            guest={isGuest}
            allowPersonalCard={Boolean(user)}
            onClose={() => setPanicOpen(false)}
            onQuickExit={() => { setPanicOpen(false); setNeutralOpen(true); }}
            onLogEpisode={() => {
              setPanicOpen(false);
              goMore('episodes');
            }}
            onReachSomeone={() => {
              setPanicOpen(false);
              setShowEmergencyAlert(true);
            }}
            onCompanion={openCompanionFrom(() => setPanicOpen(false))}
          />
        </Suspense>
        </ErrorBoundary>
      )}
      {!panicOpen && guestPanicOverlay}

      {/* Companion screen: full-screen overlay inside the gated
          shell (guests included, PIN-locked excluded by the gates
          above). The panel takes no props, so App supplies the
          back chrome; its own 999/Kaan bar stays inside the panel. */}
      {/* Onboarding (#202): Skip/Finish land on the Dashboard;
          help-now exits straight into Calm space. Suppressed while
          any crisis/companion surface is open. */}
      {onboardingOpen &&
        !panicOpen &&
        !guestPanicOpen &&
        !showEmergencyAlert &&
        !companionOpen && (
          <ErrorBoundary>
            <Suspense fallback={null}>
              <Onboarding
                onDone={() => {
                  markOnboardingSeen();
                  setOnboardingOpen(false);
                  goTab('home');
                }}
                onNeedHelpNow={() => {
                  markOnboardingSeen();
                  setOnboardingOpen(false);
                  openPanic();
                }}
              />
            </Suspense>
          </ErrorBoundary>
        )}
      {COMPANION_ENABLED &&
        companionEnabled &&
        companionOpen &&
        companionScreen(() => setCompanionOpen(false))}
      {/* Share-target / file-handler staging (#391): renders only
          when shared text or an opened backup file is staged;
          nothing saves without explicit confirm. */}
      <Suspense fallback={null}>
        <ShareImportStaging />
      </Suspense>
    </div>
  );
}

function QuickExitDialog({ onClose }: { onClose: () => void }) {
  const { tr } = useLanguage();
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnRef = useRef<HTMLButtonElement>(null);
  useModalDialog(dialogRef, onClose, returnRef);
  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-[70] grid place-items-center bg-night-950 px-4 outline-none"
      role="dialog"
      aria-modal="true"
      aria-label={tr('A quiet page', 'একটি নিরিবিলি পৃষ্ঠা')}
    >
      <div className="text-center">
        <p className="font-display text-2xl text-mist-50">
          {tr('A quiet moment.', 'একটি নিরিবিলি মুহূর্ত।')}
        </p>
        <button
          ref={returnRef}
          type="button"
          onClick={onClose}
          className="mt-5 min-h-11 rounded-full border border-night-700/70 px-5 text-sm font-medium text-mist-100 hover:bg-night-850"
        >
          {tr('Return', 'ফিরুন')}
        </button>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AppearanceProvider>
      <IslamicComfortProvider>
        <AuthProvider>
          <LanguageProvider>
            <FeatureFlagsProvider>
              <Shell />
            </FeatureFlagsProvider>
          </LanguageProvider>
        </AuthProvider>
      </IslamicComfortProvider>
    </AppearanceProvider>
  );
}
