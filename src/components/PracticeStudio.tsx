/**
 * Practice studio — synchronized audio + transcript meditations,
 * step-by-step spoken technique guidance with timers, and calming games.
 * Every completed session is counted by local date.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import { addItem } from '../lib/db';
import type { PracticeSession } from '../types';
import { MEDITATIONS, type Meditation } from '../data/meditations';
import {
  TECHNIQUES,
  TECHNIQUE_CATEGORIES,
  type Technique,
  type TechniqueCategory,
} from '../data/techniques';
import CalmGames from './CalmGames';
import { AdminNoteCards } from './AdminNoteCards';
import { useSiteContent } from '../hooks/useSiteContent';
import { Card, Chip, EmptyState, LoadErrorNotice, PageHeader, SafetyNote, Screen, SectionTitle } from './ui';
import { IconLeaf, IconHeadphones, IconSearch } from './icons';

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
}: {
  meditation: Meditation;
  todayCount: number;
  totalCount: number;
  history: [string, number][];
  onSavePractice: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const transcriptListRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(m.durationSeconds);
  const [playing, setPlaying] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [autoFollow, setAutoFollow] = useState(true);

  const activeIdx = useMemo(
    () => activeCueIndex(m.cues, currentTime),
    [m.cues, currentTime],
  );
  const showLiveSync = playing || showTranscript;

  useEffect(() => {
    if (!playing || !autoFollow || !showTranscript) return;
    const container = transcriptListRef.current;
    const activeEl = activeLineRef.current;
    if (!container || !activeEl) return;
    const top = Math.max(
      0,
      activeEl.offsetTop - container.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2,
    );
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ top, behavior: 'smooth' });
    } else {
      container.scrollTop = top;
    }
  }, [activeIdx, playing, autoFollow, showTranscript]);

  const jumpToCue = (idx: number) => {
    const audio = audioRef.current;
    const target = m.cues[idx] ?? 0;
    setCurrentTime(target);
    if (!audio) return;
    audio.currentTime = target;
    void audio.play().catch(() => {});
  };

  return (
    <Card className="flex flex-col">
      <div className="mb-1 flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-mist-100">{m.title}</h3>
          <p className="text-xs text-mist-600">
            {m.minutes} min · {fmtClock(currentTime)} / {fmtClock(duration)}
          </p>
        </div>
        <span className="rounded-full border border-glow-400/30 bg-glow-500/10 px-2.5 py-0.5 text-[11px] font-medium text-glow-300">
          {playing ? 'Playing synced' : 'Audio + transcript'}
        </span>
      </div>

      <div className="mb-2 flex items-center justify-between gap-3 text-xs text-mist-500">
        <span>Practiced today: {todayCount}</span>
        <span>Total: {totalCount}</span>
      </div>

      <p className="mb-3 text-sm leading-relaxed text-mist-500">{m.description}</p>

      <audio
        ref={audioRef}
        controls
        preload="metadata"
        src={m.audioSrc}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
            setDuration(e.currentTarget.duration);
          }
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => {
          setPlaying(true);
          setShowTranscript(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setShowTranscript(false);
          setCurrentTime(0);
          onSavePractice();
        }}
        className="mb-3 w-full"
      />

      {/* Live Currently-Spoken Caption — shown only while playing or when transcript is expanded */}
      {showLiveSync && (
        <div
          className="mb-3 rounded-2xl border border-glow-400/25 bg-glow-500/10 p-3 text-sm leading-relaxed text-mist-100"
          aria-live="polite"
        >
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-glow-300">
            Now speaking · Part {activeIdx + 1} of {m.transcript.length}
          </span>
          {m.transcript[activeIdx]}
        </div>
      )}

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setShowTranscript((v) => !v)}
          aria-expanded={showTranscript}
          className="text-xs font-semibold text-glow-300"
        >
          {showTranscript ? 'Hide transcript' : 'Show transcript'}
        </button>
        {showTranscript && (
          <button
            type="button"
            aria-pressed={autoFollow}
            onClick={() => setAutoFollow((v) => !v)}
            className={`rounded-full border px-2.5 py-0.5 text-[11px] ${
              autoFollow
                ? 'border-glow-400/40 bg-glow-500/15 text-glow-300'
                : 'border-night-700 text-mist-500'
            }`}
          >
            Auto-scroll {autoFollow ? 'on' : 'off'}
          </button>
        )}
      </div>

      {showTranscript && (
        <div
          ref={transcriptListRef}
          className="mb-3 max-h-56 space-y-1.5 overflow-y-auto rounded-2xl border border-night-700/70 bg-night-950/50 p-2"
        >
          {m.transcript.map((line, idx) => {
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
                    : 'border-transparent text-mist-500 hover:bg-white/5 hover:text-mist-100'
                }`}
              >
                <span className="mr-2 font-mono text-[10px] text-glow-300/80">
                  {fmtClock(m.cues[idx] ?? 0)}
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
          className="rounded-full border border-glow-400/30 bg-glow-500/10 px-3.5 py-2 text-xs font-medium text-glow-300 hover:bg-glow-500/15"
        >
          Record practice session
        </button>
        {history.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {history.map(([date, count]) => (
              <span
                key={date}
                className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-mist-300"
              >
                {new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                })}
                : {count} {count === 1 ? 'time' : 'times'}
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
    <div className="mt-4 rounded-2xl border border-white/5 bg-night-950/50 p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-mono text-2xl text-glow-300">
          {mm}:{ss}
        </span>
        <span className="text-xs text-mist-600">{minutes} min timer</span>
      </div>
      <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-night-600">
        <div
          className="h-full rounded-full bg-glow-400 transition-all duration-1000"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="flex gap-2">
        {!running ? (
          <button
            onClick={start}
            disabled={done && left === 0}
            className="flex-1 rounded-xl border border-glow-400/30 bg-glow-500/15 py-2 text-sm font-medium text-glow-300 disabled:opacity-40"
          >
            {done ? 'Done ✓' : left < total ? 'Resume' : 'Start'}
          </button>
        ) : (
          <button
            onClick={pause}
            className="flex-1 rounded-xl border border-white/10 py-2 text-sm font-medium text-mist-300"
          >
            Pause
          </button>
        )}
        <button
          onClick={reset}
          className="rounded-xl border border-white/10 px-4 py-2 text-sm text-mist-500"
        >
          Reset
        </button>
      </div>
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
}: {
  technique: Technique;
  todayCount: number;
  totalCount: number;
  lastDate?: string;
  history: [string, number][];
  onSavePractice: () => void;
}) {
  const [stepsOpen, setStepsOpen] = useState(false);
  const [activeStep, setActiveStep] = useState<number | null>(null);
  const [playingAudio, setPlayingAudio] = useState(false);
  const cancelledRef = useRef(false);
  const available = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  const stopSpeech = () => {
    cancelledRef.current = true;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setPlayingAudio(false);
    setActiveStep(null);
  };

  const speakFromStep = (startIndex: number) => {
    if (!available) return;
    window.speechSynthesis.cancel();
    cancelledRef.current = false;
    setStepsOpen(true);
    setPlayingAudio(true);

    const speakStep = (idx: number) => {
      if (cancelledRef.current || idx >= t.steps.length) {
        setPlayingAudio(false);
        setActiveStep(null);
        return;
      }
      setActiveStep(idx);
      const prefix = idx === 0 && startIndex === 0 ? `${t.name}. ` : '';
      const utterance = new SpeechSynthesisUtterance(
        `${prefix}Step ${idx + 1}. ${t.steps[idx]}`,
      );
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
          <h3 className="font-semibold text-mist-100">{t.name}</h3>
          <p className="mt-1 text-sm leading-relaxed text-mist-500">{t.short}</p>
        </div>
        <span className="whitespace-nowrap rounded-full border border-white/5 bg-night-900/80 px-2.5 py-1 text-[11px] text-mist-500">
          {t.category}
        </span>
      </div>

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-mist-500">
        <span>Practiced today: {todayCount}</span>
        <span>Total: {totalCount}</span>
        {lastDate && <span>Last: {lastDate}</span>}
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => (playingAudio ? stopSpeech() : speakFromStep(0))}
          disabled={!available}
          className="inline-flex items-center gap-2 rounded-full border border-glow-400/30 bg-glow-500/10 px-3.5 py-2 text-xs font-medium text-glow-300 hover:bg-glow-500/15 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <IconHeadphones className="h-4 w-4" />
          {playingAudio ? 'Stop synced audio' : 'Play synced audio'}
        </button>
        <button
          type="button"
          className="px-2 py-2 text-xs font-medium text-glow-300"
          onClick={() => setStepsOpen((v) => !v)}
          aria-expanded={stepsOpen}
        >
          {stepsOpen ? 'Hide steps' : 'Show steps'}
        </button>
      </div>

      {!available && (
        <span className="mt-1 text-xs text-mist-600">
          Spoken guidance is not supported in this browser.
        </span>
      )}

      {stepsOpen && (
        <ol className="mt-3 space-y-1.5">
          {t.steps.map((s, i) => {
            const active = activeStep === i;
            return (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => speakFromStep(i)}
                  className={`flex w-full items-start gap-2 rounded-xl border px-3 py-2 text-left text-xs leading-relaxed transition-colors ${
                    active
                      ? 'border-glow-400/60 bg-glow-500/15 font-medium text-mist-50'
                      : 'border-transparent bg-night-950/35 text-mist-300 hover:border-night-700'
                  }`}
                >
                  <span className="font-mono text-[11px] text-glow-300">
                    {i + 1}.
                  </span>
                  <span>{s}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {history.length > 0 && (
        <div className="mt-3 rounded-2xl border border-white/5 bg-night-950/40 p-3">
          <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-mist-500">
            Recent practice days
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {history.map(([date, count]) => (
              <li
                key={date}
                className="rounded-full border border-white/10 px-2.5 py-0.5 text-[11px] text-mist-300"
              >
                {new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                })}
                : {count} {count === 1 ? 'time' : 'times'}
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

export default function PracticeStudio() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const { items: sessions, error: loadError } = useCollection<PracticeSession>(
    uid,
    'practiceSessions',
  );
  const { items: adminPracticeNotes } = useSiteContent('practice');

  const [section, setSection] = useState<'all' | 'meditations' | 'techniques' | 'games'>('all');
  const [filter, setFilter] = useState<TechniqueCategory | 'all'>('all');
  const [search, setSearch] = useState('');
  const [trackingError, setTrackingError] = useState('');

  const query = search.trim();
  const normalizedQuery = query.toLowerCase();

  const filteredTechniques = useMemo(() => {
    const base =
      filter === 'all'
        ? TECHNIQUES
        : TECHNIQUES.filter((t) => t.category === filter);
    return normalizedQuery
      ? base.filter((t) =>
          `${t.name} ${t.short} ${t.steps.join(' ')}`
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
            `${meditation.title} ${meditation.description}`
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
          ? `Could not save this practice: ${error.message}`
          : 'Could not save this practice. Please check your connection and try again.',
      );
    }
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
        kicker="Skills"
        title="Practice studio"
        sub="Synchronized audio & transcripts, step-by-step spoken exercises, and calming games."
      />
      <LoadErrorNotice message={loadError} />
      {trackingError && (
        <p
          role="alert"
          className="mb-4 rounded-2xl border border-rosesoft-300/25 bg-rosesoft-300/10 p-3 text-sm text-rosesoft-300"
        >
          {trackingError}
        </p>
      )}

      {/* Practice Studio Section Switcher */}
      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Filter practice studio sections">
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'meditations', label: 'Guided audio' },
            { id: 'techniques', label: 'Calming techniques' },
            { id: 'games', label: 'Calm games' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSection(tab.id)}
            aria-pressed={section === tab.id}
            className={`min-h-10 rounded-full border px-3.5 text-xs font-semibold ${
              section === tab.id
                ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                : 'border-night-700 text-mist-500 hover:text-mist-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {(section === 'all' || section === 'games') && (
        <div className="mb-8">
          <CalmGames />
        </div>
      )}

      {(section === 'all' || section === 'meditations' || section === 'techniques') && (
        <label className="relative mb-4 block">
          <span className="sr-only">Search techniques and meditations</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search techniques and meditations…"
            className="w-full rounded-2xl border border-white/10 bg-night-900/70 !py-3 pl-10 pr-4 text-sm text-mist-100 placeholder:text-mist-600 focus:border-glow-400/40 focus:outline-none"
          />
          <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-mist-500" />
        </label>
      )}

      {(section === 'all' || section === 'techniques') && (
        <>
          <p id="practice-technique-categories" className="mb-2 text-sm text-mist-500">
            Technique categories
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
                {c.label}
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
                title="Nothing matches"
                body={
                  query
                    ? `No techniques or meditations match “${query}”. Try a different word, clear the search, or change the technique category.`
                    : 'Try another technique category.'
                }
              />
            </Card>
          )}
        </div>
      )}

      {(section === 'all' || section === 'meditations') && filteredMeditations.length > 0 && (
        <>
          <SectionTitle sub="Transcript opens automatically as you play — click any line while playing to jump to that part.">
            Guided meditations (Audio + Transcript Sync)
          </SectionTitle>
          <div className="mb-10 grid gap-4 lg:grid-cols-2">
            {filteredMeditations.map((m) => (
              <SyncedMeditationCard
                key={m.id}
                meditation={m}
                todayCount={countToday(m.id)}
                totalCount={countTotal(m.id)}
                history={recentPracticeCounts(m.id)}
                onSavePractice={() => savePractice(m.id, 'meditation', m.minutes)}
              />
            ))}
          </div>
        </>
      )}

      {(section === 'all' || section === 'techniques') && filteredTechniques.length > 0 && (
        <>
          <SectionTitle sub="Play synced spoken steps (each step highlights as it speaks) or run the countdown timer.">
            Calming techniques
          </SectionTitle>
          <div className="grid gap-4 lg:grid-cols-2">
            {filteredTechniques.map((t) => (
              <TechniqueCard
                key={t.id}
                technique={t}
                todayCount={countToday(t.id)}
                totalCount={countTotal(t.id)}
                lastDate={practiceDates(t.id)[0]}
                history={recentPracticeCounts(t.id)}
                onSavePractice={() => savePractice(t.id, 'technique', t.minutes)}
              />
            ))}
          </div>
        </>
      )}

      {(section === 'all' || section === 'techniques') && visibleAdminNotes.length > 0 && (
        <div className="mt-10">
          <SectionTitle sub="Fresh guidance and practice notes published by the site maintainer.">
            Updated practice notes
          </SectionTitle>
          <AdminNoteCards items={visibleAdminNotes} badgeLabel="Practice update" />
        </div>
      )}

      <SafetyNote />
    </Screen>
  );
}
