import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureFlagsProvider, useFeatureFlags } from './FeatureFlagsContext';
import { cacheFeatureFlags, DEFAULT_FEATURE_FLAGS } from '../lib/featureFlags';

const auth = vi.hoisted(() => ({ uid: null as string | null }));
vi.mock('./AuthContext', () => ({
  useAuth: () => ({ user: auth.uid ? { uid: auth.uid } : null }),
}));

type SnapDoc = { data: () => Record<string, unknown> };
const firestore = vi.hoisted(() => ({
  onSnapshot: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  where: vi.fn(() => ({})),
  onSnapshot: firestore.onSnapshot,
}));
vi.mock('../lib/firestore', () => ({ db: {} }));

function Probe() {
  const flags = useFeatureFlags();
  return (
    <div>
      {`aiChat:${flags.aiChat} mapTiles:${flags.mapTiles} autoEmail:${flags.autoEmail} learningAi:${flags.learningAi}`}
    </div>
  );
}

function emit(docs: Record<string, unknown>[]) {
  const callback = firestore.onSnapshot.mock.calls[firestore.onSnapshot.mock.calls.length - 1]?.[1] as (snap: {
    docs: SnapDoc[];
  }) => void;
  act(() => callback({ docs: docs.map((data) => ({ data: () => data })) }));
}

describe('F25 FeatureFlagsProvider', () => {
  beforeEach(() => {
    localStorage.clear();
    auth.uid = null;
    firestore.onSnapshot.mockReset();
    firestore.onSnapshot.mockReturnValue(() => {});
  });

  it('guest: cached flags apply, Firestore is never subscribed', () => {
    cacheFeatureFlags({ ...DEFAULT_FEATURE_FLAGS, aiChat: false });
    render(
      <FeatureFlagsProvider>
        <Probe />
      </FeatureFlagsProvider>,
    );
    expect(screen.getByText(/aiChat:false/)).toBeInTheDocument();
    expect(firestore.onSnapshot).not.toHaveBeenCalled();
  });

  it('signed in: remote kill switch applies and caches; unpublish restores defaults', async () => {
    auth.uid = 'user-1';
    render(
      <FeatureFlagsProvider>
        <Probe />
      </FeatureFlagsProvider>,
    );
    await waitFor(() => expect(firestore.onSnapshot).toHaveBeenCalled());
    emit([
      {
        section: 'general',
        title: 'feature-flags',
        body: '{"version":1,"flags":{"aiChat":false,"panicMode":false}}',
        published: true,
        updatedAt: 2,
      },
    ]);
    expect(screen.getByText(/aiChat:false mapTiles:true/)).toBeInTheDocument();
    // Cached for the next guest/offline start on this device.
    expect(localStorage.getItem('psw_feature_flags_cache_v1')).toContain(
      '"aiChat":false',
    );
    emit([]);
    expect(screen.getByText(/aiChat:true/)).toBeInTheDocument();
  });
});
