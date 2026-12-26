/**
 * Shared presentational pieces. Quiet cards, soft type, large touch targets.
 */
import { Children, cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react';
import { readStoredLanguage, useLanguage } from '../i18n/LanguageContext';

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
  className = '',
}: {
  kicker?: string;
  title: ReactNode;
  sub?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`mb-8 rise-in ${className}`}>
      {kicker && (
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-glow-400 mb-2">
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
      className={`card-surface rounded-3xl p-5 ${className}`}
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
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`min-h-12 rounded-full bg-glow-400 disabled:opacity-45 disabled:cursor-not-allowed text-on-accent font-semibold px-5 py-3 w-full hover:bg-glow-300 active:scale-[0.99] transition-transform ${className}`}
    >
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
      onClick={onClick}
      disabled={disabled}
      className={`min-h-11 rounded-full border px-4 py-2.5 text-sm font-medium w-full active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 ${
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
  className = '',
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  className?: string;
}) {
  const hintId = useId();
  const child = Children.count(children) === 1 ? Children.only(children) : null;
  const described =
    hint && child && isValidElement(child)
      ? cloneElement(child as ReactElement<{ 'aria-describedby'?: string }>, {
          'aria-describedby': hintId,
        })
      : children;
  return (
    <label className={`block mb-4 ${className}`}>
      <span className="block text-sm font-medium text-mist-300 mb-1.5">
        {label}
      </span>
      {described}
      {hint && <span id={hintId} className="block text-xs text-mist-600 mt-1.5 leading-relaxed">{hint}</span>}
    </label>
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
      className={`inline-flex min-h-11 items-center justify-center rounded-full px-4 py-2 text-sm font-medium border whitespace-nowrap ${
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
    <div role="alert" className="mb-5 rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 p-4 text-sm leading-relaxed text-mist-100">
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
    <div role="status" aria-live="polite" className="text-center py-10 px-4">
      <div className="mx-auto mb-4 w-12 h-12 rounded-2xl bg-glow-500/10 border border-glow-400/20 text-glow-300 flex items-center justify-center text-xl">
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
        'This app is a personal support tool — not medical advice and not a replacement for professional treatment. If you notice new or severe physical symptoms, seek urgent medical evaluation rather than assuming they are anxiety.',
        'এই অ্যাপটি ব্যক্তিগত সহায়তার একটি মাধ্যম — এটি চিকিৎসা পরামর্শ নয় এবং পেশাদার চিকিৎসার বিকল্পও নয়। নতুন বা গুরুতর শারীরিক লক্ষণ দেখলে সেগুলো উদ্বেগ ধরে না নিয়ে জরুরি চিকিৎসা মূল্যায়ন নিন।',
      )}
    </p>
  );
}

export function fmtDate(ts: number): string {
  const locale = readStoredLanguage() === 'bn' ? 'bn-BD' : undefined;
  return new Date(ts).toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function fmtDateTime(ts: number): string {
  const locale = readStoredLanguage() === 'bn' ? 'bn-BD' : undefined;
  return new Date(ts).toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function Spinner({
  size = 'md',
  className = '',
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const sizeClasses = {
    sm: 'h-4 w-4 border-2',
    md: 'h-5 w-5 border-2',
    lg: 'h-8 w-8 border-2',
  };
  return (
    <svg
      className={`animate-spin ${sizeClasses[size]} ${className}`}
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
      />
    </svg>
  );
}

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-hidden="true" className="card-surface rounded-3xl p-5 space-y-3">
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
      src="/logo.png"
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
    const overlay = document.createElement('div');
    overlay.className = 'fixed inset-0 z-[70] grid place-items-center bg-night-950/85 p-4 backdrop-blur-sm';
    const box = document.createElement('div');
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', message);
    box.className = 'card-surface w-full max-w-sm rounded-3xl p-5';
    const text = document.createElement('p');
    text.className = 'text-sm leading-relaxed text-mist-100';
    text.textContent = message;
    const row = document.createElement('div');
    row.className = 'mt-4 flex gap-2';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = tr('Cancel', 'বাতিল');
    cancel.className = 'flex-1 min-h-11 rounded-2xl border border-night-700/70 px-4 text-sm font-medium text-mist-100';
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.textContent =
      confirmLabel === 'Delete' ? tr('Delete', 'মুছে ফেলুন') : confirmLabel;
    confirm.className = 'flex-1 min-h-11 rounded-2xl border border-rosesoft-300/40 bg-rosesoft-300/15 px-4 text-sm font-semibold text-rosesoft-300';
    const done = (value: boolean) => {
      document.removeEventListener('keydown', onKey, true);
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
