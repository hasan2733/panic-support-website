/**
 * Prescription vault & patient profile. Local IndexedDB cache
 * (account/guest-scoped); for signed-in verified users records
 * also sync to their own private Firestore tree
 * (users/{uid}/prescriptions, owner-only rules — see
 * lib/prescriptionSync). Never sent to any third-party AI.
 *
 * Safety boundary: the app NEVER auto-reads, guesses, recommends, or
 * modifies medicine dosages from uploaded photos/PDFs. Users attach
 * their own doctor's prescription (camera photo, gallery image, or PDF)
 * and record/confirm the exact text written by their doctor, then send
 * any medicine to the existing Medicine & Routine reminders store with
 * one tap.
 */
import {
  getActiveDataScope,
  scopeName,
  type DataScope,
} from './dataStores';
import type { RoutineFood } from './routine';

export const PRESCRIPTIONS_CHANGED_EVENT = 'psw-prescriptions-changed';
export const MAX_PRESCRIPTION_FILE_BYTES = 5 * 1024 * 1024; // 5 MB cap

export interface PrescriptionAttachment {
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
}

export interface PrescriptionMedicine {
  id: string;
  name: string;
  /** Generic name printed on the strip/box or prescription (e.g. clonazepam). */
  genericName?: string;
  /** Exact dosage wording entered by the user from the prescription. */
  doseText: string;
  times: string[];
  food: RoutineFood | '';
  durationLabel: string;
  endDate: string;
  note: string;
  /** True when the doctor marked this as-needed (PRN) rather than daily. */
  asNeeded?: boolean;
  /** Optional doctor-stated limit copied verbatim by the user (never guessed). */
  limitNote?: string;
}

/**
 * Pure name check for commonly habit-forming as-needed benzodiazepines /
 * sleeping pills. Checks BOTH the brand name and the user-entered generic
 * name — because many different brand names share the same generic (e.g.
 * Rivotril, Lonazep, and other brands all contain `clonazepam`).
 *
 * This NEVER diagnoses, prescribes, sets a dosage, or tells a user to stop —
 * it only surfaces a calm reminder to check the generic name with a doctor
 * or pharmacist, follow the written limit, and avoid auto-scheduling an
 * as-needed medicine as a daily reminder.
 */
const CLONAZEPAM_RE =
  /\b(clonazepam|cloroepan|clonotril|rivotril|revotril|lonazep|klonopin|epitra)\b|রাইভোট্রিল|রিভোট্রিল|লোনাজেপ|ক্লোনাজেপাম/i;

const OTHER_SEDATIVE_RE =
  /\b(alprazolam|xanax|alprax|lorazepam|ativan|diazepam|valium|sedil|midazolam|bromazepam|laxyl|clobazam|frisium|zolpidem|zopiclone)\b|অ্যালপ্রাজোলাম|লোরাজেপাম|ডায়াজেপাম|ব্রোমাজেপাম|সেডিল|জলপিডেম/i;

export function cautionGenericMatch(
  name: string,
  genericName = '',
): 'clonazepam' | 'sedative' | null {
  const combined = `${name} ${genericName}`.trim();
  if (!combined) return null;
  if (CLONAZEPAM_RE.test(combined)) return 'clonazepam';
  if (OTHER_SEDATIVE_RE.test(combined)) return 'sedative';
  return null;
}

export function isAsNeededCautionMedicine(
  name: string,
  genericName = '',
): boolean {
  return cautionGenericMatch(name, genericName) !== null;
}

export interface PrescriptionRecord {
  id: string;
  doctorName: string;
  specialty: string;
  hospital: string;
  visitDate: string;
  nextVisitDate: string;
  notes: string;
  status: 'active' | 'archived';
  attachment?: PrescriptionAttachment;
  medicines: PrescriptionMedicine[];
  createdAt: number;
  updatedAt: number;
}

export interface PatientProfile {
  fullName: string;
  ageText: string;
  bloodGroup: string;
  allergies: string;
  emergencyNote: string;
  updatedAt: number;
}

