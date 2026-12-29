import { beforeEach, describe, expect, it } from 'vitest';
import {
  LOCAL_ONLY_STORE_IDS,
  LOCAL_STORES,
  exportLocalData,
} from '../../lib/dataStores';
import {
  DAY_JOURNEY_COPY,
  DAY_JOURNEY_DAYS,
  clearDayJourneyProgress,
  completeJourneyDay,
  dayAvailability,
  dayJourneyStorageKey,
  dayJourneyViewModel,
  emptyDayJourneyProgress,
  journeyDayFor,
  mayOfferDayJourney,
  parseDayJourneyProgress,
  pauseDayJourney,
  readDayJourneyProgress,
  recordDayCheckIn,
  resumeDayJourney,
  setDayHomeworkDone,
  startDayJourney,
  writeDayJourneyProgress,
  type BilingualText,
} from './dayJourney';

const allBilingual = (): BilingualText[] => {
  const texts: BilingualText[] = Object.values(DAY_JOURNEY_COPY);
  for (const day of DAY_JOURNEY_DAYS) {
    texts.push(
      day.theme,
      day.focus,
      day.checkInPrompt,
      day.exercise.title,
      ...day.exercise.steps,
      day.homework.title,
      day.homework.instruction,
      day.closing,
    );
  }
  return texts;
};

