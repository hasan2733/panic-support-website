/**
 * Episode Tracker — a structured panic log, not a symptom-checking loop.
 * Records: counter, symptoms, context, what happened afterwards, whether it
 * was actually a panic attack on reflection, and time taken to feel normal.
 * Reviewing these entries is how you notice the feared catastrophe
 * rarely happens — a core CBT insight.
 */
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import { addItem, deleteItem, updateItem } from '../lib/db';
import type { Episode, EpisodeClassification, WithId } from '../types';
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
  fmtDateTime,
} from './ui';
import { IconChart } from './icons';
import { PANIC_SYMPTOMS } from '../data/symptoms';

// The shared list plus the episode-only symptoms, which stay on this screen alone.
const SYMPTOMS = [...PANIC_SYMPTOMS, 'Fear of dying', 'Fear of losing control', 'Numbness or tingling'];

const CLASSIFICATIONS: { id: EpisodeClassification; label: string; hint: string }[] = [
  { id: 'yes', label: 'Yes, it was panic', hint: 'The fear peaked and passed; nothing catastrophic happened.' },
  { id: 'no', label: 'No, something else', hint: 'On reflection it seems it was not a panic attack.' },
  { id: 'unsure', label: 'Not sure', hint: 'That is okay — uncertainty is allowed.' },
];

