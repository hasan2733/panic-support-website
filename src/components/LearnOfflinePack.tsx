/**
 * Per-book offline download card (#486): explicit tap only, real size
 * shown before download, progress + cancel, downloaded state,
 * one-tap remove, and total Learn offline storage on this device.
 * Nothing downloads automatically; crisis actions are untouched.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ReaderDocument } from '../data/learning';
import { useLanguage } from '../i18n/LanguageContext';
import { toBengaliDigits } from '../i18n/digits';
import {
  LearnPackError,
  downloadLearnPack,
  formatPackBytes,
  learnPackManifest,
  learnPackReducer,
  learnPackStatus,
  learnPacksTotalBytes,
  removeLearnPack,
} from '../lib/learnOfflinePacks';
import { Card, GhostButton, PrimaryButton } from './ui';

export default function LearnOfflinePack({ doc }: { doc: ReaderDocument }) {
  const { language, tr } = useLanguage();
  const manifest = useMemo(() => learnPackManifest(doc), [doc]);
  const [state, dispatch] = useReducer(learnPackReducer, {
    status: 'not-downloaded',
  });
  const [totalBytes, setTotalBytes] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const supported = typeof caches !== 'undefined';

  const size = useCallback(
    (bytes: number) =>
      language === 'bn' ? toBengaliDigits(formatPackBytes(bytes)) : formatPackBytes(bytes),
    [language],
  );

  const refresh = useCallback(async () => {
    const [meta, total] = await Promise.all([
      learnPackStatus(doc.id).catch(() => null),
      learnPacksTotalBytes().catch(() => 0),
    ]);
    dispatch({ type: 'sync', downloadedBytes: meta ? meta.totalBytes : null });
    setTotalBytes(total);
  }, [doc.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!manifest.urls.length) return null;

  const start = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    dispatch({ type: 'start', totalBytes: manifest.totalBytes });
    try {
      const meta = await downloadLearnPack(manifest, {
        signal: controller.signal,
        onProgress: (doneBytes) => dispatch({ type: 'progress', doneBytes }),
      });
      dispatch({ type: 'complete', totalBytes: meta.totalBytes });
      setTotalBytes(await learnPacksTotalBytes().catch(() => meta.totalBytes));
    } catch (e) {
      if (e instanceof LearnPackError && e.kind === 'cancelled') {
        dispatch({ type: 'cancel' });
      } else if (e instanceof LearnPackError && e.kind !== 'cancelled') {
        dispatch({ type: 'fail', kind: e.kind });
      } else {
        dispatch({ type: 'fail', kind: 'network' });
      }
    } finally {
      abortRef.current = null;
    }
  };

  const remove = async () => {
    await removeLearnPack(doc.id).catch(() => undefined);
    dispatch({ type: 'remove' });
    setTotalBytes(await learnPacksTotalBytes().catch(() => 0));
  };

  const percent =
    state.status === 'downloading' && state.totalBytes > 0
      ? Math.min(100, Math.round((state.doneBytes / state.totalBytes) * 100))
      : 0;

  return (
    <Card className="mb-6">
      <h3 className="mb-2 font-semibold text-mist-100">
        {tr('Listen offline', 'অফলাইনে শুনুন')}
      </h3>
      {!supported ? (
        <p className="text-sm leading-relaxed text-mist-300">
          {tr(
            'This browser cannot save downloads for offline listening. You can still listen while online.',
            'এই ব্রাউজারে অফলাইনে শোনার জন্য ডাউনলোড সংরক্ষণ করা যায় না। অনলাইনে থাকলে আপনি এখনো শুনতে পারবেন।',
          )}
        </p>
      ) : state.status === 'downloaded' ? (
        <>
          <p className="mb-3 text-sm leading-relaxed text-mist-300" role="status">
            {tr(
              `Downloaded (${size(state.totalBytes)}). This book's Bangla audio will play without a connection.`,
              `ডাউনলোড হয়েছে (${size(state.totalBytes)})। সংযোগ ছাড়াই এই বইয়ের বাংলা অডিও চলবে।`,
            )}
          </p>
          <GhostButton danger onClick={() => void remove()}>
            {tr('Remove download', 'ডাউনলোড মুছুন')}
          </GhostButton>
        </>
      ) : state.status === 'downloading' ? (
        <>
          <p className="mb-2 text-sm text-mist-300" role="status">
            {tr(
              `Downloading… ${size(state.doneBytes)} of ${size(state.totalBytes)}`,
              `ডাউনলোড হচ্ছে… ${size(state.totalBytes)}-এর মধ্যে ${size(state.doneBytes)}`,
            )}
          </p>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={tr('Download progress', 'ডাউনলোডের অগ্রগতি')}
            className="mb-3 h-2 overflow-hidden rounded-full bg-mist-100/10"
          >
            <div
              className="h-full rounded-full bg-glow-400 transition-[width]"
              style={{ width: `${percent}%` }}
            />
          </div>
          <GhostButton onClick={() => abortRef.current?.abort()}>
            {tr('Cancel download', 'ডাউনলোড বাতিল করুন')}
          </GhostButton>
        </>
      ) : (
        <>
          <p className="mb-3 text-sm leading-relaxed text-mist-300">
            {tr(
              `Download this book's Bangla chapter audio (${size(manifest.totalBytes)}) so it plays in airplane mode. Nothing downloads until you tap.`,
              `এই বইয়ের বাংলা অধ্যায়ের অডিও (${size(manifest.totalBytes)}) ডাউনলোড করুন, যাতে এয়ারপ্লেন মোডেও চলে। আপনি না চাপলে কিছুই ডাউনলোড হবে না।`,
            )}
          </p>
          {state.status === 'error' && (
            <p role="alert" className="mb-3 text-sm text-rosesoft-300">
              {state.kind === 'quota'
                ? tr(
                    'Your device storage is full, so the download could not finish. Free some space, or remove another download, then try again.',
                    'আপনার ডিভাইসের স্টোরেজ পূর্ণ, তাই ডাউনলোড শেষ হয়নি। কিছু জায়গা খালি করুন, বা অন্য ডাউনলোড মুছুন, তারপর আবার চেষ্টা করুন।',
                  )
                : state.kind === 'cancelled'
                  ? tr(
                      'Download cancelled. Nothing was saved.',
                      'ডাউনলোড বাতিল হয়েছে। কিছুই সংরক্ষণ হয়নি।',
                    )
                  : tr(
                      'The download could not finish. Check your connection and try again.',
                      'ডাউনলোড শেষ হয়নি। সংযোগ দেখে আবার চেষ্টা করুন।',
                    )}
            </p>
          )}
          <PrimaryButton onClick={() => void start()}>
            {tr(`Download (${size(manifest.totalBytes)})`, `ডাউনলোড করুন (${size(manifest.totalBytes)})`)}
          </PrimaryButton>
        </>
      )}
      {totalBytes > 0 && (
        <p className="mt-3 text-xs text-mist-400">
          {tr(
            `Total Learn offline storage on this device: ${size(totalBytes)}`,
            `এই ডিভাইসে শেখার মোট অফলাইন স্টোরেজ: ${size(totalBytes)}`,
          )}
        </p>
      )}
    </Card>
  );
}
