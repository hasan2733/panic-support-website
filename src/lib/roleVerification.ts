/**
 * Role sign-in verification queue (doctor / psychologist).
 *
 * Contract — `roleProfiles/{uid}`:
 * `{ uid, role: 'patient'|'doctor'|'psychologist',
 *    verificationStatus: 'not_required'|'pending'|'verified'|'rejected',
 *    displayName, specialty, qualification, createdAt, updatedAt,
 *    verifiedBy?, verifiedAt?, rejectionNote? }`
 * Timestamps are epoch millis, matching the rest of the codebase;
 * parsing also tolerates ISO strings / Firestore Timestamps on read.
 *
 * Approving here only flips `verificationStatus`. It does NOT grant a
 * doctor badge: pinned verified answers stay gated by the existing
 * badge + claim system (`doctorBadges`, granted via the owner-admin
 * badge flow in CommunityAdminTab). For doctors the UI prefills that
 * form after approval so the admin completes the badge grant as a
 * separate, audited step.
 *
 * Pure helpers are exported for tests; the Firestore IO functions
 * lazily import the SDK so importing this module never pulls
 * Firestore into a chunk that does not need it.
 */

export type RoleProfileRole = 'patient' | 'doctor' | 'psychologist';
export type VerificationStatus =
  'not_required' | 'pending' | 'verified' | 'rejected';

export interface RoleProfile {
  uid: string;
  role: RoleProfileRole;
  verificationStatus: VerificationStatus;
  displayName: string;
  specialty: string;
  qualification: string;
  createdAt: number;
  updatedAt: number;
  verifiedBy?: string;
  verifiedAt?: number;
  rejectionNote?: string;
}

export const ROLE_PROFILES_COLLECTION = 'roleProfiles';
/** Cap the admin queue read; oldest pending first within the cap. */
export const ROLE_PROFILES_LIMIT = 200;

