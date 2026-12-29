import { describe, expect, it } from 'vitest';
import {
  MAX_BACKUP_FILE_BYTES,
  parseShareParams,
  readBackupFile,
  shareToJournalText,
  type BackupFileLike,
} from './shareImport';

const fileOf = (
  content: string | Uint8Array,
  name = 'backup.json',
  type = 'application/json',
): BackupFileLike => {
  const bytes =
    typeof content === 'string' ? new TextEncoder().encode(content) : content;
  return {
    name,
    type,
    size: bytes.byteLength,
    arrayBuffer: async () =>
      bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer,
  };
};

const validBackup = JSON.stringify({
  schemaVersion: 2,
  app: 'panic-support-website',
  exportedAt: 1,
  firestore: { moodLogs: [{ id: 'm1', mood: 'calm', createdAt: 1 }] },
  local: {},
});

describe('parseShareParams (#391)', () => {
  it('stages title/text/https url, drops dangerous urls and controls', () => {
    const staged = parseShareParams(
      new URLSearchParams({
        title: 'Hello\u0000',
        text: '<script>alert(1)</script> calm note',
        url: 'javascript:alert(1)',
      }),
    );
    expect(staged?.title).toBe('Hello');
    expect(staged?.url).toBe('');
    // Script text stays inert plain text for React rendering.
    expect(shareToJournalText(staged!)).toContain('calm note');
    expect(
      parseShareParams(new URLSearchParams({ url: 'https://example.com/a' }))
        ?.url,
    ).toBe('https://example.com/a');
    expect(parseShareParams(new URLSearchParams())).toBeNull();
  });

  it('caps shared text length', () => {
    const staged = parseShareParams(
      new URLSearchParams({ text: 'x'.repeat(20000) }),
    );
    expect(staged!.text.length).toBeLessThanOrEqual(5000);
  });
});

describe('readBackupFile (#391)', () => {
  it('accepts a valid backup and returns validated preview', async () => {
    const { validated } = await readBackupFile(fileOf(validBackup));
    expect(validated.firestore.moodLogs).toHaveLength(1);
  });

  it('rejects renamed executables, zips and binary payloads', async () => {
    await expect(
      readBackupFile(fileOf(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]))),
    ).rejects.toThrow(/Nothing was imported/);
    await expect(
      readBackupFile(fileOf(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))),
    ).rejects.toThrow(/Nothing was imported/);
    await expect(
      readBackupFile(fileOf('{"a":1}\u0000')),
    ).rejects.toThrow(/Nothing was imported/);
  });

  it('rejects oversized, wrong-type, invalid-UTF8 and non-JSON files', async () => {
    const huge = fileOf(validBackup);
    huge.size = MAX_BACKUP_FILE_BYTES + 1;
    await expect(readBackupFile(huge)).rejects.toThrow(/too large/);
    await expect(
      readBackupFile(fileOf(validBackup, 'backup.exe')),
    ).rejects.toThrow(/Nothing was imported/);
    await expect(
      readBackupFile(fileOf(new Uint8Array([0xff, 0xfe, 0x7b]))),
    ).rejects.toThrow(/Nothing was imported/);
    await expect(readBackupFile(fileOf('not json'))).rejects.toThrow(
      /Nothing was imported/,
    );
  });

  it('rejects prototype-pollution and unknown-store backups atomically', async () => {
    const polluted = JSON.stringify({
      schemaVersion: 2,
      app: 'panic-support-website',
      firestore: {},
      local: { dramaReflections: [{ id: 'x', ['__proto__']: {} }] },
    });
    // JSON.stringify drops __proto__ as a key setter; craft raw text.
    const raw =
      '{"schemaVersion":2,"app":"panic-support-website","firestore":{},' +
      '"local":{"dramaReflections":[{"id":"x","__proto__":{"polluted":true}}]}}';
    expect(polluted).toBeTruthy();
    await expect(readBackupFile(fileOf(raw))).rejects.toThrow(
      /Nothing was imported|forbidden/,
    );
    const unknown =
      '{"schemaVersion":2,"app":"panic-support-website","firestore":{},' +
      '"local":{"noSuchStore":[]}}';
    await expect(readBackupFile(fileOf(unknown))).rejects.toThrow(
      /Nothing was imported|Unknown/,
    );
    expect(
      ({} as Record<string, unknown>).polluted,
    ).toBeUndefined();
  });
});
