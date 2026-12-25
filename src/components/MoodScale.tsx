/**
 * Five soft faces for a one-tap mood check-in.
 *
 * A radio group with manual selection: arrow keys, Home and End move focus,
 * and only Enter, Space or a click picks a face. Choosing on focus would save
 * a check-in for every face passed on the way to the intended one.
 */
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { MoodLog } from '../types';
import { useLanguage, type StringKey } from '../i18n/LanguageContext';

type Mood = MoodLog['mood'];

const MOODS: {
  id: Mood;
  labelKey: StringKey;
  color: string;
  face: ReactNode;
}[] = [
  {
    id: 'calm',
    labelKey: 'dash.moodCalm',
    color: 'text-glow-400',
    // Closed, resting eyes and a soft smile.
    face: (
      <path d="M7.5 10q1.5 1.4 3 0M13.5 10q1.5 1.4 3 0M8.5 14.5q3.5 3 7 0" />
    ),
  },
  {
    id: 'okay',
    labelKey: 'dash.moodOkay',
    color: 'text-softblue-300',
    face: <path d="M9 10h.01M15 10h.01M9 15q3 1.2 6 0" />,
  },
  {
    id: 'anxious',
    labelKey: 'dash.moodAnxious',
    color: 'text-warm-300',
    // Raised inner brows and a wavering mouth.
    face: (
      <path d="M7.5 9l3-1.5M16.5 9l-3-1.5M9 11.5h.01M15 11.5h.01M8 15.5q1.3-1.4 2.7 0t2.6 0t2.7 0" />
    ),
  },
  {
    id: 'tense',
    labelKey: 'dash.moodTense',
    color: 'text-accent-500',
    // Level brows and a tight, straight mouth.
    face: (
      <path d="M7.5 8.5l3 .8M16.5 8.5l-3 .8M9 11.5h.01M15 11.5h.01M8.5 15.5h7" />
    ),
  },
  {
    id: 'low',
    labelKey: 'dash.moodLow',
    color: 'text-rosesoft-300',
    face: <path d="M9 10.5h.01M15 10.5h.01M8.5 16.5q3.5-3 7 0" />,
  },
];

export default function MoodScale({
  value,
  onChange,
  labelledBy,
}: {
  value: Mood | null;
  onChange: (mood: Mood) => void;
  /** id of the visible question that names the group. */
  labelledBy: string;
}) {
  const { t } = useLanguage();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [focused, setFocused] = useState<number | null>(null);
  const selected = MOODS.findIndex((mood) => mood.id === value);
  const tabStop = focused ?? Math.max(selected, 0);

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const last = MOODS.length - 1;
    let next: number;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
      next = index === last ? 0 : index + 1;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      next = index === 0 ? last : index - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else return;
    event.preventDefault();
    buttons.current[next]?.focus();
  };

  return (
    // Phones get five equal columns, with face and label sized to the row. A row
    // too narrow to read (about 200% zoom on a phone) stacks in one column. So
    // does any phone with a larger text size set, so the labels can grow: with
    // no container, none of the `@min` classes below apply.
    <div className="in-data-[font-size=normal]:@container">
      <div
        role="radiogroup"
        aria-labelledby={labelledBy}
        className="grid gap-2 max-sm:@min-[220px]:grid-cols-5 max-sm:@min-[220px]:gap-1 sm:flex sm:flex-wrap"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setFocused(null);
        }}
      >
        {MOODS.map((mood, index) => {
          const checked = index === selected;
          return (
            <button
              key={mood.id}
              ref={(node) => {
                buttons.current[index] = node;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={index === tabStop ? 0 : -1}
              onClick={() => onChange(mood.id)}
              onFocus={() => setFocused(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={`flex min-h-11 min-w-0 flex-1 flex-col items-center gap-2 rounded-2xl border py-3 text-sm font-medium transition-colors @min-[220px]:text-[length:min(0.875rem,4.5cqw)] sm:min-w-16 sm:max-w-24 sm:px-2 ${
                checked
                  ? 'border-glow-400/60 bg-glow-500/20 text-mist-50'
                  : 'border-night-700/70 bg-night-900/50 text-mist-300 hover:border-glow-400/40 hover:text-mist-50'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className={`h-9 w-9 transition-transform duration-200 @min-[220px]:size-[min(2.25rem,12cqw)] ${mood.color} ${checked ? 'scale-125' : ''}`}
              >
                <circle cx="12" cy="12" r="10" />
                {mood.face}
              </svg>
              <span className="text-center">{t(mood.labelKey)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
