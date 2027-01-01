/**
 * Role profiles: who an account joined as — patient, doctor, or
 * psychologist — and, for professionals, whether the app owner has
 * verified that claim yet.
 *
 * Contract (shared by every zone working on role sign-in):
 * Firestore document `roleProfiles/{uid}`:
 *   { uid, role, verificationStatus, displayName, specialty,
 *     qualification, createdAt, updatedAt,
 *     verifiedBy?, verifiedAt?, rejectionNote? }
 * `createdAt`/`updatedAt`/`verifiedAt` are epoch milliseconds.
 *
 * A self-selected doctor/psychologist always starts `pending` — the
 * client can never create or promote a profile to `verified` (that is
 * an admin action in another zone, enforced again by Firestore
 * rules). Patients are `not_required`. An existing account with no
 * document is a patient by default.
 *
 * Firestore is imported lazily inside the read/write helpers so the
 * sign-in/guest first screen does not download the Firestore SDK
 * before it is needed (#123) — AuthContext imports this module.
 */

export type UserRole = 'patient' | 'doctor' | 'psychologist';

export type VerificationStatus =
  'not_required' | 'pending' | 'verified' | 'rejected';

export interface RoleProfile {
  uid: string;
  role: UserRole;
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

/** What a person picked on the sign-up form (also the OAuth intent). */
export interface RoleSignupChoice {
  role: UserRole;
  displayName?: string;
  specialty?: string;
  qualification?: string;
}

/** Fields the account owner may edit about themselves. Never role/status. */
export interface RoleProfileEditableFields {
  displayName?: string;
  specialty?: string;
  qualification?: string;
}

export const ROLE_PROFILES_COLLECTION = 'roleProfiles';

const DISPLAY_NAME_MAX = 120;
const SPECIALTY_MAX = 120;
const QUALIFICATION_MAX = 200;
const REJECTION_NOTE_MAX = 500;

export function isUserRole(value: unknown): value is UserRole {
  return value === 'patient' || value === 'doctor' || value === 'psychologist';
}

export function isVerificationStatus(
  value: unknown,
): value is VerificationStatus {
  return (
    value === 'not_required' ||
    value === 'pending' ||
    value === 'verified' ||
    value === 'rejected'
  );
}

export function isProfessionalRole(role: UserRole): boolean {
  return role === 'doctor' || role === 'psychologist';
}

/**
 * The only status a client-created profile may start with:
 * professionals wait for owner verification, patients need none.
 */
export function verificationStatusForNewRole(
  role: UserRole,
): VerificationStatus {
  return isProfessionalRole(role) ? 'pending' : 'not_required';
}

export function isPendingVerification(
  profile: Pick<RoleProfile, 'role' | 'verificationStatus'> | null | undefined,
): boolean {
  return (
    !!profile &&
    isProfessionalRole(profile.role) &&
    profile.verificationStatus === 'pending'
  );
}

export function isVerifiedProfessional(
  profile: Pick<RoleProfile, 'role' | 'verificationStatus'> | null | undefined,
): boolean {
  return (
    !!profile &&
    isProfessionalRole(profile.role) &&
    profile.verificationStatus === 'verified'
  );
}

/**
 * Canonical home hash per role, following the app's `#/about` route
 * convention. The patient home is the existing Dashboard at the plain
 * root, so patients get no role hash.
 */
export function homeHashForRole(role: UserRole): string {
  return role === 'patient' ? '' : `#/${role}`;
}

/** Role named by a `#/patient|#/doctor|#/psychologist` deep link, if any. */
export function roleFromHash(hash: string): UserRole | null {
  const normalized = hash.replace(/\/+$/, '').toLowerCase();
  if (normalized === '#/patient') return 'patient';
  if (normalized === '#/doctor') return 'doctor';
  if (normalized === '#/psychologist') return 'psychologist';
  return null;
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Accept epoch ms, a Firestore Timestamp, `{seconds}`, or a Date. */
function toEpochMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.round(value);
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    if (typeof record.toMillis === 'function') {
      try {
        const ms = (record.toMillis as () => unknown)();
        return typeof ms === 'number' && Number.isFinite(ms) && ms > 0
          ? Math.round(ms)
          : null;
      } catch {
        return null;
      }
    }
    if (typeof record.seconds === 'number' && Number.isFinite(record.seconds)) {
      const nanos =
        typeof record.nanoseconds === 'number' ? record.nanoseconds : 0;
      const ms = record.seconds * 1000 + Math.floor(nanos / 1_000_000);
      return ms > 0 ? ms : null;
    }
  }
  return null;
}

