/**
 * Skippable 3-screen first-run onboarding (#202).
 *
 * Screen 1: what the app is (no medical claims) + immediate-danger
 *           999, always reachable — onboarding never blocks help.
 * Screen 2: language / theme / accent picks, applied immediately
 *           through the same providers Settings uses.
 * Screen 3: optional emergency contact (saved through the existing
 *           encrypted emergency-contacts store) + first coping tool.
 *
 * Skip is visible on every screen; Skip and Finish both land on the
 * Dashboard (App closes the overlay and goes home). Swipe or use
 * Back/Next; transitions are motion-safe only, so reduced-motion
 * users get instant screen changes. Every target is >= 44px.
 * Guest-friendly: no account is asked for anywhere here.
 */
import { useRef, useState } from 'react';
import { useLanguage, type Language } from '../i18n/LanguageContext';
import {
  ACCENTS,
  THEMES,
  useAppearance,
  type Accent,
  type Theme,
} from '../context/AppearanceContext';
import { useModalDialog } from '../hooks/useModalDialog';
import { addEmergencyContact } from '../lib/emergencyContacts';
import {
  ONBOARDING_COPING_TOOLS,
  writeOnboardingCopingTool,
  type OnboardingCopingTool,
} from '../lib/onboarding';

const THEME_LABELS: Record<Theme, [string, string]> = {
  day: ['Day', 'দিন'],
  sage: ['Sage', 'সেজ'],
  ocean: ['Ocean', 'সাগর'],
  harbor: ['Harbor', 'হারবার'],
  sand: ['Sand', 'বালি'],
  lavender: ['Lavender', 'ল্যাভেন্ডার'],
  rose: ['Rose', 'গোলাপি'],
  read: ['Read', 'পড়া'],
  night: ['Night', 'রাত'],
  moss: ['Moss', 'মস'],
  midnight: ['Midnight', 'মাঝরাত'],
  dusk: ['Dusk', 'সন্ধ্যা'],
};

const ACCENT_LABELS: Record<Accent, [string, string]> = {
  sage: ['Sage', 'সেজ'],
  teal: ['Teal', 'টিল'],
  ocean: ['Ocean', 'সাগর'],
  lavender: ['Lavender', 'ল্যাভেন্ডার'],
  clay: ['Clay', 'মাটি'],
};

const TOOL_LABELS: Record<OnboardingCopingTool, [string, string]> = {
  breathing: ['Slow breathing', 'ধীরে শ্বাস নেওয়া'],
  grounding: ['5-4-3-2-1 grounding', '৫-৪-৩-২-১ গ্রাউন্ডিং'],
  games: ['Calm games', 'শান্ত গেম'],
};

