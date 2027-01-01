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
import { formatScaleValue } from '../i18n/format';
import { addItem, deleteItem, updateItem } from '../lib/db';
import { preferredScrollBehavior } from '../lib/scroll';
import {
  isJournalDraftEmpty,
  readJournalDraft,
  removeJournalDraft,
  subscribeJournalDraft,
  writeJournalDraft,
} from '../lib/journalDraft';
import type { ThoughtRecord, WithId } from '../types';
import {
  Card,
  EmptyState,
  Field,
  GhostButton,
  LoadErrorNotice,
  PageHeader,
  PrimaryButton,
  CrisisTextBanner,
  SafetyNote,
  Screen,
  SectionTitle,
  confirmDialog,
  fmtDateTime,
} from './ui';
import { IconJournal } from './icons';
import LocalSearchPanel from './LocalSearchPanel';

/**
 * Gentle character count for the quick-note composer (#316). No hard
 * limit — the count only reassures. It updates visually as the person
 * types; the polite live announcement is debounced so screen readers
 * are not interrupted on every keystroke.
 */
function QuickNoteCharCount({
  count,
  language,
  tr,
}: {
  count: number;
  language: 'en' | 'bn';
  tr: (en: string, bn: string) => string;
}) {
  const [announced, setAnnounced] = useState(count);
  useEffect(() => {
    const timer = window.setTimeout(() => setAnnounced(count), 800);
    return () => window.clearTimeout(timer);
  }, [count]);
  const fmt = (n: number) =>
    new Intl.NumberFormat(language === 'bn' ? 'bn-BD' : 'en-GB').format(n);
  const label = (n: number) =>
    tr(
      `${fmt(n)} character${n === 1 ? '' : 's'} in this quick note`,
      `এই ছোট নোটে ${fmt(n)}টি অক্ষর`,
    );
  return (
    <p className="mb-4 text-right text-xs text-mist-500">
      <span aria-hidden="true">{label(count)}</span>
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {label(announced)}
      </span>
    </p>
  );
}

// [English, Bangla] pairs: English is the stored value, Bangla the label
// shown in Bangla mode (also for entries saved earlier in English).
const FEELING_OPTIONS: [string, string][] = [
  ['Panic / sudden surge', 'প্যানিক / হঠাৎ ঢেউ'],
  ['Racing heart / chest tight', 'বুক ধড়ফড় / বুক চেপে আসা'],
  ['Dizzy / short of breath', 'মাথা ঘোরা / শ্বাসকষ্ট'],
  ['Anxious / on edge', 'উদ্বিগ্ন / অস্থির'],
  ['Overwhelmed / restless', 'অভিভূত / ছটফটে'],
  ['Sad / heavy / tearful', 'মন খারাপ / ভারী / কান্না পাচ্ছে'],
  ['Exhausted / low energy', 'ক্লান্ত / কম শক্তি'],
  ['Numb / disconnected', 'অসাড় / বিচ্ছিন্ন লাগছে'],
  ['Calm / hopeful', 'শান্ত / আশাবাদী'],
];

const THOUGHT_PROMPTS: [string, string][] = [
  ['Something bad is about to happen', 'খারাপ কিছু ঘটতে যাচ্ছে'],
  [
    'I might faint or lose control',
    'আমি অজ্ঞান হয়ে যেতে পারি বা নিয়ন্ত্রণ হারাতে পারি',
  ],
  ['This feeling will never end', 'এই অনুভূতি কখনো শেষ হবে না'],
  ['I cannot handle today', 'আজ আমি সামলাতে পারব না'],
  ['Nothing I do makes a difference', 'আমি যা-ই করি, কোনো লাভ হয় না'],
  ['People will judge me if I panic', 'প্যানিক হলে মানুষ আমাকে বিচার করবে'],
  ['I feel like a burden', 'নিজেকে বোঝা মনে হচ্ছে'],
];

