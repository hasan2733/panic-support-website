/**
 * Phase 2 calm extras, shown under My calm plan:
 * - Offline pack status (the PWA shell + calm space are precached;
 *   this makes that visible and honest about what needs a network).
 * - Calm rehearsal: practise the plan while calm. Purely local —
 *   no alert, message, or network call ever happens here.
 * - Coping insights: the user's own helpful/not-for-me ratings.
 * - Printable support card: the communication card on paper.
 */
import { useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  CARD_MESSAGE_BN,
  CARD_MESSAGE_EN,
  SUGGESTED_PLAN,
  type CalmSetup,
} from '../lib/calmSetup';
import { escapeHtml } from '../lib/safetyPlan';
import {
  FEEDBACK_TOOLS,
  addToolFeedback,
  clearToolFeedback,
  copingInsights,
  readToolFeedback,
  type FeedbackRating,
  type FeedbackToolId,
  type ToolFeedbackEntry,
} from '../lib/toolFeedback';
import { Card, Chip, GhostButton, PrimaryButton, SectionTitle } from './ui';

function toolLabel(tool: FeedbackToolId, tr: (en: string, bn: string) => string): string {
  switch (tool) {
    case 'grounding':
      return tr('Grounding', 'গ্রাউন্ডিং');
    case 'breathing':
      return tr('Slow breathing', 'ধীর শ্বাস');
    case 'non-breathing':
      return tr('Without breathing focus', 'শ্বাসে মন না দিয়ে');
    case 'card':
      return tr('My card', 'আমার কার্ড');
    case 'plan':
      return tr('My plan', 'আমার প্ল্যান');
    case 'games':
      return tr('Calm games', 'শান্ত খেলা');
  }
}

function OfflinePackCard() {
  const { tr } = useLanguage();
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [cached, setCached] = useState<boolean | null>(null);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => setCached(Boolean(reg?.active)))
        .catch(() => setCached(false));
    } else {
      setCached(false);
    }
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  return (
    <Card>
      <SectionTitle
        sub={tr(
          'Your plan, card and calm space stay on this device and open without internet once the app has loaded here.',
          'আপনার প্ল্যান, কার্ড আর শান্ত জায়গা এই ডিভাইসেই থাকে — একবার লোড হলে ইন্টারনেট ছাড়াও খোলে।',
        )}
      >
        {tr('Offline pack', 'অফলাইন প্যাক')}
      </SectionTitle>
      <ul className="space-y-1.5 text-sm text-mist-100">
        <li>
          {online
            ? tr('You are online now.', 'আপনি এখন অনলাইনে আছেন।')
            : tr('You are offline now — your calm tools still work.', 'আপনি এখন অফলাইনে — শান্ত টুলগুলো তবু কাজ করবে।')}
        </li>
        <li>
          {cached === null
            ? tr('Checking the offline copy…', 'অফলাইন কপি যাচাই হচ্ছে…')
            : cached
              ? tr('Offline copy is ready on this device.', 'এই ডিভাইসে অফলাইন কপি তৈরি।')
              : tr(
                  'Offline copy is not ready yet. Open the app once while online.',
                  'অফলাইন কপি এখনো তৈরি নয়। অনলাইনে থাকা অবস্থায় একবার অ্যাপটি খুলুন।',
                )}
        </li>
        <li className="text-mist-400">
          {tr(
            'Hospital search, maps and AI chat need internet. Nothing is ever shown as sent while offline.',
            'হাসপাতাল খোঁজা, ম্যাপ আর AI চ্যাটে ইন্টারনেট লাগবে। অফলাইনে কিছুই পাঠানো হয়েছে বলে দেখানো হয় না।',
          )}
        </li>
      </ul>
    </Card>
  );
}

function RehearsalCard({ setup }: { setup: CalmSetup }) {
  const { tr } = useLanguage();
  const plan = setup.plan.length ? setup.plan : [...SUGGESTED_PLAN];
  const [step, setStep] = useState<number | null>(null);

  return (
    <Card>
      <SectionTitle
        sub={tr(
          'Walk through your plan while calm, so it feels familiar later. Practice sends nothing to anyone.',
          'শান্ত থাকা অবস্থায় প্ল্যানটি একবার দেখে নিন, পরে যেন চেনা লাগে। অনুশীলনে কারও কাছে কিছু পাঠানো হয় না।',
        )}
      >
        {tr('Practice my plan', 'আমার প্ল্যান অনুশীলন')}
      </SectionTitle>
      {step === null ? (
        <PrimaryButton className="w-auto" onClick={() => setStep(0)}>
          {tr('Start practice', 'অনুশীলন শুরু করুন')}
        </PrimaryButton>
      ) : (
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-glow-400">
            {tr('Practice — nothing is sent', 'অনুশীলন — কিছু পাঠানো হচ্ছে না')}
          </p>
          <p className="mt-2 text-sm text-mist-100">
            {tr(
              `Step ${step + 1} of ${plan.length}: ${plan[step]}`,
              `ধাপ ${step + 1} / ${plan.length}: ${plan[step]}`,
            )}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {step + 1 < plan.length ? (
              <PrimaryButton className="w-auto" onClick={() => setStep(step + 1)}>
                {tr('Next step', 'পরের ধাপ')}
              </PrimaryButton>
            ) : (
              <PrimaryButton className="w-auto" onClick={() => setStep(null)}>
                {tr('Finish practice', 'অনুশীলন শেষ করুন')}
              </PrimaryButton>
            )}
            <GhostButton className="w-auto" onClick={() => setStep(null)}>
              {tr('Stop', 'থামুন')}
            </GhostButton>
          </div>
        </div>
      )}
    </Card>
  );
}

