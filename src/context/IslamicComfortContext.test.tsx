import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  clearFaithChoiceCache,
  flushFaithChoiceWrites,
} from '../lib/faithChoice';
import {
  ISLAMIC_COMFORT_STORAGE_KEY,
  IslamicComfortProvider,
  useIslamicComfort,
} from './IslamicComfortContext';

function Probe() {
  const { optedIn, setOptedIn } = useIslamicComfort();
  return (
    <div>
      <p>{optedIn ? 'islamic-content-visible' : 'islamic-content-hidden'}</p>
      <button type="button" onClick={() => setOptedIn(!optedIn)}>
        toggle
      </button>
    </div>
  );
}

describe('Islamic comfort opt-in (#125)', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearFaithChoiceCache(null);
  });

  it('is hidden by default and only shows after explicit opt-in', async () => {
    render(
      <IslamicComfortProvider>
        <Probe />
      </IslamicComfortProvider>,
    );
    expect(screen.getByText('islamic-content-hidden')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'toggle' }));
    expect(screen.getByText('islamic-content-visible')).toBeInTheDocument();
    // Encrypted at rest (#512): the plain legacy boolean is never written.
    await flushFaithChoiceWrites(null);
    expect(localStorage.getItem(ISLAMIC_COMFORT_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem('psw_faith_choice')).not.toContain('islam');
    fireEvent.click(screen.getByRole('button', { name: 'toggle' }));
    expect(screen.getByText('islamic-content-hidden')).toBeInTheDocument();
    // Clearing removes both keys so nothing is chosen (#350).
    expect(localStorage.getItem(ISLAMIC_COMFORT_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem('psw_faith_choice')).toBeNull();
  });

  it('restores a previous opt-in from this device only', () => {
    localStorage.setItem(ISLAMIC_COMFORT_STORAGE_KEY, 'true');
    render(
      <IslamicComfortProvider>
        <Probe />
      </IslamicComfortProvider>,
    );
    expect(screen.getByText('islamic-content-visible')).toBeInTheDocument();
  });
});
