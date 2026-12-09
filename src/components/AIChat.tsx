/**
 * AI Chat — a CBT-oriented reflection companion with two provider options:
 * (a) Keyless AI via Pollinations (no key; anonymous rate limits apply,
 * messages go to Pollinations), or (b) the user's own OpenRouter API key
 * (messages go to OpenRouter; the key stays in localStorage unless account
 * sync is enabled, is masked in the UI, and is never sent to Pollinations).
 * The assistant is bounded: supportive CBT coaching only — never diagnoses,
 * never gives medical advice, and NEVER generates/quotes/paraphrases
 * Quranic verses, hadith, or duas.
 */
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import {
  getStoredKey,
  getStoredModel,
  useSyncedSettings,
} from '../hooks/useSyncedSettings';
import { addItem, deleteItem } from '../lib/db';
import {
  getChatProvider,
  setChatProvider,
  type ChatProvider,
} from '../lib/chatProvider';
import { buildChatRequest } from '../lib/chatRequest';
import type { ChatMessage } from '../types';
import { Card, EmptyState, GhostButton, PageHeader, SafetyNote, Screen } from './ui';
import { IconChat, IconCheck, IconKey, IconMic, IconSend, IconSent, IconSpeaker } from './icons';

/** Render a local date and time so older messages are unambiguous. */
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

/** Friendly prompt starters shown when the chat is empty. */
const CHAT_STARTERS = [
  'I feel panicky right now',
  'My heart is racing and I am scared',
  'I keep worrying something bad will happen',
  'Help me challenge an anxious thought',
  'I avoided something today because of fear',
  'Teach me a calming exercise',
];

const SYSTEM_PROMPT = `You are a supportive CBT (cognitive behavioral therapy) reflection companion inside a personal panic-disorder support app. Your role:

- Help the user examine anxious thoughts: ask about the situation, the automatic thought, evidence for and against it, and alternative interpretations.
- Suggest well-established calming skills: slow breathing (in 4, out 6), 5-4-3-2-1 grounding, progressive muscle relaxation, thought labeling, self-compassion.
- Be warm, brief, and practical. Ask one question at a time. Never lecture.
- NEVER diagnose any condition, never give medical advice, never comment on medication, and never claim to know what a physical symptom means.
- NEVER generate, quote, paraphrase, complete, or attribute Quranic verses, hadith, duas, or any religious texts. If the user asks for religious content, gently say you cannot provide religious quotations and suggest they visit the app's Faith Corner, which contains verified content.
- If the user describes a crisis, self-harm, or urges to harm themselves or others, respond with care and urge them to contact a trusted person, a local crisis helpline, or emergency services immediately.
- Encourage professional treatment as a complement to self-help, never as a replacement.
- Do not reinforce reassurance-seeking loops: avoid repeatedly telling the user they are "safe" as a certainty; instead help them tolerate uncertainty and choose valued actions.`;

