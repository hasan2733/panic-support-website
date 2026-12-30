/**
 * Share-target / file-handler staging (#391): shared text and opened
 * backup files land here first — nothing is saved or imported
 * without an explicit confirm. Shared text can go to the encrypted
 * journal draft (guest or signed-in scope); a validated backup
 * imports through the existing idempotent importUserDataV2 merge.
 * EN/BN, day/night via theme tokens, phone-first single column.
 */
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { addItem, importUserDataV2 } from '../lib/db';
import {
  readJournalDraftAsync,
  writeJournalDraft,
} from '../lib/journalDraft';
import {
  parseShareParams,
  readBackupFile,
  shareToJournalText,
  type StagedShare,
} from '../lib/shareImport';

interface StagedBackup {
  data: unknown;
  counts: Record<string, number>;
  localStores: string[];
}

function clearShareParams(): void {
  try {
    const url = new URL(window.location.href);
    for (const key of ['title', 'text', 'url', 'share', 'import']) {
      url.searchParams.delete(key);
    }
    window.history.replaceState(null, '', url.toString());
  } catch {
    /* non-DOM */
  }
}

export default function ShareImportStaging() {
  const { tr } = useLanguage();
  const { user } = useAuth();
  // Staged share is read once at mount (lazy initializer, not an
  // effect) so nothing is saved before the user confirms below.
  const [share, setShare] = useState<StagedShare | null>(() =>
    typeof window === 'undefined'
      ? null
      : parseShareParams(new URLSearchParams(window.location.search)),
  );
  const [backup, setBackup] = useState<StagedBackup | null>(null);
  const [message, setMessage] = useState('');
  const [fileError, setFileError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [destination, setDestination] = useState<'journal' | 'quick'>('journal');
  const handledRef = useRef(false);

  useEffect(() => {
    if (handledRef.current) return;
    handledRef.current = true;
    // File handler (Chromium): files opened with the installed app.
    const launchQueue = (
      window as unknown as {
        launchQueue?: {
          setConsumer: (
            cb: (params: {
              files?: Array<{ getFile: () => Promise<File> }>;
            }) => void,
          ) => void;
        };
      }
    ).launchQueue;
    launchQueue?.setConsumer(async (launchParams) => {
      const handle = launchParams.files?.[0];
      if (!handle) return;
      try {
        const file = await handle.getFile();
        const { data, validated } = await readBackupFile(file);
        setBackup({
          data,
          counts: Object.fromEntries(
            Object.entries(validated.firestore).map(([k, v]) => [k, v.length]),
          ),
          localStores: Object.keys(validated.local),
        });
      } catch {
        // Calm EN/BN copy at render time; the guard's detailed
        // reason stays in Settings import, nothing was imported.
        setFileError(true);
      }
    });
  }, []);

  if (!share && !backup && !message && !fileError) return null;

  const close = () => {
    setShare(null);
    setBackup(null);
    setMessage('');
    setFileError(false);
    clearShareParams();
  };

  const saveShare = async () => {
    if (!share || busy) return;
    setBusy(true);
    try {
      if (destination === 'quick' && user) {
        // Quick note = signed-in thoughtRecords entry (entryMode
        // 'quick'); guests keep the on-device journal draft only.
        await addItem(user.uid, 'thoughtRecords', {
          situation: shareToJournalText(share),
          automaticThought: '',
          evidenceFor: '',
          evidenceAgainst: '',
          alternativeThought: '',
          balancedResponse: '',
          nextAction: '',
          entryMode: 'quick',
          feelings: [],
          thoughtTags: [],
          behaviors: [],
          intensity: 5,
        });
        setMessage(
          tr('Saved as a quick note.', 'দ্রুত নোট হিসেবে সংরক্ষণ করা হয়েছে।'),
        );
        setShare(null);
        clearShareParams();
        return;
      }
      const scope = user?.uid ?? null;
      const draft = await readJournalDraftAsync(scope);
      const addition = shareToJournalText(share);
      writeJournalDraft(
        {
          ...draft,
          situation: draft.situation
            ? `${draft.situation}\n\n${addition}`.slice(0, 10000)
            : addition,
        },
        scope,
      );
      setMessage(
        tr(
          'Saved to your journal draft on this device.',
          'এই ডিভাইসে আপনার জার্নাল খসড়ায় সংরক্ষণ করা হয়েছে।',
        ),
      );
      setShare(null);
      clearShareParams();
    } finally {
      setBusy(false);
    }
  };

  const confirmImport = async () => {
    if (!backup || busy) return;
    setBusy(true);
    try {
      await importUserDataV2(user?.uid ?? null, backup.data, {
        allowResurrectDeleted: false,
      });
      setMessage(
        tr(
          'Backup restored. Re-importing the same file creates no duplicates.',
          'ব্যাকআপ ফিরিয়ে আনা হয়েছে। একই ফাইল আবার আমদানি করলে কোনো ডুপ্লিকেট তৈরি হবে না।',
        ),
      );
      setBackup(null);
      clearShareParams();
    } catch {
      setMessage(
        tr(
          'That backup could not be imported. Nothing was changed.',
          'ওই ব্যাকআপ আমদানি করা যায়নি। কিছুই বদলানো হয়নি।',
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-night-950/80 px-4"
      role="dialog"
      aria-modal="true"
      aria-label={tr('Shared content', 'শেয়ার করা বিষয়বস্তু')}
    >
      <div className="w-full max-w-md space-y-3 rounded-3xl border border-night-700 bg-night-900 p-5 text-mist-100">
        <h2 className="font-display text-lg text-mist-50">
          {tr('Before anything is saved', 'কিছু সংরক্ষণের আগে')}
        </h2>
        <p className="text-xs text-mist-400">
          {tr(
            'In immediate danger, call 999 first.',
            'তাৎক্ষণিক বিপদে প্রথমে 999-এ কল করুন।',
          )}
        </p>
        {share && (
          <>
            <p className="text-sm text-mist-300">
              {tr(
                'This text was shared with the app. It is not saved yet.',
                'এই লেখাটি অ্যাপের সঙ্গে শেয়ার করা হয়েছে। এখনো সংরক্ষণ করা হয়নি।',
              )}
            </p>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-2xl bg-night-950/60 p-3 text-sm">
              {shareToJournalText(share)}
            </pre>
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">
                {tr('Save where?', 'কোথায় সংরক্ষণ করবেন?')}
              </legend>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="share-destination"
                  checked={destination === 'journal'}
                  onChange={() => setDestination('journal')}
                />
                {tr('Journal draft (this device)', 'জার্নাল খসড়া (এই ডিভাইসে)')}
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="share-destination"
                  checked={destination === 'quick'}
                  disabled={!user}
                  onChange={() => setDestination('quick')}
                />
                {tr('Quick note', 'দ্রুত নোট')}
                {!user &&
                  tr(' (sign-in needed)', ' (সাইন ইন লাগবে)')}
              </label>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void saveShare()}
                className="min-h-11 rounded-full bg-glow-400 px-4 text-sm font-semibold text-on-accent"
              >
                {destination === 'quick'
                  ? tr('Save quick note', 'দ্রুত নোট সংরক্ষণ করুন')
                  : tr('Save to journal draft', 'জার্নাল খসড়ায় সংরক্ষণ করুন')}
              </button>
              <button
                type="button"
                onClick={close}
                className="min-h-11 rounded-full border border-night-700 px-4 text-sm"
              >
                {tr('Discard', 'বাদ দিন')}
              </button>
            </div>
          </>
        )}
        {backup && (
          <>
            <p className="text-sm text-mist-300">
              {tr(
                'This backup file was opened with the app. Nothing is imported yet.',
                'এই ব্যাকআপ ফাইলটি অ্যাপ দিয়ে খোলা হয়েছে। এখনো কিছু আমদানি করা হয়নি।',
              )}
            </p>
            <p className="text-sm">
              {Object.entries(backup.counts)
                .map(([k, v]) => `${k}: ${v}`)
                .join(', ')}
              {backup.localStores.length
                ? ` · ${backup.localStores.join(', ')}`
                : ''}
            </p>
            {!user && (
              <p className="text-xs text-mist-400">
                {tr(
                  'As a guest, only on-device data is restored; account records need sign-in.',
                  'অতিথি হিসেবে শুধু ডিভাইসের ডেটা ফিরিয়ে আনা হয়; অ্যাকাউন্ট রেকর্ডের জন্য সাইন ইন লাগবে।',
                )}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void confirmImport()}
                className="min-h-11 rounded-full bg-glow-400 px-4 text-sm font-semibold text-on-accent"
              >
                {tr('Import this backup', 'এই ব্যাকআপ আমদানি করুন')}
              </button>
              <button
                type="button"
                onClick={close}
                className="min-h-11 rounded-full border border-night-700 px-4 text-sm"
              >
                {tr('Cancel', 'বাতিল করুন')}
              </button>
            </div>
          </>
        )}
        {(message || fileError) && (
          <>
            <p role="status" className="text-sm">
              {fileError
                ? tr(
                    'That file could not be read as a JSON backup. Nothing was imported.',
                    'ওই ফাইলটি JSON ব্যাকআপ হিসেবে পড়া যায়নি। কিছুই আমদানি করা হয়নি।',
                  )
                : message}
            </p>
            <button
              type="button"
              onClick={close}
              className="min-h-11 rounded-full border border-night-700 px-4 text-sm"
            >
              {tr('Close', 'বন্ধ করুন')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
