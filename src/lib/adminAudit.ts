/**
 * Pure audit-log, diff, version-numbering, and optimistic-conflict helpers
 * for `siteContent`, moderators, and directory review actions (#382).
 */
import type {
  AuditAction,
  AuditDiffField,
  SiteContentItem,
  SiteContentSnapshot,
  SiteContentVersion,
} from '../types';

export const MAX_DIFF_VALUE_LENGTH = 200;
export const MAX_DIFF_FIELDS = 15;

/** Deterministic hex digest for emails stored in immutable audit entries. */
export async function hashActorEmail(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return 'unknown';
  try {
    if (
      typeof globalThis.crypto !== 'undefined' &&
      globalThis.crypto.subtle
    ) {
      const data = new TextEncoder().encode(normalized);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    /* fall through to deterministic non-crypto hash when SubtleCrypto is absent */
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `fnv-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function truncateDiffValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  const text = typeof value === 'boolean' ? String(value) : String(value).trim();
  if (text.length <= MAX_DIFF_VALUE_LENGTH) return text;
  return `${text.slice(0, MAX_DIFF_VALUE_LENGTH - 1)}…`;
}

export function toSiteContentSnapshot(
  item: Partial<SiteContentItem>,
): SiteContentSnapshot {
  const snapshot: SiteContentSnapshot = {
    section: item.section ?? 'general',
    title: (item.title ?? '').trim(),
    subtitle: (item.subtitle ?? '').trim(),
    body: (item.body ?? '').trim(),
    reference: (item.reference ?? '').trim(),
    sourceUrl: (item.sourceUrl ?? '').trim(),
    published: Boolean(item.published),
  };
  const titleBn = (item.titleBn ?? '').trim();
  const subtitleBn = (item.subtitleBn ?? '').trim();
  const bodyBn = (item.bodyBn ?? '').trim();
  if (titleBn) snapshot.titleBn = titleBn;
  if (subtitleBn) snapshot.subtitleBn = subtitleBn;
  if (bodyBn) snapshot.bodyBn = bodyBn;
  if (item.faithPath) snapshot.faithPath = item.faithPath;
  return snapshot;
}

const SNAPSHOT_FIELDS: (keyof SiteContentSnapshot)[] = [
  'section',
  'title',
  'subtitle',
  'body',
  'titleBn',
  'subtitleBn',
  'bodyBn',
  'faithPath',
  'reference',
  'sourceUrl',
  'published',
];

function normalizeDiffValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  return typeof value === 'boolean' ? String(value) : String(value).trim();
}

export function computeContentDiff(
  before: SiteContentSnapshot | null,
  after: SiteContentSnapshot | null,
): AuditDiffField[] {
  const diffs: AuditDiffField[] = [];
  for (const field of SNAPSHOT_FIELDS) {
    // Compare the FULL values first: truncating before comparing hid
    // any change past char 200 of a long body, so the audit log missed
    // it and the history UI hid the Restore button for that version.
    // Only the stored/displayed before/after are truncated.
    const prev = before ? normalizeDiffValue(before[field]) : '';
    const next = after ? normalizeDiffValue(after[field]) : '';
    if (prev !== next) {
      diffs.push({
        field,
        before: truncateDiffValue(prev),
        after: truncateDiffValue(next),
      });
      if (diffs.length >= MAX_DIFF_FIELDS) break;
    }
  }
  return diffs;
}

export function nextVersionNumber(
  existingVersions: Pick<SiteContentVersion, 'version'>[],
  docVersion?: number,
): number {
  let max = typeof docVersion === 'number' && docVersion > 0 ? docVersion : 0;
  for (const v of existingVersions) {
    if (v.version > max) max = v.version;
  }
  return max + 1;
}

/**
 * Optimistic concurrency guard: returns true if the server doc's `updatedAt`
 * moved away from the version the editor loaded.
 */
export function detectContentConflict(
  currentUpdatedAt: number | undefined,
  expectedUpdatedAt: number | undefined,
): boolean {
  if (expectedUpdatedAt === undefined) return false;
  return currentUpdatedAt !== expectedUpdatedAt;
}

export function inferContentAction(
  isCreate: boolean,
  before: SiteContentSnapshot | null,
  after: SiteContentSnapshot,
  isRollback = false,
): AuditAction {
  if (isRollback) return 'content.rollback';
  if (isCreate) return 'content.create';
  if (before && !before.published && after.published) {
    const contentUnchanged = computeContentDiff(
      { ...before, published: after.published },
      after,
    ).length === 0;
    if (contentUnchanged) return 'content.publish';
  }
  if (before && before.published && !after.published) {
    const contentUnchanged = computeContentDiff(
      { ...before, published: after.published },
      after,
    ).length === 0;
    if (contentUnchanged) return 'content.unpublish';
  }
  return 'content.update';
}

export function versionReasonFromAction(
  action: AuditAction,
): SiteContentVersion['reason'] {
  switch (action) {
    case 'content.create':
      return 'create';
    case 'content.publish':
      return 'publish';
    case 'content.unpublish':
      return 'unpublish';
    case 'content.rollback':
      return 'rollback';
    default:
      return 'update';
  }
}

export const AUDIT_FIELD_LABELS: Record<string, { en: string; bn: string }> = {
  section: { en: 'Section', bn: 'বিভাগ' },
  title: { en: 'Title (EN)', bn: 'শিরোনাম (EN)' },
  subtitle: { en: 'Subtitle (EN)', bn: 'উপ-শিরোনাম (EN)' },
  body: { en: 'Content (EN)', bn: 'মূল লেখা (EN)' },
  titleBn: { en: 'Title (BN)', bn: 'শিরোনাম (BN)' },
  subtitleBn: { en: 'Subtitle (BN)', bn: 'উপ-শিরোনাম (BN)' },
  bodyBn: { en: 'Content (BN)', bn: 'মূল লেখা (BN)' },
  faithPath: { en: 'Faith path', bn: 'বিশ্বাসের পথ' },
  reference: { en: 'Reference', bn: 'রেফারেন্স' },
  sourceUrl: { en: 'Source URL', bn: 'উৎসের লিংক' },
  published: { en: 'Published', bn: 'প্রকাশিত' },
  email: { en: 'Email', bn: 'ইমেইল' },
  expiresAt: { en: 'Expiry', bn: 'মেয়াদ' },
  scopes: { en: 'Scopes', bn: 'অনুমতি' },
  name: { en: 'Name', bn: 'নাম' },
  phone: { en: 'Phone', bn: 'ফোন' },
  sourceName: { en: 'Source name', bn: 'উৎসের নাম' },
  verifiedOn: { en: 'Verified date', bn: 'যাচাইয়ের তারিখ' },
  verifiedBy: { en: 'Verified by', bn: 'যাচাইকারী' },
  verificationMethod: { en: 'Method', bn: 'পদ্ধতি' },
};
