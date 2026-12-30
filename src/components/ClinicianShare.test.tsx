import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ClinicianSharePanel from './ClinicianSharePanel';
import SharePacketViewer from './SharePacketViewer';
import { LanguageProvider } from '../i18n/LanguageContext';
import { createSharePacket, revokeSharePacket } from '../lib/sharePacket';
import { setConsent } from '../lib/consent';

const mockUseAuth = vi.fn<() => { user: { uid: string } | null }>(() => ({
  user: null,
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: [], loading: false, error: '' }),
}));

vi.mock('../lib/checkinStorage', () => ({
  readLocalCheckIns: async () => [],
}));

vi.mock('../lib/routine', () => ({
  readRoutineItems: () => [
    {
      id: 'r1',
      name: 'Morning tablet',
      type: 'medicine',
      times: ['08:00'],
      food: 'after',
      days: [],
      enabled: true,
      createdAt: 1,
      updatedAt: 1,
    },
  ],
}));

vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => '',
}));

describe('ClinicianSharePanel & SharePacketViewer (#387)', () => {
  beforeEach(() => {
    localStorage.clear();
    window.location.hash = '';
    mockUseAuth.mockReturnValue({ user: null });
  });

  it('requires explicit consent in guest mode, generates encrypted packet + QR, and revokes', async () => {
    render(
      <LanguageProvider>
        <ClinicianSharePanel />
      </LanguageProvider>,
    );

    expect(screen.getByText(/Guest mode:/i)).toBeInTheDocument();
    // F24: share links off by default in the Privacy Center.
    fireEvent.click(
      screen.getByRole('button', { name: /Create encrypted packet/i }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Share links are off/i,
    );
    setConsent('share-links', true, null);
    // Without consent checkbox -> validation alert
    fireEvent.click(
      screen.getByRole('button', { name: /Create encrypted packet/i }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(/consent/i);

    fireEvent.click(
      screen.getByLabelText(/I understand what will be included/i),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Create encrypted packet/i }),
    );

    expect(
      await screen.findByText(/Encrypted packet ready/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: /QR code containing the encrypted share link/i }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Revoke on this device/i }),
    );
    await waitFor(() =>
      expect(screen.queryByText(/Encrypted packet ready/i)).toBeNull(),
    );
    expect(screen.getByText(/Revoked/)).toBeInTheDocument();
  });

  it('renders BN consent summary and 999-first crisis footer in viewer', async () => {
    localStorage.setItem('psw_language', 'bn');
    const packet = await createSharePacket({
      sections: ['routine'],
      data: {
        routine: [
          {
            name: 'Morning tablet',
            type: 'medicine',
            times: ['08:00'],
            food: 'after',
            enabled: true,
          },
        ],
      },
      rangeStart: '2026-12-20',
      rangeEnd: '2026-12-26',
      lang: 'bn',
      expiresIn: '24h',
    });
    window.location.hash = packet.fragment;

    render(
      <LanguageProvider>
        <SharePacketViewer onExit={() => undefined} />
      </LanguageProvider>,
    );

    expect(
      await screen.findByText('শেয়ার করা আত্ম-পর্যবেক্ষণ সংক্ষেপ'),
    ).toBeInTheDocument();
    expect(screen.getByText('Morning tablet')).toBeInTheDocument();
    // 999 first + Kaan Pete Roi accurate hours (not 24/7, not free)
    expect(screen.getByText(/প্রথমে 999-এ কল করুন/)).toBeInTheDocument();
    expect(screen.getByText(/09612-119911/)).toBeInTheDocument();
    expect(screen.getByText(/২৪ ঘণ্টা নয়/)).toBeInTheDocument();
  });

  it('shows calm unavailable page for expired or revoked packets', async () => {
    const packet = await createSharePacket({
      sections: ['routine'],
      data: {
        routine: [
          {
            name: 'Secret tablet',
            type: 'medicine',
            times: ['08:00'],
            food: null,
            enabled: true,
          },
        ],
      },
      rangeStart: '2026-12-20',
      rangeEnd: '2026-12-26',
      lang: 'en',
      expiresIn: '1h',
    });
    revokeSharePacket(packet.meta.id, null);
    window.location.hash = packet.fragment;

    render(
      <LanguageProvider>
        <SharePacketViewer onExit={() => undefined} />
      </LanguageProvider>,
    );

    expect(
      await screen.findByText(/This share packet was revoked/i),
    ).toBeInTheDocument();
    expect(screen.queryByText('Secret tablet')).toBeNull();
  });
});

describe('ClinicianSharePanel clipboard auto-clear (#511)', () => {
  beforeEach(() => {
    localStorage.clear();
    setConsent('share-links', true, null);
    mockUseAuth.mockReturnValue({ user: null });
  });

  it('copying the share link warns the clipboard clears in 60 seconds', async () => {
    let clipboardValue = '';
    const writeText = vi.fn(async (text: string) => {
      clipboardValue = text;
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText, readText: vi.fn(async () => clipboardValue) },
    });
    render(
      <LanguageProvider>
        <ClinicianSharePanel />
      </LanguageProvider>,
    );
    fireEvent.click(
      screen.getByLabelText(/I understand what will be included/i),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Create encrypted packet/i }),
    );
    expect(
      await screen.findByText(/Encrypted packet ready/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Copy share link/i }));
    expect(
      await screen.findByText(
        /Link copied — for your safety, the clipboard clears in 60 seconds if it still holds this link\. Paste it before then\./,
      ),
    ).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(clipboardValue).toContain('#share=');
  });
});
