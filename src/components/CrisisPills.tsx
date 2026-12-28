/**
 * Shared direct crisis-call pills reused across AIChat's panic shortcut bar,
 * Calm Plan, Faith Corner, and AuthScreen so every screen shares one pattern
 * and keeps one-tap tel:999 (>= 44px) visible in the first mobile viewport.
 */
import { useLanguage } from '../i18n/LanguageContext';
import { IconPhone } from './icons';

const baseChip =
  'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full border px-2 text-[13px] font-semibold sm:px-2.5';

export function Call999Pill({ className = '' }: { className?: string }) {
  const { tr } = useLanguage();
  return (
    <a
      href="tel:999"
      aria-label={tr('Call 999', '999-এ কল করুন')}
      className={`${baseChip} border-rosesoft-300/70 bg-rosesoft-300/25 px-3 font-bold text-rosesoft-300 hover:bg-rosesoft-300/35 ${className}`}
    >
      <IconPhone className="h-4 w-4 shrink-0" />
      <span className="whitespace-nowrap">{tr('Call 999', '999-এ কল')}</span>
    </a>
  );
}

export function KaanPeteRoiPill({
  className = '',
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const { tr } = useLanguage();
  return (
    <a
      href="tel:09612119911"
      aria-label={tr(
        'Call Kaan Pete Roi 09612-119911 (daily 3pm–3am, not 24/7; normal call charge may apply)',
        'কান পেতে রই 09612-119911-এ কল করুন (প্রতিদিন বিকেল ৩টা–রাত ৩টা, ২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)',
      )}
      className={`inline-flex min-h-11 items-center justify-center gap-x-1.5 rounded-full border border-glow-400/40 bg-glow-500/15 px-3 py-1 text-center font-semibold text-glow-300 hover:bg-glow-500/25 ${
        compact ? 'min-w-0 flex-1 text-[12px] leading-tight sm:text-[13px]' : 'flex-wrap gap-y-0 text-[13px] leading-snug'
      } ${className}`}
    >
      <IconPhone className="h-4 w-4 shrink-0" />
      {compact ? (
        <span className="flex min-w-0 flex-wrap items-center justify-center gap-x-1">
          <span className="whitespace-nowrap">
            {tr('Kaan Pete Roi', 'কান পেতে রই')}
          </span>
          <span className="whitespace-nowrap">09612-119911</span>
          <span>
            {tr('daily 3pm–3am', 'প্রতিদিন বিকেল ৩টা–রাত ৩টা')}
          </span>
        </span>
      ) : (
        <span>
          {tr(
            'Kaan Pete Roi 09612-119911 · daily 3pm–3am',
            'কান পেতে রই 09612-119911 · প্রতিদিন বিকেল ৩টা–রাত ৩টা',
          )}
        </span>
      )}
    </a>
  );
}

export function CrisisPillStrip({ className = '' }: { className?: string }) {
  const { tr } = useLanguage();
  return (
    <div
      role="group"
      aria-label={tr('Immediate crisis helplines', 'তাৎক্ষণিক জরুরি হেল্পলাইন')}
      className={`flex flex-nowrap items-stretch gap-1.5 ${className}`}
    >
      <Call999Pill />
      <KaanPeteRoiPill compact />
    </div>
  );
}
