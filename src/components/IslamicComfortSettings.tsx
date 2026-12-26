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
      <p className="mb-3 text-sm leading-relaxed text-mist-500">
        {tr(
          'Optional Qur’an verses, duas, and reflections for practicing Muslim users. This content is hidden unless you turn it on, stays separate from the general motivational notes, and is a faith practice — not medical treatment or a replacement for professional or emergency help. Your choice is kept only on this device and is never shared.',
          'অনুশীলনকারী মুসলিম ব্যবহারকারীদের জন্য ঐচ্ছিক কুরআনের আয়াত, দোয়া ও ভাবনা। এই বিষয়বস্তু চালু না করলে লুকানো থাকে, সাধারণ অনুপ্রেরণামূলক নোট থেকে আলাদা থাকে, এবং এটি একটি ধর্মীয় অনুশীলন — চিকিৎসা নয়, পেশাদার বা জরুরি সহায়তার বিকল্পও নয়। আপনার পছন্দ শুধু এই ডিভাইসেই রাখা হয় এবং কখনো শেয়ার করা হয় না।',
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
      <p role="status" className="mt-2 text-xs leading-relaxed text-mist-500">
        {optedIn
          ? tr(
              'On — Islamic reflections are visible in the Faith corner and on your dashboard.',
              'চালু — ইসলামিক ভাবনা বিশ্বাস ও উক্তি অংশে এবং আপনার ড্যাশবোর্ডে দেখা যাচ্ছে।',
            )
          : tr(
              'Off — no Islamic content is shown anywhere in the app.',
              'বন্ধ — অ্যাপের কোথাও ইসলামিক বিষয়বস্তু দেখানো হয় না।',
            )}
      </p>
    </Card>
  );
}
