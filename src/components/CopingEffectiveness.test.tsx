import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  CopingCapturePrompt,
  CopingEffectivenessDashboard,
  CopingPreRating,
} from './CopingEffectiveness';
import {
  addCopingEntry,
  clearCopingFeedbackCache,
  flushCopingFeedbackWrites,
  readCopingFeedbackAsync,
  writeCopingFeedback,
} from '../lib/copingFeedback';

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

const seed = async (
  techniqueId: string,
  before: number,
  after: number,
  n: number,
) => {
  for (let i = 0; i < n; i += 1) {
    await addCopingEntry(null, {
      techniqueId,
      kind: 'technique',
      distressBefore: before,
      distressAfter: after,
      helpful: 'yes',
    });
  }
};

describe('CopingEffectivenessDashboard', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearCopingFeedbackCache(null);
  });

  it('shows empty state and the honesty disclaimer (EN)', () => {
    wrap(<CopingEffectivenessDashboard scope={null} />);
    expect(screen.getByText(/No ratings yet/)).toBeInTheDocument();
    expect(
      screen.getByText(/self-reported ratings, not a clinical measure/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Panic waves ease on their own/),
    ).toBeInTheDocument();
  });

  it('shows the disclaimer in Bangla when language is bn', () => {
    localStorage.setItem('psw_language', 'bn');
    wrap(<CopingEffectivenessDashboard scope={null} />);
    expect(screen.getByText(/চিকিৎসাগত পরিমাপ নয়/)).toBeInTheDocument();
    expect(screen.getByText(/এখনও কোনো রেটিং নেই/)).toBeInTheDocument();
  });

  it('ranks only n>=3 and labels small-n as not enough yet', async () => {
    await seed('box-breathing', 8, 5, 3);
    await seed('cold-water', 10, 0, 2);
    wrap(<CopingEffectivenessDashboard scope={null} />);
    expect(
      await screen.findByText(/Your ratings so far \(at least 3/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Helped you before: Box breathing \(n=3/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Before 8\.0 → after 5\.0/)).toBeInTheDocument();
    expect(
      screen.getByText(/Not enough ratings yet to compare — 2 of 3/),
    ).toBeInTheDocument();
  });

  it('never says helped-before when ratings rose / helpful=no', async () => {
    for (let i = 0; i < 3; i += 1) {
      await addCopingEntry(null, {
        techniqueId: 'box-breathing',
        kind: 'technique',
        distressBefore: 4,
        distressAfter: 8,
        helpful: 'no',
      });
    }
    wrap(<CopingEffectivenessDashboard scope={null} />);
    expect(
      await screen.findByText(/Your ratings so far \(at least 3/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Helped you before/)).not.toBeInTheDocument();
    expect(screen.queryByText(/% of paired/)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Lower after in 0 of 3 paired ratings/),
    ).toBeInTheDocument();
  });

  it('panic-adaptive helped taps do not inflate the ranking gate', async () => {
    // 3 paired ratings without a helpful answer + 3 Panic Mode
    // helped taps (null distress) for the same technique must not
    // rank it: the gate needs paired+answered on the same entries.
    for (let i = 0; i < 3; i += 1) {
      await addCopingEntry(null, {
        techniqueId: 'grounding-54321',
        kind: 'technique',
        distressBefore: 9,
        distressAfter: 4,
        helpful: null,
      });
      await addCopingEntry(null, {
        techniqueId: 'grounding-54321',
        kind: 'technique',
        distressBefore: null,
        distressAfter: null,
        helpful: 'yes',
        source: 'panic-adaptive',
      });
    }
    wrap(<CopingEffectivenessDashboard scope={null} />);
    expect(
      (await screen.findAllByText(/5-4-3-2-1 grounding/)).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText(/Not enough ratings yet to compare — 0 of 3/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Your ratings so far \(at least 3/),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Helped you before/)).not.toBeInTheDocument();
  });

  it('manual log saves a rating and it appears in recent list', async () => {
    wrap(<CopingEffectivenessDashboard scope={null} />);
    fireEvent.click(
      screen.getByRole('button', {
        name: /Distress before you started.*8 of 10/,
      }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Distress now, after.*4 of 10/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save rating' }));
    expect(
      await screen.findByText(/Rating saved on this device/),
    ).toBeInTheDocument();
    await waitFor(async () => {
      expect(await readCopingFeedbackAsync(null)).toHaveLength(1);
    });
    expect(screen.getByText(/8 → 4/)).toBeInTheDocument();
  });

  it('deletes a recent rating after confirmation', async () => {
    await seed('pmr', 7, 4, 1);
    wrap(<CopingEffectivenessDashboard scope={null} />);
    const deleteBtn = await screen.findByRole('button', {
      name: /Delete rating for Progressive muscle relaxation/,
    });
    fireEvent.click(deleteBtn);
    // confirmDialog renders a real alertdialog; confirm it.
    const confirm = await screen.findByRole('button', { name: 'Delete' });
    fireEvent.click(confirm);
    await waitFor(async () => {
      expect(await readCopingFeedbackAsync(null)).toHaveLength(0);
    });
    expect(await screen.findByText(/Rating deleted/)).toBeInTheDocument();
  });
});

describe('CopingCapturePrompt', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearCopingFeedbackCache(null);
  });

  it('starts unselected, saves chosen ratings, and calls onDone', async () => {
    const onDone = vi.fn();
    wrap(
      <CopingCapturePrompt
        scope={null}
        techniqueId="five-senses"
        kind="technique"
        onDone={onDone}
      />,
    );
    const save = screen.getByRole('button', { name: 'Save rating' });
    expect(save).toBeDisabled();
    fireEvent.click(
      screen.getByRole('button', {
        name: /Distress before you started.*9 of 10/,
      }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Distress now, after.*6 of 10/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'A little' }));
    expect(save).not.toBeDisabled();
    fireEvent.click(save);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('saved'));
    const entries = await readCopingFeedbackAsync(null);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      techniqueId: 'five-senses',
      distressBefore: 9,
      distressAfter: 6,
      helpful: 'somewhat',
    });
  });

  it('skip never saves and never blocks', async () => {
    const onDone = vi.fn();
    wrap(
      <CopingCapturePrompt
        scope={null}
        techniqueId="calm-breathing"
        kind="meditation"
        onDone={onDone}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onDone).toHaveBeenCalledWith('skipped');
    expect(await readCopingFeedbackAsync(null)).toEqual([]);
  });
});

