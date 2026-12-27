/**
 * Sticky app header shown on every screen.
 *
 * Before this, desktop had no header at all: content scrolled the full
 * viewport height beside the floating sidebar, so the current screen
 * name (and the language/theme controls, buried in Settings) scrolled
 * away. Mobile had a slim bar with only the logo and crisis pills.
 *
 * One header now serves both: page title on the left; on the right a
 * Bangla/English toggle and a day/night toggle that call the exact
 * same setters as Settings (useLanguage / useAppearance), so the two
 * places can never disagree. The day/night toggle remembers the last
 * light and last dark theme, so switching back restores the user's
 * chosen light theme instead of always landing on Day.
 *
 * Crisis access is unchanged in reach: Calm space / Reach out stay in
 * the header on mobile (icon-only, to fit) and in the sidebar on
 * desktop. Panic Mode and the emergency modal are fixed z-50, so they
 * always cover this z-30 header while open.
 *
 * `variant="public"` is the slim pre-login bar (logo + toggles) used
 * on the auth, verify, PIN and About screens.
 */
import { useEffect, useRef, useState } from 'react';
import { useAppearance, type Theme } from '../context/AppearanceContext';
import { useLanguage } from '../i18n/LanguageContext';
import { IconBell, IconHeart, IconHelp, IconMoon, IconSun } from './icons';
import { useRoutineDueCount } from '../hooks/useRoutineDueCount';
import { LogoMark } from './ui';

/** Remembers the last light/dark pair for the day/night toggle. */
const HEADER_THEME_PAIR_KEY = 'psw_header_theme_pair';

const DARK_THEMES: readonly Theme[] = ['night', 'midnight'];

function isDarkTheme(theme: Theme): boolean {
  return DARK_THEMES.includes(theme);
}

interface ThemePair {
  light?: Theme;
  dark?: Theme;
}

