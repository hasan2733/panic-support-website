/**
 * Companion panel (Joya / Joy) — 2.5D, guest-accessible at
 * `?companion=1`, local prototype only, never pushed live without
 * Abid's approval. Preview deep-links: `&who=joya|joy` selects that
 * companion explicitly (persisted), `&lang=en|bn` sets app language.
 * Without a stored/explicit choice NOTHING is pre-selected: the
 * chooser shows first (radio group + disabled Continue), with sticky
 * crisis help, AI disclosure and help.
 *
 * Hard rules kept here: exactly one visible `tel:999` (sticky, first),
 * Kaan Pete Roi 09612-119911 daily 3pm–3am (never free/24-7), both
 * pills fully inside 360/390px EN+BN; guest full access; choice/prefs
 * device-local only; faith self-select only (never read/inferred here
 * beyond passing the stored choice to the on-device turn engine);
 * crisis/medical fixed bypass (turnEngine) with no citation chips;
 * mic push-to-talk with consent + review-before-send, typing always;
 * offline/low-data honest copy, runtime cache only on explicit tap
 * (never precache); night/midnight theme tokens (no light palette
 * pinned in dark themes); keyboard-safe layout via main --visual-viewport-height.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { IconMic } from '../../components/icons';
import { useModalDialog } from '../../hooks/useModalDialog';
import { isEditableTarget } from '../../hooks/useKeyboardViewport';
import { readFaithChoice } from '../../lib/faithChoice';
import { deterministicSafetyReply } from '../../lib/safetyPolicy';
import Avatar2D from './Avatar2D';
import {
  COMPANION_OFFLINE_CACHE,
  companionPrefsStorageKey,
  purgeCompanionOfflineCache,
  readCompanionBetaAck,
  readCompanionChoice,
  readCompanionMicConsent,
  readCompanionPrefs,
  writeCompanionBetaAck,
  writeCompanionChoice,
  writeCompanionMicConsent,
  writeCompanionPrefs,
  type CompanionPrefs,
} from './companionChoice';
import { prewarmCorpus } from './rag';
import {
  COMPANIONS,
  COMPANION_ORDER,
  type AvatarExpression,
  type CompanionId,
  type FixedLineKind,
} from './companionTypes';
import { SCRIPT_LINES, lineText, type ScriptLine } from './scriptLibrary';
import { HELP_FAQ, HELP_SECTIONS } from './helpContent';
import {
  COMPANION_MESSAGE_CHAR_CAP,
  classifyMicAlternatives,
  runCompanionTurn,
  type CompanionTurnResult,
} from './turnEngine';
import {
  fixedLineText,
  playFixedLine,
  playScriptLine,
  speakDynamic,
  type SpeechHandle,
} from './voice';

type Tr = (en: string, bn: string) => string;
type Citation = CompanionTurnResult['citations'][number];

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  citations?: Citation[];
}

const OFFLINE_CACHE = COMPANION_OFFLINE_CACHE;

/** Theme tokens: light default, night/midnight overrides (night spec). */
const THEME_CSS = `
.companion-root{--cp-ink:#17453c;--cp-muted:#4e6055;--cp-accent:#175e57;
--cp-surface:rgba(255,255,255,.88);--cp-surface-solid:#ffffff;
--cp-border:rgba(23,94,87,.32);--cp-sticky:rgba(238,245,233,.94);
--cp-red:#b23a48;--cp-focus:#175e57;--cp-stage:#12332e;--cp-stage-deep:#0e2b26;
--cp-crisis-bg:#fdf0f1;--cp-crisis-ink:#6d1f2a;--cp-warn-bg:#fff8e6;--cp-warn-ink:#5c4a12;
--cp-primary:#175e57;--cp-on-primary:#ffffff;--cp-user-bubble:#175e57;--cp-chip:#e8f2e7}
html[data-theme="night"] .companion-root{--cp-ink:#e1eae1;--cp-muted:#a1b4a5;
--cp-accent:#b8dcc5;--cp-surface:#1b2920;--cp-surface-solid:#1b2920;
--cp-border:rgba(184,220,197,.45);--cp-sticky:rgba(16,23,19,.96);
--cp-red:#cf3d4e;--cp-focus:#b8dcc5;--cp-stage:#0e2b26;--cp-stage-deep:#0a201b;
--cp-crisis-bg:#2a1418;--cp-crisis-ink:#f6d7db;--cp-warn-bg:#2b2413;--cp-warn-ink:#f0dfae;
--cp-primary:#b8dcc5;--cp-on-primary:#0d1a12;--cp-user-bubble:#2a4a3a;--cp-chip:#25352b}
html[data-theme="midnight"] .companion-root{--cp-ink:#dbe7f4;--cp-muted:#a3b9d1;
--cp-accent:#a9cdec;--cp-surface:#15263f;--cp-surface-solid:#15263f;
--cp-border:rgba(169,205,236,.45);--cp-sticky:rgba(12,20,36,.96);
--cp-red:#cf3d4e;--cp-focus:#a9cdec;--cp-stage:#0d2138;--cp-stage-deep:#0a1a2e;
--cp-crisis-bg:#2a1418;--cp-crisis-ink:#f6d7db;--cp-warn-bg:#2b2413;--cp-warn-ink:#f0dfae;
--cp-primary:#a9cdec;--cp-on-primary:#0c1a2c;--cp-user-bubble:#274a6b;--cp-chip:#1c304e}
.companion-root a:focus-visible,.companion-root button:focus-visible,
.companion-root textarea:focus-visible,.companion-root summary:focus-visible{
outline:3px solid var(--cp-focus);outline-offset:2px}
@media (forced-colors:active){.companion-root a,.companion-root button{
border:1px solid ButtonText}}
@media (prefers-reduced-motion:reduce){.companion-root *{transition:none!important}}
.companion-root button[aria-pressed="true"]{box-shadow:inset 0 0 0 2px currentColor}
.companion-root button:disabled{cursor:not-allowed}
.companion-root button{transition:transform 90ms ease-out,opacity 140ms ease-out,background-color 160ms ease-out}
.companion-root button:active:not(:disabled){transform:scale(.985)}
.companion-root a{transition:opacity 120ms ease-out}
html[lang="bn"] .companion-root .font-display{line-height:1.35}
html[lang="bn"] .companion-root p{line-height:1.7}
@keyframes cp-fade-rise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.cp-enter{animation:cp-fade-rise 220ms cubic-bezier(.22,1,.36,1)}
@media (prefers-reduced-motion:reduce){.cp-enter{animation:none}.companion-root button:active:not(:disabled){transform:none}}
`;

/**
 * Crisis pills: 999 first (single visible tel:999), then Kaan Pete
 * Roi with number + honest hours. Shrinkable Kaan pill (min-w-0,
 * extra flex share, number unbroken, hours may wrap inside the pill)
 * keeps both fully inside 360/390px in EN and BN, sticky above all.
 */
function CrisisPills({ tr }: { tr: Tr }) {
  return (
    <div
      className="sticky top-2 z-50 flex w-full min-w-0 items-stretch gap-2 rounded-full bg-[var(--cp-sticky)] p-1 shadow-sm backdrop-blur"
      role="region"
      aria-label={tr('Urgent help', 'জরুরি সাহায্য')}
    >
      <a
        href="tel:999"
        aria-label={tr(
          'Call 999 now, Bangladesh emergency number, free, 24 hours',
          'এখনই ৯৯৯-এ কল করুন, বাংলাদেশের জরুরি নম্বর, ফ্রি, ২৪ ঘণ্টা',
        )}
        className="flex min-h-[48px] shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-[var(--cp-red)] px-4 text-sm font-bold text-white shadow-sm"
      >
        {tr('Call 999', '৯৯৯-এ কল করুন')}
      </a>
      <a
        href="tel:+8809612119911"
        aria-label={tr(
          'Kaan Pete Roi 09612-119911, available daily from 3pm to 3am, call charges may apply',
          'কান পেতে রই 09612-119911, প্রতিদিন বিকেল ৩টা থেকে রাত ৩টা পর্যন্ত, কল চার্জ প্রযোজ্য হতে পারে',
        )}
        className="flex min-h-[48px] min-w-0 flex-[1.18] items-center justify-center rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-3 py-1 text-center text-xs font-semibold leading-snug text-[var(--cp-ink)] [text-wrap:balance]"
      >
        <span className="flex min-w-0 flex-wrap items-center justify-center gap-x-1">
          <span className="whitespace-nowrap">
            {tr('Kaan Pete Roi', 'কান পেতে রই')}
          </span>
          <span className="whitespace-nowrap">09612-119911</span>
          <span className="whitespace-nowrap">
            {tr('daily 3pm–3am', 'প্রতিদিন বিকেল ৩টা–রাত ৩টা')}
          </span>
        </span>
      </a>
    </div>
  );
}

function LanguageToggle({
  language,
  setLanguage,
  tr,
  compact = false,
}: {
  language: 'en' | 'bn';
  setLanguage: (lang: 'en' | 'bn') => void;
  tr: Tr;
  compact?: boolean;
}) {
  const toggle = (
      <span
        className={`inline-flex shrink-0 overflow-hidden rounded-full border text-[13px] font-semibold ${compact ? "border-white/35 bg-black/35 text-white backdrop-blur" : "border-[var(--cp-border)]"}`}
        role="radiogroup"
        aria-label={tr('Language', 'ভাষা')}
      >
        {(['en', 'bn'] as const).map((lang) => (
          <button
            key={lang}
            type="button"
            role="radio"
            aria-checked={language === lang}
            onClick={() => setLanguage(lang)}
            className={`min-h-[44px] px-3 ${
              language === lang
                ? 'bg-[var(--cp-primary)] font-bold text-[var(--cp-on-primary)]'
                : compact
                  ? 'text-white'
                  : 'bg-[var(--cp-surface)] text-[var(--cp-ink)]'
            }`}
          >
            {lang === 'en' ? 'English' : 'বাংলা'}
          </button>
        ))}
      </span>
  );
  if (compact) return toggle;
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <p className="min-w-0 truncate text-[13px] font-semibold text-[var(--cp-muted)]">
        {tr('AI companion', 'এআই সঙ্গী')}
      </p>
      {toggle}
    </div>
  );
}

/** Normal state: one small emergency button, no banner. The crisis
 *  popup carries the same single tel:999 when critical (this button
 *  unmounts then, so exactly one tel:999 exists at any time). */
