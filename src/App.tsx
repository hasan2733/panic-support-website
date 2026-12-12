/**
 * App shell: auth gating, bottom tab navigation, Panic Mode overlay,
 * and a floating "need help now" button visible on every screen.
 * Also listens for emergency alert events.
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import AuthScreen from './components/AuthScreen';
import Dashboard from './components/Dashboard';
import EpisodeTracker from './components/EpisodeTracker';
import FaithCorner from './components/FaithCorner';
import LearningLibrary from './components/LearningLibrary';
import PracticeStudio from './components/PracticeStudio';
import Settings from './components/Settings';
import TabBar from './components/TabBar';
import ThoughtJournal from './components/ThoughtJournal';
import { AppearanceProvider } from './context/AppearanceContext';
import { IconHeart, IconHelp } from './components/icons';
import { LogoMark } from './components/ui';
import type { MoreView, TabId } from './types';
import { EmergencyNotification } from './components/EmergencyNotification';
import { useCheckInReminder } from './hooks/useCheckInReminder';
import OfflineNotice from './components/OfflineNotice';
import { isAdminLocation } from './lib/admin';
import { syncOwnDirectorySummary } from './lib/adminSync';

// Heavier, less frequently visited screens are split into their own chunks
// and only downloaded the first time they are opened.
const PanicMode = lazy(() => import('./components/PanicMode'));
const AIChat = lazy(() => import('./components/AIChat'));
const EmergencyMap = lazy(() =>
  import('./components/EmergencyMap').then((m) => ({ default: m.EmergencyMap })),
);
const AdminConsole = lazy(() => import('./components/AdminConsole'));

function LoadingFallback() {
  return (
    <div className="min-h-dvh flex items-center justify-center">
      <div className="text-center">
        <div className="flex justify-center mb-4">
          <LogoMark size="lg" />
        </div>
        <p className="text-mist-500 text-sm">Settling into your space…</p>
      </div>
    </div>
  );
}

function Shell() {
  const { user, loading, authError } = useAuth();
  const [tab, setTab] = useState<TabId>('home');
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreView, setMoreView] = useState<MoreView>(null);
  const [navExpanded, setNavExpanded] = useState(true);
  const [panicOpen, setPanicOpen] = useState(false);
  const [guestPanicOpen, setGuestPanicOpen] = useState(false);
  const [showEmergencyAlert, setShowEmergencyAlert] = useState(false);
  const [adminRoute, setAdminRoute] = useState(() => isAdminLocation());

  useEffect(() => {
    const syncRoute = () => setAdminRoute(isAdminLocation());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  useEffect(() => {
    if (user && !adminRoute) {
      void syncOwnDirectorySummary(user);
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

  if (loading) {
    return <LoadingFallback />;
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

  const goTab = (t: TabId) => {
    setTab(t);
    setMoreView(null);
    setMoreOpen(false);
    window.scrollTo({ top: 0 });
  };

  const goMore = (v: Exclude<MoreView, null>) => {
    setTab('more');
    setMoreView(v);
    setMoreOpen(false);
    window.scrollTo({ top: 0 });
  };

  const openPanic = () => setPanicOpen(true);

  const renderMore = () => {
    switch (moreView) {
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
    <div className={`min-h-dvh transition-[padding] ${navExpanded ? 'lg:pl-64' : 'lg:pl-20'}`}>
      {!onChatScreen && (
        <div className="sticky top-0 z-30 border-b border-night-700/60 bg-night-950/85 backdrop-blur-md lg:hidden">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-2">
            <span className="font-display text-sm font-semibold text-mist-50">
              Panic Support
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={openPanic}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-glow-400/35 bg-glow-500/15 px-3 text-xs font-semibold text-glow-300"
              >
                <IconHelp className="h-3.5 w-3.5" />
                Calm space
              </button>
              <button
                type="button"
                onClick={() => setShowEmergencyAlert(true)}
                aria-label="Open support contact alert"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-rosesoft-300/40 bg-rosesoft-300/15 px-3 text-xs font-semibold text-rosesoft-300"
              >
                <IconHeart className="h-3.5 w-3.5" />
                Reach out
              </button>
            </div>
          </div>
        </div>
      )}

      <OfflineNotice />
      <Suspense fallback={<LoadingFallback />}>{renderTab()}</Suspense>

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
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </AppearanceProvider>
  );
}
