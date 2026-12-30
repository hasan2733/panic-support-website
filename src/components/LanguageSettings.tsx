/**
 * Language setting (issue #78, Roman Bangla #487): English / বাংলা /
 * Roman Bangla for the core UI. Labels are the native name of each
 * option in all three modes so the card is findable in any language.
 */
import { useLanguage, type LanguageChoice } from '../i18n/LanguageContext';
import { Card } from './ui';

const OPTIONS: { value: LanguageChoice; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'bn', label: 'বাংলা' },
  { value: 'bn-Latn', label: 'Roman Bangla' },
];

export default function LanguageSettings() {
  const { languageChoice, setLanguage, tr } = useLanguage();

  return (
    <Card>
      <h3 className="mb-1 font-display text-lg text-mist-50">
        {tr('Language · ভাষা', 'ভাষা')}
      </h3>
      <p className="mb-1 text-sm font-semibold text-mist-300">
        English /{' '}
        <span lang="bn" className="font-bengali">
          বাংলা
        </span>{' '}
        / Roman Bangla
      </p>
      <p className="mb-4 text-sm leading-relaxed text-mist-400">
        {tr(
          'Your own notes are never changed. · Switch any time.',
          'আপনার নিজের নোট কখনো বদলানো হয় না। · যখন খুশি বদলাতে পারবেন।',
        )}
      </p>
      <div
        className="grid gap-2 sm:grid-cols-3"
        role="group"
        aria-label={tr('Language', 'ভাষা')}
      >
        {OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={languageChoice === option.value}
            onClick={() => setLanguage(option.value)}
            className={`min-h-12 rounded-2xl border px-4 py-3 text-left ${
              languageChoice === option.value
                ? 'border-glow-400 bg-glow-500/20 text-mist-50'
                : 'border-night-600 text-mist-300 hover:border-glow-400/40'
            }`}
          >
            <span
              className={`block text-base font-semibold ${
                option.value === 'bn' ? 'font-bengali' : ''
              }`}
              lang={option.value === 'bn' ? 'bn' : undefined}
            >
              {option.label}
            </span>
          </button>
        ))}
      </div>
    </Card>
  );
}
