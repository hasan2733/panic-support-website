import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AuthProvider } from '../../context/AuthContext';
import { AppearanceProvider } from '../../context/AppearanceContext';
import { LanguageProvider } from '../../i18n/LanguageContext';
import { TECHNIQUES } from '../../data/techniques';
import { MEDITATIONS } from '../../data/meditations';
import {
  LOCAL_STORES,
  __resetActiveDataScopeForTests,
  clearLocalData,
  exportLocalData,
  importLocalData,
  validateBackup,
} from '../../lib/dataStores';
import { isKnownAppRoute, wantsSkillsPathDeepLink } from '../../lib/appRoutes';
import { CALM_SKILLS_DAYS, TOTAL_SKILL_DAYS } from './calmSkillsContent';
import {
  CALM_SKILLS_STORAGE_KEY_BASE,
  calmSkillsStorageKey,
  completeDay,
  emptyCalmSkillsState,
  getCurrentDay,
  getDayReflection,
  getDayStatus,
  getProgressSummary,
  isDayCompleted,
  isDayUnlocked,
  mergeCalmSkillsStates,
  normalizeCalmSkillsState,
  readCalmSkillsState,
  saveReflection,
  writeCalmSkillsState,
} from './calmSkillsStore';
import CalmSkillsPath from './CalmSkillsPath';

vi.mock('../../context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({ user: null }),
}));

function renderSkillsPath(
  props: React.ComponentProps<typeof CalmSkillsPath> = {},
) {
  return render(
    <AuthProvider>
      <AppearanceProvider>
        <LanguageProvider>
          <CalmSkillsPath {...props} />
        </LanguageProvider>
      </AppearanceProvider>
    </AuthProvider>,
  );
}

describe('Calm Skills Path — content & safety invariants', () => {
  it('defines exactly 14 days with complete EN/BN copy and formal আপনি register', () => {
    expect(TOTAL_SKILL_DAYS).toBe(14);
    expect(CALM_SKILLS_DAYS).toHaveLength(14);
    const informalBn = /তুমি|তোমার|তোমাকে|তোকে|করো|পারো|থামো/;
    const techniqueIds = new Set(TECHNIQUES.map((t) => t.id));
    const meditationIds = new Set(MEDITATIONS.map((m) => m.id));

    CALM_SKILLS_DAYS.forEach((day, idx) => {
      expect(day.day).toBe(idx + 1);
      expect(day.title.en.trim().length).toBeGreaterThan(4);
      expect(day.title.bn.trim().length).toBeGreaterThan(4);
      expect(day.paragraphs.en.length).toBeGreaterThanOrEqual(2);
      expect(day.paragraphs.bn.length).toBeGreaterThanOrEqual(2);
      expect(day.keyTakeaway.en.trim().length).toBeGreaterThan(5);
      expect(day.keyTakeaway.bn.trim().length).toBeGreaterThan(5);
      expect(day.reflectionPrompt.en.trim().length).toBeGreaterThan(5);
      expect(day.reflectionPrompt.bn.trim().length).toBeGreaterThan(5);

      const allBn = [
        day.title.bn,
        day.tagline.bn,
        ...day.paragraphs.bn,
        day.keyTakeaway.bn,
        day.safetyNote?.bn ?? '',
        day.practice.label.bn,
        day.practice.instruction.bn,
        day.reflectionPrompt.bn,
        day.reflectionPlaceholder.bn,
      ].join(' ');
      expect(allBn, `Day ${day.day} must use formal আপনি`).not.toMatch(informalBn);

      const allEn = [
        day.title.en,
        day.tagline.en,
        ...day.paragraphs.en,
        day.keyTakeaway.en,
      ].join(' ');
      expect(allEn).not.toMatch(/\bcure\b|\bguarantee|\bdiagnose you\b|\btake \d+ ?mg\b/i);

      // Every linked practice target must reference a real existing tool.
      if (day.practice.target.kind === 'practice-technique') {
        expect(techniqueIds.has(day.practice.target.techniqueId)).toBe(true);
      } else if (day.practice.target.kind === 'practice-meditation') {
        expect(meditationIds.has(day.practice.target.meditationId)).toBe(true);
      }
    });
  });

  it('keeps Day 7 interoceptive awareness strictly education-only (no unguided exposure)', () => {
    const day7 = CALM_SKILLS_DAYS.find((d) => d.day === 7)!;
    const text = [...day7.paragraphs.en, day7.safetyNote?.en ?? ''].join(' ');
    expect(text).toMatch(/education only/i);
    expect(text).toMatch(/no unguided.*exposure/i);
    expect(day7.safetyNote?.bn).toMatch(/নির্দেশনাহীন এক্সপোজার/);
  });

  it('keeps Kaan Pete Roi accurate on Day 14 (daily 3pm-3am, never free/24-7)', () => {
    const day14 = CALM_SKILLS_DAYS.find((d) => d.day === 14)!;
    expect(day14.paragraphs.en.join(' ')).toContain('09612-119911');
    expect(day14.paragraphs.en.join(' ')).toMatch(/3pm–3am/i);
    expect(day14.safetyNote?.en).toMatch(/not free, not 24\/7/i);
  });
});