interface ApiMsg {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/* Minimal Web Speech API types (not in every TS DOM lib version). */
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
}: {
  onSettings: () => void;
}) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const { items: messages, loading, error: messagesError } = useCollection<ChatMessage>(
    uid,
    'chatMessages',
  );
  const { error: settingsError } = useSyncedSettings(uid);

  const [provider, setProvider] = useState<ChatProvider>(() => getChatProvider());
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [speaking, setSpeaking] = useState(false);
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

  const hasKey = getStoredKey().length > 0;
  const canSend = provider === 'keyless' || hasKey;

  const chooseProvider = (next: ChatProvider) => {
    setProvider(next);
    setChatProvider(next);
    setError('');
  };
  const sortedMessages = [...messages].sort(
    (a, b) =>
      (a.timestamp ?? a.createdAt) - (b.timestamp ?? b.createdAt) ||
      a.createdAt - b.createdAt ||
      a.id.localeCompare(b.id),
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  // Grow the composer with its content, up to a sensible maximum height.
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  // Never leave the microphone or spoken reply running after leaving chat.
  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  const stopSpeaking = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeaking(false);
  };

  const speak = (text: string) => {
    if (!speechSupported) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.95;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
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
        setError('Microphone access was blocked. You can allow it in your browser settings, or keep typing.');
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

  const send = async () => {
    const text = input.trim();
    if (!uid || !text || sending) return;
    const key = getStoredKey();
    if (provider === 'own-key' && !key) {
      setError('Add your OpenRouter API key in Settings first, or switch to Keyless AI above.');
      return;
    }
    if (provider === 'keyless' && text.length > 8000) {
      setError('That message is too long for Keyless AI. Please shorten it, or switch to your own API key.');
      return;
    }
    setError('');
    setSending(true);
    setInput('');
    try {
      const now = Date.now();
      // Build a short history window for context, in transcript order.
      // Keyless mode trims harder to stay inside the provider prompt limit,
      // always keeping the safety prompt and the current message.
      let history: ApiMsg[] = sortedMessages
        .slice(provider === 'keyless' ? -8 : -20)
        .map((m) => ({
          role: m.role,
          content:
            provider === 'keyless' && m.content.length > 1500
              ? `${m.content.slice(0, 1500)}…`
              : m.content,
        }));
      if (provider === 'keyless') {
        const budget = 12000 - SYSTEM_PROMPT.length - text.length;
        while (
          history.length > 0 &&
          history.reduce((sum, m) => sum + m.content.length, 0) > budget
        ) {
          history = history.slice(1);
        }
      }
      history.push({ role: 'user', content: text });
      const messages: ApiMsg[] = [{ role: 'system', content: SYSTEM_PROMPT }, ...history];

      // Keyless: Pollinations, prompt in POST body only, built without
      // the own key. Own key: OpenRouter only. See lib/chatRequest.ts.
      const request = buildChatRequest(
        provider,
        key,
        getStoredModel(),
        messages,
        window.location.origin,
      );
      const res = await fetch(request.url, request.init);

      if (!res.ok) {
        if (provider === 'keyless' && (res.status === 402 || res.status === 429)) {
          const retryAfter = res.headers.get('Retry-After');
          const wait = retryAfter ? ` Try again in about ${retryAfter} seconds.` : '';
          throw new Error(
            `Keyless AI is rate-limited right now (free anonymous use is about one message every 45 seconds).${wait} You can wait, or switch to your own API key above.`,
          );
        }
        if (provider === 'keyless' && res.status === 413) {
          throw new Error(
            'That conversation is too long for Keyless AI. Clear the chat, shorten your message, or switch to your own API key.',
          );
        }
        if (provider === 'own-key' && (res.status === 401 || res.status === 403)) {
          throw new Error(
            'The API key was rejected. Check it in Settings — it must be a valid OpenRouter key.',
          );
        }
        if (provider === 'own-key' && res.status === 429) {
          throw new Error(
            'Rate limit reached on OpenRouter. Wait a moment and try again.',
          );
        }
        throw new Error(
          provider === 'keyless'
            ? `Keyless AI is unavailable right now (${res.status}). Please wait and try again, or switch to your own API key.`
            : `OpenRouter returned an error (${res.status}).`,
        );
      }

      const data = await res.json().catch(() => null);
      const rawReply = data?.choices?.[0]?.message?.content;
      // AI text is rendered as plain text; cap oversized payloads too.
      const reply: string =
        (typeof rawReply === 'string' ? rawReply.trim().slice(0, 12000) : '') || 'I could not generate a reply just now. Please try again.';
      // Save only after a successful reply, so retrying a failed send does
      // not duplicate the user's message in the saved history.
      await addItem(uid, 'chatMessages', {
        role: 'user',
        content: text,
        timestamp: now,
      });
      await addItem(uid, 'chatMessages', {
        role: 'assistant',
        content: reply,
        timestamp: Date.now(),
      });
      if (speakReplies) speak(reply);
    } catch (e) {
      // Restore the draft so the user can retry without retyping.
      setInput(text);
      setError(
        e instanceof Error
          ? e.message
          : provider === 'keyless'
            ? 'Could not reach Keyless AI. Check your connection, wait a moment, or switch to your own API key.'
            : 'Could not reach the AI service. Check your connection.',
      );
    } finally {
      setSending(false);
    }
  };

  const clearChat = async () => {
    if (!uid || !window.confirm('Delete the whole chat history?')) return;
    stopSpeaking();
    recognitionRef.current?.abort();
    setError('');
    try {
      // Delete one by one (simple and safe for a personal app).
      for (const m of messages) {
        await deleteItem(uid, 'chatMessages', m.id);
      }
    } catch {
      setError('Some chat history could not be deleted. Please check your connection and try again.');
    }
  };

  return (
    <Screen className="flex flex-col min-h-dvh">
      <PageHeader
        kicker="Companion"
        title="Reflection chat"
        sub="A CBT reflection companion. Not a therapist, not medical advice."
        action={
          messages.length > 0 ? (
            <button onClick={clearChat} className="inline-flex min-h-11 items-center px-2 text-xs text-mist-600 shrink-0 mt-2">
              Clear
            </button>
          ) : undefined
        }
      />

      <Card className="mb-4 !p-4">
        <p className="mb-2 text-sm font-medium text-mist-50">AI provider</p>
        <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Choose AI provider">
          <button
            type="button"
            onClick={() => chooseProvider('keyless')}
            aria-pressed={provider === 'keyless'}
            className={`rounded-2xl border p-3 text-left ${
              provider === 'keyless'
                ? 'border-glow-400/50 bg-glow-500/15'
                : 'border-white/10 hover:bg-white/5'
            }`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-mist-50">Keyless AI</span>
              {provider === 'keyless' && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-glow-400/40 bg-glow-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-glow-300">
                  <IconCheck className="h-3 w-3" /> Selected
                </span>
              )}
            </span>
            <span className="mt-1 block text-xs leading-relaxed text-mist-500">
              No key needed. Messages go to Pollinations. Free anonymous use is
              slow and rate-limited (about one message every 45 seconds), so
              replies may wait or fail — then try again or use your own key.
            </span>
          </button>
          <button
            type="button"
            onClick={() => chooseProvider('own-key')}
            aria-pressed={provider === 'own-key'}
            className={`rounded-2xl border p-3 text-left ${
              provider === 'own-key'
                ? 'border-glow-400/50 bg-glow-500/15'
                : 'border-white/10 hover:bg-white/5'
            }`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-mist-50">My own API key</span>
              {provider === 'own-key' && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-glow-400/40 bg-glow-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-glow-300">
                  <IconCheck className="h-3 w-3" /> Selected
                </span>
              )}
            </span>
            <span className="mt-1 block text-xs leading-relaxed text-mist-500">
              Uses your OpenRouter key from Settings. Messages go to
              OpenRouter with your key, usually faster and more reliable.
            </span>
          </button>
        </div>
      </Card>

      {provider === 'own-key' && !hasKey && (
        <Card className="mb-4 !p-4">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-glow-400/20 bg-glow-500/10 text-glow-300">
              <IconKey className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-mist-50">Add an OpenRouter key to send messages</p>
              <p className="mt-0.5 text-xs leading-relaxed text-mist-500">
                Your saved chat history remains available. Add a key in Settings to continue chatting.
              </p>
            </div>
            <button
              onClick={onSettings}
              className="shrink-0 rounded-xl bg-glow-400 px-3 py-2 text-xs font-semibold text-night-950 hover:bg-glow-300"
            >
              Settings
            </button>
          </div>
        </Card>
      )}

      {(messagesError || settingsError) && (
        <p className="mb-3 rounded-2xl border border-rosesoft-300/25 bg-rosesoft-300/10 px-3.5 py-2.5 text-sm text-rosesoft-300">
          {messagesError
            ? `Could not load your chat history: ${messagesError}`
            : `Could not sync chat settings: ${settingsError}`}
        </p>
      )}

      <div className="mb-4 flex-1 space-y-3">
        <div className="max-h-[55dvh] min-h-[35dvh] space-y-3 overflow-y-auto rounded-3xl border border-white/5 bg-night-900/30 p-3 sm:p-5">
          {sortedMessages.length === 0 && !loading && (
            <div className="text-center">
              <EmptyState
                icon={<IconChat className="w-5 h-5" />}
                title="How are you feeling right now?"
                body="Tell me what is on your mind, and we will look at it together — one small step at a time."
              />
              {canSend && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {CHAT_STARTERS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setInput(s)}
                      className="rounded-full border border-glow-400/25 bg-glow-500/10 px-3.5 py-1.5 text-xs font-medium text-glow-300 hover:bg-glow-500/20"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {loading && sortedMessages.length === 0 && (
            <div className="flex justify-center py-6">
              <div className="h-7 w-7 rounded-full border-2 border-glow-400/30 border-t-glow-400 animate-spin" />
            </div>
          )}
          {sortedMessages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-line wrap-anywhere ${
                  m.role === 'user'
                    ? 'bg-glow-400/15 border border-glow-400/25 text-mist-50 rounded-br-md'
                    : 'bg-night-800/70 border border-white/5 text-mist-100 rounded-bl-md'
                }`}
              >
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider opacity-70">
                  {m.role === 'user' ? 'You' : 'Reflection companion'}
                </p>
                {m.content}
                {m.role === 'assistant' && speechSupported && (
                  <button
                    type="button"
                    onClick={() => (speaking ? stopSpeaking() : speak(m.content))}
                    className="mt-2 flex items-center gap-1.5 text-xs font-medium text-glow-300 hover:text-glow-400"
                    aria-label={speaking ? 'Stop spoken reply' : 'Listen to this reply'}
                  >
                    <IconSpeaker className="h-3.5 w-3.5" />
                    {speaking ? 'Stop' : 'Listen'}
                  </button>
                )}
                <div
                  className={`mt-1.5 flex items-center justify-end gap-1 text-[10px] uppercase tracking-wide ${
                    m.role === 'user' ? 'text-glow-300/70' : 'text-mist-600'
                  }`}
                >
                  <span>{formatDateTime(m.timestamp ?? m.createdAt)}</span>
                  {m.role === 'user' ? <IconSent className="w-3 h-3 opacity-70" /> : null}
                </div>
              </div>
            </div>
          ))}
          {sending && (
            <div className="flex justify-start">
              <div className="bg-night-800/70 border border-white/5 rounded-2xl px-4 py-2.5 text-sm text-mist-500">
                Thinking…
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-rosesoft-300 bg-rosesoft-300/10 border border-rosesoft-300/25 rounded-2xl px-3.5 py-2.5 mb-3">
          {error}
        </p>
      )}

      <div className="sticky bottom-[calc(5.4rem+env(safe-area-inset-bottom))] z-30 box-border w-full max-w-full overflow-hidden rounded-3xl border border-white/10 bg-night-950/95 p-3 pb-2 shadow-xl backdrop-blur lg:bottom-4">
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
            className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl border disabled:opacity-50 ${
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
                send();
              }
            }}
            placeholder="Write what's on your mind…"
            disabled={sending || !canSend}
            aria-label="Chat message"
            className="!w-auto min-w-0 flex-1 resize-none overflow-y-auto !py-3.5 max-h-40"
          />
          <button
            onClick={send}
            disabled={sending || !canSend || !input.trim()}
            aria-label={sending ? 'Sending' : 'Send'}
            aria-busy={sending}
            className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-glow-400 text-night-950 hover:bg-glow-300 disabled:opacity-50"
          >
            {sending ? (
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-night-950/30 border-t-night-950" />
            ) : (
              <IconSend className="w-5 h-5" />
            )}
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {sending && (
            <p className="text-[11px] leading-relaxed text-glow-300" role="status">
              {provider === 'keyless'
                ? 'Sending… Keyless AI is free and can be slow, so this may take a moment.'
                : 'Sending…'}
            </p>
          )}
          {speechSupported && (
            <button
              type="button"
              aria-pressed={speakReplies}
              onClick={() => {
                if (speakReplies) stopSpeaking();
                setSpeakReplies(!speakReplies);
              }}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
                speakReplies
                  ? 'border-glow-400/50 bg-glow-500/20 text-glow-300'
                  : 'border-white/10 text-mist-500 hover:text-mist-300'
              }`}
            >
              <IconSpeaker className="h-3.5 w-3.5" />
              Voice replies {speakReplies ? 'on' : 'off'}
            </button>
          )}
          {speaking && (
            <button
              type="button"
              onClick={stopSpeaking}
              className="rounded-full border border-rosesoft-300/40 px-3 py-1.5 text-xs font-medium text-rosesoft-300"
            >
              Stop speaking
            </button>
          )}
          <p className="text-[11px] leading-relaxed text-mist-600" role="status">
            {listening
              ? 'Listening… tap the microphone again to stop, then review the text before sending.'
              : voiceSupported
                ? 'Voice is opt-in push-to-talk. The app does not record or store audio; your browser may process speech to text, and only the text you send is saved.'
                : 'Voice input is not available in this browser. Typing still works as usual.'}
          </p>
        </div>
        <GhostButton onClick={onSettings} className="mt-2 !py-1.5 !text-xs">
          {hasKey ? 'Change API key / model in Settings' : 'Add your own API key in Settings'}
        </GhostButton>
      </div>

      <SafetyNote compact />
    </Screen>
  );
}
