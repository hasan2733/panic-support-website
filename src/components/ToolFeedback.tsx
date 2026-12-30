/**
 * F34 (#375) — optional "Was this helpful?" prompt after a calm tool.
 * Local only: the mark is stored on this device (see lib/feedback),
 * never sent anywhere, never blocks the tool, no streaks or scores.
 * Skip simply dismisses it for this visit.
 */
import { useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { addFeedback, type FeedbackTool } from '../lib/feedback';

export default function ToolFeedback({ tool }: { tool: FeedbackTool }) {
  const { tr } = useLanguage();
  const [done, setDone] = useState<'answered' | 'skipped' | null>(null);

  if (done === 'skipped') return null;
  if (done === 'answered') {
    return (
      <p role="status" className="mt-4 text-center text-sm text-mist-400">
        {tr(
          'Thanks — saved on this device only.',
          'ধন্যবাদ — শুধু এই ডিভাইসেই সংরক্ষিত হয়েছে।',
        )}
      </p>
    );
  }

  const answer = (rating: 'helpful' | 'not-for-me') => {
    addFeedback(tool, rating);
    setDone('answered');
  };

  return (
    <div className="mt-4 rounded-3xl border border-night-700/60 px-4 py-3.5 text-center">
      <p className="text-sm font-medium text-mist-100">
        {tr('Was this helpful?', 'এটি কি কাজে লেগেছে?')}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-mist-500">
        {tr(
          'Optional. Your answer stays on this device — it is not sent anywhere.',
          'ঐচ্ছিক। আপনার উত্তর এই ডিভাইসেই থাকে — কোথাও পাঠানো হয় না।',
        )}
      </p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={() => answer('helpful')}
          className="min-h-11 rounded-full border border-glow-400/50 bg-glow-500/15 px-4 text-sm font-semibold text-glow-300"
        >
          {tr('Helpful', 'কাজে লেগেছে')}
        </button>
        <button
          type="button"
          onClick={() => answer('not-for-me')}
          className="min-h-11 rounded-full border border-night-700/70 px-4 text-sm font-semibold text-mist-100"
        >
          {tr('Not for me', 'আমার জন্য নয়')}
        </button>
        <button
          type="button"
          onClick={() => setDone('skipped')}
          className="min-h-11 rounded-full px-4 text-sm font-medium text-mist-500"
        >
          {tr('Skip', 'এড়িয়ে যান')}
        </button>
      </div>
    </div>
  );
}
