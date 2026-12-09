/**
 * Web-sourced notes section: shows 3 notes at a time from a curated,
 * source-linked list (see src/data/webNotes.ts), rotating daily, with a
 * button to see the other notes. Summaries are labelled as summaries and
 * every card links to its original web source.
 */
import { useState } from 'react';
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
  const shown = rotatedNotes(notes, 3, offset);

  return (
    <div className="mb-8">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label={ariaLabel}>
        {shown.map((note) => {
          const sourceUrl = safeHttpsUrl(note.sourceUrl);
          return (
          <Card key={note.id} className="min-w-0">
            <p className="mb-2 break-words text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
              {note.label}
            </p>
            <p className="mb-3 break-words text-base leading-relaxed text-mist-100 [overflow-wrap:anywhere]">{note.summary}</p>
            <p className="break-words text-[13px] leading-relaxed text-mist-500">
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
      {notes.length > shown.length && (
        <button
          type="button"
          onClick={() => setOffset((o) => o + 3)}
          className="mt-3 inline-flex min-h-11 items-center rounded-2xl border border-glow-400/30 bg-glow-500/10 px-4 text-sm font-medium text-glow-300 hover:bg-glow-500/20"
          aria-label={`Show other ${ariaLabel}`}
        >
          Show other notes
        </button>
      )}
      <p className="mt-2 text-xs leading-relaxed text-mist-600">
        Short summaries from web sources, checked 8 Dec 2026 — not exact quotes.
        Open the source link to read or hear the original.
      </p>
    </div>
  );
}
