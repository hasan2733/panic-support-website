/**
 * Reusable display cards for Admin-published updates in Practice, Learning,
 * Faith, and General sections. Sanitizes links before rendering.
 */
import { useLanguage } from '../i18n/LanguageContext';
import { sanitizeHttpUrl } from '../lib/admin';
import type { SiteContentItem } from '../types';
import { Card, fmtDate, NewTabHint } from './ui';

export function AdminNoteCards({
  items,
  badgeLabel,
}: {
  items: SiteContentItem[];
  badgeLabel?: string;
}) {
  const { tr, language } = useLanguage();
  const badge = badgeLabel ?? tr('Updated note', 'হালনাগাদ নোট');
  if (items.length === 0) return null;

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {items.map((item) => {
        const safeUrl = sanitizeHttpUrl(item.sourceUrl);
        return (
          <Card key={item.id} className="border-glow-400/20">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full border border-glow-400/35 bg-glow-500/15 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider text-glow-300">
                {badge}
              </span>
              {item.updatedAt > 0 && (
                <span className="text-xs text-mist-500">
                  {fmtDate(item.updatedAt)}
                </span>
              )}
            </div>
            <h3 className="font-semibold text-mist-50">
              {language === 'bn' && item.titleBn ? item.titleBn : item.title}
            </h3>
            {(item.subtitle || item.subtitleBn) && (
              <p className="mt-0.5 text-xs italic text-mist-500">
                {language === 'bn' && item.subtitleBn
                  ? item.subtitleBn
                  : item.subtitle}
              </p>
            )}
            {language === 'bn' && !item.bodyBn && (
              <p className="mt-2 text-xs text-mist-500">
                বাংলা অনুবাদ এখনো যোগ করা হয়নি; নিচে ইংরেজি দেওয়া আছে।
              </p>
            )}
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-mist-300">
              {language === 'bn' && item.bodyBn ? item.bodyBn : item.body}
            </p>
            {(item.reference || safeUrl) && (
              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-mist-500">
                {item.reference && <span>{item.reference}</span>}
                {safeUrl && (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-glow-300 underline"
                  >
                    {tr('Source ↗', 'সূত্র ↗')}
                   <NewTabHint /></a>
                )}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
