import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ReportView } from './ReportView';
import { aggregate } from './aggregate';
import { toReportCheckin } from './adapter';
import { buildAllData, emptyAllData, filterAllData } from './allData';
import { unifyEpisodes } from './episodes';
import { buildNarrative, buildSummary } from './summary';
import { allDataToCsv } from './csv';
import { stackedRows, trendPoints } from './charts';
import { emptyTime, type DailyCheckIn } from '../lib/checkin';
import type { DailyCheckin } from './types';

const ms = (d: string) => Date.parse(`${d}T12:00:00`);
const mk = (date: string, over: Partial<DailyCheckin> = {}): DailyCheckin => ({
  schemaVersion: 1, date, timezone: 'Asia/Dhaka', sleepHours: 6, sleepQuality: null,
  mood: 6, anxietyAvg: 4, anxietyPeak: 6, anxietyNow: 3, panicCount: 0, episodes: [],
  caffeine: 'none', avoidance: null, approach: null, rumination: null, stress: null,
  timeStructuring: null, egogram: null, ...over,
});
const stored = (over: Partial<DailyCheckIn> = {}): DailyCheckIn => ({
  date: '2026-12-24', sleepHours: 7, time: emptyTime(), followUps: {}, egogram: {},
  mood: null, anxietyAvg: null, anxietyPeak: null, anxietyNow: null,
  panic: { hadEpisode: false, caffeine: '', place: '', sensation: '', fearedThought: '', beliefPeak: null, beliefAfter: null, avoidance: '', whatHelped: '' },
  note: '', createdAt: 1, updatedAt: 2, ...over,
});

describe('episode dedupe and classification', () => {
  const checkin = mk('2026-12-20', {
    panicCount: 1,
    episodes: [{ id: 'checkin_2026-12-20', linkedCheckinDate: '2026-12-20', classification: 'yes', peak: 9, beliefBefore: 80, beliefAfter: 30, whatHelped: 'breathing' }],
  });
  it('same episode in check-in and tracker (by id) counts once', () => {
    const extra = buildAllData({
      episodes: [{ id: 'checkin_2026-12-20', symptoms: ['racing heart'], intensity: 8, context: 'Bus', afterwards: 'Sat', classification: 'yes', minutesToNormal: 15, createdAt: ms('2026-12-20') } as never],
    });
    const u = unifyEpisodes([checkin], extra.trackerEpisodes);
    expect(u.panic).toHaveLength(1);
    expect(u.duplicatesMerged).toBe(1);
    expect(u.panic[0].source).toBe('both');
    expect(u.panic[0].symptoms).toContain('racing heart');
    expect(u.panic[0].whatHelped).toBe('breathing');
  });
  it('linkedCheckinDate dedupes even without matching id', () => {
    const extra = buildAllData({
      episodes: [{ id: 'abc', linkedCheckinDate: '2026-12-20', symptoms: [], intensity: 7, context: '', afterwards: '', classification: 'yes', minutesToNormal: null, createdAt: ms('2026-12-20') } as never],
    });
    expect(unifyEpisodes([checkin], extra.trackerEpisodes).panic).toHaveLength(1);
  });
  it('no/unsure are never counted as panic, in aggregate or summary', () => {
    const extra = buildAllData({
      episodes: [
        { symptoms: ['dizzy'], intensity: 5, context: '', afterwards: '', classification: 'no', minutesToNormal: null, createdAt: ms('2026-12-21') },
        { symptoms: ['dizzy'], intensity: 5, context: '', afterwards: '', classification: 'unsure', minutesToNormal: null, createdAt: ms('2026-12-22') },
      ],
    });
    const u = unifyEpisodes([checkin], extra.trackerEpisodes);
    expect(u.panic).toHaveLength(1);
    expect(u.unsure).toHaveLength(1);
    expect(u.notPanic).toHaveLength(1);
    const text = buildSummary({ d: aggregate([checkin], 7), extra, daysInPeriod: 7, checkins: [checkin] }, 'en').join(' ');
    expect(text).toContain('1 episodes were logged as panic');
    expect(text).toContain('not counted as panic');
    // Aggregate also excludes classified check-in episodes.
    const classified = mk('2026-12-23', { panicCount: 1, episodes: [{ classification: 'unsure', peak: 5 }] });
    expect(aggregate([classified], 7).panicTotal).toBe(0);
  });
  it('two unlinked episodes on the same day both count', () => {
    const extra = buildAllData({
      episodes: [{ symptoms: [], intensity: 6, context: 'Market', afterwards: '', classification: 'yes', minutesToNormal: null, createdAt: ms('2026-12-20') }],
    });
    expect(unifyEpisodes([checkin], extra.trackerEpisodes).panic).toHaveLength(2);
  });
});

