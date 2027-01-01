import { useMemo, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { HELP_SECTIONS, searchHelpEntries } from '../lib/helpCentre';
import { LogoMark } from './ui';

export default function HelpCentre({ onExit }: { onExit: () => void }) {
  const { language, tr } = useLanguage();
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchHelpEntries(query), [query]);
  const languageIndex = language === 'bn' ? 1 : 0;
  const visibleSections = HELP_SECTIONS.map((section) => ({
    section,
    entries: results.filter((result) => result.section.id === section.id),
  })).filter(({ entries }) => entries.length > 0);

  return (
    <main className="mx-auto max-w-3xl px-4 pb-12 pt-6 sm:px-6 lg:max-w-4xl xl:max-w-5xl 2xl:max-w-6xl">
      <button
        type="button"
        onClick={onExit}
        className="text-glow-300 mb-8 inline-flex min-h-11 items-center gap-2 text-sm font-medium"
      >
        ← {tr('Back to the app', 'অ্যাপে ফিরুন')}
      </button>
      <div className="mb-8 flex items-center gap-3">
        <LogoMark size="md" />
        <div>
          <p className="text-glow-300 text-xs font-semibold uppercase tracking-[0.18em]">
            {tr('Help centre', 'সহায়তা কেন্দ্র')}
          </p>
          <h1 className="font-display text-mist-50 mt-1 text-3xl font-semibold sm:text-4xl">
            {tr(
              'Clear answers for calmer choices',
              'শান্ত সিদ্ধান্তের জন্য পরিষ্কার উত্তর',
            )}
          </h1>
        </div>
      </div>
      <p className="text-mist-300 mb-6 max-w-2xl leading-relaxed">
        {tr(
          'Find practical guidance about guest access, offline use, privacy, community and urgent help. This page is bundled locally and does not fetch anything.',
          'অতিথি ব্যবহার, অফলাইন কাজ, গোপনীয়তা, কমিউনিটি ও জরুরি সাহায্য সম্পর্কে ব্যবহারিক নির্দেশনা পান। এই পেজের তথ্য স্থানীয়ভাবে বান্ডেল করা এবং কোনো কিছু ফেচ করে না।',
        )}
      </p>
      <label className="sr-only" htmlFor="help-centre-search">
        {tr('Search help', 'সহায়তা খুঁজুন')}
      </label>
      <input
        id="help-centre-search"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={tr(
          'Search guest, offline, privacy or crisis help…',
          'অতিথি, অফলাইন, গোপনীয়তা বা সংকটের সাহায্য খুঁজুন…',
        )}
        className="mb-8 min-h-12 w-full rounded-2xl border border-night-700/70 bg-night-900/70 px-4 text-mist-50 outline-none placeholder:text-mist-500 focus:border-glow-400/70 focus:ring-2 focus:ring-glow-400/20"
      />
      {visibleSections.length === 0 ? (
        <p role="status" className="card-surface rounded-3xl p-5 text-mist-300">
          {tr(
            'No help matches that search.',
            'এই খোঁজের সঙ্গে কোনো সাহায্য মেলেনি।',
          )}
        </p>
      ) : (
        <div className="space-y-8">
          {visibleSections.map(({ section, entries }) => (
            <section key={section.id} aria-labelledby={`help-${section.id}`}>
              <h2
                id={`help-${section.id}`}
                className="font-display text-mist-50 mb-3 text-2xl font-semibold"
              >
                {section.title[languageIndex]}
              </h2>
              <div className="space-y-3">
                {entries.map(({ entry }) => (
                  <details
                    key={entry.id}
                    open
                    className="card-surface rounded-3xl p-5"
                  >
                    <summary className="cursor-pointer list-none pr-8 text-base font-semibold text-mist-50 marker:hidden">
                      {entry.question[languageIndex]}
                    </summary>
                    <p className="text-mist-300 mt-3 leading-relaxed">
                      {entry.answer[languageIndex]}
                    </p>
                    {entry.links?.length ? (
                      <div className="mt-4 flex flex-wrap gap-2">
                        {entry.links.map((link) => (
                          <a
                            key={link.href}
                            href={link.href}
                            className="inline-flex min-h-11 items-center rounded-full border border-glow-400/40 px-4 text-sm font-semibold text-glow-300 hover:border-glow-300 hover:bg-glow-500/10"
                          >
                            {link.label[languageIndex]}
                          </a>
                        ))}
                      </div>
                    ) : null}
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
