/**
 * Privacy Center (Blueprint F17) + consent toggles (F24).
 *
 * Plain-language data inventory + one switch per optional purpose.
 * Every change is written to the versioned consent ledger
 * (lib/consent); signed-in changes also mirror to
 * users/{uid}/consents/{id}. Withdrawing a purpose blocks future
 * processing in the paths that check it (cloud AI sends, location
 * lookup, reminder notifications, synced-settings/routine sync).
 * Panic Mode and the offline tools never check consent.
 */
import { useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  CONSENT_CHANGED_EVENT,
  CONSENT_PURPOSES,
  isConsentGranted,
  mergeConsentRecords,
  purposesNeedingReconsent,
  setConsent,
  type ConsentPurpose,
} from '../lib/consent';
import { Card, GhostButton, Switch } from './ui';

interface PurposeCopy {
  title: [string, string];
  body: [string, string];
}

const PURPOSE_COPY: Record<ConsentPurpose, PurposeCopy> = {
  'cloud-sync': {
    title: ['Cloud sync', 'ক্লাউড সিঙ্ক'],
    body: [
      'Signed-in settings, trusted contacts and medicine reminders sync to your own account (Firestore). Turning this off stops future sync of those; entries you save while signed in (journal, check-ins) still save to your account. Data already synced stays until you delete it below.',
      'সাইন-ইন করা সেটিংস, বিশ্বস্ত যোগাযোগ ও ওষুধের রিমাইন্ডার আপনার নিজের অ্যাকাউন্টে (Firestore) সিঙ্ক হয়। বন্ধ করলে সেগুলোর ভবিষ্যৎ সিঙ্ক থামবে; সাইন-ইন অবস্থায় সংরক্ষণ করা এন্ট্রি (জার্নাল, চেক-ইন) তবু আপনার অ্যাকাউন্টে সংরক্ষিত হবে। আগে সিঙ্ক হওয়া ডেটা নিচে মুছে না ফেলা পর্যন্ত থাকবে।',
    ],
  },
  'ai-sharing': {
    title: ['AI chat sharing', 'AI চ্যাট শেয়ারিং'],
    body: [
      'Messages you send in AI Chat go to the AI provider you chose (Keyless AI or OpenRouter) to generate a reply. Turning this off blocks those cloud sends; the Offline CBT Guide stays on this device and keeps working. The companion has its own separate AI consent.',
      'AI Chat-এ পাঠানো বার্তা উত্তর তৈরির জন্য আপনার বেছে নেওয়া AI প্রোভাইডারের (Keyless AI বা OpenRouter) কাছে যায়। বন্ধ করলে সেই ক্লাউড পাঠানো থামবে; Offline CBT Guide এই ডিভাইসেই থাকবে ও কাজ করবে। সঙ্গীর নিজস্ব আলাদা AI সম্মতি আছে।',
    ],
  },
  location: {
    title: ['Location', 'অবস্থান'],
    body: [
      'Your location is used only when you tap to find nearby hospitals or include it in a message, and is sent to the map/routing service for that request. No background tracking. Turning this off blocks location lookup; manual area search still works.',
      'আপনার অবস্থান শুধু কাছের হাসপাতাল খুঁজতে বা বার্তায় যোগ করতে ট্যাপ করলেই ব্যবহার হয়, এবং সেই অনুরোধের জন্য মানচিত্র/রুট সার্ভিসে পাঠানো হয়। পেছনে ট্র্যাকিং হয় না। বন্ধ করলে অবস্থান খোঁজা থামবে; নিজে এলাকা লিখে খোঁজা চলবে।',
    ],
  },
  reminders: {
    title: ['Reminders', 'রিমাইন্ডার'],
    body: [
      'Check-in and medicine reminders you set yourself, fired from this device. Turning this off stops reminder notifications; your schedules stay saved.',
      'আপনার নিজের সেট করা চেক-ইন ও ওষুধের রিমাইন্ডার, এই ডিভাইস থেকেই আসে। বন্ধ করলে রিমাইন্ডার নোটিফিকেশন থামবে; সময়সূচি সংরক্ষিত থাকবে।',
    ],
  },
  'share-links': {
    title: ['Share links', 'শেয়ার লিংক'],
    body: [
      'Off by default. No share link is ever created unless this is on and you explicitly create one. Nothing is public by default.',
      'সাধারণত বন্ধ থাকে। এটি চালু করে নিজে স্পষ্টভাবে তৈরি না করলে কোনো শেয়ার লিংক তৈরি হয় না। কিছুই সাধারণত সবার জন্য খোলা নয়।',
    ],
  },
};

