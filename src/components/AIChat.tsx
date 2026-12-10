/**
 * AI Chat — a CBT-oriented reflection companion supporting:
 * (a) Keyless AI via multiple free CORS models (LLM7 & Pollinations) plus
 *     an instant on-device Offline CBT Guide fallback, or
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
import { buildKeylessChatRequest, buildChatRequest } from '../lib/chatRequest';
import { generateLocalCbtReply } from '../lib/localCbtCoach';
import type { ChatMessage } from '../types';
import { Card, EmptyState, PageHeader, SafetyNote, Screen } from './ui';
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
  const [error, setError] = useState('');
  const [failedDraft, setFailedDraft] = useState('');
  const [showPrompts, setShowPrompts] = useState(false);
  const [showModelInfo, setShowModelInfo] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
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
  };

  const chooseKeylessModel = (id: string) => {
    setKeylessModelState(id);
    setKeylessModelId(id);
    setError('');
  };

  const sortedMessages = useMemo(
    () =>
      [...messages].sort(
        (a, b) =>
          (a.timestamp ?? a.createdAt) - (b.timestamp ?? b.createdAt) ||
          a.createdAt - b.createdAt ||
          a.id.localeCompare(b.id),
      ),
    [messages],
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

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
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.95;
    utterance.onend = () => setSpeakingId((cur) => (cur === id ? null : cur));
    utterance.onerror = () => setSpeakingId((cur) => (cur === id ? null : cur));
    setSpeakingId(id);
    window.speechSynthesis.speak(utterance);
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
  ) => {
    const text = (overrideText ?? input).trim();
    if (!uid || !text || sending) return;

    const chosenOption = overrideKeylessId
      ? resolveKeylessModel(overrideKeylessId, liveExtraModels)
      : activeKeyless;
    const key = getStoredKey();

    if (provider === 'own-key' && !key) {
      setError('Add your OpenRouter API key in Settings first, or switch to Keyless AI.');
      return;
    }
    if (provider === 'keyless' && chosenOption.backend !== 'local' && text.length > 8000) {
      setError('That message is too long for free Keyless AI. Shorten it, use Offline CBT Guide, or switch to your own API key.');
      return;
    }

    setError('');
    setFailedDraft('');
    setSending(true);
    setInput('');
    setShowPrompts(false);

    try {
      const now = Date.now();
      let reply = '';

      if (provider === 'keyless' && chosenOption.backend === 'local') {
        reply = generateLocalCbtReply(text);
      } else {
        let history: ApiMsg[] = sortedMessages
          .slice(provider === 'keyless' ? -10 : -20)
          .map((m) => ({
            role: m.role,
            content:
              provider === 'keyless' && m.content.length > 1500
                ? `${m.content.slice(0, 1500)}…`
                : m.content,
          }));

        if (provider === 'keyless') {
          const budget = 14000 - SYSTEM_PROMPT.length - text.length;
          while (
            history.length > 0 &&
            history.reduce((sum, m) => sum + m.content.length, 0) > budget
          ) {
            history = history.slice(1);
          }
        }
        history.push({ role: 'user', content: text });
        const apiMessages: ApiMsg[] = [{ role: 'system', content: SYSTEM_PROMPT }, ...history];

        const request =
          provider === 'keyless'
            ? buildKeylessChatRequest(chosenOption, apiMessages)
            : buildChatRequest(
                'own-key',
                key,
                getStoredModel(),
                apiMessages,
                window.location.origin,
              );

        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 30000);
        const res = await fetch(request.url, {
          ...request.init,
          signal: controller.signal,
        });
        window.clearTimeout(timeout);

        if (!res.ok) {
          if (provider === 'keyless' && (res.status === 402 || res.status === 429)) {
            const retryAfter = res.headers.get('Retry-After');
            const wait = retryAfter ? ` Try again in ~${retryAfter}s,` : '';
            throw new Error(
              `${chosenOption.label} hit its free rate limit right now.${wait} Switch to another keyless model or use Offline CBT Guide below.`,
            );
          }
          if (provider === 'keyless' && res.status === 413) {
            throw new Error(
              'This conversation is too long for this free model. Clear chat, use Offline CBT Guide, or switch models.',
            );
          }
          if (provider === 'own-key' && (res.status === 401 || res.status === 403)) {
            throw new Error(
              'OpenRouter rejected your API key. Please check it in Settings.',
            );
          }
          if (provider === 'own-key' && res.status === 429) {
            throw new Error(
              'Rate limit reached on OpenRouter. Wait a moment or switch to Keyless AI.',
            );
          }
          throw new Error(
            provider === 'keyless'
              ? `${chosenOption.label} is temporarily unavailable (${res.status}). Try another keyless model or Offline CBT Guide.`
              : `OpenRouter returned an error (${res.status}).`,
          );
        }

        const data = await res.json().catch(() => null);
        const rawReply = data?.choices?.[0]?.message?.content;
        reply =
          (typeof rawReply === 'string' ? rawReply.trim().slice(0, 12000) : '') ||
          'I could not generate a reply just now. Please try again.';
      }

      await addItem(uid, 'chatMessages', {
        role: 'user',
        content: text,
        timestamp: now,
      });
      const assistantRef = await addItem(uid, 'chatMessages', {
        role: 'assistant',
        content: reply,
        timestamp: Date.now(),
      });
      if (speakReplies) speak(reply, assistantRef.id);
    } catch (e) {
      setInput(text);
      setFailedDraft(text);
      setError(
        e instanceof Error
          ? e.message
          : 'Could not reach the AI service right now. You can retry with another model or Offline CBT Guide.',
      );
    } finally {
      setSending(false);
    }
  };

  const nextFallbackModel = useMemo(() => {
    const others = allKeylessModels.filter(
      (m) => m.id !== activeKeyless.id && m.backend !== 'local',
    );
    return others[0] ?? KEYLESS_MODELS[KEYLESS_MODELS.length - 1];
  }, [allKeylessModels, activeKeyless.id]);

  const clearChat = async () => {
    if (!uid || !window.confirm('Delete the whole chat history?')) return;
    stopSpeaking();
    recognitionRef.current?.abort();
    setError('');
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

  return (
    <Screen className="flex h-[calc(100dvh-5.6rem-env(safe-area-inset-bottom))] flex-col !pt-4 !pb-2 lg:h-dvh lg:!pt-6 lg:!pb-5">
      {/* Compact Header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <PageHeader
            kicker="Companion"
            title="Reflection chat"
            className="!mb-0"
          />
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
          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearChat}
              className="inline-flex min-h-11 items-center rounded-full border border-white/10 px-3 text-xs font-medium text-mist-500 hover:text-mist-100"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Main Responsive Chat Workspace */}
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_18.5rem]">
        {/* Chat Column */}
        <div className="flex min-h-0 flex-col rounded-3xl border border-night-700/80 bg-night-900/45 shadow-[0_10px_40px_rgba(0,0,0,0.12)]">
          {/* Compact Provider & Model Toolbar */}
          <div className="border-b border-night-700/70 px-3 py-2.5 sm:px-4">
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
                  className={`min-h-9 rounded-xl px-3 text-xs font-semibold transition-colors ${
                    provider === 'keyless'
                      ? 'bg-glow-400 text-night-950 shadow-sm'
                      : 'text-mist-500 hover:text-mist-100'
                  }`}
                >
                  Keyless AI
                </button>
                <button
                  type="button"
                  onClick={() => chooseProvider('own-key')}
                  aria-pressed={provider === 'own-key'}
                  className={`min-h-9 rounded-xl px-3 text-xs font-semibold transition-colors ${
                    provider === 'own-key'
                      ? 'bg-glow-400 text-night-950 shadow-sm'
                      : 'text-mist-500 hover:text-mist-100'
                  }`}
                >
                  My API key
                </button>
              </div>

              {provider === 'keyless' ? (
                <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
                  <label className="sr-only" htmlFor="keyless-model-select">
                    Choose keyless AI model
                  </label>
                  <select
                    id="keyless-model-select"
                    value={activeKeyless.id}
                    onChange={(e) => chooseKeylessModel(e.target.value)}
                    className="!w-auto min-w-0 max-w-[14.5rem] !rounded-xl !py-1.5 !pl-3 !pr-7 text-xs font-medium"
                  >
                    {allKeylessModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.badge})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setShowModelInfo((v) => !v)}
                    aria-expanded={showModelInfo}
                    className="hidden sm:inline-flex min-h-9 items-center rounded-xl border border-night-700 px-2.5 text-[11px] font-medium text-mist-500 hover:text-mist-100"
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

            {/* Quick Keyless Model Pills for 1-tap switching on phone & desktop */}
            {provider === 'keyless' && (
              <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5">
                {allKeylessModels.map((m) => {
                  const selected = m.id === activeKeyless.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => chooseKeylessModel(m.id)}
                      aria-pressed={selected}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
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
                {activeKeyless.note}. If one free model is busy, pick another pill above or
                switch to <strong className="text-mist-100">Offline CBT Guide</strong> for
                instant zero-limit replies.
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
                className="shrink-0 rounded-xl bg-glow-400 px-3 py-2 text-xs font-semibold text-night-950 hover:bg-glow-300"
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

          {/* Scrollable Message Transcript */}
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3 sm:px-5 sm:py-4">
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
                              className="rounded-full border border-glow-400/25 bg-glow-500/10 px-3 py-1.5 text-xs font-medium text-glow-300 hover:bg-glow-500/20"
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
              <div className="flex justify-center py-8">
                <div className="h-7 w-7 animate-spin rounded-full border-2 border-glow-400/30 border-t-glow-400" />
              </div>
            )}

            {sortedMessages.map((m) => {
              const isSpeakingThis = speakingId === m.id;
              return (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-line wrap-anywhere ${
                      m.role === 'user'
                        ? 'rounded-br-md border border-glow-400/25 bg-glow-400/15 text-mist-50'
                        : 'rounded-bl-md border border-night-700/70 bg-night-800/80 text-mist-100'
                    }`}
                  >
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider opacity-70">
                      {m.role === 'user' ? 'You' : 'Reflection companion'}
                    </p>
                    {m.content}
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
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

            {sending && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-md border border-night-700/70 bg-night-800/80 px-4 py-2.5 text-sm text-mist-500">
                  Thinking with {provider === 'keyless' ? activeKeyless.label : ownModel}…
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Mobile Quick Prompts Drawer (when toggled) */}
          {showPrompts && (
            <div className="border-t border-night-700/70 bg-night-950/80 px-3 py-2.5 lg:hidden">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-mist-500">
                  Quick prompts
                </span>
                <button
                  type="button"
                  onClick={() => setShowPrompts(false)}
                  className="text-xs text-glow-300"
                >
                  Close
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                {STARTER_GROUPS.flatMap((g) => g.items).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => applyStarter(s)}
                    className="rounded-full border border-glow-400/25 bg-glow-500/10 px-3 py-1 text-xs text-glow-300"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Error Banner with 1-Tap Recovery */}
          {error && (
            <div
              role="alert"
              className="mx-3 mb-2 rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 px-3.5 py-2.5 text-xs text-rosesoft-300 sm:mx-4"
            >
              <p className="leading-relaxed">{error}</p>
              {provider === 'keyless' && failedDraft && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {nextFallbackModel.backend !== 'local' && (
                    <button
                      type="button"
                      onClick={() => {
                        chooseKeylessModel(nextFallbackModel.id);
                        void sendWithOverride(failedDraft, nextFallbackModel.id);
                      }}
                      className="rounded-xl border border-glow-400/40 bg-glow-500/15 px-3 py-1.5 font-semibold text-glow-300"
                    >
                      Retry with {nextFallbackModel.label}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      chooseKeylessModel('local:cbt-coach');
                      void sendWithOverride(failedDraft, 'local:cbt-coach');
                    }}
                    className="rounded-xl border border-night-600 bg-night-900 px-3 py-1.5 font-semibold text-mist-100"
                  >
                    Use Offline CBT Guide now
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Compact Composer */}
          <div className="border-t border-night-700/70 bg-night-950/75 p-2.5 sm:p-3 rounded-b-3xl">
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
                disabled={sending || !canSend}
                aria-label="Chat message"
                className="!w-auto min-w-0 flex-1 resize-none overflow-y-auto !rounded-2xl !py-2.5 max-h-32 text-sm"
              />
              <button
                type="button"
                onClick={() => void sendWithOverride()}
                disabled={sending || !canSend || !input.trim()}
                aria-label={sending ? 'Sending' : 'Send'}
                aria-busy={sending}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-glow-400 text-night-950 hover:bg-glow-300 disabled:opacity-45"
              >
                {sending ? (
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-night-950/30 border-t-night-950" />
                ) : (
                  <IconSend className="h-5 w-5" />
                )}
              </button>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-mist-600">
              <div className="flex flex-wrap items-center gap-2">
                {speechSupported && (
                  <button
                    type="button"
                    aria-pressed={speakReplies}
                    onClick={() => {
                      if (speakReplies) stopSpeaking();
                      setSpeakReplies(!speakReplies);
                    }}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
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
                  className="inline-flex items-center rounded-full border border-night-700 px-2.5 py-1 text-[11px] font-medium text-mist-500 hover:text-mist-100 lg:hidden"
                >
                  Prompts
                </button>
                {speakingId && (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    className="rounded-full border border-rosesoft-300/40 px-2.5 py-1 text-[11px] font-medium text-rosesoft-300"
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

        {/* Desktop Side Helper Rail (Uses full desktop width effectively) */}
        <aside className="hidden min-h-0 flex-col gap-3 overflow-y-auto lg:flex">
          <Card className="!p-4">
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

          <Card className="!p-4 flex-1">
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
                        className="rounded-xl border border-night-700/80 bg-night-950/40 px-3 py-2 text-left text-xs text-mist-300 hover:border-glow-400/40 hover:text-mist-50"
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
      </div>
    </Screen>
  );
}
