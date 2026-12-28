/**
 * Data-saver crisis mode UI (#388): Settings opt-in card and the
 * slow-connection suggestion banner. The mode itself is the
 * standalone text-first page at /crisis.html; see lib/dataSaver.ts.
 * Both surfaces work for guests and signed-in users (device-local
 * preference, nothing synced or exported).
 */
import { useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  CRISIS_PAGE_PATH,
  currentConnection,
  readDataSaverPreference,
  shouldSuggestDataSaver,
  writeDataSaverPreference,
} from '../lib/dataSaver';
import { Card, Switch } from './ui';

export function DataSaverSettings() {
  const { tr } = useLanguage();
  const [on, setOn] = useState(() => readDataSaverPreference().on);

  const toggle = (next: boolean) => {
    writeDataSaverPreference({ on: next });
    setOn(next);
  };

  return (
    <Card>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="mb-1 font-display text-lg text-mist-50">
            {tr('Data-saver crisis mode', 'ডেটা-সেভার সংকট মোড')}
          </h3>
          <p className="text-sm leading-relaxed text-mist-400">
            {tr(
              'A text-only crisis page — 999 first, helplines, breathing and grounding as plain text, with no images, audio, AI or maps. It loads fast on a slow connection and works offline after the first visit. While this is on, the panic/help buttons open that page instead of the full Calm space. The choice is remembered on this device, for guests and signed-in users alike.',
              'শুধু লেখার সংকট পেজ — প্রথমে 999, হেল্পলাইন, শ্বাস ও গ্রাউন্ডিং সাধারণ লেখায়, কোনো ছবি, অডিও, AI বা মানচিত্র ছাড়া। ধীর সংযোগেও দ্রুত খোলে এবং একবার খোলার পর অফলাইনেও কাজ করে। এটি চালু থাকলে প্যানিক/সাহায্যের বোতাম পুরো শান্ত জায়গার বদলে ওই পেজ খুলবে। পছন্দটি এই ডিভাইসে মনে রাখা হয়, অতিথি ও সাইন-ইন করা উভয়ের জন্যই।',
            )}
          </p>
        </div>
        <Switch
          checked={on}
          onChange={toggle}
          label={tr('Data-saver crisis mode', 'ডেটা-সেভার সংকট মোড')}
        />
      </div>
      <a
        href={CRISIS_PAGE_PATH}
        className="mt-3 inline-flex min-h-11 items-center rounded-full border border-glow-400/40 px-4 text-sm font-semibold text-glow-300 hover:bg-glow-500/10"
      >
        {tr('Open the text-only crisis page', 'শুধু লেখার সংকট পেজ খুলুন')}
      </a>
    </Card>
  );
}

export function DataSaverSuggestion() {
  const { tr } = useLanguage();
  const [visible, setVisible] = useState(() =>
    shouldSuggestDataSaver(readDataSaverPreference(), currentConnection()),
  );

  if (!visible) return null;

  return (
    <div
      role="status"
      className="mx-4 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-glow-400/30 bg-night-900/80 px-4 py-2 text-sm leading-relaxed text-mist-300 sm:mx-6 lg:mx-8"
    >
      <p className="min-w-0 flex-1 basis-full sm:basis-56">
        {tr(
          'Your connection looks slow. The text-only crisis page (999, helplines, breathing) loads with almost no data.',
          'আপনার সংযোগ ধীর মনে হচ্ছে। শুধু লেখার সংকট পেজ (999, হেল্পলাইন, শ্বাস) প্রায় কোনো ডেটা ছাড়াই খোলে।',
        )}
      </p>
      <a
        href={CRISIS_PAGE_PATH}
        onClick={() => writeDataSaverPreference({ on: true })}
        className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-glow-400 px-4 font-semibold text-on-accent hover:bg-glow-300"
      >
        {tr('Use data-saver mode', 'ডেটা-সেভার মোড ব্যবহার করুন')}
      </a>
      <button
        type="button"
        aria-label={tr('Dismiss data-saver suggestion', 'ডেটা-সেভার পরামর্শ বন্ধ করুন')}
        onClick={() => {
          writeDataSaverPreference({ suggestionDismissed: true });
          setVisible(false);
        }}
        className="min-h-11 min-w-11 shrink-0 px-2 text-mist-500 hover:text-mist-100"
      >
        ×
      </button>
    </div>
  );
}