describe('unfilled defaults are not data', () => {
  it('sleep 7 + all-zero time → sleep null, time null', () => {
    const r = toReportCheckin(stored({ mood: 5 }));
    expect(r.sleepHours).toBeNull();
    expect(r.timeStructuring).toBeNull();
  });
  it('sleep moved off 7, or time allocated, is real data', () => {
    expect(toReportCheckin(stored({ sleepHours: 6.5 })).sleepHours).toBe(6.5);
    const withTime = toReportCheckin(stored({ time: { ...emptyTime(), activities: 5 } }));
    expect(withTime.sleepHours).toBe(7);
    expect(withTime.timeStructuring).not.toBeNull();
  });
  it('aggregate ignores all-zero time splits and never prints approach 0', () => {
    const zero = mk('2026-12-20', {
      timeStructuring: { wakingMinutes: 1020, allocations: { withdrawal: 0, rituals: 0, pastimes: 0, activities: 0, games: 0, intimacy: 0 } },
    });
    const d = aggregate([zero], 7);
    expect(d.timeDays).toBe(0);
    expect(d.timePct.games).toBeNull();
    expect(d.approachDays).toBeNull();
  });
  it('follow-ups pass through the adapter', () => {
    const r = toReportCheckin(stored({ followUps: { games: 'Night', intimacy: '' } }));
    expect(r.followUps).toEqual({ games: 'Night' });
  });
});

describe('belief-drop sign', () => {
  const withBelief = (before: number, after: number) => mk('2026-12-20', {
    panicCount: 1, episodes: [{ classification: 'yes', peak: 8, beliefBefore: before, beliefAfter: after }],
  });
  it('belief rising afterwards is narrated as rising, not improvement', () => {
    const c = withBelief(30, 80);
    const text = buildSummary({ d: aggregate([c], 7), extra: emptyAllData(), daysInPeriod: 7, checkins: [c] }, 'en').join(' ');
    expect(text).toContain('50 points higher afterwards');
    expect(text).not.toContain('fell by -');
    expect(text).not.toContain('learning safety, a good sign');
  });
  it('belief falling afterwards is narrated as falling', () => {
    const c = withBelief(80, 30);
    const text = buildSummary({ d: aggregate([c], 7), extra: emptyAllData(), daysInPeriod: 7, checkins: [c] }, 'en').join(' ');
    expect(text).toContain('50 points lower afterwards');
  });
});

