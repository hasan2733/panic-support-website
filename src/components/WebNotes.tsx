/**
 * Web-sourced notes section: shows 3 notes at a time from a curated,
 * source-linked list (see src/data/webNotes.ts), rotating automatically
 * hour-by-hour, with a button to cycle to the remaining notes.
 */
import { useEffect, useState } from 'react';
import { rotatedNotes, type WebNote } from '../data/webNotes';
import { Card } from './ui';
import { safeHttpsUrl } from '../lib/externalContent';

export default function WebNotes({
  notes,
  ariaLabel,
}: {
  notes: WebNote[];
  ariaLabel: string;
}) {
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const shown = rotatedNotes(notes, 3, offset, now);

  return (
    <div className="mb-8">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label={ariaLabel}>
        {shown.map((note) => {
          const sourceUrl = safeHttpsUrl(note.sourceUrl);
          return (
            <Card key={note.id} className="min-w-0 flex flex-col">
              <p className="mb-2 break-words text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
                {note.label}
              </p>
              <p className="mb-3 break-words text-base leading-relaxed text-mist-100 [overflow-wrap:anywhere]">
                {note.summary}
              </p>
              <p className="mt-auto break-words text-[13px] leading-relaxed text-mist-500">
                Summarised from {note.speaker} ·{' '}
                {sourceUrl ? (
                  <a
                    href={sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center break-words font-medium text-glow-300 underline decoration-glow-300/40 underline-offset-2 hover:decoration-glow-300"
                    aria-label={`View source for ${note.speaker} note: ${note.sourceName} (opens in a new tab)`}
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
            aria-label={`Show other ${ariaLabel}`}
          >
            Next notes
          </button>
        )}
        <p className="text-xs leading-relaxed text-mist-600">
          Auto-updates hourly · summaries with original source links.
        </p>
      </div>
    </div>
  );
}
