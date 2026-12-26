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
} from '../lib/chatRequest';
import { ChatStreamError, readChatStream } from '../lib/chatStream';
import { useSlowReply } from '../hooks/useSlowReply';
import {
  KEYLESS_ATTEMPT_TIMEOUT_MS,
  buildKeylessFallbackChain,
  runKeylessAutoRoute,
} from '../lib/keylessAutoRoute';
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
import type { ChatMessage } from '../types';
import { Card, EmptyState, SafetyNote, Screen, SkeletonCard, confirmDialog } from './ui';
import {
  IconChat,
  IconCheck,
  IconGround,
  IconHeart,
  IconHelp,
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

const STARTER_GROUPS: {
  group: string;
  items: string[];
}[] = [
  {
    group: 'Panic wave',
    items: [
      'I feel panicky right now',
      'My heart is racing and I am scared',
      'Walk me through a 1-minute reset',
    ],
  },
  {
    group: 'Anxiety & overthinking',
    items: [
      'Help me challenge an anxious what-if thought',
      'I avoided something today because of fear',
      'My chest feels tight and I feel on edge',
    ],
  },
  {
    group: 'Low mood & exhaustion',
    items: [
      'Everything feels heavy and exhausting today',
      'I have zero energy to start anything',
      'Help me pick one tiny gentle step today',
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
  return (
    <span
      role="status"
      aria-label="Thinking… (চিন্তা করছি…)"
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
  return (
    <div
      role="status"
      data-testid="slow-reply-notice"
      className="rounded-2xl border border-night-700/70 bg-night-900/80 px-3.5 py-2.5 text-xs text-mist-300"
    >
      <p className="leading-relaxed">
        {writing
          ? 'Still writing… this free model is slow right now. (এখনও লিখছি… মডেলটি ধীর।)'
          : 'Still thinking… this free model is slow right now. (এখনও ভাবছি… মডেলটি ধীর।)'}
      </p>
      {(onRetry || onOffline) && (
        <div className="mt-2 flex flex-wrap gap-2">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-xl border border-glow-400/40 bg-glow-500/15 px-3 py-1.5 font-semibold text-glow-300"
            >
              {retryLabel ?? 'Try another model'}
            </button>
          )}
          {onOffline && (
            <button
              type="button"
              onClick={onOffline}
              className="rounded-xl border border-night-600 bg-night-900 px-3 py-1.5 font-semibold text-mist-100"
            >
              Use Offline CBT Guide now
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
  const { t } = useLanguage();
  const uid = user?.uid ?? null;
  const {
    items: messages,
    loading,
    error: messagesError,
  } = useCollection<ChatMessage>(uid, 'chatMessages');
  const { enabled: syncedSettings, error: settingsError } = useSyncedSettings(uid);

  const [provider, setProvider] = useState<ChatProvider>(() => getChatProvider());
  const [keylessModelId, setKeylessModelState] = useState<string>(() => getKeylessModelId());
  const [liveExtraModels, setLiveExtraModels] = useState<KeylessModelOption[]>([]);
  const [hasKey, setHasKey] = useState<boolean>(() => getStoredKey().length > 0);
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
  const inflightRef = useRef<{ text: string; controller: AbortController | null } | null>(null);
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
  } | null>(null);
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
      messages
        .filter((m) => typeof m.content === 'string' && m.content.trim().length > 0)
        .sort(
          (a, b) =>
            (a.timestamp ?? a.createdAt) - (b.timestamp ?? b.createdAt) ||
            a.createdAt - b.createdAt ||
            a.id.localeCompare(b.id),
        ),
    [messages],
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
    const ownMessage = Boolean(pendingUserText) || (grew && lastRole === 'user');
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
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(restick) : null;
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
    if (el && streamedText && stickToBottomRef.current) el.scrollTop = el.scrollHeight;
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
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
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
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setError(
          'Microphone access was blocked. Allow microphone permission in your browser settings, or keep typing.',
        );
      } else if (event.error !== 'aborted') {
        setError('Voice input stopped. Please try again, or keep typing.');
      }
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
      setError('Voice input could not start. Please try again, or keep typing.');
    }
  };

  const sendWithOverride = async (
    overrideText?: string,
    overrideKeylessId?: string,
    opts?: { skipUserRecord?: boolean; supersede?: boolean },
  ) => {
    const text = (overrideText ?? input).trim();
    if (!uid || !text || (sending && !opts?.supersede)) return;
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
      setError('Add your OpenRouter API key in Settings first, or switch to Keyless AI.');
      restoreDraft();
      return;
    }
    if (provider === 'keyless' && chosenOption.backend !== 'local' && text.length > 8000) {
      setError('That message is too long for free Keyless AI. Shorten it, use Offline CBT Guide, or switch to your own API key.');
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
            `${e.message} The Offline CBT Guide below replies instantly with no limit.`,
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
    try {
      const now = Date.now();
      let reply = '';

      if (provider === 'keyless' && chosenOption.backend === 'local') {
        reply = generateLocalCbtReply(text);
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
          return typeof rawReply === 'string'
            ? rawReply.trim().slice(0, 12000)
            : '';
        };

        // One HTTP request. A timeout is converted to a plain Error so
        // auto-route moves to the next model; an abort from the
        // slow-reply notice stays an AbortError, which stops the send.
        // While streaming, the timeout restarts with each piece received.
        const attemptRequest = async (
          request: { url: string; init: RequestInit },
          timeoutMs: number,
        ): Promise<{ status: number; ok: boolean; text: string }> => {
          const controller = new AbortController();
          if (inflightRef.current) inflightRef.current.controller = controller;
          setStreamedText('');
          let timedOut = false;
          let timeout = 0;
          const restartTimeout = () => {
            window.clearTimeout(timeout);
            timeout = window.setTimeout(() => {
              timedOut = true;
              controller.abort();
            }, timeoutMs);
          };
          restartTimeout();
          try {
            const res = await fetch(request.url, {
              ...request.init,
              signal: controller.signal,
            });
            const { status, ok } = res;
            if (!ok) return { status, ok, text: '' };
            // A provider may ignore `stream` and answer with plain JSON.
            if (res.body && res.headers.get('content-type')?.includes('text/event-stream')) {
              const streamed = await readChatStream(res.body, {
                signal: controller.signal,
                onText: (soFar) => setStreamedText(soFar.slice(0, 12000)),
                onActivity: restartTimeout,
              });
              return { status, ok, text: streamed.trim().slice(0, 12000) };
            }
            window.clearTimeout(timeout);
            const plain = await readReply(res);
            if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
            return { status, ok, text: plain };
          } catch (e) {
            if (timedOut) {
              const timeoutError = new Error(
                'The model took too long to reply.',
              ) as Error & { cause?: unknown };
              timeoutError.cause = e;
              throw timeoutError;
            }
            throw e;
          } finally {
            window.clearTimeout(timeout);
          }
        };

        // Streams the reply, asking once more without streaming if the
        // stream fails or the provider refuses a streaming request.
        const requestReply = async (
          build: (stream: boolean) => { url: string; init: RequestInit },
          timeoutMs: number,
        ) => {
          try {
            const streamed = await attemptRequest(build(true), timeoutMs);
            if (![400, 415, 422].includes(streamed.status)) return streamed;
          } catch (e) {
            if (!(e instanceof ChatStreamError)) throw e;
          }
          return attemptRequest(build(false), timeoutMs);
        };

        if (provider === 'keyless') {
          // Auto-route: selected model first, then the other keyless
          // models, then the Offline CBT Guide. The user's message is
          // saved once, after whichever reply arrives (below), so
          // switching models never duplicates it. The anti-spam cooldown
          // was already checked once for this send, not per attempt.
          const result = await runKeylessAutoRoute({
            chain: buildKeylessFallbackChain(chosenOption, allKeylessModels),
            offlineModel: resolveKeylessModel('local:cbt-coach'),
            attempt: async (model) => {
              setAttemptModelId(model.id);
              const res = await requestReply(
                (stream) => buildKeylessChatRequest(model, apiMessages, maxTokens, stream),
                KEYLESS_ATTEMPT_TIMEOUT_MS,
              );
              if (!res.ok) {
                throw new Error(
                  `${model.label} is temporarily unavailable (${res.status}).`,
                );
              }
              // Empty text counts as a failure inside runKeylessAutoRoute,
              // so "could not generate" replies route to the next model.
              return res.text;
            },
            offlineReply: () => generateLocalCbtReply(text),
            onSwitch: (from, to) =>
              setRouteNotice(
                t('chat.autoRouteSwitching', { from: from.label, to: to.label }),
              ),
          });
          reply = result.reply;
          if (result.usedOffline) {
            setRouteNotice(t('chat.autoRouteOffline'));
          } else if (result.switched) {
            setRouteNotice(
              t('chat.autoRouteSwitched', {
                from: chosenOption.label,
                to: result.model.label,
              }),
            );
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
            30000,
          );

          if (!res.ok) {
            if (res.status === 401 || res.status === 403) {
              throw new Error(
                'OpenRouter rejected your API key. Please check it in Settings.',
              );
            }
            if (res.status === 429) {
              throw new Error(
                'Rate limit reached on OpenRouter. Wait a moment or switch to Keyless AI.',
              );
            }
            throw new Error(`OpenRouter returned an error (${res.status}).`);
          }

          reply = res.text || 'I could not generate a reply just now. Please try again.';
        }
      }

      receivedReply = reply;
      setStreamedText((shown) => (shown ? reply : ''));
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
      });
      if (speakReplies) speak(reply, assistantRef.id);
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
        });
        setLiveReply(receivedReply.trim());
        if (speakReplies) speak(receivedReply, 'unsaved-reply');
      } else if (!superseded) {
        setInput(text);
        setFailedDraft(text);
        setError(
          e instanceof Error
            ? e.message
            : 'Could not reach the AI service right now. Please try again.',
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

  // The saved message can appear before the save resolves; don't show it twice.
  const lastMessage = sortedMessages[sortedMessages.length - 1];
  const replySaved =
    lastMessage?.role === 'assistant' && lastMessage.content.trim() === streamedText.trim();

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
      });
      setUnsavedReply(null);
    } catch {
      // Still unsaved: the bubble and notice stay for another retry.
    } finally {
      setSavingUnsaved(false);
    }
  };

  const clearChat = async () => {
    if (!uid || !(await confirmDialog('Delete the whole chat history?'))) return;
    stopSpeaking();
    recognitionRef.current?.abort();
    setError('');
    setRouteNotice('');
    setUnsavedReply(null);
    try {
      await clearUserCollection(uid, 'chatMessages');
    } catch {
      setError(
        'Some chat history could not be deleted. Please check your connection and try again.',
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
            Companion
          </span>
          <h1 className="font-display text-xl leading-tight font-medium text-mist-50 sm:text-2xl">
            Reflection chat
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onPanic && (
            <button
              type="button"
              onClick={onPanic}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-glow-400/35 bg-glow-500/15 px-3 text-xs font-medium text-glow-300 hover:bg-glow-500/25 lg:hidden"
            >
              <IconHelp className="h-3.5 w-3.5" />
              Calm space
            </button>
          )}
          {onEmergency && (
            <button
              type="button"
              onClick={onEmergency}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-rosesoft-300/35 bg-rosesoft-300/10 px-3 text-xs font-medium text-rosesoft-300 hover:bg-rosesoft-300/20 lg:hidden"
            >
              <IconHeart className="h-3.5 w-3.5" />
              Reach someone
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowRail((v) => !v)}
            aria-pressed={showRail}
            className="hidden min-h-11 items-center rounded-full border border-night-700/70 px-3.5 text-xs font-medium text-mist-500 hover:text-mist-100 lg:inline-flex"
          >
            {showRail ? 'Hide support panel' : 'Show support panel'}
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearChat}
              className="inline-flex min-h-11 items-center rounded-full border border-night-700/70 px-3.5 text-xs font-medium text-mist-500 hover:text-mist-100"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Main Responsive Chat Workspace */}
      <div
        className={`grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 ${
          showRail ? 'lg:grid-cols-[minmax(0,1fr)_16rem]' : 'lg:grid-cols-[minmax(0,1fr)]'
        }`}
      >
        {/* Chat Column */}
        <div className="card-surface flex min-h-0 min-w-0 flex-col overflow-hidden rounded-3xl">
          {/* Compact Provider & Model Toolbar */}
          <div className="border-b border-night-700/70 px-3 py-2 sm:px-4">
            <p className="mb-1.5 text-[11px] leading-snug text-mist-500">
              {provider === 'keyless'
                ? 'Keyless AI: free, no key needed — can be slow or rate-limited at busy times.'
                : 'My API key: uses your saved OpenRouter key from Settings.'}{' '}
              <span aria-hidden="true">·</span> {t('chat.privacyNote')}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="inline-flex rounded-2xl border border-night-700 bg-night-950/60 p-0.5"
                role="group"
                aria-label="Choose AI provider"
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
                  My API key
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
                    Info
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
                    Settings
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
                aria-label="Choose keyless AI model"
              >
                {allKeylessModels.map((m) => {
                  const selected = m.id === activeKeyless.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => chooseKeylessModel(m.id)}
                      aria-pressed={selected}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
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
                Active: <strong className="text-mist-100">{activeKeyless.label}</strong> —{' '}
                {activeKeyless.note}. If a free model is busy, the chat automatically
                tries the other keyless models, then the{' '}
                <strong className="text-mist-100">Offline CBT Guide</strong> — no need
                to resend.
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
                  Add an OpenRouter key in Settings to use your own key
                </p>
                <p className="text-[11px] text-mist-500">
                  Or tap Keyless AI above to chat immediately without a key.
                </p>
              </div>
              <button
                type="button"
                onClick={onSettings}
                className="shrink-0 rounded-xl bg-glow-400 px-3 py-2 text-xs font-semibold text-on-accent hover:bg-glow-300"
              >
                Settings
              </button>
            </div>
          )}

          {(messagesError || settingsError) && (
            <p className="mx-3 mt-3 rounded-2xl border border-rosesoft-300/25 bg-rosesoft-300/10 px-3.5 py-2 text-xs text-rosesoft-300 sm:mx-4">
              {messagesError
                ? `Could not load your chat history: ${messagesError}`
                : `Could not sync chat settings: ${settingsError}`}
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
                  title="How are you feeling right now?"
                  body="Whether it's a panic wave, anxious thoughts, or a heavy low-energy day, take one slow step here."
                />
                {canSend && (
                  <div className="mx-auto mt-2 max-w-lg space-y-3 text-left">
                    {STARTER_GROUPS.map((grp) => (
                      <div key={grp.group}>
                        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-mist-600">
                          {grp.group}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {grp.items.map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => applyStarter(s)}
                              className="min-h-11 rounded-full border border-glow-400/25 bg-glow-500/10 px-3.5 text-xs font-medium text-glow-300 hover:bg-glow-500/20"
                            >
                              {s}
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
              <div role="status" aria-label="Loading your conversation" className="space-y-3 py-4">
                <SkeletonCard lines={2} />
                <SkeletonCard lines={3} />
              </div>
            )}

            {sortedMessages.map((m, msgIndex) => {
              const isSpeakingThis = speakingId === m.id;
              const isLastAssistant =
                m.role === 'assistant' && msgIndex === sortedMessages.length - 1;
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
                    className={`max-w-[92%] sm:max-w-[85%] rounded-3xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line wrap-anywhere ${
                      m.role === 'user'
                        ? 'rounded-br-lg border border-glow-400/30 bg-glow-500/15 text-mist-50'
                        : 'rounded-bl-lg border border-night-700/60 bg-night-900/70 text-mist-100'
                    }`}
                  >
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-mist-500">
                      {m.role === 'user' ? 'You' : 'Reflection companion'}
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
                                isSpeakingThis ? stopSpeaking() : speak(m.content, m.id)
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-glow-300 hover:text-glow-400"
                              aria-label={
                                isSpeakingThis ? 'Stop spoken reply' : 'Listen to this reply'
                              }
                            >
                              <IconSpeaker className="h-3.5 w-3.5" />
                              {isSpeakingThis ? 'Stop' : 'Listen'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => copyMessage(m.id, m.content)}
                            className="text-xs font-medium text-mist-500 hover:text-mist-100"
                          >
                            {copiedId === m.id ? 'Copied' : 'Copy'}
                          </button>
                          {isLastAssistant && lastUserText && (
                            <button
                              type="button"
                              disabled={sending}
                              onClick={() =>
                                void sendWithOverride(lastUserText, undefined, {
                                  skipUserRecord: true,
                                })
                              }
                              className="text-xs font-medium text-mist-500 hover:text-mist-100 disabled:opacity-50"
                            >
                              Regenerate
                            </button>
                          )}
                        </div>
                      ) : (
                        <span />
                      )}
                      <div
                        className={`flex items-center gap-1 text-[10px] uppercase tracking-wide ${
                          m.role === 'user' ? 'text-glow-300/70' : 'text-mist-600'
                        }`}
                      >
                        <span>{formatDateTime(m.timestamp ?? m.createdAt)}</span>
                        {m.role === 'user' ? <IconSent className="h-3 w-3 opacity-70" /> : null}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {sending && pendingUserText && (
              <div className="flex justify-end" data-testid="pending-user-message">
                <div className="max-w-[92%] sm:max-w-[85%] whitespace-pre-wrap rounded-3xl rounded-br-lg bg-glow-400/90 px-4 py-3 text-sm text-on-accent opacity-80">
                  {pendingUserText}
                </div>
              </div>
            )}

            {sending && streamedText && !replySaved && (
              <div className="flex justify-start" data-testid="streaming-reply">
                <div className="max-w-[92%] sm:max-w-[85%] rounded-3xl rounded-bl-lg border border-night-700/60 bg-night-900/70 px-4 py-3 text-sm leading-relaxed whitespace-pre-line wrap-anywhere text-mist-100">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-mist-500">
                    Reflection companion
                  </p>
                  {streamedText.trim()}
                </div>
              </div>
            )}

            {sending && !streamedText && (
              <div className="flex justify-start">
                <div className="rounded-3xl rounded-bl-lg border border-night-700/60 bg-night-900/70 px-4 py-3 text-sm text-mist-500">
                  <TypingIndicator />
                  <span className="sr-only">
                    Thinking with {provider === 'keyless' ? activeKeyless.label : ownModel}…
                  </span>
                </div>
              </div>
            )}

            {unsavedReply && !sending && (
              <>
                {!unsavedReply.userSaved && !unsavedReply.skipUserRecord && (
                  <div className="flex justify-end" data-testid="unsaved-user-message">
                    <div className="max-w-[92%] sm:max-w-[85%] whitespace-pre-wrap rounded-3xl rounded-br-lg border border-glow-400/30 bg-glow-500/15 px-4 py-3 text-sm text-mist-50">
                      {unsavedReply.userText}
                    </div>
                  </div>
                )}
                <div className="flex justify-start" data-testid="unsaved-reply">
                  <div className="max-w-[92%] sm:max-w-[85%] rounded-3xl rounded-bl-lg border border-night-700/60 bg-night-900/70 px-4 py-3 text-sm leading-relaxed whitespace-pre-line wrap-anywhere text-mist-100">
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-mist-500">
                      Reflection companion
                    </p>
                    {unsavedReply.reply.trim()}
                  </div>
                </div>
                <div
                  role="alert"
                  className="rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 px-3.5 py-2.5 text-xs text-rosesoft-300"
                >
                  <p className="font-semibold">{t('chat.unsavedTitle')}</p>
                  <p className="mt-0.5 leading-relaxed">{t('chat.unsavedBody')}</p>
                  <button
                    type="button"
                    disabled={savingUnsaved}
                    onClick={() => void retrySaveUnsaved()}
                    className="mt-2 rounded-xl border border-glow-400/40 bg-glow-500/15 px-3 py-1.5 font-semibold text-glow-300 disabled:opacity-50"
                  >
                    {savingUnsaved ? t('chat.savingReply') : t('chat.retrySave')}
                  </button>
                </div>
              </>
            )}

            {sending && slowReply && !(streamedText && provider === 'own-key') && (
              <div className="flex justify-start">
                <div className="max-w-[92%] sm:max-w-[85%]">
                  <SlowReplyNotice
                    writing={Boolean(streamedText)}
                    {...(provider === 'keyless'
                      ? {
                          onRetry:
                            nextFallbackModel.backend !== 'local'
                              ? () => retrySlowReply(nextFallbackModel.id)
                              : undefined,
                          retryLabel: `Retry with ${nextFallbackModel.label}`,
                          onOffline: () => retrySlowReply('local:cbt-coach'),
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
              New message ↓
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
                  Close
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
                    key={s}
                    type="button"
                    onClick={() => applyStarter(s)}
                    className="min-h-11 rounded-full border border-glow-400/25 bg-glow-500/10 px-3.5 text-xs text-glow-300"
                  >
                    {s}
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
                    Retry
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Compact Composer */}
          <div className="border-t border-night-700/70 bg-night-950/75 p-2 sm:p-2.5 rounded-b-3xl">
            <div className="flex w-full min-w-0 items-end gap-2">
              <button
                type="button"
                onClick={toggleListening}
                disabled={sending || !canSend || !voiceSupported}
                aria-pressed={listening}
                aria-label={listening ? 'Stop voice input' : 'Start voice input'}
                title={
                  voiceSupported
                    ? listening
                      ? 'Stop voice input'
                      : 'Speak instead of typing'
                    : 'Voice input is not available in this browser'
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
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void sendWithOverride();
                  }
                }}
                placeholder="Write what's on your mind…"
                enterKeyHint="send"
                // Not disabled while sending: disabling the focused
                // textarea closes the mobile keyboard and the layout
                // jump looks like the chat scrolling up. Sending itself
                // is guarded in sendWithOverride.
                disabled={!canSend}
                aria-label="Chat message"
                className="!w-auto min-w-0 flex-1 resize-none overflow-y-auto !rounded-2xl !py-2.5 max-h-32 text-sm"
              />
              <button
                type="button"
                onClick={() => void sendWithOverride()}
                disabled={sending || !canSend || !input.trim()}
                aria-label={sending ? 'Sending' : 'Send'}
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
                    Voice replies {speakReplies ? 'on' : 'off'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPrompts((v) => !v)}
                  className="inline-flex min-h-11 items-center rounded-full border border-night-700 px-3 text-xs font-medium text-mist-500 hover:text-mist-100 lg:hidden"
                >
                  Prompts
                </button>
                {speakingId && (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    className="min-h-11 rounded-full border border-rosesoft-300/40 px-3 text-xs font-medium text-rosesoft-300"
                  >
                    Stop audio
                  </button>
                )}
              </div>
              <span className="truncate">
                {listening
                  ? 'Listening… tap mic to stop'
                  : provider === 'keyless'
                    ? `${activeKeyless.label}`
                    : 'OpenRouter key'}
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
            <h2 className="mb-1.5 font-display text-base text-mist-50">Quick support</h2>
            <p className="mb-3 text-xs leading-relaxed text-mist-500">
              If reading or typing feels hard right now, switch straight to calming actions.
            </p>
            <div className="space-y-2">
              {onPanic && (
                <button
                  type="button"
                  onClick={onPanic}
                  className="flex w-full items-center gap-2.5 rounded-2xl border border-glow-400/30 bg-glow-500/15 px-3 py-2.5 text-left text-xs font-semibold text-glow-300 hover:bg-glow-500/25"
                >
                  <IconGround className="h-4 w-4 shrink-0" />
                  Open Calm Space &amp; Games
                </button>
              )}
              {onEmergency && (
                <button
                  type="button"
                  onClick={onEmergency}
                  className="flex w-full items-center gap-2.5 rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 px-3 py-2.5 text-left text-xs font-semibold text-rosesoft-300 hover:bg-rosesoft-300/20"
                >
                  <IconHeart className="h-4 w-4 shrink-0" />
                  Message Relative / Friend
                </button>
              )}
            </div>
          </Card>

          <Card className="shrink-0 !p-4">
            <h2 className="mb-2 font-display text-base text-mist-50">Starter prompts</h2>
            <div className="space-y-3">
              {STARTER_GROUPS.map((grp) => (
                <div key={grp.group}>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-mist-600">
                    {grp.group}
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {grp.items.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => applyStarter(s)}
                        className="min-h-11 rounded-xl border border-night-700/70 bg-night-950/40 px-3 py-2 text-left text-xs leading-relaxed text-mist-300 hover:border-glow-400/40 hover:text-mist-50"
                      >
                        {s}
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
