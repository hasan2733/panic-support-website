/**
 * Optional, non-religious encouragement card for the Dashboard.
 * Preferences and saved note IDs are private to the signed-in user's account.
 */
import { useEffect, useMemo, useState } from 'react';
import { MOTIVATIONAL_NOTES_BY_TONE, type MotivationTone } from '../data/motivationalNotes';
import { getUserDoc, setUserDoc } from '../lib/db';
import { Card } from './ui';

interface MotivationPreferences {
  tone?: MotivationTone;
  hidden?: boolean;
  favoriteIds?: string[];
}

const SETTINGS_COLLECTION = 'settings';
const SETTINGS_ID = 'motivational-notes';

const TONES: { id: MotivationTone; label: string; description: string }[] = [
  { id: 'gentle', label: 'Gentle', description: 'Soft and reassuring' },
  { id: 'practical', label: 'Practical', description: 'Grounded and useful' },
  { id: 'hopeful', label: 'Hopeful', description: 'Open to possibility' },
];

export default function MotivationalNotes({ uid }: { uid: string }) {
  const [preferences, setPreferences] = useState<MotivationPreferences>({
    tone: 'gentle',
    hidden: false,
    favoriteIds: [],
  });
  const [loading, setLoading] = useState(true);
  const [saveError, setSaveError] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const [noteIndex, setNoteIndex] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.resolve(getUserDoc<MotivationPreferences>(uid, SETTINGS_COLLECTION, SETTINGS_ID))
      .then((saved) => {
        if (!active || !saved) return;
        setPreferences({
          tone: saved.tone && TONES.some((tone) => tone.id === saved.tone)
            ? saved.tone
            : 'gentle',
          hidden: saved.hidden === true,
          favoriteIds: Array.isArray(saved.favoriteIds)
            ? saved.favoriteIds.filter((id): id is string => typeof id === 'string')
            : [],
        });
      })
      .catch(() => {
        if (active) setSaveError('Your preferences could not be loaded. You can still use this card for now.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [uid]);

  const tone = preferences.tone ?? 'gentle';
  const notes = MOTIVATIONAL_NOTES_BY_TONE[tone];
  const note = notes[noteIndex % notes.length];
  const favoriteIds = preferences.favoriteIds ?? [];
  const favoriteNotes = useMemo(
    () => Object.values(MOTIVATIONAL_NOTES_BY_TONE).flat().filter(
      (item, index, all) => favoriteIds.includes(item.id) &&
        all.findIndex((candidate) => candidate.id === item.id) === index,
    ),
    [favoriteIds],
  );

  const updatePreferences = async (next: MotivationPreferences) => {
    const previous = preferences;
    setPreferences(next);
    setSaveError('');
    try {
      await setUserDoc(uid, SETTINGS_COLLECTION, SETTINGS_ID, next);
    } catch {
      setPreferences(previous);
      setSaveError('That preference could not be saved. Please try again.');
    }
  };

  const selectTone = (nextTone: MotivationTone) => {
    setNoteIndex(0);
    void updatePreferences({ ...preferences, tone: nextTone });
  };

  const toggleFavorite = () => {
    const nextIds = favoriteIds.includes(note.id)
      ? favoriteIds.filter((id) => id !== note.id)
      : [...favoriteIds, note.id];
    void updatePreferences({ ...preferences, favoriteIds: nextIds });
  };

  const copyNote = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyMessage('Copied to clipboard.');
    } catch {
      setCopyMessage('Copy is unavailable in this browser.');
    }
  };

  if (loading) return null;

  if (preferences.hidden) {
    return (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-night-700/70 bg-night-900/60 px-4 py-3">
        <p className="text-sm text-mist-500">Motivational notes are hidden.</p>
        <button
          type="button"
          onClick={() => void updatePreferences({ ...preferences, hidden: false })}
          className="min-h-11 rounded-full px-3 text-sm font-medium text-glow-300 hover:bg-glow-500/10"
        >
          Show encouragement
        </button>
      </div>
    );
  }

  return (
    <div aria-label="Optional motivational notes">
    <Card className="mb-4 border-glow-400/20 bg-glow-500/5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-glow-300">
            A little encouragement
          </p>
          <p className="mt-1 text-xs text-mist-500">General support · Separate from Faith Corner</p>
        </div>
        <button
          type="button"
          aria-label="Hide motivational notes"
          onClick={() => void updatePreferences({ ...preferences, hidden: true })}
          className="min-h-11 rounded-full px-3 text-xs font-medium text-mist-500 hover:bg-night-800"
        >
          Hide
        </button>
      </div>

      <div className="mt-4">
        <p className="mb-2 text-xs font-medium text-mist-500">Choose a tone</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Motivational note tone">
          {TONES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={tone === option.id}
              title={option.description}
              onClick={() => selectTone(option.id)}
              className={`min-h-11 rounded-full border px-4 text-sm font-medium ${
                tone === option.id
                  ? 'border-glow-400/60 bg-glow-500/15 text-glow-300'
                  : 'border-night-700 text-mist-500 hover:border-glow-400/40'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 rounded-2xl bg-night-900/70 p-4">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
          {note.label}
        </p>
        <p className="font-display text-lg leading-relaxed text-mist-50">{note.text}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={favoriteIds.includes(note.id)}
            onClick={toggleFavorite}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-night-700 px-3.5 text-sm text-mist-300 hover:border-glow-400/40"
          >
            <span aria-hidden="true">{favoriteIds.includes(note.id) ? '♥' : '♡'}</span>
            {favoriteIds.includes(note.id) ? 'Saved favourite' : 'Save favourite'}
          </button>
          <button
            type="button"
            onClick={() => void copyNote(note.text)}
            className="min-h-11 rounded-full border border-night-700 px-3.5 text-sm text-mist-300 hover:border-glow-400/40"
          >
            Copy note
          </button>
          <button
            type="button"
            onClick={() => {
              setNoteIndex((index) => (index + 1) % notes.length);
              setCopyMessage('');
            }}
            className="min-h-11 rounded-full px-3.5 text-sm font-medium text-glow-300 hover:bg-glow-500/10"
          >
            Another note
          </button>
        </div>
        {copyMessage && <p role="status" className="mt-2 text-xs text-mist-500">{copyMessage}</p>}
      </div>

      {favoriteNotes.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold text-mist-500">Your saved notes</p>
          <ul className="space-y-2">
            {favoriteNotes.map((favorite) => (
              <li key={favorite.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-night-700/70 p-3">
                <p className="min-w-0 flex-1 text-sm leading-relaxed text-mist-300">{favorite.text}</p>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => void copyNote(favorite.text)}
                    className="min-h-11 rounded-lg px-2 text-xs font-medium text-glow-300 hover:bg-glow-500/10"
                    aria-label={`Copy ${favorite.label}`}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => void updatePreferences({
                      ...preferences,
                      favoriteIds: favoriteIds.filter((id) => id !== favorite.id),
                    })}
                    className="min-h-11 rounded-lg px-2 text-xs text-mist-500 hover:bg-night-800"
                    aria-label={`Remove ${favorite.label} from favourites`}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {saveError && <p role="alert" className="mt-3 text-xs text-rosesoft-300">{saveError}</p>}
    </Card>
    </div>
  );
}