describe('day journey content (Day 1–7 + ongoing)', () => {
  it('has seven distinct themed days, each with check-in, exercise, homework', () => {
    expect(DAY_JOURNEY_DAYS).toHaveLength(7);
    expect(DAY_JOURNEY_DAYS.map((d) => d.day)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(new Set(DAY_JOURNEY_DAYS.map((d) => d.id)).size).toBe(7);
    expect(new Set(DAY_JOURNEY_DAYS.map((d) => d.theme.en)).size).toBe(7);
    for (const day of DAY_JOURNEY_DAYS) {
      expect(day.checkInPrompt.en.length).toBeGreaterThan(10);
      expect(day.checkInPrompt.bn.length).toBeGreaterThan(10);
      expect(day.exercise.steps.length).toBeGreaterThanOrEqual(3);
      expect(day.exercise.minutes).toBeGreaterThan(0);
      expect(day.exercise.minutes).toBeLessThanOrEqual(10);
      expect(day.homework.instruction.en.length).toBeGreaterThan(10);
      expect(day.homework.minutes).toBeGreaterThan(0);
    }
  });

  it('Day 8+ revisits the seven themes in order, with no finish line', () => {
    expect(journeyDayFor(8)).toMatchObject({
      day: 8,
      cycleDay: 1,
      isOngoing: true,
    });
    expect(journeyDayFor(8).content.id).toBe(DAY_JOURNEY_DAYS[0].id);
    expect(journeyDayFor(14).content.id).toBe(DAY_JOURNEY_DAYS[6].id);
    expect(journeyDayFor(15).content.id).toBe(DAY_JOURNEY_DAYS[0].id);
    expect(journeyDayFor(7).isOngoing).toBe(false);
    expect(journeyDayFor(0).day).toBe(1);
  });

  it('Bengali copy uses formal আপনি, never তুমি/তুই forms', () => {
    for (const text of allBilingual()) {
      expect(text.bn, text.en).not.toMatch(/তুমি|তোমার|তোমাকে|তুই|তোর|তোকে/);
      // Bengali script present in every BN string.
      expect(text.bn, text.en).toMatch(/[\u0980-\u09FF]/);
    }
    expect(DAY_JOURNEY_COPY.disclaimer.bn).toContain('আপনি');
    expect(DAY_JOURNEY_DAYS[0].focus.bn).toContain('আপনার');
  });

  it('makes no diagnosis/treatment claim and adds no emergency number', () => {
    expect(DAY_JOURNEY_COPY.disclaimer.en).toContain('not counselling');
    expect(DAY_JOURNEY_COPY.disclaimer.en).toContain(
      'cannot diagnose or treat',
    );
    expect(DAY_JOURNEY_COPY.disclaimer.bn).toContain('কাউন্সেলিং নয়');
    expect(DAY_JOURNEY_COPY.disclaimer.bn).toContain(
      'নির্ণয় বা চিকিৎসা করতে পারে না',
    );
    const everything = allBilingual()
      .flatMap((text) => [text.en, text.bn])
      .join('\n');
    // The companion screen owns exactly one 999 + Kaan pill; the
    // journey copy must not duplicate either number.
    expect(everything).not.toContain('999');
    expect(everything).not.toContain('09612');
    expect(everything.toLowerCase()).not.toMatch(
      /\bcure\b|treatment plan|\bpatient\b|you have (panic|anxiety) disorder|will (fix|heal) you/,
    );
  });

  it('Day 4 small-step work is limited to safe, ordinary situations', () => {
    const day4 = DAY_JOURNEY_DAYS[3];
    const text = [
      day4.focus.en,
      ...day4.exercise.steps.map((s) => s.en),
      day4.homework.instruction.en,
    ].join(' ');
    expect(text).toContain('safe, ordinary');
    expect(text).toContain('Skip anything unsafe');
    expect(text).toContain('overwhelming, stop');
  });
});

describe('day journey progress flow', () => {
  it('completing a day advances; same-day next day is a soft tomorrow', () => {
    let progress = startDayJourney(emptyDayJourneyProgress(), '2026-12-28');
    expect(progress.startedOn).toBe('2026-12-28');
    expect(dayAvailability(progress, 1, '2026-12-28')).toBe('ready');
    expect(dayAvailability(progress, 2, '2026-12-28')).toBe('locked');

    progress = recordDayCheckIn(
      progress,
      1,
      { mood: 4, tension: 7, sleep: 5 },
      '2026-12-28',
    );
    progress = setDayHomeworkDone(progress, 1, true, '2026-12-28');
    progress = completeJourneyDay(progress, 1, '2026-12-28');

    expect(progress.completedDays).toEqual([1]);
    expect(progress.currentDay).toBe(2);
    expect(progress.checkIns['1']).toEqual({
      date: '2026-12-28',
      mood: 4,
      tension: 7,
      sleep: 5,
    });
    expect(progress.homeworkDone['1']).toBe(true);
    expect(dayAvailability(progress, 1, '2026-12-28')).toBe('revisit');
    expect(dayAvailability(progress, 2, '2026-12-28')).toBe('tomorrow');
    expect(dayAvailability(progress, 2, '2026-12-29')).toBe('ready');
  });

  it('missed days never reset progress and there is no streak to lose', () => {
    let progress = completeJourneyDay(
      emptyDayJourneyProgress(),
      1,
      '2026-12-01',
    );
    // Returning three weeks later: still on Day 2, ready immediately.
    expect(dayAvailability(progress, 2, '2026-12-22')).toBe('ready');
    progress = completeJourneyDay(progress, 2, '2026-12-22');
    expect(progress.currentDay).toBe(3);
    expect(progress.completedDays).toEqual([1, 2]);
  });

  it('cannot skip ahead, double-complete, or record future days', () => {
    const fresh = emptyDayJourneyProgress();
    expect(completeJourneyDay(fresh, 3, '2026-12-28')).toEqual(fresh);
    expect(recordDayCheckIn(fresh, 2, { mood: 5 }, '2026-12-28')).toEqual(
      fresh,
    );
    expect(setDayHomeworkDone(fresh, 2, true, '2026-12-28')).toEqual(fresh);

    const afterDay1 = completeJourneyDay(fresh, 1, '2026-12-28');
    // Revisiting/completing Day 1 again never double-counts.
    expect(completeJourneyDay(afterDay1, 1, '2026-12-29')).toEqual(afterDay1);
    // But check-in/homework for a completed day can still be updated.
    const updated = setDayHomeworkDone(afterDay1, 1, true, '2026-12-29');
    expect(updated.homeworkDone['1']).toBe(true);
    expect(updated.currentDay).toBe(2);
  });

  it('check-in ratings are optional and clamped to 0–10', () => {
    const progress = recordDayCheckIn(
      emptyDayJourneyProgress(),
      1,
      { mood: 99, tension: -4 },
      '2026-12-28',
    );
    expect(progress.checkIns['1']).toEqual({
      date: '2026-12-28',
      mood: 10,
      tension: 0,
    });
    // A day can be completed with no check-in and no homework at all.
    const done = completeJourneyDay(emptyDayJourneyProgress(), 1, '2026-12-28');
    expect(done.currentDay).toBe(2);
  });

  it('pause blocks the current day, resume restores it, revisit still works', () => {
    let progress = completeJourneyDay(
      emptyDayJourneyProgress(),
      1,
      '2026-12-28',
    );
    progress = pauseDayJourney(progress);
    expect(dayAvailability(progress, 2, '2026-12-29')).toBe('paused');
    expect(dayAvailability(progress, 1, '2026-12-29')).toBe('revisit');
    progress = resumeDayJourney(progress);
    expect(dayAvailability(progress, 2, '2026-12-29')).toBe('ready');
  });

  it('never offered during crisis, medical or panic-guide states', () => {
    expect(
      mayOfferDayJourney({
        crisisActive: false,
        medicalActive: false,
        guideActive: false,
      }),
    ).toBe(true);
    expect(
      mayOfferDayJourney({
        crisisActive: true,
        medicalActive: false,
        guideActive: false,
      }),
    ).toBe(false);
    expect(
      mayOfferDayJourney({
        crisisActive: false,
        medicalActive: true,
        guideActive: false,
      }),
    ).toBe(false);
    expect(
      mayOfferDayJourney({
        crisisActive: false,
        medicalActive: false,
        guideActive: true,
      }),
    ).toBe(false);
  });
});

describe('day journey storage (guest / signed-in rules)', () => {
  beforeEach(() => localStorage.clear());

  it('guest uses the base key; signed-in is scoped and never adopts guest', () => {
    const guest = completeJourneyDay(
      emptyDayJourneyProgress(),
      1,
      '2026-12-28',
    );
    writeDayJourneyProgress(guest);
    expect(dayJourneyStorageKey()).toBe('psw_companion_day_journey_v1');
    expect(dayJourneyStorageKey('uid-1')).toBe(
      'psw_companion_day_journey_v1_uid-1',
    );
    expect(readDayJourneyProgress()).toEqual(guest);
    // Signing in must not adopt the guest journey into the account.
    expect(readDayJourneyProgress('uid-1')).toEqual(emptyDayJourneyProgress());

    const account = completeJourneyDay(
      completeJourneyDay(emptyDayJourneyProgress(), 1, '2026-12-28'),
      2,
      '2026-12-29',
    );
    writeDayJourneyProgress(account, 'uid-1');
    expect(readDayJourneyProgress('uid-1').currentDay).toBe(3);
    expect(readDayJourneyProgress('uid-2')).toEqual(emptyDayJourneyProgress());
    // Guest progress is untouched by account progress.
    expect(readDayJourneyProgress().currentDay).toBe(2);
  });

  it('clearing one scope leaves the other scope intact', () => {
    writeDayJourneyProgress(
      completeJourneyDay(emptyDayJourneyProgress(), 1, '2026-12-28'),
    );
    writeDayJourneyProgress(
      completeJourneyDay(emptyDayJourneyProgress(), 1, '2026-12-28'),
      'uid-1',
    );
    clearDayJourneyProgress('uid-1');
    expect(readDayJourneyProgress('uid-1')).toEqual(emptyDayJourneyProgress());
    expect(readDayJourneyProgress().currentDay).toBe(2);
  });

  it('corrupt or hostile stored data is sanitised, never trusted', () => {
    localStorage.setItem('psw_companion_day_journey_v1', '{not json');
    expect(readDayJourneyProgress()).toEqual(emptyDayJourneyProgress());

    const parsed = parseDayJourneyProgress({
      version: 99,
      startedOn: 'yesterday',
      currentDay: 50,
      completedDays: [1, 1, 2, -3, 'x', 99999],
      checkIns: {
        1: {
          date: '2026-12-28',
          mood: 5,
          tension: 42,
          note: 'free text must not survive',
        },
        2: { date: 'not-a-date', mood: 5 },
      },
      homeworkDone: { 1: true, 2: 'yes' },
      lastCompletedOn: '2026-12-28',
      paused: 'yes',
    });
    expect(parsed.completedDays).toEqual([1, 2]);
    expect(parsed.currentDay).toBe(3); // derived, stored 50 ignored
    expect(parsed.startedOn).toBeNull();
    expect(parsed.checkIns).toEqual({ 1: { date: '2026-12-28', mood: 5 } });
    expect(parsed.homeworkDone).toEqual({ 1: true });
    expect(parsed.paused).toBe(false);
    expect(JSON.stringify(parsed)).not.toContain('free text');
  });

  it('registered local-only and non-exportable, cleared on wipe/logout', async () => {
    const store = LOCAL_STORES.find((s) => s.id === 'companionDayJourney')!;
    expect(store).toBeTruthy();
    expect(store.exportable).toBe(false);
    expect(store.clearOnWipe).toBe(true);
    expect(store.clearOnLogout).toBe(true);
    expect(LOCAL_ONLY_STORE_IDS).toContain('companionDayJourney');

    writeDayJourneyProgress(
      recordDayCheckIn(emptyDayJourneyProgress(), 1, { mood: 3 }, '2026-12-28'),
      'uid-1',
    );
    const exported = JSON.stringify(await exportLocalData('uid-1'));
    expect(exported).not.toContain('companionDayJourney');
    expect(exported).not.toContain('psw_companion_day_journey');
  });
});

describe('day journey view model (minimal UI surface)', () => {
  it('localises EN and BN (আপনি) with disclaimer and availability', () => {
    const progress = emptyDayJourneyProgress();
    const en = dayJourneyViewModel(progress, 'en', '2026-12-28');
    expect(en.dayLabel).toBe('Day 1 of 7');
    expect(en.theme).toBe('Noticing your pattern');
    expect(en.availability).toBe('ready');
    expect(en.disclaimer).toContain('cannot diagnose or treat');
    expect(en.exercise.steps).toHaveLength(3);

    const bn = dayJourneyViewModel(progress, 'bn', '2026-12-28');
    expect(bn.dayLabel).toBe('দিন ১ / ৭');
    expect(bn.theme).toBe('আপনার ধাঁচটি লক্ষ করা');
    expect(bn.disclaimer).toContain('আপনি');
    expect(bn.homework.done).toBe(false);
  });

  it('ongoing Day 9 revisits the Day 2 theme in both languages', () => {
    let progress = emptyDayJourneyProgress();
    for (let day = 1; day <= 8; day += 1) {
      progress = completeJourneyDay(
        progress,
        day,
        `2026-12-${String(day).padStart(2, '0')}`,
      );
    }
    expect(progress.currentDay).toBe(9);
    const en = dayJourneyViewModel(progress, 'en', '2026-12-09');
    expect(en).toMatchObject({
      day: 9,
      cycleDay: 2,
      isOngoing: true,
      completedCount: 8,
    });
    expect(en.dayLabel).toBe('Day 9 · revisiting Day 2');
    expect(en.theme).toBe(DAY_JOURNEY_DAYS[1].theme.en);
    expect(dayJourneyViewModel(progress, 'bn', '2026-12-09').dayLabel).toBe(
      'দিন ৯ · দিন ২-এর বিষয় আবার',
    );
  });
});

describe('day journey chat context (privacy-safe subset)', () => {
  it('exposes ids/flags only, never scores or dates', async () => {
    const { dayJourneyChatContext, startDayJourney, recordDayCheckIn, setDayHomeworkDone } =
      await import('./dayJourney');
    expect(dayJourneyChatContext(emptyDayJourneyProgress())).toBeNull();
    let progress = startDayJourney(emptyDayJourneyProgress(), '2026-12-29');
    progress = recordDayCheckIn(progress, 1, { mood: 3, tension: 8, sleep: 2 }, '2026-12-29');
    progress = setDayHomeworkDone(progress, 1, true, '2026-12-29');
    const ctx = dayJourneyChatContext(progress);
    expect(ctx).toMatchObject({ day: 1, checkInDone: true, homeworkDone: true, paused: false });
    expect(JSON.stringify(ctx)).not.toMatch(/mood|tension|sleep|2026/);
  });
});