export default function PrivacyCenter({
  uid,
  onExport,
  exportBusy,
}: {
  uid: string | null;
  onExport: () => void;
  exportBusy: boolean;
}) {
  const { tr } = useLanguage();
  const [, setVersion] = useState(0);

  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener(CONSENT_CHANGED_EVENT, bump);
    return () => window.removeEventListener(CONSENT_CHANGED_EVENT, bump);
  }, []);

  // Pull the account ledger so a withdrawal made on another device
  // gates processing here too. Best-effort: offline or unpublished
  // rules leave the local ledger authoritative.
  useEffect(() => {
    if (!uid) return;
    let active = true;
    void import('../lib/db')
      .then(({ listUserDocs }) => listUserDocs(uid, 'consents'))
      .then((rows) => {
        if (active) mergeConsentRecords(rows, uid);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [uid]);

  const needsReconsent = purposesNeedingReconsent(uid);

  const toggle = (purpose: ConsentPurpose, next: boolean) => {
    const record = setConsent(purpose, next, uid);
    if (uid) {
      // Mirror to the account ledger; local record already gates
      // processing, so a failed mirror (offline / rules not yet
      // published) never weakens the withdrawal.
      void import('../lib/db')
        .then(({ setUserDoc }) =>
          setUserDoc(uid, 'consents', record.id, { ...record }),
        )
        .catch(() => undefined);
    }
  };

  const inventory: Array<[string, string]> = uid
    ? [
        [
          'On this device: guest-scope data, offline guide, PIN lock, and encrypted caches of check-ins, contacts and medicine.',
          'এই ডিভাইসে: অতিথি-পরিসরের ডেটা, অফলাইন গাইড, PIN লক, এবং চেক-ইন, যোগাযোগ ও ওষুধের এনক্রিপ্ট করা ক্যাশ।',
        ],
        [
          'In your account (Firestore, only you can read it — admin/moderator cannot): journal, episodes, check-ins, mood/sleep logs, safety plan, trusted contacts, medicine reminders, chat messages, consent records.',
          'আপনার অ্যাকাউন্টে (Firestore, শুধু আপনি পড়তে পারেন — অ্যাডমিন/মডারেটর পারেন না): জার্নাল, এপিসোড, চেক-ইন, মেজাজ/ঘুমের লগ, নিরাপত্তা পরিকল্পনা, বিশ্বস্ত যোগাযোগ, ওষুধের রিমাইন্ডার, চ্যাট বার্তা, সম্মতির রেকর্ড।',
        ],
        [
          'OpenRouter key: on this device by default. Only if you turn on "Sync key across devices" is it also stored under your account; it is redacted from exports and never sent to keyless providers.',
          'OpenRouter কী: সাধারণত এই ডিভাইসেই থাকে। "সব ডিভাইসে কী সিঙ্ক করুন" চালু করলেই কেবল অ্যাকাউন্টেও সংরক্ষিত হয়; রপ্তানিতে এটি লুকানো থাকে এবং কী-ছাড়া প্রোভাইডারদের কাছে কখনো পাঠানো হয় না।',
        ],
        [
          'Sent outside only when you act: cloud AI messages to your chosen provider, location to map/routing when you ask, email/SMS only via the app you confirm. Analytics: off — no product analytics or ad tracking.',
          'শুধু আপনি কাজ করলেই বাইরে যায়: ক্লাউড AI বার্তা আপনার বেছে নেওয়া প্রোভাইডারের কাছে, অবস্থান চাইলে মানচিত্র/রুটে, ইমেইল/SMS শুধু আপনার নিশ্চিত করা অ্যাপ দিয়ে। অ্যানালিটিক্স: বন্ধ — কোনো প্রোডাক্ট অ্যানালিটিক্স বা বিজ্ঞাপন ট্র্যাকিং নেই।',
        ],
      ]
    : [
        [
          'Guest data saves on this device only (guest scope) — check-ins, contacts, safety plan, medicine and settings. Nothing is uploaded without an account.',
          'অতিথির ডেটা শুধু এই ডিভাইসেই সংরক্ষিত হয় (অতিথি-পরিসর) — চেক-ইন, যোগাযোগ, নিরাপত্তা পরিকল্পনা, ওষুধ ও সেটিংস। অ্যাকাউন্ট ছাড়া কিছুই আপলোড হয় না।',
        ],
        [
          'Sent outside only when you act: cloud AI messages to your chosen provider, location to map/routing when you ask. Analytics: off — no product analytics or ad tracking.',
          'শুধু আপনি কাজ করলেই বাইরে যায়: ক্লাউড AI বার্তা আপনার বেছে নেওয়া প্রোভাইডারের কাছে, অবস্থান চাইলে মানচিত্র/রুটে। অ্যানালিটিক্স: বন্ধ — কোনো প্রোডাক্ট অ্যানালিটিক্স বা বিজ্ঞাপন ট্র্যাকিং নেই।',
        ],
      ];

  return (
    <Card>
      <h3 className="mb-1 font-display text-lg text-mist-50">
        {tr('Privacy Center', 'গোপনীয়তা কেন্দ্র')}
      </h3>
      <p className="mb-3 text-xs leading-relaxed text-mist-400">
        {tr(
          'What is stored where, and your switches for optional sharing. Panic Mode and offline tools always work, whatever you choose here.',
          'কী কোথায় সংরক্ষিত হয়, আর ঐচ্ছিক শেয়ারিংয়ের জন্য আপনার সুইচ। এখানে যা-ই বেছে নিন, Panic Mode ও অফলাইন টুল সবসময় কাজ করবে।',
        )}
      </p>

      <ul className="mb-4 space-y-2">
        {inventory.map(([en, bn]) => (
          <li
            key={en}
            className="rounded-2xl border border-night-600/60 bg-night-950/50 px-3.5 py-2.5 text-xs leading-relaxed text-mist-300"
          >
            {tr(en, bn)}
          </li>
        ))}
      </ul>

      {needsReconsent.length > 0 && (
        <p
          role="status"
          className="mb-4 rounded-2xl border border-glow-400/40 bg-glow-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-mist-100"
        >
          {tr(
            'Our privacy choices were updated. Please review the switches below — optional features stay paused until you choose again.',
            'আমাদের গোপনীয়তার পছন্দ হালনাগাদ হয়েছে। নিচের সুইচগুলো দেখুন — আবার বেছে না নেওয়া পর্যন্ত ঐচ্ছিক সুবিধা থেমে থাকবে।',
          )}
        </p>
      )}

      <div className="space-y-3">
        {CONSENT_PURPOSES.map((purpose) => {
          const copy = PURPOSE_COPY[purpose];
          const guestCloudSync = purpose === 'cloud-sync' && !uid;
          const checked = guestCloudSync
            ? false
            : isConsentGranted(purpose, uid);
          return (
            <div
              key={purpose}
              className="flex items-start justify-between gap-3 rounded-2xl border border-night-600/50 p-3.5"
            >
              <div>
                <p className="text-sm font-medium text-mist-100">
                  {tr(copy.title[0], copy.title[1])}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-mist-400">
                  {guestCloudSync
                    ? tr(
                        'Guests have no account, so nothing syncs. Sign in only if you want your data on other devices.',
                        'অতিথির অ্যাকাউন্ট নেই, তাই কিছুই সিঙ্ক হয় না। অন্য ডিভাইসে ডেটা চাইলে তবেই সাইন ইন করুন।',
                      )
                    : tr(copy.body[0], copy.body[1])}
                </p>
              </div>
              <Switch
                checked={checked}
                disabled={guestCloudSync}
                onChange={(next) => toggle(purpose, next)}
                label={tr(copy.title[0], copy.title[1])}
              />
            </div>
          );
        })}
      </div>

      <p className="mt-4 text-xs leading-relaxed text-mist-400">
        {tr(
          'Honest limits: deleting here removes data from this app and your account, but copies you exported, screenshots, or messages already delivered to other people or providers cannot be recalled. Backups you keep are yours to delete.',
          'সৎ সীমা: এখানে মুছলে এই অ্যাপ ও আপনার অ্যাকাউন্ট থেকে ডেটা সরে যায়, কিন্তু আপনার রপ্তানি করা কপি, স্ক্রিনশট, বা অন্য মানুষ/প্রোভাইডারের কাছে পৌঁছে যাওয়া বার্তা ফেরানো যায় না। আপনার রাখা ব্যাকআপ মোছা আপনার দায়িত্ব।',
        )}
      </p>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <GhostButton onClick={onExport} disabled={exportBusy}>
          {exportBusy
            ? tr('Preparing export…', 'রপ্তানি তৈরি হচ্ছে…')
            : tr('Export my data (JSON)', 'আমার ডেটা রপ্তানি করুন (JSON)')}
        </GhostButton>
        <a
          href="#settings-data"
          className="inline-flex min-h-11 items-center justify-center rounded-2xl border border-night-600/70 px-4 text-sm font-medium text-mist-100 hover:border-rosesoft-300/50"
        >
          {tr('Delete my data…', 'আমার ডেটা মুছুন…')}
        </a>
      </div>
    </Card>
  );
}