export interface PrescriptionStoreState {
  profile: PatientProfile;
  prescriptions: PrescriptionRecord[];
}

export const EMPTY_PATIENT_PROFILE: PatientProfile = {
  fullName: '',
  ageText: '',
  bloodGroup: '',
  allergies: '',
  emergencyNote: '',
  updatedAt: 0,
};

const DB_NAME = 'psw_prescriptions_v1';
const DB_VERSION = 1;
const STORE_NAME = 'vaults';

const emptyState = (): PrescriptionStoreState => ({
  profile: { ...EMPTY_PATIENT_PROFILE },
  prescriptions: [],
});

const memoryFallback = new Map<string, PrescriptionStoreState>();

function emitChanged(): void {
  try {
    window.dispatchEvent(new Event(PRESCRIPTIONS_CHANGED_EVENT));
  } catch {
    /* non-DOM environment */
  }
}

/** Best-effort cloud push for a signed-in scope; guest stays local. */
function syncToCloud(scope: DataScope, run: (uid: string) => Promise<void>): void {
  if (!scope) return;
  void import('./prescriptionSync')
    .then(() => run(scope))
    .catch(() => {
      /* offline / rules not published yet: local cache stays, sign-in sync retries */
    });
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function sanitizeState(raw: unknown): PrescriptionStoreState {
  if (!raw || typeof raw !== 'object') return emptyState();
  const obj = raw as Partial<PrescriptionStoreState>;
  const profileRaw = (obj.profile ?? {}) as Partial<PatientProfile>;
  const profile: PatientProfile = {
    fullName: typeof profileRaw.fullName === 'string' ? profileRaw.fullName.slice(0, 120) : '',
    ageText: typeof profileRaw.ageText === 'string' ? profileRaw.ageText.slice(0, 20) : '',
    bloodGroup: typeof profileRaw.bloodGroup === 'string' ? profileRaw.bloodGroup.slice(0, 12) : '',
    allergies: typeof profileRaw.allergies === 'string' ? profileRaw.allergies.slice(0, 400) : '',
    emergencyNote:
      typeof profileRaw.emergencyNote === 'string' ? profileRaw.emergencyNote.slice(0, 400) : '',
    updatedAt: typeof profileRaw.updatedAt === 'number' ? profileRaw.updatedAt : 0,
  };
  const prescriptions: PrescriptionRecord[] = Array.isArray(obj.prescriptions)
    ? obj.prescriptions
        .filter((p): p is PrescriptionRecord => Boolean(p && typeof p.id === 'string'))
        .map((p) => ({
          ...p,
          doctorName: typeof p.doctorName === 'string' ? p.doctorName : '',
          specialty: typeof p.specialty === 'string' ? p.specialty : '',
          hospital: typeof p.hospital === 'string' ? p.hospital : '',
          visitDate: typeof p.visitDate === 'string' ? p.visitDate : '',
          nextVisitDate: typeof p.nextVisitDate === 'string' ? p.nextVisitDate : '',
          notes: typeof p.notes === 'string' ? p.notes : '',
          status: p.status === 'archived' ? ('archived' as const) : ('active' as const),
          medicines: Array.isArray(p.medicines) ? p.medicines : [],
          createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
          updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
        }))
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
          return (b.visitDate || '').localeCompare(a.visitDate || '') || b.updatedAt - a.updatedAt;
        })
    : [];
  return { profile, prescriptions };
}

export async function readPrescriptionVault(
  scope: DataScope = getActiveDataScope(),
): Promise<PrescriptionStoreState> {
  const key = scopeName(scope);
  const db = await openVaultDb();
  if (!db) return memoryFallback.get(key) ?? emptyState();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        const result = req.result ? sanitizeState(req.result) : emptyState();
        memoryFallback.set(key, result);
        resolve(result);
      };
      req.onerror = () => resolve(memoryFallback.get(key) ?? emptyState());
    } catch {
      resolve(memoryFallback.get(key) ?? emptyState());
    }
  });
}

