/**
 * Hospital & helpline provenance metadata, BD phone normalization,
 * staleness detection, and OSM-vs-verified diff computation (#383).
 *
 * Verified numbers are NEVER auto-overwritten by OpenStreetMap tags;
 * mismatches are surfaced side-by-side for human review only.
 */
import type {
  AuditDiffField,
  DirectoryEntryKind,
  DirectorySnapshot,
  VerificationMethod,
} from '../types';
import { truncateDiffValue } from './adminAudit';

export const DIRECTORY_STALE_AFTER_DAYS = 180;
const MS_PER_DAY = 86_400_000;

export const VALID_VERIFICATION_METHODS: readonly VerificationMethod[] = [
  'official-website',
  'official-list',
  'published-report',
  'direct-call',
];

export interface ProvenanceMetadata {
  sourceName: string;
  sourceUrl: string;
  verifiedBy: string;
  verifiedOn: string;
  verificationMethod: VerificationMethod;
}

export interface VerifiedDirectoryRecord extends DirectorySnapshot {
  entryKind: DirectoryEntryKind;
  entryId: string;
  stale: boolean;
  daysOld: number | null;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return false;
  return new Date(parsed).toISOString().slice(0, 10) === value;
}

export function hasRequiredProvenance(
  p:
    | (Omit<Partial<ProvenanceMetadata>, 'sourceName'> & {
        sourceName?: string | { en: string; bn: string };
      })
    | null
    | undefined,
): boolean {
  if (!p) return false;
  return Boolean(
    (typeof p.sourceName === 'string'
      ? p.sourceName.trim().length > 0
      : Boolean(p.sourceName?.en.trim() && p.sourceName?.bn.trim())) &&
      typeof p.sourceUrl === 'string' &&
      /^https?:\/\/.+/.test(p.sourceUrl.trim()) &&
      typeof p.verifiedBy === 'string' &&
      p.verifiedBy.trim().length > 0 &&
      typeof p.verifiedOn === 'string' &&
      isValidIsoDate(p.verifiedOn) &&
      typeof p.verificationMethod === 'string' &&
      VALID_VERIFICATION_METHODS.includes(p.verificationMethod),
  );
}

export function daysSinceVerified(
  verifiedOn: string,
  now = Date.now(),
): number | null {
  if (!isValidIsoDate(verifiedOn)) return null;
  const checked = Date.parse(`${verifiedOn}T00:00:00Z`);
  if (!Number.isFinite(checked)) return null;
  return Math.floor((now - checked) / MS_PER_DAY);
}

export function isProvenanceStale(
  verifiedOn: string,
  now = Date.now(),
  thresholdDays = DIRECTORY_STALE_AFTER_DAYS,
): boolean {
  const days = daysSinceVerified(verifiedOn, now);
  if (days === null) return true;
  return days > thresholdDays;
}

/**
 * Normalize Bangladeshi phone numbers for diff comparison only (never for
 * replacing verified display numbers):
 * - Takes the first entry of semicolon-delimited OSM phone tags
 * - Strips spaces, hyphens, parentheses, and non-digit symbols
 * - Converts `+880` / `880` prefix to local leading `0` when length fits
 * - Leaves short emergency/hotline codes (`999`, `109`, `10616`, `16263`) as digits
 */
export function normalizeBdPhone(raw?: string): string {
  if (!raw) return '';
  const first = raw.split(';')[0]?.trim() ?? '';
  if (!first) return '';
  let digits = first.replace(/\D/g, '');
  if (!digits) return '';
  // Short emergency/hospital hotlines (e.g. 999, 109, 1098, 10678, 16263)
  if (digits.length <= 5) return digits;
  // International Bangladesh prefix: +880 / 880 / 00880
  if (digits.startsWith('00880') && digits.length >= 12) {
    digits = `0${digits.slice(5)}`;
  } else if (digits.startsWith('880') && digits.length >= 10) {
    digits = `0${digits.slice(3)}`;
  }
  return digits;
}

