/**
 * Drama Triangle mind-game practice — interactive, practice-like, gentle.
 *
 * Modes: Learn (first-time context), Practice (rotating scenario that
 * differs each play, role pick,
 * tap choices, animated triangle, role-switch replay, Adult exit),
 * Quiz (spot the role), Reflect (local-first reflection log summary).
 * Self-awareness only: roles are momentary positions, never labels for
 * real people; nothing here teaches manipulation.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, GhostButton, PrimaryButton, SectionTitle, confirmDialog } from './ui';
import { useLanguage } from '../i18n/LanguageContext';
import { isRomanBanglaActive, romanInline } from '../i18n/romanRuntime';
import { useAuth } from '../context/AuthContext';
import {
  QUIZ,
  ROLES,
  SCENARIOS,
  dayKey,
  exitedTriangle,
  loadRecentScenarioIds,
  pickNextScenario,
  recordPlayedScenario,
  shuffledChoices,
  summarizeReflections,
  type Choice,
  type LocalText,
  type Position,
  type ReflectionEntry,
  type Role,
  type Scenario,
  type SceneKind,
} from '../lib/dramaTriangle';
import {
  appendDramaReflection,
  clearDramaReflections,
  readDramaReflections,
  subscribeDramaReflections,
} from '../lib/dramaReflectionStore';

type Mode = 'learn' | 'practice' | 'quiz' | 'reflect';

const ROLE_POS: Record<Position, { x: number; y: number }> = {
  persecutor: { x: 150, y: 42 },
  victim: { x: 52, y: 188 },
  rescuer: { x: 248, y: 188 },
  adult: { x: 150, y: 138 },
};

const KIND_LABEL: Record<SceneKind, LocalText> = {
  family: { en: 'Family', bn: 'পরিবার' },
  class: { en: 'Class', bn: 'ক্লাস' },
  friend: { en: 'Friend', bn: 'বন্ধু' },
  selftalk: { en: 'Self-talk', bn: 'নিজের সঙ্গে কথা' },
  teacher: { en: 'Teacher', bn: 'শিক্ষক' },
  team: { en: 'Team', bn: 'দল' },
  social: { en: 'Social media', bn: 'সোশ্যাল মিডিয়া' },
  money: { en: 'Money', bn: 'টাকা' },
  health: { en: 'Health worry', bn: 'স্বাস্থ্য-দুশ্চিন্তা' },
  exam: { en: 'Exam', bn: 'পরীক্ষা' },
  roommate: { en: 'Roommate', bn: 'রুমমেট' },
  online: { en: 'Online', bn: 'অনলাইন' },
};

const ROLE_COLOR: Record<Position, string> = {
  victim: 'var(--role-victim)',
  persecutor: 'var(--role-persecutor)',
  rescuer: 'var(--role-rescuer)',
  adult: 'var(--role-adult)',
};

function Triangle({ position, lang }: { position: Position; lang: 'en' | 'bn' }) {
  const p = ROLE_POS[position];
  return (
    <svg
      viewBox="0 0 300 230"
      className="mx-auto w-full" style={{ maxWidth: 320 }}
      role="img"
      aria-label={
        lang === 'bn'
          ? `ড্রামা ট্রায়াঙ্গল, এখন অবস্থান: ${
              position === 'adult'
                ? 'অ্যাডাল্ট (বেরিয়ে আসা)'
                : ROLES[position].name.bn.split(' (')[0]
            }`
          : `Drama Triangle, current position: ${position}`
      }
    >
      <polygon
        points="150,42 52,188 248,188"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {(Object.keys(ROLE_POS) as Position[]).map((role) => (
        <g key={role}>
          <circle
            cx={ROLE_POS[role].x}
            cy={ROLE_POS[role].y}
            r={role === 'adult' ? 17 : 21}
            fill={ROLE_COLOR[role]}
            fillOpacity={position === role ? 0.95 : 0.35}
          />
          <text
            x={ROLE_POS[role].x}
            y={ROLE_POS[role].y + (role === 'persecutor' ? -30 : role === 'adult' ? 34 : 38)}
            textAnchor="middle"
            fontSize="12"
            fill="currentColor"
          >
            {role === 'adult'
              ? lang === 'bn'
                ? 'অ্যাডাল্ট (বেরিয়ে আসা)'
                : 'Adult (exit)'
              : ROLES[role as Role].name[lang].split(' (')[0]}
          </text>
        </g>
      ))}
      <circle
        cx={p.x}
        cy={p.y}
        r="9"
        fill="var(--role-marker-fill)"
        stroke="var(--role-marker-stroke)"
        strokeWidth="2"
        className="drama-triangle-marker"
      />
    </svg>
  );
}

export default function DramaTriangleGame({
  onSessionComplete,
}: {
  /** Called once when a practice reflection is saved (no content passed). */
  onSessionComplete?: () => void;
} = {}) {
  const { language } = useLanguage();
  const { user } = useAuth();
  // Reflection log + played-round are account-scoped on this device:
  // signed-in uid gets its own storage, guests share the guest scope,
  // and nothing is read across accounts.
  const scope = user?.uid ?? 'guest';
  const dataScope = user?.uid ?? null;
  const lang = language === 'bn' ? 'bn' : 'en';
  const L = (en: string, bn: string) =>
    isRomanBanglaActive() ? romanInline(en, bn) : lang === 'bn' ? bn : en;

  const [mode, setMode] = useState<Mode>('learn');
  // Different scenario each play: avoid ones played in the current round
  // (tracked on this device) until the whole pool has been seen.
  const [recentIds, setRecentIds] = useState<string[]>(() =>
    loadRecentScenarioIds(undefined, scope),
  );
  const [scenario, setScenario] = useState<Scenario>(() =>
    pickNextScenario(loadRecentScenarioIds(undefined, scope)),
  );
  const [enteredAs, setEnteredAs] = useState<Role | null>(null);
  const [step, setStep] = useState(0);
  const [path, setPath] = useState<Position[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  // Encrypted at rest (#377): sync read may be pending while the
  // envelope decrypts; the subscription below lands the real log.
  const [entries, setEntries] = useState<ReflectionEntry[]>(
    () => readDramaReflections(dataScope).entries,
  );
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizPick, setQuizPick] = useState<Role | null>(null);
  const [quizScore, setQuizScore] = useState(0);

  const summary = useMemo(() => summarizeReflections(entries), [entries]);
  const position: Position = path[path.length - 1] ?? enteredAs ?? 'adult';

  const resetPractice = (next?: Scenario) => {
    if (next) setScenario(next);
    setEnteredAs(null);
    setStep(0);
    setPath([]);
    setFeedback(null);
    setFinished(false);
  };

  // When the account changes (including auth resolving after mount),
  // reload that account's log/round and restart practice from its state
  // so nothing from the previous account shows or gets saved into it.
  const scopeRef = useRef(scope);
  useEffect(() => {
    if (scopeRef.current === scope) return;
    scopeRef.current = scope;
    const recent = loadRecentScenarioIds(undefined, scope);
    setRecentIds(recent);
    setEntries(readDramaReflections(user?.uid ?? null).entries);
    resetPractice(pickNextScenario(recent));
  }, [scope]);

  // Decrypted log lands async on first read (and after import/wipe
  // elsewhere): refresh entries for the current scope.
  useEffect(
    () =>
      subscribeDramaReflections(() =>
        setEntries(readDramaReflections(dataScope).entries),
      ),
    [dataScope],
  );

  /** Surprise me: a fresh scenario, avoiding this round's played ones. */
  const surpriseScenario = () => {
    const avoid = recentIds.includes(scenario.id)
      ? recentIds
      : [...recentIds, scenario.id];
    resetPractice(pickNextScenario(avoid));
  };

  const startAs = (role: Role) => {
    setEnteredAs(role);
    // Playing it counts it into the round, so the next play differs.
    setRecentIds(recordPlayedScenario(scenario.id, undefined, scope));
  };

  const choose = (choice: Choice) => {
    if (!enteredAs || finished) return;
    const nextPath = [...path, choice.position];
    setPath(nextPath);
    setFeedback(choice.feedback[lang]);
    if (step + 1 >= scenario.steps.length) {
      const entry: ReflectionEntry = {
        id: `${Date.now()}`,
        date: dayKey(),
        scenarioId: scenario.id,
        enteredAs,
        path: nextPath,
        exited: exitedTriangle(nextPath),
        trigger: scenario.trigger[lang],
      };
      // Append waits for decryption, so it can never overwrite the
      // stored log with a pending empty read (#377).
      void appendDramaReflection(entry, dataScope).then(setEntries);
      setRecentIds(recordPlayedScenario(scenario.id, undefined, scope));
      onSessionComplete?.();
      setFinished(true);
    } else {
      setStep(step + 1);
    }
  };

  const deleteReflections = async () => {
    const ok = await confirmDialog(
      L(
        'Delete your whole reflection log on this device? This cannot be undone.',
        'এই ডিভাইসে আপনার পুরো প্রতিফলন লগ মুছে ফেলবেন? এটা ফেরানো যাবে না।',
      ),
      L('Delete', 'মুছে ফেলুন'),
    );
    if (!ok) return;
    setEntries(clearDramaReflections(dataScope));
  };

  const tabs: { id: Mode; label: string }[] = [
    { id: 'learn', label: L('Learn first', 'আগে শিখি') },
    { id: 'practice', label: L('Practice', 'অনুশীলন') },
    { id: 'quiz', label: L('Spot the role', 'ভূমিকা চেনো') },
    { id: 'reflect', label: L('My reflection', 'আমার প্রতিফলন') },
  ];

  return (
    <Card className="text-mist-100">
      <SectionTitle
        sub={L(
          'A gentle practice game about three roles we all slip into — Victim, Persecutor, Rescuer — and how to step out calmly. Self-awareness only, never a label for any person.',
          'তিনটি ভূমিকা নিয়ে নরম অনুশীলনের খেলা — ভিক্টিম, পারসিকিউটর, রেসকিউয়ার — যেগুলোতে আমরা সবাই মাঝে মাঝে ঢুকে পড়ি, আর শান্তভাবে বেরিয়ে আসা শেখা। শুধু আত্ম-সচেতনতার জন্য, কোনো মানুষের গায়ে লেবেল নয়।',
        )}
      >
        {L('Mind Game Practice: Drama Triangle', 'মন-খেলা অনুশীলন: ড্রামা ট্রায়াঙ্গল')}
      </SectionTitle>

      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label={L('Mind game modes', 'মন-খেলার ধরন')}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={mode === tab.id}
            onClick={() => setMode(tab.id)}
            className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold ${
              mode === tab.id
                ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                : 'border-night-700 text-mist-500 hover:text-mist-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {mode === 'learn' && (
        <div>
          <Triangle position="adult" lang={lang} />
          <p className="mt-2 text-sm leading-relaxed text-mist-300">
            {L(
              'In tense moments we often move around this triangle without noticing: feeling helpless (Victim), blaming (Persecutor), or fixing everything for others (Rescuer). The roles switch fast — a Rescuer who feels unthanked can flip to Victim. The way out is the Adult position: plain facts, honest feeling, one clear request.',
              'টানাপোড়েনের মুহূর্তে আমরা না বুঝেই এই ত্রিভুজে ঘুরি: অসহায় লাগা (ভিক্টিম), দোষ দেওয়া (পারসিকিউটর), বা অন্যের সব ঠিক করে দেওয়া (রেসকিউয়ার)। ভূমিকা দ্রুত বদলায় — ধন্যবাদ না পাওয়া রেসকিউয়ার ভিক্টিমে বদলে যেতে পারে। বেরোনোর পথ অ্যাডাল্ট অবস্থান: সহজ তথ্য, সৎ অনুভূতি, একটা পরিষ্কার অনুরোধ।',
            )}
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {(Object.keys(ROLES) as Role[]).map((role) => (
              <div key={role} className="rounded-2xl border border-night-700/60 p-4">
                <h3 className="font-semibold text-mist-100">
                  <span className="mr-2 inline-block h-3 w-3 rounded-full align-middle" style={{ background: ROLE_COLOR[role] }} />
                  {ROLES[role].name[lang]}
                </h3>
                <p className="mt-1 text-sm text-mist-300">{ROLES[role].short[lang]}</p>
                <p className="mt-2 text-xs leading-relaxed text-mist-500">{ROLES[role].example[lang]}</p>
                <p className="mt-2 text-xs leading-relaxed text-mist-500">{ROLES[role].need[lang]}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs leading-relaxed text-mist-500">
            {L(
              'Everyone visits all three corners sometimes — that is normal, not a diagnosis. Practice here is private and saved only on this device unless you sync your account data.',
              'সবাই মাঝে মাঝে তিন কোণেই যায় — এটা স্বাভাবিক, কোনো রোগনির্ণয় নয়। এখানকার অনুশীলন ব্যক্তিগত, শুধু এই ডিভাইসেই সংরক্ষিত থাকে।',
            )}
          </p>
          <div className="mt-4">
            <PrimaryButton onClick={() => setMode('practice')}>
              {L('Start a practice (2–3 min)', 'অনুশীলন শুরু করি (২–৩ মিনিট)')}
            </PrimaryButton>
            <p className="mt-2 text-xs text-mist-500">
              {L(
                'Each play brings a different scenario — played ones wait until you have seen the whole set.',
                'প্রতিবার আলাদা দৃশ্য আসে — খেলা হয়ে যাওয়াগুলো পুরো সেট দেখা না হওয়া পর্যন্ত অপেক্ষা করে।',
              )}
            </p>
          </div>
        </div>
      )}

      {mode === 'practice' && (
        <div>
          <div className="mb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {L('Choose a scenario', 'একটা দৃশ্য বেছে নিন')}
              </h3>
              <GhostButton onClick={surpriseScenario}>
                {L('Surprise me — new scenario', 'অবাক করুন — নতুন দৃশ্য')}
              </GhostButton>
            </div>
            <p className="mt-1 text-xs text-mist-500">
              {L(
                'A different scenario each play: ones you have played this round wait until the whole set is done. Tap any card to replay it anyway.',
                'প্রতিবার আলাদা দৃশ্য: এই রাউন্ডে খেলা হয়ে যাওয়াগুলো পুরো সেট শেষ না হওয়া পর্যন্ত অপেক্ষা করে। তবু চাইলে যেকোনো কার্ডে ট্যাপ করে আবার খেলতে পারেন।',
              )}
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {SCENARIOS.map((s) => {
                const played = recentIds.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={scenario.id === s.id}
                    onClick={() => resetPractice(s)}
                    className={`min-h-11 rounded-2xl border px-3 py-2 text-left text-xs ${
                      scenario.id === s.id
                        ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                        : 'border-night-700 text-mist-500 hover:text-mist-100'
                    }`}
                  >
                    <span className="block text-sm font-medium">{s.title[lang]}</span>
                    <span className="mt-1 inline-block rounded-full border border-glow-400/35 bg-glow-500/10 px-2 py-0.5 text-[11px] font-semibold text-glow-300">
                      {KIND_LABEL[s.kind][lang]}
                    </span>
                    <span className="mt-0.5 block">
                      {played
                        ? ` · ${L('played this round', 'এই রাউন্ডে খেলা হয়েছে')}`
                        : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <Triangle position={position} lang={lang} />
          <p className="mt-1 text-center text-xs text-mist-500" aria-live="polite">
            {path.length
              ? `${L('Your path', 'আপনার পথ')}: ${path
                  .map((p) =>
                    lang === 'bn'
                      ? p === 'adult'
                        ? 'অ্যাডাল্ট'
                        : ROLES[p].name.bn.split(' (')[0]
                      : p,
                  )
                  .join(' → ')}`
              : L('The white dot shows where you are on the triangle.', 'সাদা বিন্দুটা দেখায় আপনি ত্রিভুজের কোথায় আছেন।')}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{scenario.title[lang]}</h3>
            {/* #281: scenario category chip, visible before playing. */}
            <span className="inline-block rounded-full border border-glow-400/35 bg-glow-500/10 px-2 py-0.5 text-[11px] font-semibold text-glow-300">
              {KIND_LABEL[scenario.kind][lang]}
            </span>
          </div>
          <p className="mt-1 text-sm leading-relaxed text-mist-300">{scenario.setup[lang]}</p>

          {!enteredAs && (
            <div className="mt-4">
              <p className="text-sm font-medium">
                {L('Honestly — which corner do you usually enter first?', 'সত্যি করে বলুন — সাধারণত কোন কোণে আগে ঢোকেন?')}
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {(Object.keys(ROLES) as Role[]).map((role) => (
                  <GhostButton
                    key={role}
                    onClick={() => startAs(role)}
                    className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow-400"
                  >
                    {ROLES[role].name[lang]}
                  </GhostButton>
                ))}
              </div>
            </div>
          )}

          {enteredAs && !finished && (
            <div className="mt-4">
              <div className="mb-2 flex gap-1.5" aria-label={L(`Step ${step + 1} of ${scenario.steps.length}`, `ধাপ ${step + 1} / ${scenario.steps.length}`)}>
                {scenario.steps.map((_, i) => (
                  <span
                    key={i}
                    className={`h-2 w-8 rounded-full ${i <= step ? 'bg-glow-400' : 'bg-night-700'}`}
                  />
                ))}
              </div>
              <p className="text-sm font-medium">{scenario.steps[step].prompt[lang]}</p>
              <div className="mt-2 grid gap-2">
                {shuffledChoices(scenario, step).map((choice) => (
                  <GhostButton
                    key={choice.position}
                    onClick={() => choose(choice)}
                    className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glow-400"
                  >
                    {choice.text[lang]}
                  </GhostButton>
                ))}
              </div>
            </div>
          )}

          {feedback && (
            <p className="mt-4 rounded-2xl border border-glow-400/30 bg-glow-500/10 p-4 text-sm leading-relaxed" aria-live="polite">
              {feedback}
            </p>
          )}

          {finished && (
            <div className="mt-4">
              <p className="text-sm leading-relaxed text-mist-300">
                {exitedTriangle(path)
                  ? L('You found an Adult exit in this practice. Notice how that felt — that is the skill growing.', 'এই অনুশীলনে আপনি অ্যাডাল্ট বেরোনোর পথ পেয়েছেন। অনুভূতিটা খেয়াল করুন — এভাবেই দক্ষতা বাড়ে।')
                  : L('No exit this time — that is normal practice data, not failure. Replay and try a different choice, or replay entering from another role.', 'এবার বেরোনো হয়নি — এটা স্বাভাবিক অনুশীলনের তথ্য, ব্যর্থতা নয়। আবার খেলে অন্য পছন্দ চেষ্টা করুন, বা অন্য ভূমিকা থেকে ঢুকে দেখুন।')}
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <PrimaryButton onClick={surpriseScenario}>
                  {L('New scenario', 'নতুন দৃশ্য')}
                </PrimaryButton>
                <GhostButton onClick={() => resetPractice()}>
                  {L('Replay — switch my entry role', 'আবার খেলি — ঢোকার ভূমিকা বদলাই')}
                </GhostButton>
                <GhostButton onClick={() => setMode('reflect')}>
                  {L('See my reflection', 'আমার প্রতিফলন দেখি')}
                </GhostButton>
              </div>
            </div>
          )}
        </div>
      )}

      {mode === 'quiz' && (
        <div>
          <p className="text-sm text-mist-300">
            {L('Read the line. Which corner is speaking?', 'লাইনটা পড়ুন। কোন কোণ থেকে বলা হচ্ছে?')}{' '}
            <span className="text-mist-500">
              ({quizIdx + 1}/{QUIZ.length} · {L('score', 'স্কোর')} {quizScore})
            </span>
          </p>
          <p className="mt-3 rounded-2xl border border-night-700/60 p-4 text-base">{QUIZ[quizIdx].line[lang]}</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {(Object.keys(ROLES) as Role[]).map((role) => (
              <GhostButton
                key={role}
                disabled={quizPick !== null}
                onClick={() => {
                  setQuizPick(role);
                  if (role === QUIZ[quizIdx].answer) setQuizScore((s) => s + 1);
                }}
              >
                {ROLES[role].name[lang]}
              </GhostButton>
            ))}
          </div>
          {quizPick && (
            <div className="mt-4">
              <p className="rounded-2xl border border-glow-400/30 bg-glow-500/10 p-4 text-sm leading-relaxed" aria-live="polite">
                {quizPick === QUIZ[quizIdx].answer
                  ? L('Yes — ', 'হ্যাঁ — ')
                  : `${L('Gentle correction — that looks like', 'নরম সংশোধন — এটা মনে হচ্ছে')} ${ROLES[QUIZ[quizIdx].answer].name[lang]}. `}
                {QUIZ[quizIdx].why[lang]}
              </p>
              <div className="mt-3">
                <PrimaryButton
                  onClick={() => {
                    setQuizPick(null);
                    if (quizIdx + 1 >= QUIZ.length) {
                      setQuizIdx(0);
                      setQuizScore(0);
                    } else {
                      setQuizIdx(quizIdx + 1);
                    }
                  }}
                >
                  {quizIdx + 1 >= QUIZ.length
                    ? L('Play quiz again', 'কুইজ আবার খেলি')
                    : L('Next line', 'পরের লাইন')}
                </PrimaryButton>
              </div>
            </div>
          )}
        </div>
      )}

      {mode === 'reflect' && (
        <div>
          {summary.total === 0 ? (
            <p className="text-sm leading-relaxed text-mist-300">
              {L(
                'No practice yet. One short scenario is enough to start your reflection log — no streak pressure, ever.',
                'এখনো অনুশীলন হয়নি। প্রতিফলন লগ শুরু করতে একটা ছোট দৃশ্যই যথেষ্ট — ধারাবাহিকতার কোনো চাপ নেই, কখনোই নয়।',
              )}
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-night-700/60 p-4">
                <h3 className="font-semibold">{L('Practice, gently counted', 'অনুশীলন, নরমভাবে গোনা')}</h3>
                <p className="mt-1 text-sm text-mist-300">
                  {L(
                    `Practiced on ${summary.practicedLast7} of the last 7 days · ${summary.total} practices total`,
                    `গত ৭ দিনের ${summary.practicedLast7} দিন অনুশীলন · মোট ${summary.total} বার`,
                  )}
                </p>
                <p className="mt-1 text-sm text-mist-300">
                  {L(
                    `Found an Adult exit in ${summary.exits} of ${summary.total} practices`,
                    `${summary.total} বারের মধ্যে ${summary.exits} বার অ্যাডাল্ট বেরোনোর পথ পেয়েছেন`,
                  )}
                </p>
              </div>
              <div className="rounded-2xl border border-night-700/60 p-4">
                <h3 className="font-semibold">{L('Where you enter first', 'কোথা থেকে আগে ঢোকেন')}</h3>
                {(Object.keys(ROLES) as Role[]).map((role) => (
                  <p key={role} className="mt-1 text-sm text-mist-300">
                    {ROLES[role].name[lang]}: {summary.enteredCounts[role]}
                  </p>
                ))}
                {summary.mostEntered && (
                  <p className="mt-2 text-xs text-mist-500">
                    {L(
                      `Most-entered corner so far: ${ROLES[summary.mostEntered].name.en}. A pattern to notice, not a label.`,
                      `এখন পর্যন্ত সবচেয়ে বেশি ঢোকা কোণ: ${ROLES[summary.mostEntered].name.bn}। খেয়াল করার মতো প্যাটার্ন, লেবেল নয়।`,
                    )}
                  </p>
                )}
              </div>
              <div className="rounded-2xl border border-night-700/60 p-4 sm:col-span-2">
                <h3 className="font-semibold">{L('Recent triggers', 'সাম্প্রতিক ট্রিগার')}</h3>
                <ul className="mt-1 list-disc pl-5 text-sm text-mist-300">
                  {summary.recentTriggers.map((trigger, i) => (
                    <li key={i}>{trigger}</li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-mist-500">
                  {L(
                    'This log is local-first and will feed your weekly/monthly reflection report when that arrives.',
                    'এই লগ স্থানীয়ভাবে সংরক্ষিত, সাপ্তাহিক/মাসিক প্রতিফলন প্রতিবেদন এলে সেখানে যুক্ত হবে।',
                  )}
                </p>
              </div>
            </div>
          )}
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <PrimaryButton onClick={() => setMode('practice')}>
              {L('Practice a scenario', 'একটা দৃশ্য অনুশীলন করি')}
            </PrimaryButton>
            {summary.total > 0 && (
              <GhostButton danger onClick={deleteReflections}>
                {L('Delete my reflection log', 'আমার প্রতিফলন লগ মুছে ফেলুন')}
              </GhostButton>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
