/**
 * Home dashboard: greeting, "what do you need right now" cards,
 * simple recovery metrics, and one small step for today.
 */
import { useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import type {
  Episode,
  MoodLog,
  PracticeSession,
  TabId,
  ThoughtRecord,
} from '../types';
import { addItem } from '../lib/db';
import { Card, PageHeader, SafetyNote, Screen, SectionTitle } from './ui';
import {
  IconBook,
  IconChat,
  IconCheck,
  IconHelp,
  IconJournal,
  IconLeaf,
  IconMood,
} from './icons';
import type { ComponentType } from 'react';

const SMALL_STEPS = [
  'Step outside for 5 minutes and notice three sounds.',
  'Write down one worry, then close the notebook.',
  'Do one 4–6 breathing round (in 4, out 6).',
  'Text one person you trust, just to say hello.',
  'Tidy one small surface — a little order calms the mind.',
  'Drink a full glass of water, slowly and mindfully.',
  'Take a 10-minute walk without headphones.',
  'Name one thing you are grateful for, out loud.',
  'Unclench your jaw, drop your shoulders, and breathe out slowly.',
  'Put on one song that always grounds you, and just listen.',
  'Hold something cool in your hands for a full minute.',
  'Stretch your arms overhead and yawn on purpose.',
  'Write a one-sentence note to your future self.',
  'Count five things you can see right now, slowly.',
  'Splash cool water on your face and wrists.',
  'Open a window and take three deep breaths of fresh air.',
  'Pick up one piece of clutter and put it in its place.',
  'Eat a small snack, chewing each bite slowly.',
];

/** Gentle lines shown once per day, chosen by date so they stay stable. */
const CALM_LINES = [
  'You do not have to earn rest. Rest is part of recovery.',
  'Feelings are waves — they rise, crest, and pass.',
  'You can have anxiety and still choose your next small step.',
  'Progress is not zero anxiety; it is doing more while afraid.',
  'Your breath is always with you, and it is always free.',
  'Noticing how you feel is itself a kind of courage.',
  'Slow is still forward. You are allowed to move at your own pace.',
  'A hard moment is a moment, not a verdict on the day.',
  'It is okay if today looked nothing like a plan.',
  'You have survived every hard moment you have met so far.',
  'Asking for a moment of quiet is not asking for too much.',
  'Your body is doing its best to protect you, even when it feels awful.',
  'Small, kind steps still count, especially on hard days.',
  'This feeling is passing through you, not setting up home.',
];

/** Mood options for the one-tap check-in, with a calm color for each. */
const MOODS: { id: MoodLog['mood']; label: string; dot: string }[] = [
  { id: 'calm', label: 'Calm', dot: 'bg-glow-400' },
  { id: 'okay', label: 'Okay', dot: 'bg-softblue-300' },
  { id: 'anxious', label: 'Anxious', dot: 'bg-warm-300' },
  { id: 'tense', label: 'Tense', dot: 'bg-accent-500' },
  { id: 'low', label: 'Low', dot: 'bg-rosesoft-300' },
];

/** Count consecutive days (ending today) present in a set of YYYY-MM-DD strings. */
function streakOf(days: Set<string>): number {
  let streak = 0;
  const d = new Date();
  const todayKey = d.toISOString().slice(0, 10);
  if (!days.has(todayKey)) d.setDate(d.getDate() - 1);
  while (true) {
    const key = d.toISOString().slice(0, 10);
    if (!days.has(key)) break;
    streak += 1;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

export default function Dashboard({
  onTab,
  onPanic,
}: {
  onTab: (t: TabId) => void;
  onPanic: () => void;
}) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const { items: sessions } = useCollection<PracticeSession>(uid, 'practiceSessions');
  const { items: records } = useCollection<ThoughtRecord>(uid, 'thoughtRecords');
  const { items: episodes } = useCollection<Episode>(uid, 'episodes');
  const { items: moods } = useCollection<MoodLog>(uid, 'moodLogs');

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Friend';

  const stepIndex = useMemo(() => {
    const dayNum = Math.floor(Date.now() / 86400000);
    return dayNum % SMALL_STEPS.length;
  }, []);
  const smallStep = SMALL_STEPS[stepIndex];

  const calmLine = useMemo(() => {
    const dayNum = Math.floor(Date.now() / 86400000);
    return CALM_LINES[dayNum % CALM_LINES.length];
  }, []);

  const metrics = useMemo(() => {
    const days = new Set<string>();
    const push = (ts?: number) => {
      if (ts) days.add(new Date(ts).toISOString().slice(0, 10));
    };
    sessions.forEach((s) => push(s.createdAt));
    records.forEach((r) => push(r.createdAt));
    episodes.forEach((e) => push(e.createdAt));
    return {
      practices: sessions.length,
      journaled: records.length,
      logged: episodes.length,
      streak: streakOf(days),
    };
  }, [sessions, records, episodes]);

  const markStepDone = async () => {
    if (!uid) return;
    await addItem(uid, 'practiceSessions', {
      techniqueId: 'small-step',
      kind: 'small-step',
    });
  };

  // One-tap mood check-in. Shows the most recent entry today so a second tap
  // does not double-count the same feeling.
  const todayKey = new Date().toISOString().slice(0, 10);
  const loggedToday = moods.find(
    (m) => new Date(m.createdAt).toISOString().slice(0, 10) === todayKey,
  );
  const [selectedMood, setSelectedMood] = useState<MoodLog['mood'] | null>(
    loggedToday?.mood ?? null,
  );

  const logMood = async (mood: MoodLog['mood']) => {
    if (!uid) return;
    setSelectedMood(mood);
    try {
      await addItem(uid, 'moodLogs', { mood });
    } catch {
      // Silently ignore — the UI already shows the selection.
    }
  };

  const needCards: {
    title: string;
    body: string;
    Icon: ComponentType<{ className?: string }>;
    action: () => void;
  }[] = [
    {
      title: "I'm feeling anxious",
      body: 'Open a short, guided coping space.',
      Icon: IconHelp,
      action: onPanic,
    },
    {
      title: 'Understand my thoughts',
      body: 'Work through a CBT thought record.',
      Icon: IconJournal,
      action: () => onTab('journal'),
    },
    {
      title: 'Practice a skill',
      body: 'Breathing, grounding, relaxation.',
      Icon: IconLeaf,
      action: () => onTab('practice'),
    },
    {
      title: 'Learn',
      body: 'CBT resources, books, key ideas.',
      Icon: IconBook,
      action: () => onTab('learn'),
    },
    {
      title: 'Talk it through',
      body: 'A private CBT reflection companion.',
      Icon: IconChat,
      action: () => onTab('chat'),
    },
    {
      title: 'See how I feel',
      body: 'One-tap mood check-in, kept private.',
      Icon: IconMood,
      action: () => {},
    },
  ];

  const metricCards = [
    { label: 'Practices', value: metrics.practices },
    { label: 'Journaled', value: metrics.journaled },
    { label: 'Logged', value: metrics.logged },
    { label: 'Day streak', value: metrics.streak },
  ];

  return (
    <Screen>
      <PageHeader
        kicker={greeting}
        title={displayName}
        sub="Progress here means growing confidence and doing more of what matters — not chasing zero anxiety."
      />

      <div className="grid gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:gap-12">
        <section>
          <SectionTitle sub="Choose what fits this moment.">What do you need?</SectionTitle>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {needCards.map((c) => (
              <button
                key={c.title}
                onClick={c.action}
                className="group min-h-36 rounded-3xl border border-night-700/70 bg-night-900/75 p-5 text-left shadow-[0_8px_24px_rgba(36,56,43,0.04)] hover:-translate-y-0.5 hover:border-glow-400/40 hover:bg-night-850 hover:shadow-[0_14px_30px_rgba(36,56,43,0.09)]"
              >
                <div className="mb-4 grid h-10 w-10 place-items-center rounded-2xl bg-glow-500/15 text-glow-300 group-hover:bg-glow-500/20">
                  <c.Icon className="h-5 w-5" />
                </div>
                <div className="mb-1 text-sm font-semibold leading-snug text-mist-100">{c.title}</div>
                <div className="text-xs leading-relaxed text-mist-500">{c.body}</div>
              </button>
            ))}
          </div>
        </section>

        <section>
          <SectionTitle sub="Gentle signals of the work you are doing.">Your progress</SectionTitle>
          <div className="mb-8 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {metricCards.map((m) => (
              <Card key={m.label} className="!rounded-2xl !p-3.5 text-center sm:!p-4">
                <div className="font-display text-2xl text-glow-300">{m.value}</div>
                <div className="mt-1 text-[11px] leading-tight text-mist-500">{m.label}</div>
              </Card>
            ))}
          </div>

          <SectionTitle>A small step for today</SectionTitle>
          <Card className="mb-4 border-glow-400/25 bg-glow-500/10">
            <p className="mb-4 leading-relaxed text-mist-100">{smallStep}</p>
            <button
              onClick={markStepDone}
              className="inline-flex items-center gap-2 rounded-full border border-glow-400/35 bg-glow-400/15 px-4 py-2 text-sm font-medium text-glow-300 hover:bg-glow-400/25"
            >
              <IconCheck className="h-4 w-4" />
              Mark as done
            </button>
            <p className="mt-3 text-xs leading-relaxed text-mist-500">
              Doing one meaningful thing, even with some anxiety present, is how
              confidence grows.
            </p>
          </Card>

          {/* One-tap mood check-in — stored only under the user's account. */}
          <Card className="mb-4 border-glow-400/20 bg-glow-500/5">
            <h3 className="mb-3 flex items-center gap-2 font-display text-lg text-mist-50">
              <IconMood className="h-5 w-5 text-glow-300" />
              How are you feeling right now?
            </h3>
            <div className="flex flex-wrap gap-2">
              {MOODS.map((mood) => (
                <button
                  key={mood.id}
                  onClick={() => logMood(mood.id)}
                  aria-pressed={selectedMood === mood.id}
                  className={`flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition-all ${
                    selectedMood === mood.id
                      ? `border-glow-400/60 bg-glow-500/20 text-mist-50`
                      : 'border-white/10 text-mist-300 hover:border-glow-400/30 hover:bg-night-900/60'
                  }`}
                >
                  <span className={`h-2.5 w-2.5 rounded-full ${mood.dot}`} />
                  {mood.label}
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-mist-500">
              {selectedMood
                ? 'Noted. Whatever you feel right now is allowed to be here.'
                : 'A private check-in, saved only under your account. Nothing is shared.'}
            </p>
          </Card>

          {/* One calm line per day, chosen by date so it stays stable. */}
          <Card className="mb-4 border-glow-400/20 bg-glow-500/10">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-glow-300/80">
              A calm line for today
            </p>
            <p className="font-display text-lg leading-relaxed text-mist-50">
              {calmLine}
            </p>
          </Card>

          <SafetyNote />
        </section>
      </div>
    </Screen>
  );
}
