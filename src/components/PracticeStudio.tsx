/**
 * Practice studio — synchronized audio + transcript meditations,
 * step-by-step spoken technique guidance with timers, and calming games.
 * Every completed session is counted by local date.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import { addItem, deleteItem, updateItem } from '../lib/db';
import type { ExposureStep, PracticeSession } from '../types';
import { MEDITATIONS, type Meditation } from '../data/meditations';
import { MEDITATIONS_BN } from '../data/meditationsBn';
import {
  bnMeditationAudioSrc,
  enMeditationAudioSrc,
  bnTechniqueAudioSrc,
  primeAudioElement,
  resolveBnAudioSrc,
} from '../data/bnAudio';
import { pickVoice, splitSentences } from '../lib/speech';
import { preferredScrollBehavior } from '../lib/scroll';
import {
  TECHNIQUES,
  TECHNIQUE_CATEGORIES,
  type Technique,
  type TechniqueCategory,
} from '../data/techniques';
import CalmGames, { type CalmGameSessionResult } from './CalmGames';
import CalmRehearsal from './CalmRehearsal';
import WakeLockToggle from './WakeLockToggle';
import {
  GAME_LABELS,
  GAME_SESSIONS_EVENT,
  appendGuestGameSession,
  gameDayKey,
  gameIdFromTechniqueId,
  gameTechniqueId,
  loadGuestGameSessions,
  type GameSessionRecord,
} from '../lib/gameSessions';
import DramaTriangleGame from './DramaTriangleGame';
import { AdminNoteCards } from './AdminNoteCards';
import { useSiteContent } from '../hooks/useSiteContent';
import { Card, Chip, EmptyState, Field, GhostButton, LoadErrorNotice, PageHeader, PrimaryButton, SafetyNote, Screen, SectionTitle, confirmDialog } from './ui';
import { IconLeaf, IconHeadphones, IconSearch } from './icons';
import { useLanguage } from '../i18n/LanguageContext';
import { formatScaleValue } from '../i18n/format';
import { localeForLanguage } from '../i18n/format';
import {
  CopingCapturePrompt,
  CopingEffectivenessDashboard,
  CopingPreRating,
} from './CopingEffectiveness';
import type { CopingKind } from '../lib/copingEffectiveness';

function dayKey(date: Date) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function sessionDay(session: PracticeSession) {
  return session.practicedOn?.slice(0, 10) ?? dayKey(new Date(session.createdAt));
}

function fmtClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Find the active cue index for a given playback position. */
export function activeCueIndex(cues: number[], currentTime: number): number {
  let idx = 0;
  for (let i = 0; i < cues.length; i += 1) {
    if (currentTime + 0.15 >= cues[i]) idx = i;
    else break;
  }
  return idx;
}

