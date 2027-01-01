/**
 * Shared presentational pieces. Quiet cards, soft type, large touch targets.
 */
import {
  Children,
  cloneElement,
  isValidElement,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { readStoredLanguage, useLanguage } from '../i18n/LanguageContext';
import { localeForLanguage } from '../i18n/format';
import {
  CRISIS_TEXT_BANNER,
  MEDICAL_SAFETY_BLOCK,
  isCrisisMessage,
  isPhysicalSymptomMessage,
} from '../lib/crisisDetection';

export const DEFAULT_CARD_STEPS_BN =
  '1. এটি খুব তীব্র লাগছে। প্যানিকের ঢেউ সাধারণত কেটে যায়; শারীরিক লক্ষণ নিয়ে দুশ্চিন্তা হলে বা অনিরাপদ বোধ করলে আমি 999 নম্বরে কল করব বা জরুরি চিকিৎসা নেব।\n2. শ্বাস ধীর করি: 4 গুনে শ্বাস নিই, 6 গুনে ছাড়ি — সহজভাবে, জোর ছাড়া।\n3. চারপাশে যা দেখতে, শুনতে ও অনুভব করতে পারি তার নাম বলি।\n4. অনুভূতিগুলোর সঙ্গে লড়াই না করে সেগুলোকে থাকতে দিই।\n5. একটি ছোট, নিরাপদ পরের ধাপ বেছে নিই।';

/** Lazy-screen fallback keeping tel:999 reachable while a chunk loads. */
export function CrisisFallback() {
  const { tr } = useLanguage();
  return (
    <div className="mx-auto max-w-3xl px-4 pt-10">
      <a href="tel:999" className="font-bold underline">
        {tr('Call 999', '৯৯৯-এ কল করুন')}
      </a>
    </div>
  );
}

/** Shared companion entry row (Calm space): one look, >=44px, below 999/Kaan. */
export function CompanionEntryButton({ onClick }: { onClick: () => void }) {
  const { tr } = useLanguage();
  return (
    <button
      type="button"
      onClick={onClick}
      className="press-feedback mb-5 min-h-11 w-full rounded-card border border-glow-400/30 bg-glow-500/10 px-4 py-3 text-left text-sm font-semibold text-glow-300"
    >
      {tr('Stay with me — talk with Joya/Joy', 'আমার সঙ্গে থাকুন — জয়া/জয়ের সঙ্গে কথা বলুন')}
    </button>
  );
}

/**
 * Screen-reader-only '(opens in a new tab)' suffix for external
 * target="_blank" links (#485, WCAG 3.2.5). Visible layout unchanged.
 * Links whose accessible name comes from aria-label must append the
 * same wording to the label instead (aria-label overrides content).
 */
export function NewTabHint() {
  const { tr } = useLanguage();
  return (
    <span className="sr-only">
      {' '}
      {tr('(opens in a new tab)', '(নতুন ট্যাবে খুলবে)')}
    </span>
  );
}

export function Screen({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`relative mx-auto max-w-7xl px-4 pt-5 sm:px-6 lg:px-8 lg:pt-8 2xl:max-w-[96rem] tabbar-pad ${className}`}>
      {children}
    </div>
  );
}

