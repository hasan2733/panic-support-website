/**
 * Share-target + file-handler import guards (#391).
 *
 * Shared text and opened files are untrusted input into a health
 * app. Nothing here saves anything: parsing only produces a staged
 * preview the user must confirm (ShareImportStaging). Backup files
 * are size/type/encoding-checked BEFORE JSON.parse, then handed to
 * the existing validateBackup() schema/row/pollution guards — a
 * renamed executable, zip, huge JSON, invalid UTF-8 or
 * script-bearing payload is rejected calmly and atomically (the
 * existing import merges by id, so re-import is idempotent, and
 * imported local data lands through the encrypted stores).
 */
import { validateBackup, type ValidatedBackup } from './dataStores';

export const MAX_SHARE_TEXT_CHARS = 5000;
export const MAX_BACKUP_FILE_BYTES = 10 * 1024 * 1024;

export interface StagedShare {
  title: string;
  text: string;
  url: string;
}

const cleanText = (value: string | null, max: number): string =>
  // Strip control chars (keep tab/newline); text is only ever
  // rendered as React text, never HTML.
  [...(value ?? '')]
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code === 9 || code === 10 || (code >= 32 && code !== 127);
    })
    .join('')
    .trim()
    .slice(0, max);

/** Parse Web Share Target GET params; null when nothing was shared. */
export function parseShareParams(params: URLSearchParams): StagedShare | null {
  const title = cleanText(params.get('title'), 200);
  const text = cleanText(params.get('text'), MAX_SHARE_TEXT_CHARS);
  const rawUrl = cleanText(params.get('url'), 2000);
  let url = '';
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      // Only http(s) links survive; javascript:/data:/file: are dropped.
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        url = parsed.toString();
      }
    } catch {
      url = '';
    }
  }
  if (!title && !text && !url) return null;
  return { title, text, url };
}

/** One plain-text block for the journal draft, from a staged share. */
export function shareToJournalText(share: StagedShare): string {
  return [share.title, share.text, share.url]
    .filter(Boolean)
    .join('\n')
    .slice(0, MAX_SHARE_TEXT_CHARS);
}

export interface BackupFileLike {
  name: string;
  type: string;
  size: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

export class ShareImportError extends Error {}

/**
 * Validate an opened/chosen backup file and return the parsed data
 * plus its validated preview. Throws ShareImportError with a calm
 * message; imports nothing.
 */
export async function readBackupFile(
  file: BackupFileLike,
): Promise<{ data: unknown; validated: ValidatedBackup }> {
  if (file.size <= 0) {
    throw new ShareImportError('That file is empty. Nothing was imported.');
  }
  if (file.size > MAX_BACKUP_FILE_BYTES) {
    throw new ShareImportError(
      'That file is too large to be a panic-support backup. Nothing was imported.',
    );
  }
  const nameOk = /\.json$/i.test(file.name);
  const typeOk =
    file.type === '' ||
    file.type === 'application/json' ||
    file.type === 'text/json' ||
    file.type === 'text/plain';
  if (!nameOk || !typeOk) {
    throw new ShareImportError(
      'That does not look like a panic-support JSON backup file. Nothing was imported.',
    );
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength > MAX_BACKUP_FILE_BYTES) {
    throw new ShareImportError(
      'That file is too large to be a panic-support backup. Nothing was imported.',
    );
  }
  // Renamed executables/archives: ZIP (PK), ELF, Mach-O, gzip, PDF.
  const magic = bytes.slice(0, 4);
  const isBinaryMagic =
    (magic[0] === 0x50 && magic[1] === 0x4b) || // PK zip
    (magic[0] === 0x7f && magic[1] === 0x45) || // ELF
    (magic[0] === 0x4d && magic[1] === 0x5a) || // MZ exe
    (magic[0] === 0x1f && magic[1] === 0x8b) || // gzip
    (magic[0] === 0x25 && magic[1] === 0x50); // %P pdf
  if (isBinaryMagic || bytes.includes(0)) {
    throw new ShareImportError(
      'That file is not a JSON backup. Nothing was imported.',
    );
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ShareImportError(
      'That file is not readable text. Nothing was imported.',
    );
  }
  let data: unknown;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    throw new ShareImportError(
      'That file could not be read as a JSON backup. Nothing was imported.',
    );
  }
  // Existing full-shape validation: schema, row caps, dangerous
  // keys (prototype pollution), per-store shapes. Throws calmly.
  const validated = validateBackup(data);
  return { data, validated };
}