export async function writePrescriptionVaultState(
  state: PrescriptionStoreState,
  scope: DataScope = getActiveDataScope(),
): Promise<void> {
  return writePrescriptionVault(state, scope);
}

async function writePrescriptionVault(
  state: PrescriptionStoreState,
  scope: DataScope = getActiveDataScope(),
): Promise<void> {
  const key = scopeName(scope);
  const clean = sanitizeState(state);
  memoryFallback.set(key, clean);
  const db = await openVaultDb();
  if (db) {
    await new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(clean, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('vault-write-failed'));
      } catch (err) {
        reject(err);
      }
    });
  }
  emitChanged();
}

export async function savePatientProfile(
  patch: Omit<PatientProfile, 'updatedAt'>,
  scope: DataScope = getActiveDataScope(),
): Promise<PrescriptionStoreState> {
  const current = await readPrescriptionVault(scope);
  const next: PrescriptionStoreState = {
    ...current,
    profile: {
      fullName: patch.fullName.trim().slice(0, 120),
      ageText: patch.ageText.trim().slice(0, 20),
      bloodGroup: patch.bloodGroup.trim().slice(0, 12),
      allergies: patch.allergies.trim().slice(0, 400),
      emergencyNote: patch.emergencyNote.trim().slice(0, 400),
      updatedAt: Date.now(),
    },
  };
  await writePrescriptionVault(next, scope);
  syncToCloud(scope, async (uid) => {
    const m = await import('./prescriptionSync');
    await m.pushPatientProfile(uid, next.profile);
  });
  return next;
}

