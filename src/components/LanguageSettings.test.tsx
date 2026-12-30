import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LanguageSettings from './LanguageSettings';
import {
  LANGUAGE_STORAGE_KEY,
  LanguageProvider,
  ensureRomanResolver,
} from '../i18n/LanguageContext';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

vi.mock('../lib/db', () => ({
  getUserDoc: vi.fn().mockResolvedValue(null),
  setUserDoc: vi.fn().mockResolvedValue(undefined),
}));

const renderSettings = () =>
  render(
    <LanguageProvider>
      <LanguageSettings />
    </LanguageProvider>,
  );

describe('LanguageSettings with three languages (#487)', () => {
  beforeEach(async () => {
    localStorage.clear();
    await ensureRomanResolver();
  });
  afterEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
  });

  it('shows English / বাংলা / Roman Bangla and marks the current choice', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'bn-Latn');
    renderSettings();
    expect(
      screen.getByRole('button', { name: 'English' }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.getByRole('button', { name: 'বাংলা' }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.getByRole('button', { name: 'Roman Bangla' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the same labels in every mode and switches/persists', () => {
    renderSettings();
    // Labels are the native option names in all modes.
    expect(screen.getByRole('button', { name: 'English' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'বাংলা' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Roman Bangla' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Roman Bangla' }));
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('bn-Latn');
    expect(
      screen.getByRole('button', { name: 'Roman Bangla' }),
    ).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');

    fireEvent.click(screen.getByRole('button', { name: 'বাংলা' }));
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('bn');
  });
});
