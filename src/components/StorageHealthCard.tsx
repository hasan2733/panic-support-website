/**
 * Settings storage-health card (#515): approximate on-device usage
 * and whether the browser protects this app's storage from automatic
 * eviction, with an explicit button to request that protection.
 * The request happens only on that button press — never on load —
 * and a refusal is reported once, without nagging or retries.
 */
import { useEffect, useState } from 'react';
import { useLanguage, type Language } from '../i18n/LanguageContext';
import { formatNumber } from '../i18n/format';
import {
  readStorageHealth,
  requestPersistentStorage,
  type StorageHealth,
} from '../lib/storageHealth';
import { Card, GhostButton } from './ui';

/** Approximate, locale-digit byte size ("5.2 MB" / "৫.২ MB"). */
function formatStorageBytes(bytes: number, language: Language): string {
  const units = ['B', 'KB', 'MB', 'GB'] as const;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded =
    unit === 0 || value >= 100
      ? Math.round(value)
      : Math.round(value * 10) / 10;
  return `${formatNumber(rounded, language, {
    maximumFractionDigits: 1,
  })} ${units[unit]}`;
}

export default function StorageHealthCard() {
  const { tr, language } = useLanguage();
  const [health, setHealth] = useState<StorageHealth | null>(null);
  const [requesting, setRequesting] = useState(false);
  // Set only after the user presses the button this visit; a refusal
  // hides the button so we never prompt repeatedly.
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void readStorageHealth().then((next) => {
      if (!cancelled) setHealth(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const requestProtection = async () => {
    if (requesting) return;
    setRequesting(true);
    const granted = await requestPersistentStorage();
    if (granted !== true) setRefused(true);
    setHealth(await readStorageHealth());
    setRequesting(false);
  };

  return (
    <Card>
      <h3 className="mb-1 font-display text-lg text-mist-50">
        {tr('On-device storage', 'এই ডিভাইসের স্টোরেজ')}
      </h3>
      <p className="mb-3 text-xs leading-relaxed text-mist-400">
        {tr(
          'This app keeps your check-ins, journal and offline calm tools on this device. Browsers can clear that storage when space runs low.',
          'এই অ্যাপ আপনার চেক-ইন, জার্নাল আর অফলাইন শান্ত হওয়ার উপায়গুলো এই ডিভাইসেই রাখে। জায়গা কমে গেলে ব্রাউজার সেই স্টোরেজ মুছে ফেলতে পারে।',
        )}
      </p>
      {health === null ? (
        <p role="status" className="text-sm text-mist-400">
          {tr('Checking storage…', 'স্টোরেজ দেখা হচ্ছে…')}
        </p>
      ) : (
        <div className="space-y-2">
          <p className="text-sm leading-relaxed text-mist-300">
            {health.usageBytes !== null
              ? tr(
                  `About ${formatStorageBytes(health.usageBytes, language)} used on this device (approximate).`,
                  `এই ডিভাইসে প্রায় ${formatStorageBytes(health.usageBytes, language)} ব্যবহৃত হচ্ছে (আনুমানিক)।`,
                )
              : tr(
                  'Storage use could not be measured in this browser.',
                  'এই ব্রাউজারে স্টোরেজের ব্যবহার মাপা যায়নি।',
                )}
          </p>
          <p className="text-sm leading-relaxed text-mist-300">
            {health.persisted === true
              ? tr(
                  'Protected: the browser will not clear this app’s on-device storage automatically.',
                  'সুরক্ষিত: ব্রাউজার এই অ্যাপের ডিভাইস-স্টোরেজ নিজে থেকে মুছবে না।',
                )
              : health.persisted === false
                ? tr(
                    'Not protected yet: the browser may clear it if the device runs low on space.',
                    'এখনো সুরক্ষিত নয়: ডিভাইসে জায়গা কমে গেলে ব্রাউজার এটি মুছে ফেলতে পারে।',
                  )
                : tr(
                    'This browser does not report storage protection.',
                    'এই ব্রাউজার স্টোরেজ সুরক্ষার তথ্য জানায় না।',
                  )}
          </p>
          {health.persisted === false &&
            health.canRequestPersist &&
            !refused && (
              <GhostButton
                onClick={() => void requestProtection()}
                disabled={requesting}
              >
                {requesting
                  ? tr('Asking the browser…', 'ব্রাউজারকে জিজ্ঞেস করা হচ্ছে…')
                  : tr(
                      'Protect on-device storage',
                      'ডিভাইসের স্টোরেজ সুরক্ষিত করুন',
                    )}
              </GhostButton>
            )}
          {refused && health.persisted !== true && (
            <p role="status" className="text-sm leading-relaxed text-mist-400">
              {tr(
                'The browser did not grant protection. Your data is unchanged; a backup exported from “Your data” above keeps a copy you control.',
                'ব্রাউজার সুরক্ষা দেয়নি। আপনার ডেটা অপরিবর্তিত আছে; উপরের “আপনার ডেটা” থেকে রপ্তানি করা ব্যাকআপে আপনার নিজের নিয়ন্ত্রণে একটি কপি থাকে।',
              )}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
