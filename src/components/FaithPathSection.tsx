/**
 * Curated cards for the Hindu, Christian, and secular/agnostic
 * paths (issue #350). Content lives in data/faithPaths.ts: respectful
 * summaries, no scripture quotations, English/Bangla parity.
 * Rendered only after the user self-selects that path.
 */
import { FAITH_PATHS } from '../data/faithPaths';
import { useLanguage } from '../i18n/LanguageContext';
import type { FaithChoice } from '../lib/faithChoice';
import { Card, SectionTitle } from './ui';

export default function FaithPathSection({
  choice,
}: {
  choice: Exclude<FaithChoice, 'islam'>;
}) {
  const { tr } = useLanguage();
  const path = FAITH_PATHS[choice];
  return (
    <>
      <SectionTitle sub={tr(path.introEn, path.introBn)}>
        {tr(path.headingEn, path.headingBn)}
      </SectionTitle>
      <div className="mb-8 grid gap-3 sm:grid-cols-2">
        {path.cards.map((card) => (
          <Card key={card.id} className="flex flex-col">
            <h3 className="mb-2 font-display text-lg font-medium text-mist-50">
              {tr(card.titleEn, card.titleBn)}
            </h3>
            <p className="mb-3 text-sm leading-relaxed text-mist-300">
              {tr(card.bodyEn, card.bodyBn)}
            </p>
            <p className="mb-3 rounded-2xl border border-glow-400/25 bg-glow-500/10 px-3.5 py-3 text-sm leading-relaxed text-mist-100">
              <span className="font-semibold text-glow-300">
                {tr('Try gently: ', 'আস্তে চেষ্টা করুন: ')}
              </span>
              {tr(card.practiceEn, card.practiceBn)}
            </p>
            <p className="mt-auto text-xs leading-relaxed text-mist-500">
              {tr(card.sourceEn, card.sourceBn)}
            </p>
          </Card>
        ))}
      </div>
    </>
  );
}