export default function Onboarding({
  onDone,
  onNeedHelpNow,
}: {
  /** Skip or Finish: App marks seen and lands on the Dashboard. */
  onDone: () => void;
  /** Immediate help: App marks seen and opens Calm space. */
  onNeedHelpNow: () => void;
}) {
  const { tr, languageChoice, setLanguage } = useLanguage();
  const { theme, setTheme, accent, setAccent } = useAppearance();
  const [step, setStep] = useState(0);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactSaved, setContactSaved] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [tool, setTool] = useState<OnboardingCopingTool | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const skipRef = useRef<HTMLButtonElement>(null);
  const touchX = useRef<number | null>(null);
  // Escape = Skip: never trap a new (possibly distressed) user.
  useModalDialog(dialogRef, onDone, skipRef);

  const saveContact = () => {
    const result = addEmergencyContact({
      name: contactName,
      phone: contactPhone,
    });
    if (result.ok) {
      setContactSaved(true);
      setContactError(null);
    } else {
      setContactSaved(false);
      setContactError(
        tr(
          'Please check the name and phone number, or finish without adding one.',
          'নাম ও ফোন নম্বরটি দেখে নিন, অথবা যোগ না করেই শেষ করুন।',
        ),
      );
    }
  };

  const finish = () => {
    // A filled-but-unsaved contact is saved on Finish when valid;
    // an invalid one never blocks finishing.
    if (!contactSaved && contactName.trim() && contactPhone.trim()) {
      addEmergencyContact({ name: contactName, phone: contactPhone });
    }
    if (tool) writeOnboardingCopingTool(tool);
    onDone();
  };

  const choiceClass = (selected: boolean) =>
    `min-h-11 rounded-full px-4 text-sm font-medium motion-safe:transition-colors ${
      selected
        ? 'border-2 border-glow-400 bg-glow-500/12 text-mist-50'
        : 'border border-night-600/70 bg-night-950/50 text-mist-100 hover:border-glow-400/40'
    }`;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={tr('Welcome — a short introduction', 'স্বাগতম — ছোট্ট পরিচিতি')}
      className="fixed inset-0 z-[65] overflow-y-auto bg-night-950/95 px-4 py-6 outline-none"
      onTouchStart={(event) => {
        touchX.current = event.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(event) => {
        const start = touchX.current;
        touchX.current = null;
        if (start === null) return;
        const end = event.changedTouches[0]?.clientX ?? start;
        if (start - end > 48 && step < 2) setStep(step + 1);
        if (end - start > 48 && step > 0) setStep(step - 1);
      }}
    >
      <div className="mx-auto flex min-h-full w-full max-w-xl flex-col">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-mist-400" aria-live="polite">
            {tr(`Step ${step + 1} of 3`, `ধাপ ${step + 1} / ৩`)}
          </p>
          <button
            ref={skipRef}
            type="button"
            onClick={onDone}
            className="min-h-11 rounded-full border border-night-600/70 px-5 text-sm font-semibold text-mist-100 hover:bg-night-850"
          >
            {tr('Skip', 'এড়িয়ে যান')}
          </button>
        </div>

        <div
          className="mt-4 flex gap-2"
          role="img"
          aria-label={tr(`Introduction step ${step + 1} of 3`, `পরিচিতির ধাপ ${step + 1} / ৩`)}
        >
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              aria-hidden="true"
              className={`h-2 flex-1 rounded-full ${
                index <= step ? 'bg-glow-400' : 'bg-night-700'
              }`}
            />
          ))}
        </div>

        {step === 0 && (
          <section className="mt-8">
            <h2 className="font-display text-3xl text-mist-50">
              {tr('A calm space, in your pocket', 'আপনার পকেটে একটি শান্ত জায়গা')}
            </h2>
            <p className="mt-4 leading-relaxed text-mist-100">
              {tr(
                'This app offers breathing and grounding exercises, gentle learning, and a place to note how you feel — in Bangla or English, with or without an account.',
                'এই অ্যাপে আছে শ্বাস ও গ্রাউন্ডিং অনুশীলন, সহজ শেখা, আর নিজের অনুভূতি লিখে রাখার জায়গা — বাংলা বা ইংরেজিতে, অ্যাকাউন্ট ছাড়াও।',
              )}
            </p>
            <p className="mt-3 leading-relaxed text-mist-300">
              {tr(
                'It does not diagnose or treat anything, and it is not an emergency service.',
                'এটি কোনো রোগ নির্ণয় বা চিকিৎসা করে না, এবং এটি জরুরি সেবা নয়।',
              )}
            </p>
            <div className="mt-6 rounded-3xl border border-night-600/70 bg-night-900/70 p-4">
              <p className="font-medium text-mist-50">
                {tr('In immediate danger?', 'তাৎক্ষণিক বিপদে আছেন?')}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href="tel:999"
                  className="inline-flex min-h-11 items-center rounded-full bg-glow-400 px-5 text-sm font-semibold text-on-accent hover:bg-glow-300"
                >
                  {tr('Call 999 (emergency)', '৯৯৯-এ কল করুন (জরুরি)')}
                </a>
                <button
                  type="button"
                  onClick={onNeedHelpNow}
                  className="min-h-11 rounded-full border border-glow-400/50 px-5 text-sm font-semibold text-glow-200 hover:bg-night-850"
                >
                  {tr('I need calm space now', 'আমার এখন শান্ত জায়গা দরকার')}
                </button>
              </div>
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="mt-8">
            <h2 className="font-display text-3xl text-mist-50">
              {tr('Make it yours', 'নিজের মতো করে নিন')}
            </h2>
            <p className="mt-3 text-mist-300">
              {tr(
                'Choices apply right away and can be changed later in Settings.',
                'পছন্দগুলো এখনই কাজ করবে, পরে সেটিংস থেকে বদলানো যাবে।',
              )}
            </p>

            <fieldset className="mt-6">
              <legend className="mb-2 text-sm font-medium text-mist-300">
                {tr('Language', 'ভাষা')}
              </legend>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['en', 'English'],
                    ['bn', 'বাংলা'],
                    ['bn-Latn', 'Roman Bangla'],
                  ] as [Language, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={languageChoice === value}
                    onClick={() => setLanguage(value)}
                    className={`${choiceClass(languageChoice === value)}${value === 'bn' ? ' font-bengali' : ''}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="mt-6">
              <legend className="mb-2 text-sm font-medium text-mist-300">
                {tr('Theme', 'থিম')}
              </legend>
              <div className="flex flex-wrap gap-2">
                {THEMES.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={theme === option}
                    onClick={() => setTheme(option)}
                    className={choiceClass(theme === option)}
                  >
                    {tr(THEME_LABELS[option][0], THEME_LABELS[option][1])}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="mt-6">
              <legend className="mb-2 text-sm font-medium text-mist-300">
                {tr('Accent colour', 'অ্যাকসেন্ট রঙ')}
              </legend>
              <div className="flex flex-wrap gap-2">
                {ACCENTS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={accent === option}
                    onClick={() => setAccent(option)}
                    className={choiceClass(accent === option)}
                  >
                    {tr(ACCENT_LABELS[option][0], ACCENT_LABELS[option][1])}
                  </button>
                ))}
              </div>
            </fieldset>
          </section>
        )}

        {step === 2 && (
          <section className="mt-8">
            <h2 className="font-display text-3xl text-mist-50">
              {tr('One person, one tool', 'একজন মানুষ, একটি উপায়')}
            </h2>
            <p className="mt-3 text-mist-300">
              {tr(
                'Both are optional. You can add or change them any time.',
                'দুটোই ঐচ্ছিক। যেকোনো সময় যোগ বা বদল করা যাবে।',
              )}
            </p>

            <div className="mt-6 space-y-3">
              <div>
                <label
                  htmlFor="onboarding-contact-name"
                  className="mb-1 block text-sm font-medium text-mist-300"
                >
                  {tr('Emergency contact name (optional)', 'জরুরি যোগাযোগের নাম (ঐচ্ছিক)')}
                </label>
                <input
                  id="onboarding-contact-name"
                  type="text"
                  autoComplete="name"
                  value={contactName}
                  onChange={(event) => {
                    setContactName(event.target.value);
                    setContactSaved(false);
                  }}
                  className="min-h-11 w-full rounded-2xl border border-night-600/70 bg-night-950/60 px-4 text-mist-50"
                />
              </div>
              <div>
                <label
                  htmlFor="onboarding-contact-phone"
                  className="mb-1 block text-sm font-medium text-mist-300"
                >
                  {tr('Phone number (optional)', 'ফোন নম্বর (ঐচ্ছিক)')}
                </label>
                <input
                  id="onboarding-contact-phone"
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  value={contactPhone}
                  onChange={(event) => {
                    setContactPhone(event.target.value);
                    setContactSaved(false);
                  }}
                  className="min-h-11 w-full rounded-2xl border border-night-600/70 bg-night-950/60 px-4 text-mist-50"
                />
              </div>
              {contactError && (
                <p role="alert" className="text-sm text-rose-300">
                  {contactError}
                </p>
              )}
              {contactSaved ? (
                <p role="status" className="text-sm text-glow-300">
                  {tr('Contact saved on this device.', 'যোগাযোগটি এই ডিভাইসে সংরক্ষিত হয়েছে।')}
                </p>
              ) : (
                <button
                  type="button"
                  onClick={saveContact}
                  disabled={!contactName.trim() || !contactPhone.trim()}
                  className="min-h-11 rounded-full border border-glow-400/50 px-5 text-sm font-semibold text-glow-200 hover:bg-night-850 disabled:opacity-50"
                >
                  {tr('Save contact', 'যোগাযোগ সংরক্ষণ করুন')}
                </button>
              )}
            </div>

            <fieldset className="mt-6">
              <legend className="mb-2 text-sm font-medium text-mist-300">
                {tr('First coping tool to try', 'প্রথমে কোন উপায়টি চেষ্টা করবেন')}
              </legend>
              <div className="flex flex-wrap gap-2">
                {ONBOARDING_COPING_TOOLS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={tool === option}
                    onClick={() => setTool(option)}
                    className={choiceClass(tool === option)}
                  >
                    {tr(TOOL_LABELS[option][0], TOOL_LABELS[option][1])}
                  </button>
                ))}
              </div>
            </fieldset>
          </section>
        )}

        <div className="mt-auto flex items-center justify-between gap-3 pt-10">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep(step - 1)}
              className="min-h-11 rounded-full border border-night-600/70 px-5 text-sm font-medium text-mist-100 hover:bg-night-850"
            >
              {tr('Back', 'পেছনে')}
            </button>
          ) : (
            <span />
          )}
          {step < 2 ? (
            <button
              type="button"
              onClick={() => setStep(step + 1)}
              className="min-h-11 rounded-full bg-glow-400 px-6 text-sm font-semibold text-on-accent hover:bg-glow-300"
            >
              {tr('Next', 'পরের ধাপ')}
            </button>
          ) : (
            <button
              type="button"
              onClick={finish}
              className="min-h-11 rounded-full bg-glow-400 px-6 text-sm font-semibold text-on-accent hover:bg-glow-300"
            >
              {tr('Finish — go to Dashboard', 'শেষ করুন — ড্যাশবোর্ডে যান')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
