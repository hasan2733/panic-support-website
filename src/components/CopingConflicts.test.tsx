/** #448: conflict card presentation, both choices, postpone (EN/BN). */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import { CopingEffectivenessDashboard } from './CopingEffectiveness';
import {
  clearCopingFeedbackCache,
  readCopingConflictsAsync,
  readCopingFeedbackAsync,
  recordCopingConflicts,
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
vi.mock('../lib/db', () => ({
  deleteItem: async () => undefined,
  replaceUserDoc: async () => undefined,
  setUserDoc: async () => undefined,
  listUserDocs: async () => [],
  getUserDoc: async () => null,
}));

const UID = 'user-a';
const wrap = () =>
  render(
    <AuthProvider>
      <LanguageProvider>
        <CopingEffectivenessDashboard scope={UID} />
      </LanguageProvider>
    </AuthProvider>,
  );

const seed = () =>
  recordCopingConflicts(UID, [
    {
      entry: {
        id: 'entry-1',
        techniqueId: 'box-breathing',
        kind: 'technique',
        distressBefore: 8,
        distressAfter: 5,
        helpful: 'yes',
        source: 'practice',
        createdAt: 1_000,
        updatedAt: 5_000,
      },
      deletedAt: 4_000,
      detectedAt: 6_000,
    },
  ]);

describe('coping conflict card (#448)', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearCopingFeedbackCache(UID);
  });

  it('explains the clash in plain language; Decide later changes nothing', async () => {
    await seed();
    wrap();
    expect(
      await screen.findByText(/One rating needs your decision/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Nothing has been restored or deleted yet/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Decide later' }));
    await waitFor(() =>
      expect(
        screen.queryByText(/One rating needs your decision/),
      ).not.toBeInTheDocument(),
    );
    // Postponing silently neither deletes nor restores.
    expect(await readCopingConflictsAsync(UID)).toHaveLength(1);
    expect(await readCopingFeedbackAsync(UID)).toEqual([]);
  });

  it('Restore brings the rating back and clears the card', async () => {
    await seed();
    wrap();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Restore this rating' }),
    );
    await waitFor(async () => {
      expect(await readCopingFeedbackAsync(UID)).toHaveLength(1);
      expect(await readCopingConflictsAsync(UID)).toEqual([]);
    });
    expect(await screen.findByText(/Rating restored/)).toBeInTheDocument();
  });

  it('Keep it deleted discards the rating and clears the card', async () => {
    await seed();
    wrap();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Keep it deleted' }),
    );
    await waitFor(async () =>
      expect(await readCopingConflictsAsync(UID)).toEqual([]),
    );
    expect(await readCopingFeedbackAsync(UID)).toEqual([]);
    expect(
      await screen.findByText(/stays deleted on all your devices/),
    ).toBeInTheDocument();
  });

  it('shows the card in Bangla when language is bn', async () => {
    localStorage.setItem('psw_language', 'bn');
    await seed();
    wrap();
    expect(
      await screen.findByText(/একটি রেটিংয়ের জন্য আপনার সিদ্ধান্ত দরকার/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'এই রেটিং ফিরিয়ে আনুন' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'মোছাই রাখুন' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'পরে সিদ্ধান্ত নেব' }),
    ).toBeInTheDocument();
  });
});
