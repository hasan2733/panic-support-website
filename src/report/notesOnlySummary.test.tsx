import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FaithNote, ThoughtRecord } from '../types';
import { aggregate } from './aggregate';
import { buildAllData, type AllReportData } from './allData';
import { ReportView } from './ReportView';
import { buildSummary } from './summary';
import type { Lang } from './types';

// Midday local timestamps: the calendar day is the same in every timezone.
const ms = (day: string) => Date.parse(`${day}T12:00:00`);
const END = '2026-12-24';
const WEEK = 7;
const NUMBER_TEXT_BUG = /NaN|undefined|null|Infinity/;

const cbtRecord = (
  day: string,
  over: Partial<ThoughtRecord> = {},
): ThoughtRecord => ({
  situation: '',
  automaticThought: '',
  evidenceFor: '',
  evidenceAgainst: '',
  alternativeThought: '',
  balancedResponse: '',
  nextAction: '',
  entryMode: 'cbt',
  createdAt: ms(day),
  ...over,
});
const quickRecord = (
  day: string,
  over: Partial<ThoughtRecord> = {},
): ThoughtRecord => cbtRecord(day, { entryMode: 'quick', ...over });

// Notes only: no daily check-ins, and no sleep, mood or episode-tracker logs.
const CBT_19 = cbtRecord('2026-12-19', {
  situation: 'Exam hall',
  automaticThought: 'Breathing feels wrong',
  feelings: ['anxious', 'shaky'],
  intensity: 7,
});
const CBT_21 = cbtRecord('2026-12-21', {
  situation: 'Exam again',
  automaticThought: 'Breathing will fail',
  feelings: ['anxious', 'shaky'],
  intensity: 6,
});
const QUICK_20 = quickRecord('2026-12-20', {
  automaticThought: 'Breathing feels wrong',
  feelings: ['anxious'],
  intensity: 6,
});
const QUICK_23 = quickRecord('2026-12-23', {
  automaticThought: 'Breathing will fail',
  nextAction: 'Walk outside',
  feelings: ['anxious'],
  intensity: 5,
});
const FAITH_21: FaithNote = {
  kind: 'gratitude',
  text: 'Family called',
  createdAt: ms('2026-12-21'),
};

const CBT_ONLY = buildAllData({ thoughtRecords: [CBT_19, CBT_21] });
const QUICK_ONLY = buildAllData({ thoughtRecords: [QUICK_20, QUICK_23] });
const MIXED = buildAllData({
  thoughtRecords: [CBT_19, QUICK_23],
  faithNotes: [FAITH_21],
});
const WEEK_NOTES = buildAllData({ thoughtRecords: [CBT_19, CBT_21, QUICK_23] });

// Averages that need check-ins or sleep/mood logs, in summary wording.
const AVERAGE_EN = /average|\/10|hours/i;

const summarize = (extra: AllReportData, lang: Lang) =>
  buildSummary({ d: aggregate([], WEEK), extra, daysInPeriod: WEEK }, lang);

describe('report summary with notes only (no check-ins)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('CBT-only notes: exact counts and themes, no mood, anxiety or sleep averages', () => {
    const summary = summarize(CBT_ONLY, 'en');
    expect(summary[0]).toContain(
      '0 check-in days out of 7, 2 CBT notes, 0 quick notes, 0 episode-tracker entries, 0 sleep logs, 0 mood logs',
    );
    const text = summary.join('\n');
    expect(text).toContain('anxious (2 notes), shaky (2 notes)');
    expect(text).toContain('"exam" (2 notes), "breathing" (2 notes)');
    expect(text).not.toMatch(AVERAGE_EN);
  });

  it('quick-only notes: exact counts and themes, no averages', () => {
    const summary = summarize(QUICK_ONLY, 'en');
    expect(summary[0]).toContain(
      '0 check-in days out of 7, 0 CBT notes, 2 quick notes, 0 episode-tracker entries, 0 sleep logs, 0 mood logs',
    );
    const text = summary.join('\n');
    expect(text).toContain('anxious (2 notes)');
    expect(text).toContain('"breathing" (2 notes)');
    expect(text).not.toMatch(AVERAGE_EN);
  });

  it('CBT, quick and other notes: exact counts in English and Bangla', () => {
    expect(summarize(MIXED, 'en')[0]).toContain(
      '1 CBT notes, 1 quick notes, 1 other notes',
    );
    expect(summarize(MIXED, 'bn')[0]).toContain(
      '1টি CBT নোট, 1টি ছোট নোট, 1টি অন্যান্য নোট',
    );
  });

  it.each(['en', 'bn'] as const)(
    '%s summary never prints NaN, undefined, null or Infinity',
    (lang) => {
      for (const extra of [CBT_ONLY, QUICK_ONLY, MIXED]) {
        expect(summarize(extra, lang).join('\n')).not.toMatch(NUMBER_TEXT_BUG);
      }
    },
  );

  it('ReportView with notes and no check-ins renders in English without NaN or console errors', () => {
    const consoleError = vi.spyOn(console, 'error');
    const { container } = render(
      <ReportView
        checkins={[]}
        period="week"
        lang="en"
        endDate={END}
        extra={WEEK_NOTES}
      />,
    );
    expect(container.textContent).not.toMatch(NUMBER_TEXT_BUG);
    expect(
      screen.getByText(/^Weekly · .* · Logged 0 of 7 days$/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Sources: check-ins 0/7 · CBT 2 · quick 1 · other notes 0 · tracker episodes 0 · sleep logs 0 · mood logs 0 · Drama 0 · practice 0 · calm games 0 · exposure steps 0 · chat messages (count only) 0',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Mood –/10 · Anxiety –/10 · Panic 0 (0 days) · Sleep –h',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Episode tracker: 0 entries')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Still collecting — egogram bars need at least 5 answered days so one day does not mislead.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Egogram' })).toBeNull();
    expect(
      screen.getByText(
        'Repeated words (counts only): "breathing" (3), "exam" (2), "will" (2), "fail" (2)',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('19 Dec 2026 · CBT').closest('p')?.textContent).toBe(
      '19 Dec 2026 · CBT · anxious, shaky · 7/10Situation: Exam hall · Automatic thought: Breathing feels wrong',
    );
    expect(
      screen.getByText('23 Dec 2026 · Quick note').closest('p')?.textContent,
    ).toBe(
      '23 Dec 2026 · Quick note · anxious · 5/10Thought: Breathing will fail · Next: Walk outside',
    );
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('ReportView with notes and no check-ins renders in Bangla without NaN', () => {
    const { container } = render(
      <ReportView
        checkins={[]}
        period="week"
        lang="bn"
        endDate={END}
        extra={WEEK_NOTES}
      />,
    );
    expect(container.textContent).not.toMatch(NUMBER_TEXT_BUG);
    expect(
      screen.getByText(/^সাপ্তাহিক · .* · 7 দিনের মধ্যে 0 দিন লগ করা হয়েছে$/),
    ).toBeInTheDocument();
    expect(
      screen.getByText('মেজাজ –/10 · উদ্বেগ –/10 · প্যানিক 0 (0 দিন) · ঘুম – ঘণ্টা'),
    ).toBeInTheDocument();
  });
});