describe('Calm Skills Path — unlock, redo, reflection & merge logic', () => {
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
  });

  it('unlocks strictly by completion (not calendar), allows redo, and never punishes missed days', () => {
    let s = emptyCalmSkillsState();
    expect(isDayUnlocked(s, 1)).toBe(true);
    expect(isDayUnlocked(s, 2)).toBe(false);
    expect(getDayStatus(s, 1)).toBe('current');
    expect(getDayStatus(s, 2)).toBe('locked');
    expect(getCurrentDay(s)).toBe(1);

    // Locked day cannot be completed out of order.
    expect(completeDay(s, 2, 'skip', 1000)).toBe(s);

    // Complete Day 1 → Day 2 unlocks immediately.
    s = completeDay(s, 1, 'Alarm felt familiar', 1000);
    expect(isDayCompleted(s, 1)).toBe(true);
    expect(isDayUnlocked(s, 2)).toBe(true);
    expect(getDayStatus(s, 1)).toBe('done');
    expect(getDayStatus(s, 2)).toBe('current');
    expect(getCurrentDay(s)).toBe(2);
    expect(s.completedDays['1'].redoCount).toBe(0);

    // Simulated 60-day gap ("missed days") never locks or resets progress.
    const sixtyDaysLater = 1000 + 60 * 86_400_000;
    s = completeDay(s, 1, 'Revisited gently', sixtyDaysLater);
    expect(isDayUnlocked(s, 2)).toBe(true);
    expect(s.completedDays['1'].completedAt).toBe(1000);
    expect(s.completedDays['1'].redoCount).toBe(1);
    expect(getDayReflection(s, 1)).toBe('Revisited gently');

    // Saving a reflection alone keeps Day 2 incomplete.
    s = saveReflection(s, 2, 'Longer exhale felt calm', sixtyDaysLater + 10);
    expect(isDayCompleted(s, 2)).toBe(false);
    expect(getDayReflection(s, 2)).toBe('Longer exhale felt calm');
  });

  it('tracks summary across all 14 days and sets currentDay to null when all done', () => {
    let s = emptyCalmSkillsState();
    for (let d = 1; d <= 14; d += 1) {
      s = completeDay(s, d, `Note ${d}`, 1000 + d);
    }
    const summary = getProgressSummary(s);
    expect(summary).toEqual({
      completedCount: 14,
      totalDays: 14,
      percent: 100,
      allDone: true,
      currentDay: null,
    });
  });

  it('normalizes corrupt payloads and union-merges without losing completed days', () => {
    const clean = normalizeCalmSkillsState({
      v: 1,
      completedDays: {
        '1': { completedAt: 500, reflection: 'ok', redoCount: 1 },
        '99': { completedAt: 500, reflection: 'bad', redoCount: 0 },
        '2': { completedAt: -1, reflection: 'bad', redoCount: 0 },
      },
      reflections: { '2': 'draft', '0': 'invalid' },
      updatedAt: 500,
      lastOpenedDay: 2,
    });
    expect(Object.keys(clean.completedDays)).toEqual(['1']);
    expect(clean.reflections).toEqual({ '2': 'draft' });

    let remote = completeDay(emptyCalmSkillsState(), 1, 'from phone', 100);
    remote = completeDay(remote, 2, 'day 2 phone', 200);
    const local = completeDay(
      completeDay(emptyCalmSkillsState(), 1, 'from laptop', 300),
      1,
      'redo laptop',
      400,
    );
    const merged = mergeCalmSkillsStates(local, remote);
    expect(isDayCompleted(merged, 1)).toBe(true);
    expect(isDayCompleted(merged, 2)).toBe(true);
    expect(merged.completedDays['1'].redoCount).toBe(1);
    expect(merged.completedDays['1'].completedAt).toBe(100);
    expect(getDayReflection(merged, 1)).toBe('redo laptop');
  });
});

