/**
 * Notes — two complementary ways to capture what you feel, think, and do:
 * 1. Quick Check-in: 30-second tap-first checkboxes & prompts (great when panic,
 *    anxiety, or depression makes typing hard).
 * 2. Full CBT Thought Record: guided 7-step cognitive restructuring with prompt helpers.
 */
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import { useLanguage } from '../i18n/LanguageContext';
import { addItem, deleteItem, updateItem } from '../lib/db';
import type { ThoughtRecord, WithId } from '../types';
import {
  Card,
  EmptyState,
  Field,
  GhostButton,
  LoadErrorNotice,
  PageHeader,
  PrimaryButton,
  SafetyNote,
  Screen,
  SectionTitle,
  confirmDialog,
  fmtDateTime,
} from './ui';
import { IconJournal } from './icons';

const FEELING_OPTIONS = [
  'Panic / sudden surge',
  'Racing heart / chest tight',
  'Dizzy / short of breath',
  'Anxious / on edge',
  'Overwhelmed / restless',
  'Sad / heavy / tearful',
  'Exhausted / low energy',
  'Numb / disconnected',
  'Calm / hopeful',
];

const THOUGHT_PROMPTS = [
  'Something bad is about to happen',
  'I might faint or lose control',
  'This feeling will never end',
  'I cannot handle today',
  'Nothing I do makes a difference',
  'People will judge me if I panic',
  'I feel like a burden',
];

const BEHAVIOR_OPTIONS = [
  'Avoided a place or task',
  'Checked pulse or symptoms',
  'Stayed in bed / isolated',
  'Used slow 4–6 breathing',
  'Used 5-4-3-2-1 grounding',
  'Played a calm game',
  'Messaged a relative or friend',
  'Drank water / stepped outside',
];

const NEXT_STEP_CHIPS = [
  '2 minutes of 4–6 breathing',
  'Drink a full glass of water',
  'Send a short text to someone I trust',
  'Rest for 15 minutes without guilt',
  'Step outside or open a window',
];

const CBT_PROMPT_HELPERS: Partial<Record<keyof typeof EMPTY_TEXT, string[]>> = {
  evidenceAgainst: [
    'I have felt this wave before and survived it.',
    'Anxious feelings are not proof of danger.',
  ],
  balancedResponse: [
    'This feels intensely uncomfortable right now, not fatal — and it will pass.',
    'Low energy means I need a smaller step, not that I failed.',
  ],
};

const EMPTY_TEXT = {
  situation: '',
  automaticThought: '',
  evidenceFor: '',
  evidenceAgainst: '',
  alternativeThought: '',
  balancedResponse: '',
  nextAction: '',
};

const CBT_FIELDS: {
  key: keyof typeof EMPTY_TEXT;
  label: string;
  hint: string;
}[] = [
  {
    key: 'situation',
    label: 'Situation',
    hint: 'What was happening when the feeling or fear began?',
  },
  {
    key: 'automaticThought',
    label: 'Automatic thought',
    hint: 'What did your mind predict or tell you?',
  },
  {
    key: 'evidenceFor',
    label: 'Evidence for this thought',
    hint: 'What seems to support this interpretation?',
  },
  {
    key: 'evidenceAgainst',
    label: 'Evidence against this thought',
    hint: 'What argues against it? Past experiences? Facts?',
  },
  {
    key: 'alternativeThought',
    label: 'Alternative interpretation',
    hint: 'What else could explain what you are feeling?',
  },
  {
    key: 'balancedResponse',
    label: 'Balanced response',
    hint: 'A realistic, compassionate summary — not forced positivity.',
  },
  {
    key: 'nextAction',
    label: 'Next action',
    hint: 'One small gentle step you can take next.',
  },
];

