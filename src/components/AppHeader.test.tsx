import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AppHeader from './AppHeader';
import {
  APPEARANCE_STORAGE_KEY,
  AppearanceProvider,
} from '../context/AppearanceContext';
import {
  LANGUAGE_STORAGE_KEY,
  LanguageProvider,
} from '../i18n/LanguageContext';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

function renderHeader(props: Parameters<typeof AppHeader>[0] = {}) {
  return render(
    <AppearanceProvider>
      <LanguageProvider>
        <AppHeader {...props} />
      </LanguageProvider>
    </AppearanceProvider>,
  );
}

describe('AppHeader', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('shows the current screen title, falling back to Home', () => {
    const { rerender } = renderHeader({ title: 'Settings' });
    expect(screen.getByText('Settings')).toBeInTheDocument();
    rerender(
      <AppearanceProvider>
        <LanguageProvider>
          <AppHeader title={null} />
        </LanguageProvider>
      </AppearanceProvider>,
    );
    expect(screen.getByText('Home')).toBeInTheDocument();
  });

  it('day/night toggle switches theme and persists via Settings storage', () => {
    renderHeader({ title: 'Home' });
    const toggle = screen.getByRole('button', {
      name: 'Switch to night theme',
    });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(toggle);
    expect(document.documentElement.dataset.theme).toBe('night');
    expect(
      JSON.parse(localStorage.getItem(APPEARANCE_STORAGE_KEY) ?? '{}').theme,
    ).toBe('night');
    expect(
      screen.getByRole('button', { name: 'Switch to day theme' }),
    ).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(
      screen.getByRole('button', { name: 'Switch to day theme' }),
    );
    expect(document.documentElement.dataset.theme).toBe('day');
  });

  it('returns to the last light theme instead of always Day', () => {
    localStorage.setItem(
      APPEARANCE_STORAGE_KEY,
      JSON.stringify({ theme: 'ocean', fontSize: 'normal' }),
    );
    renderHeader({ title: 'Home' });
    fireEvent.click(
      screen.getByRole('button', { name: 'Switch to night theme' }),
    );
    expect(document.documentElement.dataset.theme).toBe('night');
    fireEvent.click(
      screen.getByRole('button', { name: 'Switch to day theme' }),
    );
    expect(document.documentElement.dataset.theme).toBe('ocean');
    expect(
      JSON.parse(localStorage.getItem('psw_header_theme_pair') ?? '{}'),
    ).toMatchObject({ light: 'ocean', dark: 'night' });
  });

  it('language toggle switches EN/বাংলা and persists the choice', () => {
    renderHeader({ title: 'Home' });
    const bn = screen.getByRole('button', { name: 'বাংলা' });
    expect(bn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'EN' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.click(bn);
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('bn');
    // Header labels follow the new language.
    expect(
      screen.getByRole('button', { name: 'রাতের থিমে যান' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'বাংলা' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('guest sees a quiet Sign in; signed-in header has none', () => {
    const onSignIn = vi.fn();
    const { rerender } = renderHeader({
      title: 'Home',
      guest: true,
      onSignIn,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onSignIn).toHaveBeenCalledTimes(1);

    rerender(
      <AppearanceProvider>
        <LanguageProvider>
          <AppHeader title="Home" guest={false} onSignIn={onSignIn} />
        </LanguageProvider>
      </AppearanceProvider>,
    );
    expect(
      screen.queryByRole('button', { name: 'Sign in' }),
    ).not.toBeInTheDocument();
  });

  it('mobile crisis buttons stay reachable and call their handlers', () => {
    const onPanic = vi.fn();
    const onEmergency = vi.fn();
    renderHeader({ title: 'Home', onPanic, onEmergency });
    fireEvent.click(screen.getByRole('button', { name: 'Calm space' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Reach relative or friend' }),
    );
    expect(onPanic).toHaveBeenCalledTimes(1);
    expect(onEmergency).toHaveBeenCalledTimes(1);
  });

  it('long Bangla title wraps instead of truncating at phone width', () => {
    renderHeader({
      title: 'আমার শান্ত পরিকল্পনা',
      onPanic: () => undefined,
      onEmergency: () => undefined,
    });
    const title = screen.getByText('আমার শান্ত পরিকল্পনা');
    expect(title.className).toContain('line-clamp-2');
    expect(title.className).not.toContain('truncate');
  });

  it('public variant shows the logo and toggles, no title or crisis buttons', () => {
    renderHeader({ variant: 'public' });
    expect(screen.getByText('Panic Support')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Switch to night theme' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Calm space' }),
    ).not.toBeInTheDocument();
  });
});
