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

describe('readBackupFile fuzz fixtures (#391)', () => {
  const wrap = (firestore: string, local = '{}') =>
    `{"schemaVersion":2,"app":"panic-support-website","firestore":${firestore},"local":${local}}`;
  const cases: Array<[string, string | Uint8Array]> = [
    ['top-level array', '[]'],
    ['top-level string', '"hello"'],
    ['trailing garbage', `${validBackup}evil`],
    ['wrong app', validBackup.replace('panic-support-website', 'other-app')],
    ['wrong schema', validBackup.replace('"schemaVersion":2', '"schemaVersion":99')],
    ['constructor key', wrap('{"moodLogs":[{"id":"a","mood":"calm","constructor":{"x":1}}]}')],
    ['prototype key', wrap('{"moodLogs":[{"id":"a","mood":"calm","prototype":{}}]}')],
    ['deep nesting', wrap(`{"moodLogs":[{"id":"a","mood":"calm","x":${'{"a":'.repeat(12)}1${'}'.repeat(12)}}]}`)],
    ['row cap', wrap('{}', `{"dramaReflections":[${'{"id":"a"},'.repeat(50001).slice(0, -1)}]}`)],
    ['huge string field', wrap(`{"moodLogs":[{"id":"a","mood":"calm","note":"${'x'.repeat(100001)}"}]}`)],
    ['id path traversal', wrap('{"moodLogs":[{"id":"../admin","mood":"calm"}]}')],
    ['nested zip string', wrap('{"moodLogs":[{"id":"a","mood":"calm","note":"UEsDBBQAAAAI"}]}', '{"nope":[]}')],
    ['BOM + binary tail', new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x00, 0x7d])],
    ['gzip magic', new Uint8Array([0x1f, 0x8b, 0x08, 0x00])],
    ['ELF magic', new Uint8Array([0x7f, 0x45, 0x4c, 0x46])],
    ['empty', ''],
  ];
  it.each(cases)('rejects %s atomically', async (_name, content) => {
    await expect(readBackupFile(fileOf(content))).rejects.toThrow(
      /Nothing was imported|too large|empty/,
    );
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('script-bearing strings validate as inert text only', async () => {
    const xss = wrap(
      '{"thoughtRecords":[{"id":"t1","situation":"<script>alert(1)</script>","automaticThought":"<img src=x onerror=alert(1)>"}]}',
    );
    const { validated } = await readBackupFile(fileOf(xss));
    // Stored verbatim as data; every render path is React text.
    expect(validated.firestore.thoughtRecords[0].situation).toContain('<script>');
  });

  it('share params: data/file urls dropped, oversized title capped', () => {
    const staged = parseShareParams(
      new URLSearchParams({
        title: 't'.repeat(500),
        text: 'ok',
        url: 'data:text/html,<script>alert(1)</script>',
      }),
    );
    expect(staged!.title.length).toBeLessThanOrEqual(200);
    expect(staged!.url).toBe('');
  });
});