function InsightsCard() {
  const { tr } = useLanguage();
  const [entries, setEntries] = useState<ToolFeedbackEntry[]>(() => readToolFeedback());
  const [tool, setTool] = useState<FeedbackToolId>('grounding');
  const insights = copingInsights(entries);

  const rate = (rating: FeedbackRating) => setEntries(addToolFeedback(tool, rating));

  return (
    <Card>
      <SectionTitle
        sub={tr(
          'Your own ratings, only for you. Not a medical score.',
          'আপনার নিজের রেটিং, শুধু আপনার জন্য। কোনো চিকিৎসা স্কোর নয়।',
        )}
      >
        {tr('What helps me', 'যা আমাকে সাহায্য করে')}
      </SectionTitle>
      <div className="flex flex-wrap gap-2" role="group" aria-label={tr('Choose a tool', 'একটি টুল বেছে নিন')}>
        {FEEDBACK_TOOLS.map((id) => (
          <Chip key={id} active={tool === id} onClick={() => setTool(id)}>
            {toolLabel(id, tr)}
          </Chip>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <GhostButton className="w-auto" onClick={() => rate('helpful')}>{tr('Helpful', 'সাহায্য করেছে')}</GhostButton>
        <GhostButton className="w-auto" onClick={() => rate('neutral')}>{tr('Not sure', 'নিশ্চিত নই')}</GhostButton>
        <GhostButton className="w-auto" onClick={() => rate('not-helpful')}>{tr('Not for me', 'আমার জন্য নয়')}</GhostButton>
      </div>
      {insights.length > 0 ? (
        <ul className="mt-4 space-y-1.5 text-sm text-mist-100">
          {insights.map((row) => (
            <li key={row.tool}>
              {tr(
                `You found ${toolLabel(row.tool, tr)} helpful ${row.helpful} of ${row.total} times.`,
                `${toolLabel(row.tool, tr)} আপনাকে ${row.total} বারের মধ্যে ${row.helpful} বার সাহায্য করেছে।`,
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-mist-400">
          {tr(
            'Rate a few tools and your pattern will show here.',
            'কয়েকটি টুলে রেটিং দিন, আপনার ধরন এখানে দেখা যাবে।',
          )}
        </p>
      )}
      {entries.length > 0 && (
        <button
          type="button"
          onClick={() => {
            clearToolFeedback();
            setEntries([]);
          }}
          className="mt-3 min-h-11 text-sm font-medium text-mist-400 underline-offset-4 hover:underline"
        >
          {tr('Clear my ratings', 'আমার রেটিং মুছে ফেলুন')}
        </button>
      )}
    </Card>
  );
}

function PrintableCard({ setup }: { setup: CalmSetup }) {
  const { tr, language } = useLanguage();
  const message =
    setup.cardMessage.trim() || (language === 'bn' ? CARD_MESSAGE_BN : CARD_MESSAGE_EN);

  const print = () => {
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.write(
      `<!doctype html><html lang="${language}"><head><meta charset="utf-8">` +
        `<title>${escapeHtml(tr('My support card', 'আমার সাপোর্ট কার্ড'))}</title></head>` +
        `<body style="font-family:sans-serif;padding:2rem;color:#111">` +
        `<div style="border:2px solid #111;border-radius:16px;padding:1.5rem;max-width:480px">` +
        `<p style="font-size:1.4rem;line-height:1.6;margin:0">${escapeHtml(message)}</p>` +
        `<p style="margin-top:1rem;color:#444">999 · ${escapeHtml(
          tr('In an emergency, call 999.', 'জরুরি অবস্থায় ৯৯৯-এ কল করুন।'),
        )}</p></div>` +
        `<script>window.onload=function(){window.print()}</script></body></html>`,
    );
    win.document.close();
  };

  return (
    <Card>
      <SectionTitle
        sub={tr(
          'Your card on paper, for your wallet or phone case. Only the words above are printed.',
          'কাগজে আপনার কার্ড, মানিব্যাগ বা ফোনের কভারের জন্য। শুধু উপরের কথাগুলোই ছাপা হবে।',
        )}
      >
        {tr('Printable card', 'ছাপানো কার্ড')}
      </SectionTitle>
      <PrimaryButton className="w-auto" onClick={print}>{tr('Print my card', 'আমার কার্ড ছাপুন')}</PrimaryButton>
    </Card>
  );
}

export default function CalmExtras({ setup }: { setup: CalmSetup }) {
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <OfflinePackCard />
      <RehearsalCard setup={setup} />
      <InsightsCard />
      <PrintableCard setup={setup} />
    </div>
  );
}
