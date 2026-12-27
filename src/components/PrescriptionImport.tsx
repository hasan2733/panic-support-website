/**
 * Prescription photo assist: consent → photo → own-key AI transcription
 * → mandatory confirm/edit → save. The photo is never stored; drafts
 * save only when the user taps Save on each item. Manual add stays
 * primary and always available (see RoutineReminders).
 */
import { useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  extractPrescription,
  preparePrescriptionImage,
  type PrescriptionDraft,
} from '../lib/prescriptionExtract';
import { upsertRoutineItem } from '../lib/routine';
import { Card, Field, GhostButton, PrimaryButton, SectionTitle } from './ui';

type Phase = 'idle' | 'consent' | 'working' | 'confirm';

export default function PrescriptionImport({ onSaved }: { onSaved: () => void }) {
  const { tr } = useLanguage();
  const [phase, setPhase] = useState<Phase>('idle');
  const [drafts, setDrafts] = useState<PrescriptionDraft[]>([]);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setPhase('idle');
    setDrafts([]);
    setError('');
    if (fileRef.current) fileRef.current.value = '';
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setPhase('working');
    setError('');
    const image = await preparePrescriptionImage(file);
    if (!image) {
      setError(tr('That file could not be read as a photo. Add the reminder by hand instead.', 'ওই ফাইলটি ছবি হিসেবে পড়া যায়নি। রিমাইন্ডারটি হাতে যোগ করুন।'));
      setPhase('consent');
      return;
    }
    const result = await extractPrescription(image);
    // Image reference dropped here; it was never written to storage.
    if (!result.ok) {
      setError(
        result.reason === 'no-key'
          ? tr('Add your own AI key in Settings first, or add the reminder by hand.', 'আগে সেটিংসে নিজের AI কী যোগ করুন, অথবা রিমাইন্ডারটি হাতে যোগ করুন।')
          : result.reason === 'empty'
            ? tr('No medicine lines could be read. Check the photo, or add by hand.', 'কোনো ওষুধের লাইন পড়া যায়নি। ছবিটি দেখুন, অথবা হাতে যোগ করুন।')
            : tr('The AI provider could not read it just now. Nothing was saved — add by hand or try again.', 'AI প্রদানকারী এখন পড়তে পারেনি। কিছু সংরক্ষণ হয়নি — হাতে যোগ করুন বা আবার চেষ্টা করুন।'),
      );
      setPhase('consent');
      return;
    }
    setDrafts(result.drafts);
    setPhase('confirm');
  };

  const saveDraft = (index: number) => {
    const draft = drafts[index];
    const saved = upsertRoutineItem({
      name: draft.name,
      type: 'medicine',
      times: draft.times,
      food: draft.food,
      days: draft.days,
      note: draft.note || undefined,
      enabled: true,
    });
    if (!saved) {
      setError(tr('Check the name and times on that line, then save again.', 'ওই লাইনের নাম ও সময় দেখে আবার সংরক্ষণ করুন।'));
      return;
    }
    setError('');
    const rest = drafts.filter((_, i) => i !== index);
    setDrafts(rest);
    onSaved();
    if (rest.length === 0) reset();
  };

  if (phase === 'idle') {
    return (
      <div className="mb-6">
        <GhostButton className="w-auto" onClick={() => setPhase('consent')}>
          {tr('Add from prescription photo', 'প্রেসক্রিপশনের ছবি থেকে যোগ করুন')}
        </GhostButton>
      </div>
    );
  }

  return (
    <Card className="mb-6">
      <SectionTitle>{tr('Prescription photo', 'প্রেসক্রিপশনের ছবি')}</SectionTitle>
      {error && (
        <p role="alert" className="mb-3 text-sm text-rosesoft-300">{error}</p>
      )}
      {phase === 'consent' && (
        <div>
          <p className="text-sm leading-relaxed text-mist-100">
            {tr(
              'The photo will be sent to the AI provider from your own key in Settings, only to copy the medicine names and times. It is not saved in the app. AI can misread handwriting — check every line before saving.',
              'ছবিটি সেটিংসে দেওয়া আপনার নিজের কী-র AI প্রদানকারীর কাছে পাঠানো হবে, শুধু ওষুধের নাম ও সময় কপি করতে। এটি অ্যাপে সংরক্ষণ হয় না। AI হাতের লেখা ভুল পড়তে পারে — সংরক্ষণের আগে প্রতিটি লাইন দেখে নিন।',
            )}
          </p>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label={tr('Choose prescription photo', 'প্রেসক্রিপশনের ছবি বেছে নিন')}
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <div className="mt-4 flex flex-wrap gap-2">
            <PrimaryButton className="w-auto" onClick={() => fileRef.current?.click()}>
              {tr('Choose photo', 'ছবি বেছে নিন')}
            </PrimaryButton>
            <GhostButton className="w-auto" onClick={reset}>
              {tr('Cancel', 'বাতিল')}
            </GhostButton>
          </div>
        </div>
      )}
      {phase === 'working' && (
        <p role="status" className="text-sm text-mist-300">
          {tr('Reading the photo…', 'ছবিটি পড়া হচ্ছে…')}
        </p>
      )}
      {phase === 'confirm' && (
        <div>
          <p className="mb-4 text-sm leading-relaxed text-mist-100">
            {tr(
              'This only copies your prescription into reminders. Follow your doctor’s instructions; if anything looks wrong, don’t save it.',
              'এটি শুধু আপনার প্রেসক্রিপশন রিমাইন্ডারে কপি করে। ডাক্তারের নির্দেশ মেনে চলুন; কিছু ভুল মনে হলে সংরক্ষণ করবেন না।',
            )}
          </p>
          <ul className="space-y-4">
            {drafts.map((draft, index) => {
              const check =
                draft.confidence < 0.7 || draft.uncertainFields.length > 0;
              return (
                <li key={index} className="rounded-2xl border border-night-700/70 p-4">
                  {check && (
                    <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-rosesoft-300">
                      {tr('Check this line', 'এই লাইনটি যাচাই করুন')}
                    </p>
                  )}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={tr('Name', 'নাম')}>
                      <input
                        value={draft.name}
                        onChange={(e) =>
                          setDrafts(drafts.map((d, i) => (i === index ? { ...d, name: e.target.value } : d)))
                        }
                      />
                    </Field>
                    <Field label={tr('Times (HH:MM, comma separated)', 'সময় (HH:MM, কমা দিয়ে আলাদা)')}>
                      <input
                        value={draft.times.join(', ')}
                        onChange={(e) =>
                          setDrafts(
                            drafts.map((d, i) =>
                              i === index
                                ? { ...d, times: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) }
                                : d,
                            ),
                          )
                        }
                      />
                    </Field>
                    <Field label={tr('Note (as written)', 'নোট (যেভাবে লেখা)')}>
                      <input
                        value={draft.note}
                        onChange={(e) =>
                          setDrafts(drafts.map((d, i) => (i === index ? { ...d, note: e.target.value } : d)))
                        }
                      />
                    </Field>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <PrimaryButton className="w-auto" onClick={() => saveDraft(index)}>
                      {tr('Save this one', 'এটি সংরক্ষণ করুন')}
                    </PrimaryButton>
                    <GhostButton
                      className="w-auto"
                      onClick={() => {
                        const rest = drafts.filter((_, i) => i !== index);
                        setDrafts(rest);
                        if (rest.length === 0) reset();
                      }}
                    >
                      {tr('Discard', 'বাদ দিন')}
                    </GhostButton>
                  </div>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            onClick={reset}
            className="mt-4 min-h-11 text-sm font-medium text-mist-400 underline-offset-4 hover:underline"
          >
            {tr('Discard all', 'সব বাদ দিন')}
          </button>
        </div>
      )}
    </Card>
  );
}
