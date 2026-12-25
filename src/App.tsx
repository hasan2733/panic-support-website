/**
 * App shell: auth gating, bottom tab navigation, Panic Mode overlay,
 * and a floating "need help now" button visible on every screen.
 * Also listens for emergency alert events.
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import AuthScreen from './components/AuthScreen';
import VerifyEmailScreen from './components/VerifyEmailScreen';
import { needsEmailVerification } from './lib/emailVerification';
import TabBar from './components/TabBar';
import { AppearanceProvider } from './context/AppearanceContext';
import { IslamicComfortProvider } from './context/IslamicComfortContext';
import { LanguageProvider, useLanguage } from './i18n/LanguageContext';
import { IconHeart, IconHelp } from './components/icons';
import { LogoMark, SkeletonCard } from './components/ui';
import type { MoreView, TabId } from './types';
import { EmergencyNotification } from './components/EmergencyNotification';
import { useCheckInReminder } from './hooks/useCheckInReminder';
import OfflineNotice from './components/OfflineNotice';
import AppFooter from './components/AppFooter';
import PinLockScreen from './components/PinLockScreen';
import { useDocumentTitle } from './hooks/useDocumentTitle';
import { screenTitleKey } from './lib/screenTitle';
import {
  PIN_LOCK_EVENT,
  clearPin,
  hasPin,
  isUnlockedForSession,
  markUnlocked,
} from './lib/pinLock';
import { isAdminLocation } from './lib/admin';
import { isAboutLocation } from './lib/aboutRoute';
import { runScreenTransition, skipScreenTransition } from './lib/viewTransition';

// Heavier screens (including the signed-in Dashboard, which pulls in
// Firestore) are split into their own chunks and only downloaded when
// first opened, so the sign-in/guest first screen ships less JS (#123).
const Dashboard = lazy(() => import('./components/Dashboard'));
const PanicMode = lazy(() => import('./components/PanicMode'));
const EpisodeTracker = lazy(() => import('./components/EpisodeTracker'));
const DailyCheckIn = lazy(() => import('./components/DailyCheckIn'));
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

function LoadingFallback() {
  return (
    <div role="status" aria-label="Loading" className="mx-auto max-w-3xl px-4 pt-10">
      <div className="mb-6 flex items-center gap-3">
        <LogoMark size="md" />
        <p className="text-mist-500 text-sm">Settling into your space…</p>
      </div>
      <div className="space-y-3">
        <SkeletonCard lines={3} />
        <SkeletonCard lines={2} />
      </div>
    </div>
  );
}

function Shell() {
  const { user, loading, authError, logOut } = useAuth();
  const { t } = useLanguage();
  const [tab, setTab] = useState<TabId>('home');
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreView, setMoreView] = useState<MoreView>(null);
  const [navExpanded, setNavExpanded] = useState(true);
  const [panicOpen, setPanicOpen] = useState(false);
  const [guestPanicOpen, setGuestPanicOpen] = useState(false);
  const [showEmergencyAlert, setShowEmergencyAlert] = useState(false);
  const [adminRoute, setAdminRoute] = useState(() => isAdminLocation());
  const [aboutRoute, setAboutRoute] = useState(() => isAboutLocation());
  // Optional device PIN lock (#80): locked on fresh load until unlocked
  // for this tab session. Guest calm tools stay reachable while locked.
  const [pinLocked, setPinLocked] = useState(
    () => hasPin() && !isUnlockedForSession(),
  );

  useEffect(() => {
    const onLockNow = () => setPinLocked(hasPin());
    window.addEventListener(PIN_LOCK_EVENT, onLockNow);
    return () => window.removeEventListener(PIN_LOCK_EVENT, onLockNow);
  }, []);

  useEffect(() => {
    const syncRoute = () => { setAdminRoute(isAdminLocation()); setAboutRoute(isAboutLocation()); };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  useEffect(() => {
    if (user && !adminRoute && !needsEmailVerification(user)) {
      // Firestore-backed directory sync is not needed for the first
      // (sign-in/guest) screen; load it only after sign-in (#123).
      void import('./lib/adminSync')
        .then((m) => m.syncOwnDirectorySummary(user))
        .catch(() => {});
    }
  }, [user, adminRoute]);

  useCheckInReminder(Boolean(user), () => {
    if ('Notification' in window && Notification.permission === 'granted') {
      const notification = new Notification('A gentle check-in', {
        body: 'How are you feeling right now? Tap to open your calm space.',
        tag: 'psw-checkin-reminder',
      });
      notification.onclick = () => {
        window.focus();
        setPanicOpen(false);
        setShowEmergencyAlert(false);
        setMoreOpen(false);
        setMoreView(null);
        setTab('practice');
        notification.close();
      };
    }
  });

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
  // only signed-in app screens are titled; sign-in, admin and loading keep the base title
  const signedInScreen = !loading && !adminRoute && !!user && !needsEmailVerification(user) && !pinLocked;
  useDocumentTitle(aboutRoute || signedInScreen || guestPanicOpen ? (titleKey ? t(titleKey) : null) : null);

  if (loading) {
    return <LoadingFallback />;
  }

  if (aboutRoute) {
    return (
      <>
        <OfflineNotice />
        <Suspense fallback={<LoadingFallback />}>
          <AboutPage
            onExit={() => {
              window.history.pushState({}, '', '/');
              setAboutRoute(false);
              window.scrollTo({ top: 0 });
            }}
          />
        </Suspense>
      </>
    );
  }

  if (adminRoute) {
    return (
      <>
        <OfflineNotice />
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
      </>
    );
  }

  if (!user) {
    return (
      <>
        <OfflineNotice />
        <AuthScreen
          startupError={authError}
          onGuestHelp={() => setGuestPanicOpen(true)}
        />
        {guestPanicOpen && (
          <Suspense
            fallback={
              <div className="fixed inset-0 z-50 bg-night-950/95">
                <LoadingFallback />
              </div>
            }
          >
            <PanicMode guest onClose={() => setGuestPanicOpen(false)} />
          </Suspense>
        )}
      </>
    );
  }

  if (needsEmailVerification(user)) {
    return (
      <>
        <OfflineNotice />
        <VerifyEmailScreen onGuestHelp={() => setGuestPanicOpen(true)} />
        <AppFooter />
        {guestPanicOpen && (
          <Suspense
            fallback={
              <div className="fixed inset-0 z-50 bg-night-950/95">
                <LoadingFallback />
              </div>
            }
          >
            <PanicMode guest onClose={() => setGuestPanicOpen(false)} />
          </Suspense>
        )}
      </>
    );
  }

  if (pinLocked) {
    return (
      <>
        <OfflineNotice />
        <PinLockScreen
          onUnlock={() => {
            markUnlocked();
            setPinLocked(false);
          }}
          onGuestHelp={() => setGuestPanicOpen(true)}
          onForgotPin={() => {
            // Recovery needs the account password: remove the device PIN
            // and sign out, so no private data is exposed.
            clearPin();
            setPinLocked(false);
            void logOut();
          }}
        />
        <AppFooter />
        {guestPanicOpen && (
          <Suspense
            fallback={
              <div className="fixed inset-0 z-50 bg-night-950/95">
                <LoadingFallback />
              </div>
            }
          >
            <PanicMode guest onClose={() => setGuestPanicOpen(false)} />
          </Suspense>
        )}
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

  const openPanic = () => setPanicOpen(true);

  const renderMore = () => {
    switch (moreView) {
      case 'checkin':
        return <DailyCheckIn />;
      case 'episodes':
        return <EpisodeTracker />;
      case 'faith':
        return <FaithCorner />;
      case 'settings':
        return <Settings />;
      case 'emergency-map':
        return <EmergencyMap />;
      default:
        return null;
    }
  };

  const renderTab = () => {
    if (moreView) return renderMore();
    switch (tab) {
      case 'home':
        return (
          <Dashboard
            onTab={goTab}
            onMore={goMore}
            onPanic={openPanic}
            onEmergency={() => setShowEmergencyAlert(true)}
          />
        );
      case 'journal':
        return <ThoughtJournal />;
      case 'practice':
        return <PracticeStudio />;
      case 'learn':
        return <LearningLibrary />;
      case 'chat':
        return (
          <AIChat
            onSettings={() => goMore('settings')}
            onPanic={openPanic}
            onEmergency={() => setShowEmergencyAlert(true)}
          />
        );
      case 'more':
        return null;
    }
  };

  const onChatScreen = tab === 'chat' && !moreView;

  return (
    <div
      className={`transition-[padding] ${navExpanded ? 'lg:pl-64' : 'lg:pl-20'} ${
        onChatScreen
          ? // Chat is a viewport-height app shell: the transcript and the
            // side rail scroll inside it, so the page itself must not scroll
            // (a 100dvh chat plus an in-flow footer left a blank scroll
            // block and clipped the rail). Bottom padding reserves room for
            // the fixed mobile tab bar; desktop uses a sidebar instead.
            'flex h-dvh flex-col overflow-hidden pb-[calc(5.6rem+env(safe-area-inset-bottom))] lg:pb-0'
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
      {!onChatScreen && (
        <div className="sticky top-0 z-30 border-b border-night-700/60 bg-night-950/85 backdrop-blur-md lg:hidden">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-2">
            <span className="flex items-center gap-2">
              <LogoMark size="sm" />
              <span className="font-display text-sm font-semibold text-mist-50">
                Panic Support
              </span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={openPanic}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-glow-400/35 bg-glow-500/15 px-3 text-xs font-semibold text-glow-300"
              >
                <IconHelp className="h-3.5 w-3.5" />
                {t('nav.calmSpace')}
              </button>
              <button
                type="button"
                onClick={() => setShowEmergencyAlert(true)}
                aria-label={t('nav.reachRelative')}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-rosesoft-300/40 bg-rosesoft-300/15 px-3 text-xs font-semibold text-rosesoft-300"
              >
                <IconHeart className="h-3.5 w-3.5" />
                {t('app.reachOut')}
              </button>
            </div>
          </div>
        </div>
      )}

      <OfflineNotice />
      <main
        id="main-content"
        tabIndex={-1}
        className={`outline-none ${onChatScreen ? 'min-h-0 flex-1' : ''}`}
      >
        <Suspense fallback={<LoadingFallback />}>{renderTab()}</Suspense>
      </main>
      {/* No footer on the chat shell: it would sit below the fold and force
          page scroll. Footer links stay on every other screen. */}
      {!onChatScreen && <AppFooter />}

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
      />

      {panicOpen && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-night-950/95">
              <LoadingFallback />
            </div>
          }
        >
          <PanicMode
            onClose={() => setPanicOpen(false)}
            onLogEpisode={() => {
              setPanicOpen(false);
              goMore('episodes');
            }}
            onReachSomeone={() => {
              setPanicOpen(false);
              setShowEmergencyAlert(true);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppearanceProvider>
      <IslamicComfortProvider>
        <AuthProvider>
          <LanguageProvider>
            <Shell />
          </LanguageProvider>
        </AuthProvider>
      </IslamicComfortProvider>
    </AppearanceProvider>
  );
}