export function PageHeader({
  kicker,
  title,
  sub,
  action,
  spacingClass = 'mb-8',
  className = '',
}: {
  kicker?: string;
  title: ReactNode;
  sub?: string;
  action?: ReactNode;
  spacingClass?: string;
  className?: string;
}) {
  return (
    <header className={`${spacingClass} rise-in ${className}`}>
      {kicker && (
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-glow-300 mb-2">
          {kicker}
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="font-display text-[1.75rem] sm:text-[2.125rem] leading-[1.12] text-mist-50 font-medium">
          {title}
        </h1>
        {action}
      </div>
      {sub && (
        <p className="text-sm text-mist-500 mt-2.5 leading-relaxed max-w-[56ch]">
          {sub}
        </p>
      )}
    </header>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`card-surface rounded-card p-card ${className}`}
    >
      {children}
    </div>
  );
}

export function SectionTitle({
  children,
  sub,
}: {
  children: ReactNode;
  sub?: string;
}) {
  return (
    <div className="mb-5">
      <h2 className="font-display text-xl font-medium leading-snug text-mist-50">{children}</h2>
      {sub && <p className="text-sm text-mist-500 mt-1.5 leading-relaxed max-w-[56ch]">{sub}</p>}
    </div>
  );
}

export function PrimaryButton({
  children,
  onClick,
  type = 'button',
  disabled = false,
  className = '',
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  className?: string;
}) {
  // Soft ripple-bloom from the tap point (#194), reusing the existing
  // keyframe. Decorative only: aria-hidden, pointer-events-none,
  // absolutely positioned (no layout shift), capped, and never spawned
  // when disabled or under reduced motion (OS or sensory profile).
  // Keyboard activation still gets the scale/deepen via :active.
  const [ripples, setRipples] = useState<
    { id: number; x: number; y: number }[]
  >([]);
  const rippleId = useRef(0);
  const spawnRipple = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (disabled || event.button !== 0) return;
    if (event.currentTarget.closest('.sensory-reduce-motion')) return;
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const ripple = {
      id: ++rippleId.current,
      x: ((event.clientX - rect.left) / rect.width) * 100,
      y: ((event.clientY - rect.top) / rect.height) * 100,
    };
    setRipples((current) => [...current.slice(-2), ripple]);
    // Fallback cleanup if animationend is missed (tab hidden, etc.).
    window.setTimeout(() => {
      setRipples((current) =>
        current.filter((item) => item.id !== ripple.id),
      );
    }, 900);
  };
  return (
    <button
      type={type}
      onClick={onClick}
      onPointerDown={spawnRipple}
      disabled={disabled}
      className={`press-feedback relative isolate overflow-hidden min-h-12 rounded-pill bg-glow-400 disabled:opacity-45 disabled:cursor-not-allowed text-on-accent font-semibold px-5 py-3 w-full hover:bg-glow-300 ${className}`}
    >
      {ripples.map((ripple) => (
        <span
          key={ripple.id}
          aria-hidden="true"
          data-press-ripple=""
          onAnimationEnd={() =>
            setRipples((current) =>
              current.filter((item) => item.id !== ripple.id),
            )
          }
          className="ripple-bloom press-ripple pointer-events-none absolute h-24 w-24 rounded-full border-2 border-on-accent/40 bg-on-accent/10"
          style={{ left: `${ripple.x}%`, top: `${ripple.y}%` }}
        />
      ))}
      {children}
    </button>
  );
}

export function GhostButton({
  children,
  onClick,
  className = '',
  danger = false,
  disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  className?: string;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`press-feedback min-h-11 rounded-pill border px-4 py-2.5 text-sm font-medium w-full disabled:cursor-not-allowed disabled:opacity-45 ${
        danger
          ? 'border-rosesoft-300/30 text-rosesoft-300 hover:bg-rosesoft-300/10'
          : 'border-night-700/70 text-mist-300 hover:bg-night-850 hover:text-mist-100'
      } ${className}`}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  children,
  hint,
  error,
  className = '',
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  /**
   * Field-level validation error. Wired to the control with
   * `aria-invalid` + `aria-describedby` (merged with the hint id and any
   * describedby the control already carries), so screen readers announce
   * it as part of the field instead of as a detached alert.
   */
  error?: string;
  className?: string;
}) {
  const hintId = useId();
  const errorId = useId();
  const child = Children.count(children) === 1 ? Children.only(children) : null;
  let described = children;
  if (child && isValidElement(child)) {
    const props = child.props as {
      'aria-describedby'?: string;
      'aria-invalid'?: boolean | 'true' | 'false';
    };
    const describedBy = [
      props['aria-describedby'],
      hint ? hintId : undefined,
      error ? errorId : undefined,
    ]
      .filter(Boolean)
      .join(' ');
    if (describedBy || error) {
      described = cloneElement(
        child as ReactElement<{
          'aria-describedby'?: string;
          'aria-invalid'?: boolean;
        }>,
        {
          ...(describedBy ? { 'aria-describedby': describedBy } : {}),
          ...(error ? { 'aria-invalid': true } : {}),
        },
      );
    }
  }
  // Hint/error sit outside the <label> so they do not become part of the
  // control's accessible name; aria-describedby carries them instead.
  return (
    <div className={`mb-4 ${className}`}>
      <label className="block">
        <span className="block text-sm font-medium text-mist-300 mb-1.5">
          {label}
        </span>
        {described}
      </label>
      {hint && <span id={hintId} className="block text-xs text-mist-600 mt-1.5 leading-relaxed">{hint}</span>}
      {error && (
        <span id={errorId} className="block text-sm text-rosesoft-300 mt-1.5 leading-relaxed">
          {error}
        </span>
      )}
    </div>
  );
}

