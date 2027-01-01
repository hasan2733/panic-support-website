/**
 * LearningDiagram — one flowchart-style diagram per Learning chapter.
 *
 * Abid's requirement: good diagrams, different in every chapter, never
 * the same diagram everywhere. Generic shapes (flow boxes, vertical
 * steps, cycle, decision split, triangle) carry THAT chapter's key
 * words / key ideas (see data/learningDiagrams.ts), so the reader gets
 * the idea before reading the text. HTML boxes, not SVG text: labels
 * wrap inside their box and can never be cut off at any width or text
 * size. No external images (free, offline-safe), no animation
 * (reduced-motion safe), EN/BN labels. Educational only — never
 * diagnostic.
 */
import { useId } from 'react';
import type { ReaderLang, ReaderSection } from '../data/learning';
import { diagramForChapter, type DiagramNode } from '../data/learningDiagrams';

export default function LearningDiagram({
  docId,
  section,
  lang,
}: {
  docId: string;
  section: ReaderSection;
  lang: ReaderLang;
}) {
  const id = useId();
  const diagram = diagramForChapter(docId, section);
  const title = lang === 'bn' ? diagram.titleBn : diagram.titleEn;
  const caption = lang === 'bn' ? diagram.captionBn : diagram.captionEn;
  const label = (node: DiagramNode) => (lang === 'bn' ? node.bn : node.en);
  const bnClass = lang === 'bn' ? 'font-bengali' : '';
  const titleId = `${id}-title`;
  const captionId = `${id}-caption`;

  const box = (node: DiagramNode, i: number, extra = '') => (
    <span
      className={`flex min-h-14 min-w-0 flex-col items-center justify-center rounded-2xl border border-night-600/60 bg-night-850/70 px-3 py-2.5 text-center ${extra}`}
    >
      <span className="text-base font-bold leading-tight text-glow-300">
        {i + 1}
      </span>
      <span
        className={`wrap-anywhere text-[13px] font-medium leading-snug ${bnClass}`}
      >
        {label(node)}
      </span>
    </span>
  );

  const arrow = (glyph: string) => (
    <span aria-hidden="true" className="shrink-0 text-mist-500">
      {glyph}
    </span>
  );

  let body: React.ReactNode;
  if (diagram.shape === 'steps') {
    body = (
      <ol className="mx-auto flex max-w-sm flex-col items-stretch gap-1.5">
        {diagram.nodes.map((node, i) => (
          <li
            key={`${node.en}-${i}`}
            className="flex flex-col items-center gap-1.5"
          >
            {box(node, i, 'w-full')}
            {i < diagram.nodes.length - 1 && arrow('↓')}
          </li>
        ))}
      </ol>
    );
  } else if (diagram.shape === 'triangle') {
    body = (
      <ol className="mx-auto grid max-w-md grid-cols-2 gap-2">
        {diagram.nodes.map((node, i) => (
          <li
            key={`${node.en}-${i}`}
            className={
              i === 0 ? 'col-span-2 flex justify-center' : 'flex justify-center'
            }
          >
            {box(node, i, 'w-full max-w-[10.5rem] sm:w-36')}
          </li>
        ))}
      </ol>
    );
  } else if (diagram.shape === 'split') {
    const [first, ...branches] = diagram.nodes;
    body = (
      <div className="flex flex-col items-center gap-1.5">
        <span className="flex min-h-14 w-44 max-w-full flex-col items-center justify-center rounded-[2rem] border-2 border-glow-400/60 bg-glow-500/10 px-3 py-2 text-center">
          <span className="text-base font-bold leading-tight text-glow-300">
            ?
          </span>
          <span className={`text-[13px] font-semibold leading-snug ${bnClass}`}>
            {label(first)}
          </span>
        </span>
        {arrow('↓')}
        <ol className="flex w-full flex-col items-stretch justify-center gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-stretch">
          {branches.map((node, i) => (
            <li
              key={`${node.en}-${i}`}
              className="flex flex-col items-center gap-1.5 sm:flex-row sm:gap-2"
            >
              {box(node, i + 1, 'w-full sm:w-36')}
              {i < branches.length - 1 && (
                <span
                  aria-hidden="true"
                  className="hidden shrink-0 text-mist-500 sm:inline"
                >
                  ·
                </span>
              )}
            </li>
          ))}
        </ol>
      </div>
    );
  } else {
    // flow + cycle: stacked readable boxes on phones, horizontal wrapping on sm+.
    body = (
      <div>
        <ol className="flex flex-col items-stretch justify-center gap-1.5 sm:flex-row sm:flex-wrap sm:items-stretch sm:gap-2">
          {diagram.nodes.map((node, i) => (
            <li
              key={`${node.en}-${i}`}
              className="flex flex-col items-center gap-1.5 sm:flex-row sm:gap-2"
            >
              {box(node, i, 'w-full sm:w-36')}
              {i < diagram.nodes.length - 1 && (
                <span aria-hidden="true" className="shrink-0 text-mist-500">
                  <span className="sm:hidden">↓</span>
                  <span className="hidden sm:inline">→</span>
                </span>
              )}
            </li>
          ))}
        </ol>
        {diagram.shape === 'cycle' && (
          <p
            aria-hidden="true"
            className="mt-2 text-center text-sm text-mist-500"
          >
            ↺
          </p>
        )}
      </div>
    );
  }

  return (
    <figure
      className="mx-auto mb-5 rounded-3xl border border-night-600/50 bg-night-900/40 px-4 py-4 text-mist-100"
      style={{ maxWidth: 560 }}
      aria-labelledby={titleId}
      aria-describedby={captionId}
    >
      <figcaption
        id={titleId}
        className="mb-3 text-center text-sm font-semibold text-glow-300"
      >
        <span className={bnClass}>{title}</span>
      </figcaption>
      {body}
      <p
        id={captionId}
        className={`mx-auto mt-3 max-w-[62ch] text-center text-sm leading-relaxed text-mist-300 ${bnClass}`}
      >
        {caption}
      </p>
    </figure>
  );
}