/** Synchronized Meditation Card: MP3 playback + live highlighted, clickable transcript. */
function SyncedMeditationCard({
  meditation: m,
  todayCount,
  totalCount,
  history,
  onSavePractice,
  preRating = null,
  onPreRatingChange,
}: {
  meditation: Meditation;
  todayCount: number;
  totalCount: number;
  history: [string, number][];
  onSavePractice: () => void;
  /** Optional in-memory before rating (never persisted alone). */
  preRating?: number | null;
  onPreRatingChange?: (v: number | null) => void;
}) {
  const { tr, language } = useLanguage();
  const transcriptListRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [autoFollow, setAutoFollow] = useState(true);
  // Bangla mode: pre-generated Bangla MP3 per paragraph (public/audio/bn/),
  // so audio plays on any device; bn-BD device TTS is only a fallback if
  // an MP3 fails to load. English keeps its MP3.
  const bn = language === 'bn' ? MEDITATIONS_BN[m.id] : undefined;
  const transcript = bn ? bn.transcript : m.transcript;
  const title = bn ? bn.title : m.title;
  const description = bn ? bn.description : m.description;
  const ttsSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [ttsStatus, setTtsStatus] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [ttsIdx, setTtsIdx] = useState(0);
  const [rate, setRate] = useState(0.9);
  const generationRef = useRef(0);
  const bnAudioRef = useRef<HTMLAudioElement>(null);
  const bnTimerRef = useRef<number | null>(null);
  const [bnMode, setBnMode] = useState<'mp3' | 'tts'>('mp3');
  const [bnAudioError, setBnAudioError] = useState(false);
  const rateRef = useRef(rate);
  rateRef.current = rate;

  const stopTts = () => {
    generationRef.current += 1;
    if (bnTimerRef.current !== null) window.clearTimeout(bnTimerRef.current);
    bnAudioRef.current?.pause();
    if (ttsSupported) window.speechSynthesis.cancel();
    setTtsStatus('idle');
  };

  const playBnMp3From = (startIdx: number) => {
    const audio = bnAudioRef.current;
    if (!audio) return;
    const generation = ++generationRef.current;
    if (bnTimerRef.current !== null) window.clearTimeout(bnTimerRef.current);
    if (ttsSupported) window.speechSynthesis.cancel();
    setBnMode('mp3');
    setBnAudioError(false);
    setShowTranscript(true);
    setTtsIdx(startIdx);
    setTtsStatus('playing');
    // Unlock playback inside the tap gesture, before the async decode.
    let awaitingRealSrc = true;
    primeAudioElement(audio);
    audio.playbackRate = rateRef.current;
    audio.onended = () => {
      if (generation !== generationRef.current) return;
      if (awaitingRealSrc) return;
      if (startIdx + 1 >= transcript.length) {
        setTtsStatus('idle');
        setTtsIdx(0);
        setShowTranscript(false);
        onSavePractice();
        return;
      }
      // A calm pause between paragraphs.
      bnTimerRef.current = window.setTimeout(() => {
        if (generation === generationRef.current) playBnMp3From(startIdx + 1);
      }, 800);
    };
    audio.onerror = () => {
      if (generation !== generationRef.current) return;
      if (awaitingRealSrc) return;
      // MP3 missing/unreachable: fall back to device Bangla voice if any.
      if (bn && pickVoice(window.speechSynthesis?.getVoices() ?? [], 'bn-BD')) {
        speakBnFrom(startIdx);
      } else {
        setBnAudioError(true);
        setTtsStatus('idle');
      }
    };
    resolveBnAudioSrc(bn ? bnMeditationAudioSrc(m.id, startIdx) : enMeditationAudioSrc(m.id, startIdx))
      .then((url) => {
        if (generation !== generationRef.current) return;
        awaitingRealSrc = false;
        audio.src = url;
        audio.playbackRate = rateRef.current;
        return audio.play();
      })
      .catch(() => audio.onerror?.(new Event('error')));
  };

  const playBnFrom = (idx: number) => playBnMp3From(idx);

  // Language switch / unmount: never keep speaking the other language.
  useEffect(() => {
    return () => {
      generationRef.current += 1;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window)
        window.speechSynthesis.cancel();
    };
  }, [language]);

  const speakBnFrom = (startIdx: number) => {
    if (!bn || !ttsSupported) return;
    setBnMode('tts');
    const voice = pickVoice(window.speechSynthesis.getVoices(), 'bn-BD');
    if (!voice) return; // honest notice is shown; never read Bangla in English voice
    const generation = ++generationRef.current;
    window.speechSynthesis.cancel();
    setShowTranscript(true);
    const speakSentence = (paraIdx: number, sentences: string[], sentIdx: number) => {
      if (generation !== generationRef.current) return;
      if (paraIdx >= bn.transcript.length) {
        setTtsStatus('idle');
        setTtsIdx(0);
        setShowTranscript(false);
        onSavePractice();
        return;
      }
      if (sentIdx >= sentences.length) {
        speakSentence(paraIdx + 1, splitSentences(bn.transcript[paraIdx + 1] ?? ''), 0);
        return;
      }
      setTtsIdx(paraIdx);
      setTtsStatus('playing');
      const utterance = new SpeechSynthesisUtterance(sentences[sentIdx]);
      utterance.lang = 'bn-BD';
      utterance.voice = voice;
      utterance.rate = rateRef.current;
      utterance.onend = () => speakSentence(paraIdx, sentences, sentIdx + 1);
      utterance.onerror = (event) => {
        if (event.error === 'interrupted' || event.error === 'canceled') return;
        speakSentence(paraIdx, sentences, sentIdx + 1);
      };
      window.speechSynthesis.speak(utterance);
    };
    speakSentence(startIdx, splitSentences(bn.transcript[startIdx] ?? ''), 0);
  };

  const activeIdx = ttsIdx;
  const isPlaying = ttsStatus === 'playing';
  const showLiveSync = isPlaying || ttsStatus === 'paused' || showTranscript;

  useEffect(() => {
    if (!isPlaying || !autoFollow || !showTranscript) return;
    const container = transcriptListRef.current;
    const activeEl = activeLineRef.current;
    if (!container || !activeEl) return;
    const top = Math.max(
      0,
      activeEl.offsetTop - container.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2,
    );
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ top, behavior: preferredScrollBehavior() });
    } else {
      container.scrollTop = top;
    }
  }, [activeIdx, isPlaying, autoFollow, showTranscript]);

  const jumpToCue = (idx: number) => playBnFrom(idx);

  return (
    <Card className="flex flex-col">
      <div className="mb-1 flex items-start justify-between gap-2">
        <div>
          <h3 lang={bn ? 'bn' : undefined} className={`font-semibold text-mist-100 ${bn ? 'font-bengali' : ''}`}>{title}</h3>
          <p className="text-xs text-mist-600">
            {tr(`${m.minutes} min`, `${m.minutes} মিনিট`)}{` · ${ttsIdx + 1}/${transcript.length}`}
          </p>
        </div>
        <span className="rounded-full border border-glow-400/30 bg-glow-500/10 px-2.5 py-0.5 text-xs font-medium text-glow-300">
          {isPlaying ? tr('Playing synced', 'সিঙ্ক করে চলছে') : tr('Audio + transcript', 'অডিও + ট্রান্সক্রিপ্ট')}
        </span>
      </div>

      <div className="mb-2 flex items-center justify-between gap-3 text-xs text-mist-500">
        <span>{tr(`Practiced today: ${todayCount}`, `আজ অনুশীলন: ${todayCount}`)}</span>
        <span>{tr(`Total: ${totalCount}`, `মোট: ${totalCount}`)}</span>
      </div>

      <p lang={bn ? 'bn' : undefined} className={`mb-3 text-sm leading-relaxed text-mist-500 ${bn ? 'font-bengali' : ''}`}>{description}</p>

      {onPreRatingChange && (
        <CopingPreRating value={preRating} onChange={onPreRatingChange} />
      )}

      {(
        <div className="mb-3">
          <audio ref={bnAudioRef} preload="none" className="hidden" aria-hidden="true" />
          {bnAudioError && (
            <p className="mb-2 text-sm leading-relaxed text-mist-300" role="note">
              {tr(
                'Audio could not load just now. The full transcript is below — please check your connection and try Play again.',
                'বাংলা অডিও এখন লোড করা যায়নি। পুরো বাংলা ট্রান্সক্রিপ্ট নিচে আছে — সংযোগ দেখে আবার চালান চাপুন।',
              )}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {ttsStatus === 'idle' && (
              <button type="button" onClick={() => playBnFrom(ttsIdx)} className="min-h-11 rounded-full bg-glow-500/30 px-5 font-semibold text-glow-300 ring-1 ring-glow-400/50 hover:bg-glow-500/40">
                ▶ {tr('Play', 'চালান')}
              </button>
            )}
            {ttsStatus === 'playing' && (
              <button type="button" onClick={() => { if (bnMode === 'mp3') bnAudioRef.current?.pause(); else window.speechSynthesis.pause(); setTtsStatus('paused'); }} className="min-h-11 rounded-full bg-glow-500/30 px-5 font-semibold text-glow-300 ring-1 ring-glow-400/50 hover:bg-glow-500/40">
                ❚❚ {tr('Pause', 'থামান')}
              </button>
            )}
            {ttsStatus === 'paused' && (
              <button type="button" onClick={() => { if (bnMode === 'mp3') void bnAudioRef.current?.play().catch(() => {}); else window.speechSynthesis.resume(); setTtsStatus('playing'); }} className="min-h-11 rounded-full bg-glow-500/30 px-5 font-semibold text-glow-300 ring-1 ring-glow-400/50 hover:bg-glow-500/40">
                ▶ {tr('Resume', 'আবার চালান')}
              </button>
            )}
            {ttsStatus !== 'idle' && (
              <button type="button" onClick={stopTts} className="min-h-11 rounded-full border border-night-600/70 px-5 font-medium text-mist-100 hover:border-glow-400/60 hover:bg-night-850">
                ■ {tr('Stop', 'বন্ধ করুন')}
              </button>
            )}
            <div role="group" aria-label={tr('Listening speed', 'শোনার গতি')} className="flex items-center rounded-full border border-night-600/60 p-0.5 text-[13px] font-medium">
              {[0.75, 0.9, 1, 1.15].map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={rate === r}
                  onClick={() => { setRate(r); rateRef.current = r; if (bnAudioRef.current) bnAudioRef.current.playbackRate = r; if (bnMode === 'tts' && ttsStatus === 'playing') speakBnFrom(ttsIdx); }}
                  className={`min-h-11 min-w-11 rounded-full px-2.5 ${rate === r ? 'bg-glow-500/30 font-semibold text-glow-300 ring-1 ring-glow-400/50' : 'text-mist-300 hover:text-mist-100'}`}
                >
                  {r}×
                </button>
              ))}
            </div>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-night-700" role="progressbar" aria-valuenow={Math.round(((ttsIdx + 1) / transcript.length) * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={tr('Listening progress', 'শোনার অগ্রগতি')}>
            <div className="h-full rounded-full bg-glow-400" style={{ width: `${((ttsIdx + 1) / transcript.length) * 100}%` }} />
          </div>
        </div>
      )}

      {/* Live Currently-Spoken Caption — shown only while playing or when transcript is expanded */}
      {showLiveSync && (
        <div
          className={`mb-3 rounded-2xl border border-glow-400/25 bg-glow-500/10 p-3 text-sm leading-relaxed text-mist-100 ${bn ? 'font-bengali' : ''}`}
          aria-live="polite"
        >
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-glow-300">
            {isPlaying && !bnAudioError
              ? tr(`Now speaking · Part ${activeIdx + 1} of ${transcript.length}`, `এখন বলা হচ্ছে · ${transcript.length} অংশের ${activeIdx + 1} নম্বর অংশ`)
              : ttsStatus === 'paused'
                ? tr(`Paused · Part ${activeIdx + 1} of ${transcript.length}`, `থামানো আছে · ${transcript.length} অংশের ${activeIdx + 1} নম্বর অংশ`)
                : tr(`Transcript · Part ${activeIdx + 1} of ${transcript.length}`, `ট্রান্সক্রিপ্ট · ${transcript.length} অংশের ${activeIdx + 1} নম্বর অংশ`)}
          </span>
          {transcript[activeIdx]}
        </div>
      )}

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setShowTranscript((v) => !v)}
          aria-expanded={showTranscript}
          className="inline-flex min-h-11 items-center text-xs font-semibold text-glow-300"
        >
          {showTranscript ? tr('Hide transcript', 'ট্রান্সক্রিপ্ট লুকান') : tr('Show transcript', 'ট্রান্সক্রিপ্ট দেখান')}
        </button>
        {showTranscript && (
          <button
            type="button"
            aria-pressed={autoFollow}
            onClick={() => setAutoFollow((v) => !v)}
            className={`inline-flex min-h-11 items-center rounded-full border px-3 text-xs ${
              autoFollow
                ? 'border-glow-400/40 bg-glow-500/15 text-glow-300'
                : 'border-night-700 text-mist-500'
            }`}
          >
            {autoFollow ? tr('Auto-scroll on', 'অটো-স্ক্রল চালু') : tr('Auto-scroll off', 'অটো-স্ক্রল বন্ধ')}
          </button>
        )}
      </div>

      {showTranscript && (
        <div
          ref={transcriptListRef}
          className="mb-3 max-h-56 space-y-1.5 overflow-y-auto rounded-2xl border border-night-700/70 bg-night-950/50 p-2"
        >
          {transcript.map((line, idx) => {
            const isActive = idx === activeIdx;
            return (
              <button
                key={idx}
                ref={isActive ? activeLineRef : undefined}
                type="button"
                onClick={() => jumpToCue(idx)}
                className={`block w-full rounded-xl border-l-2 px-3 py-2 text-left text-xs leading-relaxed transition-colors ${
                  isActive
                    ? 'border-glow-400 bg-glow-500/15 font-medium text-mist-50'
                    : 'border-transparent text-mist-500 hover:bg-night-850 hover:text-mist-100'
                }`}
              >
                <span className="mr-2 font-mono text-xs text-glow-300/80">
                  {bn ? `${idx + 1}` : fmtClock(m.cues[idx] ?? 0)}
                </span>
                {line}
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-auto">
        <button
          type="button"
          onClick={onSavePractice}
          className="inline-flex min-h-11 items-center rounded-full border border-glow-400/30 bg-glow-500/10 px-3.5 text-xs font-medium text-glow-300 hover:bg-glow-500/15"
        >
          {tr('Record practice session', 'অনুশীলনের সেশন লিখে রাখুন')}
        </button>
        {history.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {history.map(([date, count]) => (
              <span
                key={date}
                className="rounded-full border border-night-700/60 px-2.5 py-1 text-xs text-mist-300"
              >
                {new Date(`${date}T12:00:00`).toLocaleDateString(localeForLanguage(language), {
                  month: 'short',
                  day: 'numeric',
                })}
                : {tr(`${count} ${count === 1 ? 'time' : 'times'}`, `${count} বার`)}
              </span>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

/** Countdown timer based on elapsed wall-clock time, so background-tab
 * throttling cannot stretch it. On completion it logs a practice session;
 * reset/start clear the completion guard so it can complete again (#95). */
export function Timer({
  minutes,
  onComplete,
}: {
  minutes: number;
  onComplete: () => void;
}) {
  const { tr } = useLanguage();
  const total = minutes * 60;
  const [left, setLeft] = useState(total);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const endAtRef = useRef<number | null>(null);
  const completedRef = useRef(false);

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      if (endAtRef.current === null) return;
      const remaining = Math.max(
        0,
        Math.ceil((endAtRef.current - Date.now()) / 1000),
      );
      setLeft(remaining);
      if (remaining <= 0 && !completedRef.current) {
        completedRef.current = true;
        setRunning(false);
        setDone(true);
        onCompleteRef.current();
      }
    };
    const id = window.setInterval(tick, 250);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    tick();
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [running]);

  const start = () => {
    completedRef.current = false;
    setDone(false);
    endAtRef.current = Date.now() + left * 1000;
    setRunning(true);
  };
  const pause = () => {
    if (endAtRef.current !== null) {
      setLeft(Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000)));
    }
    endAtRef.current = null;
    setRunning(false);
  };
  const reset = () => {
    completedRef.current = false;
    endAtRef.current = null;
    setRunning(false);
    setLeft(total);
    setDone(false);
  };

  const mm = Math.floor(left / 60).toString().padStart(2, '0');
  const ss = (left % 60).toString().padStart(2, '0');
  const pct = Math.round((left / total) * 100);

  return (
    <div className="mt-4 rounded-2xl border border-night-700/50 bg-night-950/50 p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-mono text-2xl text-glow-300">
          {mm}:{ss}
        </span>
        <span className="text-xs text-mist-600">{tr(`${minutes} min timer`, `${minutes} মিনিটের টাইমার`)}</span>
      </div>
      <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-night-600">
        <div
          className="h-full rounded-full bg-glow-400 transition-[width] duration-1000"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="flex gap-2">
        {!running ? (
          <button
            onClick={start}
            disabled={done && left === 0}
            className="min-h-11 flex-1 rounded-xl border border-glow-400/30 bg-glow-500/15 py-2 text-sm font-medium text-glow-300 disabled:opacity-40"
          >
            {done ? tr('Done ✓', 'হয়ে গেছে ✓') : left < total ? tr('Resume', 'আবার শুরু করুন') : tr('Start', 'শুরু করুন')}
          </button>
        ) : (
          <button
            onClick={pause}
            className="min-h-11 flex-1 rounded-xl border border-night-700/60 py-2 text-sm font-medium text-mist-300"
          >
            {tr('Pause', 'বিরতি দিন')}
          </button>
        )}
        <button
          onClick={reset}
          className="min-h-11 rounded-xl border border-night-700/60 px-4 py-2 text-sm text-mist-500"
        >
          {tr('Reset', 'রিসেট করুন')}
        </button>
      </div>
      {/* Opt-in only (#507): the lock engages while this timer runs
          and releases on pause, finish, reset or unmount. */}
      <WakeLockToggle
        className="mt-3 border-t border-night-700/50 pt-3"
        sessionActive={running}
      />
    </div>
  );
}

/** Technique Card with step-by-step synchronized spoken guidance + steps. */
function TechniqueCard({
  technique: t,
  todayCount,
  totalCount,
  lastDate,
  history,
  onSavePractice,
  preRating = null,
  onPreRatingChange,
}: {
  technique: Technique;
  todayCount: number;
  totalCount: number;
  lastDate?: string;
  history: [string, number][];
  onSavePractice: () => void;
  /** Optional in-memory before rating (never persisted alone). */
  preRating?: number | null;
  onPreRatingChange?: (v: number | null) => void;
}) {
  const { tr, language } = useLanguage();
  const bn = language === 'bn';
  const name = bn ? t.nameBn : t.name;
  const short = bn ? t.shortBn : t.short;
  const steps = bn ? t.stepsBn : t.steps;
  const [stepsOpen, setStepsOpen] = useState(false);
  const [activeStep, setActiveStep] = useState<number | null>(null);
  const [playingAudio, setPlayingAudio] = useState(false);
  const cancelledRef = useRef(false);
  const available = typeof window !== 'undefined' && 'speechSynthesis' in window;
  // Bangla steps play pre-generated MP3s; device voice is only a fallback.
  const bnAudioRef = useRef<HTMLAudioElement>(null);
  const bnTimerRef = useRef<number | null>(null);
  const [bnAudioError, setBnAudioError] = useState(false);

  // Language switch stops speech in the other language.
  useEffect(() => {
    cancelledRef.current = true;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window)
      window.speechSynthesis.cancel();
    setPlayingAudio(false);
    setActiveStep(null);
  }, [language]);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  // Only one technique guide speaks at a time: when another card starts,
  // this card resets its button without cancelling the new guide's voice.
  useEffect(() => {
    const onOtherStart = (e: Event) => {
      const name = (e as CustomEvent<string>).detail;
      if (name !== t.name) {
        cancelledRef.current = true;
        bnAudioRef.current?.pause();
        setPlayingAudio(false);
        setActiveStep(null);
      }
    };
    window.addEventListener('psw-guidance-start', onOtherStart);
    return () => window.removeEventListener('psw-guidance-start', onOtherStart);
  }, [t.name]);

  const stopSpeech = () => {
    cancelledRef.current = true;
    if (bnTimerRef.current !== null) window.clearTimeout(bnTimerRef.current);
    bnAudioRef.current?.pause();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setPlayingAudio(false);
    setActiveStep(null);
  };

  const playBnStep = (idx: number) => {
    const audio = bnAudioRef.current;
    if (!audio || idx >= steps.length) { setPlayingAudio(false); setActiveStep(null); return; }
    cancelledRef.current = false;
    setBnAudioError(false);
    setActiveStep(idx);
    setPlayingAudio(true);
    // Unlock inside the tap gesture; real src set after decode below.
    let awaitingRealSrc = true;
    primeAudioElement(audio);
    audio.onended = () => {
      if (cancelledRef.current) return;
      if (awaitingRealSrc) return;
      if (idx + 1 >= steps.length) { setPlayingAudio(false); setActiveStep(null); return; }
      bnTimerRef.current = window.setTimeout(() => { if (!cancelledRef.current) playBnStep(idx + 1); }, 500);
    };
    audio.onerror = () => {
      if (cancelledRef.current) return;
      if (awaitingRealSrc) return;
      setBnAudioError(true);
      setPlayingAudio(false);
      setActiveStep(null);
    };
    resolveBnAudioSrc(bnTechniqueAudioSrc(t.id, idx))
      .then((url) => {
        if (cancelledRef.current) return;
        awaitingRealSrc = false;
        audio.src = url;
        return audio.play();
      })
      .catch(() => audio.onerror?.(new Event('error')));
  };

  const speakFromStep = (startIndex: number) => {
    if (bn) {
      window.dispatchEvent(new CustomEvent('psw-guidance-start', { detail: t.name }));
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      setStepsOpen(true);
      playBnStep(startIndex);
      return;
    }
    if (!available) return;
    window.dispatchEvent(new CustomEvent('psw-guidance-start', { detail: t.name }));
    window.speechSynthesis.cancel();
    cancelledRef.current = false;
    setStepsOpen(true);
    setPlayingAudio(true);

    const speakStep = (idx: number) => {
      if (cancelledRef.current || idx >= steps.length) {
        setPlayingAudio(false);
        setActiveStep(null);
        return;
      }
      setActiveStep(idx);
      const prefix = idx === 0 && startIndex === 0 ? `${name}. ` : '';
      const utterance = new SpeechSynthesisUtterance(
        bn
          ? `${prefix}ধাপ ${idx + 1}। ${steps[idx]}`
          : `${prefix}Step ${idx + 1}. ${steps[idx]}`,
      );
      utterance.lang = bn ? 'bn-BD' : 'en-US';
      const voice = pickVoice(
        window.speechSynthesis.getVoices(),
        bn ? 'bn-BD' : 'en-US',
      );
      if (bn && !voice) {
        // Never read Bangla in an English voice; notice below explains.
        setPlayingAudio(false);
        setActiveStep(null);
        return;
      }
      if (voice) utterance.voice = voice;
      utterance.rate = 0.92;
      utterance.onend = () => {
        if (!cancelledRef.current) speakStep(idx + 1);
      };
      utterance.onerror = () => {
        setPlayingAudio(false);
        setActiveStep(null);
      };
      window.speechSynthesis.speak(utterance);
    };

    speakStep(startIndex);
  };

  return (
    <Card className="flex flex-col">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h3 lang={bn ? 'bn' : undefined} className={`font-semibold text-mist-100 ${bn ? 'font-bengali' : ''}`}>{name}</h3>
          <p lang={bn ? 'bn' : undefined} className={`mt-1 text-sm leading-relaxed text-mist-500 ${bn ? 'font-bengali' : ''}`}>{short}</p>
        </div>
        <span className="shrink-0 whitespace-nowrap rounded-full border border-night-700/50 bg-night-900/80 px-2.5 py-1 text-xs text-mist-500">
          {tr(t.category, { breathing: 'শ্বাস-প্রশ্বাস', grounding: 'গ্রাউন্ডিং', muscle: 'পেশি', mindfulness: 'মননশীলতা', cbt: 'CBT' }[t.category])}
        </span>
      </div>

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-mist-500">
        <span>{tr(`Practiced today: ${todayCount}`, `আজ অনুশীলন: ${todayCount}`)}</span>
        <span>{tr(`Total: ${totalCount}`, `মোট: ${totalCount}`)}</span>
        {lastDate && <span>{tr(`Last: ${lastDate}`, `শেষ: ${lastDate}`)}</span>}
      </div>

      {onPreRatingChange && (
        <CopingPreRating value={preRating} onChange={onPreRatingChange} />
      )}

      <div className="mt-1 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => (playingAudio ? stopSpeech() : speakFromStep(0))}
          disabled={!bn && !available}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-glow-400/30 bg-glow-500/10 px-3.5 text-xs font-medium text-glow-300 hover:bg-glow-500/15 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <IconHeadphones className="h-4 w-4" />
          {playingAudio ? tr('Stop synced audio', 'সিঙ্ক করা অডিও বন্ধ করুন') : tr('Play synced audio', 'সিঙ্ক করা অডিও চালান')}
        </button>
        <button
          type="button"
          className="inline-flex min-h-11 items-center px-2 text-xs font-medium text-glow-300"
          onClick={() => setStepsOpen((v) => !v)}
          aria-expanded={stepsOpen}
        >
          {stepsOpen ? tr('Hide steps', 'ধাপ লুকান') : tr('Show steps', 'ধাপ দেখান')}
        </button>
      </div>

      <audio ref={bnAudioRef} preload="none" className="hidden" aria-hidden="true" />
      {!bn && !available && (
        <span className="mt-1 text-xs text-mist-600">
          {tr('Spoken guidance is not supported in this browser.', 'এই ব্রাউজারে বলা নির্দেশনা সমর্থিত নয়।')}
        </span>
      )}
      {bnAudioError && (
        <span className="mt-1 text-xs text-mist-600" role="note">
          {tr(
            'Bangla audio could not load just now. The Bangla steps are below — please check your connection and try again.',
            'বাংলা অডিও এখন লোড করা যায়নি। বাংলা ধাপগুলো নিচে আছে — সংযোগ দেখে আবার চেষ্টা করুন।',
          )}
        </span>
      )}

      {stepsOpen && (
        <ol className="mt-3 space-y-1.5">
          {steps.map((s, i) => {
            const active = activeStep === i;
            return (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => speakFromStep(i)}
                  className={`flex min-h-11 w-full items-start gap-2 rounded-xl border px-3 py-2 text-left text-xs leading-relaxed transition-colors ${
                    active
                      ? 'border-glow-400/60 bg-glow-500/15 font-medium text-mist-50'
                      : 'border-transparent bg-night-950/35 text-mist-300 hover:border-night-700'
                  }`}
                >
                  <span className="font-mono text-xs text-glow-300">
                    {i + 1}.
                  </span>
                  <span lang={bn ? 'bn' : undefined} className={bn ? 'font-bengali' : undefined}>{s}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {history.length > 0 && (
        <div className="mt-3 rounded-2xl border border-night-700/50 bg-night-950/40 p-3">
          <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-mist-500">
            {tr('Recent practice days', 'সাম্প্রতিক অনুশীলনের দিন')}
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {history.map(([date, count]) => (
              <li
                key={date}
                className="rounded-full border border-night-700/60 px-2.5 py-0.5 text-xs text-mist-300"
              >
                {new Date(`${date}T12:00:00`).toLocaleDateString(localeForLanguage(language), {
                  month: 'short',
                  day: 'numeric',
                })}
                : {tr(`${count} ${count === 1 ? 'time' : 'times'}`, `${count} বার`)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-auto">
        <Timer minutes={t.minutes} onComplete={onSavePractice} />
      </div>
    </Card>
  );
}

export { SyncedMeditationCard };


/** Guided exposure hierarchy: small chosen steps, rated and practised gently. */
function ExposureHierarchy({ uid, onSignIn }: { uid: string | null; onSignIn?: () => void }) {
  const { tr, language } = useLanguage();
  const { items } = useCollection<ExposureStep>(uid, 'exposureSteps');
  const steps = [...items].sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  const [title, setTitle] = useState('');
  const [fear, setFear] = useState(3);
  const [ratings, setRatings] = useState<Record<string, { before: number; after: number }>>({});
  const [error, setError] = useState('');

  const add = async () => {
    if (!uid || !title.trim()) return;
    try {
      await addItem(uid, 'exposureSteps', {
        title: title.trim(), fear, order: steps.length, attempts: [],
      });
      setTitle('');
    } catch { setError(tr('Could not save that step. Please try again.', 'সেই ধাপটি সংরক্ষণ করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।')); }
  };
  const move = async (index: number, dir: -1 | 1) => {
    if (!uid) return;
    const other = steps[index + dir];
    if (!other) return;
    try {
      await updateItem(uid, 'exposureSteps', steps[index].id, { order: other.order });
      await updateItem(uid, 'exposureSteps', other.id, { order: steps[index].order });
    } catch { setError(tr('Could not reorder steps. Please try again.', 'ধাপগুলোর ক্রম বদলানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।')); }
  };
  const logAttempt = async (step: (typeof steps)[number]) => {
    if (!uid) return;
    const r = ratings[step.id] ?? { before: step.fear, after: step.fear };
    try {
      await updateItem(uid, 'exposureSteps', step.id, {
        attempts: [...(step.attempts ?? []), { before: r.before, after: r.after, at: Date.now() }],
      });
    } catch { setError(tr('Could not log that attempt. Please try again.', 'সেই চেষ্টাটি লেখা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।')); }
  };
  const remove = async (step: (typeof steps)[number]) => {
    if (!uid || !(await confirmDialog(tr(`Delete the step "${step.title}"?`, `"${step.title}" ধাপটি মুছে ফেলবেন?`)))) return;
    try { await deleteItem(uid, 'exposureSteps', step.id); }
    catch { setError(tr('Could not delete that step. Please try again.', 'সেই ধাপটি মুছে ফেলা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।')); }
  };

  return (
    <div className="mt-10">
      <SectionTitle sub={tr('Build a ladder of small, chosen steps toward a feared situation. Start with the easiest. For intense steps, consider guidance from a professional — never force yourself.', 'ভয়ের পরিস্থিতির দিকে ছোট, নিজের বেছে নেওয়া ধাপের সিঁড়ি বানান। সবচেয়ে সহজটি দিয়ে শুরু করুন। কঠিন ধাপের জন্য পেশাদারের নির্দেশনা ভাবুন — নিজেকে কখনো জোর করবেন না।')}>
        {tr('Exposure hierarchy', 'এক্সপোজার হায়ারার্কি')}
      </SectionTitle>
      <Card className="mb-4">
        {steps.length === 0 ? (
          <p className="mb-4 text-sm leading-relaxed text-mist-500">
            {tr(
              'No steps yet. An exposure hierarchy breaks a feared situation into small steps, each rated by expected fear (0–10), so you can practise the easiest first and notice fear easing over time.',
              'এখনও কোনো ধাপ নেই। এক্সপোজার হায়ারার্কি ভয়ের পরিস্থিতিকে ছোট ছোট ধাপে ভাগ করে, প্রতিটি ধাপে প্রত্যাশিত ভয় (0–10) মাপা হয়, যাতে সবচেয়ে সহজটি আগে অনুশীলন করে সময়ের সঙ্গে ভয় কমতে দেখতে পারেন।',
            )}
          </p>
        ) : (
          <ol className="mb-4 space-y-3">
            {steps.map((step, i) => {
              const r = ratings[step.id] ?? { before: step.fear, after: step.fear };
              const last = step.attempts?.[step.attempts.length - 1];
              return (
                <li key={step.id} className="rounded-2xl border border-night-700/50 bg-night-900/50 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-mist-100">
                      {i + 1}. {step.title} <span className="text-mist-500">{tr(`· expected fear ${step.fear}/10`, `· প্রত্যাশিত ভয় ${step.fear}/10`)}</span>
                    </p>
                    <div className="flex gap-1">
                      <button type="button" aria-label={tr(`Move ${step.title} up`, `${step.title} উপরে সরান`)} disabled={i === 0} onClick={() => void move(i, -1)} className="min-h-11 min-w-11 rounded-full border border-night-700/60 px-2.5 text-xs text-mist-300 disabled:opacity-40">↑</button>
                      <button type="button" aria-label={tr(`Move ${step.title} down`, `${step.title} নিচে সরান`)} disabled={i === steps.length - 1} onClick={() => void move(i, 1)} className="min-h-11 min-w-11 rounded-full border border-night-700/60 px-2.5 text-xs text-mist-300 disabled:opacity-40">↓</button>
                      <button type="button" onClick={() => void remove(step)} className="min-h-11 min-w-11 rounded-full border border-night-700/60 px-2.5 text-xs text-rosesoft-300">{tr('Delete', 'মুছে ফেলুন')}</button>
                    </div>
                  </div>
                  {last && (
                    <p className="mt-1 text-xs text-mist-500">
                      {tr(
                        `Practised ${step.attempts.length} time${step.attempts.length === 1 ? '' : 's'} · last time fear ${last.before} → ${last.after}`,
                        `${step.attempts.length} বার অনুশীলন · শেষবার ভয় ${last.before} → ${last.after}`,
                      )}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <label className="text-xs text-mist-500">
                      {tr('Fear before (0–10)', 'আগের ভয় (0–10)')}
                      <input type="number" min={0} max={10} value={r.before} className="!w-20 ml-1"
                        onChange={(e) => setRatings((cur) => ({ ...cur, [step.id]: { ...r, before: Number(e.target.value) } }))} />
                    </label>
                    <label className="text-xs text-mist-500">
                      {tr('Fear after (0–10)', 'পরের ভয় (0–10)')}
                      <input type="number" min={0} max={10} value={r.after} className="!w-20 ml-1"
                        onChange={(e) => setRatings((cur) => ({ ...cur, [step.id]: { ...r, after: Number(e.target.value) } }))} />
                    </label>
                    <GhostButton onClick={() => void logAttempt(step)}>{tr('Log practice attempt', 'অনুশীলনের চেষ্টা লিখুন')}</GhostButton>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {!uid ? (
          <div className="rounded-2xl border border-glow-400/25 bg-glow-500/10 p-3.5">
            <p className="text-sm leading-relaxed text-mist-100">
              {tr(
                'Saving an exposure ladder needs an account, so it stays private and follows you across devices. Breathing, grounding, techniques and calm games above all work as a guest.',
                'এক্সপোজার ধাপ সংরক্ষণ করতে অ্যাকাউন্ট লাগবে, যাতে তা ব্যক্তিগত থাকে এবং সব ডিভাইসে পাওয়া যায়। উপরের শ্বাস-প্রশ্বাস, গ্রাউন্ডিং, কৌশল এবং শান্ত করার খেলা অতিথি হিসেবেই কাজ করে।',
              )}
            </p>
            {onSignIn && (
              <button
                type="button"
                onClick={onSignIn}
                className="mt-3 inline-flex min-h-11 items-center rounded-full border border-glow-400/40 bg-glow-400/15 px-4 text-sm font-semibold text-glow-300 hover:bg-glow-400/25"
              >
                {tr('Sign in', 'সাইন ইন করুন')}
              </button>
            )}
          </div>
        ) : (
          <>
        <Field label={tr('New step', 'নতুন ধাপ')} hint={tr('One small, specific step — for example: stand outside the shop for two minutes.', 'একটি ছোট, নির্দিষ্ট ধাপ — যেমন: দোকানের বাইরে দুই মিনিট দাঁড়ান।')}>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr('Describe the step', 'ধাপটি বর্ণনা করুন')} />
        </Field>
        <Field label={tr(`Expected fear: ${fear}/10`, `প্রত্যাশিত ভয়: ${fear}/10`)}>
          <input
            type="range"
            min={0}
            max={10}
            value={fear}
            onChange={(e) => setFear(Number(e.target.value))}
            aria-valuetext={formatScaleValue(fear, 10, language)}
          />
        </Field>
        {error && <p role="alert" className="mb-2 text-sm text-rosesoft-300">{error}</p>}
        <PrimaryButton onClick={() => void add()} disabled={!title.trim()}>{tr('Add step', 'ধাপ যোগ করুন')}</PrimaryButton>
          </>
        )}
      </Card>
    </div>
  );
}

export default function PracticeStudio({
  onSignIn,
  onOpenSkillsPath,
  initialSection,
  initialSearch,
  launchSeq = 0,
}: {
  onSignIn?: () => void;
  onOpenSkillsPath?: () => void;
  initialSection?: 'all' | 'meditations' | 'techniques' | 'games';
  initialSearch?: string;
  launchSeq?: number;
} = {}) {
  const { tr, language } = useLanguage();
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const { items: sessions, error: loadError } = useCollection<PracticeSession>(
    uid,
    'practiceSessions',
  );
  const { items: adminPracticeNotes } = useSiteContent('practice');

  const [section, setSection] = useState<'all' | 'meditations' | 'techniques' | 'games'>(
    initialSection ?? 'all',
  );
  const [filter, setFilter] = useState<TechniqueCategory | 'all'>('all');
  const [search, setSearch] = useState(initialSearch ?? '');
  useEffect(() => {
    if (launchSeq <= 0) return;
    if (initialSection) setSection(initialSection);
    if (typeof initialSearch === 'string') setSearch(initialSearch);
    setFilter('all');
  }, [launchSeq, initialSection, initialSearch]);
  const [trackingError, setTrackingError] = useState('');
  const [guestGameSessions, setGuestGameSessions] = useState<
    GameSessionRecord[]
  >(() => loadGuestGameSessions());
  useEffect(() => {
    const reload = () => setGuestGameSessions(loadGuestGameSessions());
    reload();
    window.addEventListener(GAME_SESSIONS_EVENT, reload);
    return () => window.removeEventListener(GAME_SESSIONS_EVENT, reload);
  }, [uid]);
  // Optional before/after rating prompt after a completion
  // (encrypted store, works for guests too; signed-in syncs;
  // never blocks practice).
  const [capture, setCapture] = useState<{
    techniqueId: string;
    kind: CopingKind;
    initialBefore: number | null;
    seq: number;
  } | null>(null);
  const [captureNotice, setCaptureNotice] = useState('');
  const captureSeq = useRef(0);
  // Optional before ratings given at the start, in memory only —
  // never persisted alone. Consumed (fresh within 20 minutes) by
  // the next completion of that technique/meditation; skipping
  // the capture prompt does not re-carry the value.
  const [preRatings, setPreRatings] = useState<
    Record<string, { value: number; at: number }>
  >({});
  const setPreRating = (kind: CopingKind, id: string, v: number | null) => {
    setPreRatings((prev) => {
      const next = { ...prev };
      if (v === null) delete next[`${kind}:${id}`];
      else next[`${kind}:${id}`] = { value: v, at: Date.now() };
      return next;
    });
  };

  const query = search.trim();
  const normalizedQuery = query.toLowerCase();

  const filteredTechniques = useMemo(() => {
    const base =
      filter === 'all'
        ? TECHNIQUES
        : TECHNIQUES.filter((t) => t.category === filter);
    return normalizedQuery
      ? base.filter((t) =>
          `${t.name} ${t.short} ${t.steps.join(' ')} ${t.nameBn} ${t.shortBn} ${t.stepsBn.join(' ')}`
            .toLowerCase()
            .includes(normalizedQuery),
        )
      : base;
  }, [filter, normalizedQuery]);

  const visibleAdminNotes = useMemo(
    () =>
      normalizedQuery
        ? adminPracticeNotes.filter((n) =>
            `${n.title} ${n.subtitle} ${n.body} ${n.reference}`
              .toLowerCase()
              .includes(normalizedQuery),
          )
        : adminPracticeNotes,
    [adminPracticeNotes, normalizedQuery],
  );

  const filteredMeditations = useMemo(
    () =>
      normalizedQuery
        ? MEDITATIONS.filter((meditation) =>
            `${meditation.title} ${meditation.description} ${MEDITATIONS_BN[meditation.id]?.title ?? ''} ${MEDITATIONS_BN[meditation.id]?.description ?? ''}`
              .toLowerCase()
              .includes(normalizedQuery),
          )
        : MEDITATIONS,
    [normalizedQuery],
  );

  const sessionsByTechnique = useMemo(() => {
    const grouped: Record<string, PracticeSession[]> = {};
    sessions.forEach((s) => {
      if (!grouped[s.techniqueId]) grouped[s.techniqueId] = [];
      grouped[s.techniqueId].push(s);
    });
    return grouped;
  }, [sessions]);

  const todayKey = dayKey(new Date());

  const savePractice = async (
    techniqueId: string,
    kind: PracticeSession['kind'],
    minutes: number,
  ) => {
    if (!uid) return;
    setTrackingError('');
    try {
      await addItem(uid, 'practiceSessions', {
        techniqueId,
        kind,
        minutes,
        practicedOn: dayKey(new Date()),
      });
    } catch (error) {
      setTrackingError(
        error instanceof Error
          ? tr(`Could not save this practice: ${error.message}`, `এই অনুশীলনটি সংরক্ষণ করা যায়নি: ${error.message}`)
          : tr('Could not save this practice. Please check your connection and try again.', 'এই অনুশীলনটি সংরক্ষণ করা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।'),
      );
    }
  };

  // Calm-game sessions (#345): signed-in syncs via practiceSessions;
  // guests keep a local record cleared by delete-data. Only the game
  // id, day, and action count are recorded — never typed text.
  const recordGameSession = async (result: CalmGameSessionResult) => {
    const practicedOn = gameDayKey(new Date());
    if (!uid) {
      setGuestGameSessions(
        appendGuestGameSession({
          gameId: result.game,
          practicedOn,
          createdAt: Date.now(),
          count: result.actions,
        }),
      );
      return;
    }
    try {
      await addItem(uid, 'practiceSessions', {
        techniqueId: gameTechniqueId(result.game),
        kind: 'game',
        count: result.actions,
        practicedOn,
      });
    } catch (error) {
      setTrackingError(
        error instanceof Error
          ? tr(`Could not save this game session: ${error.message}`, `এই খেলার সেশনটি সংরক্ষণ করা যায়নি: ${error.message}`)
          : tr('Could not save this game session. Please check your connection and try again.', 'এই খেলার সেশনটি সংরক্ষণ করা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।'),
      );
    }
  };

  const completePractice = (
    techniqueId: string,
    kind: CopingKind,
    minutes: number,
  ) => {
    void savePractice(techniqueId, kind, minutes);
    setCaptureNotice('');
    // Consume a fresh pre-rating (20-minute TTL) into the capture
    // prompt; expired/absent stays retrospective. Either way the
    // map entry is deleted, so a skip never re-carries it.
    const key = `${kind}:${techniqueId}`;
    const pre = preRatings[key];
    if (pre) {
      setPreRatings((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    const fresh =
      pre && Date.now() - pre.at <= 20 * 60_000 ? pre.value : null;
    captureSeq.current += 1;
    setCapture({
      techniqueId,
      kind,
      initialBefore: fresh,
      seq: captureSeq.current,
    });
  };

  const countToday = (techniqueId: string): number =>
    (sessionsByTechnique[techniqueId] ?? []).filter(
      (session) => sessionDay(session) === todayKey,
    ).length;

  const countTotal = (techniqueId: string): number =>
    (sessionsByTechnique[techniqueId] ?? []).length;

  const practiceDates = (techniqueId: string): string[] =>
    [...new Set((sessionsByTechnique[techniqueId] ?? []).map(sessionDay))].sort(
      (a, b) => b.localeCompare(a),
    );

  const gameHistory: GameSessionRecord[] = uid
    ? sessions.flatMap((s) => {
        const gameId = gameIdFromTechniqueId(s.techniqueId);
        return s.kind === 'game' && gameId
          ? [
              {
                gameId,
                practicedOn: sessionDay(s),
                createdAt: s.createdAt,
                count: s.count,
              },
            ]
          : [];
      })
    : guestGameSessions;
  const gameTodayCount = gameHistory.filter(
    (s) => s.practicedOn === todayKey,
  ).length;
  const gameCounts = Object.entries(
    gameHistory.reduce<Record<string, { total: number; today: number }>>(
      (acc, s) => {
        const row = acc[s.gameId] ?? { total: 0, today: 0 };
        row.total += 1;
        if (s.practicedOn === todayKey) row.today += 1;
        acc[s.gameId] = row;
        return acc;
      },
      {},
    ),
  ).sort((a, b) => b[1].total - a[1].total);

  const recentPracticeCounts = (techniqueId: string): [string, number][] => {
    const counts = new Map<string, number>();
    (sessionsByTechnique[techniqueId] ?? []).forEach((session) => {
      const date = sessionDay(session);
      counts.set(date, (counts.get(date) ?? 0) + 1);
    });
    return [...counts.entries()].sort(([a], [b]) => b.localeCompare(a)).slice(0, 7);
  };

  return (
    <Screen>
      <PageHeader
        kicker={tr('Skills', 'দক্ষতা')}
        title={tr('Practice studio', 'অনুশীলনের স্টুডিও')}
        sub={tr('Synchronized audio & transcripts, step-by-step spoken exercises, and calming games.', 'সিঙ্ক করা অডিও ও ট্রান্সক্রিপ্ট, ধাপে ধাপে বলা অনুশীলন এবং শান্ত করার খেলা।')}
      />
      <p className="mb-4 rounded-2xl border border-glow-400/25 bg-glow-500/10 p-3 text-sm leading-relaxed text-mist-100">
        {tr(
          'Before you practise: sit or lie somewhere safe, and never practise while driving. Stop if you feel pain, dizziness, chest pain, trouble breathing, or faintness. Worrying, new, or severe symptoms mean call 999 first or seek urgent care — do not assume they are panic.',
          'অনুশীলনের আগে: নিরাপদ জায়গায় বসুন বা শুয়ে পড়ুন, আর গাড়ি চালানোর সময় কখনো অনুশীলন করবেন না। ব্যথা, মাথা ঘোরা, বুকে ব্যথা, শ্বাসকষ্ট বা অজ্ঞান ভাব হলে থামুন। উদ্বেগজনক, নতুন বা গুরুতর লক্ষণ থাকলে প্রথমে 999-এ কল করুন বা জরুরি চিকিৎসা নিন — এগুলোকে প্যানিক ধরে নেবেন না।',
        )}
      </p>
      <LoadErrorNotice message={loadError} />
      <CalmRehearsal />
      {!uid && (
        <p className="mb-4 rounded-2xl border border-glow-400/25 bg-glow-500/10 p-3 text-sm leading-relaxed text-mist-100">
          {tr(
            'Guest mode: breathing, grounding, guided audio and calm games all work without an account. Calm-game history saves on this device only; other practice counts and history save when you sign in. Your optional before/after ratings save encrypted on this device only as a guest (signed in, they also sync to your account).',
            'অতিথি মোড: শ্বাস-প্রশ্বাস, গ্রাউন্ডিং, গাইডেড অডিও এবং শান্ত করার খেলা অ্যাকাউন্ট ছাড়াই কাজ করে। শান্ত করার খেলার ইতিহাস শুধু এই ডিভাইসে সংরক্ষিত হয়; অন্য অনুশীলনের সংখ্যা ও ইতিহাস সাইন ইন করলে সংরক্ষিত হয়। আপনার ঐচ্ছিক আগে/পরের রেটিং অতিথি হিসেবে শুধু এই ডিভাইসে এনক্রিপ্ট করে সংরক্ষিত হয় (সাইন ইন থাকলে অ্যাকাউন্টেও সিঙ্ক হয়)।',
          )}
        </p>
      )}
      {trackingError && (
        <p
          role="alert"
          className="mb-4 rounded-2xl border border-rosesoft-300/25 bg-rosesoft-300/10 p-3 text-sm text-rosesoft-300"
        >
          {trackingError}
        </p>
      )}

      {captureNotice && (
        <p role="status" className="mb-4 text-sm font-medium text-glow-300">
          {captureNotice}
        </p>
      )}

      {/* Guided 14-day Calm Skills Path entry */}
      {onOpenSkillsPath && (
        <div className="mb-5 flex flex-col gap-3 rounded-3xl border border-glow-400/30 bg-night-900/90 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-glow-300">
              {tr('14-day guided path', '১৪ দিনের নির্দেশিত পথ')}
            </p>
            <h2 className="mt-0.5 font-display text-lg font-medium text-mist-50">
              {tr('Calm Skills Path', 'শান্ত দক্ষতার পথ')}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-mist-300">
              {tr(
                'Short daily CBT-style lessons paired with these practice tools. No calendar lock, no streaks.',
                'এই অনুশীলন টুলগুলোর সঙ্গে যুক্ত ছোট ছোট CBT-ধাঁচের পাঠ। কোনো ক্যালেন্ডার লক বা স্ট্রিক নেই।',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSkillsPath}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-glow-400 px-4 text-sm font-semibold text-on-accent hover:bg-glow-300"
          >
            {tr('Open path', 'পথ খুলুন')}
          </button>
        </div>
      )}

      {/* Practice Studio Section Switcher */}
      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label={tr('Filter practice studio sections', 'অনুশীলনের স্টুডিওর অংশ বাছাই করুন')}>
        {(
          [
            { id: 'all', label: 'All', bn: 'সব' },
            { id: 'meditations', label: 'Guided audio', bn: 'গাইডেড অডিও' },
            { id: 'techniques', label: 'Calming techniques', bn: 'শান্ত করার কৌশল' },
            { id: 'games', label: 'Calm games', bn: 'মন শান্ত করার খেলা' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSection(tab.id)}
            aria-pressed={section === tab.id}
            className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold ${
              section === tab.id
                ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                : 'border-night-700 text-mist-500 hover:text-mist-100'
            }`}
          >
            {tr(tab.label, tab.bn)}
          </button>
        ))}
      </div>

      {(section === 'all' || section === 'games') && (
        <div className="mb-8 grid gap-6">
          <Card>
            <h2 className="font-display text-lg text-mist-50">
              {tr('Calm-game practice history', 'শান্ত করার খেলার অনুশীলনের ইতিহাস')}
            </h2>
            <p className="mt-1 text-sm text-mist-300">
              {tr(
                `${gameTodayCount} today · ${gameHistory.length} in total. Just a gentle record of what helped — nothing to keep up with.`,
                `আজ ${gameTodayCount}টি · মোট ${gameHistory.length}টি। যা সাহায্য করেছে তার একটি হালকা রেকর্ড মাত্র — ধরে রাখার কোনো চাপ নেই।`,
              )}
            </p>
            {gameCounts.length ? (
              <ul className="mt-3 flex flex-wrap gap-2">
                {gameCounts.map(([gameId, row]) => (
                  <li
                    key={gameId}
                    className="rounded-full border border-night-700 px-3 py-1.5 text-xs font-medium text-mist-100"
                  >
                    {GAME_LABELS[gameId as keyof typeof GAME_LABELS][language === 'bn' ? 'bn' : 'en']}
                    {' · '}
                    {tr(`${row.total} total`, `মোট ${row.total}টি`)}
                    {row.today
                      ? ` · ${tr(`${row.today} today`, `আজ ${row.today}টি`)}`
                      : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-mist-500">
                {tr(
                  'No calm-game sessions yet. Finishing a game below will appear here.',
                  'এখনো শান্ত করার খেলার কোনো সেশন নেই। নিচের একটি খেলা শেষ করলে এখানে দেখা যাবে।',
                )}
              </p>
            )}
            <p className="mt-3 text-xs text-mist-500">
              {uid
                ? tr(
                    'Only the game, day, and action count are saved to your account — never anything you type.',
                    'শুধু খেলার নাম, দিন ও অ্যাকশনের সংখ্যা আপনার অ্যাকাউন্টে সংরক্ষিত হয় — আপনি যা লেখেন তা কখনো নয়।',
                  )
                : tr(
                    'Only the game, day, and action count are saved on this device — never anything you type. Delete-data removes this history.',
                    'শুধু খেলার নাম, দিন ও অ্যাকশনের সংখ্যা এই ডিভাইসে সংরক্ষিত হয় — আপনি যা লেখেন তা কখনো নয়। ডেটা মুছলে এই ইতিহাসও মুছে যাবে।',
                  )}
            </p>
          </Card>
          <CalmGames onSessionComplete={(result) => void recordGameSession(result)} />
          <DramaTriangleGame
            onSessionComplete={() =>
              void recordGameSession({
                game: 'drama',
                roundsCompleted: 1,
                actions: 1,
              })
            }
          />
        </div>
      )}

      {(section === 'all' || section === 'meditations' || section === 'techniques') && (
        <label className="relative mb-4 block">
          <span className="sr-only">{tr('Search techniques and meditations', 'কৌশল ও মেডিটেশন খুঁজুন')}</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr('Search techniques and meditations…', 'কৌশল ও মেডিটেশন খুঁজুন…')}
            className="w-full rounded-2xl border border-night-700/60 bg-night-900/70 !py-3 pl-10 pr-4 text-sm text-mist-100 placeholder:text-mist-600 focus:border-glow-400/40"
          />
          <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-mist-500" />
        </label>
      )}

      {(section === 'all' || section === 'techniques') && (
        <>
          <p id="practice-technique-categories" className="mb-2 text-sm text-mist-500">
            {tr('Technique categories', 'কৌশলের ধরন')}
          </p>
          <div
            role="group"
            aria-labelledby="practice-technique-categories"
            className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-2"
          >
            {TECHNIQUE_CATEGORIES.map((c) => (
              <Chip
                key={c.id}
                active={filter === c.id}
                onClick={() => setFilter(c.id)}
              >
                {tr(c.label, c.labelBn)}
              </Chip>
            ))}
          </div>
        </>
      )}

      {(section === 'all' || section === 'meditations' || section === 'techniques') && (
        <div role="status">
          {(section === 'meditations'
            ? filteredMeditations.length === 0
            : section === 'techniques'
              ? filteredTechniques.length === 0
              : filteredTechniques.length === 0 && filteredMeditations.length === 0) && (
            <Card className="mb-6">
              <EmptyState
                icon={<IconLeaf className="h-5 w-5" />}
                title={tr('Nothing matches', 'মিলে এমন কিছু নেই')}
                body={
                  query
                    ? tr(`No techniques or meditations match “${query}”. Try a different word, clear the search, or change the technique category.`, `“${query}”-এর সঙ্গে মিলে এমন কৌশল বা মেডিটেশন নেই। অন্য শব্দ দিয়ে চেষ্টা করুন, খোঁজা মুছুন, বা কৌশলের ধরন বদলান।`)
                    : tr('Try another technique category.', 'কৌশলের অন্য ধরন চেষ্টা করুন।')
                }
              />
            </Card>
          )}
        </div>
      )}

      {(section === 'all' || section === 'meditations') && filteredMeditations.length > 0 && (
        <>
          <SectionTitle sub={tr('Transcript opens automatically as you play — click any line while playing to jump to that part.', 'চালালেই ট্রান্সক্রিপ্ট নিজে থেকে খোলে — চলার সময় যেকোনো লাইনে ক্লিক করে সেই অংশে যান।')}>
            {tr('Guided meditations (Audio + Transcript Sync)', 'গাইডেড মেডিটেশন (অডিও + ট্রান্সক্রিপ্ট সিঙ্ক)')}
          </SectionTitle>
          <div className="mb-10 grid gap-4 lg:grid-cols-2">
            {filteredMeditations.map((m) => (
              <div key={m.id}>
                <SyncedMeditationCard
                  meditation={m}
                  todayCount={countToday(m.id)}
                  totalCount={countTotal(m.id)}
                  history={recentPracticeCounts(m.id)}
                  onSavePractice={() =>
                    completePractice(m.id, 'meditation', m.minutes)
                  }
                  preRating={preRatings[`meditation:${m.id}`]?.value ?? null}
                  onPreRatingChange={(v) => setPreRating('meditation', m.id, v)}
                />
                {capture?.kind === 'meditation' &&
                  capture.techniqueId === m.id && (
                    <CopingCapturePrompt
                      key={capture.seq}
                      scope={uid}
                      techniqueId={m.id}
                      kind="meditation"
                      initialBefore={capture.initialBefore}
                      onDone={(result) => {
                        setCapture(null);
                        setCaptureNotice(
                          result === 'saved'
                            ? uid
                              ? tr(
                                  'Rating saved — encrypted on this device and syncing to your account. See “What tends to help you” below.',
                                  'রেটিং সংরক্ষিত হয়েছে — এই ডিভাইসে এনক্রিপ্ট করা এবং আপনার অ্যাকাউন্টে সিঙ্ক হচ্ছে। নিচে “কী আপনাকে সাহায্য করে বলে মনে হয়” দেখুন।',
                                )
                              : tr(
                                  'Rating saved on this device only. See “What tends to help you” below.',
                                  'রেটিংটি শুধু এই ডিভাইসে সংরক্ষিত হয়েছে। নিচে “কী আপনাকে সাহায্য করে বলে মনে হয়” দেখুন।',
                                )
                            : '',
                        );
                      }}
                    />
                  )}
              </div>
            ))}
          </div>
        </>
      )}

      {(section === 'all' || section === 'techniques') && filteredTechniques.length > 0 && (
        <>
          <SectionTitle sub={tr('Play synced spoken steps (each step highlights as it speaks) or run the countdown timer.', 'সিঙ্ক করা বলা ধাপ চালান (বলার সময় প্রতিটি ধাপ আলাদা করে দেখায়) বা কাউন্টডাউন টাইমার চালান।')}>
            {tr('Calming techniques', 'শান্ত করার কৌশল')}
          </SectionTitle>
          <div className="grid gap-4 lg:grid-cols-2">
            {filteredTechniques.map((t) => (
              <div key={t.id}>
                <TechniqueCard
                  technique={t}
                  todayCount={countToday(t.id)}
                  totalCount={countTotal(t.id)}
                  lastDate={practiceDates(t.id)[0]}
                  history={recentPracticeCounts(t.id)}
                  onSavePractice={() =>
                    completePractice(t.id, 'technique', t.minutes)
                  }
                  preRating={preRatings[`technique:${t.id}`]?.value ?? null}
                  onPreRatingChange={(v) => setPreRating('technique', t.id, v)}
                />
                {capture?.kind === 'technique' &&
                  capture.techniqueId === t.id && (
                    <CopingCapturePrompt
                      key={capture.seq}
                      scope={uid}
                      techniqueId={t.id}
                      kind="technique"
                      initialBefore={capture.initialBefore}
                      onDone={(result) => {
                        setCapture(null);
                        setCaptureNotice(
                          result === 'saved'
                            ? uid
                              ? tr(
                                  'Rating saved — encrypted on this device and syncing to your account. See “What tends to help you” below.',
                                  'রেটিং সংরক্ষিত হয়েছে — এই ডিভাইসে এনক্রিপ্ট করা এবং আপনার অ্যাকাউন্টে সিঙ্ক হচ্ছে। নিচে “কী আপনাকে সাহায্য করে বলে মনে হয়” দেখুন।',
                                )
                              : tr(
                                  'Rating saved on this device only. See “What tends to help you” below.',
                                  'রেটিংটি শুধু এই ডিভাইসে সংরক্ষিত হয়েছে। নিচে “কী আপনাকে সাহায্য করে বলে মনে হয়” দেখুন।',
                                )
                            : '',
                        );
                      }}
                    />
                  )}
              </div>
            ))}
          </div>
        </>
      )}

      {(section === 'all' || section === 'techniques') && visibleAdminNotes.length > 0 && (
        <div className="mt-10">
          <SectionTitle sub={tr('Fresh guidance and practice notes published by the site maintainer.', 'সাইট পরিচালকের প্রকাশ করা নতুন নির্দেশনা ও অনুশীলনের নোট।')}>
            {tr('Updated practice notes', 'হালনাগাদ অনুশীলনের নোট')}
          </SectionTitle>
          <AdminNoteCards items={visibleAdminNotes} badgeLabel={tr('Practice update', 'অনুশীলনের হালনাগাদ')} />
        </div>
      )}

      {section !== 'games' && <CopingEffectivenessDashboard scope={uid} />}

      <ExposureHierarchy uid={uid} onSignIn={onSignIn} />

      <SafetyNote />
    </Screen>
  );
}
