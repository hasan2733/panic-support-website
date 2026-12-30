/**
 * Consent ledger (Blueprint F24) + Privacy Center state (F17).
 *
 * One versioned record per consent change: purpose, scope, policy
 * version, grantedAt / revokedAt. Records never carry sensitive free
 * text. The local ledger is authoritative for gating (it works
 * offline and for guests); signed-in users also mirror each record
 * to users/{uid}/consents/{id} (see PrivacyCenter) so the ledger
 * survives a device change. Export/delete cover both copies: the
 * local store is registered in dataStores LOCAL_STORES and
 * `consents` is a registered Firestore collection.
 *
 * Default semantics (no record yet): features that already require
 * an explicit user action stay usable — tapping Send, tapping
 * "use my location", or turning a reminder on IS the opt-in — so
 * ai-sharing / location / reminders / cloud-sync default to allowed
 * until the user withdraws them here. Share links default OFF:
 * nothing is ever shared unless the user turns them on and then
 * explicitly creates a link. Withdrawing a purpose blocks future
 * processing in the paths that check `isConsentGranted`.
 *
 * Policy-version bumps: a grant recorded under an older
 * CONSENT_POLICY_VERSION no longer counts as granted, so optional
 * features ask again (Privacy Center shows a re-consent notice).
 * Panic Mode / offline tools never check consent and are never
 * blocked.
 */
import {
  alwaysScopedKey,
  getActiveDataScope,
  type DataScope,
} from './dataStores';

export const CONSENT_POLICY_VERSION = 1;

export const CONSENT_PURPOSES = [
  'cloud-sync',
  'ai-sharing',
  'location',
  'reminders',
  'share-links',
] as const;

export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export interface ConsentRecord {
  id: string;
  purpose: ConsentPurpose;
  /** 'guest' or the account uid this record belongs to. */
  scope: string;
  policyVersion: number;
  grantedAt: number;
  revokedAt: number | null;
}

export const CONSENT_CHANGED_EVENT = 'psw-consent-changed';

export const consentStorageKey = (
  scope: DataScope = getActiveDataScope(),
): string => alwaysScopedKey('psw_consents', scope);

const isPurpose = (v: unknown): v is ConsentPurpose =>
  typeof v === 'string' &&
  (CONSENT_PURPOSES as readonly string[]).includes(v);

function isRecord(v: unknown): v is ConsentRecord {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    r.id.length <= 200 &&
    isPurpose(r.purpose) &&
    typeof r.scope === 'string' &&
    typeof r.policyVersion === 'number' &&
    typeof r.grantedAt === 'number' &&
    r.grantedAt > 0 &&
    (r.revokedAt === null ||
      (typeof r.revokedAt === 'number' && r.revokedAt > 0))
  );
}

/** All ledger records for a scope, oldest first. Corrupt data = empty. */
export function readConsentLedger(
  scope: DataScope = getActiveDataScope(),
): ConsentRecord[] {
  try {
    const raw = localStorage.getItem(consentStorageKey(scope));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    const records =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as { records?: unknown }).records
        : null;
    if (!Array.isArray(records)) return [];
    return records.filter(isRecord).slice(-500);
  } catch {
    return [];
  }
}

function writeConsentLedger(
  records: ConsentRecord[],
  scope: DataScope,
): void {
  try {
    localStorage.setItem(
      consentStorageKey(scope),
      JSON.stringify({ records: records.slice(-500) }),
    );
  } catch {
    /* storage unavailable: gating falls back to defaults this session */
  }
  try {
    window.dispatchEvent(new Event(CONSENT_CHANGED_EVENT));
  } catch {
    /* non-DOM */
  }
}

/** Latest record for a purpose, or null if the user never chose. */
export function latestConsent(
  purpose: ConsentPurpose,
  scope: DataScope = getActiveDataScope(),
): ConsentRecord | null {
  const records = readConsentLedger(scope).filter(
    (r) => r.purpose === purpose,
  );
  return records.length > 0 ? records[records.length - 1] : null;
}

/**
 * May this optional processing happen right now? See the header for
 * default semantics. A stale-version grant counts as not granted
 * (re-consent), a revocation always blocks.
 */
export function isConsentGranted(
  purpose: ConsentPurpose,
  scope: DataScope = getActiveDataScope(),
): boolean {
  const latest = latestConsent(purpose, scope);
  if (!latest) return purpose !== 'share-links';
  if (latest.revokedAt !== null) return false;
  return latest.policyVersion >= CONSENT_POLICY_VERSION;
}

/** Purposes whose grant predates the current policy version. */
export function purposesNeedingReconsent(
  scope: DataScope = getActiveDataScope(),
): ConsentPurpose[] {
  return CONSENT_PURPOSES.filter((purpose) => {
    const latest = latestConsent(purpose, scope);
    return (
      latest !== null &&
      latest.revokedAt === null &&
      latest.policyVersion < CONSENT_POLICY_VERSION
    );
  });
}

/**
 * Record a grant or withdrawal. Returns the stored record so the
 * caller can mirror it to Firestore for signed-in users.
 */
export function setConsent(
  purpose: ConsentPurpose,
  granted: boolean,
  scope: DataScope = getActiveDataScope(),
  now: number = Date.now(),
): ConsentRecord {
  const suffix =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const record: ConsentRecord = {
    id: `${purpose}-${now}-${suffix}`,
    purpose,
    scope: scope ?? 'guest',
    policyVersion: CONSENT_POLICY_VERSION,
    grantedAt: now,
    revokedAt: granted ? null : now,
  };
  writeConsentLedger([...readConsentLedger(scope), record], scope);
  return record;
}

/**
 * Merge records mirrored from the account ledger (another device)
 * into the local ledger. Dedupe by id, keep chronological order so
 * `latestConsent` reflects the newest choice across devices.
 * Invalid rows are dropped; returns how many were new.
 */
export function mergeConsentRecords(
  incoming: unknown[],
  scope: DataScope = getActiveDataScope(),
): number {
  const expectedScope = scope ?? 'guest';
  const valid = incoming.filter(
    (r): r is ConsentRecord => isRecord(r) && r.scope === expectedScope,
  );
  if (valid.length === 0) return 0;
  const byId = new Map(readConsentLedger(scope).map((r) => [r.id, r]));
  let added = 0;
  for (const record of valid) {
    if (!byId.has(record.id)) added += 1;
    byId.set(record.id, record);
  }
  if (added === 0) return 0;
  const merged = [...byId.values()].sort(
    (a, b) => a.grantedAt - b.grantedAt || a.id.localeCompare(b.id),
  );
  writeConsentLedger(merged, scope);
  return added;
}
