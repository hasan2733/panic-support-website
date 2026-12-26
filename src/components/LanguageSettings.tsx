/**
 * Language setting (issue #78): English / বাংলা for the core UI.
 * Labels are bilingual so the card is findable in either language.
 */
import { useLanguage, type Language } from '../i18n/LanguageContext';
import { Card } from './ui';

const OPTIONS: { value: Language; label: string; hint: string }[] = [
  { value: 'en', label: 'English', hint: 'The whole app in English' },
  { value: 'bn', label: 'বাংলা', hint: 'পুরো অ্যাপ বাংলায়' },
];

export default function LanguageSettings() {
  const { language, setLanguage } = useLanguage();

  return (
    <Card>
      <h3 className="mb-1 font-display text-lg text-mist-50">
        Language · ভাষা
      </h3>
      <p className="mb-4 text-sm leading-relaxed text-mist-500">
        The whole app in English. Your own notes are never changed. · পুরো
        অ্যাপ বাংলায়। আপনার নিজের নোট কখনো বদলানো হয় না।
      </p>
      <div
        className="grid gap-2 sm:grid-cols-2"
        role="group"
        aria-label="Language · ভাষা"
      >
        {OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={language === option.value}
            onClick={() => setLanguage(option.value)}
            className={`min-h-12 rounded-2xl border px-4 py-3 text-left ${
              language === option.value
                ? 'border-glow-400 bg-glow-500/20 text-mist-50'
                : 'border-night-700 text-mist-300 hover:border-glow-400/40'
            }`}
          >
            <span className="block text-base font-semibold">{option.label}</span>
            <span className="mt-0.5 block text-xs text-mist-500">
              {option.hint}
            </span>
          </button>
        ))}
      </div>
    </Card>
  );
}
