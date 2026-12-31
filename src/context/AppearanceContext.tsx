import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

export type Theme =
  | 'day'
  | 'night'
  | 'read'
  | 'ocean'
  | 'harbor'
  | 'sage'
  | 'sand'
  | 'lavender'
  | 'rose'
  | 'midnight'
  | 'moss'
  | 'dusk';
export type FontSize = 'normal' | 'large' | 'larger';
/** Reading-spacing comfort (#489): 'relaxed' loosens line/word (and,
    outside Bangla, letter) spacing for body/reading text via
    html[data-reading-spacing] in index.css. 'default' is pixel-
    identical to the pre-setting layout. */
export type ReadingSpacing = 'default' | 'relaxed';
/** Low-stimulation display (#375 F13 gap): persisted with the rest
    of Appearance, applied as html[data-low-stimulation] so CSS can
    still animation/ambient decoration app-wide, and read by Panic
    Mode to show fewer cards in one column. One Settings entry
    (Appearance card) owns it; crisis numbers are never hidden. */
/** Accent colour family (#199): swaps primary-role CSS variables
    under html[data-accent], independent of the theme. */
export type Accent = 'sage' | 'teal' | 'ocean' | 'lavender' | 'clay';
export const ACCENTS: readonly Accent[] = ['sage', 'teal', 'ocean', 'lavender', 'clay'];

/** Every selectable theme, in picker order (light calm styles, then quiet dark styles). */
export const THEMES: readonly Theme[] = [
  'day',
  'sage',
  'ocean',
  'harbor',
  'sand',
  'lavender',
  'rose',
  'read',
  'night',
  'moss',
  'midnight',
  'dusk',
];

/** Browser chrome colour per theme (matches --color-night-950 in index.css). */
export const THEME_META_COLOR: Record<Theme, string> = {
  day: '#f7f8f4',
  night: '#101713',
  read: '#f4efe2',
  ocean: '#eef5f5',
  harbor: '#edf3f5',
  sage: '#f2f6ee',
  sand: '#f6f1ea',
  lavender: '#f4f1f9',
  rose: '#faf2f1',
  midnight: '#0c1424',
  moss: '#111a16',
  dusk: '#17131e',
};

interface Appearance {
  theme: Theme;
  fontSize: FontSize;
  accent: Accent;
  readingSpacing: ReadingSpacing;
  lowStimulation: boolean;
  setTheme: (theme: Theme) => void;
  setFontSize: (fontSize: FontSize) => void;
  setAccent: (accent: Accent) => void;
  setReadingSpacing: (readingSpacing: ReadingSpacing) => void;
  setLowStimulation: (lowStimulation: boolean) => void;
}

type AppearanceState = Pick<
  Appearance,
  'theme' | 'fontSize' | 'accent' | 'readingSpacing' | 'lowStimulation'
>;

export const APPEARANCE_STORAGE_KEY = 'psw_appearance';
/** Same-tab sync (e.g. a second provider instance); cross-tab uses `storage`. */
export const APPEARANCE_CHANGED_EVENT = 'psw-appearance-changed';
const AppearanceContext = createContext<Appearance | null>(null);

function isTheme(value: string | undefined): value is Theme {
  return value !== undefined && (THEMES as readonly string[]).includes(value);
}

function isAccent(value: string | undefined): value is Accent {
  return value !== undefined && (ACCENTS as readonly string[]).includes(value);
}

function parseAppearance(raw: string | null): AppearanceState | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as {
      theme?: string;
      fontSize?: string;
      accent?: string;
      readingSpacing?: string;
      lowStimulation?: boolean;
    };
    if (!value || typeof value !== 'object') return null;
    return {
      theme: isTheme(value.theme) ? value.theme : 'day',
      fontSize:
        value.fontSize === 'large' || value.fontSize === 'larger'
          ? value.fontSize
          : 'normal',
      accent: isAccent(value.accent) ? value.accent : 'sage',
      // Older saved values have no readingSpacing: they load as
      // 'default', as does any unknown value.
      readingSpacing:
        value.readingSpacing === 'relaxed' ? 'relaxed' : 'default',
      // Older saved values have no lowStimulation: they load as off.
      lowStimulation: value.lowStimulation === true,
    };
  } catch {
    return null;
  }
}