export function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`press-feedback inline-flex min-h-11 shrink-0 items-center justify-center rounded-pill px-4 py-2 text-sm font-medium border whitespace-nowrap ${
        active
          ? 'bg-glow-400/15 border-glow-400/40 text-glow-300'
          : 'bg-night-900/40 border-night-700/70 text-mist-500 hover:text-mist-300 hover:border-night-600'
      }`}
    >
      {children}
    </button>
  );
}

/**
 * On/off switch. The button itself is only the 44px-tall hit area; the
 * visible 48×28 pill is an inner span. That split matters: the global
 * `button { min-height: 2.75rem }` tap-target rule in index.css used to
 * inflate a bare `h-7 w-12` pill button to 48×44, rendering a circle with
 * the knob stuck in its top-left corner.
 *
 * Name it with `label` (aria-label) or `labelledBy` (id of visible text).
 * Native button keyboard behaviour (Space/Enter) toggles it.
 */
export function Switch({
  checked,
  onChange,
  label,
  labelledBy,
  disabled = false,
  id,
  className = '',
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  labelledBy?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={label}
      aria-labelledby={labelledBy}
      disabled={disabled}
      data-state={checked ? 'on' : 'off'}
      onClick={() => onChange(!checked)}
      className={`inline-flex h-11 w-14 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow-400 disabled:cursor-not-allowed disabled:opacity-45 ${className}`}
    >
      <span
        aria-hidden="true"
        className={`relative block h-7 w-12 rounded-full border transition-colors ${
          checked
            ? 'border-glow-400 bg-glow-400'
            : 'border-night-700/60 bg-night-700'
        }`}
      >
        {/* 22px knob, 2px in from the track edge; translate-x-5 (20px)
            mirrors that gap on the right, so it sits centred both ways. */}
        <span
          className={`absolute left-0.5 top-0.5 h-[22px] w-[22px] rounded-full bg-night-950 transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );
}

export function LoadErrorNotice({ message }: { message?: string }) {
  const { tr } = useLanguage();
  if (!message) return null;
  return (
    <div role="alert" className="mb-5 rounded-panel border border-rosesoft-300/30 bg-rosesoft-300/10 p-panel text-sm leading-relaxed text-mist-100">
      <p className="font-medium">{tr('Some of your saved data could not be loaded.', 'আপনার সংরক্ষিত কিছু তথ্য লোড করা যায়নি।')}</p>
      <p className="mt-1 text-mist-300">{tr('This does not mean it is gone. Check your connection and refresh when you are ready.', 'এর মানে এই নয় যে তথ্য হারিয়ে গেছে। সংযোগ দেখে, প্রস্তুত হলে পেজটি আবার লোড করুন।')}</p>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="text-center py-10 px-4">
      <div className="mx-auto mb-4 w-12 h-12 rounded-panel bg-glow-500/10 border border-glow-400/20 text-glow-300 flex items-center justify-center text-xl">
        {icon}
      </div>
      <h3 className="font-display text-lg text-mist-50 mb-1.5">{title}</h3>
      <p className="text-sm text-mist-500 leading-relaxed">{body}</p>
      {action && <div className="mx-auto mt-5 max-w-xs">{action}</div>}
    </div>
  );
}

export function SafetyNote({ compact = false }: { compact?: boolean }) {
  const { tr } = useLanguage();
  return (
    <p
      className={`text-mist-600 leading-relaxed ${
        compact ? 'text-xs mt-4' : 'text-xs mt-8'
      }`}
    >
      {tr(
        'This app is a personal support tool — not medical advice and not a replacement for professional treatment. If you notice new or severe physical symptoms, seek urgent medical evaluation rather than assuming they are anxiety. In immediate danger or with worrying physical symptoms, call 999 first (free, 24/7).',
        'এই অ্যাপটি ব্যক্তিগত সহায়তার একটি মাধ্যম — এটি চিকিৎসা পরামর্শ নয় এবং পেশাদার চিকিৎসার বিকল্পও নয়। নতুন বা গুরুতর শারীরিক লক্ষণ দেখলে সেগুলো উদ্বেগ ধরে না নিয়ে জরুরি চিকিৎসা মূল্যায়ন নিন। সরাসরি বিপদে বা উদ্বেগজনক শারীরিক লক্ষণে প্রথমে 999-এ কল করুন (ফ্রি, ২৪ ঘণ্টা)।',
      )}
    </p>
  );
}

/**
 * Non-blocking, on-device safety banner for free-text surfaces
 * (journal, check-in, episode, faith notes, worry balloon). The flag
 * is never stored and the person is never labelled; saving/deleting
 * stays entirely their choice (safety audit P1-12).
 */
export function CrisisTextBanner({
  text,
}: {
  text: string | readonly string[];
}) {
  const { language } = useLanguage();
  const joined = typeof text === 'string' ? text : text.join('\n');
  if (!joined.trim()) return null;
  const crisis = isCrisisMessage(joined);
  const physical = isPhysicalSymptomMessage(joined);
  if (!crisis && !physical) return null;
  const lang = language === 'bn' ? 'bn' : 'en';
  return (
    <div
      role="alert"
      data-testid="crisis-text-banner"
      className="mb-3 rounded-panel border border-glow-400/40 bg-glow-500/10 px-3.5 py-2.5 text-sm leading-relaxed text-mist-100"
    >
      {physical && <p className="mb-2">{MEDICAL_SAFETY_BLOCK[lang]}</p>}
      {crisis && <p>{CRISIS_TEXT_BANNER[lang]}</p>}
      <p className="mt-2 flex flex-wrap gap-3 font-semibold">
        <a href="tel:999" className="text-glow-300 underline">
          {lang === 'bn' ? '999-এ কল করুন' : 'Call 999'}
        </a>
        <a href="tel:09612119911" className="text-glow-300 underline">
          {lang === 'bn'
            ? 'কান পেতে রই 09612-119911'
            : 'Kaan Pete Roi 09612-119911'}
        </a>
      </p>
    </div>
  );
}

export function fmtDate(ts: number): string {
  const locale = localeForLanguage(readStoredLanguage());
  return new Date(ts).toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function fmtDateTime(ts: number): string {
  const locale = localeForLanguage(readStoredLanguage());
  return new Date(ts).toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-hidden="true" className="card-surface rounded-card p-card space-y-3">
      <div className="h-4 bg-night-700/80 rounded-full w-2/3 animate-pulse" />
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="h-3 bg-night-700/60 rounded-full animate-pulse" />
      ))}
    </div>
  );
}

export function LogoMark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const px = size === 'xl' ? 80 : size === 'lg' ? 64 : size === 'sm' ? 36 : 48;
  const box =
    size === 'xl' ? 'h-20 w-20' : size === 'lg' ? 'h-16 w-16' : size === 'sm' ? 'h-9 w-9' : 'h-12 w-12';
  return (
    <img
      src="/icon-192.png"
      alt=""
      aria-hidden="true"
      className={`${box} shrink-0 object-contain`}
      width={px}
      height={px}
    />
  );
}

/**
 * Calm in-app replacement for window.confirm() on destructive actions.
 * Resolves true only when the user taps the confirm button; Escape,
 * backdrop tap, or Cancel resolve false. Focus moves to Cancel first
 * (the safe choice) and returns to the opener afterwards.
 */
export function confirmDialog(message: string, confirmLabel = 'Delete'): Promise<boolean> {
  // Plain function (no hook): read the stored choice, like ErrorBoundary.
  const tr = (en: string, bn: string) =>
    readStoredLanguage() === 'bn' ? bn : en;
  return new Promise((resolve) => {
    const opener = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const overlay = document.createElement('div');
    overlay.className = 'fixed inset-0 z-[70] grid place-items-center bg-night-950/85 p-4 backdrop-blur-sm';
    const box = document.createElement('div');
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', message);
    box.className = 'card-surface w-full max-w-sm rounded-card p-5';
    const text = document.createElement('p');
    text.className = 'text-sm leading-relaxed text-mist-100';
    text.textContent = message;
    const row = document.createElement('div');
    row.className = 'mt-4 flex gap-2';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = tr('Cancel', 'বাতিল');
    cancel.className = 'flex-1 min-h-11 rounded-panel border border-night-700/70 px-4 text-sm font-medium text-mist-100';
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.textContent =
      confirmLabel === 'Delete' ? tr('Delete', 'মুছে ফেলুন') : confirmLabel;
    confirm.className = 'flex-1 min-h-11 rounded-panel border border-rosesoft-300/40 bg-rosesoft-300/15 px-4 text-sm font-semibold text-rosesoft-300';
    const done = (value: boolean) => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = previousOverflow;
      overlay.remove();
      opener?.focus?.();
      resolve(value);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); done(false); }
      if (e.key === 'Tab') {
        e.preventDefault();
        (document.activeElement === confirm ? cancel : confirm).focus();
      }
    };
    cancel.addEventListener('click', () => done(false));
    confirm.addEventListener('click', () => done(true));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) done(false); });
    document.addEventListener('keydown', onKey, true);
    row.append(cancel, confirm);
    box.append(text, row);
    overlay.append(box);
    document.body.append(overlay);
    cancel.focus();
  });
}