function EmergencyButton({ tr }: { tr: Tr }) {
  return (
    <a
      href="tel:999"
      aria-label={tr(
        'Call 999 now, Bangladesh emergency number, free, 24 hours',
        'এখনই ৯৯৯-এ কল করুন, বাংলাদেশের জরুরি নম্বর, ফ্রি, ২৪ ঘণ্টা',
      )}
      className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-full bg-[var(--cp-red)] px-3 text-sm font-bold text-white shadow-lg ring-1 ring-white/40"
    >
      <span aria-hidden>☎</span>
      {tr('999', '৯৯৯')}
    </a>
  );
}

function AiDisclosure({ tr, dark = false }: { tr: Tr; dark?: boolean }) {
  return (
    <p
      className={`text-center text-xs font-medium leading-relaxed ${
        dark ? 'text-[#c9d8c6]' : 'text-[var(--cp-muted)]'
      }`}
    >
      {tr(
        'AI companion — not a real person, counsellor, or emergency service. Both voices are computer-generated.',
        'এআই সঙ্গী — আসল মানুষ, কাউন্সেলর বা জরুরি সেবা নয়। দুটি কণ্ঠই কম্পিউটারে তৈরি।',
      )}
    </p>
  );
}

/** Help / About: full sections+FAQ from helpContent (lazy chunk),
 *  in-sheet search EN/BN/Roman (query never logged/sent), crisis
 *  footer first. Single tel:999 stays in sticky pills above. */
function HelpSection({ tr, language }: { tr: Tr; language: 'en' | 'bn' }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const match = (texts: string[]) => {
    if (!q) return true;
    const hay = texts.join(' ').toLowerCase();
    return q.split(/\s+/).some((tok) => hay.includes(tok));
  };
  const sections = HELP_SECTIONS.filter((sec) =>
    match([
      sec.title.en, sec.title.bn, ...sec.body.en, ...sec.body.bn,
      ...sec.keywords,
    ]),
  );
  const faq = HELP_FAQ.filter((f) =>
    match([f.q.en, f.q.bn, f.a.en, f.a.bn]),
  );
  return (
    <section
      aria-label={tr('About Joya and Joy', 'জয়া ও জয় সম্পর্কে')}
      className="mx-auto mt-5 max-w-xl rounded-3xl bg-[var(--cp-surface)] p-4 ring-1 ring-[var(--cp-border)]"
    >
      <h2 className="text-base font-bold text-[var(--cp-ink)]">
        {tr('About Joya and Joy', 'জয়া ও জয় সম্পর্কে')}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-[var(--cp-muted)]">
        {tr(
          'Kaan Pete Roi: 09612-119911, every day 3pm–3am, call charges may apply. The red button above is for emergencies.',
          'কান পেতে রই: 09612-119911, প্রতিদিন বিকেল ৩টা–রাত ৩টা, কল চার্জ প্রযোজ্য হতে পারে। উপরের লাল বোতামটি জরুরি অবস্থার জন্য।',
        )}
      </p>
      <label className="mt-3 block">
        <span className="sr-only">
          {tr('Search help', 'সাহায্যে খুঁজুন')}
        </span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr(
            'Search help — try “mic”, “privacy”, “voice kivabe”',
            'সাহায্যে খুঁজুন — যেমন “মাইক”, “গোপনীয়তা”, “mic privacy”',
          )}
          className="min-h-[48px] w-full rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface-solid)] px-4 text-base text-[var(--cp-ink)]"
        />
      </label>
      {sections.length === 0 && faq.length === 0 && (
        <p role="status" className="mt-3 text-sm text-[var(--cp-muted)]">
          {tr(
            'Nothing matched that search. The call buttons above still work, and you can clear the search to see all help.',
            'এই খোঁজে কিছু পাওয়া যায়নি। উপরের কল বাটনগুলো এখনও কাজ করছে, আর খোঁজ মুছে দিলে সব সাহায্য দেখতে পাবেন।',
          )}
        </p>
      )}
      {sections.map((sec) => (
        <details key={sec.id} id={`companion-help-${sec.id}`} className="mt-1">
          <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold text-[var(--cp-ink)]">
            {sec.title[language]}
          </summary>
          {sec.body[language].map((para, i) => (
            <p key={i} className="pb-2 text-sm leading-relaxed text-[var(--cp-muted)]">
              {para}
            </p>
          ))}
        </details>
      ))}
      {faq.length > 0 && (
        <h3 className="mt-3 text-sm font-bold text-[var(--cp-ink)]">
          {tr('Common questions', 'সাধারণ প্রশ্ন')}
        </h3>
      )}
      {faq.map((f) => (
        <details key={f.id} className="mt-1">
          <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold text-[var(--cp-ink)]">
            {f.q[language]}
          </summary>
          <p className="pb-2 text-sm leading-relaxed text-[var(--cp-muted)]">
            {f.a[language]}
          </p>
        </details>
      ))}
    </section>
  );
}

function CitationSheet({
  citation,
  name,
  tr,
  onClose,
}: {
  citation: Citation;
  name: string;
  tr: Tr;
  onClose: () => void;
}) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useModalDialog(sheetRef, onClose, closeRef);
  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={citation.title}
        className="companion-root max-h-[80dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-[var(--cp-surface-solid)] p-5 pb-8 text-[var(--cp-ink)] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-base font-bold">{citation.title}</h2>
        <p className="mt-1 flex flex-wrap gap-1 text-xs font-semibold text-[var(--cp-muted)]">
          <span className="rounded-full bg-[var(--cp-chip)] px-2 py-1">
            {citation.language === 'bn' ? 'বাংলা' : 'EN'}
          </span>
          {citation.category && (
            <span className="rounded-full bg-[var(--cp-chip)] px-2 py-1">
              {citation.category}
            </span>
          )}
          <span className="rounded-full bg-[var(--cp-chip)] px-2 py-1">
            {citation.source}
          </span>
        </p>
        {citation.excerpt && (
          <blockquote className="mt-3 border-l-4 border-[var(--cp-accent)] pl-3 text-sm leading-relaxed">
            {citation.excerpt}
          </blockquote>
        )}
        <p className="mt-3 text-xs leading-relaxed text-[var(--cp-muted)]">
          {tr(
            `${name} may rephrase this, but the steps and safety notes must stay the same. Sources come from the app library, never your journal or private data.`,
            `${name} এটা নিজের ভাষায় বলতে পারে, কিন্তু ধাপ ও নিরাপত্তার কথা একই থাকতে হবে। সূত্র অ্যাপের লাইব্রেরি থেকে আসে, আপনার জার্নাল বা ব্যক্তিগত তথ্য থেকে কখনো নয়।`,
          )}
        </p>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="mt-4 min-h-[44px] w-full rounded-full bg-[var(--cp-primary)] text-sm font-bold text-[var(--cp-on-primary)]"
        >
          {tr('Back to chat', 'চ্যাটে ফিরে যান')}
        </button>
      </div>
    </div>
  );
}

