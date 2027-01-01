/**
 * Coping effectiveness dashboard + optional before/after capture.
 *
 * Shows the user's OWN self-reported distress ratings (0–10) per
 * technique/meditation from the encrypted on-device store
 * (lib/copingFeedback.ts). This is personal reflection, not clinical
 * effectiveness: panic waves ease on their own, so a drop after
 * practising is not proof the technique caused it. Every number
 * carries its counts, and nothing is ranked below 3 entries that
 * are both paired-rated and helpful-answered. Panic Mode helped
 * taps (no distress rating) never raise that gate.
 *
 * Storage copy is scope-aware: guest ratings stay encrypted on
 * this device only; signed-in ratings are encrypted on the device
 * and sync to the account (lib/copingFeedback.ts).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { localeForLanguage } from '../i18n/format';
import type { DataScope } from '../lib/dataStores';
import {
  MIN_RATED_FOR_RANKING,
  rankTechniquesByFeedback,
  type CopingEntry,
  type CopingKind,
  type CopingWindow,
  type HelpfulAnswer,
  type LegacyCounts,
  type TechniqueFeedbackSummary,
} from '../lib/copingEffectiveness';
import {
  addCopingEntry,
  deleteCopingEntry,
  readCopingConflicts,
  readCopingFeedback,
  resolveCopingConflict,
  subscribeCopingConflicts,
  subscribeCopingFeedback,
  type CopingConflict,
  type CopingConflictChoice,
} from '../lib/copingFeedback';
import { TECHNIQUES } from '../data/techniques';
import { MEDITATIONS } from '../data/meditations';
import { MEDITATIONS_BN } from '../data/meditationsBn';
import {
  Card,
  GhostButton,
  PrimaryButton,
  SectionTitle,
  confirmDialog,
} from './ui';

/** Panic Mode adaptive technique ids (lib/adaptivePanic.ts), whose
 *  helped taps land in this same store; titles match that card. */
const ADAPTIVE_TECHNIQUE_NAMES: Record<string, [string, string]> = {
  'slow-breathing': ['Slow breathing', 'ধীর শ্বাস'],
  'grounding-54321': ['5-4-3-2-1 grounding', '৫-৪-৩-২-১ গ্রাউন্ডিং'],
  'orient-here': ['Where am I?', 'আমি কোথায় আছি?'],
  'senses-no-breath': [
    'Senses, without breathing focus',
    'ইন্দ্রিয়, শ্বাসে মন না দিয়ে',
  ],
  'colour-hunt': ['Colour hunt', 'রং খোঁজা'],
  'calm-game': ['A calm game', 'একটি শান্ত খেলা'],
  'mindful-noticing': ['Mindful noticing', 'মন দিয়ে লক্ষ করা'],
  'let-it-be': ['Let it be, for a minute', 'এক মিনিট থাকতে দিন'],
};

/** Panic Mode canonical ids (not in the practice catalogue). */
const PANIC_TECHNIQUE_NAMES: Record<string, [string, string]> = {
  'grounding-54321': ['5-4-3-2-1 grounding', '৫-৪-৩-২-১ গ্রাউন্ডিং'],
  'slow-breathing': ['Slow breathing', 'ধীর শ্বাস'],
};

function copingName(
  techniqueId: string,
  kind: CopingKind,
  language: string,
): string {
  const panicName = PANIC_TECHNIQUE_NAMES[techniqueId];
  if (panicName) return language === 'bn' ? panicName[1] : panicName[0];
  if (kind === 'meditation') {
    if (language === 'bn' && MEDITATIONS_BN[techniqueId])
      return MEDITATIONS_BN[techniqueId].title;
    return (
      MEDITATIONS.find((m) => m.id === techniqueId)?.title ??
      (language === 'bn' ? 'একটি অনুশীলন' : 'A practice')
    );
  }
  const t = TECHNIQUES.find((x) => x.id === techniqueId);
  if (t) return language === 'bn' ? t.nameBn : t.name;
  const adaptive = ADAPTIVE_TECHNIQUE_NAMES[techniqueId];
  if (adaptive) return language === 'bn' ? adaptive[1] : adaptive[0];
  return language === 'bn' ? 'একটি অনুশীলন' : 'A practice';
}

const fmt1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

/* ------------------------------------------------------------------ */
/* Rating inputs (shared by capture prompt + manual log)               */
/* ------------------------------------------------------------------ */