export default function EpisodeTracker() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const { items, loading, error: loadError } = useCollection<Episode>(uid, 'episodes');

  // The hook returns documents oldest-first; show history newest-first
  // without mutating the hook's array. The id tie-breaker keeps the order stable.
  const newestFirst = [...items].sort(
    (a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id),
  );

  const [showForm, setShowForm] = useState(false);
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [intensity, setIntensity] = useState(7);
  const [context, setContext] = useState('');
  const [afterwards, setAfterwards] = useState('');
  const [classification, setClassification] =
    useState<EpisodeClassification>('unsure');
  const [minutes, setMinutes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | EpisodeClassification>('all');

  const toggleSymptom = (s: string) => {
    setError(null);
    setSymptoms((prev) =>
      prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s],
    );
  };

  const query = search.trim().toLowerCase();
  const visible = newestFirst.filter(
    (e) =>
      (filter === 'all' || e.classification === filter) &&
      (!query ||
        e.context.toLowerCase().includes(query) ||
        e.afterwards.toLowerCase().includes(query)),
  );

  const reset = () => {
    setSymptoms([]);
    setIntensity(7);
    setContext('');
    setAfterwards('');
    setClassification('unsure');
    setMinutes('');
    setError(null);
    setWriteError(null);
    setShowForm(false);
    setEditingId(null);
  };

  const startEdit = (e: WithId<Episode>) => {
    setSymptoms(e.symptoms);
    setIntensity(e.intensity);
    setContext(e.context);
    setAfterwards(e.afterwards);
    setClassification(e.classification);
    setMinutes(e.minutesToNormal === null ? '' : String(e.minutesToNormal));
    setError(null);
    setWriteError(null);
    setEditingId(e.id);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const save = async () => {
    if (!uid) return;
    if (symptoms.length === 0 && context.trim() === '') {
      setError('Please select at least one symptom or enter a brief context before saving.');
      return;
    }
    const mins = minutes.trim() === '' ? null : Number(minutes);
    if (mins !== null && (!Number.isInteger(mins) || mins < 0 || mins > 1440)) {
      setError('Minutes until you felt normal must be a whole number from 0 to 1440.');
      return;
    }
    setError(null);
    setBusy(true);
    setWriteError(null);
    try {
      const data = {
        symptoms,
        intensity,
        context: context.trim(),
        afterwards: afterwards.trim(),
        classification,
        minutesToNormal: mins,
      };
      if (editingId) {
        await updateItem(uid, 'episodes', editingId, data);
      } else {
        await addItem(uid, 'episodes', data);
      }
      reset();
    } catch {
      setWriteError("Couldn't save this episode. Your entry is still here — please try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!uid || !window.confirm('Delete this episode record?')) return;
    setWriteError(null);
    try {
      await deleteItem(uid, 'episodes', id);
    } catch {
      setWriteError("Couldn't delete this episode. Please try again.");
    }
  };

  const badge = (e: WithId<Episode>) => {
    const map: Record<EpisodeClassification, string> = {
      yes: 'bg-glow-500/15 text-glow-300 border-glow-500/40',
      no: 'bg-night-700 text-mist-300 border-night-600',
      unsure: 'bg-warm-300/10 text-warm-300 border-warm-300/30',
    };
    const label: Record<EpisodeClassification, string> = {
      yes: 'Was panic',
      no: 'Not panic',
      unsure: 'Unsure',
    };
    return (
      <span className={`text-[11px] font-medium rounded-full px-2.5 py-1 border ${map[e.classification]}`}>
        {label[e.classification]}
      </span>
    );
  };

  return (
    <Screen>
      <PageHeader
        kicker="Patterns"
        title="Episode tracker"
        sub="A calm record — not a symptom check. Patterns here build confidence."
      />

      <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
        <div>
      <Card className="mb-5 text-center border-glow-400/20">
        <div className="font-display text-4xl text-glow-300">{items.length}</div>
        <div className="text-sm text-mist-500 mt-1">
          {items.length === 1 ? 'episode logged' : 'episodes logged'}
        </div>
        <p className="text-xs text-mist-600 mt-2 leading-relaxed">
          Each logged episode is evidence you got through it.
        </p>
      </Card>

      {!showForm ? (
        <PrimaryButton onClick={() => setShowForm(true)} className="mb-5">
          Log an episode
        </PrimaryButton>
      ) : (
        <Card className="mb-5">
          <h3 className="font-display text-lg text-mist-50 mb-4">{editingId ? 'Edit episode' : 'Log an episode'}</h3>

          <Field label="What did you feel? (tick all that apply)">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {SYMPTOMS.map((s) => (
                <label
                  key={s}
                  className="flex items-center gap-2.5 text-sm text-mist-300 cursor-pointer py-1"
                >
                  <input
                    type="checkbox"
                    checked={symptoms.includes(s)}
                    onChange={() => toggleSymptom(s)}
                  />
                  {s}
                </label>
              ))}
            </div>
          </Field>

          <Field label={`Intensity: ${intensity}/10`}>
            <input
              type="range"
              min={1}
              max={10}
              value={intensity}
              onChange={(e) => setIntensity(Number(e.target.value))}
            />
          </Field>

          <Field label="Context" hint="Where were you? What was happening?">
            <textarea
              rows={2}
              value={context}
              onChange={(e) => {
                setError(null);
                setContext(e.target.value);
              }}
              placeholder="e.g. On the bus, on the way to work…"
            />
          </Field>

          <Field
            label="What happened afterwards?"
            hint="What did you do? What was the actual outcome?"
          >
            <textarea
              rows={3}
              value={afterwards}
              onChange={(e) => setAfterwards(e.target.value)}
              placeholder="e.g. I sat down, breathed slowly, and it faded after a few minutes. Nothing bad happened."
            />
          </Field>

          <Field label="On reflection — was it actually a panic attack?">
            <div className="space-y-2">
              {CLASSIFICATIONS.map((c) => (
                <label
                  key={c.id}
                  className="flex items-start gap-2.5 text-sm cursor-pointer"
                >
                  <input
                    type="radio"
                    name="classification"
                    checked={classification === c.id}
                    onChange={() => setClassification(c.id)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="text-mist-100 font-medium">{c.label}</span>
                    <span className="text-mist-600 block text-xs">{c.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </Field>

          <Field
            label="Minutes until you felt normal again"
            hint="A rough estimate is fine. Leave blank if unsure."
          >
            <input
              type="number"
              min={0}
              max={1440}
              step={1}
              value={minutes}
              onChange={(e) => {
                setError(null);
                setMinutes(e.target.value);
              }}
              placeholder="e.g. 15"
            />
          </Field>

          {error && (
            <p role="alert" className="text-xs text-rosesoft-300 mb-2">
              {error}
            </p>
          )}

          <div className="flex gap-2 mt-2">
            <GhostButton onClick={reset}>Cancel</GhostButton>
            <PrimaryButton onClick={save} disabled={busy}>
              {busy ? 'Saving…' : editingId ? 'Save changes' : 'Save episode'}
            </PrimaryButton>
          </div>
        </Card>
      )}

      {writeError && (
        <p role="alert" className="text-xs text-rosesoft-300 mb-5">
          {writeError}
        </p>
      )}
        </div>

        <div>
      <LoadErrorNotice message={loadError} />
      <SectionTitle>History</SectionTitle>
      {items.length > 0 && (
        <>
          <Field label="Search episodes">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search context or afterwards…"
            />
          </Field>
          <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Filter by classification">
            {(['all', 'yes', 'no', 'unsure'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
                className={`min-h-11 rounded-full border px-4 text-xs ${filter === f ? 'border-glow-500/50 bg-glow-500/15 text-glow-300' : 'border-white/10 text-mist-300'}`}
              >
                {f === 'all' ? 'All' : f === 'yes' ? 'Was panic' : f === 'no' ? 'Not panic' : 'Unsure'}
              </button>
            ))}
          </div>
        </>
      )}
      {loading ? (
        <p className="text-mist-600 text-sm">Loading…</p>
      ) : items.length === 0 && !loadError ? (
        <Card>
          <EmptyState
            icon={<IconChart className="w-5 h-5" />}
            title="No episodes logged yet"
            body="Episodes you choose to record will appear here, so patterns can become easier to notice over time."
            action={<PrimaryButton onClick={() => { setShowForm(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Log an episode</PrimaryButton>}
          />
        </Card>
      ) : visible.length === 0 ? (
        <Card>
          <EmptyState
            icon={<IconChart className="w-5 h-5" />}
            title="No matching episodes"
            body="Try a different search or filter to see other entries."
            action={<GhostButton onClick={() => { setSearch(''); setFilter('all'); }}>Clear search and filter</GhostButton>}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {visible.map((e) => (
            <Card key={e.id}>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs text-mist-600">{fmtDateTime(e.createdAt)}</p>
                {badge(e)}
              </div>
              {e.symptoms.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {e.symptoms.map((s) => (
                    <span
                      key={s}
                      className="text-[11px] bg-night-900/80 border border-white/5 text-mist-300 rounded-full px-2.5 py-1"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              )}
              <p className="text-xs text-mist-500 mb-1">
                Intensity {e.intensity}/10
                {e.minutesToNormal !== null &&
                  ` · back to normal in ~${e.minutesToNormal} min`}
              </p>
              {e.context && (
                <p className="text-sm text-mist-300 mt-1 wrap-anywhere">
                  <span className="text-mist-600">Context: </span>
                  {e.context}
                </p>
              )}
              {e.afterwards && (
                <p className="text-sm text-mist-300 mt-1 wrap-anywhere">
                  <span className="text-mist-600">Afterwards: </span>
                  {e.afterwards}
                </p>
              )}
              <button
                onClick={() => startEdit(e)}
                className="inline-flex min-h-11 items-center px-2 text-xs text-glow-300 mt-3"
              >
                Edit
              </button>
              <button
                onClick={() => remove(e.id)}
                className="inline-flex min-h-11 items-center px-2 text-xs text-rosesoft-300/80 mt-3"
              >
                Delete
              </button>
            </Card>
          ))}
        </div>
      )}
        </div>
      </div>

      <SafetyNote />
    </Screen>
  );
}
