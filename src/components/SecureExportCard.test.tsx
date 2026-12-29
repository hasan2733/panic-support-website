import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exportUserDataV2, importUserDataV2 } from '../lib/db';
import {
  lockPayload,
  openPayload,
  type SecureFileEnvelope,
} from '../lib/secureExport';
import SecureExportCard from './SecureExportCard';

vi.mock('../lib/db', () => ({
  exportUserDataV2: vi.fn(),
  importUserDataV2: vi.fn(),
}));

const PASSPHRASE = 'quiet harbour lantern 42';

const payload = {
  schemaVersion: 2,
  app: 'panic-support-website',
  exportedAt: 1,
  firestore: {
    episodes: [{ id: 'e1', symptoms: [], intensity: 3, classification: 'yes' }],
  },
  local: {
    journalDraft: { situation: 'private text' },
    toolbox: ['box-breathing'],
  },
};

const envelopeText = async (passphrase = PASSPHRASE) =>
  JSON.stringify(await lockPayload(payload, passphrase));

async function chooseFile(text: string): Promise<void> {
  const file = new File([text], 'backup.psb', { type: 'application/json' });
  fireEvent.change(screen.getByLabelText('Backup file'), {
    target: { files: [file] },
  });
}

function stubDownload(): { blobs: Blob[]; restore: () => void } {
  const blobs: Blob[] = [];
  const create = vi.fn((blob: Blob) => {
    blobs.push(blob);
    return 'blob:backup';
  });
  Object.defineProperty(URL, 'createObjectURL', {
    value: create,
    configurable: true,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    value: vi.fn(),
    configurable: true,
  });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {});
  return { blobs, restore: () => click.mockRestore() };
}

const exportButton = () =>
  screen.getByRole('button', { name: 'Create an encrypted backup' });
const openButton = () =>
  screen.getByRole('button', { name: 'Open an encrypted backup' });

// jsdom does not implement scrollIntoView; the card scrolls its form into
// view on a phone (see the stage-change effect).
Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => {
  vi.mocked(exportUserDataV2).mockReset();
  vi.mocked(importUserDataV2).mockReset();
  localStorage.clear();
});

describe('SecureExportCard', () => {
  it('writes one passphrase-locked file and clears the passphrase', async () => {
    vi.mocked(exportUserDataV2).mockResolvedValue(payload as never);
    const download = stubDownload();
    try {
      render(<SecureExportCard uid={null} />);
      fireEvent.click(exportButton());

      fireEvent.change(screen.getByLabelText('Passphrase'), {
        target: { value: 'short' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Create backup' }));
      // Field error: announced via focus + aria-describedby, not an
      // assertive alert (that would double-announce) (#153).
      expect(
        await screen.findByText(/Use at least 12 characters/),
      ).toBeInTheDocument();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByLabelText('Passphrase')).toHaveAttribute(
        'aria-invalid',
        'true',
      );

      fireEvent.change(screen.getByLabelText('Passphrase'), {
        target: { value: PASSPHRASE },
      });
      fireEvent.change(screen.getByLabelText('Repeat the passphrase'), {
        target: { value: 'a different phrase entirely' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Create backup' }));
      expect(
        await screen.findByText('The two passphrases do not match.'),
      ).toBeInTheDocument();
      expect(screen.queryByRole('alert')).toBeNull();

      fireEvent.change(screen.getByLabelText('Repeat the passphrase'), {
        target: { value: PASSPHRASE },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Create backup' }));

      expect(
        await screen.findByText(/Your encrypted backup was downloaded/),
      ).toBeInTheDocument();
      expect(download.blobs).toHaveLength(1);

      const text = await download.blobs[0].text();
      expect(text).not.toContain('private text');
      expect(text).not.toContain(PASSPHRASE);
      const envelope = JSON.parse(text) as SecureFileEnvelope;
      expect(envelope.format).toBe('panic-support-secure-export');
      expect(await openPayload(envelope, PASSPHRASE)).toEqual(payload);
    } finally {
      download.restore();
    }
  });

  it('refuses a wrong passphrase without restoring anything', async () => {
    render(<SecureExportCard uid={null} />);
    fireEvent.click(openButton());
    await chooseFile(await envelopeText());

    fireEvent.change(screen.getByLabelText('Passphrase for this file'), {
      target: { value: 'not the right phrase' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open backup' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That passphrase did not open this backup.',
    );
    expect(importUserDataV2).not.toHaveBeenCalled();
    // The chosen file is kept so the user can retry without picking it again.
    expect(screen.getByLabelText('Backup file')).toBeInTheDocument();
  });

  it('summarises in plain words, then restores only after confirmation', async () => {
    vi.mocked(importUserDataV2).mockResolvedValue({
      counts: { episodes: 1 },
      localStores: ['journalDraft', 'toolbox'],
      skippedNewer: 0,
      skippedDeleted: 0,
    } as never);
    render(<SecureExportCard uid={null} />);
    fireEvent.click(openButton());
    await chooseFile(await envelopeText());

    fireEvent.change(screen.getByLabelText('Passphrase for this file'), {
      target: { value: PASSPHRASE },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open backup' }));

    const summary = await screen.findByRole('region', {
      name: 'Backup summary',
    });
    expect(summary).toHaveTextContent(
      'This backup contains 1 episode and 2 on-device items.',
    );
    expect(summary).toHaveTextContent('journal draft and toolbox');
    expect(summary).toHaveTextContent(
      'As a guest, only the on-device data in this backup is restored',
    );
    expect(importUserDataV2).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Restore now' }));
    await waitFor(() =>
      expect(importUserDataV2).toHaveBeenCalledWith(null, payload, {}),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Restored 1 account record.',
    );
  });

  it('cancel drops the passphrase and the chosen file', async () => {
    render(<SecureExportCard uid={null} />);
    fireEvent.click(openButton());
    await chooseFile(await envelopeText());
    fireEvent.change(screen.getByLabelText('Passphrase for this file'), {
      target: { value: PASSPHRASE },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(openButton());
    expect(screen.getByLabelText('Passphrase for this file')).toHaveValue('');
    expect(screen.getByLabelText('Backup file')).toHaveValue('');
  });

  it('uses only theme-defined colour tokens', () => {
    const { container } = render(<SecureExportCard uid={null} />);
    expect(container.innerHTML).not.toContain('mist-200');
  });
});
