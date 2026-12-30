/**
 * F32 (#375) — privacy-preserving local insights. On-device counts only:
 * which calm tools were opened here and how they were marked.
 * No analytics, no admin/moderator visibility, no cohort data.
 * Sharing consent defaults off; nothing is sent either way today
 * (no feedback destination is configured — see lib/feedback).
 */
import { useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  clearFeedback,
  readFeedback,
  setSharingConsent,
  subscribeFeedback,
  summarizeFeedback,
  type FeedbackState,
  type FeedbackTool,
} from '../lib/feedback';
import { DATA_SCOPE_CHANGED_EVENT } from '../lib/dataStores';
import { Card, GhostButton, Switch } from './ui';

const TOOL_LABELS: Record<FeedbackTool, { en: string; bn: string }> = {
  breathing: { en: 'Breathing', bn: 'শ্বাস-প্রশ্বাস' },
  grounding: { en: 'Grounding', bn: 'গ্রাউন্ডিং' },
  games: { en: 'Calm games', bn: 'শান্ত খেলা' },
  'coping-card': { en: 'Coping card', bn: 'সামলে ওঠার কার্ড' },
};

export default function LocalInsights() {
  const { tr } = useLanguage();
  const [state, setState] = useState<FeedbackState>(() => readFeedback().state);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    const refresh = () => setState(readFeedback().state);
    refresh();
    const unsubscribe = subscribeFeedback(refresh);
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, refresh);
    return () => {
      unsubscribe();
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, refresh);
    };
  }, []);

  const rows = summarizeFeedback(state);
  const hasData = rows.length > 0 || state.entries.length > 0;

  return (
    <Card>
      <h3 className="mb-1 font-display text-lg text-mist-50">
        {tr(
          'Your private on-device insights',
          'আপনার ব্যক্তিগত ডিভাইস-ভিত্তিক তথ্য',
        )}
      </h3>
      <p className="mb-4 text-sm leading-relaxed text-mist-400">
        {tr(
          'Counts of the calm tools you opened on this device and your optional helpful marks. This stays on this device — admins and moderators cannot see it, and there is no tracking or analytics.',
          'এই ডিভাইসে আপনি যেসব শান্ত টুল খুলেছেন তার সংখ্যা এবং আপনার ঐচ্ছিক মতামত। এটি এই ডিভাইসেই থাকে — অ্যাডমিন বা মডারেটর এটি দেখতে পারেন না, এবং কোনো ট্র্যাকিং বা অ্যানালিটিক্স নেই।',
        )}
      </p>

      {rows.length === 0 ? (
        <p className="text-sm text-mist-500">
          {tr(
            'Nothing yet. When you use a calm tool, a private count will appear here.',
            'এখনো কিছু নেই। শান্ত টুল ব্যবহার করলে এখানে ব্যক্তিগত সংখ্যা দেখা যাবে।',
          )}
        </p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li
              key={row.tool}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-night-950/60 px-3.5 py-2.5 text-sm"
            >
              <span className="font-medium text-mist-100">
                {tr(TOOL_LABELS[row.tool].en, TOOL_LABELS[row.tool].bn)}
              </span>
              <span className="text-mist-400">
                {tr(
                  `Opened ${row.used} · Helpful ${row.helpful} · Not for me ${row.notForMe}`,
                  `খোলা হয়েছে ${row.used} · কাজে লেগেছে ${row.helpful} · আমার জন্য নয় ${row.notForMe}`,
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex items-start justify-between gap-3 border-t border-night-700/70 pt-4">
        <div>
          <p
            id="feedback-sharing-label"
            className="text-sm font-medium text-mist-100"
          >
            {tr(
              'Allow anonymous feedback sharing',
              'বেনামি মতামত শেয়ার করার অনুমতি দিন',
            )}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-mist-500">
            {tr(
              'Off by default. Even if you turn this on, nothing is sent today — no feedback destination is set up, so your marks stay on this device and are included only in your own data export.',
              'সাধারণত বন্ধ থাকে। চালু করলেও আজ কিছুই পাঠানো হয় না — মতামত পাঠানোর কোনো ঠিকানা সেট করা নেই, তাই আপনার মতামত এই ডিভাইসেই থাকে এবং শুধু আপনার নিজের ডেটা রপ্তানিতে থাকে।',
            )}
          </p>
        </div>
        <Switch
          checked={state.sharingConsent}
          labelledBy="feedback-sharing-label"
          onChange={(next) => {
            const updated = setSharingConsent(next);
            if (updated) setState(updated);
          }}
        />
      </div>

      {hasData && (
        <div className="mt-4">
          {confirmClear ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-mist-300">
                {tr(
                  'Delete these counts and marks from this device?',
                  'এই ডিভাইস থেকে এই সংখ্যা ও মতামত মুছে ফেলবেন?',
                )}
              </span>
              <GhostButton
                danger
                onClick={() => {
                  setState(clearFeedback());
                  setConfirmClear(false);
                }}
              >
                {tr('Delete', 'মুছে ফেলুন')}
              </GhostButton>
              <GhostButton onClick={() => setConfirmClear(false)}>
                {tr('Cancel', 'বাতিল')}
              </GhostButton>
            </div>
          ) : (
            <GhostButton danger onClick={() => setConfirmClear(true)}>
              {tr('Delete on-device insights', 'ডিভাইসের তথ্য মুছে ফেলুন')}
            </GhostButton>
          )}
        </div>
      )}
    </Card>
  );
}