function toggleList(list: string[], item: string): string[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

/** Account-scoped journal draft key (guest included). The legacy
 *  unscoped draft is deleted on sight, never shown to anyone: it
 *  cannot be attributed to an account safely. */
const journalDraftKey = (uid: string | null) =>
  `psw_journal_draft_${uid ?? 'guest'}`;

export default function ThoughtJournal() {
  const { user } = useAuth();
  // Remount per account so one person's draft/form never carries over.
  return <ThoughtJournalScope key={user?.uid ?? 'guest'} />;
}

function ThoughtJournalScope() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const uid = user?.uid ?? null;
  const {
    items,
    loading,
    error: loadError,
  } = useCollection<ThoughtRecord>(uid, 'thoughtRecords');

  const newestFirst = [...items].sort(
    (a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id),
  );

  const [mode, setMode] = useState<'quick' | 'cbt'>('quick');
  const [form, setForm] = useState<typeof EMPTY_TEXT>(() => {
    try {
      window.localStorage.removeItem('psw_journal_draft');
      const raw = window.localStorage.getItem(journalDraftKey(uid));
      if (raw)
        return {
          ...EMPTY_TEXT,
          ...(JSON.parse(raw) as Partial<typeof EMPTY_TEXT>),
        };
    } catch {
      /* ignore a corrupt draft */
    }
    return EMPTY_TEXT;
  });
  // Autosave the in-progress draft (this account's scope only) so
  // switching tabs or reloading loses nothing.
  useEffect(() => {
    try {
      if (Object.values(form).some((v) => v.trim())) {
        window.localStorage.setItem(journalDraftKey(uid), JSON.stringify(form));
      } else {
        window.localStorage.removeItem(journalDraftKey(uid));
      }
    } catch {
      /* storage may be unavailable */
    }
  }, [form, uid]);
  const [feelings, setFeelings] = useState<string[]>([]);
  const [thoughtTags, setThoughtTags] = useState<string[]>([]);
  const [behaviors, setBehaviors] = useState<string[]>([]);
  const [intensity, setIntensity] = useState<number>(5);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(true);
  const composerRef = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState('');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'quick' | 'cbt'>('all');

  const query = search.trim().toLowerCase();
  const visible = newestFirst.filter((r) => {
    const entryType = r.entryMode ?? 'cbt';
    if (typeFilter !== 'all' && entryType !== typeFilter) return false;
    if (!query) return true;
    const haystack = [
      r.situation,
      r.automaticThought,
      r.balancedResponse,
      r.nextAction,
      ...(r.feelings ?? []),
      ...(r.thoughtTags ?? []),
      ...(r.behaviors ?? []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });

  const setField = (key: keyof typeof EMPTY_TEXT, value: string) => {
    setError(null);
    setForm((f) => ({ ...f, [key]: value }));
  };

  const reset = () => {
    try {
      window.localStorage.removeItem(journalDraftKey(uid));
    } catch {
      /* ignore */
    }
    setForm(EMPTY_TEXT);
    setFeelings([]);
    setThoughtTags([]);
    setBehaviors([]);
    setIntensity(5);
    setEditingId(null);
    setError(null);
  };

  const save = async () => {
    if (!uid || busy) return;
    setError(null);
    setSavedNotice('');

    if (mode === 'cbt') {
      if (!form.situation.trim() || !form.automaticThought.trim()) {
        setError(
          'Please fill in both Situation and Automatic thought before saving a CBT record (or switch to Quick Check-in).',
        );
        return;
      }
    } else {
      const hasAnyQuickContent =
        feelings.length > 0 ||
        thoughtTags.length > 0 ||
        behaviors.length > 0 ||
        form.situation.trim().length > 0 ||
        form.automaticThought.trim().length > 0 ||
        form.nextAction.trim().length > 0;
      if (!hasAnyQuickContent) {
        setError(
          'Check at least one feeling, thought, behavior, or type a quick line before saving.',
        );
        return;
      }
    }

    setBusy(true);
    try {
      const payload: Omit<ThoughtRecord, 'createdAt'> = {
        ...form,
        situation: form.situation.trim(),
        automaticThought:
          form.automaticThought.trim() ||
          thoughtTags[0] ||
          (feelings.length
            ? `Feeling: ${feelings.slice(0, 2).join(', ')}`
            : 'Quick check-in'),
        entryMode: mode,
        feelings,
        thoughtTags,
        behaviors,
        intensity,
      };
      if (editingId) {
        await updateItem(uid, 'thoughtRecords', editingId, payload);
        setSavedNotice('Note updated.');
      } else {
        await addItem(uid, 'thoughtRecords', payload);
        setSavedNotice('Note saved.');
      }
      reset();
      window.setTimeout(() => setSavedNotice(''), 3000);
    } catch {
      setError(
        "Couldn't save this note. Your entries are still here — please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (r: WithId<ThoughtRecord>) => {
    setMode(r.entryMode ?? 'cbt');
    setForm({
      situation: r.situation,
      automaticThought: r.automaticThought,
      evidenceFor: r.evidenceFor,
      evidenceAgainst: r.evidenceAgainst,
      alternativeThought: r.alternativeThought,
      balancedResponse: r.balancedResponse,
      nextAction: r.nextAction,
    });
    setFeelings(r.feelings ?? []);
    setThoughtTags(r.thoughtTags ?? []);
    setBehaviors(r.behaviors ?? []);
    setIntensity(r.intensity ?? 5);
    setEditingId(r.id);
    setShowForm(true);
    setError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const remove = async (id: string) => {
    if (!uid || !(await confirmDialog('Delete this note?'))) return;
    setError(null);
    try {
      await deleteItem(uid, 'thoughtRecords', id);
    } catch {
      setError("Couldn't delete this note. Please try again.");
    }
  };

  return (
    <Screen>
      <PageHeader
        kicker="Feel · Think · Behave"
        title="Notes"
        sub="Capture what you feel, think, and do in 30 seconds with checkboxes & prompts — or work through a full CBT record."
      />

      <LoadErrorNotice message={loadError} />

      <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-start">
        {/* Left column: Quick Check-in / Full CBT Composer */}
        <section ref={composerRef}>
          {!showForm ? (
            <PrimaryButton onClick={() => setShowForm(true)} className="mb-4">
              New note / check-in
            </PrimaryButton>
          ) : (
            <Card className="mb-4">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg text-mist-50">
                  {editingId ? 'Edit note' : 'New note'}
                </h2>
                <div
                  className="inline-flex rounded-2xl border border-night-700 bg-night-950/60 p-0.5"
                  role="group"
                  aria-label="Choose note mode"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMode('quick');
                      setError(null);
                    }}
                    aria-pressed={mode === 'quick'}
                    className={`min-h-9 rounded-xl px-3 text-xs font-semibold ${
                      mode === 'quick'
                        ? 'bg-glow-400 text-on-accent'
                        : 'text-mist-500 hover:text-mist-100'
                    }`}
                  >
                    Quick check-in
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('cbt');
                      setError(null);
                    }}
                    aria-pressed={mode === 'cbt'}
                    className={`min-h-9 rounded-xl px-3 text-xs font-semibold ${
                      mode === 'cbt'
                        ? 'bg-glow-400 text-on-accent'
                        : 'text-mist-500 hover:text-mist-100'
                    }`}
                  >
                    Full CBT
                  </button>
                </div>
              </div>

              {/* 1. FEELINGS CHECKBOXES (available in both modes, first in Quick mode) */}
              <div className="mb-5">
                <p className="mb-2 text-sm font-medium text-mist-100">
                  1. What do you feel right now?{' '}
                  <span className="text-xs font-normal text-mist-500">
                    (tick all that fit)
                  </span>
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {FEELING_OPTIONS.map((item) => (
                    <label
                      key={item}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-2xl border px-3 py-2 text-xs font-medium transition-colors ${
                        feelings.includes(item)
                          ? 'border-glow-400/50 bg-glow-500/15 text-mist-50'
                          : 'border-night-700/70 bg-night-950/35 text-mist-300 hover:border-glow-400/30'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={feelings.includes(item)}
                        onChange={() => {
                          setError(null);
                          setFeelings((prev) => toggleList(prev, item));
                        }}
                      />
                      <span>{item}</span>
                    </label>
                  ))}
                </div>
                <div className="mt-3">
                  <div className="mb-1 flex items-center justify-between text-xs text-mist-500">
                    <span>Overall intensity</span>
                    <span className="font-semibold text-glow-300">
                      {intensity}/10
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Feeling intensity"
                    min={1}
                    max={10}
                    value={intensity}
                    onChange={(e) => setIntensity(Number(e.target.value))}
                  />
                </div>
              </div>

              {/* 2. THOUGHT PROMPT CHIPS */}
              <div className="mb-5">
                <p className="mb-2 text-sm font-medium text-mist-100">
                  2. What is your mind saying?{' '}
                  <span className="text-xs font-normal text-mist-500">
                    (tap common thoughts or write below)
                  </span>
                </p>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {THOUGHT_PROMPTS.map((prompt) => {
                    const active = thoughtTags.includes(prompt);
                    return (
                      <button
                        key={prompt}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setError(null);
                          setThoughtTags((prev) => toggleList(prev, prompt));
                        }}
                        className={`rounded-full border px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                          active
                            ? 'border-glow-400/60 bg-glow-500/20 text-glow-300'
                            : 'border-night-700 bg-night-950/40 text-mist-300 hover:border-glow-400/30'
                        }`}
                      >
                        {active ? '✓ ' : '+ '}
                        {prompt}
                      </button>
                    );
                  })}
                </div>

                {mode === 'quick' && (
                  <div className="space-y-3">
                    <Field label="What triggered this or what's happening? (optional)">
                      <input
                        type="text"
                        value={form.situation}
                        onChange={(e) => setField('situation', e.target.value)}
                        placeholder="e.g. Crowded bus, waking up heavy, before a call…"
                        enterKeyHint="done"
                      />
                    </Field>
                    <Field label="Anything else on your mind? (optional)">
                      <textarea
                        rows={2}
                        value={form.automaticThought}
                        onChange={(e) =>
                          setField('automaticThought', e.target.value)
                        }
                        placeholder="Write one honest sentence if you want…"
                      />
                    </Field>
                  </div>
                )}
              </div>

              {/* 3. BEHAVIORS CHECKBOXES & NEXT TINY STEP */}
              <div className="mb-5">
                <p className="mb-2 text-sm font-medium text-mist-100">
                  3. How did you react or cope?{' '}
                  <span className="text-xs font-normal text-mist-500">
                    (behaviors)
                  </span>
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {BEHAVIOR_OPTIONS.map((item) => (
                    <label
                      key={item}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-2xl border px-3 py-2 text-xs font-medium transition-colors ${
                        behaviors.includes(item)
                          ? 'border-glow-400/50 bg-glow-500/15 text-mist-50'
                          : 'border-night-700/70 bg-night-950/35 text-mist-300 hover:border-glow-400/30'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={behaviors.includes(item)}
                        onChange={() => {
                          setError(null);
                          setBehaviors((prev) => toggleList(prev, item));
                        }}
                      />
                      <span>{item}</span>
                    </label>
                  ))}
                </div>

                {mode === 'quick' && (
                  <div className="mt-3">
                    <p className="mb-1.5 text-xs font-medium text-mist-500">
                      Pick one gentle next step (optional):
                    </p>
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {NEXT_STEP_CHIPS.map((step) => (
                        <button
                          key={step}
                          type="button"
                          onClick={() => setField('nextAction', step)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                            form.nextAction === step
                              ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                              : 'border-night-700 text-mist-500 hover:text-mist-100'
                          }`}
                        >
                          {step}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={form.nextAction}
                      onChange={(e) => setField('nextAction', e.target.value)}
                      placeholder="Or type your own tiny step…"
                      enterKeyHint="done"
                      aria-label="Next tiny step"
                    />
                  </div>
                )}
              </div>

              {/* FULL CBT FIELDS */}
              {mode === 'cbt' && (
                <div className="mb-4 border-t border-night-700/70 pt-4">
                  {CBT_FIELDS.map((f) => {
                    const helpers = CBT_PROMPT_HELPERS[f.key];
                    return (
                      <div key={f.key} className="mb-3">
                        <Field label={f.label} hint={f.hint}>
                          <textarea
                            rows={
                              f.key === 'situation' ||
                              f.key === 'automaticThought'
                                ? 2
                                : 3
                            }
                            value={form[f.key]}
                            onChange={(e) => setField(f.key, e.target.value)}
                          />
                        </Field>
                        {helpers && (
                          <div className="-mt-2 mb-2 flex flex-wrap gap-1.5">
                            {helpers.map((h) => (
                              <button
                                key={h}
                                type="button"
                                onClick={() => setField(f.key, h)}
                                className="rounded-full border border-night-700 bg-night-950/40 px-2.5 py-1 text-[11px] text-mist-500 hover:border-glow-400/40 hover:text-glow-300"
                              >
                                Use prompt: “{h}”
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {error && (
                <p
                  role="alert"
                  className="mb-3 rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 px-3.5 py-2.5 text-xs text-rosesoft-300"
                >
                  {error}
                </p>
              )}
              {savedNotice && (
                <p
                  role="status"
                  className="mb-3 text-xs font-semibold text-glow-300"
                >
                  {savedNotice}
                </p>
              )}

              <div className="flex gap-2">
                {editingId && (
                  <GhostButton onClick={reset}>Cancel edit</GhostButton>
                )}
                <PrimaryButton onClick={save} disabled={busy}>
                  {busy
                    ? 'Saving…'
                    : editingId
                      ? 'Save changes'
                      : mode === 'quick'
                        ? 'Save quick check-in'
                        : 'Save CBT record'}
                </PrimaryButton>
              </div>
            </Card>
          )}
        </section>

        {/* Right column: Filterable & Searchable History */}
        <section>
          <SectionTitle sub="Spot patterns in your feelings, thoughts, and behaviors.">
            Previous entries
          </SectionTitle>
          {items.length > 0 && (
            <div className="mb-4 space-y-3">
              <Field label="Search notes" className="!mb-0">
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search feelings, thoughts, behaviors…"
                  enterKeyHint="search"
                />
              </Field>
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="Filter notes by type"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'quick', label: 'Quick check-ins' },
                    { id: 'cbt', label: 'Full CBT' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTypeFilter(f.id)}
                    aria-pressed={typeFilter === f.id}
                    className={`min-h-10 rounded-full border px-3.5 text-xs font-medium ${
                      typeFilter === f.id
                        ? 'border-glow-400/60 bg-glow-500/15 text-glow-300'
                        : 'border-night-700 text-mist-500 hover:text-mist-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {loading ? (
            <p className="text-sm text-mist-600">Loading…</p>
          ) : items.length === 0 && !loadError ? (
            <Card>
              <EmptyState
                icon={<IconJournal className="h-5 w-5" />}
                title={t('empty.notesTitle')}
                body={t('empty.notesBody')}
                action={
                  <PrimaryButton
                    onClick={() => {
                      setShowForm(true);
                      composerRef.current
                        ?.querySelector<HTMLElement>('input, textarea, button')
                        ?.focus();
                    }}
                    className="min-h-11"
                  >
                    {t('empty.notesCta')}
                  </PrimaryButton>
                }
              />
            </Card>
          ) : visible.length === 0 ? (
            <Card>
              <EmptyState
                icon={<IconJournal className="h-5 w-5" />}
                title="No matching notes"
                body="Try another word or clear the filter."
                action={
                  <GhostButton
                    onClick={() => {
                      setSearch('');
                      setTypeFilter('all');
                    }}
                  >
                    Reset search &amp; filter
                  </GhostButton>
                }
              />
            </Card>
          ) : (
            <div className="space-y-3">
              {visible.map((r) => (
                <Card key={r.id}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-mist-600">
                      {fmtDateTime(r.createdAt)}
                    </p>
                    <div className="flex items-center gap-1.5">
                      {typeof r.intensity === 'number' && (
                        <span className="rounded-full border border-night-700 px-2 py-0.5 text-[11px] text-mist-500">
                          {r.intensity}/10
                        </span>
                      )}
                      <span className="rounded-full border border-glow-400/30 bg-glow-500/10 px-2.5 py-0.5 text-[11px] font-medium text-glow-300">
                        {(r.entryMode ?? 'cbt') === 'quick'
                          ? 'Quick check-in'
                          : 'Full CBT'}
                      </span>
                    </div>
                  </div>

                  {r.feelings && r.feelings.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1">
                      {r.feelings.map((f) => (
                        <span
                          key={f}
                          className="rounded-full border border-warm-300/30 bg-warm-300/10 px-2.5 py-0.5 text-[11px] text-warm-300"
                        >
                          {f}
                        </span>
                      ))}
                    </div>
                  )}

                  {r.situation && (
                    <p className="mb-1 text-sm wrap-anywhere">
                      <span className="text-mist-500">Situation: </span>
                      <span className="text-mist-100">{r.situation}</span>
                    </p>
                  )}

                  {r.automaticThought && (
                    <p className="mb-1 text-sm wrap-anywhere">
                      <span className="text-mist-500">Thought: </span>
                      <span className="italic text-mist-100">
                        “{r.automaticThought}”
                      </span>
                    </p>
                  )}

                  {r.thoughtTags && r.thoughtTags.length > 0 && (
                    <div className="my-1.5 flex flex-wrap gap-1">
                      {r.thoughtTags.map((t) => (
                        <span
                          key={t}
                          className="rounded-full border border-night-700 bg-night-950/45 px-2.5 py-0.5 text-[11px] text-mist-300"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}

                  {r.behaviors && r.behaviors.length > 0 && (
                    <div className="my-1.5 flex flex-wrap gap-1">
                      {r.behaviors.map((b) => (
                        <span
                          key={b}
                          className="rounded-full border border-glow-400/30 bg-glow-500/10 px-2.5 py-0.5 text-[11px] text-glow-300"
                        >
                          {b}
                        </span>
                      ))}
                    </div>
                  )}

                  {r.balancedResponse && (
                    <p className="mt-2 rounded-2xl border border-glow-500/20 bg-glow-500/10 p-3 text-sm leading-relaxed text-mist-100 wrap-anywhere">
                      {r.balancedResponse}
                    </p>
                  )}

                  {r.nextAction && (
                    <p className="mt-2 text-sm text-mist-300 wrap-anywhere">
                      Next: {r.nextAction}
                    </p>
                  )}

                  <div className="mt-2 flex gap-2">
                    <button
                      onClick={() => startEdit(r)}
                      className="inline-flex min-h-11 items-center px-2 text-xs text-glow-300"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => remove(r.id)}
                      className="inline-flex min-h-11 items-center px-2 text-xs text-rosesoft-300/80"
                    >
                      Delete
                    </button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>

      <SafetyNote />
    </Screen>
  );
}