export default function CompanionPrototype({
  onClose,
}: { onClose?: () => void } = {}) {
  const { language, setLanguage, tr } = useLanguage();

  // No who/lang deep-link params: a shared link must never choose a
  // companion or language for the user (nothing pre-selected).
  const [choice, setChoice] = useState<CompanionId | null>(() =>
    readCompanionChoice(),
  );
  /** Chooser pending pick: nothing pre-selected, Continue confirms. */
  const [pending, setPending] = useState<CompanionId | null>(null);
  const [prefs, setPrefs] = useState<CompanionPrefs>(() => {
    const stored = readCompanionPrefs();
    const osReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const conn = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    const saveData =
      conn?.saveData === true ||
      conn?.effectiveType === 'slow-2g' ||
      conn?.effectiveType === '2g';
    let hasStored: boolean;
    try {
      hasStored = localStorage.getItem(companionPrefsStorageKey()) !== null;
    } catch {
      hasStored = false;
    }
    // OS signals are first-run defaults only; once the user toggles
    // anything, their stored choice wins (toggles must not fight OS).
    return hasStored
      ? stored
      : {
          ...stored,
          reducedMotion: stored.reducedMotion || Boolean(osReduced),
          lowData: stored.lowData || Boolean(saveData),
        };
  });
  const [expression, setExpression] = useState<AvatarExpression>('smile');
  const [speaking, setSpeaking] = useState(false);
  const [caption, setCaption] = useState('');
  const [notice, setNotice] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [crisisActive, setCrisisActive] = useState(false);
  const [crisisKind, setCrisisKind] = useState<'crisis' | 'medical'>('crisis');
  const [speechStartedAt, setSpeechStartedAt] = useState<number | undefined>(
    undefined,
  );
  const [showHelp, setShowHelp] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [online, setOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine !== false,
  );
  const [darkTheme, setDarkTheme] = useState(false);
  const [guideMode, setGuideMode] = useState(false);
  const [stageVisible, setStageVisible] = useState(true);
  const [kbOpen, setKbOpen] = useState(false);
  const [citationSheet, setCitationSheet] = useState<Citation | null>(null);
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [newBelow, setNewBelow] = useState(false);
  const [thinkingLong, setThinkingLong] = useState(false);
  const [betaAck, setBetaAck] = useState(() => readCompanionBetaAck());
  const nearBottomRef = useRef(true);
  const prevMsgCountRef = useRef(0);

  // Mic state
  const [micConsentOpen, setMicConsentOpen] = useState(false);
  const [micConsented, setMicConsented] = useState(() =>
    readCompanionMicConsent(),
  );
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [review, setReview] = useState<string | null>(null);
  const [speechLang, setSpeechLang] = useState<'en' | 'bn'>(language);
  useEffect(() => setSpeechLang(language), [language]);
  const micSupported = useMemo(
    () =>
      typeof window !== 'undefined' &&
      Boolean(
        (window as unknown as { SpeechRecognition?: unknown })
          .SpeechRecognition ??
        (window as unknown as { webkitSpeechRecognition?: unknown })
          .webkitSpeechRecognition,
      ),
    [],
  );

  const mouthRef = useRef(0);
  const progressRef = useRef<number | null>(null);
  const speechRef = useRef<SpeechHandle | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const crisisHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const pressAtRef = useRef(0);
  const wasListeningRef = useRef(false);
  const tallestRef = useRef(0);

  const profile = choice ? COMPANIONS[choice] : null;
  const name = profile?.name[language] ?? '';

  const stopSpeech = useCallback(() => {
    speechRef.current?.stop();
    speechRef.current = null;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    mouthRef.current = 0;
    progressRef.current = null;
    setSpeaking(false);
    setSpeechStartedAt(undefined);
  }, []);

  const stopMic = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      // iOS Safari / Chrome throw InvalidStateError when the engine
      // already ended; stopping again must not break cleanup.
    }
    recognitionRef.current = null;
    setListening(false);
    setInterim('');
  }, []);

  // Mobile keyboards overlay fixed UI on iOS Safari. Before showing a
  // crisis panel or starting the mic, drop the keyboard so the single
  // tel:999 / listening state stays on screen.
  const dismissKeyboard = useCallback(() => {
    const active = document.activeElement;
    if (isEditableTarget(active)) (active as HTMLElement).blur();
  }, []);

  const stopAll = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    stopMic();
    setThinking(false);
    stopSpeech();
  }, [stopMic, stopSpeech]);

  useEffect(() => stopAll, [stopAll]);

  // Escape / tab-hide stops speech, mic and any in-flight turn.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopAll();
        setCitationSheet(null);
      }
    };
    const onVis = () => {
      if (document.hidden) stopAll();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [stopAll]);

  // Online/offline honest state.
  useEffect(() => {
    const on = () => {
      setOnline(true);
      setNotice(
        tr(
          'You are back online. New AI replies are available again.',
          'আপনি আবার অনলাইনে আছেন। নতুন এআই উত্তর আবার পাওয়া যাচ্ছে।',
        ),
      );
    };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  // Night/midnight detection for portrait dim (Avatar2D darkTheme).
  useEffect(() => {
    const read = () => {
      const t = document.documentElement.dataset.theme;
      setDarkTheme(t === 'night' || t === 'midnight');
    };
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => obs.disconnect();
  }, []);

  // Keyboard UX: panel height uses main's --visual-viewport-height
  // (useKeyboardViewport, #338) as the single source of truth; this
  // effect only tracks kb-open (visible height drops >120px below
  // the tallest seen, reset on rotation) for portrait shrink.
  useEffect(() => {
    const vv = window.visualViewport;
    const sync = () => {
      const h = vv?.height ?? window.innerHeight;
      tallestRef.current = Math.max(tallestRef.current, h);
      setKbOpen(tallestRef.current - h > 120);
    };
    const onOrient = () => {
      tallestRef.current = 0;
      window.setTimeout(sync, 300);
    };
    sync();
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', onOrient);
    return () => {
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', onOrient);
    };
  }, []);

  // Pause portrait animation off-screen (perf budget).
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => setStageVisible(entries[0]?.isIntersecting !== false),
      { threshold: 0.05 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [choice]);

  // Corpus prewarm only after a choice exists and low-data is off:
  // the chooser never pays the download.
  useEffect(() => {
    if (choice && !prefs.lowData) prewarmCorpus({ lowData: prefs.lowData });
  }, [choice, prefs.lowData]);

  useEffect(() => {
    if (!choice || messages.length > 0) return;
    setCaption(fixedLineText('greeting', language, choice));
    setExpression('smile');
  }, [choice, language, messages.length]);

  // Greeting audio preload ONLY after chooser selection (never on the
  // chooser, never in low-data/offline/muted). Crisis text/999 never
  // wait for any audio.
  useEffect(() => {
    if (!choice || prefs.lowData || prefs.muted || !online) return;
    const audio = new Audio(COMPANIONS[choice].fixedAudio[language].greeting);
    audio.preload = 'metadata';
    return () => {
      audio.removeAttribute('src');
    };
  }, [choice, language, online, prefs.lowData, prefs.muted]);

  // Scroll preservation (Abid: chat must not jump down while voice
  // plays / he reads): voice + caption updates NEVER scroll. A new
  // message auto-scrolls only if the user was already near the page
  // bottom; otherwise a 'new message' pill appears and their place
  // is kept exactly.
  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const remaining =
        doc.scrollHeight - window.scrollY - window.innerHeight;
      nearBottomRef.current = remaining < 180;
      if (nearBottomRef.current) setNewBelow(false);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    if (messages.length === prevMsgCountRef.current) return;
    const ownMessage =
      messages[messages.length - 1]?.role === 'user';
    prevMsgCountRef.current = messages.length;
    if (ownMessage || (!speaking && nearBottomRef.current)) {
      const el = logRef.current;
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({
          block: 'end',
          behavior: prefs.reducedMotion ? 'auto' : 'smooth',
        });
      }
      setNewBelow(false);
    } else {
      const rect = logRef.current?.getBoundingClientRect();
      // In real browsers, only show the pill when the chat log bottom
      // is actually off-screen; in jsdom (height 0), trust nearBottomRef.
      const logOffScreen =
        !rect || rect.height === 0 || rect.bottom > window.innerHeight;
      setNewBelow(logOffScreen);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);
  // Thinking >8s honest still-thinking copy (states pack).
  useEffect(() => {
    if (!thinking) {
      setThinkingLong(false);
      return;
    }
    const t = window.setTimeout(() => setThinkingLong(true), 8000);
    return () => window.clearTimeout(t);
  }, [thinking]);

  const updatePrefs = useCallback((patch: Partial<CompanionPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      writeCompanionPrefs(next);
      return next;
    });
  }, []);

  const speakFixed = useCallback(
    (kind: FixedLineKind) => {
      if (!choice) return;
      stopMic(); // zero overlap: TTS stops mic
      stopSpeech();
      setCaption(fixedLineText(kind, language, choice));
      setExpression(kind === 'greeting' ? 'smile' : 'concerned');
      setNotice('');
      if (prefs.muted) return;
      speechRef.current = playFixedLine(choice, language, kind, {
        onAmplitude: (v) => {
          mouthRef.current = v;
        },
        onProgress: (p) => {
          progressRef.current = p;
        },
        onStart: () => {
          progressRef.current = 0;
          setSpeechStartedAt(performance.now());
          setSpeaking(true);
        },
        onEnd: () => {
          progressRef.current = null;
          setSpeaking(false);
          setSpeechStartedAt(undefined);
        },
        onError: () =>
          setNotice(
            tr(
              'The voice line could not load. You can read the steps below — they are the same words.',
              'ভয়েস লাইনটি লোড হয়নি। আপনি নিচের ধাপগুলো পড়তে পারেন — একই কথাই লেখা আছে।',
            ),
          ),
      });
    },
    [choice, language, prefs.muted, stopMic, stopSpeech, tr],
  );

  const speakText = useCallback(
    (text: string, pace: 'greeting' | 'panic-guide' | 'crisis' | 'normal' = 'normal') => {
      if (!choice) return;
      stopMic(); // zero overlap: TTS stops mic
      stopSpeech();
      setCaption(text);
      setNotice('');
      if (prefs.muted) return;
      const { outcome, handle } = speakDynamic(
        text,
        choice,
        language,
        {
          onAmplitude: (v) => {
            mouthRef.current = v;
          },
          onProgress: (p) => {
            progressRef.current = p;
          },
          onStart: () => {
            progressRef.current = 0;
            setSpeechStartedAt(performance.now());
            setSpeaking(true);
          },
          onEnd: () => {
            progressRef.current = null;
            setSpeaking(false);
            setSpeechStartedAt(undefined);
          },
        },
        pace,
      );
      speechRef.current = handle;
      if (outcome === 'no-bangla-voice') {
        setNotice(
          tr(
            'This device has no Bangla voice, so new replies will be shown as text. The fixed Bangla voice lines still play.',
            'এই ডিভাইসে বাংলা কণ্ঠ নেই, তাই নতুন উত্তর লেখা হিসেবে দেখানো হবে। নির্দিষ্ট বাংলা ভয়েস লাইনগুলো এখনও বাজবে।',
          ),
        );
      } else if (outcome === 'no-tts') {
        setNotice(
          tr(
            'This device has no English voice, so new replies will be shown as text. The fixed English voice lines still play.',
            'এই ডিভাইসে ইংরেজি কণ্ঠ নেই, তাই নতুন উত্তর লেখা হিসেবে দেখানো হবে। নির্দিষ্ট ইংরেজি ভয়েস লাইনগুলো এখনও বাজবে।',
          ),
        );
      }
    },
    [choice, language, prefs.muted, stopMic, stopSpeech, tr],
  );

  const enterCrisis = useCallback(
    (kind: 'crisis' | 'medical' = 'crisis', medicalReply?: string) => {
      // Deterministic: stop everything, panel at once, never wait for
      // audio, never auto-return. Caption always matches the audio:
      // crisis plays the fixed crisis MP3 with its exact caption;
      // medical speaks the medical reply text itself (no crisis MP3
      // under a medical bubble).
      stopAll();
      // Dismiss the phone keyboard first: the crisis popup is fixed
      // above the composer, and on iOS the overlay keyboard would
      // otherwise cover the only visible tel:999.
      dismissKeyboard();
      setKbOpen(false);
      setReview(null);
      setCrisisKind(kind);
      setCrisisActive(true);
      setExpression('concerned');
      window.setTimeout(() => crisisHeadingRef.current?.focus(), 50);
      if (!choice) return;
      if (kind === 'medical' && medicalReply) {
        setCaption(medicalReply);
        if (!prefs.muted) {
          const { outcome, handle } = speakDynamic(
            medicalReply,
            choice,
            language,
            {
              onAmplitude: (v) => {
                mouthRef.current = v;
              },
              onProgress: (p) => {
                progressRef.current = p;
              },
              onStart: () => {
                progressRef.current = 0;
                setSpeechStartedAt(performance.now());
                setSpeaking(true);
              },
              onEnd: () => {
                progressRef.current = null;
                setSpeaking(false);
                setSpeechStartedAt(undefined);
              },
              onError: () =>
                setNotice(
                  tr(
                    'Voice could not play — please read the words above and use the red Call 999 button.',
                    'ভয়েস চালানো যায়নি — অনুগ্রহ করে উপরের লেখা পড়ুন এবং লাল ৯৯৯ কল বোতামটি ব্যবহার করুন।',
                  ),
                ),
            },
            'crisis',
          );
          speechRef.current = handle;
          if (outcome !== 'speaking') {
            setNotice(
              tr(
                'Voice could not play — please read the words above and use the red Call 999 button.',
                'ভয়েস চালানো যায়নি — অনুগ্রহ করে উপরের লেখা পড়ুন এবং লাল ৯৯৯ কল বোতামটি ব্যবহার করুন।',
              ),
            );
          }
        }
        return;
      }
      setCaption(fixedLineText('crisis', language, choice));
      if (!prefs.muted) {
        speechRef.current = playFixedLine(choice, language, 'crisis', {
          onAmplitude: (v) => {
            mouthRef.current = v;
          },
          onProgress: (p) => {
            progressRef.current = p;
          },
          onStart: () => {
            progressRef.current = 0;
            setSpeechStartedAt(performance.now());
            setSpeaking(true);
          },
          onEnd: () => {
            progressRef.current = null;
            setSpeaking(false);
            setSpeechStartedAt(undefined);
          },
          onError: () =>
            setNotice(
              tr(
                'Voice could not play — please read the words above and use the red Call 999 button.',
                'ভয়েস চালানো যায়নি — অনুগ্রহ করে উপরের লেখা পড়ুন এবং লাল ৯৯৯ কল বোতামটি ব্যবহার করুন।',
              ),
            ),
        });
      }
    },
    [choice, dismissKeyboard, language, prefs.muted, stopAll, tr],
  );

  const send = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!choice || !text || thinking) return;
      stopSpeech();
      stopMic();
      // Keep kbOpen as the viewport reports it: pressing Enter leaves
      // the textarea focused (keyboard stays up), while tapping Send
      // blurs it and onBlur closes the state. Forcing false here made
      // the hero grow under an open keyboard on real phones.
      setInput('');
      setReview(null);
      setNotice('');
      const history = messages.slice(-8).map((m) => ({
        role: m.role,
        content: m.text,
      }));
      setMessages((prev) => [...prev, { role: 'user', text }]);
      setThinking(true);
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const result: CompanionTurnResult = await runCompanionTurn({
          text,
          language,
          companionName: COMPANIONS[choice].name[language],
          history,
          faithChoice: readFaithChoice(),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            text: result.reply,
            // Crisis/medical/refusal routes carry no chips (engine).
            citations: result.citations.slice(0, 2),
          },
        ]);
        setExpression(result.expression);
        setGuideMode(result.mode === 'panic-guide');
        if (result.mode === 'crisis') {
          enterCrisis('crisis');
        } else if (result.mode === 'medical') {
          enterCrisis('medical', result.reply);
        } else if (result.mode === 'panic-guide') {
          // Caption stays the exact fixed panic-guide words being
          // spoken; the longer guide reply is in the chat bubble.
          speakFixed('panic-guide');
        } else {
          speakText(result.reply);
        }
      } catch {
        if (controller.signal.aborted) return;
        setNotice(
          tr(
            'I cannot write a new reply right now. The calming steps and call buttons still work, and you can try again in a little while. If this is an emergency, call 999.',
            'আমি এখন নতুন উত্তর লিখতে পারছি না। শান্ত হওয়ার ধাপ আর কল বাটনগুলো এখনও কাজ করছে, আর কিছুক্ষণ পরে আপনি আবার চেষ্টা করতে পারেন। জরুরি অবস্থা হলে ৯৯৯-এ কল করুন।',
          ),
        );
        setExpression('concerned');
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setThinking(false);
      }
    },
    [
      choice,
      enterCrisis,
      language,
      messages,
      speakFixed,
      speakText,
      stopMic,
      stopSpeech,
      thinking,
      tr,
    ],
  );

  const pickCompanion = (id: CompanionId) => {
    stopAll();
    writeCompanionChoice(id);
    setChoice(id);
    setPending(null);
    setMessages([]);
    setGuideMode(false);
    setCrisisKind('crisis');
    setCrisisActive(false);
    setNotice('');
  };

  const clearChoice = () => {
    stopAll();
    writeCompanionChoice(null);
    // Cached pack URLs reveal the choice: purge on clear too.
    void purgeCompanionOfflineCache();
    setChoice(null);
    setPending(null);
    setMessages([]);
    setCaption('');
    setGuideMode(false);
    setCrisisKind('crisis');
    setCrisisActive(false);
  };

  const speakScript = (line: ScriptLine) => {
    if (!choice) return;
    if (line.category === 'crisis') {
      enterCrisis();
      return;
    }
    stopMic(); // zero overlap: TTS stops mic
    setExpression(line.expression);
    setGuideMode(
      line.category === 'breathing' || line.category === 'grounding',
    );
    stopSpeech();
    setCaption(lineText(line, language, choice));
    setNotice('');
    if (prefs.muted) return;
    const { outcome, handle } = playScriptLine(choice, language, line, {
      onAmplitude: (v) => {
        mouthRef.current = v;
      },
      onProgress: (p) => {
        progressRef.current = p;
      },
      onStart: () => {
        progressRef.current = 0;
        setSpeechStartedAt(performance.now());
        setSpeaking(true);
      },
      onEnd: () => {
        progressRef.current = null;
        setSpeaking(false);
        setSpeechStartedAt(undefined);
      },
      onError: () =>
        setNotice(
          tr(
            'The voice line could not load. You can read the steps below — they are the same words.',
            'ভয়েস লাইনটি লোড হয়নি। আপনি নিচের ধাপগুলো পড়তে পারেন — একই কথাই লেখা আছে।',
          ),
        ),
    });
    speechRef.current = handle;
    if (outcome === 'no-bangla-voice')
      setNotice(
        tr(
          'This device has no Bangla voice, so new replies will be shown as text. The fixed Bangla voice lines still play.',
          'এই ডিভাইসে বাংলা কণ্ঠ নেই, তাই নতুন উত্তর লেখা হিসেবে দেখানো হবে। নির্দিষ্ট বাংলা ভয়েস লাইনগুলো এখনও বাজবে।',
        ),
      );
    else if (outcome === 'no-tts')
      setNotice(
        tr(
          'This device has no English voice, so new replies will be shown as text. The fixed English voice lines still play.',
          'এই ডিভাইসে ইংরেজি কণ্ঠ নেই, তাই নতুন উত্তর লেখা হিসেবে দেখানো হবে। নির্দিষ্ট ইংরেজি ভয়েস লাইনগুলো এখনও বাজবে।',
        ),
      );
  };

  /* ---------------- Mic: consent, hold+tap, review ---------------- */
  const startMic = useCallback(() => {
    const Ctor =
      (
        window as unknown as {
          SpeechRecognition?: new () => Record<string, unknown>;
          webkitSpeechRecognition?: new () => Record<string, unknown>;
        }
      ).SpeechRecognition ??
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => Record<string, unknown>;
        }
      ).webkitSpeechRecognition;
    if (!Ctor) {
      setNotice(
        tr(
          'Voice input is not available in this browser. Typing works the same.',
          'এই ব্রাউজারে ভয়েস ইনপুট পাওয়া যাচ্ছে না। টাইপ করে একইভাবে কথা বলতে পারবেন।',
        ),
      );
      return;
    }
    stopSpeech(); // barge-in: starting mic stops companion voice
    // Push-to-talk is a voice action: close the keyboard so the
    // listening state and the review box are not hidden behind it.
    dismissKeyboard();
    const rec = new Ctor() as {
      lang: string;
      interimResults: boolean;
      continuous: boolean;
      maxAlternatives: number;
      onresult:
        | ((e: {
            resultIndex: number;
            results: ArrayLike<
              ArrayLike<{ transcript: string; confidence?: number }> & {
                isFinal: boolean;
              }
            >;
          }) => void)
        | null;
      onend: (() => void) | null;
      onerror: ((e: { error?: string }) => void) | null;
      start: () => void;
      stop: () => void;
    };
    rec.lang = speechLang === 'bn' ? 'bn-BD' : 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 3;
    const cap = window.setTimeout(() => stopMic(), 30_000);
    // Silence auto-stop safety net in case a browser does not end on silence.
    const resetSilence = () => {
      if (silenceTimerRef.current !== null) {
        window.clearTimeout(silenceTimerRef.current);
      }
      silenceTimerRef.current = window.setTimeout(() => stopMic(), 5_000);
    };
    resetSilence();
    rec.onresult = (e) => {
      resetSilence();
      // Crisis/medical check on EVERY alternative, interim + final,
      // before anything is sent anywhere.
      const alternatives: { transcript: string; confidence?: number }[] = [];
      let finalText = '';
      let interimText = '';
      for (let i = 0; i < e.results.length; i++) {
        const result = e.results[i];
        for (let j = 0; j < result.length; j++) {
          alternatives.push({
            transcript: result[j].transcript,
            confidence: result[j].confidence,
          });
        }
        if (result.isFinal) finalText += result[0]?.transcript ?? '';
        else interimText += result[0]?.transcript ?? '';
      }
      const route = classifyMicAlternatives(alternatives);
      if (route !== 'ok') {
        window.clearTimeout(cap);
        if (route === 'medical') {
          enterCrisis(
            'medical',
            deterministicSafetyReply(
              {
                tier: 'none',
                physical: true,
                crisis: false,
                reasons: ['physical-symptoms'],
              },
              language,
            ),
          );
        } else {
          enterCrisis('crisis');
        }
        return;
      }
      setInterim(interimText);
      if (finalText.trim()) {
        // Review-before-send: editable, never auto-sent.
        setReview(finalText.trim());
        setInterim('');
      }
    };
    const releaseRecognition = () => {
      if (silenceTimerRef.current !== null) {
        window.clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      window.clearTimeout(cap);
      if (recognitionRef.current === rec) recognitionRef.current = null;
      setListening(false);
      setInterim('');
    };
    rec.onend = releaseRecognition;
    rec.onerror = (e) => {
      releaseRecognition();
      const kind = e.error ?? '';
      if (kind === 'aborted') return;
      setNotice(
        kind === 'not-allowed' || kind === 'service-not-allowed'
          ? tr(
              'No problem — the microphone is off. We can type instead, and everything else works the same.',
              'কোনো সমস্যা নেই — মাইক্রোফোন বন্ধ আছে। আমরা টাইপ করেই কথা বলতে পারি, বাকি সব একইভাবে চলবে।',
            )
          : kind === 'network'
            ? tr(
                'Speech recognition needs a connection in this browser. You can type instead — the 999 button above still works.',
                'এই ব্রাউজারে স্পিচ রিকগনিশনের জন্য ইন্টারনেট লাগে। আপনি টাইপ করে লিখতে পারেন — উপরের ৯৯৯ বোতামটি তবুও কাজ করবে।',
              )
            : kind === 'audio-capture'
              ? tr(
                  'No microphone was found on this device. You can type instead, and the 999 button above still works.',
                  'এই ডিভাইসে কোনো মাইক্রোফোন পাওয়া যায়নি। আপনি টাইপ করে লিখতে পারেন, আর উপরের ৯৯৯ বোতামটি তবুও কাজ করবে।',
                )
              : tr(
                  'Sorry, I did not catch that. You can try again a little closer to the phone, or type it — whichever is easier.',
                  'দুঃখিত, শুনতে পাইনি। ফোনের একটু কাছে এসে আবার চেষ্টা করতে পারেন, অথবা টাইপ করে দিতে পারেন — যেটা আপনার জন্য সহজ হয়।',
                ),
      );
    };
    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      releaseRecognition();
      setNotice(
        tr(
          'Voice input could not start on this device. Typing works the same.',
          'এই ডিভাইসে ভয়েস ইনপুট শুরু করা যায়নি। টাইপ করে একইভাবে লিখতে পারবেন।',
        ),
      );
    }
  }, [
    dismissKeyboard,
    enterCrisis,
    language,
    speechLang,
    stopMic,
    stopSpeech,
    tr,
  ]);

  const requestMic = useCallback(() => {
    if (readCompanionMicConsent()) startMic();
    else setMicConsentOpen(true);
  }, [startMic]);

  // Hold-to-talk (press >=250ms, release stops) AND tap-to-toggle:
  // a quick tap starts, the next quick tap stops (motor access).
  const micPointerDown = () => {
    pressAtRef.current = Date.now();
    wasListeningRef.current = listening;
    if (!listening) requestMic();
  };
  const micPointerUp = () => {
    const held = Date.now() - pressAtRef.current >= 250;
    if (listening && (held || wasListeningRef.current)) stopMic();
    wasListeningRef.current = false;
  };
  const micClick = (e: React.MouseEvent) => {
    // Keyboard / switch activation only; pointer handled above.
    if (e.detail === 0) {
      if (listening) stopMic();
      else requestMic();
    }
  };

  /* ---------------- Offline runtime cache (explicit tap) ---------------- */
  const downloadOffline = async () => {
    if (!choice) return;
    if (!('caches' in window)) {
      setNotice(
        tr(
          'Offline download is not available in this browser. Calming steps and call buttons still work.',
          'এই ব্রাউজারে অফলাইন ডাউনলোড পাওয়া যাচ্ছে না। শান্ত হওয়ার ধাপ ও কল বোতাম তবুও কাজ করবে।',
        ),
      );
      return;
    }
    setOfflineBusy(true);
    try {
      const cache = await caches.open(OFFLINE_CACHE);
      const p = COMPANIONS[choice];
      // Chosen companion + chosen language only; runtime cache only,
      // never precache. 480w portraits keep the pack small.
      const urls = [
        p.portraits.neutral.replace('.webp', '-480w.webp'),
        p.portraits.concerned.replace('.webp', '-480w.webp'),
        p.fixedAudio[language].greeting,
        p.fixedAudio[language]['panic-guide'],
        p.fixedAudio[language].crisis,
        '/companion/corpus.json',
      ];
      await cache.addAll(urls);
      setNotice(
        tr(
          `${name} is ready offline. You can delete this download any time below.`,
          `${name} অফলাইনের জন্য প্রস্তুত। আপনি যেকোনো সময় নিচে থেকে এই ডাউনলোড মুছে ফেলতে পারবেন।`,
        ),
      );
    } catch {
      setNotice(
        tr(
          'The offline download could not finish. Please check your connection and try again.',
          'অফলাইন ডাউনলোড শেষ হয়নি। অনুগ্রহ করে ইন্টারনেট দেখে আবার চেষ্টা করুন।',
        ),
      );
    } finally {
      setOfflineBusy(false);
    }
  };

  const deleteOffline = async () => {
    try {
      await purgeCompanionOfflineCache();
      setNotice(
        tr('Offline download deleted.', 'অফলাইন ডাউনলোড মুছে ফেলা হয়েছে।'),
      );
    } catch {
      /* cache API unavailable: nothing stored */
    }
  };

  const chipClass =
    'min-h-[44px] shrink-0 whitespace-nowrap rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)] shadow-sm sm:basis-[30%]';
  const controlClass =
    'min-h-[44px] w-full rounded-full bg-white/[0.18] px-2 text-[13px] font-semibold leading-tight text-[#f4efe4] ring-1 ring-white/25 disabled:bg-white/5 disabled:text-[#c9d8c6] disabled:ring-white/10';
  const backButton = onClose ? (
    <button
      type="button"
      onClick={onClose}
      className="mb-2 inline-flex min-h-[44px] items-center rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
    >
      {tr('← Back', '← ফিরুন')}
    </button>
  ) : null;
  const helpToggle = (
    <button
      type="button"
      aria-expanded={showHelp}
      onClick={() => setShowHelp((v) => !v)}
      className={chipClass}
    >
      {tr('About & help', 'সম্পর্কে ও সাহায্য')}
    </button>
  );

  /* ---------------- Chooser (nothing pre-selected) ---------------- */
  if (!choice || !profile) {
    return (
      <main className="companion-root mx-auto w-full max-w-3xl px-3 pb-10 pt-3 sm:px-4">
        <style>{THEME_CSS}</style>
        {backButton}
        <LanguageToggle language={language} setLanguage={setLanguage} tr={tr} />
        <CrisisPills tr={tr} />
        {!betaAck && (
          <section
            aria-label={tr('Beta notice', 'বেটা বিজ্ঞপ্তি')}
            className="mx-auto mt-4 max-w-xl rounded-3xl bg-[var(--cp-warn-bg)] p-4 ring-1 ring-[var(--cp-border)]"
          >
            <p className="text-sm leading-relaxed text-[var(--cp-warn-ink)]">
              {tr(
                'You are trying an early beta. Joya and Joy are AI, with synthetic voices — not real people. Urgent-help buttons stay pinned at the top.',
                'আপনি একটি প্রাথমিক বেটা সংস্করণ ব্যবহার করছেন। জয়া ও জয় এআই, কণ্ঠ কৃত্রিম — তাঁরা প্রকৃত মানুষ নন। জরুরি সাহায্যের বোতাম উপরে সবসময় থাকবে।',
              )}
            </p>
            <button
              type="button"
              onClick={() => {
                writeCompanionBetaAck();
                setBetaAck(true);
              }}
              className="mt-3 min-h-[44px] rounded-full bg-[var(--cp-primary)] px-5 text-sm font-bold text-[var(--cp-on-primary)]"
            >
              {tr('I understand', 'বুঝেছি')}
            </button>
          </section>
        )}
        <section
          aria-label={tr('Choose your companion', 'আপনার সঙ্গী বেছে নিন')}
          className="mx-auto mt-5 max-w-xl"
        >
          <h1 className={`font-display text-center text-[var(--cp-ink)] ${language === 'bn' ? 'text-[28px]' : 'text-3xl'}`}>
            {tr('Who would you like to sit with?', 'কার সঙ্গে বসতে চান?')}
          </h1>
          <p className="mx-auto mt-2 max-w-[34ch] text-center text-sm leading-relaxed text-[var(--cp-muted)] [text-wrap:balance]">
            {tr(
              'Pick Joya or Joy. No account needed. You can change or clear this any time — it is kept only on this device and never sent to the AI service.',
              'জয়া বা জয়কে বেছে নিন। অ্যাকাউন্ট লাগবে না। যেকোনো সময় বদলাতে বা মুছতে পারেন — এটা শুধু এই ডিভাইসেই থাকে, এআই সেবার কাছে কখনো পাঠানো হয় না।',
            )}
          </p>
          <div
            className="mt-5 grid grid-cols-2 gap-3"
            role="radiogroup"
            aria-label={tr('Choose your companion', 'আপনার সঙ্গী বেছে নিন')}
          >
            {COMPANION_ORDER.map((id) => {
              const p = COMPANIONS[id];
              const selected = pending === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setPending(id)}
                  aria-label={tr(
                    `Sit with ${p.name.en}`,
                    `${p.name.bn}-এর সঙ্গে বসুন`,
                  )}
                  className={`cp-enter relative overflow-hidden rounded-t-[7rem] rounded-b-3xl bg-[var(--cp-stage)] text-left shadow-lg ring-1 ring-black/40 transition ${
                    selected
                      ? 'ring-4 ring-[var(--cp-focus)]'
                      : pending
                        ? 'opacity-75 saturate-[.85]'
                        : ''
                  }`}
                >
                  {selected && (
                    <span
                      aria-hidden
                      className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cp-primary)] font-bold text-[var(--cp-on-primary)]"
                    >
                      ✓
                    </span>
                  )}
                  <span className="block aspect-[4/5] w-full overflow-hidden">
                    <img
                      src={p.portraits.neutral.replace('.webp', '-360w.webp')}
                      srcSet={`${p.portraits.neutral.replace('.webp', '-360w.webp')} 360w, ${p.portraits.neutral.replace('.webp', '-480w.webp')} 480w`}
                      sizes="(max-width: 480px) 45vw, 260px"
                      width={480}
                      height={600}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      style={
                        darkTheme
                          ? {
                              filter:
                                'brightness(.84) saturate(.92) contrast(1.02)',
                            }
                          : undefined
                      }
                      className={`h-full w-full object-cover ${
                        id === 'joy'
                          ? 'origin-[50%_20%] scale-[1.5] object-[50%_20%]'
                          : 'object-[50%_14%]'
                      }`}
                    />
                  </span>
                  <span className="block px-4 pb-4 pt-3 text-center">
                    <span className="font-display block text-xl text-[#f4efe4]">
                      {p.name[language]}
                    </span>
                    <span className="mt-1 block min-h-[2.45rem] text-xs leading-relaxed text-[#c9d8c6]">
                      {p.tagline[language]}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <p
            role="status"
            className="mt-3 text-center text-sm text-[var(--cp-muted)]"
          >
            {pending
              ? tr(
                  `${COMPANIONS[pending].name.en} selected.`,
                  `${COMPANIONS[pending].name.bn} বেছে নেওয়া হয়েছে।`,
                )
              : tr('Nothing is selected yet.', 'এখনো কিছু বেছে নেওয়া হয়নি।')}
          </p>
          <button
            type="button"
            disabled={!pending}
            onClick={() => pending && pickCompanion(pending)}
            className="mt-2 min-h-[56px] w-full rounded-full bg-[var(--cp-primary)] text-base font-bold text-[var(--cp-on-primary)] shadow-sm disabled:bg-[var(--cp-chip)] disabled:text-[var(--cp-muted)] disabled:ring-1 disabled:ring-[var(--cp-border)]"
          >
            {pending
              ? tr('Continue', 'এগিয়ে যান')
              : tr('Choose one to continue', 'শুরু করতে একজনকে বেছে নিন')}
          </button>
          <div className="mt-5 space-y-3 text-center">
            <AiDisclosure tr={tr} />
            {helpToggle}
          </div>
          {showHelp && <HelpSection tr={tr} language={language} />}
        </section>
      </main>
    );
  }

  /* ---------------- Companion panel ---------------- */
  const quickChips: { label: string; text: string }[] = [
    {
      label: tr('Breathe', 'শ্বাস নিন'),
      text: tr(
        'Please guide me to breathe slowly.',
        'আমাকে ধীরে শ্বাস নিতে সাহায্য করুন।',
      ),
    },
    {
      label: tr('Ground me', 'গ্রাউন্ডিং'),
      text: tr(
        'Please ground me, 5-4-3-2-1.',
        'আমাকে ৫-৪-৩-২-১ গ্রাউন্ডিং করান।',
      ),
    },
    {
      label: tr('Just talk', 'শুধু কথা'),
      text: tr(
        'I just want to talk for a while.',
        'আমি শুধু কিছুক্ষণ কথা বলতে চাই।',
      ),
    },
  ];

  return (
    <main
      className="companion-root mx-auto flex w-full max-w-3xl flex-col px-3 pb-28 pt-0 sm:px-4"
      style={{ minHeight: 'var(--visual-viewport-height, 100dvh)' }}
    >
      <style>{THEME_CSS}</style>

      {/* Full-screen hero: avatar body is the screen (65-75%). Face and
          torso stay in frame; caption + controls overlay, transcript
          is a small sheet below. */}
      <section
        aria-label={tr(`${name}, AI companion`, `${name}, এআই সঙ্গী`)}
        className="relative -mx-3 overflow-hidden bg-[var(--cp-stage)] shadow-xl sm:-mx-4 sm:rounded-b-[2rem]"
        style={{
          height: kbOpen
            ? 'calc(var(--visual-viewport-height, 100dvh) * 0.52)'
            : 'calc(var(--visual-viewport-height, 100dvh) * 0.70)',
          minHeight: kbOpen ? '17rem' : '25rem',
        }}
      >
        <div ref={stageRef} className="absolute inset-0">
          <div
            aria-hidden
            className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_18%,#2a6a5a_0%,#17453c_46%,#0e2b26_100%)]"
          />
          <Avatar2D
            companion={choice}
            language={language}
            expression={crisisActive ? 'concerned' : expression}
            state={speaking ? 'speaking' : 'idle'}
            mouthRef={mouthRef}
            reducedMotion={prefs.reducedMotion || !stageVisible}
            lowData={prefs.lowData}
            darkTheme={darkTheme}
            guideMode={crisisActive || guideMode}
            listening={listening}
            fit="contain"
            thinking={thinking}
            spokenText={speaking ? caption : undefined}
            speechStartedAt={speechStartedAt}
            progressRef={progressRef}
            ariaLabel={tr(
              `${name}, AI companion portrait`,
              `${name}, এআই সঙ্গীর ছবি`,
            )}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/45 to-transparent"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[var(--cp-stage-deep)]/95 via-[var(--cp-stage-deep)]/55 to-transparent"
          />
        </div>

        {/* Minimal overlay chrome */}
        <div className="absolute inset-x-0 top-0 z-30 flex items-center gap-2 px-3 pt-3">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={tr('Back', 'ফিরুন')}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/35 text-lg text-white backdrop-blur ring-1 ring-white/35"
            >
              <span aria-hidden>←</span>
            </button>
          )}
          <p className="min-w-0 flex-1 truncate text-sm font-semibold text-white [text-shadow:0_1px_8px_rgba(0,0,0,.6)]">
            {name}
            <span className="font-normal text-white/85">
              {' · '}
              {tr('AI', 'এআই')}
            </span>
          </p>
          <LanguageToggle
            language={language}
            setLanguage={setLanguage}
            tr={tr}
            compact
          />
          {!crisisActive && <EmergencyButton tr={tr} />}
          <button
            type="button"
            aria-expanded={showControls}
            aria-label={tr('More controls', 'আরও নিয়ন্ত্রণ')}
            onClick={() => setShowControls((v) => !v)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/35 text-lg text-white backdrop-blur ring-1 ring-white/35"
          >
            <span aria-hidden>⋯</span>
          </button>
        </div>

        {showControls && !crisisActive && (
          <div className="cp-enter absolute inset-x-3 top-16 z-40 max-h-[70%] overflow-y-auto rounded-3xl bg-[var(--cp-stage-deep)]/95 p-3 shadow-2xl ring-1 ring-white/20 backdrop-blur">
            <AiDisclosure tr={tr} dark />
            <div className="mt-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className={controlClass}
              onClick={() => speakFixed('greeting')}
            >
              {tr('Hear greeting', 'শুভেচ্ছা শুনুন')}
            </button>
            <button
              type="button"
              className={controlClass}
              onClick={stopAll}
              disabled={!speaking && !thinking && !listening}
            >
              {tr('Stop', 'থামান')}
            </button>
            <button
              type="button"
              className={controlClass}
              aria-pressed={prefs.muted}
              onClick={() => {
                if (!prefs.muted) stopSpeech();
                updatePrefs({ muted: !prefs.muted });
              }}
            >
              {prefs.muted
                ? tr('Voice off · captions only', 'ভয়েস বন্ধ · শুধু ক্যাপশন')
                : tr('Voice on', 'ভয়েস চালু')}
            </button>
            <button
              type="button"
              className={controlClass}
              aria-pressed={true}
              disabled
            >
              {tr('Captions · always on', 'ক্যাপশন · সবসময় চালু')}
            </button>
            <button
              type="button"
              className={controlClass}
              aria-pressed={prefs.reducedMotion}
              onClick={() =>
                updatePrefs({ reducedMotion: !prefs.reducedMotion })
              }
            >
              {tr('Calm motion', 'শান্ত গতি')}
            </button>
            <button
              type="button"
              className={controlClass}
              aria-pressed={prefs.lowData}
              onClick={() => updatePrefs({ lowData: !prefs.lowData })}
            >
              {tr('Low data / still picture', 'কম ডেটা / স্থির ছবি')}
            </button>
            <button
              type="button"
              className={controlClass}
              onClick={() => pickCompanion(choice === 'joya' ? 'joy' : 'joya')}
            >
              {tr(
                `Switch to ${COMPANIONS[choice === 'joya' ? 'joy' : 'joya'].name.en}`,
                `${COMPANIONS[choice === 'joya' ? 'joy' : 'joya'].name.bn}-তে যান`,
              )}
            </button>
            <button
              type="button"
              className={controlClass}
              onClick={clearChoice}
            >
              {tr('Clear my choice', 'আমার পছন্দ মুছুন')}
            </button>
          </div>
            </div>
            <div className="mt-2 flex">{helpToggle}</div>
        {micSupported && !crisisActive && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[#c9d8c6]">
            <span id="companion-speech-lang-label">
              {tr('Speech language', 'কথা বলার ভাষা')}
            </span>
            <span
              role="radiogroup"
              aria-labelledby="companion-speech-lang-label"
              className="inline-flex overflow-hidden rounded-full border border-[var(--cp-border)] font-semibold"
            >
              {(['en', 'bn'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  role="radio"
                  aria-checked={speechLang === lang}
                  onClick={() => setSpeechLang(lang)}
                  className={`min-h-[44px] px-3 ${
                    speechLang === lang
                      ? 'bg-[var(--cp-primary)] font-bold text-[var(--cp-on-primary)]'
                      : 'bg-[var(--cp-surface)] text-[var(--cp-ink)]'
                  }`}
                >
                  {lang === 'en' ? 'English' : 'বাংলা'}
                </button>
              ))}
            </span>
            {listening && (
              <span role="status" className="min-w-0 break-words font-semibold">
                {tr('Listening… tap to stop', 'শুনছি… থামাতে ট্যাপ করুন')}
                {interim ? ` — ${interim}` : ''}
              </span>
            )}
          </div>
        )}
          </div>
        )}

        {/* Caption + live state, over the body gradient */}
        <div className="absolute inset-x-0 bottom-0 z-20 px-4 pb-7 pt-10 text-center">
          {(listening || speaking || thinking) && (
            <p
              role="status"
              className="mx-auto mb-2 flex w-fit items-center gap-2 rounded-full bg-black/45 px-3 py-1 text-xs font-semibold text-white backdrop-blur"
            >
              <span
                aria-hidden
                className={`h-2 w-2 rounded-full ${listening ? 'animate-pulse bg-red-400' : 'bg-emerald-300'}`}
              />
              {listening
                ? tr(`${name} is listening…`, `${name} শুনছে…`)
                : speaking
                  ? tr(
                      `${name} is speaking · synthetic voice`,
                      `${name} বলছে · কৃত্রিম কণ্ঠ`,
                    )
                  : tr(`${name} is thinking…`, `${name} ভাবছে…`)}
              {listening && interim ? ` — ${interim}` : ''}
            </p>
          )}
          {!crisisActive && caption && (
            <p
              aria-live="polite"
              className="mx-auto max-h-[6.8rem] max-w-md overflow-y-auto [mask-image:linear-gradient(to_bottom,black_86%,transparent)] text-[15px] font-medium leading-relaxed text-white [text-shadow:0_1px_10px_rgba(0,0,0,.65)]"
            >
              {caption}
            </p>
          )}
          <p role="status" className="sr-only">
            {speaking
              ? tr(`${name} is speaking`, `${name} বলছে`)
              : thinking
                ? tr(`${name} is thinking`, `${name} ভাবছে`)
                : listening
                  ? tr('Listening… tap to stop', 'শুনছি… থামাতে ট্যাপ করুন')
                  : ''}
          </p>
        </div>
      </section>

      {crisisActive && (
        <section
          role="alertdialog"
          aria-modal="false"
          aria-label={tr('Urgent help', 'জরুরি সাহায্য')}
          className="cp-enter fixed inset-x-3 z-[60] mx-auto w-auto max-w-xl rounded-3xl bg-[var(--cp-crisis-bg)] p-4 shadow-2xl ring-2 ring-[var(--cp-red)]"
          style={{ bottom: 'calc(6.75rem + var(--keyboard-height, 0px))' }}
        >
          <h2
            ref={crisisHeadingRef}
            tabIndex={-1}
            className="text-base font-bold text-[var(--cp-crisis-ink)] outline-none"
          >
            {tr(
              'Please get help from a person now',
              'এখনই একজন মানুষের সাহায্য নিন',
            )}
          </h2>
          <p className="mt-1 text-xs leading-snug text-[var(--cp-crisis-ink)]">
            {crisisKind === 'medical'
              ? tr(
                  'Urgent physical symptoms: go to the nearest hospital now. Ask someone nearby to stay.',
                  'জরুরি শারীরিক লক্ষণ: এখনই কাছের হাসপাতালে যান। কাউকে পাশে থাকতে বলুন।',
                )
              : tr(
                  'Emergency line is free, 24h. Kaan Pete Roi: call charges may apply, not 24/7.',
                  'জরুরি নম্বর ফ্রি, ২৪ ঘণ্টা। কান পেতে রই: কল চার্জ লাগতে পারে, ২৪ ঘণ্টা নয়।',
                )}
          </p>
          {caption && (
            <p
              aria-live="polite"
              className="mt-1.5 text-xs leading-snug text-[var(--cp-crisis-ink)]/90"
            >
              {caption}
            </p>
          )}
          <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-2">
            <a
              href="tel:999"
              aria-label={tr(
                'Call 999 now, Bangladesh emergency number, free, 24 hours',
                'এখনই ৯৯৯-এ কল করুন, বাংলাদেশের জরুরি নম্বর, ফ্রি, ২৪ ঘণ্টা',
              )}
              className="flex min-h-[52px] items-center justify-center whitespace-nowrap rounded-full bg-[var(--cp-red)] px-4 text-base font-bold text-white shadow"
            >
              {tr('Call 999', '৯৯৯-এ কল করুন')}
            </a>
            <a
              href="tel:+8809612119911"
              aria-label={tr(
                'Kaan Pete Roi 09612-119911, available daily from 3pm to 3am, call charges may apply',
                'কান পেতে রই 09612-119911, প্রতিদিন বিকেল ৩টা থেকে রাত ৩টা পর্যন্ত, কল চার্জ প্রযোজ্য হতে পারে',
              )}
              className="flex min-h-[52px] min-w-0 flex-col items-center justify-center rounded-2xl border border-[var(--cp-red)] bg-[var(--cp-surface)] px-2 py-1 text-center text-[var(--cp-crisis-ink)]"
            >
              <span className="text-xs font-semibold leading-tight">
                {tr('Kaan Pete Roi', 'কান পেতে রই')}{' '}
                <span className="whitespace-nowrap font-bold">09612-119911</span>
              </span>
              <span className="text-xs leading-tight">
                {tr('daily 3pm–3am', 'প্রতিদিন বিকেল ৩টা–রাত ৩টা')}
              </span>
            </a>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                setGuideMode(false);
                setCrisisActive(false);
                setExpression('neutral');
              }}
              className="min-h-[44px] rounded-full border border-[var(--cp-red)] bg-[var(--cp-surface)] px-3.5 text-xs font-semibold text-[var(--cp-crisis-ink)] sm:text-sm"
            >
              {tr("I'm safe — back to chat", 'আমি নিরাপদ আছি — চ্যাটে ফিরুন')}
            </button>
            {(speaking || thinking || listening) && (
              <button
                type="button"
                onClick={stopAll}
                className="min-h-[44px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-3.5 text-xs font-semibold text-[var(--cp-ink)] sm:text-sm"
              >
                {tr('Stop', 'থামান')}
              </button>
            )}
          </div>
        </section>
      )}

      {!crisisActive && (
        <div
          className="mx-auto -mt-4 flex w-full max-w-xl gap-2 overflow-x-auto px-1 pb-1 relative z-20"
          role="group"
          aria-label={tr('Quick help', 'দ্রুত সাহায্য')}
        >
          {quickChips.map((chip) => (
            <button
              key={chip.label}
              type="button"
              className={chipClass}
              disabled={thinking}
              onClick={() => void send(chip.text)}
            >
              {chip.label}
            </button>
          ))}
        </div>
      )}
      {showHelp && <HelpSection tr={tr} language={language} />}

      {/* Session-only chat */}
      <section
        aria-label={tr(`Chat with ${name}`, `${name}-এর সঙ্গে চ্যাট`)}
        className="relative z-20 mx-auto mt-1 w-full max-w-xl"
      >
        {notice && (
          <p
            role="status"
            className="mb-2 rounded-2xl bg-[var(--cp-warn-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--cp-warn-ink)] ring-1 ring-[var(--cp-border)]"
          >
            {notice}
          </p>
        )}
        {!online && (
          <p
            role="status"
            className="mb-2 rounded-2xl bg-[var(--cp-warn-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--cp-warn-ink)] ring-1 ring-[var(--cp-border)]"
          >
            {tr(
              `You are offline. ${name} can still do the calming steps with you. New AI replies need internet.`,
              `আপনি এখন অফলাইনে আছেন। ${name} এখনও আপনার সঙ্গে শান্ত হওয়ার ধাপগুলো করতে পারবে। নতুন এআই উত্তরের জন্য ইন্টারনেট লাগবে।`,
            )}
          </p>
        )}
        {!crisisActive && messages.length > 0 && (
          <div className="flex items-center justify-between px-1">
            <p className="text-xs font-semibold text-[var(--cp-muted)]">
              {tr('Conversation', 'কথোপকথন')}
            </p>
            <button
              type="button"
              aria-expanded={transcriptOpen}
              onClick={() => setTranscriptOpen((v) => !v)}
              className="min-h-[44px] rounded-full px-3 text-xs font-bold text-[var(--cp-accent)]"
            >
              {transcriptOpen
                ? tr('Show less ↑', 'কম দেখান ↑')
                : tr('Show all ↓', 'সব দেখান ↓')}
            </button>
          </div>
        )}
        {!crisisActive && (
        <div
          ref={logRef}
          role="log"
          aria-live="polite"
          aria-label={tr('Conversation', 'কথোপকথন')}
          className={`scroll-mt-24 space-y-2 rounded-3xl bg-[var(--cp-surface)] p-3 ring-1 ring-[var(--cp-border)] ${transcriptOpen ? 'max-h-[42dvh] overflow-y-auto' : 'max-h-[7.25rem] overflow-hidden [mask-image:linear-gradient(to_bottom,black_72%,transparent)]'}`}
        >
          {messages.length === 0 && !thinking && (
            <div className="px-2 py-1 text-center">
              <p className="font-display text-base text-[var(--cp-ink)]">
                {tr('Take your time', 'সময় নিন')}
              </p>
              <p className="mx-auto mt-1 max-w-[36ch] text-sm leading-relaxed text-[var(--cp-muted)]">
                {tr(
                  `Type, talk, or just sit a while. This chat stays in this session only.`,
                  `লিখুন, কথা বলুন, অথবা শুধু কিছুক্ষণ বসে থাকুন। এই চ্যাট শুধু এই সেশনেই থাকে।`,
                )}
              </p>
            </div>
          )}
          {messages.map((m, i) => (
            <div
              key={i}
              className={`cp-enter rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${
                m.role === 'user'
                  ? 'ml-auto w-fit max-w-[85%] bg-[var(--cp-user-bubble)] text-white'
                  : 'w-full bg-[var(--cp-surface-solid)] text-[var(--cp-ink)] ring-1 ring-[var(--cp-border)]'
              }`}
            >
              <p className="whitespace-pre-wrap">{m.text}</p>
              {m.citations && m.citations.length > 0 && (
                <div className="mt-2">
                  <p className="text-xs font-semibold text-[var(--cp-muted)]">
                    {tr('From the app library', 'অ্যাপের লাইব্রেরি থেকে')}
                  </p>
                  <p className="mt-1 flex flex-wrap gap-1">
                    {m.citations.slice(0, 2).map((c, j) => (
                      <button
                        key={j}
                        type="button"
                        aria-haspopup="dialog"
                        onClick={() => setCitationSheet(c)}
                        className="flex min-h-[44px] min-w-0 max-w-full items-center gap-1 rounded-full bg-[var(--cp-chip)] px-3 py-1 text-left text-xs font-medium text-[var(--cp-ink)]"
                      >
                        <span aria-hidden>📖</span>
                        <span className="min-w-0 break-words">{c.title}</span>
                        <span className="shrink-0 rounded-full bg-[var(--cp-surface)] px-2 py-0.5 text-xs font-bold">
                          {c.language === 'bn' ? 'বাংলা' : 'EN'}
                        </span>
                        <span aria-hidden>›</span>
                      </button>
                    ))}
                  </p>
                </div>
              )}
            </div>
          ))}
          {thinking && (
            <p
              role="status"
              className="px-2 py-1 text-sm text-[var(--cp-muted)]"
            >
              {thinkingLong
                ? tr(
                    'Still thinking — you can keep breathing with the steps below.',
                    'এখনও ভাবছে — আপনি নিচের ধাপগুলোর সঙ্গে শ্বাস চালিয়ে যেতে পারেন।',
                  )
                : tr(`${name} is thinking…`, `${name} ভাবছে…`)}
            </p>
          )}
        </div>

        )}
        {micConsentOpen && !listening && (
          <div
            role="group"
            aria-label={tr('Microphone consent', 'মাইক্রোফোনের অনুমতি')}
            className="mt-3 rounded-2xl bg-[var(--cp-warn-bg)] p-3 text-sm leading-relaxed text-[var(--cp-warn-ink)] ring-1 ring-[var(--cp-border)]"
          >
            <p>
              {tr(
                "Voice input uses your browser's speech recognition. In Chrome, your voice is sent to Google to turn it into text — it does not stay only on your phone. This app does not record or store your voice. You can always type instead. The microphone only listens while you press the talk button.",
                'ভয়েস ইনপুটে আপনার ব্রাউজারের স্পিচ রিকগনিশন ব্যবহার হয়। Chrome-এ আপনার কণ্ঠ লেখায় রূপান্তরের জন্য Google-এর কাছে পাঠানো হয় — এটি শুধু আপনার ফোনেই থাকে না। এই অ্যাপ আপনার কণ্ঠ রেকর্ড বা সংরক্ষণ করে না। আপনি চাইলে সবসময় টাইপ করে লিখতে পারেন। আপনি কথা বলার বোতাম চাপলেই কেবল মাইক্রোফোন শোনে।',
              )}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="min-h-[44px] rounded-full bg-[var(--cp-primary)] px-4 text-sm font-semibold text-[var(--cp-on-primary)]"
                onClick={() => {
                  writeCompanionMicConsent(true);
                  setMicConsented(true);
                  setMicConsentOpen(false);
                  startMic();
                }}
              >
                {tr('Use voice', 'ভয়েস ব্যবহার করি')}
              </button>
              <button
                type="button"
                className="min-h-[44px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
                onClick={() => setMicConsentOpen(false)}
              >
                {tr('Type instead', 'টাইপ করব')}
              </button>
            </div>
          </div>
        )}

        {review !== null && (
          <div
            role="group"
            aria-label={tr(
              'Check the text before sending',
              'পাঠানোর আগে লেখাটা দেখে নিন',
            )}
            className="mt-3 rounded-2xl bg-[var(--cp-surface)] p-3 ring-1 ring-[var(--cp-border)]"
          >
            <p className="text-sm font-semibold text-[var(--cp-ink)]">
              {tr(
                'Check the text before sending — speech recognition can mishear.',
                'পাঠানোর আগে লেখাটা দেখে নিন — স্পিচ রিকগনিশন ভুল শুনতে পারে।',
              )}
            </p>
            <label className="sr-only" htmlFor="companion-review-input">
              {tr('Heard text, editable', 'শোনা লেখা, বদলানো যাবে')}
            </label>
            <textarea
              id="companion-review-input"
              value={review}
              onChange={(e) => setReview(e.target.value)}
              rows={2}
              className="mt-2 w-full rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-surface-solid)] px-3 py-2 text-base text-[var(--cp-ink)]"
            />
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={thinking || !review.trim()}
                onClick={() => void send(review)}
                className="min-h-[44px] rounded-full bg-[var(--cp-primary)] px-5 text-sm font-bold text-[var(--cp-on-primary)] disabled:bg-[var(--cp-chip)] disabled:text-[var(--cp-muted)]"
              >
                {tr('Send', 'পাঠান')}
              </button>
              <button
                type="button"
                onClick={() => setReview(null)}
                className="min-h-[44px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
              >
                {tr('Clear', 'মুছুন')}
              </button>
            </div>
          </div>
        )}

        {input.length > COMPANION_MESSAGE_CHAR_CAP - 200 && (
          <p role="status" className="mt-2 text-xs text-[var(--cp-muted)]">
            {tr(
              `Messages are capped at ${COMPANION_MESSAGE_CHAR_CAP} characters so a long paste is never sent whole. ${input.length}/${COMPANION_MESSAGE_CHAR_CAP}`,
              `বার্তা সর্বোচ্চ ${COMPANION_MESSAGE_CHAR_CAP} অক্ষরে সীমাবদ্ধ, যাতে লম্বা লেখা পুরোটা পাঠানো না হয়। ${input.length}/${COMPANION_MESSAGE_CHAR_CAP}`,
            )}
          </p>
        )}
        {newBelow && !crisisActive && (
          <div
            className="fixed inset-x-0 z-[65] flex justify-center"
            style={{ bottom: 'calc(5.1rem + var(--keyboard-height, 0px))' }}
          >
            <button
              type="button"
              onClick={() => {
                setNewBelow(false);
                logRef.current?.scrollIntoView({
                  block: 'end',
                  behavior: prefs.reducedMotion ? 'auto' : 'smooth',
                });
              }}
              className="min-h-[44px] rounded-full bg-[var(--cp-primary)] px-4 text-xs font-bold text-[var(--cp-on-primary)] shadow-lg"
            >
              {tr('New message ↓', 'নতুন বার্তা ↓')}
            </button>
          </div>
        )}
        {/* Composer: sticky bottom scrim so peeking sections never bleed under the rounded bar. */}
        <div
          data-companion-composer
          className="fixed inset-x-0 z-[70] bg-gradient-to-t from-[var(--cp-sticky)] via-[var(--cp-sticky)] to-transparent px-3 pt-2"
          style={{
            // iOS Safari overlays the keyboard without resizing the
            // layout viewport; --keyboard-height is exactly the gap
            // from the layout bottom to the visual viewport bottom.
            bottom: 'var(--keyboard-height, 0px)',
            paddingBottom: 'calc(8px + env(safe-area-inset-bottom))',
          }}
        >
        <form
          className="mx-auto flex max-w-xl items-end gap-2 rounded-full bg-[var(--cp-surface-solid)] px-2 py-2 shadow-lg ring-1 ring-[var(--cp-border)]"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          {micSupported ? (
            <button
              type="button"
              aria-label={tr(
                'Hold to talk (or tap)',
                'চেপে ধরে কথা বলুন (অথবা ট্যাপ করুন)',
              )}
              aria-pressed={listening}
              onPointerDown={micPointerDown}
              onPointerUp={micPointerUp}
              onPointerCancel={micPointerUp}
              onClick={micClick}
              // touch-none keeps a held finger from turning the press
              // into a scroll (pointercancel would cut the recording).
              className={`flex h-12 min-h-[48px] w-12 shrink-0 touch-none select-none items-center justify-center rounded-full border text-lg ${
                listening
                  ? 'border-[var(--cp-red)] bg-[var(--cp-red)] text-white'
                  : 'border-[var(--cp-border)] bg-[var(--cp-surface)] text-[var(--cp-ink)]'
              }`}
            >
              <IconMic className="h-5 w-5" />
            </button>
          ) : (
            <span className="min-w-0 text-xs text-[var(--cp-muted)]">
              {tr(
                'Voice input is not available in this browser. Typing works the same.',
                'এই ব্রাউজারে ভয়েস ইনপুট পাওয়া যাচ্ছে না। টাইপ করে একইভাবে কথা বলতে পারবেন।',
              )}
            </span>
          )}
          <label className="sr-only" htmlFor="companion-chat-input">
            {tr(`Message ${name}`, `${name}-কে বার্তা`)}
          </label>
          <textarea
            id="companion-chat-input"
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              // Bangla IME composing-safe: never send mid-composition.
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.nativeEvent.keyCode !== 229
              ) {
                e.preventDefault();
                void send(input);
              }
            }}
            onFocus={() => {
              // No scrollIntoView: the user's reading place is never
              // yanked on focus. Hero shrinks only while typing.
              window.setTimeout(() => {
                if (document.activeElement === inputRef.current)
                  setKbOpen(true);
              }, 250);
            }}
            onBlur={() => window.setTimeout(() => setKbOpen(false), 200)}
            placeholder={tr('Type how you feel…', 'কেমন লাগছে লিখুন…')}
            maxLength={COMPANION_MESSAGE_CHAR_CAP}
            autoComplete="off"
            enterKeyHint="send"
            rows={1}
            className="max-h-28 min-h-[48px] min-w-0 flex-1 resize-none rounded-3xl border border-[var(--cp-border)] bg-[var(--cp-surface-solid)] px-4 py-3 text-base text-[var(--cp-ink)]"
          />
          <button
            type="submit"
            aria-label={tr('Send', 'পাঠান')}
            disabled={thinking || !input.trim()}
            className="flex h-12 min-h-[48px] shrink-0 items-center justify-center rounded-full bg-[var(--cp-primary)] px-5 text-sm font-bold text-[var(--cp-on-primary)] shadow-sm disabled:bg-[var(--cp-chip)] disabled:text-[var(--cp-muted)]"
          >
            {tr('Send', 'পাঠান')}
          </button>
        </form>
        </div>
      </section>

      {!crisisActive && (
        <section
          aria-label={tr('Say it with me', 'আমার সঙ্গে বলুন')}
          className="mx-auto mt-6 w-full max-w-xl"
        >
          <h2 className="mb-2 text-sm font-bold text-[var(--cp-ink)]">
            {tr('Say it with me', 'আমার সঙ্গে বলুন')}
          </h2>
          <ul className="space-y-2">
            {SCRIPT_LINES.map((line) => (
              <li key={line.id}>
                <button
                  type="button"
                  onClick={() => speakScript(line)}
                  className={`min-h-[44px] w-full rounded-2xl px-4 py-3 text-left text-[15px] leading-relaxed shadow-sm ring-1 ${
                    line.category === 'crisis'
                      ? 'bg-[var(--cp-crisis-bg)] text-[var(--cp-crisis-ink)] ring-[var(--cp-red)]'
                      : 'bg-[var(--cp-surface)] text-[var(--cp-ink)] ring-[var(--cp-border)]'
                  }`}
                >
                  {lineText(line, language, choice)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Settings: offline pack + local-only note */}
      <section
        aria-label={tr('Companion settings', 'সঙ্গীর সেটিংস')}
        className="mx-auto mt-6 w-full max-w-xl rounded-3xl bg-[var(--cp-surface)] p-4 ring-1 ring-[var(--cp-border)]"
      >
        <h2 className="text-sm font-bold text-[var(--cp-ink)]">
          {tr('Settings', 'সেটিংস')}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-[var(--cp-muted)]">
          {tr(
            `Download ${name}'s picture and voice lines in your chosen language, so the calming steps work without internet. This downloads only when you tap, only for ${name}, and you can delete it any time.`,
            `আপনার বেছে নেওয়া ভাষায় ${name}-এর ছবি আর ভয়েস লাইন ডাউনলোড করুন, যাতে ইন্টারনেট ছাড়াই শান্ত হওয়ার ধাপগুলো কাজ করে। আপনি ট্যাপ করলেই কেবল ডাউনলোড হবে, শুধু ${name}-এর জন্য, আর যেকোনো সময় মুছে ফেলতে পারবেন।`,
          )}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={offlineBusy || !online}
            onClick={() => void downloadOffline()}
            className="min-h-[44px] rounded-full bg-[var(--cp-primary)] px-4 text-sm font-semibold text-[var(--cp-on-primary)] disabled:bg-[var(--cp-chip)] disabled:text-[var(--cp-muted)]"
          >
            {tr(
              `Download ${name} for offline`,
              `অফলাইনের জন্য ${name} ডাউনলোড করুন`,
            )}
          </button>
          <button
            type="button"
            onClick={() => void deleteOffline()}
            className="min-h-[44px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
          >
            {tr('Delete offline download', 'অফলাইন ডাউনলোড মুছে ফেলুন')}
          </button>
          {micConsented && (
            <button
              type="button"
              onClick={() => {
                stopMic();
                writeCompanionMicConsent(false);
                setMicConsented(false);
                setNotice(
                  tr(
                    'Microphone permission withdrawn. Typing works the same; voice will ask again before listening.',
                    'মাইক্রোফোনের অনুমতি তুলে নেওয়া হয়েছে। টাইপ করে একইভাবে কথা বলতে পারবেন; ভয়েস আবার শোনার আগে অনুমতি চাইবে।',
                  ),
                );
              }}
              className="min-h-[44px] rounded-full border border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 text-sm font-semibold text-[var(--cp-ink)]"
            >
              {tr(
                'Withdraw microphone permission',
                'মাইক্রোফোনের অনুমতি তুলে নিন',
              )}
            </button>
          )}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-[var(--cp-muted)]">
          {tr(
            'Guest-friendly. Your companion choice and settings stay on this device only; this chat is not stored.',
            'অতিথিদের জন্য। আপনার সঙ্গী-পছন্দ ও সেটিংস শুধু এই ডিভাইসেই থাকে; এই চ্যাট সংরক্ষিত হয় না।',
          )}
        </p>
      </section>

      {citationSheet && (
        <CitationSheet
          citation={citationSheet}
          name={name}
          tr={tr}
          onClose={() => setCitationSheet(null)}
        />
      )}
    </main>
  );
}