function normalizeLabel(value?: string): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/[.,'’()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compute side-by-side differences between a verified directory entry and a
 * candidate (e.g., OpenStreetMap) snapshot. Formatting-only BD phone
 * differences (e.g., `+880-2-55165761` vs `02 5516 5761`) are ignored.
 */
export function computeDirectoryDiff(
  verified: DirectorySnapshot,
  candidate: Partial<DirectorySnapshot>,
): AuditDiffField[] {
  const diffs: AuditDiffField[] = [];
  if (
    candidate.name !== undefined &&
    normalizeLabel(candidate.name) !== normalizeLabel(verified.name)
  ) {
    diffs.push({
      field: 'name',
      before: truncateDiffValue(verified.name),
      after: truncateDiffValue(candidate.name),
    });
  }
  if (
    candidate.phone !== undefined &&
    normalizeBdPhone(candidate.phone) !== normalizeBdPhone(verified.phone)
  ) {
    diffs.push({
      field: 'phone',
      before: truncateDiffValue(verified.phone),
      after: truncateDiffValue(candidate.phone),
    });
  }
  const extraFields: (keyof DirectorySnapshot)[] = [
    'sourceName',
    'sourceUrl',
    'verifiedOn',
    'verifiedBy',
    'verificationMethod',
  ];
  for (const field of extraFields) {
    if (candidate[field] === undefined) continue;
    const prev = (verified[field] ?? '').trim();
    const next = (candidate[field] ?? '').trim();
    if (prev !== next) {
      diffs.push({
        field,
        before: truncateDiffValue(prev),
        after: truncateDiffValue(next),
      });
    }
  }
  return diffs;
}

export function buildReviewKey(
  entryKind: DirectoryEntryKind,
  entryId: string,
  reason: 'stale' | 'osm-diff' | 'manual-flag',
): string {
  const cleanId = entryId
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80);
  return `${entryKind}-${cleanId}-${reason}`;
}

export function buildOverrideKey(
  entryKind: DirectoryEntryKind,
  entryId: string,
): string {
  const cleanId = entryId
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 100);
  return `${entryKind}-${cleanId}`;
}

export function buildVerifiedCatalog(
  helplines: readonly {
    id: string;
    name: { en: string };
    phone: string;
    sourceName: string | { en: string; bn: string };
    sourceUrl: string;
    verifiedOn: string;
    verifiedBy: string;
    verificationMethod: VerificationMethod;
  }[],
  hospitals: readonly {
    id: string;
    match: string[];
    phone?: string;
    sourceName: string;
    sourceUrl: string;
    verifiedOn: string;
    verifiedBy: string;
    verificationMethod: VerificationMethod;
  }[],
  now = Date.now(),
): VerifiedDirectoryRecord[] {
  const helplineRecords: VerifiedDirectoryRecord[] = helplines.map((h) => ({
    entryKind: 'helpline',
    entryId: h.id,
    name: h.name.en,
    phone: h.phone,
    sourceName: typeof h.sourceName === 'string' ? h.sourceName : h.sourceName.en,
    sourceUrl: h.sourceUrl,
    verifiedOn: h.verifiedOn,
    verifiedBy: h.verifiedBy,
    verificationMethod: h.verificationMethod,
    stale: isProvenanceStale(h.verifiedOn, now),
    daysOld: daysSinceVerified(h.verifiedOn, now),
  }));

  const hospitalRecords: VerifiedDirectoryRecord[] = hospitals.map((h) => ({
    entryKind: 'hospital',
    entryId: h.id,
    name: h.match[0] ?? h.id,
    phone: h.phone ?? '',
    sourceName: h.sourceName,
    sourceUrl: h.sourceUrl,
    verifiedOn: h.verifiedOn,
    verifiedBy: h.verifiedBy,
    verificationMethod: h.verificationMethod,
    stale: isProvenanceStale(h.verifiedOn, now),
    daysOld: daysSinceVerified(h.verifiedOn, now),
  }));

  return [...helplineRecords, ...hospitalRecords];
}
