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
  DirectoryProvenanceOverride,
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

/* ------------------------------------------------------------------ */
/* Approved overrides applied in the crisis UI (#394).                 */
/*                                                                     */
/* directoryOverrides docs are written ONLY by the human review      */
/* queue (#383/#392, rules-paired with an approved review + audit).   */
/* This layer is the read side: validate every doc again on the      */
/* client, then apply phone + provenance over the verified entry.    */
/* Anything invalid falls back to the verified entry unchanged — a   */
/* bad override can never blank or hijack a crisis number. OSM data  */
/* never reaches this layer; only human-approved overrides apply.    */
/* ------------------------------------------------------------------ */

/** 999 can never be overridden, reordered, or impersonated. */
export const PROTECTED_HELPLINE_ID = 'bd-999';
/** Kaan Pete Roi: number + hours are pinned; see guard below. */
export const KAAN_PETE_ROI_ID = 'kaan-pete-roi';
export const KAAN_PETE_ROI_PHONE_DIGITS = '09612119911';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validate an untrusted directoryOverrides document. Returns null for
 * anything malformed — callers fall back to the verified entry.
 * `docId`, when given, must match the canonical override key so a doc
 * cannot claim another entry's identity.
 */
export function parseDirectoryOverride(
  raw: unknown,
  docId?: string,
  now = Date.now(),
): DirectoryProvenanceOverride | null {
  if (!isRecord(raw)) return null;
  const {
    entryKind,
    entryId,
    phone,
    sourceName,
    sourceUrl,
    verifiedOn,
    verifiedBy,
    verificationMethod,
    updatedAt,
    updatedBy,
  } = raw;
  if (entryKind !== 'helpline' && entryKind !== 'hospital') return null;
  if (typeof entryId !== 'string' || !entryId.trim() || entryId.length > 120)
    return null;
  if (docId !== undefined && docId !== buildOverrideKey(entryKind, entryId))
    return null;
  if (typeof phone !== 'string') return null;
  const cleanPhone = phone.trim();
  // Dialable characters only; 3-digit short codes stay possible for
  // helplines, hospital hotlines are 5+, mobiles/landlines longer.
  if (!/^\+?[\d\s()-]+$/.test(cleanPhone)) return null;
  const digits = cleanPhone.replace(/\D/g, '');
  if (digits.length < 3 || digits.length > 15) return null;
  if (
    typeof sourceName !== 'string' ||
    typeof sourceUrl !== 'string' ||
    typeof verifiedOn !== 'string' ||
    typeof verifiedBy !== 'string' ||
    typeof verificationMethod !== 'string'
  )
    return null;
  if (
    !hasRequiredProvenance({
      sourceName,
      sourceUrl,
      verifiedOn,
      verifiedBy,
      verificationMethod: verificationMethod as VerificationMethod,
    })
  )
    return null;
  // A future verification date is not provenance, it is a typo/forgery.
  if (Date.parse(`${verifiedOn}T00:00:00Z`) > now + MS_PER_DAY) return null;
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt) || updatedAt <= 0)
    return null;
  if (typeof updatedBy !== 'string' || !updatedBy.trim()) return null;
  return {
    entryKind,
    entryId,
    phone: cleanPhone,
    sourceName: sourceName.trim(),
    sourceUrl: sourceUrl.trim(),
    verifiedOn,
    verifiedBy: verifiedBy.trim(),
    verificationMethod: verificationMethod as VerificationMethod,
    updatedAt,
    updatedBy,
  };
}

/**
 * Safety guards that hold even for a well-formed, human-approved doc:
 * - 999 entry itself is never overridden;
 * - no other entry may be overridden TO 999 (impersonation / a second
 *   999 in the list);
 * - Kaan Pete Roi's number is pinned — an override may refresh its
 *   provenance, but a different number is rejected outright, and its
 *   hours/cost copy never comes from an override (daily 3pm–3am, not
 *   24/7, never claimed free), so they cannot be weakened here.
 */
export function isOverrideApplicable(
  override: DirectoryProvenanceOverride,
): boolean {
  if (override.entryKind === 'helpline' && override.entryId === PROTECTED_HELPLINE_ID)
    return false;
  const digits = normalizeBdPhone(override.phone);
  if (digits === '999') return false;
  if (
    override.entryKind === 'helpline' &&
    override.entryId === KAAN_PETE_ROI_ID &&
    digits !== KAAN_PETE_ROI_PHONE_DIGITS
  )
    return false;
  return true;
}

export type DirectoryOverrideMap = ReadonlyMap<
  string,
  DirectoryProvenanceOverride
>;

/** Index validated, applicable overrides by canonical key. */
export function buildOverrideMap(
  overrides: readonly DirectoryProvenanceOverride[],
): DirectoryOverrideMap {
  const map = new Map<string, DirectoryProvenanceOverride>();
  for (const override of overrides) {
    if (!isOverrideApplicable(override)) continue;
    const key = buildOverrideKey(override.entryKind, override.entryId);
    const existing = map.get(key);
    if (!existing || override.updatedAt >= existing.updatedAt) {
      map.set(key, override);
    }
  }
  return map;
}

export interface OverridableHelpline {
  id: string;
  phone: string;
  tel: string;
  sourceName: string | { en: string; bn: string };
  sourceUrl: string;
  verifiedOn: string;
  verifiedBy: string;
  verificationMethod: VerificationMethod;
  overrideApplied?: boolean;
}

/**
 * Apply approved helpline overrides over verified entries. Only the
 * phone and its provenance change — name, description, hours and cost
 * always stay the verified copy, so an override cannot weaken hours
 * or cost honesty. 999 is pinned first whatever the input order.
 */
export function applyHelplineOverrides<T extends OverridableHelpline>(
  helplines: readonly T[],
  overrides: DirectoryOverrideMap,
): T[] {
  const applied = helplines.map((helpline) => {
    if (helpline.id === PROTECTED_HELPLINE_ID) return helpline;
    const override = overrides.get(buildOverrideKey('helpline', helpline.id));
    if (!override || !isOverrideApplicable(override)) return helpline;
    return {
      ...helpline,
      phone: override.phone,
      tel: override.phone.replace(/[^\d+]/g, ''),
      sourceName:
        typeof helpline.sourceName === 'string'
          ? override.sourceName
          : { en: override.sourceName, bn: override.sourceName },
      sourceUrl: override.sourceUrl,
      verifiedOn: override.verifiedOn,
      verifiedBy: override.verifiedBy,
      verificationMethod: override.verificationMethod,
      overrideApplied: true,
    };
  });
  const first = applied.filter((h) => h.id === PROTECTED_HELPLINE_ID);
  const rest = applied.filter((h) => h.id !== PROTECTED_HELPLINE_ID);
  return [...first, ...rest];
}
