/**
 * F25 — Honest "temporarily unavailable" screen shown when a feature
 * flag kill switch is off. Always keeps 999 + Kaan Pete Roi visible
 * and points to offline alternatives; never fakes a working feature.
 */
import { useLanguage } from '../i18n/LanguageContext';
import { Card, PrimaryButton } from './ui';

export default function FeatureUnavailable({
  titleEn,
  titleBn,
  alternativeEn,
  alternativeBn,
  onPanic,
}: {
  titleEn: string;
  titleBn: string;
  alternativeEn: string;
  alternativeBn: string;
  onPanic?: () => void;
}) {
  const { tr } = useLanguage();
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6">
      <Card>
        <h2 className="text-lg font-semibold text-mist-100">
          {tr(titleEn, titleBn)}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-mist-300">
          {tr(
            'This part is temporarily unavailable. Nothing you saved is lost, and the offline tools still work without internet.',
            'এই অংশটি সাময়িকভাবে পাওয়া যাচ্ছে না। আপনার সংরক্ষিত কিছুই হারায়নি, এবং ইন্টারনেট ছাড়াই অফলাইন টুলগুলো কাজ করবে।',
          )}
        </p>
        <p className="mt-2 text-sm leading-relaxed text-mist-300">
          {tr(alternativeEn, alternativeBn)}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a
            href="tel:999"
            className="inline-flex min-h-11 items-center rounded-full bg-red-500/90 px-5 py-2 text-sm font-semibold text-white"
          >
            {tr('Call 999', '999 নম্বরে কল করুন')}
          </a>
          <a
            href="tel:09612119911"
            className="inline-flex min-h-11 items-center rounded-full border border-glow-400/40 px-5 py-2 text-sm font-semibold text-glow-300"
          >
            {tr(
              'Kaan Pete Roi 09612-119911 (daily 3pm–3am)',
              'কান পেতে রই 09612-119911 (প্রতিদিন বিকেল ৩টা–রাত ৩টা)',
            )}
          </a>
          {onPanic && (
            <PrimaryButton onClick={onPanic}>
              {tr('Open Panic Mode', 'প্যানিক মোড খুলুন')}
            </PrimaryButton>
          )}
        </div>
      </Card>
    </div>
  );
}
