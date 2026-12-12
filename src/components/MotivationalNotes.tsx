/**
 * Tone / favourite / copy / hide controls for the dashboard motivational
 * note (held PR #144, folded into the existing timed quote card instead of
 * a second encouragement card). Preferences persist under the user's own
 * settings doc; failures roll back only the changed patch.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getUserDoc, setUserDoc } from '../lib/db';
import {
  MOTIVATIONAL_NOTES,
  type MotivationTone,
  type MotivationalNote,
} from '../data/motivationalNotes';

export type ToneChoice = 'all' | MotivationTone;

interface Preferences {
  tone: ToneChoice;
  favoriteIds: string[];
  hidden: boolean;
}

const DEFAULTS: Preferences = { tone: 'all', favoriteIds: [], hidden: false };
const TONES: ToneChoice[] = ['all', 'gentle', 'practical', 'hopeful'];

function sanitize(raw: Partial<Preferences> | null): Preferences {
  if (!raw) return DEFAULTS;
  const known = new Set<string>(MOTIVATIONAL_NOTES.map((n) => n.id));
  return {
    tone: TONES.includes(raw.tone as ToneChoice) ? (raw.tone as ToneChoice) : 'all',
    favoriteIds: Array.isArray(raw.favoriteIds)
      ? raw.favoriteIds.filter((id) => known.has(id))
      : [],
    hidden: raw.hidden === true,
  };
}

export function useMotivationPreferences(uid: string | null) {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULTS);
  const [loading, setLoading] = useState(Boolean(uid));
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!uid) { setLoading(false); return; }
    let active = true;
    void (async () => {
      try {
        const doc = await getUserDoc<Preferences>(uid, 'settings', 'motivational-notes');
        if (active) setPrefs(sanitize(doc));
      } catch {
        if (active) setSaveError('Your note preferences could not be loaded.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [uid]);

  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const update = useCallback(async (patch: Partial<Preferences>) => {
    setSaveError('');
    const previous = prefsRef.current;
    setPrefs((cur) => ({ ...cur, ...patch }));
    if (!uid) return;
    try {
      await setUserDoc(uid, 'settings', 'motivational-notes', patch);
    } catch {
      // Roll back only this patch so a newer change is not clobbered.
      setPrefs((cur) => {
        const next = { ...cur };
        (Object.keys(patch) as (keyof Preferences)[]).forEach((k) => {
          (next as Record<string, unknown>)[k] = previous[k];
        });
        return next;
      });
      setSaveError('That preference could not be saved. Please try again.');
    }
  }, [uid]);

  return { prefs, loading, saveError, update };
}

export function MotivationalNoteControls({
  note, prefs, loading, saveError, update, onToneChange,
}: {
  note: MotivationalNote;
  prefs: Preferences;
  loading: boolean;
  saveError: string;
  update: (patch: Partial<Preferences>) => Promise<void>;
  onToneChange: () => void;
}) {
  const [copyMsg, setCopyMsg] = useState('');
  const isFavorite = prefs.favoriteIds.includes(note.id);
  const favorites = MOTIVATIONAL_NOTES.filter((n) => prefs.favoriteIds.includes(n.id));

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyMsg('Note copied.');
    } catch {
      setCopyMsg('Could not copy automatically.');
    }
  };

  return (
    <div className="mt-4 border-t border-night-700/60 pt-3">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Motivational note tone">
        {TONES.map((tone) => (
          <button
            key={tone}
            type="button"
            disabled={loading}
            aria-pressed={prefs.tone === tone}
            onClick={() => { void update({ tone }); onToneChange(); }}
            className={`min-h-9 rounded-full border px-2.5 py-1 text-[11px] font-medium capitalize disabled:opacity-50 ${
              prefs.tone === tone
                ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                : 'border-night-700 text-mist-500'
            }`}
          >
            {tone}
          </button>
        ))}
        <span className="mx-1 hidden h-4 w-px bg-night-700 sm:block" aria-hidden="true" />
        <button
          type="button"
          disabled={loading}
          aria-pressed={isFavorite}
          onClick={() => void update({
            favoriteIds: isFavorite
              ? prefs.favoriteIds.filter((id) => id !== note.id)
              : [...prefs.favoriteIds, note.id],
          })}
          className="min-h-9 rounded-full border border-night-700 px-2.5 py-1 text-[11px] font-medium text-mist-300 disabled:opacity-50"
        >
          {isFavorite ? '♥ Saved' : '♡ Save favourite'}
        </button>
        <button
          type="button"
          onClick={() => void copy(note.text)}
          className="min-h-9 rounded-full border border-night-700 px-2.5 py-1 text-[11px] font-medium text-mist-300"
        >
          Copy note
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={() => void update({ hidden: true })}
          className="min-h-9 rounded-full border border-night-700 px-2.5 py-1 text-[11px] font-medium text-mist-500 disabled:opacity-50"
        >
          Hide
        </button>
      </div>
      {copyMsg && <p role="status" className="mt-2 text-xs text-glow-300">{copyMsg}</p>}
      {saveError && <p role="alert" className="mt-2 text-xs text-rosesoft-300">{saveError}</p>}
      {favorites.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-mist-500">
            Your favourite notes
          </p>
          <ul className="space-y-1.5">
            {favorites.map((fav) => (
              <li key={fav.id} className="flex items-start justify-between gap-2 text-xs leading-relaxed text-mist-300">
                <span>{fav.text}</span>
                <span className="flex shrink-0 gap-1">
                  <button type="button" onClick={() => void copy(fav.text)} className="px-1 text-glow-300">Copy</button>
                  <button
                    type="button"
                    aria-label={`Remove favourite: ${fav.label}`}
                    onClick={() => void update({ favoriteIds: prefs.favoriteIds.filter((id) => id !== fav.id) })}
                    className="px-1 text-rosesoft-300"
                  >
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
