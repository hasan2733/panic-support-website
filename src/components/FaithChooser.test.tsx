import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  clearFaithChoiceCache,
  flushFaithChoiceWrites,
} from '../lib/faithChoice';
import { IslamicComfortProvider } from '../context/IslamicComfortContext';
import FaithChooser from './FaithChooser';
import FaithPathSection from './FaithPathSection';

function renderChooser() {
  return render(
    <IslamicComfortProvider>
      <FaithChooser />
    </IslamicComfortProvider>,
  );
}

const radios = () => screen.getAllByRole('radio') as HTMLInputElement[];

describe('neutral faith chooser (#350)', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    // Encrypted store (#512) caches in memory; drop it between tests.
    clearFaithChoiceCache(null);
  });

  it('offers four equal options with nothing pre-selected', () => {
    renderChooser();
    expect(radios()).toHaveLength(4);
    for (const label of [
      /Islam/,
      /Hinduism/,
      /Christianity/,
      /Secular \/ agnostic/,
    ]) {
      expect(screen.getByRole('radio', { name: label })).toBeInTheDocument();
    }
    expect(radios().every((r) => !r.checked)).toBe(true);
    expect(screen.getByText(/No path chosen/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Clear my choice' }),
    ).not.toBeInTheDocument();
    // Rendering alone stores nothing and infers nothing.
    expect(localStorage.getItem('psw_faith_choice')).toBeNull();
  });

  it('selecting, changing, and clearing updates device storage', async () => {
    renderChooser();
    fireEvent.click(screen.getByRole('radio', { name: /Hinduism/ }));
    expect(screen.getByRole('radio', { name: /Hinduism/ })).toBeChecked();
    // Encrypted at rest (#512); legacy plain boolean never written.
    await flushFaithChoiceWrites(null);
    expect(localStorage.getItem('psw_faith_choice')).not.toContain('hinduism');
    expect(localStorage.getItem('psw_islamic_comfort_opt_in')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: /Islam/ }));
    expect(screen.getByRole('radio', { name: /Islam/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Hinduism/ })).not.toBeChecked();
    await flushFaithChoiceWrites(null);
    expect(localStorage.getItem('psw_faith_choice')).not.toContain('islam');
    expect(localStorage.getItem('psw_islamic_comfort_opt_in')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Clear my choice' }));
    expect(radios().every((r) => !r.checked)).toBe(true);
    expect(localStorage.getItem('psw_faith_choice')).toBeNull();
    expect(localStorage.getItem('psw_islamic_comfort_opt_in')).toBeNull();
    expect(screen.getByText(/No path chosen/)).toBeInTheDocument();
  });

  it('restores a previous choice, including a pre-#350 Islamic opt-in', () => {
    localStorage.setItem('psw_faith_choice', 'christianity');
    const { unmount } = renderChooser();
    expect(screen.getByRole('radio', { name: /Christianity/ })).toBeChecked();
    unmount();

    localStorage.clear();
    localStorage.setItem('psw_islamic_comfort_opt_in', 'true');
    renderChooser();
    expect(screen.getByRole('radio', { name: /^Islam/ })).toBeChecked();
  });

  it('renders the chooser and path cards in Bangla', () => {
    localStorage.setItem('psw_language', 'bn');
    renderChooser();
    expect(screen.getByRole('radio', { name: /ইসলাম/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /হিন্দুধর্ম/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /খ্রিস্টধর্ম/ })).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: /ধর্মনিরপেক্ষ/ }),
    ).toBeInTheDocument();
    expect(radios().every((r) => !r.checked)).toBe(true);

    render(<FaithPathSection choice="hinduism" />);
    expect(screen.getByText('হিন্দু ধর্মের ভাবনা')).toBeInTheDocument();
    expect(screen.getByText('চুপচাপ বসা (ধ্যান)')).toBeInTheDocument();
    expect(screen.queryByText('Hindu reflections')).not.toBeInTheDocument();
  });

  it('path sections show only the chosen path’s cards', () => {
    render(<FaithPathSection choice="secular" />);
    expect(
      screen.getByText('Secular / agnostic reflections'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Noticing the natural world/)).toBeInTheDocument();
    expect(screen.queryByText(/Hindu reflections/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Christian reflections/)).not.toBeInTheDocument();
  });
});
