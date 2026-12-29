/**
 * Encrypted backup controls (Settings → Data & account).
 *
 * One file, locked with a passphrase the user chooses. The passphrase lives
 * only in this component's state while a form is open: it is cleared on
 * success, on cancel and on unmount, and it is never written to storage or
 * sent anywhere. Restore reuses the plain-import pipeline
 * (validateBackup + importUserDataV2), so the same validators, sanitizers
 * and union-merge rules apply.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { toBengaliDigits } from '../i18n/format';
import { useLanguage } from '../i18n/LanguageContext';
import { exportUserDataV2, importUserDataV2 } from '../lib/db';
import {
  SecureFileError,
  collectionLabel,
  describeBackup,
  localStoreLabel,
  lockPayload,
  openAndValidate,
  parseSecureFile,
  passphraseStrength,
  payloadHasData,
  type BackupSummary,
} from '../lib/secureExport';
import { Card, GhostButton, PrimaryButton } from './ui';

type Stage =
  | { name: 'idle' }
  | { name: 'export' }
  | { name: 'export-done'; fileName: string }
  | { name: 'import' }
  | { name: 'import-summary'; payload: unknown; summary: BackupSummary }
  | { name: 'import-done'; text: string };

const MIN_PASSPHRASE = 12;
const MAX_NAMED_STORES = 6;

function countLabel(
  count: number,
  language: 'en' | 'bn',
  label: string,
): string {
  return `${language === 'bn' ? toBengaliDigits(count) : count} ${label}`;
}

function joinList(parts: string[], conjunction: string): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} ${conjunction} ${parts[parts.length - 1]}`;
}

function downloadText(fileName: string, text: string): void {
  const url = URL.createObjectURL(
    new Blob([text], { type: 'application/json' }),
  );
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function SecureExportCard({ uid }: { uid: string | null }) {
  const { language, tr } = useLanguage();
  const [stage, setStage] = useState<Stage>({ name: 'idle' });
  const [busy, setBusy] = useState<'export' | 'open' | 'restore' | null>(null);
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState<
    'passphrase' | 'confirm' | 'file' | null
  >(null);
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  const passId = useId();
  const confirmId = useId();
  const strengthId = useId();
  const errorId = useId();
  const fileId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (stage.name === 'idle') return;
    // Bring the whole form into view on a phone, then move focus without
    // letting the browser scroll a second time.
    headingRef.current?.scrollIntoView({ block: 'start' });
    if (stage.name === 'export')
      passRef.current?.focus({ preventScroll: true });
    else if (stage.name === 'import')
      fileRef.current?.focus({ preventScroll: true });
    else if (stage.name === 'import-summary')
      summaryRef.current?.focus({ preventScroll: true });
  }, [stage.name]);

  const fail = (
    message: string,
    field: 'passphrase' | 'confirm' | 'file' | null = null,
  ) => {
    setError(message);
    setErrorField(field);
  };

  const clearSecrets = () => {
    setPassphrase('');
    setConfirmPassphrase('');
    setShowPassphrase(false);
    setFile(null);
  };

  const backToStart = () => {
    clearSecrets();
    setError('');
    setErrorField(null);
    setStage({ name: 'idle' });
  };

  const summary = stage.name === 'import-summary' ? stage.summary : null;
  const summaryParts = summary
    ? [
        ...Object.entries(summary.collections)
          .filter(([, count]) => count > 0)
          .map(([name, count]) =>
            countLabel(count, language, collectionLabel(name, count, language)),
          ),
        ...(summary.localStores.length > 0
          ? [
              tr(
                `${summary.localStores.length} on-device item${
                  summary.localStores.length === 1 ? '' : 's'
                }`,
                `${toBengaliDigits(summary.localStores.length)}টি ডিভাইস আইটেম`,
              ),
            ]
          : []),
      ]
    : [];
  const onDeviceNames = summary
    ? summary.localStores
        .slice(0, MAX_NAMED_STORES)
        .map((id) => localStoreLabel(id, language))
    : [];
  const hiddenStoreCount = summary
    ? Math.max(0, summary.localStores.length - MAX_NAMED_STORES)
    : 0;

  const strength = passphraseStrength(passphrase);
  const strengthText =
    strength === 'short'
      ? tr(
          'Too short — use at least 12 characters.',
          'খুব ছোট — অন্তত ১২ অক্ষর ব্যবহার করুন।',
        )
      : strength === 'fair'
        ? tr(
            'Fair — a longer phrase is safer.',
            'মাঝারি — আরও লম্বা বাক্যাংশ নিরাপদ।',
          )
        : strength === 'strong'
          ? tr('Strong.', 'শক্তিশালী।')
          : tr('At least 12 characters.', 'অন্তত ১২ অক্ষর।');

  const describeError = (caught: unknown): string => {
    if (caught instanceof SecureFileError) return caught.message;
    if (caught instanceof Error && caught.message) return caught.message;
    return tr(
      'That backup could not be opened. Nothing on this device was changed.',
      'ওই ব্যাকআপ খোলা যায়নি। এই ডিভাইসে কিছুই বদলায়নি।',
    );
  };

  const handleExport = async () => {
    if (busy) return;
    setError('');
    setErrorField(null);
    if (passphrase.length < MIN_PASSPHRASE) {
      fail(
        tr(
          'Use at least 12 characters for your passphrase.',
          'পাসফ্রেজে অন্তত ১২ অক্ষর ব্যবহার করুন।',
        ),
        'passphrase',
      );
      passRef.current?.focus();
      return;
    }
    if (passphrase !== confirmPassphrase) {
      fail(
        tr('The two passphrases do not match.', 'দুটি পাসফ্রেজ মিলছে না।'),
        'confirm',
      );
      confirmRef.current?.focus();
      return;
    }
    setBusy('export');
    try {
      const payload = await exportUserDataV2(uid);
      if (!payloadHasData(payload)) {
        fail(
          tr(
            'There is nothing to back up on this device yet.',
            'এই ডিভাইসে এখনও ব্যাকআপ করার মতো কিছু নেই।',
          ),
        );
        return;
      }
      const envelope = await lockPayload(payload, passphrase);
      const fileName = `panic-support-backup-${new Date()
        .toISOString()
        .slice(0, 10)}.psb`;
      downloadText(fileName, JSON.stringify(envelope, null, 2));
      clearSecrets();
      setStage({ name: 'export-done', fileName });
    } catch {
      fail(
        tr(
          'Your backup could not be prepared. Please try again.',
          'আপনার ব্যাকআপ তৈরি করা যায়নি। আবার চেষ্টা করুন।',
        ),
      );
    } finally {
      setBusy(null);
    }
  };

  const handleOpen = async () => {
    if (busy) return;
    setError('');
    setErrorField(null);
    if (!file) {
      fail(
        tr(
          'Choose your backup file first.',
          'প্রথমে আপনার ব্যাকআপ ফাইল বেছে নিন।',
        ),
        'file',
      );
      fileRef.current?.focus();
      return;
    }
    if (!passphrase) {
      fail(
        tr(
          'Enter the passphrase for this backup first.',
          'প্রথমে এই ব্যাকআপের পাসফ্রেজ লিখুন।',
        ),
        'passphrase',
      );
      passRef.current?.focus();
      return;
    }
    setBusy('open');
    try {
      const text = await file.text();
      const envelope = parseSecureFile(text);
      const { payload, backup } = await openAndValidate(envelope, passphrase);
      setPassphrase('');
      setShowPassphrase(false);
      setStage({
        name: 'import-summary',
        payload,
        summary: describeBackup(backup),
      });
    } catch (caught) {
      fail(describeError(caught));
    } finally {
      setBusy(null);
    }
  };

  const handleRestore = async () => {
    if (busy || stage.name !== 'import-summary') return;
    setBusy('restore');
    setError('');
    setErrorField(null);
    try {
      const result = await importUserDataV2(uid, stage.payload, {});
      const records = Object.values(result.counts).reduce((a, b) => a + b, 0);
      const parts: string[] = [];
      if (records > 0) {
        parts.push(
          tr(
            `Restored ${countLabel(records, language, 'account record' + (records === 1 ? '' : 's'))}.`,
            `${records}টি অ্যাকাউন্ট রেকর্ড ফিরিয়ে আনা হয়েছে।`,
          ),
        );
      }
      if (result.localStores.length > 0) {
        const names = result.localStores.map((id) =>
          localStoreLabel(id, language),
        );
        parts.push(
          tr(
            `On-device data restored: ${joinList(names, 'and')}.`,
            `ডিভাইসের ডেটা ফিরিয়ে আনা হয়েছে: ${joinList(names, 'ও')}।`,
          ),
        );
      }
      if (result.skippedNewer > 0) {
        parts.push(
          tr(
            `${countLabel(result.skippedNewer, language, 'item' + (result.skippedNewer === 1 ? '' : 's'))} on this device ${result.skippedNewer === 1 ? 'was' : 'were'} newer and ${result.skippedNewer === 1 ? 'was' : 'were'} kept as ${result.skippedNewer === 1 ? 'it is' : 'they are'}.`,
            `এই ডিভাইসের ${result.skippedNewer}টি আইটেম নতুন ছিল, তাই সেগুলো আগের মতোই রাখা হয়েছে।`,
          ),
        );
      }
      if (result.skippedDeleted > 0) {
        parts.push(
          tr(
            `${countLabel(result.skippedDeleted, language, 'item' + (result.skippedDeleted === 1 ? '' : 's'))} deleted after this backup stayed deleted.`,
            `এই ব্যাকআপের পরে মোছা ${result.skippedDeleted}টি আইটেম মোছাই আছে।`,
          ),
        );
      }
      if (parts.length === 0) {
        parts.push(
          tr(
            'Nothing needed restoring — this device already has this backup’s data.',
            'ফিরিয়ে আনার মতো কিছু ছিল না — এই ব্যাকআপের ডেটা ইতিমধ্যে এই ডিভাইসে আছে।',
          ),
        );
      }
      setStage({ name: 'import-done', text: parts.join(' ') });
    } catch (caught) {
      fail(describeError(caught));
    } finally {
      setBusy(null);
    }
  };

  const passField = (options: {
    hint: string;
    autoComplete: string;
    enterKeyHint: 'next' | 'go';
  }) => (
    <div>
      <label
        htmlFor={passId}
        className="mb-1.5 block text-sm font-medium text-mist-100"
      >
        {stage.name === 'export'
          ? tr('Passphrase', 'পাসফ্রেজ')
          : tr('Passphrase for this file', 'এই ফাইলের পাসফ্রেজ')}
      </label>
      <div className="flex gap-2">
        <input
          id={passId}
          ref={passRef}
          type={showPassphrase ? 'text' : 'password'}
          value={passphrase}
          onChange={(event) => setPassphrase(event.target.value)}
          autoComplete={options.autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={errorField === 'passphrase'}
          aria-describedby={`${strengthId}${error ? ` ${errorId}` : ''}`}
          enterKeyHint={options.enterKeyHint}
          className="min-h-11 w-full"
        />
        <button
          type="button"
          onClick={() => setShowPassphrase((value) => !value)}
          aria-pressed={showPassphrase}
          aria-label={
            showPassphrase
              ? tr('Hide passphrase', 'পাসফ্রেজ লুকান')
              : tr('Show passphrase', 'পাসফ্রেজ দেখান')
          }
          className="min-h-11 shrink-0 rounded-2xl border border-night-700/70 px-3 text-sm font-medium text-mist-300 hover:bg-night-850 hover:text-mist-100"
        >
          {showPassphrase ? tr('Hide', 'লুকান') : tr('Show', 'দেখান')}
        </button>
      </div>
      <p
        id={strengthId}
        className="mt-1.5 text-xs leading-relaxed text-mist-400"
      >
        {options.hint}
      </p>
    </div>
  );

  return (
    <Card>
      <h3
        ref={headingRef}
        className="mb-1 scroll-mt-24 font-display text-lg text-mist-50"
      >
        {tr('Encrypted backup', 'এনক্রিপ্ট করা ব্যাকআপ')}
      </h3>
      <p className="mb-3 text-xs leading-relaxed text-mist-400">
        {tr(
          'One file, locked with a passphrase you choose. It works offline and only opens with that passphrase.',
          'একটি ফাইল, আপনার বেছে নেওয়া পাসফ্রেজ দিয়ে লক করা। এটি অফলাইনে কাজ করে এবং শুধু সেই পাসফ্রেজ দিয়েই খোলে।',
        )}
      </p>

      {stage.name === 'idle' && (
        <div className="grid gap-2 sm:grid-cols-2">
          <GhostButton
            onClick={() => {
              setError('');
              setErrorField(null);
              setStage({ name: 'export' });
            }}
          >
            {tr('Create an encrypted backup', 'এনক্রিপ্ট করা ব্যাকআপ তৈরি করুন')}
          </GhostButton>
          <GhostButton
            onClick={() => {
              setError('');
              setErrorField(null);
              setStage({ name: 'import' });
            }}
          >
            {tr('Open an encrypted backup', 'এনক্রিপ্ট করা ব্যাকআপ খুলুন')}
          </GhostButton>
        </div>
      )}

      {stage.name === 'export' && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-glow-400/30 p-3">
            <p className="text-sm leading-relaxed text-mist-100">
              {tr(
                'If you forget this passphrase, nobody can open this file — not even us. There is no reset.',
                'এই পাসফ্রেজ ভুলে গেলে এই ফাইল কেউ খুলতে পারবে না — আমরাও না। রিসেট করার কোনো উপায় নেই।',
              )}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-mist-400">
              {tr(
                'Keep it somewhere safe, like a password manager.',
                'কোনো নিরাপদ জায়গায় রাখুন, যেমন পাসওয়ার্ড ম্যানেজারে।',
              )}
            </p>
          </div>
          {passField({
            hint: strengthText,
            autoComplete: 'new-password',
            enterKeyHint: 'next',
          })}
          <div>
            <label
              htmlFor={confirmId}
              className="mb-1.5 block text-sm font-medium text-mist-100"
            >
              {tr('Repeat the passphrase', 'পাসফ্রেজ আবার লিখুন')}
            </label>
            <input
              id={confirmId}
              ref={confirmRef}
              type={showPassphrase ? 'text' : 'password'}
              value={confirmPassphrase}
              onChange={(event) => setConfirmPassphrase(event.target.value)}
              autoComplete="new-password"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={errorField === 'confirm'}
              aria-describedby={error ? errorId : undefined}
              enterKeyHint="done"
              className="min-h-11 w-full"
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <PrimaryButton
              onClick={() => void handleExport()}
              disabled={Boolean(busy)}
            >
              {busy === 'export'
                ? tr('Preparing your backup…', 'আপনার ব্যাকআপ তৈরি হচ্ছে…')
                : tr('Create backup', 'ব্যাকআপ তৈরি করুন')}
            </PrimaryButton>
            <GhostButton onClick={backToStart} disabled={Boolean(busy)}>
              {tr('Cancel', 'বাতিল করুন')}
            </GhostButton>
          </div>
        </div>
      )}

      {stage.name === 'export-done' && (
        <div className="space-y-3">
          <p role="status" className="text-sm leading-relaxed text-glow-300">
            {tr(
              `Your encrypted backup was downloaded (${stage.fileName}). It opens only with your passphrase.`,
              `আপনার এনক্রিপ্ট করা ব্যাকআপ ডাউনলোড হয়েছে (${stage.fileName})। এটি শুধু আপনার পাসফ্রেজ দিয়েই খোলে।`,
            )}
          </p>
          <GhostButton onClick={backToStart}>{tr('Done', 'সম্পন্ন')}</GhostButton>
        </div>
      )}

      {stage.name === 'import' && (
        <div className="space-y-3">
          <div>
            <label
              htmlFor={fileId}
              className="mb-1.5 block text-sm font-medium text-mist-100"
            >
              {tr('Backup file', 'ব্যাকআপ ফাইল')}
            </label>
            <input
              id={fileId}
              ref={fileRef}
              type="file"
              accept=".psb,.json,application/json"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setError('');
                setErrorField(null);
              }}
              className="block min-h-11 w-full text-sm"
            />
          </div>
          {passField({
            hint: tr(
              'The passphrase you chose when you made this file.',
              'এই ফাইল তৈরির সময় আপনি যে পাসফ্রেজ বেছেছিলেন।',
            ),
            autoComplete: 'off',
            enterKeyHint: 'go',
          })}
          <div className="grid gap-2 sm:grid-cols-2">
            <PrimaryButton
              onClick={() => void handleOpen()}
              disabled={Boolean(busy)}
            >
              {busy === 'open'
                ? tr('Opening your backup…', 'আপনার ব্যাকআপ খোলা হচ্ছে…')
                : tr('Open backup', 'ব্যাকআপ খুলুন')}
            </PrimaryButton>
            <GhostButton onClick={backToStart} disabled={Boolean(busy)}>
              {tr('Cancel', 'বাতিল করুন')}
            </GhostButton>
          </div>
        </div>
      )}

      {stage.name === 'import-summary' && (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="region"
          aria-label={tr('Backup summary', 'ব্যাকআপ সারাংশ')}
          className="space-y-3 rounded-2xl border border-glow-400/30 p-3.5 focus:outline-none"
        >
          <p className="text-sm leading-relaxed text-mist-100">
            {tr(
              `This backup contains ${summaryParts.length ? joinList(summaryParts, 'and') : 'nothing'}.`,
              `এই ব্যাকআপে আছে ${summaryParts.length ? joinList(summaryParts, 'ও') : 'কিছুই নেই'}।`,
            )}
          </p>
          {stage.summary.localStores.length > 0 && (
            <p className="text-xs leading-relaxed text-mist-400">
              {tr('Included: ', 'অন্তর্ভুক্ত: ')}
              {joinList(onDeviceNames, tr('and', 'ও'))}
              {hiddenStoreCount > 0
                ? tr(
                    ` and ${hiddenStoreCount} more`,
                    ` ও আরও ${toBengaliDigits(hiddenStoreCount)}টি`,
                  )
                : ''}
            </p>
          )}
          <p className="text-xs leading-relaxed text-mist-400">
            {uid
              ? tr(
                  'Restoring merges into your account. Data already newer on this device is kept, and restoring twice will not duplicate records.',
                  'ফিরিয়ে আনলে আপনার অ্যাকাউন্টে মিশে যাবে। এই ডিভাইসে ইতিমধ্যে নতুন যে ডেটা আছে তা রাখা হবে, আর দুবার ফিরিয়ে আনলেও রেকর্ড দ্বিগুণ হবে না।',
                )
              : tr(
                  'As a guest, only the on-device data in this backup is restored on this device. Account records need sign-in.',
                  'অতিথি হিসেবে এই ব্যাকআপের শুধু ডিভাইসের ডেটা এই ডিভাইসে ফিরিয়ে আনা হবে। অ্যাকাউন্টের রেকর্ডের জন্য সাইন ইন লাগবে।',
                )}
          </p>
          <p className="text-xs leading-relaxed text-mist-400">
            {tr(
              'Nothing changes until you tap Restore now.',
              'আপনি “এখনই রিস্টোর করুন” চাপার আগে কিছুই বদলাবে না।',
            )}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <PrimaryButton
              onClick={() => void handleRestore()}
              disabled={Boolean(busy)}
            >
              {busy === 'restore'
                ? tr('Restoring…', 'ফিরিয়ে আনা হচ্ছে…')
                : tr('Restore now', 'এখনই রিস্টোর করুন')}
            </PrimaryButton>
            <GhostButton onClick={backToStart} disabled={Boolean(busy)}>
              {tr('Cancel', 'বাতিল করুন')}
            </GhostButton>
          </div>
        </div>
      )}

      {stage.name === 'import-done' && (
        <div className="space-y-3">
          <p role="status" className="text-sm leading-relaxed text-glow-300">
            {stage.text}
          </p>
          <GhostButton onClick={backToStart}>{tr('Done', 'সম্পন্ন')}</GhostButton>
        </div>
      )}

      {error && (
        <p
          id={errorId}
          role={
            errorField === 'passphrase' || errorField === 'confirm'
              ? undefined
              : 'alert'
          }
          className="mt-3 text-sm leading-relaxed text-rosesoft-300"
        >
          {error}
        </p>
      )}
    </Card>
  );
}
