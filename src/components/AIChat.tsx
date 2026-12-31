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
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import {
  getStoredKey,
  getStoredModel,
  useSyncedSettings,
} from '../hooks/useSyncedSettings';
import { addItem, clearUserCollection } from '../lib/db';
import {
  fetchOlderChatPage,
  mergeChatHistory,
  type PagedChatMessage,
} from '../lib/chatHistoryPaging';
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
  CHAT_PROMPT_VERSION,
  buildChatHistory,
  buildKeylessChatRequest,
  buildChatRequest,
  getReplyLimits,
  isCrisisMessage,
  isPhysicalSymptomMessage,
  finalizeChatReply,
  replyLanguagePrompt,
  safetyErrorGuidance,
  guardStreamedReply,
  safetyStreamingPlaceholder,
  BASE_SYSTEM_PROMPT as SYSTEM_PROMPT,
} from '../lib/chatRequest';
import { faithPromptSuffix } from '../lib/faithChoice';
import {
  buildExtractiveChatSummary,
  clearChatMemory,
  readChatMemoryOverride,
  writeChatMemoryOverride,
} from '../lib/chatMemory';
import { useIslamicComfort } from '../context/IslamicComfortContext';
import { asksForScripture, mentionsFaith } from '../lib/offlineGuideText';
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
import { isConsentGranted } from '../lib/consent';
import {
  crisisReplyScrollTop,
  decideScrollAction,
  nextStickToBottom,
  prefersReducedMotion,
  PROGRAMMATIC_SCROLL_GUARD_MS,
  scrollBehavior,
  scrollContainerToBottom,
} from '../lib/chatScroll';
import {
  MAX_RENDERED_MESSAGES,
  anchoredScrollTop,
  buildOffsets,
  estimateMessageHeight,
  tailWindow,
  windowForScroll,
  type MessageWindow,
} from '../lib/chatVirtualization';
import { pickVoice, speakInSentences } from '../lib/speech';
import {
  VOICE_AUTOSEND_STORAGE_KEY,
  VOICE_LANG_STORAGE_KEY,
  initialVoiceConversationState,
  parseVoiceLangOverride,
  resolveRecognitionLang,
  voiceConversationReducer,
  type VoiceConversationEvent,
  type VoiceConversationState,
  type VoiceLangOverride,
} from '../lib/voiceConversation';
import {
  CHAT_SEND_RULE,
  RateLimitError,
  checkRateLimit,
} from '../lib/rateLimit';
import { useLanguage } from '../i18n/LanguageContext';
import { copySensitiveText } from '../lib/sensitiveClipboard';
import {
  formatDateTime as formatAppDateTime,
  formatNumber,
} from '../i18n/format';
import type { Language } from '../i18n/LanguageContext';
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
  IconClose,
  IconGround,
  IconHeart,
  IconInfo,
  IconKey,
  IconMessage,
  IconMic,
  IconPanelLeft,
  IconPhone,
  IconSend,
  IconSent,
  IconSpark,
  IconSpeaker,
  IconTrash,
} from './icons';
import { Call999Pill, KaanPeteRoiPill } from './CrisisPills';

/**
 * Signed-in history live-window cap (#518): only the most recent
 * this many messages are subscribed live. Older history loads page
 * by page on demand with a cursor (#520); when exactly this many
 * load, the transcript offers that instead of silently truncating.
 */
export const CHAT_HISTORY_LIMIT = 300;