const BEHAVIOR_OPTIONS: [string, string][] = [
  ['Avoided a place or task', 'কোনো জায়গা বা কাজ এড়িয়ে গেছি'],
  ['Checked pulse or symptoms', 'নাড়ি বা উপসর্গ যাচাই করেছি'],
  ['Stayed in bed / isolated', 'বিছানায় ছিলাম / একা হয়ে গেছি'],
  ['Used slow 4–6 breathing', 'ধীর 4–6 শ্বাস ব্যবহার করেছি'],
  ['Used 5-4-3-2-1 grounding', '5-4-3-2-1 গ্রাউন্ডিং ব্যবহার করেছি'],
  ['Played a calm game', 'শান্ত একটি গেম খেলেছি'],
  ['Messaged a relative or friend', 'আত্মীয় বা বন্ধুকে বার্তা পাঠিয়েছি'],
  ['Drank water / stepped outside', 'পানি খেয়েছি / বাইরে গেছি'],
];

const NEXT_STEP_CHIPS: [string, string][] = [
  ['2 minutes of 4–6 breathing', '2 মিনিট 4–6 শ্বাস'],
  ['Drink a full glass of water', 'এক গ্লাস পানি খান'],
  ['Send a short text to someone I trust', 'বিশ্বস্ত কাউকে ছোট একটি বার্তা পাঠান'],
  ['Rest for 15 minutes without guilt', 'অপরাধবোধ ছাড়া 15 মিনিট বিশ্রাম নিন'],
  ['Step outside or open a window', 'বাইরে যান বা জানালা খুলুন'],
];

const CBT_PROMPT_HELPERS: Partial<
  Record<keyof typeof EMPTY_TEXT, [string, string][]>
