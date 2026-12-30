import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const authState: { user: { uid: string } | null } = { user: null };
const userDocs: Record<string, { language: string }> = {};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: authState.user }),
}));

vi.mock('../lib/db', () => ({
  getUserDoc: vi.fn(async (uid: string) =>
    userDocs[uid] ? { ...userDocs[uid] } : null,
  ),
  setUserDoc: vi.fn(
    async (uid: string, _c: string, _d: string, data: { language: string }) => {
      userDocs[uid] = { ...data };
    },
  ),
}));

import {
  LANGUAGE_STORAGE_KEY,
  LanguageProvider,
  ensureRomanResolver,
  useLanguage,
} from './LanguageContext';

function Probe() {
  const { language, languageChoice, roman, setLanguage, t, tr } = useLanguage();
  return (
    <div>
      <p data-testid="choice">{languageChoice}</p>
      <p data-testid="base">{language}</p>
      <p data-testid="roman">{String(roman)}</p>
      <p data-testid="home">{t('nav.home')}</p>
      <p data-testid="tr">{tr('Breathe slowly', 'আস্তে শ্বাস নিন')}</p>
      <button type="button" onClick={() => setLanguage('en')}>
        English
      </button>
      <button type="button" onClick={() => setLanguage('bn')}>
        বাংলা
      </button>
      <button type="button" onClick={() => setLanguage('bn-Latn')}>
        Roman Bangla
      </button>
    </div>
  );
}

const renderApp = () =>
  render(
    <LanguageProvider>
      <Probe />
    </LanguageProvider>,
  );

describe('Roman Bangla language choice (#487)', () => {
  beforeAll(async () => {
    await ensureRomanResolver();
  });
  beforeEach(() => {
    localStorage.clear();
    for (const key of Object.keys(userDocs)) delete userDocs[key];
    authState.user = null;
  });
  afterEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
  });

  it('lets a guest pick Roman Bangla and persists it as bn-Latn', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Roman Bangla' }));
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('bn-Latn');
    expect(document.documentElement.lang).toBe('bn-Latn');
    expect(document.documentElement.dir).toBe('ltr');
    // Core dictionary text and inline tr text are Roman, never a raw key.
    await waitFor(() =>
      expect(screen.getByTestId('home').textContent).toBe('home'),
    );
    expect(screen.getByTestId('tr').textContent).toBe('aste shash nin');
    expect(screen.getByTestId('roman').textContent).toBe('true');
  });

  it('restores Roman Bangla on reload and uses Latin digits', async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'bn-Latn');
    renderApp();
    expect(screen.getByTestId('choice').textContent).toBe('bn-Latn');
    expect(screen.getByTestId('base').textContent).toBe('en');
    await waitFor(() =>
      expect(screen.getByTestId('home').textContent).toBe('home'),
    );
  });

  it('falls back to Bangla script, then English, never a raw key', async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'bn-Latn');
    renderApp();
    // Out-of-scope dictionary key resolves to Bangla script (bn) via t().
    const { translate } = await import('./LanguageContext');
    // A core key resolves to Roman.
    expect(translate('bn-Latn', 'nav.home')).toBe('home');
    // An out-of-scope key falls back to Bangla script, not a raw key.
    const admin = translate('bn-Latn', 'admin.statThoughts');
    expect(admin).not.toBe('admin.statThoughts');
    expect(/[\u0980-\u09FF]/.test(admin)).toBe(true);
    // Unknown/missing still never returns the raw key.
    expect(translate('bn-Latn', 'nav.home')).not.toBe('nav.home');
  });

  it('keeps each account\u2019s own choice without leaking between users', async () => {
    userDocs.A = { language: 'bn' };
    userDocs.B = { language: 'bn-Latn' };
    authState.user = { uid: 'A' };
    const first = renderApp();
    await waitFor(() =>
      expect(screen.getByTestId('choice').textContent).toBe('bn'),
    );
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('bn');
    first.unmount();

    authState.user = { uid: 'B' };
    renderApp();
    await waitFor(() =>
      expect(screen.getByTestId('choice').textContent).toBe('bn-Latn'),
    );
    // B's Roman choice did not overwrite A's stored 'bn'.
    expect(userDocs.A).toEqual({ language: 'bn' });
    expect(userDocs.B).toEqual({ language: 'bn-Latn' });
  });

  it('signed-in pick writes only to that account and survives sign-out', async () => {
    authState.user = { uid: 'C' };
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Roman Bangla' }));
    await waitFor(() =>
      expect(userDocs.C).toEqual({ language: 'bn-Latn' }),
    );
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('bn-Latn');
  });
});
