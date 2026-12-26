/**
 * AI Chat — a CBT-oriented reflection companion supporting:
 * (a) Keyless AI via multiple free CORS models (LLM7 & Pollinations) with
 *     auto-route: the selected model is tried first, failures (rate limit,
 *     timeout, empty reply) automatically fall through to the next keyless
 *     models, and the instant on-device Offline CBT Guide answers if every
 *     cloud model fails — no manual retry, no duplicate user message, or
 * (b) the user's own OpenRouter API key.
 *
 * Strict provider separation: user's OpenRouter key is never sent to
 * keyless providers, and prompts always travel in POST JSON bodies.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import {
  getStoredKey,
  getStoredModel,
  useSyncedSettings,
} from '../hooks/useSyncedSettings';
import { addItem, clearUserCollection } from '../lib/db';
import {
  KEYLESS_MODELS,
  fetchLiveKeylessModels,
  getChatProvider,
  getKeylessModelId,
  resolveKeylessModel,
  setChatProvider,
  setKeylessModelId,
  type ChatProvider,
  type KeylessModelOption,
} from '../lib/chatProvider';
import {
  buildChatHistory,
  buildKeylessChatRequest,
  buildChatRequest,
  getReplyLimits,
  isCrisisMessage,
} from '../lib/chatRequest';
import { ChatStreamError, readChatStream } from '../lib/chatStream';
import { useSlowReply } from '../hooks/useSlowReply';
import {
  KEYLESS_ATTEMPT_TOTAL_TIMEOUT_MS,
  KEYLESS_FIRST_RESPONSE_TIMEOUT_MS,
  KEYLESS_STREAM_IDLE_TIMEOUT_MS,
  KeylessAttemptError,
  buildKeylessFallbackChain,
  keylessCooldownRemainingMs,
  keylessHttpError,
  runKeylessAutoRoute,
} from '../lib/keylessAutoRoute';
import {
  cleanTelNumber,
  readLocalTrustedContacts,
} from '../lib/trustedContacts';
import { generateLocalCbtReply } from '../lib/localCbtCoach';
import {
  decideScrollAction,
  nextStickToBottom,
  prefersReducedMotion,
  PROGRAMMATIC_SCROLL_GUARD_MS,
  scrollContainerToBottom,
} from '../lib/chatScroll';
import { speakInSentences } from '../lib/speech';
import {
  CHAT_SEND_RULE,
  RateLimitError,
  checkRateLimit,
} from '../lib/rateLimit';
import { useLanguage } from '../i18n/LanguageContext';
import type { ChatMessage, TrustedContact } from '../types';
import {
  Card,
  EmptyState,
  SafetyNote,
  Screen,
  SkeletonCard,
  confirmDialog,
} from './ui';
import {
  IconChat,
  IconCheck,
  IconGround,
  IconHeart,
  IconKey,
  IconMic,
  IconSend,
  IconSent,
  IconSpeaker,
} from './icons';

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

// [English, Bangla] pairs: the chip shows the active language and tapping
// it inserts that same text into the composer.
const STARTER_GROUPS: {
  group: [string, string];
  items: [string, string][];
}[] = [
  {
    group: ['Panic wave', 'প্যানিকের ঢেউ'],
    items: [
      ['I feel panicky right now', 'এখন আমার প্যানিকের মতো লাগছে'],
      [
        'My heart is racing and I am scared',
        'আমার বুক ধড়ফড় করছে আর আমি ভয় পাচ্ছি',
      ],
      [
        'Walk me through a 1-minute reset',
        '1 মিনিটের একটি রিসেট ধাপে ধাপে করান',
      ],
    ],
  },
  {
    group: ['Anxiety & overthinking', 'উদ্বেগ ও অতিরিক্ত ভাবনা'],
    items: [
      [
        'Help me challenge an anxious what-if thought',
        'একটি উদ্বেগের “যদি এমন হয়” ভাবনাকে যাচাই করতে সাহায্য করুন',
      ],
      [
        'I avoided something today because of fear',
        'আজ ভয়ের কারণে আমি একটি কাজ এড়িয়ে গেছি',
      ],
      [
        'My chest feels tight and I feel on edge',
        'আমার বুক চেপে আসছে আর আমি অস্থির বোধ করছি',
      ],
    ],
  },
  {
    group: ['Low mood & exhaustion', 'মন খারাপ ও ক্লান্তি'],
    items: [
      [
        'Everything feels heavy and exhausting today',
        'আজ সবকিছু ভারী আর ক্লান্তিকর লাগছে',
      ],
      ['I have zero energy to start anything', 'কিছু শুরু করার একদম শক্তি নেই'],
      [
        'Help me pick one tiny gentle step today',
        'আজকের জন্য একটি ছোট্ট সহজ পদক্ষেপ বেছে নিতে সাহায্য করুন',
      ],
    ],
  },
];

const SYSTEM_PROMPT = `You are a supportive CBT (cognitive behavioral therapy) reflection companion inside a personal support app for panic disorder, anxiety, and depression. Your role:

- Be warm, calm, concise, and practical. Ask at most one gentle question at a time. Never lecture or overwhelm someone who is panicking or exhausted.
- For panic/anxiety: help examine automatic predictions ("what-if" thoughts), remind them that physical adrenaline waves peak and pass, and offer grounding (4-6 slow breathing, 5-4-3-2-1 senses, shoulder drop).
- For depression/low mood/exhaustion: normalize low energy without guilt, validate heaviness, and help shrink goals into one tiny, achievable 2-minute step.
- NEVER diagnose any condition, never give medical advice, never comment on medication, and never claim to know what a physical symptom means.
- NEVER generate, quote, paraphrase, complete, or attribute Quranic verses, hadith, duas, or any religious texts. If asked for religious content, gently explain that you cannot provide religious quotations and suggest the app's Faith Corner, which contains verified texts and sources.
- If the user describes a crisis, self-harm, or urges to harm themselves or others, respond with care and urge them to contact a trusted person, a local crisis helpline, or emergency services immediately.
- Encourage professional care as a complement to self-help, never as a replacement.
- Avoid feeding reassurance-seeking loops; help build tolerance of uncertainty and valued action.`;

/** Three breathing dots; static (no animation) under prefers-reduced-motion. */
export function TypingIndicator() {
  const { tr } = useLanguage();
  return (
    <span
      role="status"
      aria-label={tr('Thinking… (চিন্তা করছি…)', 'চিন্তা করছি…')}
      className="inline-flex items-center gap-1.5"
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          aria-hidden="true"
          className="h-2 w-2 rounded-full bg-glow-300/80 animate-pulse motion-reduce:animate-none"
          style={{ animationDelay: `${i * 200}ms` }}
        />
      ))}
    </span>
  );
}

/**
 * Shown when a reply is slow. The request keeps running; the buttons stop it
 * and send the same message again with another model or the offline guide.
 */