describe('all data sources', () => {
  const extra = buildAllData({
    thoughtRecords: [{ situation: 'Exam', automaticThought: 'Fail', evidenceFor: '', evidenceAgainst: '', alternativeThought: '', balancedResponse: '', nextAction: '', entryMode: 'cbt', feelings: ['anxious'], thoughtTags: ['catastrophising'], behaviors: ['slow breathing'], intensity: 7, createdAt: ms('2026-12-20') }],
    faithNotes: [{ kind: 'gratitude', text: 'Family called', createdAt: ms('2026-12-20') }],
    reflections: [{ kind: 'weekly', text: 'Week reflection', createdAt: ms('2026-12-21') }],
    sleepLogs: [{ date: '2026-12-20', hours: 11, quality: 'great', createdAt: ms('2026-12-20') }],
    practiceSessions: [
      { techniqueId: 'box-breathing', kind: 'technique', minutes: 5, createdAt: ms('2026-12-20') },
      { techniqueId: 'body-scan', kind: 'meditation', minutes: 10, createdAt: ms('2026-12-21') },
    ],
    exposureSteps: [{ title: 'Stand outside shop', fear: 4, order: 0, attempts: [{ before: 6, after: 3, at: ms('2026-12-21') }], createdAt: ms('2026-12-19') }],
    chatMessages: [
      { role: 'user', createdAt: ms('2026-12-20') },
      { role: 'assistant', createdAt: ms('2026-12-20') },
      { role: 'user', createdAt: ms('2026-11-01') },
    ],
  });
  it('buildAllData carries tags, behaviours, subkinds, practice, exposure, chat counts', () => {
    expect(extra.notes[0].thoughtTags).toEqual(['catastrophising']);
    expect(extra.notes[0].behaviors).toEqual(['slow breathing']);
    expect(extra.notes.find((n) => n.kind === 'faith')?.subkind).toBe('gratitude');
    expect(extra.notes.find((n) => n.kind === 'reflection')?.subkind).toBe('weekly');
    expect(extra.practice).toHaveLength(2);
    expect(extra.exposure[0].attempts).toHaveLength(1);
    expect(extra.chatDays).toEqual([
      { date: '2026-11-01', user: 1, assistant: 0 },
      { date: '2026-12-20', user: 1, assistant: 1 },
    ]);
    // Chat content can never be present: only date/user/assistant keys.
    expect(Object.keys(extra.chatDays[0]).sort()).toEqual(['assistant', 'date', 'user']);
  });
  it('period filter applies to every source including chat and exposure attempts', () => {
    const week = filterAllData(extra, '2026-12-18', '2026-12-24');
    expect(week.chatDays).toHaveLength(1);
    expect(week.practice).toHaveLength(2);
    expect(week.exposure[0].attempts).toHaveLength(1);
    const before = filterAllData(extra, '2026-12-01', '2026-12-10');
    expect(before.practice).toHaveLength(0);
    expect(before.exposure).toHaveLength(0);
  });
  it('narrative mentions practice, exposure, tags, behaviours, sleep quality, chat disclosure', () => {
    const c = mk('2026-12-20', { followUps: { games: 'Night' } });
    const week = filterAllData(extra, '2026-12-18', '2026-12-24');
    const n = buildNarrative({ d: aggregate([c], 7), extra: week, daysInPeriod: 7, checkins: [c] }, 'en');
    const all = Object.values(n).flat().join(' ');
    expect(all).toContain('2 practice sessions');
    expect(all).toContain('exposure-ladder steps');
    expect(all).toContain('catastrophising');
    expect(all).toContain('slow breathing');
    expect(all).toContain('great (1)');
    expect(all).toContain('chat content is never used');
    expect(all).toContain('Follow-up answers');
    expect(n.overview.length).toBeGreaterThan(1);
    expect(n.patterns.length).toBeGreaterThan(0);
    expect(n.gaps.length).toBeGreaterThan(0);
    expect(n.strengths.length).toBeGreaterThan(0);
    expect(n.nextSteps.length).toBeGreaterThan(0);
  });
  it('next steps differ with the data (no static WOOP for everyone)', () => {
    const shortSleep = [mk('2026-12-20', { sleepHours: 5 }), mk('2026-12-21', { sleepHours: 5 })];
    const a = buildNarrative({ d: aggregate(shortSleep, 7), extra: emptyAllData(), daysInPeriod: 7, checkins: shortSleep }, 'en').nextSteps.join(' ');
    const b = buildNarrative({ d: aggregate(shortSleep, 7), extra: filterAllData(extra, '2026-12-18', '2026-12-24'), daysInPeriod: 7, checkins: shortSleep }, 'en').nextSteps.join(' ');
    expect(a).toContain('a little more sleep');
    expect(b).toContain('Stand outside shop');
    expect(a).not.toBe(b);
    expect(a).not.toContain('one calmer week');
  });
});

describe('CSV respects the selected period', () => {
  it('window filters check-ins and every section', () => {
    const extra = buildAllData({
      faithNotes: [
        { kind: 'note', text: 'in period', createdAt: ms('2026-12-20') },
        { kind: 'note', text: 'out of period', createdAt: ms('2026-11-01') },
      ],
      practiceSessions: [{ techniqueId: 'x', kind: 'technique', minutes: 5, createdAt: ms('2026-11-01') }],
      chatMessages: [{ role: 'user', createdAt: ms('2026-12-20') }],
    });
    const csv = allDataToCsv([mk('2026-12-20'), mk('2026-11-01')], extra, { start: '2026-12-18', end: '2026-12-24' });
    expect(csv).toContain('# period,2026-12-18,2026-12-24');
    expect(csv).toContain('in period');
    expect(csv).not.toContain('out of period');
    expect(csv).not.toContain('2026-11-01');
    expect(csv).toContain('# practice_sessions');
    expect(csv).toContain('# chat_counts_only_no_content');
    expect(csv).toContain('2026-12-20,1,0');
  });
});

