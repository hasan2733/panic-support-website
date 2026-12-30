/**
 * Accessibility preference profiles (blueprint F12, #375) — the ONE
 * Settings entry for display accessibility.
 *
 * Presets and custom switches write into the calm-plan sensory
 * profile (encrypted calmSetup store), the same switches the calm
 * plan screen edits — one profile, no competing settings. Text size
 * pairs with the existing appearance control. Device-local and
 * account-scoped like the rest of calmSetup; nothing is synced or
 * sent anywhere. A profile is a display preference, never a
 * diagnosis, and no profile disables an essential function.
 */
import { useAppearance } from '../context/AppearanceContext';
import { useCalmSetup } from '../hooks/useCalmSetup';
import { useLanguage } from '../i18n/LanguageContext';
import {
  A11Y_PRESETS,
  A11Y_PROFILES,
  applyA11yPreset,
  matchingA11yProfile,
  type A11yProfileId,
  type A11ySwitchKey,
} from '../lib/accessibility';
import { Card } from './ui';
import { IconCheck } from './icons';

const PROFILE_LABELS: Record<
  Exclude<A11yProfileId, 'custom'>,
  { en: string; bn: string; hintEn: string; hintBn: string }
> = {
  standard: {
    en: 'Standard',
    bn: 'সাধারণ',
    hintEn: 'The usual look and motion.',
    hintBn: 'স্বাভাবিক রূপ ও নড়াচড়া।',
  },
  'low-stimulation': {
    en: 'Low stimulation',
    bn: 'কম উদ্দীপনা',
    hintEn: 'No decorative motion, calmer spacing, larger text.',
    hintBn: 'সাজানো নড়াচড়া নেই, শান্ত ফাঁক, বড় লেখা।',
  },
  'large-text': {
    en: 'Large text',
    bn: 'বড় লেখা',
    hintEn: 'Extra-large text everywhere.',
    hintBn: 'সব জায়গায় অতিরিক্ত বড় লেখা।',
  },
  'high-contrast': {
    en: 'High contrast',
    bn: 'উচ্চ কনট্রাস্ট',
    hintEn: 'Stronger text and borders, larger text.',
    hintBn: 'জোরালো লেখা ও সীমানা, বড় লেখা।',
  },
  'screen-reader': {
    en: 'Screen-reader friendly',
    bn: 'স্ক্রিন-রিডার বান্ধব',
    hintEn: 'Clear focus ring, underlined links, bigger tap targets.',
    hintBn: 'স্পষ্ট ফোকাস রিং, আন্ডারলাইন লিংক, বড় ট্যাপের জায়গা।',
  },
};

const SWITCH_LABELS: { key: A11ySwitchKey; en: string; bn: string }[] = [
  { key: 'reduceMotion', en: 'Reduce motion', bn: 'নড়াচড়া কমান' },
  {
    key: 'largeText',
    en: 'Larger text in Panic Mode',
    bn: 'প্যানিক মোডে বড় লেখা',
  },
  { key: 'highContrast', en: 'High contrast', bn: 'উচ্চ কনট্রাস্ট' },
  {
    key: 'lowDensity',
    en: 'Calmer, less dense layout',
    bn: 'শান্ত, কম ঘন লেআউট',
  },
  {
    key: 'srFriendly',
    en: 'Screen-reader friendly focus & targets',
    bn: 'স্ক্রিন-রিডার বান্ধব ফোকাস ও ট্যাপের জায়গা',
  },
];

export default function AccessibilitySettings() {
  const [setup, updateSetup, pending] = useCalmSetup();
  const { setFontSize } = useAppearance();
  const { tr } = useLanguage();
  const profile = matchingA11yProfile(setup.sensory);

  const chooseProfile = (id: Exclude<A11yProfileId, 'custom'>) => {
    if (pending) return;
    if (
      updateSetup({
        ...setup,
        sensory: applyA11yPreset(setup.sensory, id),
        a11yProfile: id,
      })
    ) {
      setFontSize(A11Y_PRESETS[id].fontSize);
    }
  };

  const toggleSwitch = (key: A11ySwitchKey, value: boolean) => {
    if (pending) return;
    const sensory = { ...setup.sensory, [key]: value };
    updateSetup({
      ...setup,
      sensory,
      a11yProfile: matchingA11yProfile(sensory),
    });
  };

  return (
    <Card>
      <h3 className="mb-1 font-display text-lg text-mist-50">
        {tr('Accessibility profile', 'অ্যাক্সেসিবিলিটি প্রোফাইল')}
      </h3>
      <p className="mb-4 text-sm leading-relaxed text-mist-400">
        {tr(
          'A display preference only — not a diagnosis. Every profile keeps all features, including 999 and Panic Mode, fully available. This is the same profile as your calm plan sensory choices, kept on this device.',
          'এটি শুধু দেখার পছন্দ — কোনো রোগ নির্ণয় নয়। প্রতিটি প্রোফাইলে 999 ও প্যানিক মোডসহ সব সুবিধা পুরোপুরি চালু থাকে। এটি আপনার শান্ত পরিকল্পনার সংবেদনশীল পছন্দের একই প্রোফাইল, এই ডিভাইসেই থাকে।',
        )}
      </p>
      <fieldset className="mb-5" disabled={pending}>
        <legend className="mb-2 text-sm font-medium text-mist-300">
          {tr('Profile', 'প্রোফাইল')}
          {profile === 'custom' && ` — ${tr('Custom mix', 'নিজের মিশ্রণ')}`}
        </legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {A11Y_PROFILES.map((id) => {
            const label = PROFILE_LABELS[id];
            const selected = profile === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => chooseProfile(id)}
                aria-pressed={selected}
                className={`flex min-h-14 items-start gap-3 rounded-2xl p-3 text-left transition-colors ${
                  selected
                    ? 'border-2 border-glow-400 bg-glow-500/12'
                    : 'border border-night-600/70 bg-night-950/50 hover:border-glow-400/40 hover:bg-night-900/70'
                }`}
              >
                <span className="flex-1">
                  <span className="block text-sm font-semibold text-mist-50">
                    {tr(label.en, label.bn)}
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-mist-400">
                    {tr(label.hintEn, label.hintBn)}
                  </span>
                </span>
                {selected && (
                  <IconCheck className="mt-0.5 h-4 w-4 shrink-0 text-glow-300" />
                )}
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="mb-2" disabled={pending}>
        <legend className="mb-2 text-sm font-medium text-mist-300">
          {tr('Custom mix', 'নিজের মিশ্রণ')}
        </legend>
        <div className="space-y-1">
          {SWITCH_LABELS.map(({ key, en, bn }) => (
            <label
              key={key}
              className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-sm text-mist-100 hover:bg-night-900/60"
            >
              <span>{tr(en, bn)}</span>
              <input
                type="checkbox"
                checked={setup.sensory[key]}
                onChange={(e) => toggleSwitch(key, e.target.checked)}
                className="h-5 w-5 shrink-0 accent-glow-400"
              />
            </label>
          ))}
        </div>
      </fieldset>
    </Card>
  );
}