export function SlowReplyNotice({
  onRetry,
  retryLabel,
  onOffline,
  writing = false,
}: {
  /** Part of the reply is already on screen. */
  writing?: boolean;
  onRetry?: () => void;
  retryLabel?: string;
  onOffline?: () => void;
}) {
  const { tr } = useLanguage();
  return (
    <div
      role="status"
      data-testid="slow-reply-notice"
      className="rounded-2xl border border-night-700/70 bg-night-900/80 px-3.5 py-2.5 text-xs text-mist-300"
    >
      <p className="leading-relaxed">
        {writing
          ? tr(
              'Still writing… this free model is slow right now. (এখনও লিখছি… মডেলটি ধীর।)',
              'এখনও লিখছি… এই ফ্রি মডেলটি এখন ধীর।',
            )
          : tr(
              'Still thinking… this free model is slow right now. (এখনও ভাবছি… মডেলটি ধীর।)',
              'এখনও ভাবছি… এই ফ্রি মডেলটি এখন ধীর।',
            )}
      </p>
      {(onRetry || onOffline) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-xl border border-glow-400/40 bg-glow-500/15 px-3 py-1.5 font-semibold text-glow-300"
            >
              {retryLabel ?? tr('Try another model', 'অন্য মডেল দিয়ে চেষ্টা করুন')}
            </button>
          )}
          {onOffline && (
            <button
              type="button"
              onClick={onOffline}
              className="rounded-xl border border-night-600 bg-night-900 px-3 py-1.5 font-semibold text-mist-100"
            >
              {tr(
                'Use Offline CBT Guide now',
                'এখন Offline CBT Guide ব্যবহার করুন',
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface ApiMsg {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * A saved chat turn plus who actually wrote the assistant reply:
 * `source: 'offline-guide'` for the on-device guide (never presented
 * as AI), or `source: 'ai'` with the answering model's label. Older
 * messages have neither and keep the neutral companion label.
 */
interface StoredChatMessage extends ChatMessage {
  source?: string;
  sourceLabel?: string;
}

type Tr = (en: string, bn: string) => string;

/** Honest per-reply header: offline guide replies never claim to be AI. */
function replySourceHeader(
  message: Pick<StoredChatMessage, 'source' | 'sourceLabel'>,
  tr: Tr,
): string {
  if (message.source === 'offline-guide') {
    return tr(
      'Offline CBT Guide · on this device, not AI',
      'Offline CBT Guide · এই ডিভাইসেই, AI নয়',
    );
  }
  if (message.sourceLabel) return message.sourceLabel;
  return tr('Reflection companion', 'ভাবনার সঙ্গী');
}

/**
 * Always-visible panic shortcut bar above the composer (thumb reach on
 * mobile, no scrolling or typing needed): call 999, call/message the
 * first trusted contact with a phone number, and a breathing/grounding
 * quick launch that stays inside the chat. Without a saved contact it
 * degrades to the Reach-someone flow, or to Settings to add one. The
 * contact's number itself is never displayed, only their name.
 */
export function PanicShortcutBar({
  contact,
  crisisEmphasis = false,
  onEmergency,
  onSettings,
  onPanic,
}: {
  contact: TrustedContact | null;
  /** The latest message looks like a crisis: make the bar stand out. */
  crisisEmphasis?: boolean;
  onEmergency?: () => void;
  onSettings: () => void;
  onPanic?: () => void;
}) {
  const { tr } = useLanguage();
  const [breathingOpen, setBreathingOpen] = useState(false);
  const [phase, setPhase] = useState<'in' | 'out'>('in');
  const [cycles, setCycles] = useState(0);
  const [phaseProgress, setPhaseProgress] = useState(0);

  // 4s in / 6s out, repeating until closed. The phase text is the
  // guidance; the progress bar is decoration and stills under
  // prefers-reduced-motion.
  useEffect(() => {
    if (!breathingOpen) return undefined;
    const duration = phase === 'in' ? 4000 : 6000;
    const startedAt = Date.now();
    setPhaseProgress(0);
    const tick = window.setInterval(() => {
      setPhaseProgress(Math.min((Date.now() - startedAt) / duration, 1));
    }, 100);
    const timer = window.setTimeout(() => {
      if (phase === 'in') {
        setPhase('out');
      } else {
        setPhase('in');
        setCycles((n) => n + 1);
      }
    }, duration);
    return () => {
      window.clearInterval(tick);
      window.clearTimeout(timer);
    };
  }, [breathingOpen, phase]);

  const tel = contact ? cleanTelNumber(contact.phone) : '';
  const firstName = contact?.name.trim().split(/\s+/)[0] ?? '';
  const messageBody = encodeURIComponent(
    contact?.message?.trim() ||
      tr(
        'I am having a hard time right now. Please call or message me when you see this.',
        'আমার এখন খুব কষ্ট হচ্ছে। এটি দেখলেই দয়া করে আমাকে কল বা মেসেজ করো।',
      ),
  );
  const chip =
    'inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold';

  return (
    <div
      data-testid="panic-shortcut-bar"
      className={`border-t px-3 py-2 sm:px-4 ${
        crisisEmphasis
          ? 'border-rosesoft-300/50 bg-rosesoft-300/10'
          : 'border-night-700/70 bg-night-950/60'
      }`}
    >
      {crisisEmphasis && (
        <p className="mb-1.5 text-xs font-semibold text-rosesoft-300">
          {tr(
            "You don't have to face this alone — reach a person now:",
            'এটি একা সামলাতে হবে না — এখনই একজন মানুষের কাছে পৌঁছান:',
          )}
        </p>
      )}
      <div
        role="group"
        aria-label={tr('Panic shortcuts', 'প্যানিকের দ্রুত সহায়তা')}
        className="flex gap-1.5 overflow-x-auto pb-0.5"
      >
        <a
          href="tel:999"
          className={`${chip} border-rosesoft-300/60 bg-rosesoft-300/20 text-rosesoft-300 hover:bg-rosesoft-300/30`}
        >
          <IconHeart className="h-3.5 w-3.5" />
          {tr('Call 999', '999-এ কল করুন')}
        </a>
        {contact && tel ? (
          <>
            <a
              href={`tel:${tel}`}
              className={`${chip} border-glow-400/40 bg-glow-500/15 text-glow-300 hover:bg-glow-500/25`}
            >
              {tr(`Call ${firstName}`, `${firstName}-কে কল করুন`)}
            </a>
            <a
              href={`sms:${tel}?body=${messageBody}`}
              className={`${chip} border-night-600 bg-night-900 text-mist-100 hover:bg-night-800`}
            >
              {tr(`Message ${firstName}`, `${firstName}-কে মেসেজ করুন`)}
            </a>
          </>
        ) : (
          <button
            type="button"
            onClick={onEmergency ?? onSettings}
            className={`${chip} border-glow-400/40 bg-glow-500/15 text-glow-300 hover:bg-glow-500/25`}
          >
            <IconHeart className="h-3.5 w-3.5" />
            {onEmergency
              ? tr('Reach someone', 'কারো সঙ্গে যোগাযোগ করুন')
              : tr('Add emergency contact', 'জরুরি যোগাযোগ যোগ করুন')}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setBreathingOpen((open) => !open);
            setPhase('in');
            setCycles(0);
          }}
          aria-expanded={breathingOpen}
          className={`${chip} border-night-600 bg-night-900 text-mist-100 hover:bg-night-800`}
        >
          <IconGround className="h-3.5 w-3.5" />
          {tr('Breathe & ground', 'শ্বাস ও গ্রাউন্ডিং')}
        </button>
      </div>

      {breathingOpen && (
        <div
          data-testid="mini-breathing"
          className="mt-2 rounded-2xl border border-glow-400/30 bg-glow-500/10 px-4 py-3"
        >
          <div aria-live="polite" aria-atomic="true">
            <p className="font-display text-lg text-mist-50">
              {phase === 'in'
                ? tr('Breathe in slowly… 4', 'ধীরে শ্বাস নিন… 4')
                : tr('Let it out slowly… 6', 'ধীরে শ্বাস ছাড়ুন… 6')}
            </p>
          </div>
          <div
            aria-hidden="true"
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-night-800"
          >
            <div
              data-testid="breathing-progress"
              className="h-full rounded-full bg-glow-400"
              style={{
                // Fills on the in-breath, drains on the out-breath.
                width: `${
                  (phase === 'in' ? phaseProgress : 1 - phaseProgress) * 100
                }%`,
              }}
            />
          </div>
          <p className="mt-2 text-xs leading-relaxed text-mist-300">
            {tr(
              'Drop your shoulders. Name 5 things you can see, 4 you can feel, 3 you can hear. This wave will pass.',
              'কাঁধ নামিয়ে দিন। দেখতে পাওয়া 5টি, অনুভব করা 4টি, শুনতে পাওয়া 3টি জিনিসের নাম বলুন। এই ঢেউ কেটে যাবে।',
            )}
            {cycles > 0 &&
              ` ${tr(
                `${cycles} slow ${cycles === 1 ? 'breath' : 'breaths'} done — stay as long as you need.`,
                `${cycles}টি ধীর শ্বাস হয়েছে — যতক্ষণ দরকার থাকুন।`,
              )}`}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setBreathingOpen(false)}
              className="min-h-11 rounded-xl border border-night-600 bg-night-900 px-3.5 text-xs font-semibold text-mist-100"
            >
              {tr('Done', 'হয়ে গেছে')}
            </button>
            {onPanic && (
              <button
                type="button"
                onClick={onPanic}
                className="min-h-11 rounded-xl border border-glow-400/40 bg-glow-500/15 px-3.5 text-xs font-semibold text-glow-300"
              >
                {tr('Open Calm Space', 'শান্ত জায়গা খুলুন')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: { length: number; [index: number]: SpeechRecognitionResultLike };
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export default function AIChat({
  onSettings,
  onPanic,
  onEmergency,
}: {
  onSettings: () => void;
  onPanic?: () => void;
  onEmergency?: () => void;
}) {
  const { user } = useAuth();
  const { t, tr, language } = useLanguage();
  const uid = user?.uid ?? null;
  const {
    items: messages,
    loading,
    error: messagesError,
  } = useCollection<StoredChatMessage>(uid, 'chatMessages');
  const { enabled: syncedSettings, error: settingsError } =
    useSyncedSettings(uid);
  // Guest chat: keyless + Offline CBT Guide work without an account.
  // Turns live only in this session's memory (never Firestore, never
  // localStorage), so nothing sensitive persists on a shared device;
  // signing in switches to the account history and hides these.
  const [guestMessages, setGuestMessages] = useState<
    (StoredChatMessage & { id: string })[]
  >([]);
  const visibleMessages = uid ? messages : guestMessages;

  const [provider, setProvider] = useState<ChatProvider>(() =>
    getChatProvider(),
  );
  const [keylessModelId, setKeylessModelState] = useState<string>(() =>
    getKeylessModelId(),
  );
  const [liveExtraModels, setLiveExtraModels] = useState<KeylessModelOption[]>(
    [],
  );
  const [hasKey, setHasKey] = useState<boolean>(
    () => getStoredKey().length > 0,
  );
  const [ownModel, setOwnModel] = useState<string>(() => getStoredModel());

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  // Counts requests, so a retry that replaces a slow one starts a new slow timer.
  const [attempt, setAttempt] = useState(0);
  const slowReply = useSlowReply(sending, undefined, attempt);
  // Shown immediately while a reply is pending; the saved message replaces it.
  const [pendingUserText, setPendingUserText] = useState('');
  // The reply so far while it streams in; only the finished reply is saved.
  const [streamedText, setStreamedText] = useState('');
  const [error, setError] = useState('');
  const [failedDraft, setFailedDraft] = useState('');
  // Calm auto-route status ("X was busy, trying Y…"), shown instead of an
  // error banner when a keyless model fails and the next one is tried.
  const [routeNotice, setRouteNotice] = useState('');
  // Keyless model whose attempt is currently running (for the slow notice).
  const [attemptModelId, setAttemptModelId] = useState<string | null>(null);
  // The message being sent, its request, and a retry waiting for that request to stop.
  const inflightRef = useRef<{
    text: string;
    controller: AbortController | null;
  } | null>(null);
  const supersedeRef = useRef<{ text: string; keylessId: string } | null>(null);
  const [showPrompts, setShowPrompts] = useState(false);
  const [showModelInfo, setShowModelInfo] = useState(false);
  const [showRail, setShowRail] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const transcriptRef = useRef<HTMLDivElement>(null);
  // Whether the reader is following the bottom of the transcript. Only
  // then do new replies auto-scroll; scrolled-up readers get a pill.
  const stickToBottomRef = useRef(true);
  // Until this timestamp, transcript scroll events are our own smooth
  // scroll passing far-from-bottom positions, not the reader leaving.
  const programmaticScrollUntilRef = useRef(0);
  const [showNewMessagePill, setShowNewMessagePill] = useState(false);
  // A reply that arrived but could not be saved: kept visible with a
  // retry-save notice instead of vanishing with the error.
  const [unsavedReply, setUnsavedReply] = useState<{
    userText: string;
    reply: string;
    userSaved: boolean;
    skipUserRecord: boolean;
    source: string;
    sourceLabel?: string;
  } | null>(null);
  // First trusted contact with a usable phone number, for the panic
  // shortcut bar. Read from the encrypted on-device cache only — no
  // cloud fetch, so it works offline and never delays the chat.
  const [panicContact, setPanicContact] = useState<TrustedContact | null>(null);
  const [browserOnline, setBrowserOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine,
  );
  const [savingUnsaved, setSavingUnsaved] = useState(false);
  // Latest assistant reply, announced to screen readers via aria-live.
  const [liveReply, setLiveReply] = useState('');
  const prevMessageCountRef = useRef(0);
  const didInitialScrollRef = useRef(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const voiceBaseRef = useRef('');

  const [voiceSupported] = useState(
    () => typeof window !== 'undefined' && getSpeechRecognitionCtor() !== null,
  );
  const [speechSupported] = useState(
    () => typeof window !== 'undefined' && 'speechSynthesis' in window,
  );

  // Refresh key/model if Settings or account sync updated localStorage.
  useEffect(() => {
    const syncLocal = () => {
      setHasKey(getStoredKey().length > 0);
      setOwnModel(getStoredModel());
    };
    syncLocal();
    window.addEventListener('storage', syncLocal);
    window.addEventListener('psw-settings-changed', syncLocal);
    return () => {
      window.removeEventListener('storage', syncLocal);
      window.removeEventListener('psw-settings-changed', syncLocal);
    };
  }, [syncedSettings]);

  // Discover any newly exposed free keyless chat models on mount.
  useEffect(() => {
    const controller = new AbortController();
    void fetchLiveKeylessModels(controller.signal).then((extras) => {
      if (extras.length > 0) setLiveExtraModels(extras);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let active = true;
    const loadContact = () => {
      void readLocalTrustedContacts(uid)
        .then((contacts) => {
          if (!active) return;
          setPanicContact(
            contacts.find((c) => cleanTelNumber(c.phone)) ?? null,
          );
        })
        .catch(() => {
          if (active) setPanicContact(null);
        });
    };
    loadContact();
    window.addEventListener('psw-contacts-changed', loadContact);
    return () => {
      active = false;
      window.removeEventListener('psw-contacts-changed', loadContact);
    };
  }, [uid]);

  useEffect(() => {
    const update = () => setBrowserOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const allKeylessModels = useMemo(
    () => [...KEYLESS_MODELS, ...liveExtraModels],
    [liveExtraModels],
  );
  const activeKeyless = useMemo(
    () => resolveKeylessModel(keylessModelId, liveExtraModels),
    [keylessModelId, liveExtraModels],
  );

  const canSend = provider === 'keyless' || hasKey;

  const chooseProvider = (next: ChatProvider) => {
    setProvider(next);
    setChatProvider(next);
    setError('');
    setFailedDraft('');
    setRouteNotice('');
  };

  const chooseKeylessModel = (id: string) => {
    setKeylessModelState(id);
    setKeylessModelId(id);
    setError('');
    setRouteNotice('');
  };

  const sortedMessages = useMemo(
    () =>
      // Drop blank saved turns (e.g. a reasoning model that returned empty
      // content): they render as an empty bubble and would be sent back to
      // the API as empty history turns.
      visibleMessages
        .filter(
          (m) => typeof m.content === 'string' && m.content.trim().length > 0,
        )
        .sort(
          (a, b) =>
            (a.timestamp ?? a.createdAt) - (b.timestamp ?? b.createdAt) ||
            a.createdAt - b.createdAt ||
            a.id.localeCompare(b.id),
        ),
    [visibleMessages],
  );

  // Transcript scrolling: only the container scrolls (never the page —
  // scrollIntoView scrolls every ancestor and yanks the page up on
  // mobile with the keyboard open). Own message always comes into view;
  // a reply follows only if the reader was near the bottom, otherwise a
  // "new message" pill appears instead of forcing them down.
  useEffect(() => {
    const el = transcriptRef.current;
    if (!el) return;
    const count = sortedMessages.length;
    const grew = count > prevMessageCountRef.current;
    prevMessageCountRef.current = count;

    if (!didInitialScrollRef.current) {
      if (count > 0) {
        didInitialScrollRef.current = true;
        el.scrollTop = el.scrollHeight; // instant on first load
      }
      return;
    }

    const lastRole = sortedMessages[count - 1]?.role;
    const ownMessage =
      Boolean(pendingUserText) || (grew && lastRole === 'user');
    if (!grew && !pendingUserText && !sending) return;
    if (!grew && !ownMessage) return; // typing indicator alone: no yank

    const action = decideScrollAction({
      ownMessage,
      wasNearBottom: stickToBottomRef.current,
    });
    if (action === 'scroll') {
      stickToBottomRef.current = true;
      setShowNewMessagePill(false);
      // Next frame, after the new bubble has laid out.
      requestAnimationFrame(() => scrollToBottomGuarded());
    } else {
      setShowNewMessagePill(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortedMessages, pendingUserText, sending]);

  // Scroll to the bottom while shielding stick-to-bottom from the
  // intermediate scroll events of the smooth animation itself.
  const scrollToBottomGuarded = () => {
    programmaticScrollUntilRef.current =
      Date.now() + PROGRAMMATIC_SCROLL_GUARD_MS;
    scrollContainerToBottom(transcriptRef.current, prefersReducedMotion());
  };

  const handleTranscriptScroll = () => {
    const el = transcriptRef.current;
    if (!el) return;
    stickToBottomRef.current = nextStickToBottom({
      metrics: el,
      programmaticUntil: programmaticScrollUntilRef.current,
      now: Date.now(),
      wasSticking: stickToBottomRef.current,
    });
    if (stickToBottomRef.current) setShowNewMessagePill(false);
  };

  // A genuine gesture means the reader is taking over: cancel the
  // guard so scrolling up mid-animation unsticks immediately.
  const cancelProgrammaticScrollGuard = () => {
    programmaticScrollUntilRef.current = 0;
  };

  // Re-stick on resize (rotation, keyboard open/close, window resize):
  // if the reader was following the bottom, keep the latest reply in
  // view instead of leaving it below the fold.
  useEffect(() => {
    const el = transcriptRef.current;
    if (!el) return;
    const restick = () => {
      if (stickToBottomRef.current) el.scrollTop = el.scrollHeight;
    };
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(restick)
        : null;
    observer?.observe(el);
    window.addEventListener('resize', restick);
    window.visualViewport?.addEventListener('resize', restick);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', restick);
      window.visualViewport?.removeEventListener('resize', restick);
    };
  }, []);

  // Announce each new assistant reply once (not streaming chunks, and
  // not the history that was already there on first load).
  const announcedReplyIdRef = useRef<string | null>(null);
  const announcementPrimedRef = useRef(false);
  useEffect(() => {
    const lastAssistant = [...sortedMessages]
      .reverse()
      .find((m) => m.role === 'assistant');
    if (!lastAssistant) return;
    if (!announcementPrimedRef.current) {
      announcementPrimedRef.current = true;
      announcedReplyIdRef.current = lastAssistant.id;
      return;
    }
    if (announcedReplyIdRef.current !== lastAssistant.id) {
      announcedReplyIdRef.current = lastAssistant.id;
      setLiveReply(lastAssistant.content.trim());
    }
  }, [sortedMessages]);

  // Follow a streaming reply, unless the reader has scrolled up.
  useEffect(() => {
    const el = transcriptRef.current;
    if (el && streamedText && stickToBottomRef.current)
      el.scrollTop = el.scrollHeight;
  }, [streamedText]);

  const jumpToLatest = () => {
    stickToBottomRef.current = true;
    setShowNewMessagePill(false);
    scrollToBottomGuarded();
  };

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [input]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  const stopSpeaking = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeakingId(null);
  };

  const speak = (text: string, id: string) => {
    if (!speechSupported) return;
    // One utterance per sentence, so the first is heard right away. The
    // browser plays them in order, and cancel() (stop, a new message, or
    // leaving chat) drops the rest of the queue.
    const done = () => setSpeakingId((cur) => (cur === id ? null : cur));
    const queued = speakInSentences(
      window.speechSynthesis,
      (sentence) => new SpeechSynthesisUtterance(sentence),
      text,
      { onEnd: done },
    );
    setSpeakingId(queued > 0 ? id : null);
  };

  const copyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(
        () => setCopiedId((cur) => (cur === id ? null : cur)),
        1800,
      );
    } catch {
      /* clipboard may be blocked */
    }
  };

  const toggleListening = () => {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    setError('');
    stopSpeaking();
    const recognition = new Ctor();
    recognition.lang = navigator.language || 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;
    voiceBaseRef.current = input.trim();
    recognition.onresult = (event) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i += 1) {
        transcript += event.results[i][0]?.transcript ?? '';
      }
      const base = voiceBaseRef.current;
      setInput(base ? `${base} ${transcript.trim()}` : transcript.trim());
    };
    recognition.onerror = (event) => {
      setListening(false);
      if (
        event.error === 'not-allowed' ||
        event.error === 'service-not-allowed'
      ) {
        setError(
          tr(
            'Microphone access was blocked. Allow microphone permission in your browser settings, or keep typing.',
            'মাইক্রোফোন ব্যবহার বন্ধ আছে। ব্রাউজারের সেটিংসে মাইক্রোফোনের অনুমতি দিন, অথবা টাইপ করে যান।',
          ),
        );
      } else if (event.error !== 'aborted') {
        setError(
          tr(
            'Voice input stopped. Please try again, or keep typing.',
            'ভয়েস ইনপুট থেমে গেছে। আবার চেষ্টা করুন, অথবা টাইপ করে যান।',
          ),
        );
      }
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
      setError(
        tr(
          'Voice input could not start. Please try again, or keep typing.',
          'ভয়েস ইনপুট শুরু করা যায়নি। আবার চেষ্টা করুন, অথবা টাইপ করে যান।',
        ),
      );
    }
  };

  const sendWithOverride = async (
    overrideText?: string,
    overrideKeylessId?: string,
    opts?: { skipUserRecord?: boolean; supersede?: boolean },
  ) => {
    const text = (overrideText ?? input).trim();
    if (!text || (sending && !opts?.supersede)) return;
    // A retry from the slow-reply notice has already stopped the earlier request, so
    // if it cannot be sent the message goes back to the box instead of vanishing.
    const restoreDraft = () => {
      if (opts?.supersede) {
        setInput(text);
        setFailedDraft(text);
      }
    };

    const chosenOption = overrideKeylessId
      ? resolveKeylessModel(overrideKeylessId, liveExtraModels)
      : activeKeyless;
    const key = getStoredKey();

    if (provider === 'own-key' && !key) {
      setError(
        tr(
          'Add your OpenRouter API key in Settings first, or switch to Keyless AI.',
          'আগে সেটিংসে আপনার OpenRouter API কী যোগ করুন, অথবা Keyless AI-তে যান।',
        ),
      );
      restoreDraft();
      return;
    }
    if (
      provider === 'keyless' &&
      chosenOption.backend !== 'local' &&
      text.length > 8000
    ) {
      setError(
        tr(
          'That message is too long for free Keyless AI. Shorten it, use Offline CBT Guide, or switch to your own API key.',
          'এই বার্তাটি ফ্রি Keyless AI-এর জন্য অনেক লম্বা। ছোট করুন, Offline CBT Guide ব্যবহার করুন, অথবা নিজের API কীতে যান।',
        ),
      );
      restoreDraft();
      return;
    }
    // Anti-spam cooldown for cloud sends (3s gap, 10/min). The
    // on-device Offline CBT Guide is exempt so help is never delayed.
    const isCloudSend = !(
      provider === 'keyless' && chosenOption.backend === 'local'
    );
    if (isCloudSend) {
      try {
        checkRateLimit('chat_send', CHAT_SEND_RULE);
      } catch (e) {
        if (e instanceof RateLimitError) {
          setError(
            tr(
              `${e.message} The Offline CBT Guide below replies instantly with no limit.`,
              `একটু ধীরে করুন। প্রায় ${e.retryAfterSeconds} সেকেন্ড অপেক্ষা করে আবার চেষ্টা করুন। নিচের Offline CBT Guide সঙ্গে সঙ্গে উত্তর দেয়, কোনো সীমা ছাড়াই।`,
            ),
          );
          restoreDraft();
          return;
        }
        throw e;
      }
    }

    setError('');
    setFailedDraft('');
    setRouteNotice('');
    setAttemptModelId(null);
    inflightRef.current = { text, controller: null };
    setAttempt((n) => n + 1);
    // A new message ends any reply that is still being read aloud.
    stopSpeaking();
    setSending(true);
    setPendingUserText(opts?.skipUserRecord ? '' : text);
    setInput('');
    setShowPrompts(false);

    let superseded = false;
    // Tracked so a save failure after the reply arrives keeps the
    // reply visible (with retry) instead of losing it.
    let receivedReply = '';
    let userRecordSaved = Boolean(opts?.skipUserRecord);
    // Who actually answers, saved with the reply so its header stays
    // honest after reload (offline guide never presented as AI).
    let replySource = 'ai';
    let replySourceLabel: string | undefined;
    try {
      const now = Date.now();
      let reply = '';
      // The guide works out where the conversation is from the chat itself.
      const offlineReply = () =>
        generateLocalCbtReply(text, {
          history: sortedMessages,
          language,
          regenerate: opts?.skipUserRecord,
        });

      if (provider === 'keyless' && chosenOption.backend === 'local') {
        reply = offlineReply();
        replySource = 'offline-guide';
      } else if (
        provider === 'keyless' &&
        typeof navigator !== 'undefined' &&
        !navigator.onLine
      ) {
        // The browser itself is offline: every cloud attempt is doomed,
        // so answer instantly on-device instead of timing out model by
        // model. (Own-key sends keep their error path — the user chose
        // that provider explicitly.)
        reply = offlineReply();
        replySource = 'offline-guide';
        setRouteNotice(
          tr(
            'You appear to be offline, so this reply came from the Offline CBT Guide on your device — not AI. Cloud models will be tried again when you are back online.',
            'আপনি অফলাইন আছেন বলে মনে হচ্ছে, তাই এই উত্তরটি আপনার ডিভাইসের Offline CBT Guide থেকে এসেছে — AI থেকে নয়। অনলাইনে ফিরলে ক্লাউড মডেলগুলো আবার চেষ্টা করা হবে।',
          ),
        );
      } else {
        const history = buildChatHistory(
          sortedMessages,
          text,
          provider,
          SYSTEM_PROMPT.length,
        );
        // Same prompt suffix and token cap for every attempt, so the
        // voice-mode shortening and crisis full-guidance rules hold no
        // matter which model ends up answering.
        const { promptSuffix, maxTokens } = getReplyLimits(speakReplies, text);
        const apiMessages: ApiMsg[] = [
          { role: 'system', content: SYSTEM_PROMPT + promptSuffix },
          ...history,
        ];

        const readReply = async (res: Response): Promise<string> => {
          const data = await res.json().catch(() => null);
          const rawReply = data?.choices?.[0]?.message?.content;
          if (typeof rawReply === 'string') {
            return rawReply.trim().slice(0, 12000);
          }
          // Some providers answer with an array of content parts.
          if (Array.isArray(rawReply)) {
            return rawReply
              .map((part: { text?: unknown }) =>
                typeof part?.text === 'string' ? part.text : '',
              )
              .join('')
              .trim()
              .slice(0, 12000);
          }
          return '';
        };

        // One HTTP request, bounded three ways: first response, idle
        // gap between streamed pieces, and a hard total deadline
        // shared with the non-streaming retry below — so one model can
        // never hold the send open indefinitely (slow-drip streams
        // included). A timeout becomes a classified KeylessAttemptError
        // so auto-route moves to the next model; an abort from the
        // slow-reply notice stays an AbortError, which stops the send.
        type AttemptTimeouts = {
          firstResponseMs: number;
          idleMs: number;
          deadline: number;
        };
        const attemptRequest = async (
          request: { url: string; init: RequestInit },
          timeouts: AttemptTimeouts,
        ): Promise<{
          status: number;
          ok: boolean;
          text: string;
          retryAfter: string | null;
        }> => {
          const controller = new AbortController();
          if (inflightRef.current) inflightRef.current.controller = controller;
          setStreamedText('');
          let timedOut = false;
          const timers: number[] = [];
          const arm = (ms: number) => {
            const timer = window.setTimeout(
              () => {
              timedOut = true;
              controller.abort();
              },
              Math.max(ms, 0),
            );
            timers.push(timer);
            return timer;
          };
          let idleTimer = arm(
            Math.min(timeouts.firstResponseMs, timeouts.deadline - Date.now()),
          );
          const restartIdle = () => {
            window.clearTimeout(idleTimer);
            idleTimer = arm(
              Math.min(timeouts.idleMs, timeouts.deadline - Date.now()),
            );
          };
          try {
            const res = await fetch(request.url, {
              ...request.init,
              signal: controller.signal,
            });
            const { status, ok } = res;
            const retryAfter = res.headers.get('retry-after');
            if (!ok) return { status, ok, text: '', retryAfter };
            // Headers arrived; from here the idle limit governs gaps
            // (including a slow first token or a hanging JSON body).
            restartIdle();
            // A provider may ignore `stream` and answer with plain JSON.
            if (
              res.body &&
              res.headers.get('content-type')?.includes('text/event-stream')
            ) {
              const streamed = await readChatStream(res.body, {
                signal: controller.signal,
                onText: (soFar) => setStreamedText(soFar.slice(0, 12000)),
                onActivity: restartIdle,
              });
              return {
                status,
                ok,
                text: streamed.trim().slice(0, 12000),
                retryAfter,
              };
            }
            const plain = await readReply(res);
            if (controller.signal.aborted)
              throw new DOMException('Aborted', 'AbortError');
            return { status, ok, text: plain, retryAfter };
          } catch (e) {
            if (timedOut) {
              throw new KeylessAttemptError(
                tr(
                  'The model took too long to reply.',
                  'মডেলটি উত্তর দিতে অনেক সময় নিয়েছে।',
                ),
                'timeout',
              );
            }
            throw e;
          } finally {
            timers.forEach((timer) => window.clearTimeout(timer));
          }
        };

        // Streams the reply, asking once more without streaming if the
        // stream fails or the provider refuses a streaming request —
        // but only while enough of the attempt deadline remains, so a
        // broken stream near the cap routes to the next model instead
        // of starting a second full-length wait on this one.
        const requestReply = async (
          build: (stream: boolean) => { url: string; init: RequestInit },
          timeouts: AttemptTimeouts,
        ) => {
          try {
            const streamed = await attemptRequest(build(true), timeouts);
            if (![400, 415, 422].includes(streamed.status)) return streamed;
          } catch (e) {
            if (!(e instanceof ChatStreamError)) throw e;
          }
          if (Date.now() > timeouts.deadline - 3000) {
            throw new KeylessAttemptError(
              tr(
                'The model took too long to reply.',
                'মডেলটি উত্তর দিতে অনেক সময় নিয়েছে।',
              ),
              'timeout',
            );
          }
          return attemptRequest(build(false), timeouts);
        };

        if (provider === 'keyless') {
          // Auto-route: selected model first, then the other keyless
          // models, then the Offline CBT Guide. The user's message is
          // saved once, after whichever reply arrives (below), so
          // switching models never duplicates it. The anti-spam cooldown
          // was already checked once for this send, not per attempt.
          const chain = buildKeylessFallbackChain(
            chosenOption,
            allKeylessModels,
          );
          if (chain[0] && chain[0].id !== chosenOption.id) {
            // Selected model is cooling down after a recent failure
            // (e.g. Pollinations' ~45s window): say so plainly instead
            // of silently answering from another model.
            const waitSeconds = Math.ceil(
              keylessCooldownRemainingMs(chosenOption.id) / 1000,
            );
            setRouteNotice(
              tr(
                `${chosenOption.label} hit its free limit recently (about ${waitSeconds}s left), so ${chain[0].label} is being tried first.`,
                `${chosenOption.label} সম্প্রতি ফ্রি সীমায় পৌঁছেছে (আরও প্রায় ${waitSeconds} সেকেন্ড), তাই প্রথমে ${chain[0].label} দিয়ে চেষ্টা করা হচ্ছে।`,
              ),
            );
          }
          const result = await runKeylessAutoRoute({
            chain,
            offlineModel: resolveKeylessModel('local:cbt-coach'),
            attempt: async (model) => {
              setAttemptModelId(model.id);
              const res = await requestReply(
                (stream) =>
                  buildKeylessChatRequest(
                    model,
                    apiMessages,
                    maxTokens,
                    stream,
                  ),
                {
                  firstResponseMs: KEYLESS_FIRST_RESPONSE_TIMEOUT_MS,
                  idleMs: KEYLESS_STREAM_IDLE_TIMEOUT_MS,
                  deadline: Date.now() + KEYLESS_ATTEMPT_TOTAL_TIMEOUT_MS,
                },
              );
              if (!res.ok) {
                const classified = keylessHttpError(
                  model,
                  res.status,
                  res.retryAfter,
                );
                throw new KeylessAttemptError(
                  tr(
                    `${model.label} is temporarily unavailable (${res.status}).`,
                    `${model.label} এখন পাওয়া যাচ্ছে না (${res.status})।`,
                  ),
                  classified.kind,
                  {
                    status: res.status,
                    retryAfterMs: classified.retryAfterMs,
                  },
                );
              }
              // Empty text counts as a failure inside runKeylessAutoRoute,
              // so "could not generate" replies route to the next model.
              return res.text;
            },
            offlineReply,
            onSwitch: (from, to) =>
              setRouteNotice(
                t('chat.autoRouteSwitching', {
                  from: from.label,
                  to: to.label,
                }),
              ),
          });
          reply = result.reply;
          if (result.usedOffline) {
            replySource = 'offline-guide';
            setRouteNotice(t('chat.autoRouteOffline'));
          } else {
            replySourceLabel = result.model.label;
            if (result.switched) {
            setRouteNotice(
              t('chat.autoRouteSwitched', {
                from: chosenOption.label,
                to: result.model.label,
              }),
            );
          }
          }
        } else {
          const res = await requestReply(
            (stream) =>
              buildChatRequest(
                'own-key',
                key,
                getStoredModel(),
                apiMessages,
                window.location.origin,
                maxTokens,
                stream,
              ),
            {
              firstResponseMs: 30_000,
              idleMs: 30_000,
              deadline: Date.now() + 120_000,
            },
          );

          if (!res.ok) {
            if (res.status === 401 || res.status === 403) {
              throw new Error(
                tr(
                  'OpenRouter rejected your API key. Please check it in Settings.',
                  'OpenRouter আপনার API কী গ্রহণ করেনি। সেটিংসে যাচাই করুন।',
                ),
              );
            }
            if (res.status === 429) {
              throw new Error(
                tr(
                  'Rate limit reached on OpenRouter. Wait a moment or switch to Keyless AI.',
                  'OpenRouter-এ সীমা শেষ হয়ে গেছে। একটু অপেক্ষা করুন অথবা Keyless AI-তে যান।',
                ),
              );
            }
            throw new Error(
              tr(
                `OpenRouter returned an error (${res.status}).`,
                `OpenRouter একটি ত্রুটি দিয়েছে (${res.status})।`,
              ),
            );
          }

          replySourceLabel = getStoredModel();
          reply =
            res.text ||
            tr(
              'I could not generate a reply just now. Please try again.',
              'এখন উত্তর তৈরি করতে পারলাম না। আবার চেষ্টা করুন।',
            );
        }
      }

      receivedReply = reply;
      setStreamedText((shown) => (shown ? reply : ''));
      if (!uid) {
        // Guest: keep the exchange in memory only (see guestMessages).
        const assistantId = `guest-${now}-assistant`;
        setGuestMessages((cur) => [
          ...cur,
          ...(opts?.skipUserRecord
            ? []
            : [
                {
                  id: `guest-${now}-user`,
                  role: 'user' as const,
                  content: text,
                  createdAt: now,
                  timestamp: now,
                },
              ]),
          {
            id: assistantId,
            role: 'assistant' as const,
            content: reply,
            createdAt: Date.now(),
            timestamp: Date.now(),
            source: replySource,
            ...(replySourceLabel ? { sourceLabel: replySourceLabel } : {}),
          },
        ]);
        userRecordSaved = true;
        if (speakReplies) speak(reply, assistantId);
      } else {
        if (!opts?.skipUserRecord) {
          await addItem(uid, 'chatMessages', {
            role: 'user',
            content: text,
            timestamp: now,
          });
          userRecordSaved = true;
        }
        const assistantRef = await addItem(uid, 'chatMessages', {
          role: 'assistant',
          content: reply,
          timestamp: Date.now(),
          source: replySource,
          ...(replySourceLabel ? { sourceLabel: replySourceLabel } : {}),
        });
        if (speakReplies) speak(reply, assistantRef.id);
      }
    } catch (e) {
      // A retry from the slow-reply notice stopped this request on purpose.
      superseded = supersedeRef.current !== null;
      if (!superseded && receivedReply) {
        // The reply arrived but saving failed: keep it on screen with
        // a retry-save notice. Do not restore the draft — resending
        // would duplicate the exchange.
        setUnsavedReply({
          userText: text,
          reply: receivedReply,
          userSaved: userRecordSaved,
          skipUserRecord: Boolean(opts?.skipUserRecord),
          source: replySource,
          sourceLabel: replySourceLabel,
        });
        setLiveReply(receivedReply.trim());
        if (speakReplies) speak(receivedReply, 'unsaved-reply');
      } else if (!superseded) {
        setInput(text);
        setFailedDraft(text);
        setError(
          e instanceof Error
            ? e.message
            : tr(
                'Could not reach the AI service right now. Please try again.',
                'এখন AI সেবায় পৌঁছানো যাচ্ছে না। আবার চেষ্টা করুন।',
              ),
        );
      }
    } finally {
      inflightRef.current = null;
      setSending(false);
      setPendingUserText('');
      setStreamedText('');
      const next = superseded ? supersedeRef.current : null;
      supersedeRef.current = null;
      if (next) {
        void sendWithOverride(next.text, next.keylessId, { supersede: true });
      }
    }
  };

  // Stops the slow request and sends the same message again, so the message is
  // stored once: it is only saved after a reply arrives.
  const retrySlowReply = (keylessId: string) => {
    const inflight = inflightRef.current;
    if (!inflight?.controller) return;
    chooseKeylessModel(keylessId);
    supersedeRef.current = { text: inflight.text, keylessId };
    inflight.controller?.abort();
  };

  // Next model after the one currently being tried, following the same
  // auto-route chain; the offline guide when the chain is exhausted. This
  // only labels the slow-reply escape hatch — failures route on their own.
  const nextFallbackModel = useMemo(() => {
    const chain = buildKeylessFallbackChain(activeKeyless, allKeylessModels);
    const currentIndex = chain.findIndex((m) => m.id === attemptModelId);
    return (
      chain[(currentIndex < 0 ? 0 : currentIndex) + 1] ??
      KEYLESS_MODELS[KEYLESS_MODELS.length - 1]
    );
  }, [allKeylessModels, activeKeyless, attemptModelId]);

  const attemptModel = attemptModelId
    ? (allKeylessModels.find((m) => m.id === attemptModelId) ?? null)
    : null;

  // Emphasise the panic shortcut bar when the person is typing or just
  // sent something that reads as a crisis. Detection itself is
  // unchanged (lib/crisisDetection via chatRequest).
  const lastUserText = [...sortedMessages]
    .reverse()
    .find((m) => m.role === 'user')?.content;
  const crisisEmphasis = [input, pendingUserText, lastUserText ?? ''].some(
    (text) => text.trim().length > 0 && isCrisisMessage(text),
  );

  // The saved message can appear before the save resolves; don't show it twice.
  const lastMessage = sortedMessages[sortedMessages.length - 1];
  const replySaved =
    lastMessage?.role === 'assistant' &&
    lastMessage.content.trim() === streamedText.trim();

  // Re-save only the missing half of an unsaved exchange.
  const retrySaveUnsaved = async () => {
    if (!uid || !unsavedReply || savingUnsaved) return;
    setSavingUnsaved(true);
    try {
      if (!unsavedReply.userSaved && !unsavedReply.skipUserRecord) {
        await addItem(uid, 'chatMessages', {
          role: 'user',
          content: unsavedReply.userText,
          timestamp: Date.now(),
        });
        setUnsavedReply((cur) => (cur ? { ...cur, userSaved: true } : cur));
      }
      await addItem(uid, 'chatMessages', {
        role: 'assistant',
        content: unsavedReply.reply,
        timestamp: Date.now(),
        source: unsavedReply.source,
        ...(unsavedReply.sourceLabel
          ? { sourceLabel: unsavedReply.sourceLabel }
          : {}),
      });
      setUnsavedReply(null);
    } catch {
      // Still unsaved: the bubble and notice stay for another retry.
    } finally {
      setSavingUnsaved(false);
    }
  };

  const clearChat = async () => {
    if (
      !(await confirmDialog(
        tr('Delete the whole chat history?', 'পুরো চ্যাটের ইতিহাস মুছে ফেলবেন?'),
      ))
    )
      return;
    stopSpeaking();
    recognitionRef.current?.abort();
    setError('');
    setRouteNotice('');
    setUnsavedReply(null);
    if (!uid) {
      setGuestMessages([]);
      return;
    }
    try {
      await clearUserCollection(uid, 'chatMessages');
    } catch {
      setError(
        tr(
          'Some chat history could not be deleted. Please check your connection and try again.',
          'চ্যাটের কিছু ইতিহাস মুছে ফেলা যায়নি। সংযোগ যাচাই করে আবার চেষ্টা করুন।',
        ),
      );
    }
  };

  const applyStarter = (prompt: string) => {
    setInput(prompt);
    setShowPrompts(false);
    composerRef.current?.focus();
  };

  // h-full of the chat app shell in App.tsx (which reserves tab-bar room on
  // mobile), so banners above main shrink the chat instead of pushing its
  // bottom — and the side rail — below the fold.
  return (
    <Screen className="flex h-full min-h-0 flex-col !max-w-[1680px] !pt-3 !pb-2 lg:!px-5 lg:!pt-3 lg:!pb-3">
      {/* Compact Header */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <span className="hidden text-[11px] font-medium uppercase tracking-[0.2em] text-glow-400 sm:inline">
            {tr('Companion', 'সঙ্গী')}
          </span>
          <h1 className="font-display text-xl leading-tight font-medium text-mist-50 sm:text-2xl">
            {tr('Reflection chat', 'ভাবনার চ্যাট')}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowRail((v) => !v)}
            aria-pressed={showRail}
            className="hidden min-h-11 items-center rounded-full border border-night-700/70 px-3.5 text-xs font-medium text-mist-500 hover:text-mist-100 lg:inline-flex"
          >
            {showRail
              ? tr('Hide support panel', 'সহায়তা প্যানেল লুকান')
              : tr('Show support panel', 'সহায়তা প্যানেল দেখান')}
          </button>
          {visibleMessages.length > 0 && (
            <button
              type="button"
              onClick={clearChat}
              className="inline-flex min-h-11 items-center rounded-full border border-night-700/70 px-3.5 text-xs font-medium text-mist-500 hover:text-mist-100"
            >
              {tr('Clear', 'মুছে ফেলুন')}
            </button>
          )}
        </div>
      </div>

      {/* Main Responsive Chat Workspace */}
      <div
        className={`grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 ${
          showRail
            ? 'lg:grid-cols-[minmax(0,1fr)_16rem]'
            : 'lg:grid-cols-[minmax(0,1fr)]'
        }`}
      >
        {/* Chat Column */}
        <div className="card-surface flex min-h-0 min-w-0 flex-col overflow-hidden rounded-3xl">
          {/* Compact Provider & Model Toolbar */}
          <div className="border-b border-night-700/70 px-3 py-2 sm:px-4">
            <p className="mb-1.5 text-[11px] leading-snug text-mist-500">
              {provider === 'keyless'
                ? tr(
                    'Keyless AI: free, no key needed — can be slow or rate-limited at busy times.',
                    'Keyless AI: ফ্রি, কোনো কী লাগে না — ব্যস্ত সময়ে ধীর হতে পারে বা সীমা শেষ হতে পারে।',
                  )
                : tr(
                    'My API key: uses your saved OpenRouter key from Settings.',
                    'আমার API কী: সেটিংসে সংরক্ষিত আপনার OpenRouter কী ব্যবহার করে।',
                  )}{' '}
              <span aria-hidden="true">·</span> {t('chat.privacyNote')}
            </p>
            {!uid && (
              <p className="mb-1.5 rounded-xl border border-glow-400/25 bg-glow-500/10 px-3 py-2 text-[11px] leading-relaxed text-mist-300">
                {tr(
                  'Guest chat: Keyless AI and the Offline CBT Guide work without an account. This conversation stays in this session only and is not saved — sign in to keep chat history across devices.',
                  'অতিথি চ্যাট: Keyless AI এবং Offline CBT Guide অ্যাকাউন্ট ছাড়াই কাজ করে। এই কথোপকথন শুধু এই সেশনে থাকে, সংরক্ষিত হয় না — সব ডিভাইসে চ্যাটের ইতিহাস রাখতে সাইন ইন করুন।',
                )}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="inline-flex rounded-2xl border border-night-700 bg-night-950/60 p-0.5"
                role="group"
                aria-label={tr('Choose AI provider', 'AI প্রোভাইডার বেছে নিন')}
              >
                <button
                  type="button"
                  onClick={() => chooseProvider('keyless')}
                  aria-pressed={provider === 'keyless'}
                  className={`min-h-11 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
                    provider === 'keyless'
                      ? 'bg-glow-400 text-on-accent shadow-sm'
                      : 'text-mist-500 hover:text-mist-100'
                  }`}
                >
                  Keyless AI
                </button>
                <button
                  type="button"
                  onClick={() => chooseProvider('own-key')}
                  aria-pressed={provider === 'own-key'}
                  className={`min-h-11 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
                    provider === 'own-key'
                      ? 'bg-glow-400 text-on-accent shadow-sm'
                      : 'text-mist-500 hover:text-mist-100'
                  }`}
                >
                  {tr('My API key', 'আমার API কী')}
                </button>
              </div>

              {provider === 'keyless' ? (
                // The pill row below is the one model selector; this corner
                // only keeps the Info toggle (no duplicate dropdown).
                <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowModelInfo((v) => !v)}
                    aria-expanded={showModelInfo}
                    className="inline-flex min-h-11 items-center rounded-xl border border-night-700 px-3 text-xs font-medium text-mist-500 hover:text-mist-100"
                  >
                    {tr('Info', 'তথ্য')}
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs">
                  <span className="truncate max-w-[12rem] rounded-full border border-glow-400/30 bg-glow-500/10 px-2.5 py-1 text-glow-300">
                    {ownModel}
                  </span>
                  <button
                    type="button"
                    onClick={onSettings}
                    className="min-h-9 rounded-xl border border-night-700 px-2.5 font-medium text-mist-300 hover:text-mist-50"
                  >
                    {tr('Settings', 'সেটিংস')}
                  </button>
                </div>
              )}
            </div>

            {/* Keyless model pills: the single model selector, 1-tap on
                phone & desktop, native buttons so keyboard/a11y work. */}
            {provider === 'keyless' && (
              <div
                className="mt-1.5 flex gap-1.5 overflow-x-auto pb-0.5"
                role="group"
                aria-label={tr(
                  'Choose keyless AI model',
                  'Keyless AI মডেল বেছে নিন',
                )}
              >
                {allKeylessModels.map((m) => {
                  const selected = m.id === activeKeyless.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => chooseKeylessModel(m.id)}
                      aria-pressed={selected}
                      className={`inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-glow-400/60 bg-glow-500/20 text-glow-300'
                          : 'border-night-700/70 bg-night-950/40 text-mist-500 hover:text-mist-100'
                      }`}
                    >
                      {selected && <IconCheck className="h-3 w-3" />}
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {showModelInfo && provider === 'keyless' && (
              <p className="mt-2 rounded-xl border border-night-700/60 bg-night-950/60 px-3 py-2 text-[11px] leading-relaxed text-mist-500">
                {tr(
                  `Active: ${activeKeyless.label} (${activeKeyless.badge}) — ${activeKeyless.note}. If a free model is busy, the chat automatically tries the other keyless models, then the Offline CBT Guide — no need to resend.`,
                  `সক্রিয়: ${activeKeyless.label} (${activeKeyless.badgeBn ?? activeKeyless.badge}) — ${activeKeyless.noteBn ?? activeKeyless.note}। কোনো ফ্রি মডেল ব্যস্ত থাকলে চ্যাট নিজে থেকেই অন্য Keyless মডেলগুলো, তারপর Offline CBT Guide চেষ্টা করবে — আবার পাঠাতে হবে না।`,
                )}
              </p>
            )}
          </div>

          {/* Own-key missing notice */}
          {provider === 'own-key' && !hasKey && (
            <div className="mx-3 mt-3 flex items-center gap-3 rounded-2xl border border-glow-400/25 bg-glow-500/10 p-3 sm:mx-4">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-glow-500/20 text-glow-300">
                <IconKey className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-mist-50">
                  {tr(
                    'Add an OpenRouter key in Settings to use your own key',
                    'নিজের কী ব্যবহার করতে সেটিংসে OpenRouter কী যোগ করুন',
                  )}
                </p>
                <p className="text-[11px] text-mist-500">
                  {tr(
                    'Or tap Keyless AI above to chat immediately without a key.',
                    'অথবা কী ছাড়াই সঙ্গে সঙ্গে চ্যাট করতে উপরে Keyless AI চাপুন।',
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={onSettings}
                className="shrink-0 rounded-xl bg-glow-400 px-3 py-2 text-xs font-semibold text-on-accent hover:bg-glow-300"
              >
                {tr('Settings', 'সেটিংস')}
              </button>
            </div>
          )}

          {(messagesError || settingsError) && (
            <p className="mx-3 mt-3 rounded-2xl border border-rosesoft-300/25 bg-rosesoft-300/10 px-3.5 py-2 text-xs text-rosesoft-300 sm:mx-4">
              {messagesError
                ? tr(
                    `Could not load your chat history: ${messagesError}`,
                    `আপনার চ্যাটের ইতিহাস লোড করা যায়নি: ${messagesError}`,
                  )
                : tr(
                    `Could not sync chat settings: ${settingsError}`,
                    `চ্যাটের সেটিংস সিঙ্ক করা যায়নি: ${settingsError}`,
                  )}
            </p>
          )}

          {/* Scrollable Message Transcript (only this container scrolls) */}
          <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={transcriptRef}
            onScroll={handleTranscriptScroll}
            onWheel={cancelProgrammaticScrollGuard}
            onTouchMove={cancelProgrammaticScrollGuard}
            onPointerDown={cancelProgrammaticScrollGuard}
            data-testid="chat-transcript"
            role="region"
            aria-label={t('chat.conversation')}
            tabIndex={0}
            className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-3 py-3 focus-visible:-outline-offset-2! sm:px-6"
          >
            {sortedMessages.length === 0 && !loading && (
              <div className="py-2 text-center">
                <EmptyState
                  icon={<IconChat className="h-5 w-5" />}
                    title={tr(
                      'How are you feeling right now?',
                      'এখন আপনি কেমন অনুভব করছেন?',
                    )}
                  body={tr(
                    "Whether it's a panic wave, anxious thoughts, or a heavy low-energy day, take one slow step here.",
                    'প্যানিকের ঢেউ, উদ্বেগের ভাবনা, বা ভারী কম-শক্তির দিন — যাই হোক, এখানে একটি ধীর পদক্ষেপ নিন।',
                  )}
                />
                {canSend && (
                  <div className="mx-auto mt-2 max-w-lg space-y-3 text-left">
                    {STARTER_GROUPS.map((grp) => (
                      <div key={grp.group[0]}>
                        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-mist-600">
                          {tr(grp.group[0], grp.group[1])}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {grp.items.map((s) => (
                            <button
                              key={s[0]}
                              type="button"
                              onClick={() => applyStarter(tr(s[0], s[1]))}
                              className="min-h-11 rounded-full border border-glow-400/25 bg-glow-500/10 px-3.5 text-xs font-medium text-glow-300 hover:bg-glow-500/20"
                            >
                              {tr(s[0], s[1])}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {loading && sortedMessages.length === 0 && (
                <div
                  role="status"
                  aria-label={tr(
                    'Loading your conversation',
                    'আপনার কথোপকথন লোড হচ্ছে',
                  )}
                  className="space-y-3 py-4"
                >
                <SkeletonCard lines={2} />
                <SkeletonCard lines={3} />
              </div>
            )}

            {sortedMessages.map((m, msgIndex) => {
              const isSpeakingThis = speakingId === m.id;
              const isLastAssistant =
                  m.role === 'assistant' &&
                  msgIndex === sortedMessages.length - 1;
              const lastUserText = [...sortedMessages]
                .slice(0, msgIndex)
                .reverse()
                .find((x) => x.role === 'user')?.content;
              return (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[92%] sm:max-w-[85%] lg:max-w-[72%] 2xl:max-w-[62%] rounded-3xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line wrap-anywhere ${
                      m.role === 'user'
                        ? 'rounded-br-lg border border-glow-400/30 bg-glow-500/15 text-mist-50'
                        : 'rounded-bl-lg border border-night-700/60 bg-night-900/70 text-mist-100'
                    }`}
                  >
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-mist-500">
                      {m.role === 'user'
                        ? tr('You', 'আপনি')
                          : replySourceHeader(m, tr)}
                    </p>
                    {/* Trim so leading blank lines from a model reply do
                        not leave an empty gap at the top of the bubble. */}
                    {m.content.trim()}
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      {m.role === 'assistant' ? (
                        <div className="flex items-center gap-3">
                          {speechSupported && (
                            <button
                              type="button"
                              onClick={() =>
                                  isSpeakingThis
                                    ? stopSpeaking()
                                    : speak(m.content, m.id)
                              }
                                className="inline-flex min-h-9 items-center gap-1 px-1 text-xs font-medium text-glow-300 hover:text-glow-400"
                              aria-label={
                                isSpeakingThis
                                  ? tr('Stop spoken reply', 'বলা উত্তর থামান')
                                    : tr(
                                        'Listen to this reply',
                                        'এই উত্তরটি শুনুন',
                                      )
                              }
                            >
                              <IconSpeaker className="h-3.5 w-3.5" />
                                {isSpeakingThis
                                  ? tr('Stop', 'থামান')
                                  : tr('Listen', 'শুনুন')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => copyMessage(m.id, m.content)}
                              className="inline-flex min-h-9 items-center px-1 text-xs font-medium text-mist-500 hover:text-mist-100"
                          >
                              {copiedId === m.id
                                ? tr('Copied', 'কপি হয়েছে')
                                : tr('Copy', 'কপি করুন')}
                          </button>
                          {isLastAssistant && lastUserText && (
                            <button
                              type="button"
                              disabled={sending}
                              onClick={() =>
                                  void sendWithOverride(
                                    lastUserText,
                                    undefined,
                                    {
                                  skipUserRecord: true,
                                    },
                                  )
                              }
                                className="inline-flex min-h-9 items-center px-1 text-xs font-medium text-mist-500 hover:text-mist-100 disabled:opacity-50"
                            >
                              {tr('Regenerate', 'আবার তৈরি করুন')}
                            </button>
                          )}
                        </div>
                      ) : (
                        <span />
                      )}
                      <div
                        className={`flex items-center gap-1 text-[10px] uppercase tracking-wide ${
                            m.role === 'user'
                              ? 'text-glow-300/70'
                              : 'text-mist-600'
                        }`}
                      >
                          <span>
                            {formatDateTime(m.timestamp ?? m.createdAt)}
                          </span>
                          {m.role === 'user' ? (
                            <IconSent className="h-3 w-3 opacity-70" />
                          ) : null}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {sending && pendingUserText && (
                <div
                  className="flex justify-end"
                  data-testid="pending-user-message"
                >
                <div className="max-w-[92%] sm:max-w-[85%] lg:max-w-[72%] 2xl:max-w-[62%] whitespace-pre-wrap rounded-3xl rounded-br-lg bg-glow-400/90 px-4 py-3 text-sm text-on-accent opacity-80">
                  {pendingUserText}
                </div>
              </div>
            )}

            {sending && streamedText && !replySaved && (
                <div
                  className="flex justify-start"
                  data-testid="streaming-reply"
                >
                <div className="max-w-[92%] sm:max-w-[85%] lg:max-w-[72%] 2xl:max-w-[62%] rounded-3xl rounded-bl-lg border border-night-700/60 bg-night-900/70 px-4 py-3 text-sm leading-relaxed whitespace-pre-line wrap-anywhere text-mist-100">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-mist-500">
                      {attemptModel?.label ??
                        (provider === 'own-key'
                          ? ownModel
                          : tr('Reflection companion', 'ভাবনার সঙ্গী'))}
                  </p>
                  {streamedText.trim()}
                </div>
              </div>
            )}

            {sending && !streamedText && (
              <div className="flex justify-start">
                  <div className="flex items-center gap-2.5 rounded-3xl rounded-bl-lg border border-night-700/60 bg-night-900/70 px-4 py-3 text-sm text-mist-500">
                  <TypingIndicator />
                    <span role="status" className="text-xs">
                      {provider === 'keyless' &&
                      activeKeyless.backend === 'local'
                        ? tr(
                            'Offline CBT Guide is preparing a reply on this device…',
                            'Offline CBT Guide এই ডিভাইসেই উত্তর তৈরি করছে…',
                          )
                        : tr(
                            `Thinking with ${
                              provider === 'keyless'
                                ? (attemptModel?.label ?? activeKeyless.label)
                                : ownModel
                            }…`,
                            `${
                              provider === 'keyless'
                                ? (attemptModel?.label ?? activeKeyless.label)
                                : ownModel
                            } দিয়ে ভাবছি…`,
                    )}
                  </span>
                </div>
              </div>
            )}

            {unsavedReply && !sending && (
              <>
                {!unsavedReply.userSaved && !unsavedReply.skipUserRecord && (
                    <div
                      className="flex justify-end"
                      data-testid="unsaved-user-message"
                    >
                    <div className="max-w-[92%] sm:max-w-[85%] lg:max-w-[72%] 2xl:max-w-[62%] whitespace-pre-wrap rounded-3xl rounded-br-lg border border-glow-400/30 bg-glow-500/15 px-4 py-3 text-sm text-mist-50">
                      {unsavedReply.userText}
                    </div>
                  </div>
                )}
                  <div
                    className="flex justify-start"
                    data-testid="unsaved-reply"
                  >
                  <div className="max-w-[92%] sm:max-w-[85%] lg:max-w-[72%] 2xl:max-w-[62%] rounded-3xl rounded-bl-lg border border-night-700/60 bg-night-900/70 px-4 py-3 text-sm leading-relaxed whitespace-pre-line wrap-anywhere text-mist-100">
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-mist-500">
                        {replySourceHeader(unsavedReply, tr)}
                    </p>
                    {unsavedReply.reply.trim()}
                  </div>
                </div>
                <div
                  role="alert"
                  className="rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 px-3.5 py-2.5 text-xs text-rosesoft-300"
                >
                  <p className="font-semibold">{t('chat.unsavedTitle')}</p>
                    <p className="mt-0.5 leading-relaxed">
                      {t('chat.unsavedBody')}
                    </p>
                  <button
                    type="button"
                    disabled={savingUnsaved}
                    onClick={() => void retrySaveUnsaved()}
                    className="mt-2 rounded-xl border border-glow-400/40 bg-glow-500/15 px-3 py-1.5 font-semibold text-glow-300 disabled:opacity-50"
                  >
                      {savingUnsaved
                        ? t('chat.savingReply')
                        : t('chat.retrySave')}
                  </button>
                </div>
              </>
            )}

              {sending &&
                slowReply &&
                !(streamedText && provider === 'own-key') && (
              <div className="flex justify-start">
                <div className="max-w-[92%] sm:max-w-[85%] lg:max-w-[72%] 2xl:max-w-[62%]">
                  <SlowReplyNotice
                    writing={Boolean(streamedText)}
                    {...(provider === 'keyless'
                      ? {
                          onRetry:
                            nextFallbackModel.backend !== 'local'
                              ? () => retrySlowReply(nextFallbackModel.id)
                              : undefined,
                          retryLabel: tr(
                            `Retry with ${nextFallbackModel.label}`,
                            `${nextFallbackModel.label} দিয়ে আবার চেষ্টা করুন`,
                          ),
                              onOffline: () =>
                                retrySlowReply('local:cbt-coach'),
                        }
                      : {})}
                  />
                </div>
              </div>
            )}
          </div>
          <div aria-live="polite" aria-atomic="true" className="sr-only">
            {liveReply}
          </div>
          {showNewMessagePill && (
            <button
              type="button"
              onClick={jumpToLatest}
              data-testid="new-message-pill"
              className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-glow-400/50 bg-night-900/95 px-4 py-2 text-xs font-semibold text-glow-300 shadow-lg hover:bg-night-800"
            >
              {tr('New message ↓', 'নতুন বার্তা ↓')}
            </button>
          )}
          </div>

          {/* Mobile Quick Prompts Drawer (when toggled) */}
          {showPrompts && (
            <div className="border-t border-night-700/70 bg-night-950/80 px-3 py-2.5 lg:hidden">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
                  {t('chat.quickPrompts')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowPrompts(false)}
                  className="text-xs text-glow-300"
                >
                  {tr('Close', 'বন্ধ করুন')}
                </button>
              </div>
              <div
                role="region"
                aria-label={t('chat.quickPrompts')}
                tabIndex={0}
                className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto"
              >
                {STARTER_GROUPS.flatMap((g) => g.items).map((s) => (
                  <button
                    key={s[0]}
                    type="button"
                    onClick={() => applyStarter(tr(s[0], s[1]))}
                    className="min-h-11 rounded-full border border-glow-400/25 bg-glow-500/10 px-3.5 text-xs text-glow-300"
                  >
                    {tr(s[0], s[1])}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Calm auto-route status (model switched / offline guide used) */}
          {routeNotice && (
            <p
              role="status"
              data-testid="auto-route-notice"
              className="mx-3 mb-2 rounded-2xl border border-night-700/70 bg-night-900/80 px-3.5 py-2.5 text-xs leading-relaxed text-mist-300 sm:mx-4"
            >
              {routeNotice}
            </p>
          )}

          {/* Error Banner with 1-Tap Recovery (own-key / validation only;
              keyless model failures auto-route instead of landing here) */}
          {error && (
            <div
              role="alert"
              className="mx-3 mb-2 rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 px-3.5 py-2.5 text-xs text-rosesoft-300 sm:mx-4"
            >
              <p className="leading-relaxed">{error}</p>
              {provider === 'own-key' && failedDraft && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void sendWithOverride(failedDraft)}
                    className="rounded-xl border border-glow-400/40 bg-glow-500/15 px-3 py-1.5 font-semibold text-glow-300"
                  >
                    {tr('Retry', 'আবার চেষ্টা করুন')}
                  </button>
                </div>
              )}
            </div>
          )}

          <PanicShortcutBar
            contact={panicContact}
            crisisEmphasis={crisisEmphasis}
            onEmergency={onEmergency}
            onSettings={onSettings}
            onPanic={onPanic}
          />

          {/* Compact Composer */}
          <div className="border-t border-night-700/70 bg-night-950/75 p-2 sm:p-2.5 rounded-b-3xl">
            <div className="flex w-full min-w-0 items-end gap-2">
              <button
                type="button"
                onClick={toggleListening}
                disabled={sending || !canSend || !voiceSupported}
                aria-pressed={listening}
                aria-label={
                  listening
                    ? tr('Stop voice input', 'ভয়েস ইনপুট থামান')
                    : tr('Start voice input', 'ভয়েস ইনপুট শুরু করুন')
                }
                title={
                  voiceSupported
                    ? listening
                      ? tr('Stop voice input', 'ভয়েস ইনপুট থামান')
                      : tr('Speak instead of typing', 'টাইপের বদলে বলুন')
                    : tr(
                        'Voice input is not available in this browser',
                        'এই ব্রাউজারে ভয়েস ইনপুট পাওয়া যাচ্ছে না',
                      )
                }
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl border disabled:opacity-45 ${
                  listening
                    ? 'border-rosesoft-300/50 bg-rosesoft-300/15 text-rosesoft-300'
                    : 'border-glow-400/30 bg-glow-500/10 text-glow-300 hover:bg-glow-500/20'
                }`}
              >
                <IconMic className="h-5 w-5" />
              </button>
              <textarea
                ref={composerRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    void sendWithOverride();
                  }
                }}
                placeholder={tr(
                  "Write what's on your mind…",
                  'মনে যা আছে লিখুন…',
                )}
                enterKeyHint="send"
                // Not disabled while sending: disabling the focused
                // textarea closes the mobile keyboard and the layout
                // jump looks like the chat scrolling up. Sending itself
                // is guarded in sendWithOverride.
                disabled={!canSend}
                aria-label={tr('Chat message', 'চ্যাট বার্তা')}
                className="!w-auto min-w-0 flex-1 resize-none overflow-y-auto !rounded-2xl !py-2.5 max-h-32 text-sm"
              />
              <button
                type="button"
                onClick={() => void sendWithOverride()}
                disabled={sending || !canSend || !input.trim()}
                aria-label={
                  sending ? tr('Sending', 'পাঠানো হচ্ছে') : tr('Send', 'পাঠান')
                }
                aria-busy={sending}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-glow-400 text-on-accent hover:bg-glow-300 disabled:opacity-45"
              >
                {sending ? (
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-night-950/30 border-t-night-950" />
                ) : (
                  <IconSend className="h-5 w-5" />
                )}
              </button>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-mist-600">
              <div className="flex flex-wrap items-center gap-2">
                {speechSupported && (
                  <button
                    type="button"
                    aria-pressed={speakReplies}
                    onClick={() => {
                      if (speakReplies) stopSpeaking();
                      setSpeakReplies(!speakReplies);
                    }}
                    className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-medium ${
                      speakReplies
                        ? 'border-glow-400/50 bg-glow-500/20 text-glow-300'
                        : 'border-night-700 text-mist-500 hover:text-mist-100'
                    }`}
                  >
                    <IconSpeaker className="h-3 w-3" />
                    {speakReplies
                      ? tr('Voice replies on', 'ভয়েস উত্তর চালু')
                      : tr('Voice replies off', 'ভয়েস উত্তর বন্ধ')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPrompts((v) => !v)}
                  className="inline-flex min-h-11 items-center rounded-full border border-night-700 px-3 text-xs font-medium text-mist-500 hover:text-mist-100 lg:hidden"
                >
                  {tr('Prompts', 'প্রম্পট')}
                </button>
                {speakingId && (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    className="min-h-11 rounded-full border border-rosesoft-300/40 px-3 text-xs font-medium text-rosesoft-300"
                  >
                    {tr('Stop audio', 'অডিও থামান')}
                  </button>
                )}
              </div>
              <span className="truncate" role="status">
                {listening
                  ? tr(
                      'Listening… tap mic to stop',
                      'শুনছি… থামাতে মাইকে চাপ দিন',
                    )
                  : provider === 'keyless' && activeKeyless.backend === 'local'
                    ? tr(
                        'Offline CBT Guide · on-device, not AI',
                        'Offline CBT Guide · ডিভাইসেই, AI নয়',
                      )
                    : provider === 'keyless' && !browserOnline
                      ? tr(
                          'Offline — Offline CBT Guide will reply',
                          'অফলাইন — Offline CBT Guide উত্তর দেবে',
                        )
                  : provider === 'keyless'
                        ? `Keyless AI · ${activeKeyless.label}${
                            input.length > 6000 ? ` · ${input.length}/8000` : ''
                          }`
                        : `OpenRouter · ${ownModel}`}
              </span>
            </div>
          </div>
        </div>

        {/* Desktop Side Helper Rail (Uses full desktop width effectively).
            Cards are shrink-0 and the rail itself scrolls: previously the
            prompts card was flex-1 inside this column, so on shorter
            viewports its content was squeezed/clipped at the bottom instead
            of the rail scrolling to reveal it. */}
        {showRail && (
        <aside
          aria-label={t('chat.supportPanel')}
          tabIndex={0}
          className="hidden min-h-0 min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain pb-1 pr-1 lg:flex"
        >
          <Card className="shrink-0 !p-4">
            <h2 className="mb-1.5 font-display text-base text-mist-50">
              {tr('Quick support', 'দ্রুত সহায়তা')}
            </h2>
            <p className="mb-3 text-xs leading-relaxed text-mist-500">
              {tr(
                'If reading or typing feels hard right now, switch straight to calming actions.',
                'এখন পড়া বা টাইপ করা কঠিন লাগলে সরাসরি শান্ত করার কাজে যান।',
              )}
            </p>
            <div className="space-y-2">
              {onPanic && (
                <button
                  type="button"
                  onClick={onPanic}
                  className="flex w-full items-center gap-2.5 rounded-2xl border border-glow-400/30 bg-glow-500/15 px-3 py-2.5 text-left text-xs font-semibold text-glow-300 hover:bg-glow-500/25"
                >
                  <IconGround className="h-4 w-4 shrink-0" />
                  {tr('Open Calm Space & Games', 'শান্ত জায়গা ও গেম খুলুন')}
                </button>
              )}
              {onEmergency && (
                <button
                  type="button"
                  onClick={onEmergency}
                  className="flex w-full items-center gap-2.5 rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 px-3 py-2.5 text-left text-xs font-semibold text-rosesoft-300 hover:bg-rosesoft-300/20"
                >
                  <IconHeart className="h-4 w-4 shrink-0" />
                    {tr(
                      'Message Relative / Friend',
                      'আত্মীয় / বন্ধুকে বার্তা পাঠান',
                    )}
                </button>
              )}
            </div>
          </Card>

          <Card className="shrink-0 !p-4">
            <h2 className="mb-2 font-display text-base text-mist-50">
              {tr('Starter prompts', 'শুরুর প্রম্পট')}
            </h2>
            <div className="space-y-3">
              {STARTER_GROUPS.map((grp) => (
                <div key={grp.group[0]}>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-mist-600">
                    {tr(grp.group[0], grp.group[1])}
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {grp.items.map((s) => (
                      <button
                        key={s[0]}
                        type="button"
                        onClick={() => applyStarter(tr(s[0], s[1]))}
                        className="min-h-11 rounded-xl border border-night-700/70 bg-night-950/40 px-3 py-2 text-left text-xs leading-relaxed text-mist-300 hover:border-glow-400/40 hover:text-mist-50"
                      >
                        {tr(s[0], s[1])}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <SafetyNote compact />
          </Card>
        </aside>
        )}
      </div>
    </Screen>
  );
}