/** Build the document a client is allowed to create for a new account. */
export function buildRoleProfile(
  uid: string,
  choice: RoleSignupChoice,
  now: number = Date.now(),
): RoleProfile {
  const role = isUserRole(choice.role) ? choice.role : 'patient';
  const professional = isProfessionalRole(role);
  return {
    uid,
    role,
    verificationStatus: verificationStatusForNewRole(role),
    displayName: cleanText(choice.displayName, DISPLAY_NAME_MAX),
    // Specialty/qualification only mean something for professionals;
    // never store stray professional claims on a patient profile.
    specialty: professional ? cleanText(choice.specialty, SPECIALTY_MAX) : '',
    qualification: professional
      ? cleanText(choice.qualification, QUALIFICATION_MAX)
      : '',
    createdAt: now,
    updatedAt: now,
  };
}

/** In-memory default for existing/no-document accounts and offline reads. */
export function defaultPatientProfile(
  uid: string,
  displayName = '',
  now: number = Date.now(),
): RoleProfile {
  return buildRoleProfile(uid, { role: 'patient', displayName }, now);
}

/**
 * Validate/normalise a stored document. Returns null when the data
 * cannot be trusted as this user's profile (not an object, uid
 * mismatch, unknown role) so callers fall back to the patient
 * default instead of guessing. An unknown verification status is
 * downgraded to the safe starting status for the role — parsing can
 * never manufacture a `verified` professional.
 */
export function parseRoleProfile(
  data: unknown,
  uid: string,
): RoleProfile | null {
  if (typeof data !== 'object' || data === null) return null;
  const record = data as Record<string, unknown>;
  if (typeof record.uid === 'string' && record.uid !== uid) return null;
  if (!isUserRole(record.role)) return null;
  const role = record.role;
  const verificationStatus = isVerificationStatus(record.verificationStatus)
    ? record.verificationStatus
    : verificationStatusForNewRole(role);
  // A patient never needs verification; a professional is never
  // `not_required`. Normalise both contradictions to the safe side.
  const status: VerificationStatus =
    role === 'patient'
      ? 'not_required'
      : verificationStatus === 'not_required'
        ? 'pending'
        : verificationStatus;
  const createdAt = toEpochMs(record.createdAt);
  const updatedAt = toEpochMs(record.updatedAt);
  const profile: RoleProfile = {
    uid,
    role,
    verificationStatus: status,
    displayName: cleanText(record.displayName, DISPLAY_NAME_MAX),
    specialty:
      role === 'patient' ? '' : cleanText(record.specialty, SPECIALTY_MAX),
    qualification:
      role === 'patient'
        ? ''
        : cleanText(record.qualification, QUALIFICATION_MAX),
    createdAt: createdAt ?? updatedAt ?? 0,
    updatedAt: updatedAt ?? createdAt ?? 0,
  };
  if (status === 'verified') {
    const verifiedBy = cleanText(record.verifiedBy, DISPLAY_NAME_MAX);
    const verifiedAt = toEpochMs(record.verifiedAt);
    if (verifiedBy) profile.verifiedBy = verifiedBy;
    if (verifiedAt) profile.verifiedAt = verifiedAt;
  }
  if (status === 'rejected') {
    const rejectionNote = cleanText(record.rejectionNote, REJECTION_NOTE_MAX);
    if (rejectionNote) profile.rejectionNote = rejectionNote;
  }
  return profile;
}

/**
 * Sanitise self-editable fields; role/status keys are dropped by
 * design. Only fields actually provided are returned, so a partial
 * update never blanks the others.
 */
export function sanitizeEditableFields(
  fields: RoleProfileEditableFields,
): Partial<Required<RoleProfileEditableFields>> {
  const clean: Partial<Required<RoleProfileEditableFields>> = {};
  if (fields.displayName !== undefined) {
    clean.displayName = cleanText(fields.displayName, DISPLAY_NAME_MAX);
  }
  if (fields.specialty !== undefined) {
    clean.specialty = cleanText(fields.specialty, SPECIALTY_MAX);
  }
  if (fields.qualification !== undefined) {
    clean.qualification = cleanText(fields.qualification, QUALIFICATION_MAX);
  }
  return clean;
}

