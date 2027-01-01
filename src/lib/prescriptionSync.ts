/**
 * Firestore sync for the prescription vault (Abid, 2 Jan 2027:
 * prescription data goes to the DB).
 *
 * Signed-in verified users only: records live at
 * users/{uid}/prescriptions/{id} and the patient profile at
 * users/{uid}/prescriptionProfile/default. Firestore rules make
 * both owner-only (no other patient, doctor, psychologist, admin
 * or moderator read path). Guests keep the local IndexedDB vault
 * only; guest records are never adopted into an account.
 *
 * Attachment cap: a Firestore document is at most 1 MiB, while a
 * vault attachment may be up to 5 MB. Attachments whose data URL
 * fits safely sync with the record; larger ones stay on this
 * device only and the cloud copy carries attachmentLocalOnly so
 * the UI can say so honestly instead of claiming full sync.
 */
import {
  readPrescriptionVault,
  writePrescriptionVaultState,
  type PatientProfile,
  type PrescriptionRecord,
  type PrescriptionStoreState,
} from './prescriptions';

/** Max data-URL length synced inline (keeps the doc under 1 MiB). */
export const MAX_SYNCED_ATTACHMENT_CHARS = 650_000;

export interface CloudPrescriptionRecord extends Omit<PrescriptionRecord, 'attachment'> {
  attachment?: PrescriptionRecord['attachment'];
  attachmentLocalOnly: boolean;
}

export function toCloudRecord(record: PrescriptionRecord): CloudPrescriptionRecord {
  const { attachment, ...rest } = record;
  const fits =
    attachment !== undefined &&
    attachment.dataUrl.length <= MAX_SYNCED_ATTACHMENT_CHARS;
  return {
    ...rest,
    ...(fits ? { attachment } : {}),
    attachmentLocalOnly: attachment !== undefined && !fits,
  };
}

export function fromCloudRecord(raw: Record<string, unknown>): PrescriptionRecord | null {
  if (!raw || typeof raw.id !== 'string' || !raw.id) return null;
  const { attachmentLocalOnly: _ignored, ...rest } = raw as CloudPrescriptionRecord &
    Record<string, unknown>;
  void _ignored;
  return rest as unknown as PrescriptionRecord;
}

/** Newer updatedAt wins per record; a local-only attachment is kept. */
export function mergePrescriptionStates(
  local: PrescriptionStoreState,
  cloudRecords: PrescriptionRecord[],
  cloudProfile: PatientProfile | null,
): PrescriptionStoreState {
  const byId = new Map<string, PrescriptionRecord>();
  for (const record of cloudRecords) byId.set(record.id, record);
  for (const record of local.prescriptions) {
    const cloud = byId.get(record.id);
    if (!cloud || record.updatedAt >= cloud.updatedAt) {
      byId.set(record.id, record);
    } else if (!cloud.attachment && record.attachment) {
      byId.set(record.id, { ...cloud, attachment: record.attachment });
    }
  }
  const profile =
    cloudProfile && cloudProfile.updatedAt > local.profile.updatedAt
      ? cloudProfile
      : local.profile;
  return { profile, prescriptions: [...byId.values()] };
}

async function dbHelpers() {
  return import('./db');
}

/** Push one record (or its deletion) after a local mutation. */
export async function pushPrescriptionRecord(
  uid: string,
  record: PrescriptionRecord,
): Promise<void> {
  const { replaceUserDoc } = await dbHelpers();
  await replaceUserDoc(uid, 'prescriptions', record.id, toCloudRecord(record));
}

export async function deleteCloudPrescription(
  uid: string,
  id: string,
): Promise<void> {
  const { deleteItem } = await dbHelpers();
  await deleteItem(uid, 'prescriptions', id);
}

export async function pushPatientProfile(
  uid: string,
  profile: PatientProfile,
): Promise<void> {
  const { replaceUserDoc } = await dbHelpers();
  await replaceUserDoc(uid, 'prescriptionProfile', 'default', profile);
}

export interface PrescriptionSyncResult {
  /** Records still only local because a push failed (offline/rules). */
  remaining: number;
}

/**
 * Sign-in sync: pull the account copy, merge with the local cache
 * (newer wins), write the merged state locally, then push anything
 * the cloud is missing or has older. Failure keeps local data
 * working; the caller retries on reconnect.
 */
export async function syncPrescriptionsWithCloud(
  uid: string,
): Promise<PrescriptionSyncResult> {
  const { listUserDocs, getUserDoc } = await dbHelpers();
  const [local, cloudDocs, cloudProfile] = await Promise.all([
    readPrescriptionVault(uid),
    listUserDocs(uid, 'prescriptions'),
    getUserDoc<PatientProfile>(uid, 'prescriptionProfile', 'default'),
  ]);
  const cloudRecords = cloudDocs
    .map(fromCloudRecord)
    .filter((r): r is PrescriptionRecord => r !== null);
  const merged = mergePrescriptionStates(local, cloudRecords, cloudProfile);
  await writePrescriptionVaultState(merged, uid);

  let remaining = 0;
  const cloudById = new Map(cloudRecords.map((r) => [r.id, r]));
  for (const record of merged.prescriptions) {
    const cloud = cloudById.get(record.id);
    if (cloud && cloud.updatedAt >= record.updatedAt) continue;
    try {
      await pushPrescriptionRecord(uid, record);
    } catch {
      remaining += 1;
    }
  }
  if (!cloudProfile || merged.profile.updatedAt > cloudProfile.updatedAt) {
    if (merged.profile.updatedAt > 0) {
      try {
        await pushPatientProfile(uid, merged.profile);
      } catch {
        remaining += 1;
      }
    }
  }
  return { remaining };
}