function formatDateTime(ts: number, language: Language): string {
  return formatAppDateTime(ts, language, {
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
      className="rounded-2xl border border-night-700/70 bg-night-900/80 px-3.5 py-2.5 text-[13px] text-mist-300"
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
  sidebarExpanded = false,
}: {
  contact: TrustedContact | null;
  /** The latest message looks like a crisis: make the bar stand out. */
  crisisEmphasis?: boolean;
  onEmergency?: () => void;
  onSettings: () => void;
  onPanic?: () => void;
  /** True when the desktop expanded sidebar already renders a direct tel:999 link. */
  sidebarExpanded?: boolean;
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
    'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full border px-2 text-[13px] font-semibold sm:px-2.5';

  return (
    <div
      data-testid="panic-shortcut-bar"
      className={`border-t px-1.5 py-0.5 sm:px-3 sm:py-1.5 ${
        crisisEmphasis
          ? 'border-rosesoft-300/50 bg-rosesoft-300/10'
          : 'border-night-700/70 bg-night-950/60'
      }`}
    >
      <div className="mx-auto w-full max-w-[56rem]">
        {crisisEmphasis && (
          /* Phone: heading is sr-only — the 999/Kaan pills below
             say it, and the transcript keeps >=65% of the viewport
             (505px/800px visible heading -> ~525px). The
             not-a-therapist line above stays visible. */
          <p className="mb-1 text-[12px] font-semibold leading-snug text-rosesoft-300 max-sm:sr-only">
            {tr(
              "You don't have to face this alone — reach a person now:",
              // Shorter BN so it stays one line at 360px and the
              // transcript keeps the height the Kaan pill needs.
              'একা সামলাতে হবে না — এখনই কারো কাছে পৌঁছান:',
            )}
          </p>
        )}
        <div
          role="group"
          aria-label={tr('Panic shortcuts', 'প্যানিকের দ্রুত সহায়তা')}
          className="flex flex-nowrap gap-1"
        >
          {/* Hidden at lg+ only when the expanded sidebar already displays
              tel:999, so exactly one visible 999 link remains (same pattern
              as CalmSetup). Mobile and collapsed-sidebar keep this pill. */}
          <span className={sidebarExpanded ? 'shrink-0 lg:hidden' : 'shrink-0'}>
            <Call999Pill />
          </span>
          {contact && tel ? (
            <>
              <a
                href={`tel:${tel}`}
                aria-label={tr(`Call ${firstName}`, `${firstName}-কে কল করুন`)}
                className={`${chip} min-w-0 flex-1 basis-0 border-glow-400/40 bg-glow-500/15 text-glow-300 hover:bg-glow-500/25`}
              >
                <IconPhone className="h-4 w-4 shrink-0" />
                <span className="min-w-0 truncate">
                  {tr(`Call ${firstName}`, `${firstName}-কে কল`)}
                </span>
              </a>
              <a
                href={`sms:${tel}?body=${messageBody}`}
                aria-label={tr(
                  `Message ${firstName}`,
                  `${firstName}-কে মেসেজ করুন`,
                )}
                title={tr(`Message ${firstName}`, `${firstName}-কে মেসেজ করুন`)}
                className={`${chip} border-night-600 bg-night-900 px-0 text-mist-100 hover:bg-night-800 sm:px-3`}
              >
                <IconMessage className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">
                  {tr(`Message ${firstName}`, `${firstName}-কে মেসেজ`)}
                </span>
              </a>
            </>
          ) : (
            <button
              type="button"
              onClick={onEmergency ?? onSettings}
              aria-label={
                onEmergency
                  ? tr('Reach out to someone', 'যোগাযোগ করুন — কারো সঙ্গে')
                  : tr('Add contact — emergency contact', 'যোগাযোগ যোগ করুন — জরুরি যোগাযোগ')
              }
              className={`${chip} min-w-0 flex-1 basis-0 border-glow-400/40 bg-glow-500/15 text-glow-300 hover:bg-glow-500/25`}
            >
              <IconHeart className="h-4 w-4 shrink-0" />
              {/* Short label on narrow phones so the crisis row fits
                  at 360px in EN and BN without truncating a primary
                  action ("Reach someo…"); full label in aria-label. */}
              <span className="min-w-0 truncate whitespace-nowrap sm:hidden">
                {onEmergency
                  ? tr('Reach out', 'যোগাযোগ করুন')
                  : tr('Add contact', 'যোগাযোগ যোগ করুন')}
              </span>
              <span className="hidden min-w-0 truncate sm:inline">
                {onEmergency
                  ? tr('Reach out to someone', 'যোগাযোগ করুন — কারো সঙ্গে')
                  : tr('Add contact — emergency contact', 'যোগাযোগ যোগ করুন — জরুরি যোগাযোগ')}
              </span>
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
            aria-label={tr('Breathe & ground', 'শ্বাস ও গ্রাউন্ডিং')}
            title={tr('Breathe & ground', 'শ্বাস ও গ্রাউন্ডিং')}
            className={`${chip} shrink-0 whitespace-nowrap border-night-600 bg-night-900 text-mist-100 hover:bg-night-800`}
          >
            <IconGround className="h-4 w-4 shrink-0" />
            <span className="min-w-0 truncate whitespace-nowrap sm:hidden">
              {tr('Breathe', 'শ্বাস')}
            </span>
            <span className="hidden sm:inline">
              {tr('Breathe & ground', 'শ্বাস ও গ্রাউন্ডিং')}
            </span>
          </button>
        </div>

        {crisisEmphasis && (
          /* Kaan Pete Roi in the always-visible bar, below the 999
             row: the crisis reply text alone can scroll it out of
             the first viewport on a phone. Full-width pill so the
             name, number and real hours fit 360px in EN and BN
             without truncating; the aria-label carries the
             not-24/7 / call-charge caveat. */
          <KaanPeteRoiPill className="mt-1 w-full" />
        )}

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
            <p className="mt-2 text-[13px] leading-relaxed text-mist-300">
              {tr(
                'Drop your shoulders. Name 5 things you can see, 4 you can feel, 3 you can hear. This wave usually eases with time.',
                'কাঁধ নামিয়ে দিন। দেখতে পাওয়া 5টি, অনুভব করা 4টি, শুনতে পাওয়া 3টি জিনিসের নাম বলুন। এই ঢেউ সাধারণত সময়ের সঙ্গে কমে।',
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
                className="min-h-11 rounded-xl border border-night-600 bg-night-900 px-3.5 text-[13px] font-semibold text-mist-100"
              >
                {tr('Done', 'হয়ে গেছে')}
              </button>
              {onPanic && (
                <button
                  type="button"
                  onClick={onPanic}
                  className="min-h-11 rounded-xl border border-glow-400/40 bg-glow-500/15 px-3.5 text-[13px] font-semibold text-glow-300"
                >
                  {tr('Open Calm Space', 'শান্ত জায়গা খুলুন')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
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

/**
 * One saved message. Memoised so streamed chunks (which re-render the
 * chat screen per frame) do not re-render the whole history: props are
 * primitives or stable callbacks, and only the last assistant bubble
 * receives the regenerate handler / sending flag.
 */
const ChatMessageBubble = memo(function ChatMessageBubble({
  message,
  isSpeaking,
  copied,
  speechSupported,
  regenerateText,
  sending,
  onSpeakToggle,
  onCopy,
  onRegenerate,
}: {
  message: StoredChatMessage & { id: string };
  isSpeaking: boolean;
  copied: boolean;
  speechSupported: boolean;
  regenerateText?: string;
  sending?: boolean;
  onSpeakToggle: (message: StoredChatMessage & { id: string }) => void;
  onCopy: (id: string, text: string) => void;
  onRegenerate?: (text: string) => void;
}) {
  const { tr, language } = useLanguage();
  const m = message;
  return (
    <div
      data-message-id={m.id}
      className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
    >
      <div
        className={`max-w-[94%] sm:max-w-[82%] lg:max-w-[44rem] rounded-3xl px-4 py-3 text-base leading-[1.6] whitespace-pre-line wrap-anywhere ${
          m.role === 'user'
            ? 'rounded-br-lg border border-glow-400/30 bg-glow-500/15 text-mist-50'
            : 'rounded-bl-lg border border-night-700/60 bg-night-900/70 text-mist-100'
        }`}
      >
        <p className="mb-1 text-[13px] font-semibold uppercase tracking-[0.08em] text-mist-500">
          {m.role === 'user' ? tr('You', 'আপনি') : replySourceHeader(m, tr)}
        </p>
        {/* Trim so leading blank lines from a model reply do not leave an
            empty gap at the top of the bubble. */}
        {m.content.trim()}
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
          {m.role === 'assistant' ? (
            <div className="flex items-center gap-1">
              {speechSupported && (
                <button
                  type="button"
                  onClick={() => onSpeakToggle(m)}
                  className="inline-flex min-h-11 items-center gap-1 px-2 text-[13px] font-medium text-glow-300 hover:underline"
                  aria-label={
                    isSpeaking
                      ? tr('Stop spoken reply', 'বলা উত্তর থামান')
                      : tr('Listen to this reply', 'এই উত্তরটি শুনুন')
                  }
                >
                  <IconSpeaker className="h-4 w-4" />
                  {isSpeaking ? tr('Stop', 'থামান') : tr('Listen', 'শুনুন')}
                </button>
              )}
              <button
                type="button"
                onClick={() => onCopy(m.id, m.content)}
                className="inline-flex min-h-11 items-center px-2 text-[13px] font-medium text-mist-500 hover:text-mist-100"
              >
                {copied ? tr('Copied', 'কপি হয়েছে') : tr('Copy', 'কপি করুন')}
              </button>
              {regenerateText && onRegenerate && (
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => onRegenerate(regenerateText)}
                  className="inline-flex min-h-11 items-center px-2 text-[13px] font-medium text-mist-500 hover:text-mist-100 disabled:opacity-50"
                >
                  {tr('Regenerate', 'আবার তৈরি করুন')}
                </button>
              )}
            </div>
          ) : (
            <span />
          )}
          <div
            className={`flex items-center gap-1 text-[13px] uppercase tracking-wide ${
              m.role === 'user' ? 'text-glow-300/70' : 'text-mist-600'
            }`}
          >
            <span>{formatDateTime(m.timestamp ?? m.createdAt, language)}</span>
            {m.role === 'user' ? (
              <IconSent className="h-3.5 w-3.5 opacity-70" />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
});

export default function AIChat({
  onSettings,
  onPanic,
  onEmergency,
  onOpenCompanion,
  sidebarExpanded = false,
}: {
  onSettings: () => void;
  onPanic?: () => void;
  onEmergency?: () => void;
  /** True when the desktop expanded sidebar already renders a direct tel:999 link. */
  sidebarExpanded?: boolean;
  /**
   * Navigate to the AI companion (Joya/Joy) screen. Callback only —
   * the companion is its own lazy screen, never embedded here.
   * Absent = entry card hidden (feature flag off in App).
   */
  onOpenCompanion?: () => void;
}) {
  const { user } = useAuth();
  const { t, tr, language, roman } = useLanguage();
  const { faithChoice } = useIslamicComfort();
  const uid = user?.uid ?? null;
  const {
    items: messages,
    loading,
    error: messagesError,
  } = useCollection<StoredChatMessage>(uid, 'chatMessages', {
    limitToLast: CHAT_HISTORY_LIMIT,
  });
  const { enabled: syncedSettings, error: settingsError } =
    useSyncedSettings(uid);
  // Guest chat: keyless + Offline CBT Guide work without an account.
  // Turns live only in this session's memory (never Firestore, never
  // localStorage), so nothing sensitive persists on a shared device;
  // signing in switches to the account history and hides these.
  const [guestMessages, setGuestMessages] = useState<
    (StoredChatMessage & { id: string })[]
  >([]);
  // Older signed-in history paged in on demand (#520), scoped to the
  // account it was fetched for so a logout/account switch can never
  // show another account's messages. Guests never page: their chat
  // stays session-only. The generation counter invalidates any
  // in-flight page when history is cleared, so older messages
  // cannot resurrect after clear-chat/delete-all.
  const [olderHistory, setOlderHistory] = useState<{
    uid: string | null;
    messages: PagedChatMessage[];
    exhausted: boolean;
    loading: boolean;
    failed: boolean;
  }>({ uid: null, messages: [], exhausted: false, loading: false, failed: false });
  const pagingGenerationRef = useRef(0);
  const prependAnchorRef = useRef<{
    scrollHeight: number;
    scrollTop: number;
  } | null>(null);
  const suppressPrependScrollRef = useRef(false);
  const olderForUid =
    olderHistory.uid === uid
      ? olderHistory
      : {
          uid,
          messages: [] as PagedChatMessage[],
          exhausted: false,
          loading: false,
          failed: false,
        };
  const visibleMessages = useMemo(
    () =>
      uid ? mergeChatHistory(messages, olderForUid.messages) : guestMessages,
    // olderForUid is derived from olderHistory + uid each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, messages, guestMessages, olderHistory],
  );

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
  const inputRef = useRef('');
  inputRef.current = input;
  const [sending, setSending] = useState(false);
  // True while the in-flight send is a cloud request the user can stop
  // (#519). The on-device Offline CBT Guide answers instantly, so it
  // never shows a Stop button — there is nothing to stop.
  const [stoppable, setStoppable] = useState(false);
  // Counts requests, so a retry that replaces a slow one starts a new slow timer.
  const [attempt, setAttempt] = useState(0);
  const slowReply = useSlowReply(sending, undefined, attempt);
  // Shown immediately while a reply is pending; the saved message replaces it.
  const [pendingUserText, setPendingUserText] = useState('');
  // The reply so far while it streams in; only the finished reply is saved.
  const [streamedText, setStreamedText] = useState('');
  // Any raw token arrived, even if the guard still holds an
  // incomplete sentence back from streamedText — the slow notice
  // then says "still writing", not "still thinking".
  const [streamArrived, setStreamArrived] = useState(false);
  // Canonical safety block shown while a crisis/physical reply is
  // pending; raw streamed model text is never shown for those turns.
  const [pendingSafetyText, setPendingSafetyText] = useState('');
  const streamRafRef = useRef<number | null>(null);
  const streamPendingRef = useRef('');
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
    /** The user pressed Stop (#519): abort and keep the stopped turn. */
    stopped: boolean;
  } | null>(null);
  const supersedeRef = useRef<{ text: string; keylessId: string } | null>(null);
  const [showPrompts, setShowPrompts] = useState(false);
  const [showChatInfo, setShowChatInfo] = useState(false);
  // Conversation memory (#341): on-device extractive summary of older
  // turns, visible/editable/clearable in the info panel. An edited
  // override is stored scoped to the account (guest: session only).
  const memoryScope = uid ?? 'guest';
  const storedMemoryOverride = useMemo(
    () => readChatMemoryOverride(memoryScope),
    [memoryScope],
  );
  const [localMemoryOverride, setLocalMemoryOverride] = useState<{
    scope: string;
    value: string | null;
  } | null>(null);
  const memoryOverride =
    localMemoryOverride?.scope === memoryScope
      ? localMemoryOverride.value
      : storedMemoryOverride;
  const setMemoryOverride = (value: string | null) =>
    setLocalMemoryOverride({ scope: memoryScope, value });
  const [memoryDraftState, setMemoryDraftState] = useState<{
    key: string;
    value: string;
  } | null>(null);
  const infoButtonRef = useRef<HTMLButtonElement>(null);
  const [showRail, setShowRail] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyNotice, setCopyNotice] = useState('');
  const [memoryNotice, setMemoryNotice] = useState('');
  // Virtualized transcript (#335): at most MAX_RENDERED_MESSAGES bubbles
  // are in the DOM however long the history is; spacers sized from
  // measured/estimated heights stand in for the rest. Full history
  // still feeds the model context. `null` = pinned to the tail window.
  const [scrollWindow, setScrollWindow] = useState<
    (MessageWindow & { anchorId?: string }) | null
  >(
    null,
  );
  const [measuredHeights, setMeasuredHeights] = useState(
    () => new Map<string, number>(),
  );

  // Voice conversation (#344): one explicit turn-taking state machine
  // (idle/listening/thinking/speaking) instead of separate booleans,
  // so recognition and spoken replies can never overlap.
  const [voiceState, setVoiceState] = useState<VoiceConversationState>(
    initialVoiceConversationState,
  );
  const voiceStateRef = useRef(voiceState);
  const transitionVoice = useCallback(
    (event: VoiceConversationEvent): VoiceConversationState => {
      const next = voiceConversationReducer(voiceStateRef.current, event);
      voiceStateRef.current = next;
      setVoiceState(next);
      return next;
    },
    [],
  );
  const listening = voiceState.phase === 'listening';
  const speakingId = voiceState.speakingId;
  const [speakReplies, setSpeakReplies] = useState(false);
  // Recognition-language override + auto-send choice, device-local.
  // Default: follow app language, review transcript before sending.
  const [voiceLangOverride, setVoiceLangOverride] =
    useState<VoiceLangOverride>(() =>
      parseVoiceLangOverride(
        typeof localStorage === 'undefined'
          ? null
          : localStorage.getItem(VOICE_LANG_STORAGE_KEY),
      ),
    );
  const [voiceAutoSend, setVoiceAutoSend] = useState(
    () =>
      typeof localStorage !== 'undefined' &&
      localStorage.getItem(VOICE_AUTOSEND_STORAGE_KEY) === '1',
  );
  const voiceAutoSendRef = useRef(voiceAutoSend);
  voiceAutoSendRef.current = voiceAutoSend;
  const [voiceNotice, setVoiceNotice] = useState('');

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
  const voiceFinalSentRef = useRef(false);
  const recognitionActiveRef = useRef(false);
  const recognitionTimerRef = useRef<number | null>(null);
  const speakingTimerRef = useRef<number | null>(null);
  const startListeningRef = useRef<() => void>(() => undefined);
  const sendVoiceTextRef = useRef<(text: string) => void>(() => undefined);

  const [voiceSupported] = useState(
    () => typeof window !== 'undefined' && getSpeechRecognitionCtor() !== null,
  );
  const [speechSupported] = useState(
    () => typeof window !== 'undefined' && 'speechSynthesis' in window,
  );

  // Conversation loop only on explicit opt-in: auto-send on AND voice
  // replies on. Otherwise a spoken reply ends back at idle.
  useEffect(() => {
    transitionVoice({
      type: 'SET_LOOP',
      loop: voiceAutoSend && speakReplies,
    });
  }, [voiceAutoSend, speakReplies, transitionVoice]);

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

  // The 8000-character limit rejects only Keyless cloud sends (see
  // sendWithOverride), so the composer counter and over-limit warning
  // show only there: own-key and the on-device Offline CBT Guide have
  // no such limit and must not be told they do. The warning appears
  // before Send is tapped; the draft is never cleared or truncated.
  const keylessLimitApplies =
    provider === 'keyless' && activeKeyless.backend !== 'local';
  const overKeylessLimit =
    keylessLimitApplies && input.trim().length > 8000;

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

  const autoMemorySummary = useMemo(
    () =>
      buildExtractiveChatSummary(
        sortedMessages.map((m) => ({
          role:
            m.role === 'assistant'
              ? ('assistant' as const)
              : ('user' as const),
          content: m.content,
        })),
      ),
    [sortedMessages],
  );
  const memorySummary = memoryOverride ?? autoMemorySummary;
  const memoryDraftKey = `${memoryScope}:${memorySummary}`;
  const memoryDraft =
    memoryDraftState?.key === memoryDraftKey
      ? memoryDraftState.value
      : memorySummary;
  const setMemoryDraft = (value: string) =>
    setMemoryDraftState({ key: memoryDraftKey, value });

  // Virtualization geometry (#335): measured heights where a bubble
  // has rendered, content estimates elsewhere.
  const messageHeights = useMemo(
    () =>
      sortedMessages.map(
        (m) => measuredHeights.get(m.id) ?? estimateMessageHeight(m.content),
      ),
    [sortedMessages, measuredHeights],
  );
  const messageOffsets = useMemo(
    () => buildOffsets(messageHeights),
    [messageHeights],
  );
  const messageOffsetsRef = useRef(messageOffsets);
  const sortedMessagesRef = useRef(sortedMessages);
  const measuredHeightsRef = useRef(measuredHeights);
  useEffect(() => {
    messageOffsetsRef.current = messageOffsets;
    sortedMessagesRef.current = sortedMessages;
    measuredHeightsRef.current = measuredHeights;
  }, [messageOffsets, sortedMessages, measuredHeights]);

  // Measure rendered bubbles; when one above the viewport changes
  // height, anchor scrollTop by the delta so reading history (or a
  // streaming reply growing below) never makes the text jump.
  useEffect(() => {
    const el = transcriptRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const node = entry.target as HTMLElement;
        const id = node.dataset.virtualId;
        if (!id) continue;
        const height = node.offsetHeight;
        if (height <= 0) continue;
        const prev = measuredHeightsRef.current.get(id);
        if (prev !== undefined && Math.abs(prev - height) < 1) continue;
        measuredHeightsRef.current.set(id, height);
        changed = true;
        if (prev !== undefined) {
          const aboveViewport =
            node.getBoundingClientRect().bottom <
            el.getBoundingClientRect().top;
          if (aboveViewport) {
            el.scrollTop = anchoredScrollTop({
              scrollTop: el.scrollTop,
              heightDeltaAboveViewport: height - prev,
              stickToBottom: stickToBottomRef.current,
            });
          }
        }
      }
      if (changed)
        setMeasuredHeights(new Map(measuredHeightsRef.current));
    });
    el.querySelectorAll('[data-virtual-id]').forEach((node) =>
      observer.observe(node),
    );
    return () => observer.disconnect();
    // Re-observe when the rendered window changes.
  }, [scrollWindow, sortedMessages.length]);

  // Restore the reader's scroll anchor after older history is
  // prepended (#520): everything above grew by the height delta, so
  // shift scrollTop by exactly that delta before paint. The virtual
  // window is anchored by message id, so the same bubbles stay
  // rendered; this keeps them at the same viewport position.
  useLayoutEffect(() => {
    // The loading render also changes state; only consume the
    // anchor once the page itself has been applied.
    if (olderHistory.loading) return;
    const anchor = prependAnchorRef.current;
    const el = transcriptRef.current;
    if (!anchor || !el) return;
    prependAnchorRef.current = null;
    const delta = el.scrollHeight - anchor.scrollHeight;
    if (delta !== 0) el.scrollTop = anchor.scrollTop + delta;
  }, [olderHistory.messages, olderHistory.loading]);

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

    // Older history was just prepended (#520): the reader is reading
    // history, not waiting at the bottom. Never yank them down or
    // raise the new-message pill for a page they asked for; the
    // layout effect below restores their exact scroll anchor. The
    // load button is disabled while sending, so this cannot mask a
    // streaming/crisis reply arriving in the same render.
    if (suppressPrependScrollRef.current) {
      suppressPrependScrollRef.current = false;
      return;
    }

    // A tall crisis reply anchors to its TOP, not the bottom: the
    // 999 / Kaan Pete Roi lead is the first line, and bottom-
    // anchoring scrolls it off a phone screen (audit 2026-12-28).
    // The reply can also be saved before the user's own message is,
    // so the crisis text may only exist as pendingUserText here.
    const last = sortedMessages[count - 1];
    const prevUser = [...sortedMessages]
      .slice(0, -1)
      .reverse()
      .find((m) => m.role === 'user');
    const crisisText = prevUser?.content ?? pendingUserText ?? '';
    const crisisReply =
      last?.role === 'assistant' &&
      (isCrisisMessage(crisisText) || isPhysicalSymptomMessage(crisisText));
    const anchorCrisisReplyTop = (): boolean => {
      if (!crisisReply || !last) return false;
      const bubble = [...el.querySelectorAll('[data-message-id]')].find(
        (node) => (node as HTMLElement).dataset.messageId === last.id,
      ) as HTMLElement | undefined;
      const top = bubble
        ? crisisReplyScrollTop({
            bubbleTop:
              el.scrollTop +
              bubble.getBoundingClientRect().top -
              el.getBoundingClientRect().top,
            bubbleHeight: bubble.offsetHeight,
            clientHeight: el.clientHeight,
          })
        : null;
      if (top === null) return false;
      // Reader starts at the crisis lead; unstick so streaming /
      // resize re-stick does not yank them to the bottom, and offer
      // the pill as the way down.
      stickToBottomRef.current = false;
      programmaticScrollUntilRef.current =
        Date.now() + PROGRAMMATIC_SCROLL_GUARD_MS;
      el.scrollTo({ top, behavior: scrollBehavior(prefersReducedMotion()) });
      setShowNewMessagePill(true);
      return true;
    };

    if (!didInitialScrollRef.current) {
      if (count > 0) {
        didInitialScrollRef.current = true;
        // Instant on first load — unless the last reply is a tall
        // crisis reply (both messages can land in one render), whose
        // top carries the 999 lead.
        if (!anchorCrisisReplyTop()) el.scrollTop = el.scrollHeight;
      }
      return;
    }

    const lastRole = sortedMessages[count - 1]?.role;
    const ownMessage =
      Boolean(pendingUserText) || (grew && lastRole === 'user');
    if (!grew && !pendingUserText && !sending) return;
    if (!grew && !ownMessage) return; // typing indicator alone: no yank

    // Offline replies can save before the user's message does; when
    // that user message then lands after a crisis reply, do not yank
    // the reader from the reply's top (999 lead) to the bottom.
    if (
      grew &&
      lastRole === 'user' &&
      sortedMessages[count - 2]?.role === 'assistant' &&
      (isCrisisMessage(sortedMessages[count - 1]?.content ?? '') ||
        isPhysicalSymptomMessage(sortedMessages[count - 1]?.content ?? ''))
    ) {
      return;
    }

    const action = decideScrollAction({
      ownMessage,
      wasNearBottom: stickToBottomRef.current,
    });
    if (action === 'scroll') {
      // Render the tail window so the newest bubble exists to anchor to.
      setScrollWindow(null);
      if (grew && crisisReply) {
        requestAnimationFrame(() => {
          if (!anchorCrisisReplyTop()) {
            stickToBottomRef.current = true;
            setShowNewMessagePill(false);
            scrollToBottomGuarded();
          }
        });
        return;
      }
      stickToBottomRef.current = true;
      setShowNewMessagePill(false);
      // Next frame, after the new bubble has laid out.
      requestAnimationFrame(() => scrollToBottomGuarded());
    } else {
      setShowNewMessagePill(true);
    }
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
    // Move the virtual window with the reader. Keyboard scrolling the
    // focused transcript region fires the same scroll events, so
    // PageUp/Home/End keep working exactly as before.
    const next = windowForScroll({
      offsets: messageOffsetsRef.current,
      scrollTop: el.scrollTop,
      viewportHeight: el.clientHeight,
    });
    setScrollWindow((prev) => {
      // Never unmount the bubble that currently holds keyboard focus
      // (e.g. a Copy/Listen button): widen/shift the window to keep it.
      const focusedId = (
        document.activeElement?.closest?.('[data-message-id]') as
          | HTMLElement
          | null
          | undefined
      )?.dataset.messageId;
      const focusedIndex = focusedId
        ? sortedMessagesRef.current.findIndex((m) => m.id === focusedId)
        : -1;
      let { start, end } = next;
      if (focusedIndex >= 0 && (focusedIndex < start || focusedIndex >= end)) {
        if (focusedIndex < start) {
          end = Math.min(
            sortedMessagesRef.current.length,
            focusedIndex + MAX_RENDERED_MESSAGES,
          );
          start = Math.max(0, end - MAX_RENDERED_MESSAGES);
        } else {
          start = focusedIndex - MAX_RENDERED_MESSAGES + 1;
          end = focusedIndex + 1;
        }
      }
      // Pinned to the bottom → tail window follows new messages. During
      // a programmatic smooth scroll far from the bottom, let the
      // window follow scrollTop instead of showing blank spacer.
      const nearBottom =
        el.scrollHeight - el.scrollTop - el.clientHeight < 240;
      if (stickToBottomRef.current && nearBottom) return null;
      if (prev && prev.start === start && prev.end === end) return prev;
      return { start, end, anchorId: sortedMessagesRef.current[start]?.id };
    });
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
      // Clear first: an identical reply text must still re-announce.
      setLiveReply('');
      const text = lastAssistant.content.trim();
      window.requestAnimationFrame(() => setLiveReply(text));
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
    setScrollWindow(null);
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
      if (recognitionTimerRef.current !== null)
        window.clearTimeout(recognitionTimerRef.current);
      if (speakingTimerRef.current !== null)
        window.clearTimeout(speakingTimerRef.current);
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    if (speakingTimerRef.current !== null) {
      window.clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (voiceStateRef.current.phase === 'speaking')
      transitionVoice({ type: 'STOP' });
  }, [transitionVoice]);

  // Voice follows the words being read: Bangla script always reads
  // with a Bangla voice (bn-BD) — including in Roman Bangla mode,
  // whose base language is English for numbers/dates — and other text
  // with an English voice. If the device has no Bangla voice, say so
  // plainly and skip Bangla sentences instead of misreading them.
  const banglaUi = language === 'bn' || roman;
  const voiceLang = banglaUi ? 'bn-BD' : 'en-US';
  const checkVoice = useCallback((): SpeechSynthesisVoice | null => {
    const voices =
      typeof window.speechSynthesis.getVoices === 'function'
        ? window.speechSynthesis.getVoices()
        : [];
    const voice = pickVoice(voices, voiceLang);
    if (banglaUi && !voice) {
      // Refuse rather than read Bangla in the wrong voice, including
      // when the voice list has not loaded yet (empty list).
      setVoiceNotice(
        tr(
          "No Bangla voice is available on this device, so replies won't be read aloud in the wrong voice. You can still read them on screen.",
          'এই ডিভাইসে কোনো বাংলা কণ্ঠ পাওয়া যাচ্ছে না, তাই ভুল কণ্ঠে উত্তর পড়ে শোনানো হবে না। স্ক্রিনে পড়তে পারবেন।',
        ),
      );
    } else if (voice) {
      setVoiceNotice('');
    }
    return voice;
  }, [banglaUi, tr, voiceLang]);

  const speak = useCallback(
    (text: string, id: string) => {
      if (!speechSupported) return;
      const voice = checkVoice();
      const hasBanglaScript = /[\u0980-\u09FF]/.test(text);
      if (hasBanglaScript && language === 'bn' && !voice) {
        if (voiceStateRef.current.phase === 'thinking')
          transitionVoice({ type: 'STOP' });
        return;
      }
      // Overlap invariant: never speak while the mic is live, or the
      // reply would transcribe itself.
      recognitionRef.current?.abort();
      if (recognitionTimerRef.current !== null) {
        window.clearTimeout(recognitionTimerRef.current);
        recognitionTimerRef.current = null;
      }
      const speaking = transitionVoice({ type: 'REPLY_SPEAK', id });
      const generation = speaking.generation;
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        if (speakingTimerRef.current !== null) {
          window.clearTimeout(speakingTimerRef.current);
          speakingTimerRef.current = null;
        }
        const next = transitionVoice({ type: 'SPEAK_END', generation });
        // Conversation loop: reply finished, listen for the next turn.
        if (next.phase === 'listening' && !document.hidden)
          startListeningRef.current();
      };
      // One utterance per sentence, so the first is heard right away. The
      // browser plays them in order, and cancel() (stop, a new message, or
      // leaving chat) drops the rest of the queue.
      const voices =
        typeof window.speechSynthesis.getVoices === 'function'
          ? window.speechSynthesis.getVoices()
          : [];
      const queued = speakInSentences(
        window.speechSynthesis,
        (sentence) => new SpeechSynthesisUtterance(sentence),
        text,
        {
          lang: voiceLang,
          voice,
          voiceForSentence: (sentence) => {
            if (/[\u0980-\u09FF]/.test(sentence)) {
              const bnVoice = pickVoice(voices, 'bn-BD');
              // No Bangla voice: skip, never read Bangla as English.
              return bnVoice ? { lang: 'bn-BD', voice: bnVoice } : null;
            }
            // Bangla UI keeps its Bangla voice for every sentence;
            // English/Roman UI reads non-Bangla text in English.
            return language === 'bn'
              ? { lang: 'bn-BD', voice: pickVoice(voices, 'bn-BD') }
              : { lang: 'en-US', voice: pickVoice(voices, 'en-US') };
          },
          onEnd: done,
        },
      );
      if (queued === 0) {
        done();
        return;
      }
      // Watchdog: some browsers never fire end/error for an utterance;
      // never leave the machine stuck in 'speaking'.
      speakingTimerRef.current = window.setTimeout(
        () => {
          if ('speechSynthesis' in window) window.speechSynthesis.cancel();
          done();
        },
        Math.min(180_000, 15_000 + text.length * 120),
      );
    },
    [checkVoice, language, speechSupported, transitionVoice, voiceLang],
  );

  const speakToggle = useCallback(
    (message: StoredChatMessage & { id: string }) => {
      if (speakingId === message.id) stopSpeaking();
      else speak(message.content, message.id);
    },
    [speakingId, speak, stopSpeaking],
  );

  const copyMessage = useCallback(async (id: string, text: string) => {
    setCopyNotice('');
    try {
      // A reply can quote the user's own words back, so it gets the
      // same 60s clipboard auto-clear as the share/emergency copies
      // (#511); the notice says so instead of a bare "Copied".
      await copySensitiveText(text);
      setCopiedId(id);
      setError('');
      setCopyNotice(
        tr(
          'Copied — clipboard clears in 60 seconds if it still holds this text.',
          'কপি হয়েছে — ক্লিপবোর্ডে এই লেখাটিই থাকলে ৬০ সেকেন্ডে তা মুছে যাবে।',
        ),
      );
      window.setTimeout(
        () => setCopiedId((cur) => (cur === id ? null : cur)),
        1800,
      );
    } catch {
      setError(
        tr(
          'Could not copy automatically. You can select the text and copy it manually.',
          'স্বয়ংক্রিয়ভাবে কপি করা যায়নি। লেখাটি বেছে নিজে কপি করতে পারেন।',
        ),
      );
    }
  }, [tr]);

  const startListening = useCallback(() => {
    if (recognitionActiveRef.current) return;
    if (voiceStateRef.current.phase === 'thinking') return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    setError('');
    // Barge-in: tapping the mic while a reply is spoken stops TTS
    // immediately, before recognition starts.
    stopSpeaking();
    const recognition = new Ctor();
    // App language by default, user override wins; never a silent
    // fallback to the other language.
    recognition.lang = resolveRecognitionLang(
      voiceLangOverride,
      roman ? 'bn' : language,
    );
    recognition.interimResults = true;
    recognition.continuous = false;
    voiceBaseRef.current = inputRef.current.trim();
    voiceFinalSentRef.current = false;
    const started = transitionVoice({ type: 'START_LISTEN' });
    // Loop re-entry arrives already in 'listening' (SPEAK_END); its
    // generation is the turn generation either way.
    const generation = started.generation;
    const clearTimer = () => {
      if (recognitionTimerRef.current !== null) {
        window.clearTimeout(recognitionTimerRef.current);
        recognitionTimerRef.current = null;
      }
    };
    recognition.onresult = (event) => {
      let transcript = '';
      let isFinal = false;
      for (let i = 0; i < event.results.length; i += 1) {
        transcript += event.results[i][0]?.transcript ?? '';
        if (event.results[i].isFinal) isFinal = true;
      }
      const base = voiceBaseRef.current;
      const full = base
        ? `${base} ${transcript.trim()}`.trim()
        : transcript.trim();
      setInput(full);
      // Auto-send is opt-in only; default is review-before-send.
      // Crisis text takes the same send path, so full-length crisis
      // guidance (getReplyLimits) is preserved.
      if (isFinal && voiceAutoSendRef.current && !voiceFinalSentRef.current) {
        voiceFinalSentRef.current = true;
        recognition.stop();
        if (full) sendVoiceTextRef.current(full);
      }
    };
    recognition.onerror = (event) => {
      recognitionActiveRef.current = false;
      clearTimer();
      transitionVoice({ type: 'ERROR', generation });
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
      } else if (event.error === 'language-not-supported') {
        setError(
          tr(
            'Voice input in the chosen language is not available in this browser. Switch the voice language in Prompts, or keep typing — nothing was sent.',
            'এই ব্রাউজারে বেছে নেওয়া ভাষায় ভয়েস ইনপুট পাওয়া যাচ্ছে না। প্রম্পট থেকে ভয়েসের ভাষা বদলান, অথবা টাইপ করে যান — কিছুই পাঠানো হয়নি।',
          ),
        );
      } else if (event.error === 'network') {
        setError(
          tr(
            'Voice input needs a connection in this browser and stopped. Please try again when online, or keep typing.',
            'এই ব্রাউজারে ভয়েস ইনপুটের জন্য সংযোগ লাগে, তাই থেমে গেছে। অনলাইনে আবার চেষ্টা করুন, অথবা টাইপ করে যান।',
          ),
        );
      } else if (event.error === 'no-speech') {
        setError(
          tr(
            'No speech was heard. Tap the mic and try again, or keep typing.',
            'কোনো কথা শোনা যায়নি। মাইকে চাপ দিয়ে আবার চেষ্টা করুন, অথবা টাইপ করে যান।',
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
    recognition.onend = () => {
      recognitionActiveRef.current = false;
      clearTimer();
      transitionVoice({ type: 'LISTEN_END', generation });
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      recognitionActiveRef.current = true;
      // Watchdog: never sit in 'listening' forever.
      recognitionTimerRef.current = window.setTimeout(() => {
        recognition.abort();
        recognitionActiveRef.current = false;
        transitionVoice({ type: 'ERROR', generation });
      }, 30_000);
    } catch {
      recognitionActiveRef.current = false;
      transitionVoice({ type: 'ERROR', generation });
      setError(
        tr(
          'Voice input could not start. Please try again, or keep typing.',
          'ভয়েস ইনপুট শুরু করা যায়নি। আবার চেষ্টা করুন, অথবা টাইপ করে যান।',
        ),
      );
    }
  }, [inputRef, language, roman, stopSpeaking, tr, transitionVoice, voiceLangOverride]);
  startListeningRef.current = startListening;

  const toggleListening = () => {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    startListening();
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
    // Previous user turn, for short crisis follow-ups ("yes, tonight").
    const userTexts = sortedMessages
      .filter((m) => m.role === 'user')
      .map((m) => m.content);
    const previousUserText =
      opts?.skipUserRecord && userTexts[userTexts.length - 1] === text
        ? (userTexts[userTexts.length - 2] ?? null)
        : (userTexts[userTexts.length - 1] ?? null);
    const safetyPlaceholder = safetyStreamingPlaceholder(
      text,
      language,
      previousUserText,
    );
    const errorGuidance = safetyErrorGuidance(text, language, previousUserText);
    const withSafetyError = (message: string) =>
      errorGuidance ? `${message}\n\n${errorGuidance}` : message;

    if (provider === 'own-key' && !key) {
      setError(
        withSafetyError(
          tr(
            'Add your OpenRouter API key in Settings first, or switch to Keyless AI.',
            'আগে সেটিংসে আপনার OpenRouter API কী যোগ করুন, অথবা Keyless AI-তে যান।',
          ),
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
        withSafetyError(
          tr(
            'That message is too long for free Keyless AI. Shorten it, use Offline CBT Guide, or switch to your own API key.',
            'এই বার্তাটি ফ্রি Keyless AI-এর জন্য অনেক লম্বা। ছোট করুন, Offline CBT Guide ব্যবহার করুন, অথবা নিজের API কীতে যান।',
          ),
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
    // Consent withdrawal (F24): cloud AI sharing off blocks cloud
    // sends; the on-device Offline CBT Guide is never blocked.
    if (isCloudSend && !isConsentGranted('ai-sharing')) {
      setError(
        tr(
          'Cloud AI sharing is off in Settings → Privacy Center, so this was not sent. The Offline CBT Guide replies on this device, or turn AI sharing back on.',
          'সেটিংস → গোপনীয়তা কেন্দ্রে ক্লাউড AI শেয়ারিং বন্ধ আছে, তাই এটি পাঠানো হয়নি। Offline CBT Guide এই ডিভাইসেই উত্তর দেয়, অথবা AI শেয়ারিং আবার চালু করুন।',
        ),
      );
      restoreDraft();
      return;
    }
    if (isCloudSend) {
      try {
        checkRateLimit('chat_send', CHAT_SEND_RULE);
      } catch (e) {
        if (e instanceof RateLimitError) {
          setError(
            withSafetyError(
              tr(
                `${e.message} The Offline CBT Guide below replies instantly with no limit.`,
                `একটু ধীরে করুন। প্রায় ${e.retryAfterSeconds} সেকেন্ড অপেক্ষা করে আবার চেষ্টা করুন। নিচের Offline CBT Guide সঙ্গে সঙ্গে উত্তর দেয়, কোনো সীমা ছাড়াই।`,
              ),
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
    // One object per send: Stop (#519) flips `stopped` on it and aborts
    // whichever attempt controller is current; every attempt boundary
    // re-checks the flag, so stopping between auto-route models (when
    // no controller exists yet) still stops the send.
    const sendState = {
      text,
      controller: null as AbortController | null,
      stopped: false,
    };
    inflightRef.current = sendState;
    streamPendingRef.current = '';
    setStoppable(
      isCloudSend && !(typeof navigator !== 'undefined' && !navigator.onLine),
    );
    setAttempt((n) => n + 1);
    // A new message ends any reply that is still being read aloud.
    stopSpeaking();
    recognitionRef.current?.abort();
    recognitionActiveRef.current = false;
    transitionVoice({ type: 'SEND' });
    setSending(true);
    setStreamArrived(false);
    setPendingSafetyText(safetyPlaceholder);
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
          faithChoice,
        });

      if (provider === 'keyless' && chosenOption.backend === 'local') {
        reply = offlineReply();
        replySource = 'offline-guide';
      } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
        // The browser itself is offline: every cloud attempt is doomed,
        // so answer instantly on-device instead of timing out model by
        // model. This now covers own-key sends too: a crisis/panic/
        // distress message must get the deterministic safety reply,
        // never only an offline error. The notice below says plainly
        // that the reply came from the on-device guide, not AI.
        reply = offlineReply();
        replySource = 'offline-guide';
        setRouteNotice(
          tr(
            'You appear to be offline, so this reply came from the Offline CBT Guide on your device — not AI. Cloud models will be tried again when you are back online.',
            'আপনি অফলাইন আছেন বলে মনে হচ্ছে, তাই এই উত্তরটি আপনার ডিভাইসের Offline CBT Guide থেকে এসেছে — AI থেকে নয়। অনলাইনে ফিরলে ক্লাউড মডেলগুলো আবার চেষ্টা করা হবে।',
          ),
        );
      } else {
        // Same prompt suffix and token cap for every attempt, so the
        // voice-mode shortening and crisis full-guidance rules hold no
        // matter which model ends up answering. Reply language follows
        // the UI; the faith suffix is appended only when the user's own
        // message raises faith/scripture, so the stored choice is not
        // sent to a provider on ordinary turns.
        const { promptSuffix, maxTokens } = getReplyLimits(
          speakReplies,
          text,
          previousUserText,
        );
        const faithSuffix =
          mentionsFaith(text) || asksForScripture(text)
            ? faithPromptSuffix(faithChoice)
            : '';
        const systemPrompt =
          SYSTEM_PROMPT +
          replyLanguagePrompt(language) +
          faithSuffix +
          promptSuffix +
          `\n\n[prompt-version: ${CHAT_PROMPT_VERSION}]`;
        const history = buildChatHistory(
          sortedMessages,
          text,
          provider,
          systemPrompt.length,
          memorySummary,
        );
        const apiMessages: ApiMsg[] = [
          { role: 'system', content: systemPrompt },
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
          // Stopped between attempts (#519): never start another model
          // or a non-streaming retry for a send the user cancelled.
          if (sendState.stopped)
            throw new DOMException('Aborted', 'AbortError');
          const controller = new AbortController();
          sendState.controller = controller;
          setStreamedText('');
          streamPendingRef.current = '';
          setStreamArrived(false);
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
                onText: (soFar) => {
                  if (soFar) setStreamArrived(true);
                  // Crisis/physical turn: never render raw streamed
                  // model text; the canonical block is already shown.
                  if (safetyPlaceholder) return;
                  // Ordinary turns stream only guard-passed complete
                  // sentences: raw chunks could otherwise flash an
                  // invented number / diagnosis / false reassurance
                  // before the final guard cleans the reply.
                  // Coalesce per-chunk updates to one render per frame so
                  // a fast stream cannot re-render the screen per token.
                  streamPendingRef.current = guardStreamedReply(
                    soFar.slice(0, 12000),
                  );
                  if (streamRafRef.current === null) {
                    streamRafRef.current = requestAnimationFrame(() => {
                      streamRafRef.current = null;
                      setStreamedText(streamPendingRef.current);
                    });
                  }
                },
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
            if (sendState.stopped)
              throw new DOMException('Aborted', 'AbortError');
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

      // Stopped after the reply arrived but before saving (#519): keep
      // the stopped turn (below) instead of saving the full reply as
      // if Stop had never been pressed. A stop during the save itself
      // cannot unsave; that exchange is then saved exactly once.
      if (sendState.stopped && replySource !== 'offline-guide')
        throw new DOMException('Aborted', 'AbortError');

      // Deterministic safety guard, by source: model replies always
      // get the canonical 999-first block(s) prepended, whatever the
      // model returned — model text containing both numbers can no
      // longer suppress them. Offline-guide replies already carry
      // the canonical guidance in their script, so they are only
      // disclaimer-topped-up, never double-stacked.
      reply = finalizeChatReply(
        reply,
        text,
        language,
        previousUserText,
        replySource === 'offline-guide' ? 'offline-guide' : 'model',
      );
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
      if (!superseded && sendState.stopped && !receivedReply) {
        // The user stopped this reply (#519). Keep the conversation:
        // the user's message and whatever guard-passed partial text
        // arrived, honestly labelled stopped/incomplete — never as a
        // complete reply, never an error banner, and never routed to
        // another model (the abort already stopped auto-route).
        // finalizeChatReply puts the canonical 999-first safety block
        // first on a crisis/physical turn, so stopping can never
        // remove or delay it; raw streamed text was never shown or
        // kept for those turns. Guest turns stay session-only.
        setRouteNotice('');
        const partial = safetyPlaceholder
          ? ''
          : streamPendingRef.current.trim();
        const stoppedLabel = partial
          ? tr(
              '— Stopped here. This reply is incomplete.',
              '— এখানে থামানো হয়েছে। এই উত্তরটি অসম্পূর্ণ।',
            )
          : tr(
              'Reply stopped before it arrived — this reply is incomplete.',
              'উত্তর আসার আগেই থামানো হয়েছে — এই উত্তরটি অসম্পূর্ণ।',
            );
        const base =
          partial || safetyPlaceholder
            ? finalizeChatReply(
                partial,
                text,
                language,
                previousUserText,
                'model',
              )
            : '';
        const stoppedContent = base
          ? `${base}\n\n${stoppedLabel}`
          : stoppedLabel;
        try {
          if (!uid) {
            const stoppedAt = Date.now();
            setGuestMessages((cur) => [
              ...cur,
              ...(opts?.skipUserRecord
                ? []
                : [
                    {
                      id: `guest-${stoppedAt}-user`,
                      role: 'user' as const,
                      content: text,
                      createdAt: stoppedAt,
                      timestamp: stoppedAt,
                    },
                  ]),
              {
                id: `guest-${stoppedAt}-assistant`,
                role: 'assistant' as const,
                content: stoppedContent,
                createdAt: stoppedAt + 1,
                timestamp: stoppedAt + 1,
                source: 'ai',
              },
            ]);
            userRecordSaved = true;
          } else {
            if (!opts?.skipUserRecord) {
              await addItem(uid, 'chatMessages', {
                role: 'user',
                content: text,
                timestamp: Date.now(),
              });
              userRecordSaved = true;
            }
            await addItem(uid, 'chatMessages', {
              role: 'assistant',
              content: stoppedContent,
              timestamp: Date.now(),
              source: 'ai',
            });
          }
          setLiveReply(stoppedContent.trim());
        } catch {
          // Saving the stopped turn failed: keep it visible with the
          // usual retry-save notice (re-saving only the missing half)
          // rather than losing the user's message. This is the only
          // unsaved banner a stopped reply can produce, and only when
          // the save genuinely failed.
          setUnsavedReply({
            userText: text,
            reply: stoppedContent,
            userSaved: userRecordSaved,
            skipUserRecord: Boolean(opts?.skipUserRecord),
            source: 'ai',
          });
          setLiveReply(stoppedContent.trim());
        }
      } else if (!superseded && receivedReply) {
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
          withSafetyError(
            e instanceof Error
              ? e.message
              : tr(
                  'Could not reach the AI service right now. Please try again.',
                  'এখন AI সেবায় পৌঁছানো যাচ্ছে না। আবার চেষ্টা করুন।',
                ),
          ),
        );
      }
    } finally {
      if (streamRafRef.current !== null) {
        cancelAnimationFrame(streamRafRef.current);
        streamRafRef.current = null;
      }
      if (inflightRef.current === sendState) inflightRef.current = null;
      setStoppable(false);
      // If no spoken reply took over, the voice machine settles at
      // idle instead of staying in 'thinking' (error / voice off).
      if (voiceStateRef.current.phase === 'thinking')
        transitionVoice({ type: 'STOP' });
      setSending(false);
      setPendingUserText('');
      setPendingSafetyText('');
      setStreamedText('');
      setStreamArrived(false);
      const next = superseded ? supersedeRef.current : null;
      supersedeRef.current = null;
      if (next) {
        void sendWithOverride(next.text, next.keylessId, { supersede: true });
      }
    }
  };

  sendVoiceTextRef.current = (text: string) => {
    void sendWithOverride(text);
  };

  // Stop button (#519): abort the in-flight cloud reply. The send's
  // catch path keeps the user's message plus any partial reply,
  // labelled stopped, and the composer is free again as soon as the
  // abort settles. Cancelling a queued slow-reply retry too means
  // Stop really stops, instead of the retry starting a moment later.
  const stopReply = () => {
    const inflight = inflightRef.current;
    if (!inflight || inflight.stopped) return;
    inflight.stopped = true;
    supersedeRef.current = null;
    inflight.controller?.abort();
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
  let lastUserText: string | undefined;
  for (let i = sortedMessages.length - 1; i >= 0; i -= 1) {
    if (sortedMessages[i].role === 'user') {
      lastUserText = sortedMessages[i].content;
      break;
    }
  }
  // Precomputed once per history change (was an O(n^2) slice/reverse/find
  // inside the message map on every render, streamed chunks included).
  const regenerateText = useMemo(() => {
    const last = sortedMessages[sortedMessages.length - 1];
    if (!last || last.role !== 'assistant') return undefined;
    for (let i = sortedMessages.length - 2; i >= 0; i -= 1) {
      if (sortedMessages[i].role === 'user') return sortedMessages[i].content;
    }
    return undefined;
  }, [sortedMessages]);
  const activeWindow: MessageWindow = (() => {
    const count = sortedMessages.length;
    if (!scrollWindow) return tailWindow(count);
    const size = Math.min(
      MAX_RENDERED_MESSAGES,
      Math.max(0, scrollWindow.end - scrollWindow.start),
    );
    // Anchor to a message id so prepended history shifts the window
    // with the reader's place instead of jumping.
    const anchorIndex = scrollWindow.anchorId
      ? sortedMessages.findIndex((m) => m.id === scrollWindow.anchorId)
      : -1;
    const wantedStart = anchorIndex >= 0 ? anchorIndex : scrollWindow.start;
    const start = Math.min(
      Math.max(0, wantedStart),
      Math.max(0, count - size),
    );
    return { start, end: Math.min(count, start + size) };
  })();
  const renderedMessages = sortedMessages.slice(
    activeWindow.start,
    activeWindow.end,
  );
  const topSpacerHeight = messageOffsets[activeWindow.start] ?? 0;
  const bottomSpacerHeight = Math.max(
    0,
    (messageOffsets[messageOffsets.length - 1] ?? 0) -
      (messageOffsets[activeWindow.end] ?? 0),
  );
  const crisisEmphasis = [input, pendingUserText, lastUserText ?? ''].some(
    (text) =>
      text.trim().length > 0 &&
      (isCrisisMessage(text) || isPhysicalSymptomMessage(text)),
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
      setError('');
      setCopyNotice(tr('Reply saved.', 'উত্তর সংরক্ষিত হয়েছে।'));
    } catch {
      setError(
        tr(
          'Still could not save this reply. Please try again.',
          'এই উত্তরটি এখনো সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।',
        ),
      );
    } finally {
      setSavingUnsaved(false);
    }
  };

  // Load the next older page (#520). Cursor = oldest loaded
  // document; bounded read; scroll anchor captured before the
  // prepend and restored by the layout effect, so the message the
  // reader was looking at stays exactly where it was.
  const loadOlderHistory = async () => {
    if (!uid || olderForUid.loading || olderForUid.exhausted || sending)
      return;
    const oldestId = olderForUid.messages[0]?.id ?? messages[0]?.id;
    if (!oldestId) return;
    const generation = pagingGenerationRef.current;
    const forUid = uid;
    const el = transcriptRef.current;
    if (el) {
      prependAnchorRef.current = {
        scrollHeight: el.scrollHeight,
        scrollTop: el.scrollTop,
      };
    }
    setOlderHistory((cur) => ({
      uid: forUid,
      messages: cur.uid === forUid ? cur.messages : [],
      exhausted: cur.uid === forUid ? cur.exhausted : false,
      loading: true,
      failed: false,
    }));
    try {
      const page = await fetchOlderChatPage(forUid, oldestId);
      // Cleared / account changed while fetching: discard the page.
      if (pagingGenerationRef.current !== generation) return;
      suppressPrependScrollRef.current = page.messages.length > 0;
      setOlderHistory((cur) => {
        if (cur.uid !== forUid) return cur;
        return {
          uid: forUid,
          messages: mergeChatHistory(cur.messages, page.messages),
          exhausted: page.exhausted,
          loading: false,
          failed: false,
        };
      });
    } catch {
      if (pagingGenerationRef.current !== generation) return;
      prependAnchorRef.current = null;
      setOlderHistory((cur) =>
        cur.uid === forUid ? { ...cur, loading: false, failed: true } : cur,
      );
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
    recognitionActiveRef.current = false;
    transitionVoice({ type: 'RESET' });
    setError('');
    setRouteNotice('');
    setUnsavedReply(null);
    clearChatMemory(memoryScope);
    setMemoryOverride(null);
    setMemoryDraft('');
    // Drop paged-in older history and invalidate any in-flight page
    // so cleared messages cannot resurrect (#520).
    pagingGenerationRef.current += 1;
    setOlderHistory({
      uid,
      messages: [],
      exhausted: false,
      loading: false,
      failed: false,
    });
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
    <Screen className="flex h-full min-h-0 flex-col !max-w-[1680px] !px-1.5 !pt-0.5 !pb-0.5 sm:!px-4 sm:!pt-2 sm:!pb-2 lg:!px-5 lg:!pt-3 lg:!pb-3">
      {/* One visible title only: the app header already says "Chat", so the
          screen heading stays for screen readers without eating phone
          space. Clear / info / support-panel live in the slim toolbar. */}
      <h1 className="sr-only">{tr('Reflection chat', 'ভাবনার চ্যাট')}</h1>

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
          {/* Slim toolbar: provider + one model selector + info/clear.
              Privacy, guest and model explanations are collapsed behind
              the Info button (1 tap, copy unchanged) instead of an
              always-open card crowding out the conversation. */}
          <div
            // Crisis on a phone: the model toolbar steps aside so the
            // Kaan Pete Roi pill in the shortcut bar does not shrink
            // the transcript. Desktop keeps the toolbar.
            className={`relative z-20 border-b border-night-700/70 px-1.5 py-0.5 [@media(max-height:600px)]:py-0 sm:px-3 sm:py-1.5 ${crisisEmphasis ? 'max-sm:hidden' : ''}`}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && showChatInfo) {
                setShowChatInfo(false);
                infoButtonRef.current?.focus();
              }
            }}
          >
            <div className="mx-auto flex w-full max-w-[56rem] flex-wrap items-center gap-1.5">
              <div
                className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-night-700 bg-night-950/60 p-1"
                role="group"
                aria-label={tr('Choose AI provider', 'AI প্রোভাইডার বেছে নিন')}
              >
                <button
                  type="button"
                  onClick={() => chooseProvider('keyless')}
                  aria-pressed={provider === 'keyless'}
                  aria-label={tr('Keyless AI', 'Keyless — কী-লেস AI')}
                  title={tr('Keyless AI', 'কী-লেস AI')}
                  className={`min-h-11 rounded-full px-2.5 text-[13px] font-semibold transition-colors ${
                    provider === 'keyless'
                      ? 'bg-glow-400 text-on-accent shadow-sm'
                      : 'text-mist-500 hover:text-mist-100'
                  }`}
                >
                  Keyless
                </button>
                <button
                  type="button"
                  onClick={() => chooseProvider('own-key')}
                  aria-pressed={provider === 'own-key'}
                  aria-label={tr('My key (my API key)', 'আমার কী (আমার API কী)')}
                  title={tr('My API key', 'আমার API কী')}
                  className={`min-h-11 rounded-full px-2.5 text-[13px] font-semibold transition-colors ${
                    provider === 'own-key'
                      ? 'bg-glow-400 text-on-accent shadow-sm'
                      : 'text-mist-500 hover:text-mist-100'
                  }`}
                >
                  {tr('My key', 'আমার কী')}
                </button>
              </div>

              {provider === 'keyless' ? (
                <select
                  value={activeKeyless.id}
                  onChange={(e) => chooseKeylessModel(e.target.value)}
                  aria-label={tr(
                    'Choose keyless AI model',
                    'Keyless AI মডেল বেছে নিন',
                  )}
                  title={tr(
                    'Choose keyless AI model',
                    'Keyless AI মডেল বেছে নিন',
                  )}
                  className="h-11 min-h-11 !w-auto min-w-24 flex-1 basis-24 truncate !rounded-full !px-3 !py-0 text-[13px] font-medium lg:max-w-[22rem]"
                >
                  {allKeylessModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="flex min-w-0 flex-1 basis-28 items-center gap-1.5">
                  <span
                    className="min-w-0 flex-1 truncate rounded-full border border-glow-400/30 bg-glow-500/10 px-3 py-2 text-[13px] text-glow-300"
                    title={ownModel}
                  >
                    {ownModel}
                  </span>
                  <button
                    type="button"
                    onClick={onSettings}
                    className="min-h-11 shrink-0 rounded-full border border-night-700 px-3 text-[13px] font-medium text-mist-300 hover:text-mist-50"
                  >
                    {tr('Settings', 'সেটিংস')}
                  </button>
                </div>
              )}

              <button
                ref={infoButtonRef}
                type="button"
                onClick={() => setShowChatInfo((v) => !v)}
                aria-expanded={showChatInfo}
                aria-controls="chat-info-panel"
                aria-label={tr('Info', 'তথ্য')}
                title={tr('Info', 'তথ্য')}
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-full border lg:ml-auto ${
                  showChatInfo
                    ? 'border-glow-400/50 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-500 hover:text-mist-100'
                }`}
              >
                <IconInfo className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setShowRail((v) => !v)}
                aria-pressed={showRail}
                aria-label={
                  showRail
                    ? tr('Hide support panel', 'সহায়তা প্যানেল লুকান')
                    : tr('Show support panel', 'সহায়তা প্যানেল দেখান')
                }
                title={
                  showRail
                    ? tr('Hide support panel', 'সহায়তা প্যানেল লুকান')
                    : tr('Show support panel', 'সহায়তা প্যানেল দেখান')
                }
                className="hidden h-11 w-11 shrink-0 place-items-center rounded-full border border-night-700 text-mist-500 hover:text-mist-100 lg:grid"
              >
                <IconPanelLeft className="h-5 w-5" />
              </button>
            </div>

            {showChatInfo && (
              <div
                id="chat-info-panel"
                role="region"
                aria-label={tr('Info', 'তথ্য')}
                className="absolute inset-x-2 top-full z-20 mx-auto mt-1.5 max-h-[62dvh] w-auto max-w-[56rem] space-y-2 overflow-y-auto rounded-2xl border border-night-700/60 bg-night-900 px-3.5 py-3 text-[13px] leading-relaxed text-mist-300 shadow-xl sm:inset-x-3"
              >
                <p>
                  {provider === 'keyless'
                    ? tr(
                        'Keyless AI: free, no key needed — can be slow or rate-limited at busy times.',
                        'Keyless AI: ফ্রি, কোনো কী লাগে না — ব্যস্ত সময়ে ধীর হতে পারে বা সীমা শেষ হতে পারে।',
                      )
                    : tr(
                        'My API key: uses your saved OpenRouter key from Settings.',
                        'আমার API কী: সেটিংসে সংরক্ষিত আপনার OpenRouter কী ব্যবহার করে।',
                      )}
                </p>
                <p>{t('chat.privacyNote')}</p>
                {!uid && (
                  <p className="rounded-xl border border-glow-400/25 bg-glow-500/10 px-3 py-2">
                    {tr(
                      'Guest chat: Keyless AI and the Offline CBT Guide work without an account. This conversation stays in this session only and is not saved — sign in to keep chat history across devices.',
                      'অতিথি চ্যাট: Keyless AI এবং Offline CBT Guide অ্যাকাউন্ট ছাড়াই কাজ করে। এই কথোপকথন শুধু এই সেশনে থাকে, সংরক্ষিত হয় না — সব ডিভাইসে চ্যাটের ইতিহাস রাখতে সাইন ইন করুন।',
                    )}
                  </p>
                )}
                {provider === 'keyless' && (
                  <p>
                    {tr(
                      `Active: ${activeKeyless.label} (${activeKeyless.badge}) — ${activeKeyless.note}. If a free model is busy, the chat automatically tries the other keyless models, then the Offline CBT Guide — no need to resend.`,
                      `সক্রিয়: ${activeKeyless.label} (${activeKeyless.badgeBn ?? activeKeyless.badge}) — ${activeKeyless.noteBn ?? activeKeyless.note}। কোনো ফ্রি মডেল ব্যস্ত থাকলে চ্যাট নিজে থেকেই অন্য Keyless মডেলগুলো, তারপর Offline CBT Guide চেষ্টা করবে — আবার পাঠাতে হবে না।`,
                    )}
                  </p>
                )}
                {(memorySummary || visibleMessages.length > 12) && (
                  <div className="space-y-2 rounded-xl border border-night-700/60 p-3">
                    <label
                      htmlFor="chat-memory-summary"
                      className="block font-semibold text-mist-100"
                    >
                      {tr(
                        'What the companion remembers',
                        'সঙ্গী যা মনে রেখেছে',
                      )}
                    </label>
                    <p>
                      {tr(
                        'A short on-device summary of older messages, sent as context so long chats keep continuity. Edit or clear it any time; clearing chat history also clears it.',
                        'পুরোনো বার্তার সংক্ষিপ্ত সারাংশ, এই ডিভাইসেই তৈরি, দীর্ঘ চ্যাটে ধারাবাহিকতার জন্য প্রসঙ্গ হিসেবে পাঠানো হয়। যেকোনো সময় সম্পাদনা বা মুছে ফেলতে পারেন; চ্যাটের ইতিহাস মুছলে এটিও মুছে যাবে।',
                      )}
                    </p>
                    <textarea
                      id="chat-memory-summary"
                      value={memoryDraft}
                      onChange={(e) => setMemoryDraft(e.target.value)}
                      rows={4}
                      maxLength={1200}
                      className="w-full rounded-xl border border-night-700 bg-night-950 px-3 py-2 text-mist-100"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          writeChatMemoryOverride(memoryScope, memoryDraft);
                          setMemoryOverride(memoryDraft);
                          setMemoryNotice('');
                          window.requestAnimationFrame(() =>
                            setMemoryNotice(
                              tr('Memory updated on this device.', 'এই ডিভাইসে স্মৃতি হালনাগাদ হয়েছে।'),
                            ),
                          );
                        }}
                        className="min-h-11 rounded-full border border-night-700 px-4 font-medium text-mist-100"
                      >
                        {tr('Save memory', 'স্মৃতি সংরক্ষণ করুন')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          writeChatMemoryOverride(memoryScope, '');
                          setMemoryOverride('');
                          setMemoryDraft('');
                          setMemoryNotice('');
                          window.requestAnimationFrame(() =>
                            setMemoryNotice(
                              tr('Memory cleared on this device.', 'এই ডিভাইসে স্মৃতি মুছে ফেলা হয়েছে।'),
                            ),
                          );
                        }}
                        className="min-h-11 rounded-full border border-night-700 px-4 font-medium text-mist-300"
                      >
                        {tr('Clear memory', 'স্মৃতি মুছে ফেলুন')}
                      </button>
                    </div>
                  </div>
                )}
                <p
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                  className={
                    memoryNotice
                      ? 'mt-2 text-[13px] text-glow-300'
                      : 'sr-only'
                  }
                >
                  {memoryNotice}
                </p>
                {visibleMessages.length > 0 && (
                  <button
                    type="button"
                    onClick={clearChat}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-night-700 px-4 text-[13px] font-medium text-mist-300 hover:text-mist-50"
                  >
                    <IconTrash className="h-4 w-4" />
                    {tr('Clear chat history', 'চ্যাটের ইতিহাস মুছে ফেলুন')}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Own-key missing notice */}
          {provider === 'own-key' && !hasKey && (
            <div className="mx-2 mt-2 flex w-[calc(100%-1rem)] max-w-[56rem] items-center gap-3 self-center rounded-2xl border border-glow-400/25 bg-glow-500/10 p-3 sm:mx-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-glow-500/20 text-glow-300">
                <IconKey className="h-4 w-4" />
              </span>
              <div role="status" className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-mist-50">
                  {tr(
                    'Add an OpenRouter key in Settings to use your own key',
                    'নিজের কী ব্যবহার করতে সেটিংসে OpenRouter কী যোগ করুন',
                  )}
                </p>
                <p className="text-[13px] text-mist-500">
                  {tr(
                    'Or tap Keyless AI above to chat immediately without a key.',
                    'অথবা কী ছাড়াই সঙ্গে সঙ্গে চ্যাট করতে উপরে Keyless AI চাপুন।',
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={onSettings}
                className="min-h-11 shrink-0 rounded-xl bg-glow-400 px-3 py-2 text-[13px] font-semibold text-on-accent hover:bg-glow-300"
              >
                {tr('Settings', 'সেটিংস')}
              </button>
            </div>
          )}

          {(messagesError || settingsError) && (
            <p role="alert" className="mx-2 mt-2 w-[calc(100%-1rem)] max-w-[56rem] self-center rounded-2xl border border-rosesoft-300/25 bg-rosesoft-300/10 px-3.5 py-2 text-[13px] text-rosesoft-300 sm:mx-3">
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
              onKeyDown={(e) => {
                if (
                  ['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key)
                )
                  cancelProgrammaticScrollGuard();
              }}
              data-testid="chat-transcript"
              role="region"
              aria-label={t('chat.conversation')}
              tabIndex={0}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2 [overflow-anchor:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:-outline-offset-2! sm:px-6 sm:py-3"
            >
              <div className="mx-auto w-full max-w-[56rem] space-y-3">
                {uid &&
                  (messages.length === CHAT_HISTORY_LIMIT ||
                    olderForUid.messages.length > 0 ||
                    olderForUid.exhausted) && (
                    // Older-history paging (#518 cap honesty + #520
                    // cursor pages): exactly the live limit arrived,
                    // so older messages may exist. Offer bounded
                    // page loads at the top of the transcript, and
                    // say honestly when the start is reached. Inside
                    // the scrolling transcript, so it never pushes
                    // the crisis bar or composer off-screen; the
                    // 999/Kaan shortcut bar stays reachable below.
                    <div
                      role="note"
                      data-testid="chat-history-cap-notice"
                      className="rounded-2xl border border-night-700/70 bg-night-900/80 px-3.5 py-2.5 text-center text-[13px] leading-relaxed text-mist-300"
                    >
                      <p>
                        {olderForUid.exhausted
                          ? tr(
                              'You have reached the start of your saved chat history.',
                              'আপনি আপনার সংরক্ষিত চ্যাট ইতিহাসের শুরুতে পৌঁছেছেন।',
                            )
                          : olderForUid.messages.length > 0
                            ? tr(
                                `Showing ${formatNumber(sortedMessages.length, language)} messages, including older history you loaded.`,
                                `${formatNumber(sortedMessages.length, language)}টি বার্তা দেখানো হচ্ছে, আপনার লোড করা আগের ইতিহাসসহ।`,
                              )
                            : tr(
                                'Showing your most recent 300 messages here. Older messages can be loaded a page at a time.',
                                'এখানে আপনার সাম্প্রতিক ৩০০টি বার্তা দেখানো হচ্ছে। আগের বার্তাগুলো এক পৃষ্ঠা করে লোড করা যাবে।',
                              )}
                      </p>
                      {olderForUid.failed && (
                        <p role="status" className="mt-1">
                          {tr(
                            'Older messages could not be loaded. Please check your connection and try again.',
                            'আগের বার্তাগুলো লোড করা যায়নি। সংযোগ যাচাই করে আবার চেষ্টা করুন।',
                          )}
                        </p>
                      )}
                      {!olderForUid.exhausted && (
                        <button
                          type="button"
                          data-testid="chat-load-older"
                          onClick={() => void loadOlderHistory()}
                          disabled={olderForUid.loading || sending}
                          className="mt-2 min-h-11 max-w-full rounded-full border border-glow-400/40 bg-glow-500/15 px-4 py-2 font-semibold text-glow-300 hover:bg-glow-500/25 disabled:opacity-50"
                        >
                          {olderForUid.loading
                            ? tr(
                                'Loading older messages…',
                                'আগের বার্তা লোড হচ্ছে…',
                              )
                            : tr(
                                'Load older messages',
                                'আগের বার্তা লোড করুন',
                              )}
                        </button>
                      )}
                    </div>
                  )}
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
                            <p className="mb-1.5 text-[13px] font-semibold uppercase tracking-wider text-mist-600">
                              {tr(grp.group[0], grp.group[1])}
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {grp.items.map((s) => (
                                <button
                                  key={s[0]}
                                  type="button"
                                  onClick={() => applyStarter(tr(s[0], s[1]))}
                                  className="min-h-11 rounded-full border border-glow-400/25 bg-glow-500/10 px-3.5 text-[13px] font-medium text-glow-300 hover:bg-glow-500/20"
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

                {topSpacerHeight > 0 && (
                  <div
                    aria-hidden="true"
                    data-testid="transcript-top-spacer"
                    style={{ height: topSpacerHeight, marginTop: 0 }}
                  />
                )}

                {renderedMessages.map((m, windowIndex) => {
                  const isLast =
                    m.id === sortedMessages[sortedMessages.length - 1]?.id;
                  return (
                    <div
                      key={m.id}
                      data-virtual-id={m.id}
                      data-virtual-index={activeWindow.start + windowIndex}
                      aria-setsize={sortedMessages.length}
                      aria-posinset={activeWindow.start + windowIndex + 1}
                      className="pb-3"
                      style={{ marginTop: 0 }}
                    >
                    <ChatMessageBubble
                      message={m}
                      isSpeaking={speakingId === m.id}
                      copied={copiedId === m.id}
                      speechSupported={speechSupported}
                      regenerateText={isLast ? regenerateText : undefined}
                      sending={isLast ? sending : undefined}
                      onSpeakToggle={speakToggle}
                      onCopy={copyMessage}
                      onRegenerate={
                        isLast
                          ? (text) =>
                              void sendWithOverride(text, undefined, {
                                skipUserRecord: true,
                              })
                          : undefined
                      }
                    />
                    </div>
                  );
                })}

                {bottomSpacerHeight > 0 && (
                  <div
                    aria-hidden="true"
                    data-testid="transcript-bottom-spacer"
                    style={{ height: bottomSpacerHeight, marginTop: 0 }}
                  />
                )}

                {sending && pendingUserText && (
                  <div
                    className="flex justify-end"
                    data-testid="pending-user-message"
                  >
                    <div className="max-w-[94%] sm:max-w-[82%] lg:max-w-[44rem] whitespace-pre-wrap wrap-anywhere rounded-3xl rounded-br-lg bg-glow-400/90 px-4 py-3 text-base leading-[1.6] text-on-accent opacity-80">
                      {pendingUserText}
                    </div>
                  </div>
                )}

                {sending && pendingSafetyText && (
                  <div
                    className="flex justify-start"
                    data-testid="safety-streaming-reply"
                    aria-hidden="true"
                  >
                    <div className="max-w-[94%] sm:max-w-[82%] lg:max-w-[44rem] rounded-3xl rounded-bl-lg border border-night-700/60 bg-night-900/70 px-4 py-3 text-sm leading-relaxed whitespace-pre-line wrap-anywhere text-mist-100">
                      {pendingSafetyText}
                    </div>
                  </div>
                )}

                {sending &&
                  !pendingSafetyText &&
                  streamedText &&
                  !replySaved && (
                    <div
                      className="flex justify-start"
                      data-testid="streaming-reply"
                      aria-hidden="true"
                    >
                      <div className="max-w-[94%] sm:max-w-[82%] lg:max-w-[44rem] rounded-3xl rounded-bl-lg border border-night-700/60 bg-night-900/70 px-4 py-3 text-sm leading-relaxed whitespace-pre-line wrap-anywhere text-mist-100">
                        <p className="mb-1 text-[13px] font-semibold uppercase tracking-[0.08em] text-mist-500">
                          {attemptModel?.label ??
                            (provider === 'own-key'
                              ? ownModel
                              : tr('Reflection companion', 'ভাবনার সঙ্গী'))}
                        </p>
                        {streamedText.trim()}
                      </div>
                    </div>
                  )}

                {sending && !pendingSafetyText && !streamedText && (
                  <div className="flex justify-start">
                    <div className="flex items-center gap-2.5 rounded-3xl rounded-bl-lg border border-night-700/60 bg-night-900/70 px-4 py-3 text-sm text-mist-500">
                      <TypingIndicator />
                      <span role="status" className="text-[13px]">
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
                    {!unsavedReply.userSaved &&
                      !unsavedReply.skipUserRecord && (
                        <div
                          className="flex justify-end"
                          data-testid="unsaved-user-message"
                        >
                          <div className="max-w-[94%] sm:max-w-[82%] lg:max-w-[44rem] whitespace-pre-wrap wrap-anywhere rounded-3xl rounded-br-lg border border-glow-400/30 bg-glow-500/15 px-4 py-3 text-base leading-[1.6] text-mist-50">
                            {unsavedReply.userText}
                          </div>
                        </div>
                      )}
                    <div
                      className="flex justify-start"
                      data-testid="unsaved-reply"
                    >
                      <div className="max-w-[94%] sm:max-w-[82%] lg:max-w-[44rem] rounded-3xl rounded-bl-lg border border-night-700/60 bg-night-900/70 px-4 py-3 text-sm leading-relaxed whitespace-pre-line wrap-anywhere text-mist-100">
                        <p className="mb-1 text-[13px] font-semibold uppercase tracking-[0.08em] text-mist-500">
                          {replySourceHeader(unsavedReply, tr)}
                        </p>
                        {unsavedReply.reply.trim()}
                      </div>
                    </div>
                    <div
                      role="alert"
                      className="rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 px-3.5 py-2.5 text-[13px] text-rosesoft-300"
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
                      <div className="max-w-[94%] sm:max-w-[82%] lg:max-w-[44rem]">
                        <SlowReplyNotice
                          writing={Boolean(streamedText || streamArrived)}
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
            </div>
            <div aria-live="polite" aria-atomic="true" className="sr-only">
              {liveReply}
            </div>
            <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
              {copyNotice}
            </span>
            {showNewMessagePill && (
              <button
                type="button"
                onClick={jumpToLatest}
                data-testid="new-message-pill"
                className="absolute bottom-3 left-1/2 z-10 min-h-11 -translate-x-1/2 rounded-full border border-glow-400/50 bg-night-900/95 px-4 py-2 text-[13px] font-semibold text-glow-300 shadow-lg hover:bg-night-800"
              >
                {tr('New message ↓', 'নতুন বার্তা ↓')}
              </button>
            )}
          </div>

          {/* Mobile Quick Prompts Drawer (when toggled) */}
          {showPrompts && (
            <div className="border-t border-night-700/70 bg-night-950/80 px-2 py-2 sm:px-3">
              <div className="mx-auto w-full max-w-[56rem]">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[13px] font-semibold uppercase tracking-wider text-mist-500">
                    {t('chat.quickPrompts')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPrompts(false)}
                    className="min-h-11 px-2 text-[13px] font-medium text-glow-300"
                  >
                    {tr('Close', 'বন্ধ করুন')}
                  </button>
                </div>
                <div
                  role="region"
                  aria-label={t('chat.quickPrompts')}
                  className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto"
                >
                  {STARTER_GROUPS.flatMap((g) => g.items).map((s) => (
                    <button
                      key={s[0]}
                      type="button"
                      onClick={() => applyStarter(tr(s[0], s[1]))}
                      className="min-h-11 rounded-full border border-glow-400/25 bg-glow-500/10 px-3.5 text-[13px] text-glow-300"
                    >
                      {tr(s[0], s[1])}
                    </button>
                  ))}
                </div>
                {voiceSupported && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-night-700/70 pt-2">
                    <label className="flex min-h-11 items-center gap-2 text-[13px] text-mist-300">
                      {tr('Voice language', 'ভয়েসের ভাষা')}
                      <select
                        aria-label={tr('Voice language', 'ভয়েসের ভাষা')}
                        value={voiceLangOverride}
                        onChange={(e) => {
                          const value = parseVoiceLangOverride(e.target.value);
                          setVoiceLangOverride(value);
                          try {
                            localStorage.setItem(VOICE_LANG_STORAGE_KEY, value);
                          } catch {
                            /* storage may be blocked */
                          }
                        }}
                        className="min-h-11 rounded-xl border border-night-700 bg-night-900 px-2 text-[13px] text-mist-100"
                      >
                        <option value="auto">
                          {tr('App language', 'অ্যাপের ভাষা')}
                        </option>
                        <option value="en-US">English</option>
                        <option value="bn-BD">বাংলা</option>
                      </select>
                    </label>
                    <label className="flex min-h-11 items-center gap-2 text-[13px] text-mist-300">
                      <input
                        type="checkbox"
                        checked={voiceAutoSend}
                        onChange={(e) => {
                          setVoiceAutoSend(e.target.checked);
                          try {
                            localStorage.setItem(
                              VOICE_AUTOSEND_STORAGE_KEY,
                              e.target.checked ? '1' : '0',
                            );
                          } catch {
                            /* storage may be blocked */
                          }
                        }}
                        className="h-5 w-5"
                      />
                      {tr(
                        'Auto-send voice & keep listening',
                        'ভয়েস নিজে পাঠিয়ে শুনতে থাকুন',
                      )}
                    </label>
                    <span className="text-[12px] text-mist-500">
                      {tr(
                        'Off: review the text before sending.',
                        'বন্ধ থাকলে: পাঠানোর আগে লেখাটি দেখে নিন।',
                      )}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Calm auto-route status (model switched / offline guide used) */}
          {routeNotice && (
            <p
              role="status"
              data-testid="auto-route-notice"
              className="mx-2 mb-2 w-[calc(100%-1rem)] max-w-[56rem] self-center rounded-2xl border border-night-700/70 bg-night-900/80 px-3.5 py-2.5 text-[13px] leading-relaxed text-mist-300 sm:mx-3"
            >
              {routeNotice}
            </p>
          )}

          {/* Error Banner with 1-Tap Recovery (own-key / validation only;
              keyless model failures auto-route instead of landing here) */}
          {error && (
            <div
              role="alert"
              className="mx-2 mb-2 w-[calc(100%-1rem)] max-w-[56rem] self-center rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 px-3.5 py-2.5 text-[13px] text-rosesoft-300 sm:mx-3"
            >
              <p className="leading-relaxed whitespace-pre-line">{error}</p>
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

          {voiceNotice && (
            <p
              role="status"
              data-testid="voice-notice"
              className="mx-2 mb-2 w-[calc(100%-1rem)] max-w-[56rem] self-center rounded-2xl border border-night-700/70 bg-night-900/80 px-3.5 py-2.5 text-[13px] leading-relaxed text-mist-300 sm:mx-3"
            >
              {voiceNotice}
            </p>
          )}

          <p
            data-testid="chat-not-professional-care"
            className="mx-auto w-full max-w-[56rem] px-3 pt-1 text-center text-xs leading-tight text-mist-500 [@media(max-height:600px)]:pt-0.5 sm:pt-1.5 sm:leading-snug"
          >
            {crisisEmphasis ? (
              // One line in crisis: the 999/Kaan pills below carry
              // the numbers, and the transcript keeps its height.
              tr(
                'Self-help companion — not a therapist or emergency service.',
                'সেলফ-হেল্প সঙ্গী — থেরাপিস্ট বা জরুরি সেবা নয়।',
              )
            ) : (
              <>
                <span className="sm:hidden">
                  {tr(
                    'Self-help only — not a therapist. Danger? Call 999.',
                    'সেলফ-হেল্প — থেরাপিস্ট নয়। বিপদে 999-এ কল করুন।',
                  )}
                </span>
                <span className="hidden sm:inline">
                  {tr(
                    'Self-help companion — not a therapist, doctor, or emergency service. It cannot diagnose or treat you. In danger, call 999 first.',
                    'সেলফ-হেল্প সঙ্গী — থেরাপিস্ট, ডাক্তার বা জরুরি সেবা নয়। এটি রোগ নির্ণয় বা চিকিৎসা করতে পারে না। বিপদে প্রথমে 999-এ কল করুন।',
                  )}
                </span>
                <span className="sr-only sm:hidden">
                  {' '}
                  {tr(
                    'Not a doctor or emergency service. It cannot diagnose or treat you.',
                    'ডাক্তার বা জরুরি সেবা নয়। এটি রোগ নির্ণয় বা চিকিৎসা করতে পারে না।',
                  )}
                </span>
              </>
            )}
          </p>

          {/* Companion entry card: one compact row above the panic
              shortcut bar/composer so the transcript keeps its
              height on a phone. Guest-visible. Hidden while the
              latest message looks like a crisis — the 999/Kaan
              pills own that moment, nothing competes with them. */}
          {onOpenCompanion && !crisisEmphasis && (
            <div className="mx-auto w-full max-w-[56rem] px-2 pt-1.5 sm:px-3">
              <button
                type="button"
                onClick={onOpenCompanion}
                className="flex min-h-11 w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-2xl border border-glow-400/30 bg-glow-500/10 px-3.5 py-2 text-left hover:bg-glow-500/20"
              >
                <span className="text-sm font-semibold text-glow-300">
                  {tr('Talk with Joya/Joy', 'জয়া/জয়ের সঙ্গে কথা বলুন')}
                </span>
                <span className="text-xs text-mist-400">
                  {tr(
                    'AI voice companion — synthetic voice, not a counsellor or emergency service',
                    'এআই ভয়েস সঙ্গী — কৃত্রিম কণ্ঠ, পরামর্শদাতা বা জরুরি সেবা নয়',
                  )}
                </span>
              </button>
            </div>
          )}

          <PanicShortcutBar
            contact={panicContact}
            crisisEmphasis={crisisEmphasis}
            onEmergency={onEmergency}
            onSettings={onSettings}
            onPanic={onPanic}
            sidebarExpanded={sidebarExpanded}
          />

          {/* Compact composer: prompts / mic / voice-replies are 44px icon
              actions in the same row; no caption row underneath (the model
              is already named in the toolbar selector). Status that used
              to sit in the caption is announced via a polite live region,
              and the character count appears only near the keyless limit. */}
          <div className="rounded-b-3xl border-t border-night-700/70 bg-night-950/75 p-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] [@media(max-height:600px)]:p-0.5 sm:p-2.5">
            <div className="mx-auto flex w-full max-w-[56rem] min-w-0 items-end gap-1.5">
              <button
                type="button"
                onClick={() => setShowPrompts((v) => !v)}
                aria-expanded={showPrompts}
                aria-label={tr('Prompts', 'প্রম্পট')}
                title={tr('Prompts', 'প্রম্পট')}
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl border ${
                  showPrompts
                    ? 'border-glow-400/50 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-500 hover:text-mist-100'
                }`}
              >
                <IconSpark className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={toggleListening}
                disabled={sending || !canSend || !voiceSupported}
                aria-pressed={listening}
                aria-label={
                  !voiceSupported
                    ? tr(
                        'Voice input is not available in this browser',
                        'এই ব্রাউজারে ভয়েস ইনপুট পাওয়া যাচ্ছে না',
                      )
                    : listening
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
              <span id="chat-composer-hint" className="sr-only">
                {tr(
                  'Enter to send, Shift+Enter for a new line.',
                  'পাঠাতে Enter, নতুন লাইনের জন্য Shift+Enter।',
                )}
              </span>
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
                placeholder={tr('Write here…', 'এখানে লিখুন…')}
                enterKeyHint="send"
                // Not disabled while sending: disabling the focused
                // textarea closes the mobile keyboard and the layout
                // jump looks like the chat scrolling up. Sending itself
                // is guarded in sendWithOverride.
                disabled={!canSend}
                aria-label={tr('Chat message', 'চ্যাট বার্তা')}
                aria-describedby="chat-composer-hint"
                className="!w-auto min-h-11 min-w-20 flex-1 resize-none overflow-y-auto !rounded-2xl !px-3 !py-2.5 max-h-32 text-base leading-snug"
              />
              {keylessLimitApplies && input.length > 6000 && (
                <span
                  data-testid="keyless-char-count"
                  className={`shrink-0 self-center text-[13px] ${
                    overKeylessLimit ? 'text-rosesoft-300' : 'text-mist-500'
                  }`}
                >
                  {input.length}/8000
                </span>
              )}
              {speechSupported && (
                <button
                  type="button"
                  aria-pressed={speakReplies}
                  aria-label={
                    speakReplies
                      ? tr('Voice replies on', 'ভয়েস উত্তর চালু')
                      : tr('Voice replies off', 'ভয়েস উত্তর বন্ধ')
                  }
                  title={
                    speakReplies
                      ? tr('Voice replies on', 'ভয়েস উত্তর চালু')
                      : tr('Voice replies off', 'ভয়েস উত্তর বন্ধ')
                  }
                  onClick={() => {
                    if (speakReplies) stopSpeaking();
                    else if (speechSupported) checkVoice();
                    setSpeakReplies(!speakReplies);
                  }}
                  className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-2xl border ${
                    speakReplies
                      ? 'border-glow-400/50 bg-glow-500/20 text-glow-300'
                      : 'border-night-700 text-mist-500 hover:text-mist-100'
                  }`}
                >
                  <IconSpeaker className="h-5 w-5" />
                  {speakReplies && (
                    <span
                      aria-hidden="true"
                      className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-glow-400"
                    />
                  )}
                </button>
              )}
              {speakingId && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  aria-label={tr('Stop audio', 'অডিও থামান')}
                  title={tr('Stop audio', 'অডিও থামান')}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-rosesoft-300/40 text-rosesoft-300"
                >
                  <IconClose className="h-5 w-5" />
                </button>
              )}
              {sending && stoppable ? (
                // Stop (#519) replaces the disabled Send spinner while
                // a cloud reply is in flight: one clear, labelled tap
                // target in the same composer row, so the panic bar
                // and composer geometry do not change.
                <button
                  type="button"
                  onClick={stopReply}
                  data-testid="stop-reply"
                  aria-label={tr('Stop reply', 'উত্তর থামান')}
                  title={tr('Stop reply', 'উত্তর থামান')}
                  className="flex h-11 shrink-0 items-center gap-1.5 rounded-2xl border border-rosesoft-300/50 bg-rosesoft-300/15 px-3 text-sm font-semibold text-rosesoft-300 hover:bg-rosesoft-300/25"
                >
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 rounded-[3px] bg-current"
                  />
                  {tr('Stop', 'থামান')}
                </button>
              ) : (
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
              )}
            </div>
            {overKeylessLimit && (
              <p
                data-testid="keyless-limit-warning"
                aria-live="polite"
                className="mx-auto w-full max-w-[56rem] px-1 pt-1.5 text-[12px] leading-snug text-rosesoft-300"
              >
                {tr(
                  'This message is over the 8,000-character limit for free Keyless AI, so it cannot be sent as it is. Shorten it, use the Offline CBT Guide, or switch to your own API key. Your draft stays here.',
                  'এই বার্তাটি ফ্রি Keyless AI-এর ৮,০০০ অক্ষরের সীমার বেশি, তাই এভাবে পাঠানো যাবে না। ছোট করুন, Offline CBT Guide ব্যবহার করুন, অথবা নিজের API কীতে যান। আপনার লেখাটি এখানেই থাকবে।',
                )}
              </p>
            )}
            <span role="status" className="sr-only">
              {listening
                ? tr('Listening… tap mic to stop', 'শুনছি… থামাতে মাইকে চাপ দিন')
                : voiceState.phase === 'speaking'
                  ? tr(
                      'Speaking reply… tap mic to interrupt',
                      'উত্তর পড়ে শোনানো হচ্ছে… থামাতে মাইকে চাপ দিন',
                    )
                  : voiceState.phase === 'thinking'
                    ? tr('Thinking…', 'ভাবছি…')
                    : provider === 'keyless' &&
                        activeKeyless.backend === 'local'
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
                          ? `Keyless AI · ${activeKeyless.label}`
                          : `OpenRouter · ${ownModel}`}
            </span>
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
            className="hidden min-h-0 min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain pb-1 pr-1 lg:flex"
          >
            <Card className="shrink-0 !p-4">
              <h2 className="mb-1.5 font-display text-base text-mist-50">
                {tr('Quick support', 'দ্রুত সহায়তা')}
              </h2>
              <p className="mb-3 text-[13px] leading-relaxed text-mist-500">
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
                    className="flex w-full items-center gap-2.5 rounded-2xl border border-glow-400/30 bg-glow-500/15 px-3 py-2.5 text-left text-[13px] font-semibold text-glow-300 hover:bg-glow-500/25"
                  >
                    <IconGround className="h-4 w-4 shrink-0" />
                    {tr('Open Calm Space & Games', 'শান্ত জায়গা ও গেম খুলুন')}
                  </button>
                )}
                {onEmergency && (
                  <button
                    type="button"
                    onClick={onEmergency}
                    className="flex w-full items-center gap-2.5 rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 px-3 py-2.5 text-left text-[13px] font-semibold text-rosesoft-300 hover:bg-rosesoft-300/20"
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
                    <p className="mb-1.5 text-[13px] font-semibold uppercase tracking-wider text-mist-600">
                      {tr(grp.group[0], grp.group[1])}
                    </p>
                    <div className="flex flex-col gap-1.5">
                      {grp.items.map((s) => (
                        <button
                          key={s[0]}
                          type="button"
                          onClick={() => applyStarter(tr(s[0], s[1]))}
                          className="min-h-11 rounded-xl border border-night-700/70 bg-night-950/40 px-3 py-2 text-left text-[13px] leading-relaxed text-mist-300 hover:border-glow-400/40 hover:text-mist-50"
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