function readAppearance(): AppearanceState {
  try {
    const saved = parseAppearance(localStorage.getItem(APPEARANCE_STORAGE_KEY));
    if (saved) return saved;
  } catch {
    // Invalid or unavailable local preferences fall back to the defaults.
  }
  let prefersDark = false;
  try {
    prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    // No media-query support: the light default is the accessible one.
  }
  return {
    theme: prefersDark ? 'night' : 'day',
    fontSize: 'normal',
    accent: 'sage',
    readingSpacing: 'default',
    lowStimulation: false,
  };
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [appearance, setAppearance] = useState(readAppearance);

  // Apply only. Persisting here (as before) turned the first visit's
  // OS-derived default into an explicit choice, so a later OS
  // light/dark change was never followed again; it also resurrected a
  // value another tab had just cleared. Only an explicit pick writes.
  useEffect(() => {
    document.documentElement.dataset.theme = appearance.theme;
    document.documentElement.dataset.fontSize = appearance.fontSize;
    document.documentElement.dataset.accent = appearance.accent;
    document.documentElement.dataset.readingSpacing =
      appearance.readingSpacing;
    document.documentElement.dataset.lowStimulation = String(
      appearance.lowStimulation,
    );
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', THEME_META_COLOR[appearance.theme]);
  }, [appearance]);

  // Single source of truth across tabs/instances: a theme or text-size
  // change anywhere applies here immediately, without a reload.
  useEffect(() => {
    const syncFromStorage = () => {
      let next: AppearanceState | null = null;
      try {
        next = parseAppearance(localStorage.getItem(APPEARANCE_STORAGE_KEY));
      } catch {
        next = null;
      }
      // Cleared/invalid elsewhere: keep showing the current choice
      // rather than snapping to a default mid-read.
      if (!next) return;
      setAppearance((current) =>
        current.theme === next.theme &&
          current.fontSize === next.fontSize &&
          current.accent === next.accent &&
          current.readingSpacing === next.readingSpacing &&
          current.lowStimulation === next.lowStimulation
          ? current
          : next,
      );
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === APPEARANCE_STORAGE_KEY) {
        syncFromStorage();
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(APPEARANCE_CHANGED_EVENT, syncFromStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(APPEARANCE_CHANGED_EVENT, syncFromStorage);
    };
  }, []);

  const update = useCallback(
    (patch: Partial<AppearanceState>) => {
      setAppearance((current) => {
        const next = { ...current, ...patch };
        if (
          next.theme === current.theme &&
          next.fontSize === current.fontSize &&
          next.accent === current.accent &&
          next.readingSpacing === current.readingSpacing &&
          next.lowStimulation === current.lowStimulation
        ) {
          return current;
        }
        try {
          localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Storage unavailable (private mode): the in-memory choice
          // still applies everywhere for this session.
        }
        // Notify any other provider instance in this tab. Deferred so
        // listeners never run inside this state updater.
        queueMicrotask(() =>
          window.dispatchEvent(new Event(APPEARANCE_CHANGED_EVENT)),
        );
        return next;
      });
    },
    [],
  );

  const value: Appearance = {
    ...appearance,
    setTheme: (theme) => update({ theme }),
    setFontSize: (fontSize) => update({ fontSize }),
    setAccent: (accent) => update({ accent }),
    setReadingSpacing: (readingSpacing) => update({ readingSpacing }),
    setLowStimulation: (lowStimulation) => update({ lowStimulation }),
  };

  return (
    <AppearanceContext.Provider value={value}>
      {children}
    </AppearanceContext.Provider>
  );
}

export function useAppearance(): Appearance {
  const value = useContext(AppearanceContext);
  if (!value) {
    throw new Error('useAppearance must be used inside <AppearanceProvider>');
  }
  return value;
}

const OPTIONAL_DEFAULTS: Appearance = {
  theme: 'day',
  fontSize: 'normal',
  accent: 'sage',
  readingSpacing: 'default',
  lowStimulation: false,
  setTheme: () => {},
  setFontSize: () => {},
  setAccent: () => {},
  setReadingSpacing: () => {},
  setLowStimulation: () => {},
};

/**
 * Appearance for surfaces that must also render without the
 * provider (Panic Mode on PIN-lock / guest-help paths and in
 * isolation): defaults instead of throwing, so low-stimulation
 * simply reads as off there.
 */
export function useAppearanceOptional(): Appearance {
  return useContext(AppearanceContext) ?? OPTIONAL_DEFAULTS;
}