describe('charts by real date, yearly aggregation, sleep not clipped', () => {
  it('trend x positions follow calendar gaps, not row index', () => {
    const { points } = trendPoints(
      [mk('2026-12-18', { mood: 5 }), mk('2026-12-24', { mood: 7 })],
      (c) => c.mood, { start: '2026-12-18', end: '2026-12-24' },
    );
    expect(points.map((p) => p.date)).toEqual(['2026-12-18', '2026-12-24']);
  });
  it('yearly span buckets monthly (≤12 points) and stacked rows ≤12', () => {
    const days = Array.from({ length: 365 }, (_, i) => {
      const date = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      return mk(date, {
        sleepHours: 11,
        timeStructuring: { wakingMinutes: 780, allocations: { withdrawal: 60, rituals: 60, pastimes: 120, activities: 300, games: 60, intimacy: 60 } },
      });
    });
    const { points, monthly } = trendPoints(days, (c) => c.sleepHours, { start: '2026-01-01', end: '2026-12-31' });
    expect(monthly).toBe(true);
    expect(points.length).toBeLessThanOrEqual(12);
    expect(points[0].value).toBe(11); // >10h kept, not clipped
    expect(stackedRows(days).length).toBeLessThanOrEqual(12);
  });
});

describe('ReportView states', () => {
  it('period-empty: honest empty state, no print button, no zero report', () => {
    render(<ReportView checkins={[mk('2026-11-01')]} period="week" lang="en" endDate="2026-12-24" />);
    expect(screen.getByText(/No data was logged in this period/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Print/ })).toBeNull();
    expect(screen.queryByText(/Mental Health Self-Reflection Report/)).toBeNull();
  });
  it('loading and error render no partial report', () => {
    const { rerender } = render(<ReportView checkins={[mk('2026-12-24')]} period="week" lang="en" endDate="2026-12-24" status="loading" />);
    expect(screen.getByText(/Loading your data/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Print/ })).toBeNull();
    rerender(<ReportView checkins={[mk('2026-12-24')]} period="week" lang="en" endDate="2026-12-24" status="error" />);
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Print/ })).toBeNull();
  });
  it('guest with no data gets the guest empty state; guest with data gets a note', () => {
    const { rerender } = render(<ReportView checkins={[]} period="week" lang="en" endDate="2026-12-24" status="guest" />);
    expect(screen.getByText(/browsing as a guest/)).toBeInTheDocument();
    rerender(<ReportView checkins={[mk('2026-12-24')]} period="week" lang="en" endDate="2026-12-24" status="guest" />);
    expect(screen.getByText(/Guest report/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Print/ })).toBeInTheDocument();
  });
  it('Bangla footer follows lang; sources box discloses chat count-only', () => {
    const extra = buildAllData({ chatMessages: [{ role: 'user', createdAt: ms('2026-12-24') }] });
    const { container } = render(<ReportView checkins={[mk('2026-12-24')]} period="week" lang="bn" endDate="2026-12-24" extra={extra} />);
    expect(container.querySelector('style')?.textContent).toContain('আত্ম-পর্যবেক্ষণ প্রতিবেদন · পৃষ্ঠা');
    expect(container.textContent).toContain('চ্যাট শুধু বার্তার সংখ্যা হিসেবে আছে');
    expect(container.textContent).not.toContain('approach days: 0');
  });
  it('no hard-coded approach 0 or static WOOP in English report', () => {
    const { container } = render(<ReportView checkins={[mk('2026-12-24')]} period="week" lang="en" endDate="2026-12-24" />);
    expect(container.textContent).not.toContain('approach days: 0');
    expect(container.textContent).not.toContain('Wish: one calmer week');
    expect(container.textContent).toContain('Sources — what is included and excluded');
    expect(container.textContent).toContain('999 in Bangladesh');
  });
});