export async function savePrescriptionRecord(
  input: Omit<PrescriptionRecord, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    archivePrevious?: boolean;
  },
  scope: DataScope = getActiveDataScope(),
): Promise<PrescriptionStoreState> {
  const current = await readPrescriptionVault(scope);
  const now = Date.now();
  const id =
    input.id || `rx_${now}_${Math.random().toString(36).slice(2, 8)}`;
  const existing = current.prescriptions.find((p) => p.id === id);
  const nextStatus = input.status === 'archived' ? 'archived' : 'active';
  const record: PrescriptionRecord = {
    id,
    doctorName: input.doctorName.trim().slice(0, 120),
    specialty: input.specialty.trim().slice(0, 120),
    hospital: input.hospital.trim().slice(0, 160),
    visitDate: input.visitDate.trim(),
    nextVisitDate: input.nextVisitDate.trim(),
    notes: input.notes.trim().slice(0, 1200),
    status: nextStatus,
    attachment: input.attachment,
    medicines: input.medicines
      .filter((m) => m.name.trim().length > 0)
      .map((m) => ({
        ...m,
        id: m.id || `med_${now}_${Math.random().toString(36).slice(2, 6)}`,
        name: m.name.trim().slice(0, 80),
        genericName: (m.genericName ?? '').trim().slice(0, 80),
        doseText: m.doseText.trim().slice(0, 80),
        durationLabel: m.durationLabel.trim().slice(0, 60),
        note: m.note.trim().slice(0, 160),
        asNeeded: Boolean(m.asNeeded),
        limitNote: (m.limitNote ?? '').trim().slice(0, 120),
      })),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  const rest = current.prescriptions
    .filter((p) => p.id !== id)
    .map((p) =>
      input.archivePrevious && nextStatus === 'active' && p.status === 'active'
        ? { ...p, status: 'archived' as const, updatedAt: now }
        : p,
    );
  const next: PrescriptionStoreState = {
    ...current,
    prescriptions: [record, ...rest],
  };
  await writePrescriptionVault(next, scope);
  syncToCloud(scope, async (uid) => {
    const m = await import('./prescriptionSync');
    for (const r of next.prescriptions) {
      const before = current.prescriptions.find((p) => p.id === r.id);
      if (!before || before.updatedAt !== r.updatedAt) {
        await m.pushPrescriptionRecord(uid, r);
      }
    }
  });
  return next;
}

export async function setPrescriptionStatus(
  id: string,
  status: 'active' | 'archived',
  scope: DataScope = getActiveDataScope(),
): Promise<PrescriptionStoreState> {
  const current = await readPrescriptionVault(scope);
  const now = Date.now();
  const next: PrescriptionStoreState = {
    ...current,
    prescriptions: current.prescriptions.map((p) => {
      if (p.id === id) return { ...p, status, updatedAt: now };
      if (status === 'active' && p.status === 'active') {
        return { ...p, status: 'archived', updatedAt: now };
      }
      return p;
    }),
  };
  await writePrescriptionVault(next, scope);
  syncToCloud(scope, async (uid) => {
    const m = await import('./prescriptionSync');
    for (const r of next.prescriptions) {
      const before = current.prescriptions.find((p) => p.id === r.id);
      if (!before || before.updatedAt !== r.updatedAt) {
        await m.pushPrescriptionRecord(uid, r);
      }
    }
  });
  return next;
}

export async function deletePrescriptionRecord(
  id: string,
  scope: DataScope = getActiveDataScope(),
): Promise<PrescriptionStoreState> {
  const current = await readPrescriptionVault(scope);
  const next: PrescriptionStoreState = {
    ...current,
    prescriptions: current.prescriptions.filter((p) => p.id !== id),
  };
  await writePrescriptionVault(next, scope);
  syncToCloud(scope, async (uid) => {
    const m = await import('./prescriptionSync');
    await m.deleteCloudPrescription(uid, id);
  });
  return next;
}

export async function clearPrescriptionVault(
  scope: DataScope = getActiveDataScope(),
): Promise<void> {
  const key = scopeName(scope);
  memoryFallback.delete(key);
  const db = await openVaultDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  emitChanged();
}

/** Build a short, safe note carrying the user's exact written dosage text. */
export function buildRoutineNoteFromMedicine(
  med: PrescriptionMedicine,
  doctorName: string,
): string {
  const parts = [
    med.genericName ? `Generic: ${med.genericName}` : '',
    med.doseText ? `As prescribed: ${med.doseText}` : '',
    med.asNeeded ? 'As-needed (follow doctor limit)' : '',
    med.limitNote ? `Doctor note: ${med.limitNote}` : '',
    med.durationLabel || '',
    med.note || '',
    doctorName ? `Dr: ${doctorName}` : '',
  ].filter(Boolean);
  return parts.join(' · ').slice(0, 200);
}

/** Read & optionally downscale image attachments (keeps IndexedDB light). */
export async function readPrescriptionFile(
  file: File,
): Promise<PrescriptionAttachment> {
  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const isImage = file.type.startsWith('image/');
  if (!isPdf && !isImage) {
    throw new Error('unsupported-file-type');
  }
  if (file.size > MAX_PRESCRIPTION_FILE_BYTES) {
    throw new Error('file-too-large');
  }
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('file-read-failed'));
    reader.readAsDataURL(file);
  });
  if (isPdf || typeof Image === 'undefined' || typeof document === 'undefined') {
    return {
      name: file.name || (isPdf ? 'prescription.pdf' : 'prescription.jpg'),
      mimeType: isPdf ? 'application/pdf' : file.type || 'image/jpeg',
      size: file.size,
      dataUrl: rawDataUrl,
    };
  }
  // Compress camera/gallery photos cleanly so mobile shots stay snappy.
  try {
    const compressed = await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('img-decode-failed'));
      img.src = rawDataUrl;
    });
    return {
      name: file.name || 'prescription.jpg',
      mimeType: 'image/jpeg',
      size: Math.round((compressed.length * 3) / 4),
      dataUrl: compressed,
    };
  } catch {
    return {
      name: file.name || 'prescription.jpg',
      mimeType: file.type || 'image/jpeg',
      size: file.size,
      dataUrl: rawDataUrl,
    };
  }
}
