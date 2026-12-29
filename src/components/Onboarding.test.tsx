import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Onboarding from './Onboarding';
import { AppearanceProvider } from '../context/AppearanceContext';
import {
  LANGUAGE_STORAGE_KEY,
  LanguageProvider,
} from '../i18n/LanguageContext';
import { readEmergencyContactsState } from '../lib/emergencyContacts';
import { readOnboardingCopingTool } from '../lib/onboarding';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

function renderOnboarding() {
  const onDone = vi.fn();
  const onNeedHelpNow = vi.fn();
  render(
    <AppearanceProvider>
      <LanguageProvider>
        <Onboarding onDone={onDone} onNeedHelpNow={onNeedHelpNow} />
      </LanguageProvider>
    </AppearanceProvider>,
  );
  return { onDone, onNeedHelpNow };
}

describe('Onboarding (#202)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-accent');
  });

  it('screen 1: no medical claims, 999 reachable, Skip always visible', () => {
    const { onDone } = renderOnboarding();
    expect(
      screen.getByRole('dialog', { name: /short introduction/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/does not diagnose or treat/i)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Call 999/i }),
    ).toHaveAttribute('href', 'tel:999');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('need-help-now exits onboarding instead of trapping the user', () => {
    const { onNeedHelpNow } = renderOnboarding();
    fireEvent.click(
      screen.getByRole('button', { name: 'I need calm space now' }),
    );
    expect(onNeedHelpNow).toHaveBeenCalledTimes(1);
  });

  it('screen 2: language/theme/accent apply immediately', () => {
    renderOnboarding();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'বাংলা' }));
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('bn');
    // UI is Bangla now; theme/accent labels follow.
    fireEvent.click(screen.getByRole('button', { name: 'রাত' }));
    expect(document.documentElement.dataset.theme).toBe('night');
    fireEvent.click(screen.getByRole('button', { name: 'মাটি' }));
    expect(document.documentElement.dataset.accent).toBe('clay');
    expect(screen.getByRole('button', { name: 'এড়িয়ে যান' })).toBeInTheDocument();
  });

  it('screen 3: optional contact saves, tool choice persists, Finish completes', () => {
    const { onDone } = renderOnboarding();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.change(
      screen.getByLabelText(/Emergency contact name/i),
      { target: { value: 'Test Person' } },
    );
    fireEvent.change(screen.getByLabelText(/Phone number/i), {
      target: { value: '01700000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save contact' }));
    expect(screen.getByText(/Contact saved/i)).toBeInTheDocument();
    expect(
      readEmergencyContactsState(null).contacts.some(
        (contact) => contact.phone === '01700000000',
      ),
    ).toBe(true);
    fireEvent.click(
      screen.getByRole('button', { name: 'Slow breathing' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Finish — go to Dashboard/i }),
    );
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(readOnboardingCopingTool()).toBe('breathing');
  });

  it('invalid contact never blocks Finish', () => {
    const { onDone } = renderOnboarding();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.change(
      screen.getByLabelText(/Emergency contact name/i),
      { target: { value: 'Test Person' } },
    );
    fireEvent.change(screen.getByLabelText(/Phone number/i), {
      target: { value: '12' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save contact' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Finish — go to Dashboard/i }),
    );
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(
      readEmergencyContactsState(null).contacts.some(
        (contact) => contact.phone === '12',
      ),
    ).toBe(false);
  });

  it('every button target is at least 44px (min-h-11)', () => {
    renderOnboarding();
    for (const button of screen.getAllByRole('button')) {
      expect(button.className).toContain('min-h-11');
    }
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    for (const button of screen.getAllByRole('button')) {
      expect(button.className).toContain('min-h-11');
    }
  });
});
