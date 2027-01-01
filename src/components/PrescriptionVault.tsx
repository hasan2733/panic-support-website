/**
 * PrescriptionVault — prescription record manager & patient profile
 * inside Medicine & Routine. Local IndexedDB cache (account/guest-
 * scoped); signed-in verified users also sync to their own private
 * Firestore tree (owner-only). Large attachments stay device-only.
 *
 * - Mobile camera (`capture="environment"`), gallery photo, or PDF upload
 * - Side-by-side attachment preview + medicine entry on laptop/desktop,
 *   stacked cleanly on phones (360px/390px)
 * - Doctor visit replacement (archives old prescription or removes with confirm)
 * - One-tap add to existing Medicine & Routine reminders store
 * - Safety boundary: NO auto-OCR/AI dosage guessing, NO medical/tapering
 *   advice, and automatic calm caution badge for commonly habit-forming
 *   as-needed medicines (e.g. Rivotril, Lonazep, clonazepam) so they are
 *   not accidentally scheduled as daily automatic reminders.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { DATA_SCOPE_CHANGED_EVENT } from '../lib/dataStores';
import {
  MAX_PRESCRIPTION_FILE_BYTES,
  PRESCRIPTIONS_CHANGED_EVENT,
  buildRoutineNoteFromMedicine,
  cautionGenericMatch,
  deletePrescriptionRecord,
  isAsNeededCautionMedicine,
  readPrescriptionFile,
  readPrescriptionVault,
  savePatientProfile,
  savePrescriptionRecord,
  setPrescriptionStatus,
  type PatientProfile,
  type PrescriptionAttachment,
  type PrescriptionMedicine,
  type PrescriptionRecord,
  type PrescriptionStoreState,
} from '../lib/prescriptions';
import {
  isValidRoutineTime,
  upsertRoutineItem,
  type RoutineFood,
} from '../lib/routine';
import {
  Card,
  EmptyState,
  Field,
  GhostButton,
  PrimaryButton,
  SectionTitle,
  confirmDialog,
} from './ui';
import { IconCheck, IconClose, IconPill } from './icons';

const makeMed = (): PrescriptionMedicine => ({
  id: `med_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  name: '',
  genericName: '',
  doseText: '',
  times: ['08:00'],
  food: 'after',
  durationLabel: '',
  endDate: '',
  note: '',
  asNeeded: false,
  limitNote: '',
});

interface RxDraft {
  id?: string;
  doctorName: string;
  specialty: string;
  hospital: string;
  visitDate: string;
  nextVisitDate: string;
  notes: string;
  archivePrevious: boolean;
  attachment?: PrescriptionAttachment;
  medicines: PrescriptionMedicine[];
}

const todayIso = () => {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
};

const blankRxDraft = (hasActive: boolean): RxDraft => ({
  doctorName: '',
  specialty: '',
  hospital: '',
  visitDate: todayIso(),
  nextVisitDate: '',
  notes: '',
  archivePrevious: hasActive,
  medicines: [makeMed()],
});

const draftFromRecord = (record: PrescriptionRecord): RxDraft => ({
  id: record.id,
  doctorName: record.doctorName,
  specialty: record.specialty,
  hospital: record.hospital,
  visitDate: record.visitDate,
  nextVisitDate: record.nextVisitDate,
  notes: record.notes,
  archivePrevious: false,
  attachment: record.attachment,
  medicines:
    record.medicines.length > 0
      ? record.medicines.map((m) => ({ ...m, times: [...m.times] }))
      : [makeMed()],
});

function AttachmentPreview({
  attachment,
  tr,
  onClear,
}: {
  attachment: PrescriptionAttachment;
  tr: (en: string, bn: string) => string;
  onClear?: () => void;
}) {
  const isPdf = attachment.mimeType === 'application/pdf';
  return (
    <div className="rounded-2xl border border-night-700/70 bg-night-950/50 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 truncate text-xs font-medium text-mist-300">
          {attachment.name}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <a
            href={attachment.dataUrl}
            download={attachment.name}
            className="inline-flex min-h-11 items-center rounded-full border border-night-700 px-3 text-xs font-medium text-glow-300 hover:bg-night-850"
          >
            {tr('Download', 'ডাউনলোড')}
          </a>
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              aria-label={tr('Remove attachment', 'ফাইল সরান')}
              className="grid h-11 w-11 place-items-center rounded-full border border-night-700 text-mist-300 hover:text-rosesoft-300"
            >
              <IconClose className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      {isPdf ? (
        <div className="overflow-hidden rounded-xl border border-night-800 bg-night-900">
          <iframe
            title={attachment.name}
            src={attachment.dataUrl}
            className="h-72 w-full bg-white"
          />
        </div>
      ) : (
        <a
          href={attachment.dataUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="block overflow-hidden rounded-xl border border-night-800 bg-night-900"
        >
          <img
            src={attachment.dataUrl}
            alt={tr('Prescription photo', 'প্রেসক্রিপশনের ছবি')}
            className="max-h-96 w-full object-contain"
          />
        </a>
      )}
    </div>
  );
}

export default function PrescriptionVault({
  onRoutineAdded,
}: {
  onRoutineAdded?: () => void;
}) {
  const { tr } = useLanguage();
  const [vault, setVault] = useState<PrescriptionStoreState>({
    profile: {
      fullName: '',
      ageText: '',
      bloodGroup: '',
      allergies: '',
      emergencyNote: '',
      updatedAt: 0,
    },
    prescriptions: [],
  });
  const [loading, setLoading] = useState(true);
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileDraft, setProfileDraft] = useState<
    Omit<PatientProfile, 'updatedAt'>
  >({
    fullName: '',
    ageText: '',
    bloodGroup: '',
    allergies: '',
    emergencyNote: '',
  });
  const [rxDraft, setRxDraft] = useState<RxDraft | null>(null);
  const [formError, setFormError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [fileBusy, setFileBusy] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    const next = await readPrescriptionVault();
    setVault(next);
    setLoading(false);
  }, []);

  useEffect(() => {
    void reload();
    const onChange = () => void reload();
    window.addEventListener(PRESCRIPTIONS_CHANGED_EVENT, onChange);
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, onChange);
    return () => {
      window.removeEventListener(PRESCRIPTIONS_CHANGED_EVENT, onChange);
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, onChange);
    };
  }, [reload]);

  const activeRx = vault.prescriptions.find((p) => p.status === 'active') ?? null;
  const archivedRx = vault.prescriptions.filter((p) => p.status === 'archived');

  const foodLabel = (food: RoutineFood | '') =>
    food === 'before'
      ? tr('Before food', 'খাবারের আগে')
      : food === 'after'
        ? tr('After food', 'খাবারের পরে')
        : food === 'with'
          ? tr('With food', 'খাবারের সঙ্গে')
          : tr('Anytime', 'যেকোনো সময়');

  const openProfileEdit = () => {
    setProfileDraft({
      fullName: vault.profile.fullName,
      ageText: vault.profile.ageText,
      bloodGroup: vault.profile.bloodGroup,
      allergies: vault.profile.allergies,
      emergencyNote: vault.profile.emergencyNote,
    });
    setEditingProfile(true);
  };

  const handleSaveProfile = async () => {
    const next = await savePatientProfile(profileDraft);
    setVault(next);
    setEditingProfile(false);
    setStatusMsg(tr('Patient profile saved. Signed in, it also syncs to your private account database.', 'রোগীর প্রোফাইল সংরক্ষিত হয়েছে। সাইন ইন থাকলে এটি আপনার ব্যক্তিগত অ্যাকাউন্ট ডাটাবেসেও সিঙ্ক হয়।'));
  };

  const handleFile = async (file: File | undefined) => {
    if (!file || !rxDraft) return;
    setFormError('');
    setFileBusy(true);
    try {
      const attachment = await readPrescriptionFile(file);
      setRxDraft((prev) => (prev ? { ...prev, attachment } : prev));
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'file-too-large') {
        setFormError(
          tr(
            `File is larger than ${Math.round(MAX_PRESCRIPTION_FILE_BYTES / 1024 / 1024)} MB. Please choose a smaller photo or PDF.`,
            `ফাইলটি ${Math.round(MAX_PRESCRIPTION_FILE_BYTES / 1024 / 1024)} MB-এর বড়। ছোট ছবি বা PDF বেছে নিন।`,
          ),
        );
      } else {
        setFormError(
          tr(
            'Could not read that file. Please choose an image or PDF.',
            'ফাইলটি পড়া যায়নি। অনুগ্রহ করে ছবি বা PDF বেছে নিন।',
          ),
        );
      }
    } finally {
      setFileBusy(false);
    }
  };

  const updateMedicine = (
    idx: number,
    patch: Partial<PrescriptionMedicine>,
  ) => {
    setRxDraft((prev) => {
      if (!prev) return prev;
      const medicines = prev.medicines.map((m, i) => {
        if (i !== idx) return m;
        const next = { ...m, ...patch };
        if (
          (patch.name !== undefined || patch.genericName !== undefined) &&
          isAsNeededCautionMedicine(next.name, next.genericName)
        ) {
          next.asNeeded = true;
        }
        return next;
      });
      return { ...prev, medicines };
    });
  };

  const handleSaveRx = async () => {
    if (!rxDraft) return;
    const validMeds = rxDraft.medicines.filter((m) => m.name.trim().length > 0);
    if (!rxDraft.doctorName.trim() && !rxDraft.attachment && validMeds.length === 0) {
      setFormError(
        tr(
          'Add a photo/PDF, doctor name, or at least one medicine before saving.',
          'সংরক্ষণের আগে ছবি/PDF, চিকিৎসকের নাম বা অন্তত একটি ওষুধ যোগ করুন।',
        ),
      );
      return;
    }
    setFormError('');
    const next = await savePrescriptionRecord({
      id: rxDraft.id,
      doctorName: rxDraft.doctorName,
      specialty: rxDraft.specialty,
      hospital: rxDraft.hospital,
      visitDate: rxDraft.visitDate,
      nextVisitDate: rxDraft.nextVisitDate,
      notes: rxDraft.notes,
      status: 'active',
      archivePrevious: rxDraft.archivePrevious,
      attachment: rxDraft.attachment,
      medicines: validMeds,
    });
    setVault(next);
    setRxDraft(null);
    setStatusMsg(
      tr(
        'Prescription saved. Signed in, it also syncs to your private account database (a very large photo/PDF stays on this device only).',
        'প্রেসক্রিপশন সংরক্ষিত হয়েছে। সাইন ইন থাকলে এটি আপনার ব্যক্তিগত অ্যাকাউন্ট ডাটাবেসেও সিঙ্ক হয় (খুব বড় ছবি/PDF শুধু এই ডিভাইসেই থাকে)।',
      ),
    );
  };

  const addOneMedicineToRoutine = async (
    rx: PrescriptionRecord,
    med: PrescriptionMedicine,
  ) => {
    const isCaution =
      med.asNeeded || isAsNeededCautionMedicine(med.name, med.genericName);
    if (isCaution) {
      const ok = await confirmDialog(
        tr(
          `“${med.name}” is marked as-needed / caution (e.g. can cause dependence if taken too often). Only add a scheduled reminder if your doctor specifically gave you a regular time. Add reminder anyway?`,
          `“${med.name}” প্রয়োজনমতো / সতর্কতার ওষুধ (বারবার নিলে নির্ভরতা তৈরি হতে পারে)। চিকিৎসক যদি নির্দিষ্ট নিয়মিত সময় দিয়ে থাকেন, তবেই রিমাইন্ডার যোগ করুন। তবুও কি যোগ করবেন?`,
        ),
      );
      if (!ok) return;
    }
    const times = med.times.filter(isValidRoutineTime);
    const saved = upsertRoutineItem({
      name: med.name,
      type: 'medicine',
      times: times.length > 0 ? times : ['08:00'],
      food: med.food || null,
      days: [],
      endDate: med.endDate || undefined,
      note: buildRoutineNoteFromMedicine(med, rx.doctorName),
      enabled: true,
    });
    if (saved) {
      setStatusMsg(
        tr(
          `Added “${med.name}” to your routine reminders.`,
          `“${med.name}” আপনার রুটিন রিমাইন্ডারে যোগ হয়েছে।`,
        ),
      );
      onRoutineAdded?.();
    }
  };

  const addAllRegularToRoutine = (rx: PrescriptionRecord) => {
    let added = 0;
    let skippedPrn = 0;
    for (const med of rx.medicines) {
      if (!med.name.trim()) continue;
      if (
        med.asNeeded ||
        isAsNeededCautionMedicine(med.name, med.genericName)
      ) {
        skippedPrn += 1;
        continue;
      }
      const times = med.times.filter(isValidRoutineTime);
      const saved = upsertRoutineItem({
        name: med.name,
        type: 'medicine',
        times: times.length > 0 ? times : ['08:00'],
        food: med.food || null,
        days: [],
        endDate: med.endDate || undefined,
        note: buildRoutineNoteFromMedicine(med, rx.doctorName),
        enabled: true,
      });
      if (saved) added += 1;
    }
    if (added === 0 && skippedPrn > 0) {
      setStatusMsg(
        tr(
          `Skipped ${skippedPrn} as-needed medicine(s). Follow your doctor's exact written limit for them instead of daily reminders.`,
          `${skippedPrn}টি প্রয়োজনমতো (PRN) ওষুধ বাদ দেওয়া হয়েছে। দৈনিক রিমাইন্ডারের বদলে চিকিৎসকের লেখা সীমা মেনে চলুন।`,
        ),
      );
    } else {
      setStatusMsg(
        tr(
          `Added ${added} medicine(s) to routine${skippedPrn > 0 ? ` (skipped ${skippedPrn} as-needed)` : ''}.`,
          `${added}টি ওষুধ রুটিনে যোগ হয়েছে${skippedPrn > 0 ? ` (${skippedPrn}টি প্রয়োজনমতো ওষুধ বাদ)` : ''}।`,
        ),
      );
    }
    if (added > 0) onRoutineAdded?.();
  };

  const removeRx = async (rx: PrescriptionRecord) => {
    const label = rx.doctorName || rx.visitDate || tr('this prescription', 'এই প্রেসক্রিপশনটি');
    const ok = await confirmDialog(
      tr(
        `Remove prescription from ${label}? Its attached photo/PDF will also be deleted from this device.`,
        `${label}-এর প্রেসক্রিপশন মুছে ফেলবেন? সংযুক্ত ছবি/PDF-ও এই ডিভাইস থেকে মুছে যাবে।`,
      ),
    );
    if (!ok) return;
    const next = await deletePrescriptionRecord(rx.id);
    setVault(next);
    if (rxDraft?.id === rx.id) setRxDraft(null);
    setStatusMsg(tr('Prescription removed.', 'প্রেসক্রিপশন মুছে ফেলা হয়েছে।'));
  };

  const renderMedicineRow = (
    rx: PrescriptionRecord,
    med: PrescriptionMedicine,
  ) => {
    const matchKind = cautionGenericMatch(med.name, med.genericName);
    const caution = med.asNeeded || matchKind !== null;
    return (
      <li
        key={med.id}
        className={`rounded-2xl border p-3 ${
          caution
            ? 'border-rosesoft-300/35 bg-rosesoft-300/5'
            : 'border-night-700/70 bg-night-950/45'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="font-semibold text-mist-100">{med.name}</p>
              {med.genericName && (
                <span className="rounded-full border border-night-700/80 px-2 py-0.5 text-xs text-mist-300">
                  {med.genericName}
                </span>
              )}
              {med.doseText && (
                <span className="rounded-full border border-night-700 px-2 py-0.5 text-xs text-mist-300">
                  {med.doseText}
                </span>
              )}
              {caution && (
                <span className="rounded-full border border-rosesoft-300/50 bg-rosesoft-300/15 px-2.5 py-0.5 text-xs font-semibold text-rosesoft-300">
                  {matchKind === 'clonazepam'
                    ? tr(
                        'Generic: clonazepam · doctor limit',
                        'জেনেরিক: clonazepam · চিকিৎসকের সীমা',
                      )
                    : tr('As-needed · doctor limit', 'প্রয়োজনমতো · চিকিৎসকের সীমা')}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-mist-400">
              {caution
                ? tr(
                    'Only when prescribed / needed — not scheduled automatically',
                    'শুধু চিকিৎসকের নির্দেশে প্রয়োজনে — স্বয়ংক্রিয়ভাবে দৈনিক নয়',
                  )
                : `${med.times.filter(Boolean).join(', ') || '08:00'} · ${foodLabel(med.food)}`}
              {med.durationLabel ? ` · ${med.durationLabel}` : ''}
              {med.endDate ? ` · ${tr('until', 'পর্যন্ত')} ${med.endDate}` : ''}
            </p>
            {med.limitNote && (
              <p className="mt-1 text-xs font-medium text-mist-300">
                {tr('Doctor limit note:', 'চিকিৎসকের সীমা নোট:')} {med.limitNote}
              </p>
            )}
            {med.note && (
              <p className="mt-0.5 text-xs text-mist-500">{med.note}</p>
            )}
          </div>
          {rx.status === 'active' && (
            <button
              type="button"
              onClick={() => void addOneMedicineToRoutine(rx, med)}
              className="min-h-11 shrink-0 rounded-full border border-glow-400/35 bg-glow-500/10 px-3.5 text-xs font-semibold text-glow-300 hover:bg-glow-500/20"
            >
              {caution
                ? tr('Add only if scheduled', 'নির্ধারিত সময় থাকলেই যোগ')
                : tr('Add to routine', 'রুটিনে যোগ করুন')}
            </button>
          )}
        </div>
        {caution && (
          <p className="mt-2 border-t border-rosesoft-300/20 pt-2 text-xs leading-relaxed text-mist-300">
            {tr(
              'Caution: medicines like clonazepam (e.g. Rivotril / Lonazep) are often prescribed for short-term or emergency use and can cause dependence if taken frequently. Never change or stop a dose on your own — follow your doctor’s written instructions and talk to your doctor if you need it more often.',
              'সতর্কতা: ক্লোনাজেপাম-জাতীয় ওষুধ (যেমন Rivotril / Lonazep) সাধারণত স্বল্পমেয়াদি বা জরুরি প্রয়োজনে দেওয়া হয় এবং বারবার নিলে নির্ভরতা তৈরি হতে পারে। নিজে নিজে মাত্রা বদলাবেন বা হঠাৎ বন্ধ করবেন না — চিকিৎসকের লেখা নির্দেশনা মেনে চলুন, আর বেশি দরকার হলে চিকিৎসকের সঙ্গে কথা বলুন।',
            )}
          </p>
        )}
      </li>
    );
  };

  if (loading) {
    return (
      <Card>
        <p role="status" className="text-sm text-mist-400">
          {tr('Loading prescription vault…', 'প্রেসক্রিপশন ভল্ট লোড হচ্ছে…')}
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {statusMsg && (
        <p role="status" className="text-sm text-glow-300">
          {statusMsg}
        </p>
      )}

      {/* Calm safety & privacy disclaimer */}
      <Card className="border-glow-400/20 bg-glow-500/5">
        <p className="text-xs leading-relaxed text-mist-300">
          {tr(
            'Private record: signed in, your prescription records sync to your own private account database (only you can read them — no doctor, psychologist or admin access). A very large photo/PDF stays on this device only. Nothing is sent to any AI. This app never guesses or adjusts dosages from photos — check every name and dose against your doctor’s written prescription. Never stop or change clonazepam / sedatives without your doctor.',
            'ব্যক্তিগত রেকর্ড: সাইন ইন থাকলে আপনার প্রেসক্রিপশনের রেকর্ড আপনার নিজের ব্যক্তিগত অ্যাকাউন্ট ডাটাবেসে সিঙ্ক হয় (শুধু আপনিই পড়তে পারবেন — চিকিৎসক, মনোবিজ্ঞানী বা অ্যাডমিনের প্রবেশ নেই)। খুব বড় ছবি/PDF শুধু এই ডিভাইসেই থাকে। কোনো AI-তে কিছু পাঠানো হয় না। এই অ্যাপ ছবি থেকে মাত্রা অনুমান বা পরিবর্তন করে না — প্রতিটি নাম ও মাত্রা চিকিৎসকের লেখা প্রেসক্রিপশনের সঙ্গে মিলিয়ে নিন। চিকিৎসক ছাড়া ক্লোনাজেপাম বা ঘুমের ওষুধ বদলাবেন বা হঠাৎ বন্ধ করবেন না।',
          )}
        </p>
      </Card>

      {/* Patient Profile Summary + Active Prescription Snapshot */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <SectionTitle>
              {tr('Patient profile & current plan', 'রোগীর প্রোফাইল ও বর্তমান তালিকা')}
            </SectionTitle>
          </div>
          <div className="flex flex-wrap gap-2">
            {!editingProfile && (
              <GhostButton className="!w-auto" onClick={openProfileEdit}>
                {tr('Edit profile', 'প্রোফাইল সম্পাদনা')}
              </GhostButton>
            )}
            <PrimaryButton
              className="!w-auto"
              onClick={() => {
                setFormError('');
                setRxDraft(blankRxDraft(Boolean(activeRx)));
              }}
            >
              {activeRx
                ? tr('Add new prescription', 'নতুন প্রেসক্রিপশন যোগ করুন')
                : tr('Add prescription', 'প্রেসক্রিপশন যোগ করুন')}
            </PrimaryButton>
          </div>
        </div>

        {editingProfile ? (
          <form
            className="mt-2 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSaveProfile();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={tr('Patient name', 'রোগীর নাম')} className="mb-0">
                <input
                  value={profileDraft.fullName}
                  onChange={(e) =>
                    setProfileDraft({ ...profileDraft, fullName: e.target.value })
                  }
                  placeholder={tr('Optional', 'ঐচ্ছিক')}
                />
              </Field>
              <Field label={tr('Age', 'বয়স')} className="mb-0">
                <input
                  value={profileDraft.ageText}
                  onChange={(e) =>
                    setProfileDraft({ ...profileDraft, ageText: e.target.value })
                  }
                  placeholder={tr('e.g. 26', 'যেমন ২৬')}
                />
              </Field>
              <Field label={tr('Blood group', 'রক্তের গ্রুপ')} className="mb-0">
                <input
                  value={profileDraft.bloodGroup}
                  onChange={(e) =>
                    setProfileDraft({
                      ...profileDraft,
                      bloodGroup: e.target.value,
                    })
                  }
                  placeholder={tr('e.g. B+', 'যেমন B+')}
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label={tr('Known allergies', 'জানা অ্যালার্জি')}
                className="mb-0"
              >
                <input
                  value={profileDraft.allergies}
                  onChange={(e) =>
                    setProfileDraft({
                      ...profileDraft,
                      allergies: e.target.value,
                    })
                  }
                  placeholder={tr('e.g. None / Penicillin', 'যেমন নেই / পেনিসিলিন')}
                />
              </Field>
              <Field
                label={tr('Doctor / visit note', 'চিকিৎসক / ভিজিট নোট')}
                className="mb-0"
              >
                <input
                  value={profileDraft.emergencyNote}
                  onChange={(e) =>
                    setProfileDraft({
                      ...profileDraft,
                      emergencyNote: e.target.value,
                    })
                  }
                  placeholder={tr('Optional note for visits', 'ভিজিটের জন্য ঐচ্ছিক নোট')}
                />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <PrimaryButton type="submit" className="!w-auto">
                {tr('Save profile', 'প্রোফাইল সংরক্ষণ')}
              </PrimaryButton>
              <GhostButton
                className="!w-auto"
                onClick={() => setEditingProfile(false)}
              >
                {tr('Cancel', 'বাতিল')}
              </GhostButton>
            </div>
          </form>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-night-700/70 bg-night-950/40 p-3">
              <p className="text-xs text-mist-500">{tr('Patient', 'রোগী')}</p>
              <p className="mt-1 text-sm font-semibold text-mist-100">
                {vault.profile.fullName || tr('Not set yet', 'এখনো যোগ হয়নি')}
              </p>
              <p className="mt-0.5 text-xs text-mist-400">
                {[vault.profile.ageText, vault.profile.bloodGroup]
                  .filter(Boolean)
                  .join(' · ') || tr('Tap Edit profile', 'প্রোফাইল সম্পাদনা ট্যাপ করুন')}
              </p>
            </div>
            <div className="rounded-2xl border border-night-700/70 bg-night-950/40 p-3">
              <p className="text-xs text-mist-500">
                {tr('Current doctor', 'বর্তমান চিকিৎসক')}
              </p>
              <p className="mt-1 text-sm font-semibold text-mist-100">
                {activeRx?.doctorName || tr('No active prescription', 'সক্রিয় প্রেসক্রিপশন নেই')}
              </p>
              <p className="mt-0.5 text-xs text-mist-400">
                {[activeRx?.specialty, activeRx?.hospital]
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </p>
            </div>
            <div className="rounded-2xl border border-night-700/70 bg-night-950/40 p-3">
              <p className="text-xs text-mist-500">
                {tr('Last visit / follow-up', 'শেষ ভিজিট / পরবর্তী ভিজিট')}
              </p>
              <p className="mt-1 text-sm font-semibold text-mist-100 tabular-nums">
                {activeRx?.visitDate || '—'}
              </p>
              <p className="mt-0.5 text-xs text-glow-300 tabular-nums">
                {activeRx?.nextVisitDate
                  ? `${tr('Next:', 'পরবর্তী:')} ${activeRx.nextVisitDate}`
                  : tr('No follow-up date set', 'পরবর্তী তারিখ নেই')}
              </p>
            </div>
            <div className="rounded-2xl border border-night-700/70 bg-night-950/40 p-3">
              <p className="text-xs text-mist-500">
                {tr('Active medicines & allergies', 'চলমান ওষুধ ও অ্যালার্জি')}
              </p>
              <p className="mt-1 text-sm font-semibold text-mist-100 tabular-nums">
                {activeRx
                  ? tr(
                      `${activeRx.medicines.length} medicine(s) recorded`,
                      `${activeRx.medicines.length}টি ওষুধ লেখা আছে`,
                    )
                  : '0'}
              </p>
              <p className="mt-0.5 text-xs text-mist-400">
                {vault.profile.allergies
                  ? `${tr('Allergies:', 'অ্যালার্জি:')} ${vault.profile.allergies}`
                  : tr('Allergies not listed', 'অ্যালার্জি লেখা হয়নি')}
              </p>
            </div>
          </div>
        )}
      </Card>

      {/* Add / Edit Prescription Form */}
      {rxDraft && (
        <Card>
          <SectionTitle>
            {rxDraft.id
              ? tr('Edit prescription', 'প্রেসক্রিপশন সম্পাদনা')
              : tr('Add prescription', 'নতুন প্রেসক্রিপশন যোগ করুন')}
          </SectionTitle>
          <div className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
            {/* Attachment panel (camera, gallery, PDF) */}
            <div className="space-y-3">
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                aria-label={tr('Take prescription photo', 'প্রেসক্রিপশনের ছবি তুলুন')}
                onChange={(e) => {
                  void handleFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                aria-label={tr('Upload prescription photo or PDF', 'প্রেসক্রিপশনের ছবি বা PDF আপলোড করুন')}
                onChange={(e) => {
                  void handleFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <div className="flex flex-wrap gap-2">
                <PrimaryButton
                  className="!w-auto"
                  disabled={fileBusy}
                  onClick={() => cameraInputRef.current?.click()}
                >
                  {tr('Take photo', 'ছবি তুলুন')}
                </PrimaryButton>
                <GhostButton
                  className="!w-auto"
                  disabled={fileBusy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {tr('Upload photo / PDF', 'ছবি / PDF দিন')}
                </GhostButton>
              </div>
              {fileBusy && (
                <p role="status" className="text-xs text-mist-400">
                  {tr('Processing file…', 'ফাইল প্রস্তুত হচ্ছে…')}
                </p>
              )}
              {rxDraft.attachment ? (
                <AttachmentPreview
                  attachment={rxDraft.attachment}
                  tr={tr}
                  onClear={() =>
                    setRxDraft((prev) =>
                      prev ? { ...prev, attachment: undefined } : prev,
                    )
                  }
                />
              ) : (
                <div className="rounded-2xl border border-dashed border-night-700 bg-night-950/35 px-4 py-8 text-center">
                  <p className="text-sm text-mist-300">
                    {tr(
                      'Attach a clear photo or PDF of your prescription.',
                      'আপনার প্রেসক্রিপশনের পরিষ্কার ছবি বা PDF যুক্ত করুন।',
                    )}
                  </p>
                  <p className="mt-1 text-xs text-mist-500">
                    {tr(
                      'Viewing it beside the form helps you copy names and doses accurately. Max 5 MB.',
                      'ফর্মের পাশে দেখে নাম ও মাত্রা নির্ভুলভাবে লিখতে সুবিধা হবে। সর্বোচ্চ 5 MB।',
                    )}
                  </p>
                </div>
              )}
            </div>

            {/* Structured visit + medicines form */}
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void handleSaveRx();
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tr('Doctor name', 'চিকিৎসকের নাম')} className="mb-0">
                  <input
                    value={rxDraft.doctorName}
                    onChange={(e) =>
                      setRxDraft({ ...rxDraft, doctorName: e.target.value })
                    }
                    placeholder={tr('e.g. Dr. Rahman', 'যেমন ডা. রহমান')}
                  />
                </Field>
                <Field label={tr('Specialty', 'বিশেষত্ব')} className="mb-0">
                  <input
                    value={rxDraft.specialty}
                    onChange={(e) =>
                      setRxDraft({ ...rxDraft, specialty: e.target.value })
                    }
                    placeholder={tr('e.g. Psychiatrist / Medicine', 'যেমন মনোরোগ / মেডিসিন')}
                  />
                </Field>
              </div>
              <Field label={tr('Hospital / clinic', 'হাসপাতাল / চেম্বার')} className="mb-0">
                <input
                  value={rxDraft.hospital}
                  onChange={(e) =>
                    setRxDraft({ ...rxDraft, hospital: e.target.value })
                  }
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tr('Visit date', 'ভিজিটের তারিখ')} className="mb-0">
                  <input
                    type="date"
                    value={rxDraft.visitDate}
                    onChange={(e) =>
                      setRxDraft({ ...rxDraft, visitDate: e.target.value })
                    }
                  />
                </Field>
                <Field
                  label={tr('Next follow-up (optional)', 'পরবর্তী ভিজিট (ঐচ্ছিক)')}
                  className="mb-0"
                >
                  <input
                    type="date"
                    value={rxDraft.nextVisitDate}
                    onChange={(e) =>
                      setRxDraft({ ...rxDraft, nextVisitDate: e.target.value })
                    }
                  />
                </Field>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-mist-100">
                    {tr('Medicines (copy exactly as written)', 'ওষুধের তালিকা (লেখা অনুযায়ী হুবহু)')}
                  </h4>
                  <GhostButton
                    className="!w-auto"
                    onClick={() =>
                      setRxDraft({
                        ...rxDraft,
                        medicines: [...rxDraft.medicines, makeMed()],
                      })
                    }
                  >
                    {tr('Add medicine', 'আরেকটি ওষুধ')}
                  </GhostButton>
                </div>

                {rxDraft.medicines.map((med, idx) => {
                  const matchKind = cautionGenericMatch(
                    med.name,
                    med.genericName,
                  );
                  const caution = med.asNeeded || matchKind !== null;
                  return (
                    <div
                      key={med.id}
                      className={`space-y-2.5 rounded-2xl border p-3 ${
                        caution
                          ? 'border-rosesoft-300/40 bg-rosesoft-300/5'
                          : 'border-night-700/70 bg-night-950/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-medium text-mist-400">
                          {tr(`Medicine ${idx + 1}`, `ওষুধ ${idx + 1}`)}
                        </span>
                        {rxDraft.medicines.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setRxDraft({
                                ...rxDraft,
                                medicines: rxDraft.medicines.filter(
                                  (_, i) => i !== idx,
                                ),
                              })
                            }
                            className="min-h-11 px-2 text-xs text-rosesoft-300"
                          >
                            {tr('Remove', 'সরান')}
                          </button>
                        )}
                      </div>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <Field
                          label={tr('Medicine brand name', 'ওষুধের ব্র্যান্ড নাম')}
                          className="mb-0"
                        >
                          <input
                            value={med.name}
                            onChange={(e) =>
                              updateMedicine(idx, { name: e.target.value })
                            }
                            placeholder={tr('e.g. Rivotril / Lonazep / Sertraline', 'যেমন Rivotril / Lonazep / Sertraline')}
                          />
                        </Field>
                        <Field
                          label={tr('Generic name (verify on strip/box)', 'জেনেরিক নাম (পাতা/বক্স দেখে লিখুন)')}
                          hint={tr(
                            'Different brands share the same generic — e.g. Rivotril / Lonazep may both be clonazepam.',
                            'অনেক ভিন্ন ব্র্যান্ডের জেনেরিক একই — যেমন Rivotril / Lonazep বা অন্য ব্র্যান্ডের জেনেরিক clonazepam হতে পারে।',
                          )}
                          className="mb-0"
                        >
                          <input
                            value={med.genericName ?? ''}
                            onChange={(e) =>
                              updateMedicine(idx, {
                                genericName: e.target.value,
                              })
                            }
                            placeholder={tr('e.g. clonazepam', 'যেমন clonazepam')}
                          />
                        </Field>
                      </div>
                      <Field
                        label={tr('Dose as written', 'মাত্রা (প্রেসক্রিপশন অনুযায়ী)')}
                        className="mb-0"
                      >
                        <input
                          value={med.doseText}
                          onChange={(e) =>
                            updateMedicine(idx, { doseText: e.target.value })
                          }
                          placeholder={tr('e.g. 0.5 mg as written', 'যেমন 0.5 mg লেখা অনুযায়ী')}
                        />
                      </Field>
                      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs text-mist-300">
                        <input
                          type="checkbox"
                          checked={Boolean(med.asNeeded)}
                          onChange={(e) =>
                            updateMedicine(idx, { asNeeded: e.target.checked })
                          }
                          className="h-4 w-4 shrink-0"
                        />
                        <span>
                          {tr(
                            'As-needed / emergency only (PRN — doctor-limited)',
                            'শুধু প্রয়োজনে / জরুরি ব্যবহারের জন্য (PRN — চিকিৎসকের সীমা)',
                          )}
                        </span>
                      </label>
                      {caution && (
                        <div className="space-y-2 rounded-xl border border-rosesoft-300/35 bg-night-950/60 p-2.5">
                          <p className="text-xs leading-relaxed text-mist-200">
                            {tr(
                              'Doctor-guided caution: many different brand names contain clonazepam or similar sedatives (not just Rivotril/Lonazep). Always check the generic name printed on the strip/box and follow your doctor’s written limit — never change or stop it without your doctor.',
                              'চিকিৎসকের সতর্কতা: শুধু Rivotril বা Lonazep নয় — আরও অনেক ভিন্ন ব্র্যান্ডের ওষুধে ক্লোনাজেপাম বা ঘুমের ওষুধ থাকতে পারে। সবসময় পাতা/বক্সে লেখা জেনেরিক নামটি মিলিয়ে দেখুন এবং চিকিৎসকের লেখা সীমা মেনে চলুন — চিকিৎসক ছাড়া পরিবর্তন বা বন্ধ করবেন না।',
                            )}
                          </p>
                          <Field
                            label={tr('Doctor’s written limit (optional)', 'চিকিৎসকের লেখা সীমা (ঐচ্ছিক)')}
                            className="mb-0"
                          >
                            <input
                              value={med.limitNote ?? ''}
                              onChange={(e) =>
                                updateMedicine(idx, {
                                  limitNote: e.target.value,
                                })
                              }
                              placeholder={tr(
                                'Copy what your doctor told you',
                                'চিকিৎসক যা বলেছেন হুবহু লিখুন',
                              )}
                            />
                          </Field>
                        </div>
                      )}
                      {!med.asNeeded && (
                        <div className="grid gap-2.5 sm:grid-cols-3">
                          <Field
                            label={tr('Time', 'সময়')}
                            className="mb-0"
                          >
                            <input
                              type="time"
                              value={med.times[0] ?? '08:00'}
                              onChange={(e) =>
                                updateMedicine(idx, { times: [e.target.value] })
                              }
                            />
                          </Field>
                          <Field label={tr('Food', 'খাবার')} className="mb-0">
                            <select
                              value={med.food}
                              onChange={(e) =>
                                updateMedicine(idx, {
                                  food: e.target.value as RoutineFood | '',
                                })
                              }
                            >
                              <option value="after">{tr('After food', 'খাবারের পরে')}</option>
                              <option value="before">{tr('Before food', 'খাবারের আগে')}</option>
                              <option value="with">{tr('With food', 'খাবারের সঙ্গে')}</option>
                              <option value="">{tr('No preference', 'নির্দিষ্ট নয়')}</option>
                            </select>
                          </Field>
                          <Field
                            label={tr('Until date (optional)', 'শেষ তারিখ (ঐচ্ছিক)')}
                            className="mb-0"
                          >
                            <input
                              type="date"
                              value={med.endDate}
                              onChange={(e) =>
                                updateMedicine(idx, { endDate: e.target.value })
                              }
                            />
                          </Field>
                        </div>
                      )}
                      <Field
                        label={tr('Duration / note (optional)', 'মেয়াদ / নোট (ঐচ্ছিক)')}
                        className="mb-0"
                      >
                        <input
                          value={med.durationLabel}
                          onChange={(e) =>
                            updateMedicine(idx, {
                              durationLabel: e.target.value,
                            })
                          }
                          placeholder={tr('e.g. 14 days / review next visit', 'যেমন ১৪ দিন / পরের ভিজিটে রিভিউ')}
                        />
                      </Field>
                    </div>
                  );
                })}
              </div>

              <Field label={tr('Doctor visit notes (optional)', 'ভিজিটের নোট (ঐচ্ছিক)')} className="mb-0">
                <textarea
                  rows={2}
                  value={rxDraft.notes}
                  onChange={(e) =>
                    setRxDraft({ ...rxDraft, notes: e.target.value })
                  }
                />
              </Field>

              {!rxDraft.id && activeRx && (
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-mist-300">
                  <input
                    type="checkbox"
                    checked={rxDraft.archivePrevious}
                    onChange={(e) =>
                      setRxDraft({
                        ...rxDraft,
                        archivePrevious: e.target.checked,
                      })
                    }
                    className="h-4 w-4 shrink-0"
                  />
                  <span>
                    {tr(
                      'Move previous active prescription to past history',
                      'আগের সক্রিয় প্রেসক্রিপশনটি পুরোনো ইতিহাসে সরান',
                    )}
                  </span>
                </label>
              )}

              {formError && (
                <p role="alert" className="text-sm text-rosesoft-300">
                  {formError}
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <PrimaryButton type="submit" className="!w-auto">
                  {tr('Save prescription', 'প্রেসক্রিপশন সংরক্ষণ করুন')}
                </PrimaryButton>
                <GhostButton
                  className="!w-auto"
                  onClick={() => setRxDraft(null)}
                >
                  {tr('Cancel', 'বাতিল')}
                </GhostButton>
              </div>
            </form>
          </div>
        </Card>
      )}

      {/* Active Prescription */}
      {!activeRx && !rxDraft ? (
        <Card>
          <EmptyState
            icon={<IconPill className="h-5 w-5" />}
            title={tr('No prescription saved yet', 'এখনো কোনো প্রেসক্রিপশন যোগ হয়নি')}
            body={tr(
              'Take a photo on your phone or upload a picture/PDF to keep your doctor’s latest prescription, medicines, and follow-up date together.',
              'ফোন থেকে ছবি তুলে অথবা ছবি/PDF আপলোড করে চিকিৎসকের সর্বশেষ প্রেসক্রিপশন, ওষুধ ও পরবর্তী ভিজিটের তারিখ একসাথে রাখুন।',
            )}
            action={
              <PrimaryButton
                className="!w-auto"
                onClick={() => setRxDraft(blankRxDraft(false))}
              >
                {tr('Add first prescription', 'প্রথম প্রেসক্রিপশন যোগ করুন')}
              </PrimaryButton>
            }
          />
        </Card>
      ) : (
        activeRx && (
          <Card className="border-glow-400/25">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-lg text-mist-50">
                    {activeRx.doctorName || tr('Active prescription', 'সক্রিয় প্রেসক্রিপশন')}
                  </h3>
                  <span className="rounded-full border border-glow-400/40 bg-glow-500/15 px-2.5 py-0.5 text-xs font-semibold text-glow-300">
                    {tr('Active', 'চলমান')}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-mist-400">
                  {[
                    activeRx.specialty,
                    activeRx.hospital,
                    activeRx.visitDate && `${tr('Visit:', 'ভিজিট:')} ${activeRx.visitDate}`,
                    activeRx.nextVisitDate &&
                      `${tr('Next:', 'পরবর্তী:')} ${activeRx.nextVisitDate}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeRx.medicines.length > 0 && (
                  <PrimaryButton
                    className="!w-auto"
                    onClick={() => addAllRegularToRoutine(activeRx)}
                  >
                    {tr('Sync regular medicines to routine', 'নিয়মিত ওষুধ রুটিনে দিন')}
                  </PrimaryButton>
                )}
                <GhostButton
                  className="!w-auto"
                  onClick={() => setRxDraft(draftFromRecord(activeRx))}
                >
                  {tr('Edit', 'বদলান')}
                </GhostButton>
                <GhostButton
                  className="!w-auto"
                  onClick={() =>
                    void setPrescriptionStatus(activeRx.id, 'archived').then(setVault)
                  }
                >
                  {tr('Archive', 'পুরোনোতে সরান')}
                </GhostButton>
                <GhostButton
                  className="!w-auto"
                  danger
                  onClick={() => void removeRx(activeRx)}
                >
                  {tr('Remove', 'মুছে ফেলুন')}
                </GhostButton>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-[0.85fr_1.15fr] lg:items-start">
              {activeRx.attachment && (
                <AttachmentPreview attachment={activeRx.attachment} tr={tr} />
              )}
              <div className={activeRx.attachment ? 'space-y-3' : 'space-y-3 lg:col-span-2'}>
                {activeRx.medicines.length > 0 && (
                  <ul className="space-y-2.5">
                    {activeRx.medicines.map((med) =>
                      renderMedicineRow(activeRx, med),
                    )}
                  </ul>
                )}
                {activeRx.notes && (
                  <p className="rounded-2xl border border-night-700/60 bg-night-950/40 p-3 text-sm text-mist-300">
                    {activeRx.notes}
                  </p>
                )}
              </div>
            </div>
          </Card>
        )
      )}

      {/* Past / Archived Prescriptions */}
      {archivedRx.length > 0 && (
        <div className="space-y-3">
          <SectionTitle>
            {tr('Past prescriptions', 'পুরোনো প্রেসক্রিপশন')}
          </SectionTitle>
          {archivedRx.map((rx) => (
            <Card key={rx.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-semibold text-mist-100">
                      {rx.doctorName || tr('Past visit', 'পুরোনো ভিজিট')}
                    </h4>
                    <span className="rounded-full border border-night-700 px-2 py-0.5 text-xs text-mist-400">
                      {tr('Archived', 'পুরোনো')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-mist-500">
                    {[rx.specialty, rx.hospital, rx.visitDate]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <GhostButton
                    className="!w-auto"
                    onClick={() =>
                      void setPrescriptionStatus(rx.id, 'active').then((next) => {
                        setVault(next);
                        setStatusMsg(
                          tr(
                            'Marked as active prescription.',
                            'সক্রিয় প্রেসক্রিপশন হিসেবে চালু হয়েছে।',
                          ),
                        );
                      })
                    }
                  >
                    {tr('Make active', 'চলমান করুন')}
                  </GhostButton>
                  <GhostButton
                    className="!w-auto"
                    danger
                    onClick={() => void removeRx(rx)}
                  >
                    {tr('Remove', 'মুছে ফেলুন')}
                  </GhostButton>
                </div>
              </div>
              {rx.medicines.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {rx.medicines.map((med) => renderMedicineRow(rx, med))}
                </ul>
              )}
              {rx.attachment && (
                <div className="mt-3 max-w-md">
                  <AttachmentPreview attachment={rx.attachment} tr={tr} />
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {vault.prescriptions.length > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-mist-500">
          <IconCheck className="h-3.5 w-3.5 text-glow-300" />
          {tr(
            'Saved in this device’s local cache; signed in, records also sync to your private account database. Sign-out clears this device’s copy.',
            'এই ডিভাইসের লোকাল ক্যাশে সংরক্ষিত; সাইন ইন থাকলে রেকর্ড আপনার ব্যক্তিগত অ্যাকাউন্ট ডাটাবেসেও সিঙ্ক হয়। সাইন আউট করলে এই ডিভাইসের কপি মুছে যায়।',
          )}
        </p>
      )}
    </div>
  );
}