// ---------------------------------------------------------------------------
// Pending sign-up role intent (OAuth redirect round-trip)
// ---------------------------------------------------------------------------

export const PENDING_ROLE_INTENT_KEY = 'psw_pending_role_signup';

/**
 * Remember the role chosen on the sign-up form before leaving for an
 * OAuth provider (Google/GitHub redirect), so the returning new
 * account is created with that role. Session storage only: it dies
 * with the tab and is cleared once a profile exists or on sign-out.
 */
export function writePendingRoleIntent(choice: RoleSignupChoice): void {
  try {
    const role = isUserRole(choice.role) ? choice.role : 'patient';
    const professional = isProfessionalRole(role);
    sessionStorage.setItem(
      PENDING_ROLE_INTENT_KEY,
      JSON.stringify({
        role,
        displayName: cleanText(choice.displayName, DISPLAY_NAME_MAX),
        specialty: professional
          ? cleanText(choice.specialty, SPECIALTY_MAX)
          : '',
        qualification: professional
          ? cleanText(choice.qualification, QUALIFICATION_MAX)
          : '',
      }),
    );
  } catch {
    /* private mode: OAuth signup falls back to the patient default */
  }
}

export function readPendingRoleIntent(): RoleSignupChoice | null {
  try {
    const raw = sessionStorage.getItem(PENDING_ROLE_INTENT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (!isUserRole(record.role)) return null;
    return {
      role: record.role,
      displayName: cleanText(record.displayName, DISPLAY_NAME_MAX),
      specialty: cleanText(record.specialty, SPECIALTY_MAX),
      qualification: cleanText(record.qualification, QUALIFICATION_MAX),
    };
  } catch {
    return null;
  }
}

export function clearPendingRoleIntent(): void {
  try {
    sessionStorage.removeItem(PENDING_ROLE_INTENT_KEY);
  } catch {
    /* nothing to clear */
  }
}

// ---------------------------------------------------------------------------
// Firestore read/create/update (lazy SDK import, see header)
// ---------------------------------------------------------------------------

async function roleProfileRef(uid: string) {
  const [{ doc }, { db }] = await Promise.all([
    import('firebase/firestore'),
    import('./firestore'),
  ]);
  return doc(db, ROLE_PROFILES_COLLECTION, uid);
}

/** Read the stored profile; null when there is no (valid) document. */
export async function fetchRoleProfile(
  uid: string,
): Promise<RoleProfile | null> {
  const { getDoc } = await import('firebase/firestore');
  const snap = await getDoc(await roleProfileRef(uid));
  return snap.exists() ? parseRoleProfile(snap.data(), uid) : null;
}

/**
 * Create the profile document only if none exists yet (transaction,
 * so a race with another tab/admin can never overwrite a verified or
 * rejected status). Returns the profile that is stored afterwards —
 * the pre-existing one when there already was one. New documents are
 * only ever `pending` (professional) or `not_required` (patient).
 */
export async function createRoleProfileIfAbsent(
  uid: string,
  choice: RoleSignupChoice,
  now: number = Date.now(),
): Promise<RoleProfile> {
  const [{ runTransaction }, { db }] = await Promise.all([
    import('firebase/firestore'),
    import('./firestore'),
  ]);
  const ref = await roleProfileRef(uid);
  const created = buildRoleProfile(uid, choice, now);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists()) {
      return parseRoleProfile(snap.data(), uid) ?? created;
    }
    tx.set(ref, { ...created });
    return created;
  });
}

/**
 * Update only displayName/specialty/qualification (+updatedAt).
 * Role and verification status are never written here, so a pending
 * professional cannot self-verify by editing their profile.
 */
export async function updateRoleProfileFields(
  uid: string,
  fields: RoleProfileEditableFields,
  now: number = Date.now(),
): Promise<
  Partial<Required<RoleProfileEditableFields>> & { updatedAt: number }
> {
  const { updateDoc } = await import('firebase/firestore');
  const clean = sanitizeEditableFields(fields);
  await updateDoc(await roleProfileRef(uid), { ...clean, updatedAt: now });
  return { ...clean, updatedAt: now };
}