describe('Calm Skills Path — dataStores registration, export, import & wipe', () => {
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
  });

  it('registers calmSkillsPath with scoped keys, exportable, wipe & logout clear', () => {
    const store = LOCAL_STORES.find((s) => s.id === 'calmSkillsPath');
    expect(store).toBeDefined();
    expect(store?.key(null)).toBe(`${CALM_SKILLS_STORAGE_KEY_BASE}_guest`);
    expect(store?.key('uid-123')).toBe(`${CALM_SKILLS_STORAGE_KEY_BASE}_uid-123`);
    expect(store?.key(null)).toBe(calmSkillsStorageKey(null));
    expect(store?.exportable).toBe(true);
    expect(store?.clearOnWipe).toBe(true);
    expect(store?.clearOnLogout).toBe(true);
  });

  it('exports, validates, merges on import, and wipes cleanly', async () => {
    const seeded = completeDay(emptyCalmSkillsState(), 1, 'Saved thought', 1000);
    writeCalmSkillsState(seeded, null);

    const exported = await exportLocalData(null);
    expect(exported.calmSkillsPath).toEqual(seeded);

    // Rejects invalid day keys.
    expect(() =>
      validateBackup({
        schemaVersion: 2,
        exportedAt: 123,
        firestore: {},
        local: {
          calmSkillsPath: {
            v: 1,
            completedDays: { '15': { completedAt: 1, reflection: '', redoCount: 0 } },
          },
        },
      }),
    ).toThrow();

    // Valid import merges with existing local progress without wiping Day 2.
    const day2Local = completeDay(
      completeDay(emptyCalmSkillsState(), 1, 'local d1', 1500),
      2,
      'kept',
      2000,
    );
    writeCalmSkillsState(day2Local, null);
    const backup = validateBackup({
      schemaVersion: 2,
      exportedAt: 123,
      firestore: {},
      local: { calmSkillsPath: exported.calmSkillsPath },
    });
    await importLocalData(null, backup.local);
    const afterImport = readCalmSkillsState(null);
    expect(isDayCompleted(afterImport, 1)).toBe(true);
    expect(isDayCompleted(afterImport, 2)).toBe(true);

    // Wipe removes it completely.
    await clearLocalData(null, { reason: 'wipe' });
    expect(localStorage.getItem(calmSkillsStorageKey(null))).toBeNull();
  });

  it('recognizes ?skills=1 deep link route', () => {
    expect(wantsSkillsPathDeepLink({ search: '?skills=1' })).toBe(true);
    expect(wantsSkillsPathDeepLink({ search: '?skills=0' })).toBe(false);
    expect(
      isKnownAppRoute(new URL('https://anotherpanicattack.web.app/?skills=1')),
    ).toBe(true);
  });
});

describe('CalmSkillsPath UI', () => {
  beforeEach(() => {
    localStorage.clear();
    __resetActiveDataScopeForTests();
  });

  it('keeps single 999 + Kaan pill, unlocks Day 2 on Day 1 completion, saves reflection, supports redo & practice launch', () => {
    const onOpenPractice = vi.fn();
    renderSkillsPath({ onOpenPractice });

    expect(screen.getAllByRole('link', { name: /999/ })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: /Kaan Pete Roi/i })).toHaveLength(1);

    // Day 2 starts locked.
    expect(
      screen.getByRole('button', { name: /Day 2:.*locked/i }),
    ).toBeDisabled();

    // Open Day 1 lesson.
    fireEvent.click(screen.getByRole('button', { name: /Day 1:.*current/i }));
    expect(
      screen.getByRole('heading', { name: /alarm system/i }),
    ).toBeInTheDocument();

    // Launch existing practice tool.
    fireEvent.click(
      screen.getByRole('button', { name: /Explore the Learning Library/i }),
    );
    expect(onOpenPractice).toHaveBeenCalledWith({ kind: 'tab', tab: 'learn' });

    // Save tiny reflection & mark Day 1 complete.
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'Helpful reminder' } });
    fireEvent.click(screen.getByRole('button', { name: /Save reflection/i }));
    expect(screen.getByText(/Reflection saved/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Mark Day 1 complete/i }));
    expect(screen.getByText(/Day 2 is now unlocked/i)).toBeInTheDocument();

    // Redo increments redo count cleanly.
    fireEvent.click(
      screen.getByRole('button', { name: /Save & finish Day 1 again/i }),
    );
    expect(screen.getByText(/Done \(2×\)/)).toBeInTheDocument();

    // Return to overview and verify Day 2 is unlocked & current.
    fireEvent.click(screen.getByRole('button', { name: /Back to path/i }));
    expect(
      screen.getByRole('button', { name: /Day 2:.*current/i }),
    ).toBeEnabled();
  });

  it('switches cleanly to Bangla and shows summary view when all 14 days are complete', () => {
    let s = emptyCalmSkillsState();
    for (let d = 1; d <= 14; d += 1) {
      s = completeDay(s, d, `Note ${d}`, 1000 + d);
    }
    writeCalmSkillsState(s, null);
    localStorage.setItem('psw_language', 'bn');

    renderSkillsPath();
    expect(screen.getByText('একবারে একটি শান্ত দক্ষতা')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /999/ })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: /কান পেতে রই/i })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'সারাংশ দেখুন' }));
    expect(
      screen.getByText('আপনি ১৪ দিনের পথটি সম্পন্ন করেছেন'),
    ).toBeInTheDocument();
  });
});