describe('scope-aware copy + panic technique names', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearCopingFeedbackCache(null);
    clearCopingFeedbackCache('user-a');
  });

  it('signed-in dashboard says encrypted + synced; adaptive ids get real names', async () => {
    writeCopingFeedback(
      [
        {
          id: 'e1',
          techniqueId: 'grounding-54321',
          kind: 'technique',
          distressBefore: null,
          distressAfter: null,
          helpful: 'yes',
          source: 'panic-adaptive',
          createdAt: 1000,
          updatedAt: 1000,
        },
        {
          id: 'e2',
          techniqueId: 'slow-breathing',
          kind: 'technique',
          distressBefore: 9,
          distressAfter: 4,
          helpful: 'yes',
          source: 'panic',
          createdAt: 2000,
          updatedAt: 2000,
        },
      ],
      'user-a',
    );
    await flushCopingFeedbackWrites('user-a');
    wrap(<CopingEffectivenessDashboard scope="user-a" />);
    expect(
      (await screen.findAllByText(/encrypted on this device and synced to your account/))
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText('5-4-3-2-1 grounding').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Slow breathing').length).toBeGreaterThan(0);
    expect(screen.queryByText('A practice')).not.toBeInTheDocument();
  });

  it('guest dashboard says device only', () => {
    wrap(<CopingEffectivenessDashboard scope={null} />);
    expect(
      screen.getByText(/saved encrypted on this device only/),
    ).toBeInTheDocument();
  });
});

describe('CopingPreRating', () => {
  it('collapsed row opens selector, pick becomes a clearable chip', () => {
    const onChange = vi.fn();
    const { rerender } = wrap(<CopingPreRating value={null} onChange={onChange} />);
    fireEvent.click(
      screen.getByRole('button', { name: /Rate how you feel before/ }),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Distress before you start (0–10): 7 of 10',
      }),
    );
    expect(onChange).toHaveBeenCalledWith(7);
    rerender(
      <AuthProvider>
        <LanguageProvider>
          <CopingPreRating value={7} onChange={onChange} />
        </LanguageProvider>
      </AuthProvider>,
    );
    expect(screen.getByText('Before: 7')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Clear before rating' }),
    );
    expect(onChange).toHaveBeenCalledWith(null);
  });
});

describe('CopingCapturePrompt initialBefore', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearCopingFeedbackCache(null);
  });

  it('carried before rating is labelled rated-at-start, editable, and saves edited value', async () => {
    const onDone = vi.fn();
    wrap(
      <CopingCapturePrompt
        scope={null}
        techniqueId="box-breathing"
        kind="technique"
        initialBefore={7}
        onDone={onDone}
      />,
    );
    expect(
      screen.getByText(/you rated this at the start/),
    ).toBeInTheDocument();
    const before7 = screen.getByRole('button', {
      name: /you rated this at the start \(0–10\): 7 of 10/,
    });
    expect(before7).toHaveAttribute('aria-pressed', 'true');
    // Edit 7 -> 6, add after + helpful, save.
    fireEvent.click(
      screen.getByRole('button', {
        name: /you rated this at the start \(0–10\): 6 of 10/,
      }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Distress now, after (0–10): 3 of 10' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save rating' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('saved'));
    const entries = await readCopingFeedbackAsync(null);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      distressBefore: 6,
      distressAfter: 3,
      helpful: 'yes',
      source: 'practice',
    });
  });

  it('carried before rating can be cleared back to unanswered', async () => {
    const onDone = vi.fn();
    wrap(
      <CopingCapturePrompt
        scope={null}
        techniqueId="box-breathing"
        kind="technique"
        initialBefore={7}
        onDone={onDone}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: /you rated this at the start \(0–10\): 7 of 10/,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save rating' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('saved'));
    const entries = await readCopingFeedbackAsync(null);
    expect(entries[0].distressBefore).toBeNull();
  });

  it('Bangla carried-before label and guest copy', () => {
    localStorage.setItem('psw_language', 'bn');
    wrap(
      <CopingCapturePrompt
        scope={null}
        techniqueId="box-breathing"
        kind="technique"
        initialBefore={5}
        onDone={vi.fn()}
      />,
    );
    expect(screen.getByText(/আপনি শুরুতে এটি রেট করেছিলেন/)).toBeInTheDocument();
    expect(screen.getByText(/শুধু এই ডিভাইসে এনক্রিপ্ট/)).toBeInTheDocument();
  });
});