export function DistressSelector({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  const { tr } = useLanguage();
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-medium text-mist-100">
        {label}
      </legend>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {Array.from({ length: 11 }, (_, n) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            aria-label={tr(
              `${label}: ${n} of 10${n === 0 ? ' (calm)' : n === 10 ? ' (worst)' : ''}`,
              `${label}: 10-এর মধ্যে ${n}${n === 0 ? ' (শান্ত)' : n === 10 ? ' (সবচেয়ে খারাপ)' : ''}`,
            )}
            onClick={() => onChange(value === n ? null : n)}
            className={`min-h-11 min-w-11 rounded-full border px-2 text-sm font-semibold ${
              value === n
                ? 'border-glow-400 bg-glow-500/25 text-glow-300'
                : 'border-night-700 text-mist-300 hover:border-glow-400/50 hover:text-mist-100'
            }`}
          >
            {n}
          </button>
        ))}
      </div>
      <p className="mt-1 text-xs text-mist-500">
        {tr(
          '0 = calm · 10 = worst. Tap again to clear.',
          '0 = শান্ত · 10 = সবচেয়ে খারাপ। মুছতে আবার চাপুন।',
        )}
      </p>
    </fieldset>
  );
}

export function HelpfulSelector({
  value,
  onChange,
}: {
  value: HelpfulAnswer | null;
  onChange: (v: HelpfulAnswer | null) => void;
}) {
  const { tr } = useLanguage();
  const options: { id: HelpfulAnswer; en: string; bn: string }[] = [
    { id: 'yes', en: 'Yes', bn: 'হ্যাঁ' },
    { id: 'somewhat', en: 'A little', bn: 'একটু' },
    { id: 'no', en: 'No', bn: 'না' },
  ];
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-medium text-mist-100">
        {tr('Did it feel helpful?', 'এটি কি সহায়ক মনে হয়েছে?')}
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={value === o.id}
            onClick={() => onChange(value === o.id ? null : o.id)}
            className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${
              value === o.id
                ? 'border-glow-400 bg-glow-500/25 text-glow-300'
                : 'border-night-700 text-mist-300 hover:border-glow-400/50 hover:text-mist-100'
            }`}
          >
            {tr(o.en, o.bn)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function RatingFields({
  before,
  after,
  helpful,
  setBefore,
  setAfter,
  setHelpful,
  beforeLabel,
}: {
  before: number | null;
  after: number | null;
  helpful: HelpfulAnswer | null;
  setBefore: (v: number | null) => void;
  setAfter: (v: number | null) => void;
  setHelpful: (v: HelpfulAnswer | null) => void;
  beforeLabel?: string;
}) {
  const { tr } = useLanguage();
  return (
    <div className="grid gap-4">
      <DistressSelector
        label={
          beforeLabel ??
          tr('Distress before you started (0–10)', 'শুরু করার আগে অস্বস্তি (0–10)')
        }
        value={before}
        onChange={setBefore}
      />
      <DistressSelector
        label={tr('Distress now, after (0–10)', 'এখন, পরে অস্বস্তি (0–10)')}
        value={after}
        onChange={setAfter}
      />
      <HelpfulSelector value={helpful} onChange={setHelpful} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Optional pre-rating before starting — collapsed, never blocks       */
/* ------------------------------------------------------------------ */

/**
 * Collapsed optional "rate before you start" row for a practice
 * card. The value lives only in the parent's in-memory map (never
 * persisted alone); on completion it is carried into the capture
 * prompt as the before rating. Start handlers are not hooked.
 */
export function CopingPreRating({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  const { tr } = useLanguage();
  const [open, setOpen] = useState(false);
  if (value !== null && !open) {
    return (
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={tr(
            `Before rating ${value} of 10 — tap to change`,
            `আগের রেটিং 10-এর মধ্যে ${value} — বদলাতে চাপুন`,
          )}
          className="inline-flex min-h-11 items-center rounded-full border border-glow-400/50 bg-glow-500/15 px-3.5 text-xs font-semibold text-glow-300"
        >
          {tr(`Before: ${value}`, `আগে: ${value}`)}
        </button>
        <button
          type="button"
          onClick={() => onChange(null)}
          aria-label={tr('Clear before rating', 'আগের রেটিং মুছে ফেলুন')}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-night-700/60 text-sm text-mist-300 hover:text-mist-100"
        >
          ×
        </button>
      </div>
    );
  }
  if (!open) {
    return (
      <div className="mb-3">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          className="inline-flex min-h-11 items-center rounded-full border border-night-700/60 px-3.5 text-xs font-medium text-mist-300 hover:border-glow-400/40 hover:text-mist-100"
        >
          {tr(
            'Rate how you feel before (optional)',
            'শুরুর আগে কেমন লাগছে রেট করুন (ঐচ্ছিক)',
          )}
        </button>
      </div>
    );
  }
  return (
    <div className="mb-3 rounded-2xl border border-night-700/50 bg-night-950/40 p-3">
      <DistressSelector
        label={tr(
          'Distress before you start (0–10)',
          'শুরু করার আগে অস্বস্তি (0–10)',
        )}
        value={value}
        onChange={(v) => {
          onChange(v);
          if (v !== null) setOpen(false);
        }}
      />
      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-expanded={true}
        className="mt-1 inline-flex min-h-11 items-center px-2 text-xs font-medium text-mist-300 hover:text-mist-100"
      >
        {tr('Close', 'বন্ধ করুন')}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Capture prompt after a completion — optional, never blocks          */
/* ------------------------------------------------------------------ */

export function CopingCapturePrompt({
  scope,
  techniqueId,
  kind,
  onDone,
  initialBefore = null,
}: {
  scope: DataScope;
  techniqueId: string;
  kind: CopingKind;
  onDone: (result: 'saved' | 'skipped') => void;
  /**
   * A before rating the user actually gave at the start (pre-rating
   * row). Editable/clearable here; absent means the before rating
   * is retrospective, as the label then says.
   */
  initialBefore?: number | null;
}) {
  const { tr, language } = useLanguage();
  // Unselected unless the user rated before starting: a prefilled
  // value they never gave would invent a fake change.
  const [before, setBefore] = useState<number | null>(initialBefore);
  const [after, setAfter] = useState<number | null>(null);
  const [helpful, setHelpful] = useState<HelpfulAnswer | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const name = copingName(techniqueId, kind, language);
  const hasAny = before !== null || after !== null || helpful !== null;

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const saved = await addCopingEntry(scope, {
        techniqueId,
        kind,
        distressBefore: before,
        distressAfter: after,
        helpful,
      });
      if (!saved) throw new Error('invalid');
      onDone('saved');
    } catch {
      setError(
        tr(
          'That rating could not be saved on this device. You can skip it — nothing else is affected.',
          'সেই রেটিংটি এই ডিভাইসে সংরক্ষণ করা যায়নি। আপনি এড়িয়ে যেতে পারেন — আর কিছুতে প্রভাব পড়বে না।',
        ),
      );
      setSaving(false);
    }
  };

  return (
    <Card className="mt-4">
      <div role="region" aria-label={tr(`Rate ${name}`, `${name} রেট করুন`)}>
        <h3 className="font-semibold text-mist-100">
          {tr(`How was ${name}?`, `${name} কেমন ছিল?`)}
        </h3>
        <p className="mb-4 mt-1 text-sm leading-relaxed text-mist-500">
          {scope
            ? tr(
                'Optional, and only for you: rate how you felt before you started and how you feel now. It saves encrypted on this device and syncs to your account, and you can skip it.',
                'ঐচ্ছিক, এবং শুধু আপনার জন্য: শুরু করার আগে কেমন লেগেছিল আর এখন কেমন লাগছে তা রেট করুন। এটি এই ডিভাইসে এনক্রিপ্ট করে সংরক্ষিত হয় এবং আপনার অ্যাকাউন্টে সিঙ্ক হয়, আর আপনি এড়িয়ে যেতে পারেন।',
              )
            : tr(
                'Optional, and only for you: rate how you felt before you started and how you feel now. As a guest it saves encrypted on this device only, and you can skip it.',
                'ঐচ্ছিক, এবং শুধু আপনার জন্য: শুরু করার আগে কেমন লেগেছিল আর এখন কেমন লাগছে তা রেট করুন। অতিথি হিসেবে এটি শুধু এই ডিভাইসে এনক্রিপ্ট করে সংরক্ষিত হয়, আর আপনি এড়িয়ে যেতে পারেন।',
              )}
        </p>
        <RatingFields
          before={before}
          after={after}
          helpful={helpful}
          setBefore={setBefore}
          setAfter={setAfter}
          setHelpful={setHelpful}
          beforeLabel={
            initialBefore !== null
              ? tr(
                  'Distress before you started — you rated this at the start (0–10)',
                  'শুরু করার আগে অস্বস্তি — আপনি শুরুতে এটি রেট করেছিলেন (0–10)',
                )
              : undefined
          }
        />
        {error && (
          <p role="alert" className="mt-3 text-sm text-rosesoft-300">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <PrimaryButton
            onClick={() => void save()}
            disabled={!hasAny || saving}
          >
            {tr('Save rating', 'রেটিং সংরক্ষণ করুন')}
          </PrimaryButton>
          <GhostButton onClick={() => onDone('skipped')}>
            {tr('Skip', 'এড়িয়ে যান')}
          </GhostButton>
        </div>
        {!hasAny && (
          <p className="mt-2 text-xs text-mist-500">
            {tr(
              'Pick at least one answer to save, or skip — either is fine.',
              'সংরক্ষণ করতে অন্তত একটি উত্তর বাছুন, অথবা এড়িয়ে যান — দুটোই ঠিক আছে।',
            )}
          </p>
        )}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

function SummaryRow({
  summary,
  windowed = false,
}: {
  summary: TechniqueFeedbackSummary;
  /** True in 30/90-day views: gate wording names the period (#479). */
  windowed?: boolean;
}) {
  const { tr, language } = useLanguage();
  const s = summary;
  const name = copingName(s.techniqueId, s.kind, language);
  const deltaText =
    s.meanDelta === null
      ? tr('no paired before/after ratings yet', 'এখনও জোড়া আগে/পরের রেটিং নেই')
      : s.meanDelta > 0.05
        ? tr(
            `distress dropped by ${fmt1(s.meanDelta)} on average`,
            `গড়ে অস্বস্তি ${fmt1(s.meanDelta)} কমেছে`,
          )
        : s.meanDelta < -0.05
          ? tr(
              `distress rose by ${fmt1(-s.meanDelta)} on average`,
              `গড়ে অস্বস্তি ${fmt1(-s.meanDelta)} বেড়েছে`,
            )
          : tr('no average change', 'গড়ে কোনো পরিবর্তন নেই');
  return (
    <li className="rounded-2xl border border-night-700/50 bg-night-900/50 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-mist-100">{name}</p>
        <p className="text-xs text-mist-500">
          {tr(
            `n=${s.nRated} paired ratings · ${s.nTotal} total`,
            `n=${s.nRated} জোড়া রেটিং · মোট ${s.nTotal}`,
          )}
        </p>
      </div>
      {s.meanBefore !== null && s.meanAfter !== null ? (
        <>
          <div aria-hidden="true" className="mt-3 grid gap-1.5">
            {(
              [
                [tr('Before', 'আগে'), s.meanBefore, 'bg-rosesoft-300/70'],
                [tr('After', 'পরে'), s.meanAfter, 'bg-glow-400/80'],
              ] as const
            ).map(([label, value, colour]) => (
              <div key={label} className="flex items-center gap-2 text-xs">
                <span className="w-12 shrink-0 text-mist-500">{label}</span>
                <span className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-night-700">
                  <span
                    className={`block h-full rounded-full ${colour}`}
                    style={{
                      width: `${Math.min(100, Math.max(0, value * 10))}%`,
                    }}
                  />
                </span>
                <span className="w-8 shrink-0 text-right font-medium text-mist-100">
                  {fmt1(value)}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-mist-300">
            {tr(
              `Before ${fmt1(s.meanBefore)} → after ${fmt1(s.meanAfter)} of 10: ${deltaText} (n=${s.nRated}).`,
              `10-এর মধ্যে আগে ${fmt1(s.meanBefore)} → পরে ${fmt1(s.meanAfter)}: ${deltaText} (n=${s.nRated})।`,
            )}{' '}
            {tr(
              `Lower after in ${s.improvedCount} of ${s.nRated} paired ratings.`,
              `${s.nRated}টি জোড়া রেটিংয়ের মধ্যে ${s.improvedCount}টিতে পরে কম ছিল।`,
            )}
          </p>
        </>
      ) : (
        <p className="mt-2 text-sm leading-relaxed text-mist-300">
          {deltaText}.
        </p>
      )}
      {s.helpfulAnswered > 0 && s.helpfulShare !== null && (
        <p className="mt-1 text-sm leading-relaxed text-mist-500">
          {tr(
            `Felt helpful: yes ${s.helpfulYes} · a little ${s.helpfulSomewhat} · no ${s.helpfulNo} (n=${s.helpfulAnswered} answers).`,
            `সহায়ক মনে হয়েছে: হ্যাঁ ${s.helpfulYes} · একটু ${s.helpfulSomewhat} · না ${s.helpfulNo} (n=${s.helpfulAnswered} উত্তর)।`,
          )}
        </p>
      )}
      {!s.sufficient && (
        <p className="mt-1 text-xs font-medium text-glow-300">
          {windowed
            ? tr(
                `Not enough ratings in this period yet to compare — n=${s.nRatedAnswered} of ${MIN_RATED_FOR_RANKING} ratings with both a paired before/after and a helpful answer.`,
                `এই সময়ে তুলনা করার মতো যথেষ্ট রেটিং এখনও নেই — আগে/পরের জোড়া রেটিং ও সহায়ক উত্তর দুটোই আছে এমন রেটিং n=${s.nRatedAnswered}/${MIN_RATED_FOR_RANKING}।`,
              )
            : tr(
                `Not enough ratings yet to compare — ${s.nRatedAnswered} of ${MIN_RATED_FOR_RANKING} ratings with both a paired before/after and a helpful answer.`,
                `তুলনা করার মতো যথেষ্ট রেটিং এখনও নেই — আগে/পরের জোড়া রেটিং ও সহায়ক উত্তর দুটোই আছে এমন রেটিং ${MIN_RATED_FOR_RANKING}টির মধ্যে ${s.nRatedAnswered}টি।`,
              )}
        </p>
      )}
    </li>
  );
}

export function CopingEffectivenessDashboard({ scope }: { scope: DataScope }) {
  const { tr, language } = useLanguage();
  const [entries, setEntries] = useState<CopingEntry[]>([]);
  const [legacyCounts, setLegacyCounts] = useState<LegacyCounts>({});
  /** View-only period filter; never persisted as health data (#479). */
  const [copingWindow, setCopingWindow] = useState<CopingWindow>('all');
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  // Unresolved delete-vs-edit clashes (#448) + ones postponed this
  // visit. Postponing only hides the card; nothing is deleted or
  // restored until an explicit choice below.
  const [conflicts, setConflicts] = useState<CopingConflict[]>([]);
  const [postponed, setPostponed] = useState<ReadonlySet<string>>(new Set());
  const [resolving, setResolving] = useState<string | null>(null);
  // Manual log form state.
  const [manualTarget, setManualTarget] = useState('technique:calm-breath-46');
  const [before, setBefore] = useState<number | null>(null);
  const [after, setAfter] = useState<number | null>(null);
  const [helpful, setHelpful] = useState<HelpfulAnswer | null>(null);
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(() => {
    const {
      entries: next,
      legacyCounts: legacy,
      pending: isPending,
    } = readCopingFeedback(scope);
    setEntries(next);
    setLegacyCounts(legacy);
    setPending(isPending);
    setConflicts(readCopingConflicts(scope).conflicts);
  }, [scope]);

  useEffect(() => {
    refresh();
    const offFeedback = subscribeCopingFeedback(refresh);
    const offConflicts = subscribeCopingConflicts(refresh);
    return () => {
      offFeedback();
      offConflicts();
    };
  }, [refresh]);

  const { ranked, insufficient } = useMemo(
    () => rankTechniquesByFeedback(entries, { window: copingWindow }),
    [entries, copingWindow],
  );
  const legacyRows = Object.entries(legacyCounts).filter(
    ([, c]) => c.helped + c.notHelped > 0,
  );
  const recent = useMemo(
    () => [...entries].sort((a, b) => b.createdAt - a.createdAt).slice(0, 10),
    [entries],
  );
  // Only call the top row "helped before" when the user's own
  // ratings actually say so: average drop AND helpful answers
  // outnumbering "no". Otherwise the list stays descriptive.
  const top =
    ranked[0] &&
    (ranked[0].meanDelta ?? 0) > 0.05 &&
    ranked[0].helpfulYes + ranked[0].helpfulSomewhat > ranked[0].helpfulNo
      ? ranked[0]
      : undefined;

  const saveManual = async () => {
    const [kind, techniqueId] = manualTarget.split(':') as [CopingKind, string];
    setSaving(true);
    try {
      const saved = await addCopingEntry(scope, {
        techniqueId,
        kind,
        distressBefore: before,
        distressAfter: after,
        helpful,
        source: 'manual',
      });
      if (!saved) throw new Error('invalid');
      setBefore(null);
      setAfter(null);
      setHelpful(null);
      setNotice(
        scope
          ? tr(
              'Rating saved — encrypted on this device and syncing to your account.',
              'রেটিং সংরক্ষিত হয়েছে — এই ডিভাইসে এনক্রিপ্ট করা এবং আপনার অ্যাকাউন্টে সিঙ্ক হচ্ছে।',
            )
          : tr(
              'Rating saved on this device only.',
              'রেটিংটি শুধু এই ডিভাইসে সংরক্ষিত হয়েছে।',
            ),
      );
    } catch {
      setNotice(
        tr(
          'That rating could not be saved on this device.',
          'সেই রেটিংটি এই ডিভাইসে সংরক্ষণ করা যায়নি।',
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  const removeEntry = async (entry: CopingEntry) => {
    const name = copingName(entry.techniqueId, entry.kind, language);
    const ok = await confirmDialog(
      tr(
        `Delete this rating for ${name}? This cannot be undone.`,
        `${name}-এর এই রেটিংটি মুছে ফেলবেন? এটি ফেরানো যাবে না।`,
      ),
    );
    if (!ok) return;
    await deleteCopingEntry(scope, entry.id);
    setNotice(tr('Rating deleted.', 'রেটিংটি মুছে ফেলা হয়েছে।'));
  };

  const chooseConflict = async (
    conflict: CopingConflict,
    choice: CopingConflictChoice,
  ) => {
    setResolving(conflict.entry.id);
    try {
      const done = await resolveCopingConflict(
        scope,
        conflict.entry.id,
        choice,
      );
      if (done) {
        setNotice(
          choice === 'restore'
            ? tr(
                'Rating restored. It will sync to your other devices.',
                'রেটিং ফিরিয়ে আনা হয়েছে। এটি আপনার অন্য ডিভাইসে সিঙ্ক হবে।',
              )
            : tr(
                'Rating stays deleted on all your devices.',
                'রেটিংটি আপনার সব ডিভাইসে মোছাই থাকবে।',
              ),
        );
      }
      refresh();
    } catch {
      setNotice(
        tr(
          'That choice could not be saved on this device. Nothing was changed.',
          'সেই পছন্দটি এই ডিভাইসে সংরক্ষণ করা যায়নি। কিছুই বদলায়নি।',
        ),
      );
    } finally {
      setResolving(null);
    }
  };

  const visibleConflicts = conflicts.filter((c) => !postponed.has(c.entry.id));
  const conflictDate = (at: number) =>
    new Date(at).toLocaleDateString(localeForLanguage(language), {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

  const helpfulLabel = (h: HelpfulAnswer | null) =>
    h === 'yes'
      ? tr('helpful: yes', 'সহায়ক: হ্যাঁ')
      : h === 'somewhat'
        ? tr('helpful: a little', 'সহায়ক: একটু')
        : h === 'no'
          ? tr('helpful: no', 'সহায়ক: না')
          : null;

  return (
    <div className="mt-10">
      <SectionTitle
        sub={
          scope
            ? tr(
                'Your own before/after ratings, encrypted on this device and synced to your account, so they follow you across devices.',
                'আপনার নিজের আগে/পরের রেটিং, এই ডিভাইসে এনক্রিপ্ট করা এবং আপনার অ্যাকাউন্টে সিঙ্ক করা, তাই সব ডিভাইসে আপনার সঙ্গে থাকে।',
              )
            : tr(
                'Your own before/after ratings, saved encrypted on this device only. Guest ratings stay in guest mode; use export/import in Settings to move them.',
                'আপনার নিজের আগে/পরের রেটিং, শুধু এই ডিভাইসে এনক্রিপ্ট করে সংরক্ষিত। অতিথির রেটিং অতিথি মোডেই থাকে; সরাতে সেটিংসে রপ্তানি/আমদানি ব্যবহার করুন।',
              )
        }
      >
        {tr('What tends to help you', 'কী আপনাকে সাহায্য করে বলে মনে হয়')}
      </SectionTitle>

      <p className="mb-4 rounded-2xl border border-glow-400/25 bg-glow-500/10 p-3 text-sm leading-relaxed text-mist-100">
        {tr(
          'These are your self-reported ratings, not a clinical measure of effectiveness. Panic waves ease on their own, so a drop after practising is not proof the technique caused it — and small counts are not proof either. Nothing is compared below 3 ratings that each have both a paired before/after and a helpful answer.',
          'এগুলো আপনার নিজে জানানো রেটিং, কার্যকারিতার চিকিৎসাগত পরিমাপ নয়। প্যানিকের ঢেউ নিজে থেকেই কমে, তাই অনুশীলনের পর কমা মানে এই নয় যে কৌশলটিই তা ঘটিয়েছে — আর ছোট সংখ্যাও প্রমাণ নয়। আগে/পরের জোড়া রেটিং ও সহায়ক উত্তর দুটোই আছে এমন 3টি রেটিংয়ের নিচে কিছু তুলনা করা হয় না।',
        )}
      </p>

      {notice && (
        <p role="status" className="mb-4 text-sm font-medium text-glow-300">
          {notice}
        </p>
      )}

      {visibleConflicts.length > 0 && (
        <section
          aria-label={tr(
            'Ratings that need your decision',
            'যে রেটিংগুলোর জন্য আপনার সিদ্ধান্ত দরকার',
          )}
          className="mb-4 grid gap-3"
        >
          {visibleConflicts.map((conflict) => {
            const name = copingName(
              conflict.entry.techniqueId,
              conflict.entry.kind,
              language,
            );
            const busy = resolving === conflict.entry.id;
            return (
              <Card key={conflict.entry.id}>
                <h3 className="font-semibold text-mist-100">
                  {tr(
                    'One rating needs your decision',
                    'একটি রেটিংয়ের জন্য আপনার সিদ্ধান্ত দরকার',
                  )}
                </h3>
                <p className="mt-1 break-words text-sm leading-relaxed text-mist-300">
                  {tr(
                    `Your rating for ${name} was deleted on ${conflictDate(conflict.deletedAt)}, but a copy changed on ${conflictDate(conflict.entry.updatedAt)} was found on another device or session. Nothing has been restored or deleted yet — you choose.`,
                    `${name}-এর আপনার রেটিং ${conflictDate(conflict.deletedAt)} তারিখে মোছা হয়েছিল, কিন্তু অন্য ডিভাইস বা সেশনে ${conflictDate(conflict.entry.updatedAt)} তারিখে বদলানো একটি কপি পাওয়া গেছে। এখনও কিছু ফিরিয়ে আনা বা মোছা হয়নি — সিদ্ধান্ত আপনার।`,
                  )}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <PrimaryButton
                    onClick={() => void chooseConflict(conflict, 'restore')}
                    disabled={busy}
                  >
                    {tr('Restore this rating', 'এই রেটিং ফিরিয়ে আনুন')}
                  </PrimaryButton>
                  <GhostButton
                    onClick={() =>
                      void chooseConflict(conflict, 'keep-deletion')
                    }
                    disabled={busy}
                  >
                    {tr('Keep it deleted', 'মোছাই রাখুন')}
                  </GhostButton>
                  <GhostButton
                    onClick={() =>
                      setPostponed((prev) =>
                        new Set(prev).add(conflict.entry.id),
                      )
                    }
                    disabled={busy}
                  >
                    {tr('Decide later', 'পরে সিদ্ধান্ত নেব')}
                  </GhostButton>
                </div>
              </Card>
            );
          })}
        </section>
      )}

      {top && (
        <p className="mb-4 text-sm leading-relaxed text-mist-100">
          {tr(
            `Helped you before: ${copingName(top.techniqueId, top.kind, language)} (n=${top.nRated} paired ratings, ${top.helpfulYes + top.helpfulSomewhat} of ${top.helpfulAnswered} helpful answers said yes or a little) — based only on your own ratings.`,
            `আগে আপনাকে সাহায্য করেছে: ${copingName(top.techniqueId, top.kind, language)} (n=${top.nRated} জোড়া রেটিং, ${top.helpfulAnswered}টি সহায়ক উত্তরের মধ্যে ${top.helpfulYes + top.helpfulSomewhat}টিতে হ্যাঁ বা একটু) — শুধু আপনার নিজের রেটিংয়ের উপর ভিত্তি করে।`,
          )}
        </p>
      )}

      {pending && entries.length === 0 ? (
        <Card>
          <p className="text-sm text-mist-500">
            {tr('Loading your ratings…', 'আপনার রেটিং লোড হচ্ছে…')}
          </p>
        </Card>
      ) : entries.length === 0 ? (
        <Card>
          <p className="text-sm leading-relaxed text-mist-500">
            {tr(
              'No ratings yet. Finish a technique or meditation and rate how you felt before and after — or log one below. After 3 ratings for the same technique that each have both a paired before/after and a helpful answer, it can appear in your comparison.',
              'এখনও কোনো রেটিং নেই। একটি কৌশল বা মেডিটেশন শেষ করে আগে ও পরে কেমন লেগেছিল তা রেট করুন — অথবা নিচে একটি লিখুন। একই কৌশলের আগে/পরের জোড়া রেটিং ও সহায়ক উত্তর দুটোই আছে এমন 3টি রেটিং হলে তা আপনার তুলনায় আসতে পারে।',
            )}
          </p>
        </Card>
      ) : (
        <div className="grid gap-6">
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label={tr('Time period', 'সময়কাল')}
          >
            {(
              [
                ['30d', 'Last 30 days', 'গত ৩০ দিন'],
                ['90d', 'Last 90 days', 'গত ৯০ দিন'],
                ['all', 'All time', 'সব সময়'],
              ] as const
            ).map(([value, en, bn]) => (
              <button
                key={value}
                type="button"
                aria-pressed={copingWindow === value}
                onClick={() => setCopingWindow(value)}
                className={`inline-flex min-h-11 items-center rounded-full border px-3.5 text-sm font-medium ${
                  copingWindow === value
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700/70 text-mist-300 hover:bg-night-850 hover:text-mist-100'
                }`}
              >
                {tr(en, bn)}
              </button>
            ))}
          </div>
          {copingWindow !== 'all' &&
            ranked.length === 0 &&
            insufficient.length === 0 && (
              <p className="text-sm leading-relaxed text-mist-400">
                {tr(
                  'No ratings in this period yet. Choose All time to see everything you have recorded.',
                  'এই সময়ে এখনও কোনো রেটিং নেই। সব দেখতে “সব সময়” বাছুন।',
                )}
              </p>
            )}
          {copingWindow === 'all' && legacyRows.length > 0 && (
            <p className="text-sm leading-relaxed text-mist-400">
              {tr(
                'Older undated counts (no dates recorded, shown only in All time): ',
                'পুরনো তারিখহীন হিসাব (তারিখ লেখা নেই, শুধু “সব সময়”-এ দেখানো হয়): ',
              )}
              {legacyRows
                .map(
                  ([id, c]) =>
                    `${copingName(id, 'technique', language)} — ${tr(`helped ${c.helped} · not helped ${c.notHelped}`, `সাহায্য করেছে ${c.helped} · করেনি ${c.notHelped}`)}`,
                )
                .join('; ')}
            </p>
          )}
          {ranked.length > 0 && (
            <section
              aria-label={tr(
                'Techniques with enough ratings to compare',
                'তুলনা করার মতো যথেষ্ট রেটিং আছে এমন কৌশল',
              )}
            >
              <h3 className="mb-2 text-sm font-semibold text-mist-100">
                {tr(
                  `Your ratings so far (at least ${MIN_RATED_FOR_RANKING} ratings each with both a paired before/after and a helpful answer; largest average drop first, not proof)`,
                  `এখন পর্যন্ত আপনার রেটিং (প্রতিটিতে আগে/পরের জোড়া রেটিং ও সহায়ক উত্তর দুটোই আছে এমন অন্তত ${MIN_RATED_FOR_RANKING}টি রেটিং; গড়ে সবচেয়ে বেশি কমা আগে, প্রমাণ নয়)`,
                )}
              </h3>
              <ul className="grid gap-3">
                {ranked.map((s) => (
                  <SummaryRow key={`${s.kind}:${s.techniqueId}`} summary={s} windowed={copingWindow !== 'all'} />
                ))}
              </ul>
            </section>
          )}
          {insufficient.length > 0 && (
            <section
              aria-label={tr('Not enough ratings yet', 'এখনও যথেষ্ট রেটিং নেই')}
            >
              <h3 className="mb-2 text-sm font-semibold text-mist-100">
                {tr('Not enough ratings yet', 'এখনও যথেষ্ট রেটিং নেই')}
              </h3>
              <ul className="grid gap-3">
                {insufficient.map((s) => (
                  <SummaryRow key={`${s.kind}:${s.techniqueId}`} summary={s} windowed={copingWindow !== 'all'} />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <Card className="mt-6">
        <h3 className="font-semibold text-mist-100">
          {tr('Log a rating yourself', 'নিজে একটি রেটিং লিখুন')}
        </h3>
        <p className="mb-4 mt-1 text-sm leading-relaxed text-mist-500">
          {scope
            ? tr(
                'For practice outside this screen — for example after Panic mode or on paper. Ratings are optional, encrypted on this device and synced to your account.',
                'এই স্ক্রিনের বাইরের অনুশীলনের জন্য — যেমন প্যানিক মোডের পর বা কাগজে। রেটিং ঐচ্ছিক, এই ডিভাইসে এনক্রিপ্ট করা এবং আপনার অ্যাকাউন্টে সিঙ্ক করা।',
              )
            : tr(
                'For practice outside this screen — for example after Panic mode or on paper. Ratings are optional and stay on this device only.',
                'এই স্ক্রিনের বাইরের অনুশীলনের জন্য — যেমন প্যানিক মোডের পর বা কাগজে। রেটিং ঐচ্ছিক এবং শুধু এই ডিভাইসেই থাকে।',
              )}
        </p>
        <label className="mb-4 block text-sm font-medium text-mist-100">
          {tr('Technique or meditation', 'কৌশল বা মেডিটেশন')}
          <select
            value={manualTarget}
            onChange={(e) => setManualTarget(e.target.value)}
            className="mt-1.5 block min-h-11 w-full rounded-2xl border border-night-700/60 bg-night-900/70 px-3 text-sm text-mist-100"
          >
            <optgroup label={tr('Techniques', 'কৌশল')}>
              {TECHNIQUES.map((t) => (
                <option key={t.id} value={`technique:${t.id}`}>
                  {language === 'bn' ? t.nameBn : t.name}
                </option>
              ))}
            </optgroup>
            <optgroup label={tr('Meditations', 'মেডিটেশন')}>
              {MEDITATIONS.map((m) => (
                <option key={m.id} value={`meditation:${m.id}`}>
                  {copingName(m.id, 'meditation', language)}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <RatingFields
          before={before}
          after={after}
          helpful={helpful}
          setBefore={setBefore}
          setAfter={setAfter}
          setHelpful={setHelpful}
        />
        <div className="mt-4">
          <PrimaryButton
            onClick={() => void saveManual()}
            disabled={
              saving || (before === null && after === null && helpful === null)
            }
          >
            {tr('Save rating', 'রেটিং সংরক্ষণ করুন')}
          </PrimaryButton>
        </div>
      </Card>

      {recent.length > 0 && (
        <section
          className="mt-6"
          aria-label={tr('Recent ratings', 'সাম্প্রতিক রেটিং')}
        >
          <h3 className="mb-2 text-sm font-semibold text-mist-100">
            {tr('Recent ratings', 'সাম্প্রতিক রেটিং')}
          </h3>
          <ul className="grid gap-2">
            {recent.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-night-700/50 bg-night-900/50 px-4 py-2"
              >
                <p className="min-w-0 text-sm leading-relaxed text-mist-300">
                  <span className="font-medium text-mist-100">
                    {copingName(entry.techniqueId, entry.kind, language)}
                  </span>{' '}
                  ·{' '}
                  {new Date(entry.createdAt).toLocaleDateString(
                    language === 'bn' ? 'bn-BD' : undefined,
                    { month: 'short', day: 'numeric' },
                  )}
                  {entry.distressBefore !== null || entry.distressAfter !== null
                    ? ` · ${entry.distressBefore ?? '—'} → ${entry.distressAfter ?? '—'}`
                    : ''}
                  {helpfulLabel(entry.helpful)
                    ? ` · ${helpfulLabel(entry.helpful)}`
                    : ''}
                </p>
                <button
                  type="button"
                  onClick={() => void removeEntry(entry)}
                  aria-label={tr(
                    `Delete rating for ${copingName(entry.techniqueId, entry.kind, language)}`,
                    `${copingName(entry.techniqueId, entry.kind, language)}-এর রেটিং মুছে ফেলুন`,
                  )}
                  className="min-h-11 rounded-full border border-night-700/60 px-3.5 text-xs font-medium text-rosesoft-300 hover:border-rosesoft-300/50"
                >
                  {tr('Delete', 'মুছে ফেলুন')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