const ROLES: readonly RoleProfileRole[] = ['patient', 'doctor', 'psychologist'];
const STATUSES: readonly VerificationStatus[] = [
  'not_required',
  'pending',
  'verified',
  'rejected',
];

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Epoch millis from a number, ISO string, or Firestore Timestamp. */
export function roleTimestampToMillis(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value && typeof value === 'object') {
    const maybe = value as {
      toMillis?: unknown;
      seconds?: unknown;
      nanoseconds?: unknown;
    };
    if (typeof maybe.toMillis === 'function') {
      const ms = (maybe.toMillis as () => unknown).call(value);
      return typeof ms === 'number' && Number.isFinite(ms) ? ms : 0;
    }
    if (typeof maybe.seconds === 'number') {
      const nanos =
        typeof maybe.nanoseconds === 'number' ? maybe.nanoseconds : 0;
      return maybe.seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  return 0;
}

/**
 * Parse one `roleProfiles/{uid}` document. Returns null for anything
 * that does not match the contract's role/status enums, so malformed
 * docs never enter the admin queue.
 */
export function parseRoleProfile(
  uid: string,
  raw: Record<string, unknown> | null | undefined,
): RoleProfile | null {
  if (!uid || !raw || typeof raw !== 'object') return null;
  const role = raw.role;
  const status = raw.verificationStatus;
  if (!ROLES.includes(role as RoleProfileRole)) return null;
  if (!STATUSES.includes(status as VerificationStatus)) return null;
  const profile: RoleProfile = {
    uid,
    role: role as RoleProfileRole,
    verificationStatus: status as VerificationStatus,
    displayName: asString(raw.displayName),
    specialty: asString(raw.specialty),
    qualification: asString(raw.qualification),
    createdAt: roleTimestampToMillis(raw.createdAt),
    updatedAt: roleTimestampToMillis(raw.updatedAt),
  };
  const verifiedBy = asString(raw.verifiedBy);
  if (verifiedBy) profile.verifiedBy = verifiedBy;
  const verifiedAt = roleTimestampToMillis(raw.verifiedAt);
  if (verifiedAt) profile.verifiedAt = verifiedAt;
  const rejectionNote = asString(raw.rejectionNote);
  if (rejectionNote) profile.rejectionNote = rejectionNote;
  return profile;
}

/** Only doctor/psychologist profiles ever need admin verification. */
export function isPendingVerification(profile: RoleProfile): boolean {
  return (
    profile.verificationStatus === 'pending' &&
    (profile.role === 'doctor' || profile.role === 'psychologist')
  );
}

/** Pending queue, oldest request first. */
export function pendingVerificationQueue(
  profiles: readonly RoleProfile[],
): RoleProfile[] {
  return profiles
    .filter(isPendingVerification)
    .sort((a, b) => a.createdAt - b.createdAt || a.uid.localeCompare(b.uid));
}

/** Recently decided (verified/rejected), newest decision first. */
export function decidedRoleProfiles(
  profiles: readonly RoleProfile[],
  limit = 20,
): RoleProfile[] {
  return profiles
    .filter(
      (p) =>
        (p.role === 'doctor' || p.role === 'psychologist') &&
        (p.verificationStatus === 'verified' ||
          p.verificationStatus === 'rejected'),
    )
    .sort(
      (a, b) =>
        (b.verifiedAt ?? b.updatedAt) - (a.verifiedAt ?? a.updatedAt) ||
        a.uid.localeCompare(b.uid),
    )
    .slice(0, Math.max(0, limit));
}

export interface ApproveRoleVerificationPayload {
  verificationStatus: 'verified';
  verifiedBy: string;
  verifiedAt: number;
  updatedAt: number;
  rejectionNote: '';
}

export interface RejectRoleVerificationPayload {
  verificationStatus: 'rejected';
  verifiedBy: string;
  verifiedAt: number;
  updatedAt: number;
  rejectionNote: string;
}

function requireAdminUid(adminUid: string): string {
  const uid = adminUid.trim();
  if (!uid) throw new Error('admin-uid-required');
  return uid;
}

/** Firestore update payload for approving a role profile. */
export function buildApproveRoleVerificationPayload(
  adminUid: string,
  now: number = Date.now(),
): ApproveRoleVerificationPayload {
  return {
    verificationStatus: 'verified',
    verifiedBy: requireAdminUid(adminUid),
    verifiedAt: now,
    updatedAt: now,
    // Clear any note left by an earlier rejection.
    rejectionNote: '',
  };
}

/** Firestore update payload for rejecting; a note is required. */
export function buildRejectRoleVerificationPayload(
  adminUid: string,
  rejectionNote: string,
  now: number = Date.now(),
): RejectRoleVerificationPayload {
  const note = rejectionNote.trim();
  if (!note) throw new Error('rejection-note-required');
  return {
    verificationStatus: 'rejected',
    verifiedBy: requireAdminUid(adminUid),
    verifiedAt: now,
    updatedAt: now,
    rejectionNote: note,
  };
}

/**
 * Prefill for the existing doctor-badge grant form. Doctors only —
 * psychologists have no badge/pinned-answer path, and approving a
 * role profile must never silently create a badge.
 */
export function doctorBadgePrefillFor(
  profile: RoleProfile,
): { uid: string; displayName: string; specialty: string } | null {
  if (profile.role !== 'doctor') return null;
  return {
    uid: profile.uid,
    displayName: profile.displayName,
    specialty: profile.specialty,
  };
}

/**
 * Live read of every profile the admin queue cares about
 * (pending/verified/rejected). Patients (`not_required`) are never
 * fetched. Throws on permission/network errors so the UI can show an
 * honest error state instead of a fake empty queue.
 */
export async function listRoleProfilesForAdmin(): Promise<RoleProfile[]> {
  const [{ collection, getDocs, limit, query, where }, { db }] =
    await Promise.all([import('firebase/firestore'), import('./firestore')]);
  const snap = await getDocs(
    query(
      collection(db, ROLE_PROFILES_COLLECTION),
      where('verificationStatus', 'in', ['pending', 'verified', 'rejected']),
      limit(ROLE_PROFILES_LIMIT),
    ),
  );
  const profiles: RoleProfile[] = [];
  snap.forEach((docSnap) => {
    const parsed = parseRoleProfile(
      docSnap.id,
      docSnap.data() as Record<string, unknown>,
    );
    if (parsed) profiles.push(parsed);
  });
  return profiles;
}

/** Apply an approve/reject payload to `roleProfiles/{uid}`. */
export async function decideRoleVerification(
  uid: string,
  payload: ApproveRoleVerificationPayload | RejectRoleVerificationPayload,
): Promise<void> {
  const target = uid.trim();
  if (!target) throw new Error('uid-required');
  const [{ doc, updateDoc }, { db }] = await Promise.all([
    import('firebase/firestore'),
    import('./firestore'),
  ]);
  await updateDoc(doc(db, ROLE_PROFILES_COLLECTION, target), { ...payload });
}
