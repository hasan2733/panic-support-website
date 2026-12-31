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
import { useEffect } from 'react';
import { useAppearance, type Theme } from '../context/AppearanceContext';
import { useLanguage } from '../i18n/LanguageContext';
import { IconHeart, IconHelp, IconMoon, IconSun } from './icons';
import { LogoMark } from './ui';

/** Remembers the last light/dark pair for the day/night toggle. */
const HEADER_THEME_PAIR_KEY = 'psw_header_theme_pair';

const DARK_THEMES: readonly Theme[] = ['night', 'midnight', 'moss', 'dusk'];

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
  onSignIn,
  onPanic,
  onEmergency,
}: {
  /** Current screen name; the app variant falls back to Home. */
  title?: string | null;
  variant?: 'app' | 'public';
  guest?: boolean;
  /** Slimmer phone bar (chat shell: every pixel goes to messages). */
  compact?: boolean;
  onSignIn?: () => void;
  onPanic?: () => void;
  onEmergency?: () => void;
}) {
  const { theme, setTheme } = useAppearance();
  const { languageChoice, setLanguage, t } = useLanguage();
  const dark = isDarkTheme(theme);

  // Track the last theme used on each side (including picks made in
  // Settings) so the toggle returns to the user's own pair.
  useEffect(() => {
    rememberTheme(theme);
  }, [theme]);

  const toggleDayNight = () => {
    const pair = readThemePair();
    setTheme(dark ? (pair.light ?? 'day') : (pair.dark ?? 'night'));
  };

  const languageOptions = [
    { value: 'en', label: 'EN', name: 'English', ariaName: undefined },
    { value: 'bn', label: 'বাংলা', name: 'বাংলা', ariaName: undefined },
    { value: 'bn-Latn', label: 'Roman', name: 'Roman Bangla', ariaName: 'Roman Bangla' },
  ] as const;
  const currentIndex = languageOptions.findIndex(
    (option) => option.value === languageChoice,
  );
  const nextLanguage = languageOptions[(currentIndex + 1) % languageOptions.length];

  const languageToggle = (
    <>
      {/* Segmented control where there is room… */}
      <div
        role="group"
        aria-label={t('header.language')}
        className="hidden shrink-0 items-center gap-0.5 rounded-full border border-night-700/70 bg-night-900/60 p-1 sm:flex"
      >
        {languageOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-label={option.ariaName}
            aria-pressed={languageChoice === option.value}
            onClick={() => setLanguage(option.value)}
            className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 text-xs font-semibold shadow-none transition-colors ${
              option.value === 'bn' ? 'font-bengali ' : ''
            }${
              languageChoice === option.value
                ? 'bg-glow-500/20 text-glow-300'
                : 'text-mist-500 hover:text-mist-50'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {/* …and a single tap-to-cycle button on narrow screens. */}
      <button
        type="button"
        aria-label={`${t('header.language')}: ${nextLanguage.name}`}
        onClick={() => setLanguage(nextLanguage.value)}
        className={`${iconButtonClass} px-2.5 text-xs font-semibold sm:hidden ${nextLanguage.value === 'bn' ? 'font-bengali' : ''}`}
      >
        {nextLanguage.label}
      </button>
    </>
  );

  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-night-700/60 bg-night-950/85 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div
        className={`mx-auto flex max-w-7xl items-center gap-1.5 px-2.5 sm:gap-2 sm:px-6 lg:h-[3.75rem] lg:px-8 ${compact ? 'h-11' : 'h-[3.75rem]'}`}
      >
        {variant === 'public' ? (
          <span className="flex min-w-0 items-center gap-2">
            <LogoMark size="sm" />
            <span className="font-display truncate text-sm font-semibold text-mist-50">
              Panic Support
            </span>
          </span>
        ) : (
          <>
            <span className="shrink-0 lg:hidden">
              <LogoMark size="sm" />
            </span>
            {/* A <p>, not an <h1>: each screen keeps its own heading,
                and screen changes are already announced in App. */}
            {/* Wrap to two lines instead of truncating: long Bangla
                titles (আমার শান্ত পরিকল্পনা, এপিসোড ট্র্যাকার) were cut
                to ~80px at 360px beside the crisis/language/theme
                buttons. Two snug lines fit the fixed header height. */}
            <p className="font-display line-clamp-2 min-w-0 flex-1 break-words text-sm font-semibold leading-tight text-mist-50 sm:text-base lg:text-lg">
              {title ?? t('nav.home')}
            </p>
          </>
        )}

        <div className="ms-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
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
          {variant === 'app' && guest && onSignIn && (
            <button
              type="button"
              onClick={onSignIn}
              // Hidden on narrow screens: the title and crisis buttons
              // matter more there, and guest screens offer Sign in
              // in-content as well.
              className="hidden min-h-11 shrink-0 items-center rounded-full px-3 text-sm font-semibold text-glow-300 transition-colors hover:underline sm:inline-flex"
            >
              {t('auth.signIn')}
            </button>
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
