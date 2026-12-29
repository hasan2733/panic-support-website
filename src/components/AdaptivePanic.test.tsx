import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  addCopingEntry,
  clearCopingFeedbackCache,
  legacyAdaptiveFeedbackStorageKey,
  readCopingFeedbackAsync,
  readCopingFeedbackStateAsync,
} from '../lib/copingFeedback';
import AdaptivePanic from './AdaptivePanic';

vi.mock('../context/AuthContext', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../context/AuthContext')>();
  return {
    ...actual,
    useAuth: () => ({
      user: null,
      loading: false,
      authError: null,
      logOut: vi.fn(),
    }),
  };
});

const wrap = (node: React.ReactNode) =>
  render(
    <AuthProvider>
      <LanguageProvider>{node}</LanguageProvider>
    </AuthProvider>,
  );

beforeAll(() => installFakeIndexedDb());
beforeEach(() => {
  localStorage.clear();
  clearCopingFeedbackCache(null);
  clearCopingFeedbackCache('user-a');
});

describe('AdaptivePanic', () => {
  it('keeps 999 prominent and suggests with visible reasons', () => {
    wrap(<AdaptivePanic />);
    expect(screen.getByRole('link', { name: /dial 999 now/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Panicky' }));
    fireEvent.click(screen.getByRole('button', { name: 'Things feel unreal' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Show suggestions for me' }),
    );
    expect(screen.getByText(/1\. 5-4-3-2-1 grounding/)).toBeInTheDocument();
    // Why-this-tool panel (#438): expandable reasons + honest basis.
    expect(screen.getAllByText(/Why this tool\?/).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/not a diagnosis or medical advice/).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText(/nothing here is a diagnosis or treatment/),
    ).toBeInTheDocument();
  });

  it('warns call-999-first for chest pain before suggestions', () => {
    wrap(<AdaptivePanic />);
    fireEvent.click(screen.getByRole('button', { name: 'Chest pain' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/call 999 first/i);
  });

  it('optional choices work and non-breathing preference hides breathing', () => {
    wrap(<AdaptivePanic preferNonBreathing />);
    fireEvent.click(screen.getByRole('button', { name: 'Anxious' }));
    fireEvent.click(screen.getByRole('button', { name: /More choices/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Very strong' }));
    fireEvent.click(screen.getByRole('button', { name: 'On transport' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Show suggestions for me' }),
    );
    expect(screen.queryByText(/Slow breathing/)).not.toBeInTheDocument();
  });

  it('start shows steps, opens the full tool, and the tap persists as a coping entry', async () => {
    const onOpenTool = vi.fn();
    wrap(
      <AdaptivePanic
        canUsePersonalData
        scope="user-a"
        onOpenTool={onOpenTool}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Panicky' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Show suggestions for me' }),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Start this' })[0]);
    expect(screen.getByText(/Name 5 things you can see/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Helped' }));
    expect(screen.getByRole('status')).toHaveTextContent(/next time/);
    await waitFor(async () => {
      expect(await readCopingFeedbackAsync('user-a')).toHaveLength(1);
    });
    const [entry] = await readCopingFeedbackAsync('user-a');
    expect(entry).toMatchObject({
      techniqueId: 'grounding-54321',
      kind: 'technique',
      distressBefore: null,
      distressAfter: null,
      helpful: 'yes',
      source: 'panic-adaptive',
    });
    // Guest scope does not see the account's entry.
    expect(await readCopingFeedbackAsync(null)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Open the full tool' }));
    expect(onOpenTool).toHaveBeenCalledWith('ground');
  });

  it('past helped entries and legacy counts give the helped-before reason', async () => {
    await addCopingEntry('user-a', {
      techniqueId: 'grounding-54321',
      kind: 'technique',
      distressBefore: null,
      distressAfter: null,
      helpful: 'yes',
      source: 'panic-adaptive',
    });
    localStorage.setItem(
      legacyAdaptiveFeedbackStorageKey('user-a'),
      JSON.stringify({ 'grounding-54321': { helped: 3, notHelped: 0 } }),
    );
    clearCopingFeedbackCache('user-a');
    wrap(<AdaptivePanic canUsePersonalData scope="user-a" />);
    // Migration lands asynchronously (legacy key removed last,
    // after the changed-event refresh); then rank.
    await waitFor(() => {
      expect(
        localStorage.getItem(legacyAdaptiveFeedbackStorageKey('user-a')),
      ).toBeNull();
    });
    const state = await readCopingFeedbackStateAsync('user-a');
    expect(state.legacyCounts).toEqual({
      'grounding-54321': { helped: 3, notHelped: 0 },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Panicky' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Show suggestions for me' }),
    );
    expect(await screen.findByText(/helped you before/)).toBeInTheDocument();
  });

  it('medical-first: chest pain pauses suggestions and puts Call 999 in the alert', () => {
    wrap(<AdaptivePanic canUsePersonalData />);
    fireEvent.click(screen.getByRole('button', { name: 'Anxious' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Show suggestions for me' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Chest pain' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/call 999 first/i);
    expect(screen.getByRole('link', { name: /Call 999 now/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
    expect(screen.queryByText(/Slow breathing/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Start this' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Show suggestions for me' }),
    ).not.toBeInTheDocument();
  });

  it('PIN-locked view (gate off) neither reads nor writes personal feedback', async () => {
    // Account has helped history + an unmigrated legacy key; the
    // gate-off rendering must not read, write, or even migrate it.
    await addCopingEntry('user-a', {
      techniqueId: 'grounding-54321',
      kind: 'technique',
      distressBefore: null,
      distressAfter: null,
      helpful: 'yes',
      source: 'panic-adaptive',
    });
    const legacyRaw = JSON.stringify({
      'grounding-54321': { helped: 10, notHelped: 0 },
    });
    localStorage.setItem(legacyAdaptiveFeedbackStorageKey('user-a'), legacyRaw);
    clearCopingFeedbackCache('user-a');
    wrap(<AdaptivePanic scope="user-a" />);
    fireEvent.click(screen.getByRole('button', { name: 'Panicky' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Show suggestions for me' }),
    );
    expect(screen.queryByText(/helped you before/)).not.toBeInTheDocument();
    expect(screen.getByText(/not saved/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Start this' })[0]);
    fireEvent.click(screen.getByRole('button', { name: "Didn't help" }));
    expect(screen.getByRole('status')).toHaveTextContent(/not saved/);
    // Nothing written, nothing migrated.
    expect(
      localStorage.getItem(legacyAdaptiveFeedbackStorageKey('user-a')),
    ).toBe(legacyRaw);
    const state = await readCopingFeedbackStateAsync('user-a');
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0].helpful).toBe('yes');
  });

  it("didn't-help does not vanish the started card or its thank-you", () => {
    wrap(<AdaptivePanic canUsePersonalData />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Show suggestions for me' }),
    );
    // No input: slow-breathing / grounding / orient-here; start the third.
    fireEvent.click(screen.getAllByRole('button', { name: 'Start this' })[2]);
    expect(
      screen.getByText(/Say your name, where you are/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Didn't help" }));
    expect(screen.getByText(/3\. Where am I\?/)).toBeInTheDocument();
    expect(
      screen.getByText(/Say your name, where you are/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/next time/);
  });

  it('does not re-ask for a technique settled by the coping capture, and reports answers', () => {
    const onFeedbackGiven = vi.fn();
    wrap(
      <AdaptivePanic
        canUsePersonalData
        suppressedFeedbackIds={new Set(['grounding-54321'])}
        onFeedbackGiven={onFeedbackGiven}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Panicky' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Show suggestions for me' }),
    );
    // First card is grounding — already rated via capture, no prompt.
    fireEvent.click(screen.getAllByRole('button', { name: 'Start this' })[0]);
    expect(screen.queryByText(/Did this help/)).not.toBeInTheDocument();
    // Another technique still asks, and answering reports it so the
    // capture prompt stays suppressed for that id too.
    fireEvent.click(screen.getAllByRole('button', { name: 'Start this' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Helped' }));
    expect(onFeedbackGiven).toHaveBeenCalledTimes(1);
    expect(onFeedbackGiven).not.toHaveBeenCalledWith('grounding-54321');
  });

  it('renders in Bangla when the language is Bangla', () => {
    localStorage.setItem('psw_language', 'bn');
    wrap(<AdaptivePanic />);
    expect(screen.getByRole('link', { name: /999 ডায়াল করুন/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
    fireEvent.click(screen.getByRole('button', { name: 'প্যানিক লাগছে' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'আমার জন্য পরামর্শ দেখান' }),
    );
    expect(screen.getByText(/এই মুহূর্তের জন্য পরামর্শ/)).toBeInTheDocument();
    expect(screen.getAllByText(/কেন এই টুলটি\?/).length).toBeGreaterThan(0);
  });
});