> = {
  evidenceAgainst: [
    [
      'I have felt this wave before and survived it.',
      'আগেও এমন ঢেউ অনুভব করেছি এবং তা পেরিয়ে এসেছি।',
    ],
    [
      'Anxious feelings are not proof of danger.',
      'উদ্বেগের অনুভূতি বিপদের প্রমাণ নয়।',
    ],
  ],
  balancedResponse: [
    [
      "This feels intensely uncomfortable right now. I don't have to decide what it means; if symptoms are new, severe, or worrying, I can call 999 or seek urgent care.",
      'এখন খুব অস্বস্তি লাগছে। এর মানে কী, তা আমাকে এখনই ঠিক করতে হবে না; লক্ষণ নতুন, গুরুতর বা উদ্বেগজনক হলে 999-এ কল করতে বা জরুরি চিকিৎসা নিতে পারি।',
    ],
    [
      'Low energy means I need a smaller step, not that I failed.',
      'কম শক্তি মানে আমার ছোট পদক্ষেপ দরকার, আমি ব্যর্থ হয়েছি তা নয়।',
    ],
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
  label: [string, string];
  hint: [string, string];
}[] = [
  {
    key: 'situation',
    label: ['Situation', 'পরিস্থিতি'],
    hint: [
      'What was happening when the feeling or fear began?',
      'অনুভূতি বা ভয় শুরু হওয়ার সময় কী ঘটছিল?',
    ],
  },
  {
    key: 'automaticThought',
    label: ['Automatic thought', 'স্বয়ংক্রিয় ভাবনা'],
    hint: [
      'What did your mind predict or tell you?',
      'আপনার মন কী বলছিল বা অনুমান করছিল?',
    ],
  },
  {
    key: 'evidenceFor',
    label: ['Evidence for this thought', 'এই ভাবনার পক্ষে প্রমাণ'],
    hint: [
      'What seems to support this interpretation?',
      'কী এই ব্যাখ্যাকে সমর্থন করে বলে মনে হচ্ছে?',
    ],
  },
  {
    key: 'evidenceAgainst',
    label: ['Evidence against this thought', 'এই ভাবনার বিপক্ষে প্রমাণ'],
    hint: [
      'What argues against it? Past experiences? Facts?',
      'কী এর বিপক্ষে যায়? আগের অভিজ্ঞতা? তথ্য?',
    ],
  },
  {
    key: 'alternativeThought',
    label: ['Alternative interpretation', 'বিকল্প ব্যাখ্যা'],
    hint: [
      'What else could explain what you are feeling?',
      'আপনি যা অনুভব করছেন তার আর কী ব্যাখ্যা হতে পারে?',
    ],
  },
  {
    key: 'balancedResponse',
    label: ['Balanced response', 'ভারসাম্যপূর্ণ সাড়া'],
    hint: [
      'A realistic, compassionate summary — not forced positivity.',
      'বাস্তবসম্মত, সহানুভূতিশীল সারাংশ — জোর করে ইতিবাচক নয়।',
    ],
  },
  {
    key: 'nextAction',
    label: ['Next action', 'পরবর্তী পদক্ষেপ'],
    hint: [
      'One small gentle step you can take next.',
      'এরপর নিতে পারেন এমন একটি ছোট্ট সহজ পদক্ষেপ।',
    ],
  },
];

function toggleList(list: string[], item: string): string[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export default function ThoughtJournal() {
  const { user } = useAuth();
  // Remount per account so one person's draft/form never carries over.
  return <ThoughtJournalScope key={user?.uid ?? 'guest'} />;
}

function ThoughtJournalScope() {
  const { user } = useAuth();
  const { t, tr, language } = useLanguage();
  // Display label for a stored English option value (history chips).
  const storedLabel = (options: [string, string][], value: string) => {
    const pair = options.find(([en]) => en === value);
    return pair ? tr(pair[0], pair[1]) : value;
  };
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
  // The draft is AES-GCM encrypted at rest (lib/journalDraft). A
  // legacy plain-JSON draft is served immediately and migrated; an
  // encrypted draft decrypts a moment after mount, so autosave
  // stays paused until hydration lands — otherwise the initial
  // empty form would delete the stored draft before it is read.
  const [initialDraft] = useState(() => {
    try {
      // Legacy unscoped draft: deleted on sight, never shown to
      // anyone — it cannot be attributed to an account safely.
      window.localStorage.removeItem('psw_journal_draft');
    } catch {
      /* storage may be unavailable */
    }
    return readJournalDraft(uid);
  });
  const [form, setForm] = useState<typeof EMPTY_TEXT>(() => ({
    ...EMPTY_TEXT,
    ...initialDraft.draft,
  }));
  const [draftReady, setDraftReady] = useState(() => !initialDraft.pending);
  useEffect(() => {
    if (draftReady) return;
    const apply = () => {
      const { draft, pending } = readJournalDraft(uid);
      if (pending) return;
      // Fill only fields the person has not typed into yet.
      setForm((current) => {
        const next = { ...current };
        for (const field of Object.keys(
          EMPTY_TEXT,
        ) as (keyof typeof EMPTY_TEXT)[]) {
          if (!next[field].trim()) next[field] = draft[field];
        }
        return next;
      });
      setDraftReady(true);
    };
    apply();
    return subscribeJournalDraft(apply);
  }, [draftReady, uid]);
  // Autosave the in-progress draft (this account's scope only) so
  // switching tabs or reloading loses nothing.
  useEffect(() => {
    if (!draftReady) return;
    if (isJournalDraftEmpty(form)) removeJournalDraft(uid);
    else writeJournalDraft(form, uid);
  }, [form, uid, draftReady]);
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
    removeJournalDraft(uid);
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
          tr(
            'Please fill in both Situation and Automatic thought before saving a CBT record (or switch to Quick Check-in).',
            'CBT রেকর্ড সংরক্ষণের আগে পরিস্থিতি ও স্বয়ংক্রিয় ভাবনা দুটোই লিখুন (অথবা দ্রুত চেক-ইনে যান)।',
          ),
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
          tr(
            'Check at least one feeling, thought, behavior, or type a quick line before saving.',
            'সংরক্ষণের আগে অন্তত একটি অনুভূতি, ভাবনা বা আচরণ টিক দিন, অথবা ছোট একটি লাইন লিখুন।',
          ),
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
          (thoughtTags[0]
            ? storedLabel(THOUGHT_PROMPTS, thoughtTags[0])
            : '') ||
          (feelings.length
            ? tr(
                `Feeling: ${feelings.slice(0, 2).join(', ')}`,
                `অনুভূতি: ${feelings
                  .slice(0, 2)
                  .map((f) => storedLabel(FEELING_OPTIONS, f))
                  .join(', ')}`,
              )
            : tr('Quick check-in', 'দ্রুত চেক-ইন')),
        entryMode: mode,
        feelings,
        thoughtTags,
        behaviors,
        intensity,
      };
      if (editingId) {
        await updateItem(uid, 'thoughtRecords', editingId, payload);
        setSavedNotice(tr('Note updated.', 'নোট হালনাগাদ হয়েছে।'));
      } else {
        await addItem(uid, 'thoughtRecords', payload);
        setSavedNotice(tr('Note saved.', 'নোট সংরক্ষিত হয়েছে।'));
      }
      reset();
      window.setTimeout(() => setSavedNotice(''), 6000);
    } catch {
      setError(
        tr(
          "Couldn't save this note. Your entries are still here — please try again.",
          'এই নোটটি সংরক্ষণ করা যায়নি। আপনার লেখা এখানেই আছে — আবার চেষ্টা করুন।',
        ),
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
    window.scrollTo({ top: 0, behavior: preferredScrollBehavior() });
  };

  const remove = async (id: string) => {
    if (
      !uid ||
      !(await confirmDialog(tr('Delete this note?', 'এই নোটটি মুছে ফেলবেন?')))
    )
      return;
    setError(null);
    setSavedNotice('');
    try {
      await deleteItem(uid, 'thoughtRecords', id);
      setSavedNotice(tr('Note deleted.', 'নোট মুছে ফেলা হয়েছে।'));
      window.setTimeout(() => setSavedNotice(''), 6000);
    } catch {
      setError(
        tr(
          "Couldn't delete this note. Please try again.",
          'এই নোটটি মুছে ফেলা যায়নি। আবার চেষ্টা করুন।',
        ),
      );
    }
  };

  return (
    <Screen>
      <PageHeader
        kicker={tr('Feel · Think · Behave', 'অনুভব · ভাবনা · আচরণ')}
        title={tr('Notes', 'নোট')}
        sub={tr(
          'Capture what you feel, think, and do in 30 seconds with checkboxes & prompts — or work through a full CBT record.',
          'চেকবক্স ও প্রম্পট দিয়ে 30 সেকেন্ডে আপনার অনুভূতি, ভাবনা ও আচরণ লিখুন — অথবা পূর্ণ CBT রেকর্ড করুন।',
        )}
      />

      <LoadErrorNotice message={loadError} />

      <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-start">
        {/* Left column: Quick Check-in / Full CBT Composer */}
        <section ref={composerRef}>
          {!showForm ? (
            <PrimaryButton onClick={() => setShowForm(true)} className="mb-4">
              {tr('New note / check-in', 'নতুন নোট / চেক-ইন')}
            </PrimaryButton>
          ) : (
            <Card className="mb-4">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg text-mist-50">
                  {editingId
                    ? tr('Edit note', 'নোট সম্পাদনা করুন')
                    : tr('New note', 'নতুন নোট')}
                </h2>
                <div
                  className="inline-flex rounded-2xl border border-night-700 bg-night-950/60 p-0.5"
                  role="group"
                  aria-label={tr('Choose note mode', 'নোটের ধরন বেছে নিন')}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMode('quick');
                      setError(null);
                    }}
                    aria-pressed={mode === 'quick'}
                    className={`min-h-11 rounded-xl px-3 text-xs font-semibold ${
                      mode === 'quick'
                        ? 'bg-glow-400 text-on-accent'
                        : 'text-mist-500 hover:text-mist-100'
                    }`}
                  >
                    {tr('Quick check-in', 'দ্রুত চেক-ইন')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('cbt');
                      setError(null);
                    }}
                    aria-pressed={mode === 'cbt'}
                    className={`min-h-11 rounded-xl px-3 text-xs font-semibold ${
                      mode === 'cbt'
                        ? 'bg-glow-400 text-on-accent'
                        : 'text-mist-500 hover:text-mist-100'
                    }`}
                  >
                    {tr('Full CBT', 'পূর্ণ CBT')}
                  </button>
                </div>
              </div>

              {/* 1. FEELINGS CHECKBOXES (available in both modes, first in Quick mode) */}
              <div className="mb-5">
                <p className="mb-2 text-sm font-medium text-mist-100">
                  {tr(
                    '1. What do you feel right now?',
                    '1. এখন আপনি কী অনুভব করছেন?',
                  )}{' '}
                  <span className="text-xs font-normal text-mist-500">
                    {tr('(tick all that fit)', '(যা যা মেলে সব টিক দিন)')}
                  </span>
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {FEELING_OPTIONS.map(([item, itemBn]) => (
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
                      <span>{tr(item, itemBn)}</span>
                    </label>
                  ))}
                </div>
                <div className="mt-3">
                  <div className="mb-1 flex items-center justify-between text-xs text-mist-500">
                    <span>{tr('Overall intensity', 'সার্বিক তীব্রতা')}</span>
                    <span className="font-semibold text-glow-300">
                      {intensity}/10
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label={tr('Feeling intensity', 'অনুভূতির তীব্রতা')}
                    min={1}
                    max={10}
                    value={intensity}
                    onChange={(e) => setIntensity(Number(e.target.value))}
                    aria-valuetext={formatScaleValue(intensity, 10, language)}
                  />
                </div>
              </div>

              {/* 2. THOUGHT PROMPT CHIPS */}
              <div className="mb-5">
                <p className="mb-2 text-sm font-medium text-mist-100">
                  {tr('2. What is your mind saying?', '2. আপনার মন কী বলছে?')}{' '}
                  <span className="text-xs font-normal text-mist-500">
                    {tr(
                      '(tap common thoughts or write below)',
                      '(সাধারণ ভাবনায় চাপ দিন বা নিচে লিখুন)',
                    )}
                  </span>
                </p>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {THOUGHT_PROMPTS.map(([prompt, promptBn]) => {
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
                        {tr(prompt, promptBn)}
                      </button>
                    );
                  })}
                </div>

                {mode === 'quick' && (
                  <div className="space-y-3">
                    <Field
                      label={tr(
                        "What triggered this or what's happening? (optional)",
                        'কী থেকে এটি শুরু হলো বা কী ঘটছে? (ঐচ্ছিক)',
                      )}
                    >
                      <input
                        type="text"
                        value={form.situation}
                        onChange={(e) => setField('situation', e.target.value)}
                        placeholder={tr(
                          'e.g. Crowded bus, waking up heavy, before a call…',
                          'যেমন ভিড়ের বাস, ঘুম থেকে উঠে ভারী লাগা, কলের আগে…',
                        )}
                        enterKeyHint="done"
                      />
                    </Field>
                    <Field
                      label={tr(
                        'Anything else on your mind? (optional)',
                        'মনে আর কিছু আছে? (ঐচ্ছিক)',
                      )}
                    >
                      <textarea
                        rows={2}
                        value={form.automaticThought}
                        onChange={(e) =>
                          setField('automaticThought', e.target.value)
                        }
                        placeholder={tr(
                          'Write one honest sentence if you want…',
                          'চাইলে একটি সত্যি বাক্য লিখুন…',
                        )}
                      />
                    </Field>
                  </div>
                )}
              </div>

              {/* 3. BEHAVIORS CHECKBOXES & NEXT TINY STEP */}
              <div className="mb-5">
                <p className="mb-2 text-sm font-medium text-mist-100">
                  {tr(
                    '3. How did you react or cope?',
                    '3. আপনি কীভাবে সাড়া দিলেন বা সামলালেন?',
                  )}{' '}
                  <span className="text-xs font-normal text-mist-500">
                    {tr('(behaviors)', '(আচরণ)')}
                  </span>
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {BEHAVIOR_OPTIONS.map(([item, itemBn]) => (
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
                      <span>{tr(item, itemBn)}</span>
                    </label>
                  ))}
                </div>

                {mode === 'quick' && (
                  <div className="mt-3">
                    <p className="mb-1.5 text-xs font-medium text-mist-500">
                      {tr(
                        'Pick one gentle next step (optional):',
                        'একটি সহজ পরবর্তী পদক্ষেপ বেছে নিন (ঐচ্ছিক):',
                      )}
                    </p>
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {NEXT_STEP_CHIPS.map(([step, stepBn]) => (
                        <button
                          key={step}
                          type="button"
                          onClick={() =>
                            setField('nextAction', tr(step, stepBn))
                          }
                          className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                            form.nextAction === tr(step, stepBn)
                              ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                              : 'border-night-700 text-mist-500 hover:text-mist-100'
                          }`}
                        >
                          {tr(step, stepBn)}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={form.nextAction}
                      onChange={(e) => setField('nextAction', e.target.value)}
                      placeholder={tr(
                        'Or type your own tiny step…',
                        'অথবা নিজের ছোট পদক্ষেপটি লিখুন…',
                      )}
                      enterKeyHint="done"
                      aria-label={tr('Next tiny step', 'পরবর্তী ছোট পদক্ষেপ')}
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
                        <Field
                          label={tr(f.label[0], f.label[1])}
                          hint={tr(f.hint[0], f.hint[1])}
                        >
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
                            {helpers.map(([h, hBn]) => (
                              <button
                                key={h}
                                type="button"
                                onClick={() => setField(f.key, tr(h, hBn))}
                                className="inline-flex min-h-11 items-center rounded-full border border-night-700 bg-night-950/40 px-3 py-1.5 text-left text-xs leading-snug text-mist-500 hover:border-glow-400/40 hover:text-glow-300"
                              >
                                {tr(
                                  `Use prompt: “${h}”`,
                                  `প্রম্পট ব্যবহার করুন: “${hBn}”`,
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {mode === 'quick' && (
                <QuickNoteCharCount
                  count={
                    form.situation.length +
                    form.automaticThought.length +
                    form.nextAction.length
                  }
                  language={language}
                  tr={tr}
                />
              )}
              <CrisisTextBanner text={Object.values(form)} />
              {error && (
                <p
                  role="alert"
                  className="mb-3 rounded-2xl border border-rosesoft-300/30 bg-rosesoft-300/10 px-3.5 py-2.5 text-xs text-rosesoft-300"
                >
                  {error}
                </p>
              )}
              <p
                role="status"
                aria-live="polite"
                aria-atomic="true"
                className={
                  savedNotice
                    ? 'mb-3 text-xs font-semibold text-glow-300'
                    : 'sr-only'
                }
              >
                {savedNotice}
              </p>

              <div className="flex gap-2">
                {editingId && (
                  <GhostButton onClick={reset}>
                    {tr('Cancel edit', 'সম্পাদনা বাতিল করুন')}
                  </GhostButton>
                )}
                <PrimaryButton onClick={save} disabled={busy}>
                  {busy
                    ? tr('Saving…', 'সংরক্ষণ হচ্ছে…')
                    : editingId
                      ? tr('Save changes', 'পরিবর্তন সংরক্ষণ করুন')
                      : mode === 'quick'
                        ? tr('Save quick check-in', 'দ্রুত চেক-ইন সংরক্ষণ করুন')
                        : tr('Save CBT record', 'CBT রেকর্ড সংরক্ষণ করুন')}
                </PrimaryButton>
              </div>
            </Card>
          )}
        </section>

        {/* Right column: Filterable & Searchable History */}
        <section>
          <SectionTitle
            sub={tr(
              'Spot patterns in your feelings, thoughts, and behaviors.',
              'আপনার অনুভূতি, ভাবনা ও আচরণের ধাঁচ লক্ষ করুন।',
            )}
          >
            {tr('Previous entries', 'আগের লেখা')}
          </SectionTitle>
          <LocalSearchPanel thoughtRecords={items} />
          {items.length > 0 && (
            <div className="mb-4 space-y-3">
              <Field label={tr('Search notes', 'নোট খুঁজুন')} className="!mb-0">
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tr(
                    'Search feelings, thoughts, behaviors…',
                    'অনুভূতি, ভাবনা, আচরণ খুঁজুন…',
                  )}
                  enterKeyHint="search"
                />
              </Field>
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label={tr('Filter notes by type', 'ধরন অনুযায়ী নোট ছাঁকুন')}
              >
                {(
                  [
                    { id: 'all', label: ['All', 'সব'] },
                    { id: 'quick', label: ['Quick check-ins', 'দ্রুত চেক-ইন'] },
                    { id: 'cbt', label: ['Full CBT', 'পূর্ণ CBT'] },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTypeFilter(f.id)}
                    aria-pressed={typeFilter === f.id}
                    className={`min-h-11 rounded-full border px-3.5 text-xs font-medium ${
                      typeFilter === f.id
                        ? 'border-glow-400/60 bg-glow-500/15 text-glow-300'
                        : 'border-night-700 text-mist-500 hover:text-mist-100'
                    }`}
                  >
                    {tr(f.label[0], f.label[1])}
                  </button>
                ))}
              </div>
            </div>
          )}

          {loading ? (
            <p role="status" className="text-sm text-mist-600">
              {tr('Loading…', 'লোড হচ্ছে…')}
            </p>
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
                title={tr('No matching notes', 'মিলে যাওয়া নোট নেই')}
                body={tr(
                  'Try another word or clear the filter.',
                  'অন্য শব্দ চেষ্টা করুন বা ছাঁকনি মুছে ফেলুন।',
                )}
                action={
                  <GhostButton
                    onClick={() => {
                      setSearch('');
                      setTypeFilter('all');
                    }}
                  >
                    {tr('Reset search & filter', 'খোঁজ ও ছাঁকনি রিসেট করুন')}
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
                        <span className="rounded-full border border-night-700 px-2 py-0.5 text-xs text-mist-500">
                          {r.intensity}/10
                        </span>
                      )}
                      <span className="rounded-full border border-glow-400/30 bg-glow-500/10 px-2.5 py-0.5 text-xs font-medium text-glow-300">
                        {(r.entryMode ?? 'cbt') === 'quick'
                          ? tr('Quick check-in', 'দ্রুত চেক-ইন')
                          : tr('Full CBT', 'পূর্ণ CBT')}
                      </span>
                    </div>
                  </div>

                  {r.feelings && r.feelings.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1">
                      {r.feelings.map((f) => (
                        <span
                          key={f}
                          className="rounded-full border border-warm-300/30 bg-warm-300/10 px-2.5 py-0.5 text-xs text-warm-300"
                        >
                          {storedLabel(FEELING_OPTIONS, f)}
                        </span>
                      ))}
                    </div>
                  )}

                  {r.situation && (
                    <p className="mb-1 text-sm wrap-anywhere">
                      <span className="text-mist-500">
                        {tr('Situation', 'পরিস্থিতি')}:{' '}
                      </span>
                      <span className="text-mist-100">{r.situation}</span>
                    </p>
                  )}

                  {r.automaticThought && (
                    <p className="mb-1 text-sm wrap-anywhere">
                      <span className="text-mist-500">
                        {tr('Thought', 'ভাবনা')}:{' '}
                      </span>
                      <span className="italic text-mist-100">
                        “{r.automaticThought}”
                      </span>
                    </p>
                  )}

                  {r.thoughtTags && r.thoughtTags.length > 0 && (
                    <div className="my-1.5 flex flex-wrap gap-1">
                      {r.thoughtTags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-night-700 bg-night-950/45 px-2.5 py-0.5 text-xs text-mist-300"
                        >
                          {storedLabel(THOUGHT_PROMPTS, tag)}
                        </span>
                      ))}
                    </div>
                  )}

                  {r.behaviors && r.behaviors.length > 0 && (
                    <div className="my-1.5 flex flex-wrap gap-1">
                      {r.behaviors.map((b) => (
                        <span
                          key={b}
                          className="rounded-full border border-glow-400/30 bg-glow-500/10 px-2.5 py-0.5 text-xs text-glow-300"
                        >
                          {storedLabel(BEHAVIOR_OPTIONS, b)}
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
                      {tr('Next', 'পরবর্তী')}: {r.nextAction}
                    </p>
                  )}

                  <div className="mt-2 flex gap-2">
                    <button
                      onClick={() => startEdit(r)}
                      className="inline-flex min-h-11 items-center px-2 text-xs text-glow-300"
                    >
                      {tr('Edit', 'সম্পাদনা করুন')}
                    </button>
                    <button
                      onClick={() => remove(r.id)}
                      className="inline-flex min-h-11 items-center px-2 text-xs text-rosesoft-300/80"
                    >
                      {tr('Delete', 'মুছে ফেলুন')}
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
