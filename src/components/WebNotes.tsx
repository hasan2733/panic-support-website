/**
 * Web-sourced notes section: shows 3 notes at a time from a curated,
 * source-linked list (see src/data/webNotes.ts), rotating automatically
 * hour-by-hour, with a button to cycle to the remaining notes.
 */
import { useEffect, useRef, useState } from 'react';
import {
  rotatedNotes,
  WEB_NOTES_SOURCES_CHECKED,
  type WebNote,
} from '../data/webNotes';
import { Card } from './ui';
import { safeHttpsUrl } from '../lib/externalContent';
import { useLanguage } from '../i18n/LanguageContext';
import { prefersReducedMotion } from '../lib/scroll';

export default function WebNotes({
  notes,
  ariaLabel,
}: {
  notes: WebNote[];
  ariaLabel: string;
}) {
  const { tr, language } = useLanguage();
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(query.matches);
    onChange();
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    }
    query.addListener(onChange);
    return () => query.removeListener(onChange);
  }, []);

  useEffect(() => {
    // Reduced motion pauses the hourly auto-rotation; the manual
    // "Next notes" button remains available.
    if (reducedMotion) return;
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [reducedMotion]);

  const shown = rotatedNotes(notes, 3, offset, now);
  const shownKey = shown.map((note) => note.id).join(',');
  const previousShownKey = useRef<string | null>(null);

  useEffect(() => {
    if (previousShownKey.current === null) {
      previousShownKey.current = shownKey;
      return;
    }
    if (previousShownKey.current === shownKey) return;
    previousShownKey.current = shownKey;
    const labels = shown
      .map((note) =>
        language === 'bn' && note.labelBn ? note.labelBn : note.label,
      )
      .join(', ');
    setAnnouncement(
      tr(`Showing ${ariaLabel}: ${labels}`, `দেখানো হচ্ছে ${ariaLabel}: ${labels}`),
    );
    // shown/tr are derived from shownKey/language/ariaLabel for this update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey, language, ariaLabel]);

  const sourcesChecked = new Intl.DateTimeFormat(
    language === 'bn' ? 'bn-BD' : 'en-GB',
    { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' },
  ).format(new Date(`${WEB_NOTES_SOURCES_CHECKED}T00:00:00Z`));

  return (
    <div className="mb-8">
      <div
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        role="group"
        aria-label={ariaLabel}
      >
        {shown.map((note) => {
          const sourceUrl = safeHttpsUrl(note.sourceUrl);
          return (
            <Card key={note.id} className="min-w-0 flex flex-col">
              <p className="mb-2 break-words text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
                {language === 'bn' && note.labelBn ? note.labelBn : note.label}
              </p>
              <p className="mb-3 break-words text-base leading-relaxed text-mist-100 [overflow-wrap:anywhere]">
                {language === 'bn' && note.summaryBn
                  ? note.summaryBn
                  : note.summary}
              </p>
              <p className="mt-auto break-words text-[13px] leading-relaxed text-mist-500">
                {tr(`Summarised from ${note.speaker} · `, `${note.speaker} থেকে সংক্ষেপ · `)}
                {sourceUrl ? (
                  <a
                    href={sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center break-words font-medium text-glow-300 underline decoration-glow-300/40 underline-offset-2 hover:decoration-glow-300"
                    aria-label={tr(`View source for ${note.speaker} note: ${note.sourceName} (opens in a new tab)`, `${note.speaker}-এর নোটের উৎস দেখুন: ${note.sourceName} (নতুন ট্যাবে খুলবে)`)}
                  >
                    {note.sourceName} ↗
                  </a>
                ) : (
                  <span>{note.sourceName}</span>
                )}
              </p>
            </Card>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {notes.length > shown.length && (
          <button
            type="button"
            onClick={() => setOffset((o) => o + 3)}
            className="inline-flex min-h-11 items-center rounded-2xl border border-glow-400/30 bg-glow-500/10 px-4 text-sm font-medium text-glow-300 hover:bg-glow-500/20"
            aria-label={tr(`Show other ${ariaLabel}`, `অন্যান্য ${ariaLabel} দেখান`)}
          >
            {tr('Next notes', 'পরের নোটগুলো')}
          </button>
        )}
        <p className="text-xs leading-relaxed text-mist-600">
          {reducedMotion
            ? tr(
                'Auto-updates paused for reduced motion · summaries with original source links.',
                'কম নড়াচড়ার পছন্দের জন্য নিজে থেকে হালনাগাদ বন্ধ আছে · মূল উৎসের লিংকসহ সংক্ষেপ।',
              )
            : tr(
                'Auto-updates hourly · summaries with original source links.',
                'প্রতি ঘণ্টায় নিজে থেকে হালনাগাদ হয় · মূল উৎসের লিংকসহ সংক্ষেপ।',
              )}{' '}
          {tr(
            `Sources checked ${sourcesChecked}.`,
            `উৎস যাচাই করা হয়েছে ${sourcesChecked}।`,
          )}
        </p>
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </p>
      </div>
    </div>
  );
}
