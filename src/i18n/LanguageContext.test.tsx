import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LANGUAGE_STORAGE_KEY,
  LanguageProvider,
  translate,
  useLanguage,
} from './LanguageContext';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

vi.mock('../lib/db', () => ({
  getUserDoc: vi.fn().mockResolvedValue(null),
  setUserDoc: vi.fn().mockResolvedValue(undefined),
}));

function Probe() {
  const { language, setLanguage, t } = useLanguage();
  return (
    <div>
      <p>{language}</p>
      <p>{t('nav.home')}</p>
      <p>{t('panic.youAreSafe')}</p>
      <button type="button" onClick={() => setLanguage('bn')}>
        বাংলা
      </button>
      <button type="button" onClick={() => setLanguage('en')}>
        English
      </button>
    </div>
  );
}

describe('Bangla / English toggle (#78)', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
  });

  it('defaults to English, switches core strings to Bangla, and persists on device', () => {
    render(
      <LanguageProvider>
        <Probe />
      </LanguageProvider>,
    );
    expect(screen.getByText('Home')).toBeInTheDocument();
    expect(screen.getByText('One moment at a time.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'বাংলা' }));
    expect(screen.getByText('হোম')).toBeInTheDocument();
    expect(screen.getByText('শুধু এই মুহূর্তটা পার করুন।')).toBeInTheDocument();
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('bn');
    expect(document.documentElement.lang).toBe('bn');
    expect(document.documentElement.dir).toBe('ltr');

    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(screen.getByText('Home')).toBeInTheDocument();
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
  });

  it('restores the saved device language and falls back to English for missing keys', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'bn');
    render(
      <LanguageProvider>
        <Probe />
      </LanguageProvider>,
    );
    expect(screen.getByText('হোম')).toBeInTheDocument();
    // Every defined key has English text, so fallback never shows a raw key.
    expect(translate('bn', 'nav.home')).toBe('হোম');
    expect(translate('en', 'nav.home')).toBe('Home');
    expect(
      translate('bn', 'panic.tapCircles', { done: 2, total: 5 }),
    ).toContain('(2/5)');
  });
});
