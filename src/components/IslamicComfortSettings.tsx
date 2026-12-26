/**
 * Settings toggle for the opt-in Islamic comfort content (issue #125).
 * The choice stays on this device only — it is not synced or shared.
 */
import { useEffect } from 'react';
import {
  islamicComfortStorageKey,
  readIslamicComfortOptIn,
  useIslamicComfort,
} from '../context/IslamicComfortContext';
import { useLanguage } from '../i18n/LanguageContext';
import { Card, Switch } from './ui';

export default function IslamicComfortSettings() {
  const { optedIn, setOptedIn } = useIslamicComfort();
  const { tr } = useLanguage();

  // Cross-tab sync: toggling in another tab applies here (and, via
  // the context, everywhere) immediately. The context itself only
  // listens for account-scope changes, so mirror the stored choice.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === islamicComfortStorageKey()) {
        setOptedIn(readIslamicComfortOptIn());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [setOptedIn]);

  return (
    <Card>
      <h3 className="mb-1 font-display text-lg text-mist-50">
        {tr('Islamic comfort content', 'ইসলামিক সান্ত্বনার বিষয়বস্তু')}
      </h3>
      <p className="mb-3 text-sm leading-relaxed text-mist-400">
        {tr(
          'Optional Qur’an verses, duas, and reflections, hidden unless you turn this on. A faith practice — not medical treatment. Kept only on this device.',
          'ঐচ্ছিক কুরআনের আয়াত, দোয়া ও ভাবনা — চালু না করলে লুকানো থাকে। এটি ধর্মীয় অনুশীলন, চিকিৎসা নয়। শুধু এই ডিভাইসেই রাখা হয়।',
        )}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-mist-100" id="islamic-comfort-label">
          {tr('Show Islamic comfort content', 'ইসলামিক সান্ত্বনার বিষয়বস্তু দেখান')}
        </span>
        <Switch
          checked={optedIn}
          onChange={setOptedIn}
          labelledBy="islamic-comfort-label"
        />
      </div>
      <p role="status" className="mt-2 text-xs leading-relaxed text-mist-400">
        {optedIn
          ? tr(
              'On — visible in the Faith corner and on your dashboard.',
              'চালু — বিশ্বাস ও উক্তি অংশে এবং ড্যাশবোর্ডে দেখা যাচ্ছে।',
            )
          : tr(
              'Off — hidden everywhere in the app.',
              'বন্ধ — অ্যাপের কোথাও দেখানো হয় না।',
            )}
      </p>
    </Card>
  );
}