function readThemePair(): ThemePair {
  try {
    const raw = localStorage.getItem(HEADER_THEME_PAIR_KEY);
    if (!raw) return {};
    const value = JSON.parse(raw) as ThemePair;
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

function rememberTheme(theme: Theme) {
  try {
    const pair = readThemePair();
    if (isDarkTheme(theme)) pair.dark = theme;
    else pair.light = theme;
    localStorage.setItem(HEADER_THEME_PAIR_KEY, JSON.stringify(pair));
  } catch {
    // Storage unavailable (private mode): the toggle still works,
    // it just falls back to Day/Night instead of the last pair.
  }
}

const iconButtonClass =
  'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-night-700/70 bg-night-900/60 text-mist-300 transition-colors hover:border-glow-400/40 hover:text-mist-50';

export default function AppHeader({
  title,
  variant = 'app',
  guest = false,
  compact = false,
  onPanic,
  onEmergency,
  userName,
  userEmail,
  onSettings,
  onSignOut,
  onOpenRoutine,
}: {
  /** Current screen name; the app variant falls back to Home. */
  title?: string | null;
  variant?: 'app' | 'public';
  guest?: boolean;
  /** Slimmer phone bar (chat shell: every pixel goes to messages). */
  compact?: boolean;
  onPanic?: () => void;
  onEmergency?: () => void;
  /** Signed-in identity for the avatar menu; absent for guests. */
  userName?: string | null;
  userEmail?: string | null;
  onSettings?: () => void;
  onSignOut?: () => void;
  onOpenRoutine?: () => void;
}) {
  const { theme, setTheme } = useAppearance();
  const { language, setLanguage, t, tr } = useLanguage();
  const dark = isDarkTheme(theme);
  const dueCount = useRoutineDueCount(variant === 'app');
  const [panel, setPanel] = useState<'bell' | 'avatar' | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!panel) return;
    const close = (e: MouseEvent) => {
      if (!panelRef.current?.contains(e.target as Node)) setPanel(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [panel]);
  const initial = (userName || userEmail || '?').trim().charAt(0).toUpperCase() || '?';

  // Track the last theme used on each side (including picks made in
  // Settings) so the toggle returns to the user's own pair.
  useEffect(() => {
    rememberTheme(theme);
  }, [theme]);

  const toggleDayNight = () => {
    const pair = readThemePair();
    setTheme(dark ? (pair.light ?? 'day') : (pair.dark ?? 'night'));
  };

  const languageToggle = (
    <>
      {/* Segmented control where there is room… */}
      <div
        role="group"
        aria-label={t('header.language')}
        className="hidden shrink-0 items-center rounded-full border border-night-700/70 bg-night-900/60 p-0.5 sm:flex"
      >
        {(
          [
            { value: 'en', label: 'EN' },
            { value: 'bn', label: 'বাংলা' },
          ] as const
        ).map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={language === option.value}
            onClick={() => setLanguage(option.value)}
            className={`inline-flex min-h-10 items-center rounded-full px-3 text-xs font-semibold transition-colors ${
              language === option.value
                ? 'bg-glow-500/20 text-glow-300'
                : 'text-mist-500 hover:text-mist-50'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {/* …and a single tap-to-switch button on narrow screens. */}
      <button
        type="button"
        aria-label={`${t('header.language')}: ${language === 'en' ? 'বাংলা' : 'EN'}`}
        onClick={() => setLanguage(language === 'en' ? 'bn' : 'en')}
        className={`${iconButtonClass} px-3 text-xs font-semibold sm:hidden`}
      >
        {language === 'en' ? 'বাংলা' : 'EN'}
      </button>
    </>
  );

  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-night-700/60 bg-night-950/85 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className={`mx-auto flex max-w-7xl items-center gap-2 px-3 sm:px-6 lg:h-[3.75rem] lg:px-8 ${compact ? 'h-12' : 'h-[3.75rem]'}`}>
        {variant === 'public' ? (
          <span className="flex min-w-0 items-center gap-2">
            <LogoMark size="sm" />
            <span className="font-display truncate text-sm font-semibold text-mist-50">
              Panic Support
            </span>
          </span>
        ) : (
          <>
            <span className="hidden shrink-0 min-[420px]:block lg:hidden">
              <LogoMark size="sm" />
            </span>
            {/* A <p>, not an <h1>: each screen keeps its own heading,
                and screen changes are already announced in App. */}
            <p className="font-display min-w-0 flex-1 truncate text-base font-semibold text-mist-50 lg:text-lg">
              {title ?? t('nav.home')}
            </p>
          </>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-2">
          {variant === 'app' && onPanic && (
            <button
              type="button"
              onClick={onPanic}
              aria-label={t('nav.calmSpace')}
              title={t('nav.calmSpace')}
              className={`${iconButtonClass} border-glow-400/35 bg-glow-500/15 text-glow-300 lg:hidden`}
            >
              <IconHelp className="h-5 w-5" />
            </button>
          )}
          {variant === 'app' && onEmergency && (
            <button
              type="button"
              onClick={onEmergency}
              aria-label={t('nav.reachRelative')}
              title={t('nav.reachRelative')}
              className={`${iconButtonClass} border-rosesoft-300/40 bg-rosesoft-300/15 text-rosesoft-300 lg:hidden`}
            >
              <IconHeart className="h-5 w-5" />
            </button>
          )}
          {variant === 'app' && (
            <div className="relative" ref={panelRef}>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPanel(panel === 'bell' ? null : 'bell')}
                  aria-label={tr('Reminders', 'রিমাইন্ডার')}
                  aria-expanded={panel === 'bell'}
                  className={`${iconButtonClass} relative`}
                >
                  <IconBell className="h-5 w-5" />
                  {dueCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-rosesoft-300 px-1 text-[11px] font-bold text-night-950">
                      {dueCount}
                    </span>
                  )}
                </button>
                {(userName || userEmail) && (
                  <button
                    type="button"
                    onClick={() => setPanel(panel === 'avatar' ? null : 'avatar')}
                    aria-label={tr('Your account', 'আপনার অ্যাকাউন্ট')}
                    aria-expanded={panel === 'avatar'}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-glow-400/40 bg-glow-500/15 text-sm font-bold text-glow-300"
                  >
                    {initial}
                  </button>
                )}
              </div>
              {panel === 'bell' && (
                <div className="absolute right-0 top-full z-40 mt-2 w-72 rounded-2xl border border-night-700/70 bg-night-900 p-4 shadow-xl">
                  <p className="text-sm font-semibold text-mist-50">{tr('Reminders', 'রিমাইন্ডার')}</p>
                  {dueCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => { setPanel(null); onOpenRoutine?.(); }}
                      className="mt-2 min-h-11 w-full text-left text-sm text-glow-300 underline-offset-4 hover:underline"
                    >
                      {tr(`${dueCount} routine reminder(s) due — open`, `${dueCount}টি রুটিন রিমাইন্ডারের সময় হয়েছে — খুলুন`)}
                    </button>
                  ) : (
                    <p className="mt-2 text-sm text-mist-400">{tr('Nothing due right now.', 'এখন কিছু বাকি নেই।')}</p>
                  )}
                  {guest && (
                    <p className="mt-2 text-xs text-mist-500">{tr('Guest data stays on this device.', 'অতিথির তথ্য এই ডিভাইসেই থাকে।')}</p>
                  )}
                </div>
              )}
              {panel === 'avatar' && (
                <div className="absolute right-0 top-full z-40 mt-2 w-64 rounded-2xl border border-night-700/70 bg-night-900 p-4 shadow-xl">
                  {userName && <p className="truncate text-sm font-semibold text-mist-50">{userName}</p>}
                  {userEmail && <p className="truncate text-xs text-mist-400">{userEmail}</p>}
                  <div className="mt-3 space-y-1">
                    <button type="button" onClick={() => { setPanel(null); onSettings?.(); }} className="min-h-11 w-full rounded-xl px-3 text-left text-sm text-mist-100 hover:bg-night-850">
                      {tr('Settings', 'সেটিংস')}
                    </button>
                    <button type="button" onClick={() => { setPanel(null); onSignOut?.(); }} className="min-h-11 w-full rounded-xl px-3 text-left text-sm text-rosesoft-300 hover:bg-night-850">
                      {tr('Sign out', 'সাইন আউট')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          {languageToggle}
          <button
            type="button"
            onClick={toggleDayNight}
            aria-pressed={dark}
            aria-label={dark ? t('header.toDay') : t('header.toNight')}
            title={dark ? t('header.toDay') : t('header.toNight')}
            className={iconButtonClass}
          >
            {dark ? (
              <IconSun className="h-5 w-5" />
            ) : (
              <IconMoon className="h-5 w-5" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
