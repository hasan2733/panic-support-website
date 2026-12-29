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
  motivationalNoteLabel,
  motivationalNoteText,
  type MotivationTone,
  type MotivationalNote,
} from '../data/motivationalNotes';
import { useLanguage } from '../i18n/LanguageContext';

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
  const { tr } = useLanguage();
  // Via ref: the no-provider fallback returns a fresh tr each render, and
  // depending on it would reload preferences on every render.
  const trRef = useRef(tr);
  trRef.current = tr;
  const [prefs, setPrefs] = useState<Preferences>(DEFAULTS);
  const [loading, setLoading] = useState(Boolean(uid));
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!uid) {
      // Guest preferences stay on this device, in the guest scope.
      try {
        const raw = localStorage.getItem('psw_motivational_notes_guest');
        if (raw) setPrefs(sanitize(JSON.parse(raw) as Partial<Preferences>));
      } catch { /* defaults stand */ }
      setLoading(false);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const doc = await getUserDoc<Preferences>(uid, 'settings', 'motivational-notes');
        if (active) setPrefs(sanitize(doc));
      } catch {
        if (active) setSaveError(trRef.current('Your note preferences could not be loaded.', 'আপনার নোটের পছন্দ লোড করা যায়নি।'));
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
    if (!uid) {
      try {
        localStorage.setItem(
          'psw_motivational_notes_guest',
          JSON.stringify({ ...prefsRef.current, ...patch }),
        );
      } catch { /* session-only preference */ }
      return;
    }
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
      setSaveError(trRef.current('That preference could not be saved. Please try again.', 'সেই পছন্দটি সংরক্ষণ করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'));
    }
  }, [uid]);

  return { prefs, loading, saveError, update };
}

export function MotivationalNoteControls({
  note, prefs, loading, saveError, update, onToneChange,
}: {
  // Admin-added notes may not have Bangla fields yet.
  note: Omit<MotivationalNote, 'labelBn' | 'textBn'> &
    Partial<Pick<MotivationalNote, 'labelBn' | 'textBn'>>;
  prefs: Preferences;
  loading: boolean;
  saveError: string;
  update: (patch: Partial<Preferences>) => Promise<void>;
  onToneChange: () => void;
}) {
  const { tr, language } = useLanguage();
  const [copyMsg, setCopyMsg] = useState('');
  const [copyError, setCopyError] = useState('');
  const isFavorite = prefs.favoriteIds.includes(note.id);
  const favorites = MOTIVATIONAL_NOTES.filter((n) => prefs.favoriteIds.includes(n.id));

  const copy = async (text: string) => {
    // Clear first so repeating the same copy re-announces.
    setCopyMsg('');
    setCopyError('');
    try {
      await navigator.clipboard.writeText(text);
      setCopyMsg(tr('Note copied.', 'নোট কপি করা হয়েছে।'));
    } catch {
      setCopyError(tr('Could not copy automatically.', 'স্বয়ংক্রিয়ভাবে কপি করা যায়নি।'));
    }
  };

  return (
    <div className="mt-5 border-t border-night-700/60 pt-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={tr('Motivational note tone', 'অনুপ্রেরণামূলক নোটের ধরন')}>
        {TONES.map((tone) => (
          <button
            key={tone}
            type="button"
            disabled={loading}
            aria-pressed={prefs.tone === tone}
            onClick={() => { void update({ tone }); onToneChange(); }}
            className={`min-h-11 min-w-11 rounded-full border px-3.5 py-2 text-xs font-medium capitalize disabled:opacity-50 ${
              prefs.tone === tone
                ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                : 'border-night-700 text-mist-500'
            }`}
          >
            {tr(tone, { all: 'সব', gentle: 'কোমল', practical: 'ব্যবহারিক', hopeful: 'আশাবাদী' }[tone])}
          </button>
        ))}
        <span className="mx-1 hidden h-5 w-px bg-night-700 lg:block" aria-hidden="true" />
        <button
          type="button"
          disabled={loading}
          aria-pressed={isFavorite}
          onClick={() => void update({
            favoriteIds: isFavorite
              ? prefs.favoriteIds.filter((id) => id !== note.id)
              : [...prefs.favoriteIds, note.id],
          })}
          className="min-h-11 min-w-11 rounded-full border border-night-700 px-3.5 py-2 text-xs font-medium text-mist-300 disabled:opacity-50"
        >
          {isFavorite ? tr('♥ Saved', '♥ সংরক্ষিত') : tr('♡ Save favourite', '♡ পছন্দে সংরক্ষণ করুন')}
        </button>
        <button
          type="button"
          onClick={() => void copy(motivationalNoteText(note, language))}
          className="min-h-11 min-w-11 rounded-full border border-night-700 px-3.5 py-2 text-xs font-medium text-mist-300"
        >
          {tr('Copy note', 'নোট কপি করুন')}
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={() => void update({ hidden: true })}
          className="min-h-11 min-w-11 rounded-full border border-night-700 px-3.5 py-2 text-xs font-medium text-mist-500 disabled:opacity-50"
        >
          {tr('Hide', 'লুকান')}
        </button>
      </div>
      <p role="status" aria-live="polite" aria-atomic="true" className={copyMsg ? 'mt-2 text-xs text-glow-300' : 'sr-only'}>{copyMsg}</p>
      {copyError && <p role="alert" className="mt-2 text-xs text-rosesoft-300">{copyError}</p>}
      {saveError && <p role="alert" className="mt-2 text-xs text-rosesoft-300">{saveError}</p>}
      {favorites.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-mist-500">
            {tr('Your favourite notes', 'আপনার পছন্দের নোট')}
          </p>
          <ul className="space-y-1.5">
            {favorites.map((fav) => (
              <li key={fav.id} className="flex items-start justify-between gap-2 text-xs leading-relaxed text-mist-300">
                <span>{motivationalNoteText(fav, language)}</span>
                <span className="flex shrink-0 gap-1">
                  <button type="button" onClick={() => void copy(motivationalNoteText(fav, language))} className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-glow-300">{tr('Copy', 'কপি')}</button>
                  <button
                    type="button"
                    aria-label={tr(`Remove favourite: ${fav.label}`, `পছন্দ থেকে সরান: ${motivationalNoteLabel(fav, 'bn')}`)}
                    onClick={() => void update({ favoriteIds: prefs.favoriteIds.filter((id) => id !== fav.id) })}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-rosesoft-300"
                  >
                    {tr('Remove', 'সরান')}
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
