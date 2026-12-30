import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PrivacyCenter from './PrivacyCenter';
import { LanguageProvider } from '../i18n/LanguageContext';
import { isConsentGranted, readConsentLedger } from '../lib/consent';

// LanguageProvider reads auth for synced language; no account here.
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

function renderCenter(uid: string | null) {
  return render(
    <LanguageProvider>
      <PrivacyCenter uid={uid} onExport={vi.fn()} exportBusy={false} />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe('PrivacyCenter (F17/F24)', () => {
  it('guest: honest on-device inventory, cloud sync disabled, share links off', () => {
    renderCenter(null);
    expect(screen.getByText('Privacy Center')).toBeInTheDocument();
    expect(
      screen.getByText(/Guest data saves on this device only/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Analytics: off/)).toBeInTheDocument();
    const cloud = screen.getByRole('switch', { name: 'Cloud sync' });
    expect(cloud).toBeDisabled();
    expect(cloud).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: 'Share links' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(
      screen.getByRole('button', { name: /Export my data/ }),
    ).toBeInTheDocument();
  });

  it('toggling AI sharing off records a withdrawal that gates processing', () => {
    renderCenter(null);
    const ai = screen.getByRole('switch', { name: 'AI chat sharing' });
    expect(ai).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(ai);
    expect(ai).toHaveAttribute('aria-checked', 'false');
    expect(isConsentGranted('ai-sharing', null)).toBe(false);
    expect(readConsentLedger(null)).toHaveLength(1);
    fireEvent.click(ai);
    expect(isConsentGranted('ai-sharing', null)).toBe(true);
  });

  it('signed-in: account inventory incl. OpenRouter key sync disclosure', () => {
    renderCenter('user-1');
    expect(
      screen.getByText(/admin\/moderator cannot/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Sync key across devices/),
    ).toBeInTheDocument();
    const cloud = screen.getByRole('switch', { name: 'Cloud sync' });
    expect(cloud).not.toBeDisabled();
    fireEvent.click(cloud);
    expect(isConsentGranted('cloud-sync', 'user-1')).toBe(false);
  });
});
