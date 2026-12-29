import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StorageHealthCard from './StorageHealthCard';

function stubStorage(value: unknown) {
  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value,
  });
}

describe('StorageHealthCard (#515)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows approximate usage and protected state, with no request button', async () => {
    const persist = vi.fn(async () => true);
    stubStorage({
      estimate: vi.fn(async () => ({ usage: 5_452_595, quota: 1_000_000_000 })),
      persisted: vi.fn(async () => true),
      persist,
    });
    render(<StorageHealthCard />);
    expect(
      await screen.findByText(
        /About 5\.2 MB used on this device \(approximate\)\./,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Protected: the browser will not clear/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Protect on-device storage' }),
    ).not.toBeInTheDocument();
    // Merely viewing Settings must never request persistence.
    expect(persist).not.toHaveBeenCalled();
  });

  it('requests protection only on the explicit button, then shows protected', async () => {
    let persisted = false;
    const persist = vi.fn(async () => {
      persisted = true;
      return true;
    });
    stubStorage({
      estimate: vi.fn(async () => ({ usage: 2048, quota: 4096 })),
      persisted: vi.fn(async () => persisted),
      persist,
    });
    render(<StorageHealthCard />);
    expect(await screen.findByText(/Not protected yet/)).toBeInTheDocument();
    expect(screen.getByText(/About 2 KB used/)).toBeInTheDocument();
    expect(persist).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: 'Protect on-device storage' }),
    );
    expect(
      await screen.findByText(/Protected: the browser/),
    ).toBeInTheDocument();
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('reports a refusal once and does not offer repeated prompts', async () => {
    const persist = vi.fn(async () => false);
    stubStorage({
      estimate: vi.fn(async () => ({ usage: 2048, quota: 4096 })),
      persisted: vi.fn(async () => false),
      persist,
    });
    render(<StorageHealthCard />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Protect on-device storage',
      }),
    );
    expect(
      await screen.findByText(/The browser did not grant protection/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Protect on-device storage' }),
    ).not.toBeInTheDocument();
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('degrades silently where the Storage API is unsupported', async () => {
    stubStorage(undefined);
    render(<StorageHealthCard />);
    expect(
      await screen.findByText(
        'Storage use could not be measured in this browser.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('This browser does not report storage protection.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders in Bangla with Bengali digits', async () => {
    localStorage.setItem('psw_language', 'bn');
    stubStorage({
      estimate: vi.fn(async () => ({ usage: 5_452_595, quota: 1_000_000_000 })),
      persisted: vi.fn(async () => false),
      persist: vi.fn(async () => true),
    });
    render(<StorageHealthCard />);
    expect(
      await screen.findByRole('heading', { name: 'এই ডিভাইসের স্টোরেজ' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/প্রায় ৫\.২ MB ব্যবহৃত হচ্ছে/)).toBeInTheDocument();
    expect(screen.getByText(/এখনো সুরক্ষিত নয়/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'ডিভাইসের স্টোরেজ সুরক্ষিত করুন' }),
    ).toBeInTheDocument();
  });

});
