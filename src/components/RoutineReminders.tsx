/**
 * Medicine / routine reminders screen (see lib/routine): signed-in
 * rows sync to the account database, guests stay on this device.
 * today's occurrences with taken/skip/snooze, add/edit, 7-day
 * history, notification permission, and .ics calendar export.
 * Copy stays short; the limits (open tab only, no medical advice)
 * are stated once, where they matter.
 */
import { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  DATA_SCOPE_CHANGED_EVENT,
  getActiveDataScope,
} from '../lib/dataStores';
import {
  MAX_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_TIMES,
  ROUTINE_CHANGED_EVENT,
  buildIcs,
  deleteRoutineItem,
  dueState,
  historySummary,
  isCurrentlyPaused,
  isValidRoutineTime,
  localDateKey,
  logOccurrence,
  occurrencesForDate,
  pauseRoutineItem,
  readRoutineItems,
  routineDeviceTimeZone,
  routineZoneDiffersFromDevice,
  todayOccurrences,
  readRoutineLog,
  restoreOccurrenceLog,
  resumeRoutineItem,
  routineItemsStorageKey,
  routineLogStorageKey,
  setRoutineItemEnabled,
  snoozeOccurrence,
  upsertRoutineItem,
  type DueState,
  type RoutineFood,
  type RoutineItem,
  type RoutineLogEntry,
  type RoutineOccurrence,
  type RoutineType,
} from '../lib/routine';
import {
  buildMissedCatchUp,
  currentTimeZone,
  detectBrowserFamily,
  notificationRecoveryGuidance,
} from '../lib/routineSchedule';
import { IconCheck, IconClose, IconPill } from './icons';
import {
  Card,
  Chip,
  EmptyState,
  Field,
  GhostButton,
  PageHeader,
  PrimaryButton,
  Screen,
  SectionTitle,
  Switch,
  confirmDialog,
} from './ui';

const PrescriptionVault = lazy(() => import('./PrescriptionVault'));

interface Draft {
  id?: string;
  /** True when prefilled by Copy (#498): saves as a brand-new item. */
  copied?: boolean;
  scheduleMode?: RoutineItem['scheduleMode'];
  name: string;
  type: RoutineType;
  times: string[];
  food: RoutineFood | '';
  days: number[];
  startDate: string;
  endDate: string;
  note: string;
  enabled: boolean;
  timeZone: string;
}

const blankDraft = (): Draft => ({
  name: '',
  type: 'medicine',
  times: ['08:00'],
  food: '',
  days: [],
  startDate: '',
  endDate: '',
  note: '',
  enabled: true,
  timeZone: routineDeviceTimeZone(),
});

const draftOf = (item: RoutineItem): Draft => ({
  id: item.id,
  scheduleMode: item.scheduleMode,
  timeZone: item.timeZone,
  name: item.name,
  type: item.type,
  times: [...item.times],
  food: item.food ?? '',
  days: [...item.days],
  startDate: item.startDate ?? '',
  endDate: item.endDate ?? '',
  note: item.note ?? '',
  enabled: item.enabled,
});

/**
 * Copy prefill (#498): same schedule fields, no id (new item, no
 * copied history/pause/sync identity), name suffixed within the
 * length cap and left editable. Cancelling creates nothing.
 */
const copyDraftOf = (item: RoutineItem, suffix: string): Draft => ({
  ...draftOf(item),
  id: undefined,
  copied: true,
  name: `${item.name.slice(0, MAX_NAME_LENGTH - suffix.length)}${suffix}`,
  enabled: true,
});

type PermissionState = NotificationPermission | 'unsupported';

const permissionState = (): PermissionState =>
  'Notification' in window ? Notification.permission : 'unsupported';

function downloadIcs(
  filename: string,
  items: RoutineItem[],
  descriptionFor?: (item: RoutineItem) => string,
) {
  const blob = new Blob([buildIcs(items, new Date(), { descriptionFor })], {
    type: 'text/calendar;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function RoutineReminders() {
  const { language, tr } = useLanguage();
  // Scope switches reload this screen (below), so this stays current.
  const signedIn = getActiveDataScope() !== null;
  const [activeSection, setActiveSection] = useState<'reminders' | 'prescriptions'>('reminders');
  const [items, setItems] = useState<RoutineItem[]>(() => readRoutineItems());
  const [log, setLog] = useState(() => readRoutineLog());
  const [now, setNow] = useState(() => new Date());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formError, setFormError] = useState('');
  // Per-field validation errors, announced with their field
  // (aria-invalid + aria-describedby) instead of only as a form alert.
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    times?: string;
    endDate?: string;
  }>({});
  const timesErrorId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const firstTimeInputRef = useRef<HTMLInputElement>(null);
  const endDateInputRef = useRef<HTMLInputElement>(null);
  const [permission, setPermission] =
    useState<PermissionState>(permissionState);
  const [statusMsg, setStatusMsg] = useState('');
  // Undo for the last taken/skipped mark (#496): the exact previous
  // log entry (a snooze marker, or null) to restore.
  const [undo, setUndo] = useState<{
    name: string;
    itemId: string;
    scheduledFor: string;
    previous: RoutineLogEntry | null;
    status: 'taken' | 'skipped';
  } | null>(null);
  // Inline pause-date editor, one item at a time (#499).
  const [pauseEdit, setPauseEdit] = useState<{
    id: string;
    date: string;
  } | null>(null);

  const reload = useCallback(() => {
    setItems(readRoutineItems());
    setLog(readRoutineLog());
    setNow(new Date());
  }, []);

  useEffect(() => {
    reload();
    const tick = window.setInterval(() => setNow(new Date()), 30_000);
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === routineItemsStorageKey() ||
        event.key === routineLogStorageKey()
      ) {
        reload();
      }
    };
    window.addEventListener(ROUTINE_CHANGED_EVENT, reload);
    window.addEventListener(DATA_SCOPE_CHANGED_EVENT, reload);
    window.addEventListener('storage', onStorage);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener(ROUTINE_CHANGED_EVENT, reload);
      window.removeEventListener(DATA_SCOPE_CHANGED_EVENT, reload);
      window.removeEventListener('storage', onStorage);
    };
  }, [reload]);

  const typeLabel = (type: RoutineType) =>
    ({
      medicine: tr('Medicine', 'ওষুধ'),
      exercise: tr('Exercise', 'ব্যায়াম'),
      breathing: tr('Breathing', 'শ্বাসের অনুশীলন'),
      routine: tr('Routine', 'রুটিন'),
    })[type];

  const foodLabel = (food: RoutineFood) =>
    ({
      before: tr('Before food', 'খাবারের আগে'),
      after: tr('After food', 'খাবারের পরে'),
      with: tr('With food', 'খাবারের সঙ্গে'),
    })[food];

  const dayLabels = [
    tr('Sun', 'রবি'),
    tr('Mon', 'সোম'),
    tr('Tue', 'মঙ্গল'),
    tr('Wed', 'বুধ'),
    tr('Thu', 'বৃহস্পতি'),
    tr('Fri', 'শুক্র'),
    tr('Sat', 'শনি'),
  ];

  const formatTime = (time: string) => {
    const [h, m] = time.split(':').map(Number);
    const date = new Date();
    date.setHours(h, m, 0, 0);
    return date.toLocaleTimeString(language === 'bn' ? 'bn-BD' : undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  const scheduleSummary = (item: RoutineItem) => {
    const days =
      item.days.length === 0
        ? tr('Every day', 'প্রতিদিন')
        : item.days.map((d) => dayLabels[d]).join(', ');
    const zone =
      item.scheduleMode === 'elapsed' && routineZoneDiffersFromDevice(item)
        ? ` · ${item.timeZone}`
        : '';
    return `${item.times.map(formatTime).join(', ')} · ${days}${zone}`;
  };

  const today = useMemo(() => {
    const order: Record<DueState, number> = {
      due: 0,
      upcoming: 1,
      missed: 2,
      taken: 3,
      skipped: 3,
    };
    return todayOccurrences(items, now)
      .map((occurrence) => ({
        occurrence,
        state: dueState(occurrence, log, now),
      }))
      .sort(
        (a, b) =>
          order[a.state] - order[b.state] ||
          a.occurrence.at.getTime() - b.occurrence.at.getTime(),
      );
  }, [items, log, now]);

  const history = useMemo(
    () => historySummary(items, log, now),
    [items, log, now],
  );

  const mark = (occurrence: RoutineOccurrence, status: 'taken' | 'skipped') => {
    const previous =
      log.find(
        (e) =>
          e.itemId === occurrence.itemId &&
          e.scheduledFor === occurrence.scheduledFor,
      ) ?? null;
    logOccurrence(occurrence.itemId, occurrence.scheduledFor, status);
    setUndo({
      name: occurrence.item.name,
      itemId: occurrence.itemId,
      scheduledFor: occurrence.scheduledFor,
      previous,
      status,
    });
    reload();
  };

  const undoMark = () => {
    if (!undo) return;
    restoreOccurrenceLog(undo.itemId, undo.scheduledFor, undo.previous);
    setStatusMsg(
      tr(`Undone — ${undo.name} is back as it was.`, `ফিরিয়ে নেওয়া হয়েছে — ${undo.name} আগের মতোই আছে।`),
    );
    setUndo(null);
    reload();
  };

  const formatDateKey = (key: string) =>
    new Date(`${key}T00:00:00`).toLocaleDateString(
      language === 'bn' ? 'bn-BD' : undefined,
      { month: 'short', day: 'numeric', year: 'numeric' },
    );

  const resumeDateKey = (pausedUntil: string) => {
    const date = new Date(`${pausedUntil}T00:00:00`);
    date.setDate(date.getDate() + 1);
    return localDateKey(date);
  };

  const confirmPause = (item: RoutineItem) => {
    if (!pauseEdit) return;
    const saved = pauseRoutineItem(item.id, pauseEdit.date);
    if (!saved) {
      setStatusMsg(
        tr(
          'Choose today or a later date to pause until.',
          'আজ বা তার পরের কোনো তারিখ বাছুন।',
        ),
      );
      return;
    }
    setPauseEdit(null);
    setStatusMsg(
      tr(
        `${item.name} paused until ${formatDateKey(pauseEdit.date)}. It resumes automatically on ${formatDateKey(resumeDateKey(pauseEdit.date))}.`,
        `${item.name} ${formatDateKey(pauseEdit.date)} পর্যন্ত বন্ধ থাকবে। ${formatDateKey(resumeDateKey(pauseEdit.date))} থেকে নিজে নিজেই আবার চালু হবে।`,
      ),
    );
    reload();
  };

  const snooze = (occurrence: RoutineOccurrence) => {
    snoozeOccurrence(occurrence.itemId, occurrence.scheduledFor);
    setStatusMsg(
      tr(
        `${occurrence.item.name} snoozed for 10 minutes.`,
        `${occurrence.item.name} ১০ মিনিট পরে আবার মনে করিয়ে দেওয়া হবে।`,
      ),
    );
    reload();
  };

  const saveDraft = () => {
    if (!draft) return;
    const errors: typeof fieldErrors = {};
    if (!draft.name.trim()) {
      errors.name = tr('Enter a name first.', 'প্রথমে নাম লিখুন।');
    }
    if (!draft.times.some(isValidRoutineTime)) {
      errors.times = tr('Add at least one time.', 'অন্তত একটি সময় যোগ করুন।');
    }
    if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
      errors.endDate = tr(
        'The end date is before the start date.',
        'শেষের তারিখ শুরুর তারিখের আগে।',
      );
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError('');
      (errors.name
        ? nameInputRef
        : errors.times
          ? firstTimeInputRef
          : endDateInputRef
      ).current?.focus();
      return;
    }
    const saved = upsertRoutineItem({
      id: draft.id,
      name: draft.name,
      type: draft.type,
      times: draft.times.filter(isValidRoutineTime),
      food: draft.type === 'medicine' && draft.food ? draft.food : null,
      days: draft.days,
      startDate: draft.startDate || undefined,
      endDate: draft.endDate || undefined,
      note: draft.note || undefined,
      scheduleMode: draft.scheduleMode,
      timeZone: draft.timeZone,
      enabled: draft.enabled,
    });
    if (!saved) {
      setFormError(
        tr(
          'Check the name, times and dates, then save again.',
          'নাম, সময় ও তারিখ দেখে আবার সংরক্ষণ করুন।',
        ),
      );
      return;
    }
    setDraft(null);
    setFormError('');
    setFieldErrors({});
    reload();
  };

  const removeItem = async (item: RoutineItem) => {
    const ok = await confirmDialog(
      tr(
        `Delete “${item.name}” and its history?`,
        `“${item.name}” ও এর ইতিহাস মুছে ফেলবেন?`,
      ),
    );
    if (!ok) return;
    deleteRoutineItem(item.id);
    if (draft?.id === item.id) setDraft(null);
    reload();
  };

  const requestPermission = async () => {
    if (!('Notification' in window)) {
      setPermission('unsupported');
      return;
    }
    const result = await Notification.requestPermission();
    setPermission(result);
    setStatusMsg(
      result === 'granted'
        ? tr('Notifications are on.', 'নোটিফিকেশন চালু হয়েছে।')
        : tr(
            'Notification permission was not granted.',
            'নোটিফিকেশনের অনুমতি দেওয়া হয়নি।',
          ),
    );
  };

  const stateLabel = (state: DueState, item: RoutineItem) =>
    ({
      due: tr('Due now', 'এখনই'),
      upcoming: tr('Later today', 'আজ পরে'),
      missed: tr('Missed', 'মিস হয়েছে'),
      taken:
        item.type === 'medicine'
          ? tr('Taken', 'নেওয়া হয়েছে')
          : tr('Done', 'করা হয়েছে'),
      skipped: tr('Skipped', 'বাদ দেওয়া'),
    })[state];

  const doneLabel = (item: RoutineItem) =>
    item.type === 'medicine'
      ? tr('Taken', 'নেওয়া হয়েছে')
      : tr('Done', 'করা হয়েছে');

  const icsDescription = (item: RoutineItem) =>
    [item.food ? foodLabel(item.food) : '', item.note ?? '']
      .filter(Boolean)
      .join(' · ');

  return (
    <Screen>
      <PageHeader
        title={tr('Medicine & routine', 'ওষুধ ও রুটিন')}
        action={
          activeSection === 'reminders' ? (
            <PrimaryButton
              className="!w-auto"
              onClick={() => {
                setDraft(blankDraft());
                setFormError('');
                setFieldErrors({});
              }}
            >
              {tr('Add reminder', 'রিমাইন্ডার যোগ করুন')}
            </PrimaryButton>
          ) : undefined
        }
      />

      <div
        role="tablist"
        aria-label={tr('Medicine and prescription sections', 'ওষুধ ও প্রেসক্রিপশন বিভাগ')}
        className="mb-5 flex flex-wrap gap-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'reminders'}
          onClick={() => setActiveSection('reminders')}
          className={`min-h-11 rounded-full border px-4 text-xs font-semibold ${
            activeSection === 'reminders'
              ? 'border-glow-400 bg-glow-500/20 text-glow-300'
              : 'border-night-700 text-mist-400 hover:text-mist-100'
          }`}
        >
          {tr('Today & reminders', 'আজ ও রিমাইন্ডার')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'prescriptions'}
          onClick={() => setActiveSection('prescriptions')}
          className={`min-h-11 rounded-full border px-4 text-xs font-semibold ${
            activeSection === 'prescriptions'
              ? 'border-glow-400 bg-glow-500/20 text-glow-300'
              : 'border-night-700 text-mist-400 hover:text-mist-100'
          }`}
        >
          {tr('Prescriptions & profile', 'প্রেসক্রিপশন ও রোগীর প্রোফাইল')}
        </button>
      </div>

      {activeSection === 'prescriptions' ? (
        <Suspense
          fallback={
            <Card>
              <p role="status" className="text-sm text-mist-400">
                {tr('Loading prescriptions…', 'প্রেসক্রিপশন লোড হচ্ছে…')}
              </p>
            </Card>
          }
        >
          <PrescriptionVault onRoutineAdded={reload} />
        </Suspense>
      ) : (
        <>

      {statusMsg && (
        <p role="status" className="mb-4 text-sm text-mist-300">
          {statusMsg}
        </p>
      )}

      {undo && (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-night-700/70 p-3 text-sm text-mist-300"
        >
          <span>
            {undo.status === 'taken'
              ? tr(`${undo.name} marked taken/done.`, `${undo.name} নেওয়া/করা হয়েছে বলে চিহ্নিত।`)
              : tr(`${undo.name} marked skipped.`, `${undo.name} বাদ দেওয়া বলে চিহ্নিত।`)}
          </span>
          <GhostButton className="!w-auto" onClick={undoMark}>
            {tr('Undo', 'ফিরিয়ে নিন')}
          </GhostButton>
          <GhostButton
            className="!w-auto"
            onClick={() => setUndo(null)}
          >
            {tr('Dismiss', 'বন্ধ করুন')}
          </GhostButton>
        </div>
      )}

      {items.some(
        (item) =>
          item.scheduleMode === 'elapsed' &&
          routineZoneDiffersFromDevice(item),
      ) && (
        <Card className="mb-6">
          <p className="text-sm leading-relaxed text-mist-300">
            {tr(
              `Some anchored reminders keep a different timezone than this device (${routineDeviceTimeZone()}). Their times stay as set — travelling does not move them. Switch only if you want the same clock time here.`,
              `কিছু বাঁধা রিমাইন্ডার এই ডিভাইসের (${routineDeviceTimeZone()}) থেকে আলাদা টাইমজোন ধরে রেখেছে। তাদের সময় আগের মতোই থাকবে — ভ্রমণে বদলাবে না। এখানে একই ঘড়ির সময় চাইলে তবেই বদলান।`,
            )}
          </p>
          <div className="mt-3">
            <GhostButton
              className="!w-auto"
              onClick={() => {
                for (const item of items) {
                  if (
                    item.scheduleMode === 'elapsed' &&
                    routineZoneDiffersFromDevice(item)
                  ) {
                    upsertRoutineItem({
                      ...item,
                      timeZone: routineDeviceTimeZone(),
                    });
                  }
                }
                setStatusMsg(
                  tr(
                    'Reminders now use this device timezone.',
                    'রিমাইন্ডার এখন এই ডিভাইসের টাইমজোন ব্যবহার করবে।',
                  ),
                );
                reload();
              }}
            >
              {tr('Use this device timezone', 'এই ডিভাইসের টাইমজোন ব্যবহার করুন')}
            </GhostButton>
          </div>
        </Card>
      )}

      {draft && (
        <Card className="mb-6">
          <SectionTitle>
            {draft.id
              ? tr('Edit reminder', 'রিমাইন্ডার বদলান')
              : draft.copied
                ? tr('Copy reminder', 'রিমাইন্ডারের কপি')
                : tr('New reminder', 'নতুন রিমাইন্ডার')}
          </SectionTitle>
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              saveDraft();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={tr('Name', 'নাম')} error={fieldErrors.name}>
                <input
                  ref={nameInputRef}
                  aria-required="true"
                  value={draft.name}
                  maxLength={MAX_NAME_LENGTH}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder={tr(
                    'e.g. Morning tablet',
                    'যেমন: সকালের ট্যাবলেট',
                  )}
                />
              </Field>
              <Field label={tr('Type', 'ধরন')}>
                <select
                  value={draft.type}
                  onChange={(e) =>
                    setDraft({ ...draft, type: e.target.value as RoutineType })
                  }
                >
                  {(
                    [
                      'medicine',
                      'exercise',
                      'breathing',
                      'routine',
                    ] as RoutineType[]
                  ).map((type) => (
                    <option key={type} value={type}>
                      {typeLabel(type)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <fieldset className="mb-4">
              <legend className="mb-1.5 text-sm font-medium text-mist-300">
                {tr('Times', 'সময়')}
              </legend>
              <div className="flex flex-wrap items-center gap-2">
                {draft.times.map((time, index) => (
                  <span key={index} className="flex items-center gap-1">
                    <input
                      ref={index === 0 ? firstTimeInputRef : undefined}
                      type="time"
                      value={time}
                      aria-invalid={fieldErrors.times ? true : undefined}
                      aria-describedby={
                        fieldErrors.times ? timesErrorId : undefined
                      }
                      aria-label={tr(`Time ${index + 1}`, `সময় ${index + 1}`)}
                      className="!w-auto"
                      onChange={(e) => {
                        const times = [...draft.times];
                        times[index] = e.target.value;
                        setDraft({ ...draft, times });
                      }}
                    />
                    {draft.times.length > 1 && (
                      <button
                        type="button"
                        aria-label={tr(
                          `Remove time ${index + 1}`,
                          `সময় ${index + 1} সরান`,
                        )}
                        className="grid h-11 w-11 place-items-center rounded-full border border-night-700/70 text-mist-300 hover:text-mist-100"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            times: draft.times.filter((_, i) => i !== index),
                          })
                        }
                      >
                        <IconClose className="h-4 w-4" />
                      </button>
                    )}
                  </span>
                ))}
                {draft.times.length < MAX_TIMES && (
                  <GhostButton
                    className="!w-auto"
                    onClick={() =>
                      setDraft({ ...draft, times: [...draft.times, ''] })
                    }
                  >
                    {tr('Add time', 'সময় যোগ করুন')}
                  </GhostButton>
                )}
              </div>
              {fieldErrors.times && (
                <p
                  id={timesErrorId}
                  className="mt-1.5 text-sm leading-relaxed text-rosesoft-300"
                >
                  {fieldErrors.times}
                </p>
              )}
            </fieldset>

            {draft.type === 'medicine' && (
              <Field label={tr('Food', 'খাবার')}>
                <select
                  value={draft.food}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      food: e.target.value as RoutineFood | '',
                    })
                  }
                >
                  <option value="">{tr('No preference', 'নির্দিষ্ট নয়')}</option>
                  {(['before', 'after', 'with'] as RoutineFood[]).map(
                    (food) => (
                      <option key={food} value={food}>
                        {foodLabel(food)}
                      </option>
                    ),
                  )}
                </select>
              </Field>
            )}

            <fieldset className="mb-4">
              <legend className="mb-1.5 text-sm font-medium text-mist-300">
                {tr('Days', 'দিন')} ·{' '}
                {tr('none selected = every day', 'কিছু না বাছলে প্রতিদিন')}
              </legend>
              <div className="flex flex-wrap gap-2">
                {dayLabels.map((label, day) => (
                  <Chip
                    key={label}
                    active={draft.days.includes(day)}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        days: draft.days.includes(day)
                          ? draft.days.filter((d) => d !== day)
                          : [...draft.days, day].sort((a, b) => a - b),
                      })
                    }
                  >
                    {label}
                  </Chip>
                ))}
              </div>
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={tr('Start date (optional)', 'শুরুর তারিখ (ঐচ্ছিক)')}>
                <input
                  type="date"
                  value={draft.startDate}
                  onChange={(e) =>
                    setDraft({ ...draft, startDate: e.target.value })
                  }
                />
              </Field>
              <Field
                label={tr('End date (optional)', 'শেষের তারিখ (ঐচ্ছিক)')}
                error={fieldErrors.endDate}
              >
                <input
                  ref={endDateInputRef}
                  type="date"
                  value={draft.endDate}
                  min={draft.startDate || undefined}
                  onChange={(e) =>
                    setDraft({ ...draft, endDate: e.target.value })
                  }
                />
              </Field>
            </div>

            <Field label={tr('Note (optional)', 'নোট (ঐচ্ছিক)')}>
              <input
                value={draft.note}
                maxLength={MAX_NOTE_LENGTH}
                onChange={(e) => setDraft({ ...draft, note: e.target.value })}
              />
            </Field>

            <div className="mb-4 flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-mist-300">
                {tr('Reminder on', 'রিমাইন্ডার চালু')}
              </span>
              <Switch
                checked={draft.enabled}
                onChange={(enabled) => setDraft({ ...draft, enabled })}
                label={tr('Reminder on', 'রিমাইন্ডার চালু')}
              />
            </div>

            {formError && (
              <p role="alert" className="mb-4 text-sm text-rosesoft-300">
                {formError}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <PrimaryButton type="submit" className="!w-auto">
                {tr('Save', 'সংরক্ষণ করুন')}
              </PrimaryButton>
              <GhostButton className="!w-auto" onClick={() => setDraft(null)}>
                {tr('Cancel', 'বাতিল')}
              </GhostButton>
            </div>
          </form>
        </Card>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <SectionTitle>{tr('Today', 'আজ')}</SectionTitle>
          {(() => {
            const catchUp = buildMissedCatchUp(
              items,
              log,
              now,
              { occurrencesForDate, dueState },
            );
            const activeTz = currentTimeZone();
            const traveling = items.some(
              (item) => item.enabled && item.timeZone && item.timeZone !== activeTz,
            );
            return (
              <>
                {catchUp && (
                  <div
                    role="status"
                    className="mb-3 rounded-2xl border border-night-700/80 bg-night-900/50 p-3 text-xs leading-relaxed text-mist-300"
                  >
                    <p className="font-semibold text-mist-100">
                      {language === 'bn' ? catchUp.title.bn : catchUp.title.en}
                    </p>
                    <p className="mt-0.5 text-mist-400">
                      {language === 'bn' ? catchUp.body.bn : catchUp.body.en}
                    </p>
                  </div>
                )}
                {traveling && (
                  <p role="status" className="mb-3 text-xs text-mist-400">
                    {tr(
                      `Device timezone is ${activeTz}. Wall-clock reminders follow your current local time; elapsed reminders stay anchored to their home timezone.`,
                      `ডিভাইসের সময় অঞ্চল ${activeTz}। ওয়াল-ক্লক রিমাইন্ডার বর্তমান স্থানীয় সময় অনুযায়ী চলে; ইলাপ্সড রিমাইন্ডার মূল সময় অঞ্চলে বাঁধা থাকে।`,
                    )}
                  </p>
                )}
              </>
            );
          })()}
          {items.length === 0 ? (
            <EmptyState
              icon={<IconPill className="h-6 w-6" />}
              title={tr('No reminders yet', 'এখনো কোনো রিমাইন্ডার নেই')}
              body={tr(
                'Add a medicine, exercise or breathing reminder.',
                'ওষুধ, ব্যায়াম বা শ্বাসের অনুশীলনের রিমাইন্ডার যোগ করুন।',
              )}
              action={
                <PrimaryButton onClick={() => setDraft(blankDraft())}>
                  {tr('Add reminder', 'রিমাইন্ডার যোগ করুন')}
                </PrimaryButton>
              }
            />
          ) : today.length === 0 ? (
            <p className="text-sm text-mist-500">
              {tr('Nothing scheduled today.', 'আজ কিছু নেই।')}
            </p>
          ) : (
            <ul className="space-y-3">
              {today.map(({ occurrence, state }) => (
                <li
                  key={`${occurrence.itemId}-${occurrence.scheduledFor}`}
                  className={`rounded-2xl border p-4 ${
                    state === 'due'
                      ? 'border-glow-400/50 bg-glow-500/10'
                      : 'border-night-700/70'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-mist-50">
                        {occurrence.item.name}
                      </p>
                      <p className="mt-0.5 text-sm text-mist-500">
                        {formatTime(occurrence.time)} ·{' '}
                        {typeLabel(occurrence.item.type)}
                        {occurrence.item.food
                          ? ` · ${foodLabel(occurrence.item.food)}`
                          : ''}
                      </p>
                      {occurrence.item.note && (
                        <p className="mt-0.5 text-sm text-mist-500">
                          {occurrence.item.note}
                        </p>
                      )}
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                        state === 'due'
                          ? 'border-glow-400/50 text-glow-300'
                          : state === 'missed'
                            ? 'border-rosesoft-300/40 text-rosesoft-300'
                            : 'border-night-700/70 text-mist-300'
                      }`}
                    >
                      {(state === 'taken' || state === 'skipped') && (
                        <IconCheck className="h-3.5 w-3.5" />
                      )}
                      {stateLabel(state, occurrence.item)}
                    </span>
                  </div>
                  {state === 'missed' &&
                    occurrence.item.type === 'medicine' && (
                      <p className="mt-2 text-sm leading-relaxed text-mist-400">
                        {tr(
                          'Missed this one — no need to double up. Follow your prescription, or ask your doctor or pharmacist what to do.',
                          'এটি মিস হয়েছে — দ্বিগুণ খাওয়ার দরকার নেই। প্রেসক্রিপশন মেনে চলুন, অথবা চিকিৎসক বা ফার্মাসিস্টকে জিজ্ঞেস করুন কী করতে হবে।',
                        )}
                      </p>
                    )}
                  {state !== 'taken' && state !== 'skipped' && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <PrimaryButton
                        className="!w-auto"
                        onClick={() => mark(occurrence, 'taken')}
                      >
                        {doneLabel(occurrence.item)}
                      </PrimaryButton>
                      {state !== 'upcoming' && (
                        <GhostButton
                          className="!w-auto"
                          onClick={() => snooze(occurrence)}
                        >
                          {tr('Snooze 10 min', '১০ মিনিট পরে')}
                        </GhostButton>
                      )}
                      <GhostButton
                        className="!w-auto"
                        onClick={() => mark(occurrence, 'skipped')}
                      >
                        {tr('Skip', 'বাদ দিন')}
                      </GhostButton>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          {history.total > 0 && (
            <div className="mt-6 border-t border-night-700/70 pt-4">
              <h3 className="mb-2 text-sm font-semibold text-mist-100">
                {tr('Last 7 days', 'গত ৭ দিন')}
              </h3>
              <p className="text-sm text-mist-500">
                {tr(
                  `${history.taken} taken/done · ${history.skipped} skipped · ${history.missed} missed`,
                  `${history.taken} নেওয়া/করা · ${history.skipped} বাদ · ${history.missed} মিস`,
                )}
              </p>
              <ul className="mt-3 space-y-1.5">
                {history.days
                  .filter((day) => day.total > 0)
                  .map((day) => (
                    <li
                      key={day.date}
                      className="flex items-center justify-between gap-3 text-sm text-mist-500"
                    >
                      <span>
                        {new Date(`${day.date}T00:00:00`).toLocaleDateString(
                          language === 'bn' ? 'bn-BD' : undefined,
                          { weekday: 'short', month: 'short', day: 'numeric' },
                        )}
                      </span>
                      <span>
                        {day.taken}/{day.total}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </Card>

        <div className="space-y-6">
          {items.length > 0 && (
            <Card>
              <SectionTitle>{tr('All reminders', 'সব রিমাইন্ডার')}</SectionTitle>
              <ul className="space-y-3">
                {items.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-2xl border border-night-700/70 p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-mist-50">{item.name}</p>
                        <p className="mt-0.5 text-sm text-mist-500">
                          {typeLabel(item.type)} · {scheduleSummary(item)}
                          {item.food ? ` · ${foodLabel(item.food)}` : ''}
                        </p>
                        {(item.startDate || item.endDate) && (
                          <p className="mt-0.5 text-sm text-mist-500">
                            {item.startDate ?? '…'} – {item.endDate ?? '…'}
                          </p>
                        )}
                        {item.pausedUntil &&
                          item.pausedUntil >= localDateKey(now) && (
                            <p className="mt-1 inline-flex rounded-full border border-glow-400/50 px-2.5 py-1 text-xs font-semibold text-glow-300">
                              {tr(
                                `Paused until ${formatDateKey(item.pausedUntil)} · resumes ${formatDateKey(resumeDateKey(item.pausedUntil))}`,
                                `${formatDateKey(item.pausedUntil)} পর্যন্ত বন্ধ · ${formatDateKey(resumeDateKey(item.pausedUntil))} থেকে আবার চালু`,
                              )}
                            </p>
                          )}
                      </div>
                      <Switch
                        checked={item.enabled}
                        onChange={(enabled) => {
                          setRoutineItemEnabled(item.id, enabled);
                          reload();
                        }}
                        label={tr(
                          `${item.name} reminder on`,
                          `${item.name} রিমাইন্ডার চালু`,
                        )}
                      />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <GhostButton
                        className="!w-auto"
                        onClick={() => {
                          setDraft(draftOf(item));
                          setFormError('');
                          setFieldErrors({});
                        }}
                      >
                        {tr('Edit', 'বদলান')}
                      </GhostButton>
                      <GhostButton
                        className="!w-auto"
                        onClick={() => {
                          setDraft(
                            copyDraftOf(item, tr(' (copy)', ' (কপি)')),
                          );
                          setFormError('');
                          setFieldErrors({});
                          window.setTimeout(() => {
                            nameInputRef.current?.focus();
                            nameInputRef.current?.select();
                          }, 0);
                        }}
                      >
                        {tr('Copy', 'কপি করুন')}
                      </GhostButton>
                      {pauseEdit?.id !== item.id && (
                        <GhostButton
                          className="!w-auto"
                          onClick={() =>
                            setPauseEdit({
                              id: item.id,
                              date:
                                item.pausedUntil &&
                                item.pausedUntil >= localDateKey(now)
                                  ? item.pausedUntil
                                  : localDateKey(now),
                            })
                          }
                        >
                          {isCurrentlyPaused(item, now)
                            ? tr('Change pause', 'বন্ধের তারিখ বদলান')
                            : tr('Pause…', 'কিছুদিন বন্ধ রাখুন…')}
                        </GhostButton>
                      )}
                      {item.pausedUntil &&
                        item.pausedUntil >= localDateKey(now) && (
                          <GhostButton
                            className="!w-auto"
                            onClick={() => {
                              resumeRoutineItem(item.id);
                              setPauseEdit(null);
                              setStatusMsg(
                                tr(
                                  `${item.name} resumed.`,
                                  `${item.name} আবার চালু হয়েছে।`,
                                ),
                              );
                              reload();
                            }}
                          >
                            {tr('Resume now', 'এখনই চালু করুন')}
                          </GhostButton>
                        )}
                      <GhostButton
                        className="!w-auto"
                        onClick={() =>
                          downloadIcs(
                            `${item.name.replace(/[^\p{L}\p{N}-]+/gu, '-').slice(0, 40) || 'reminder'}.ics`,
                            [item],
                            icsDescription,
                          )
                        }
                      >
                        {tr('Calendar (.ics)', 'ক্যালেন্ডার (.ics)')}
                      </GhostButton>
                      <GhostButton
                        className="!w-auto"
                        danger
                        onClick={() => void removeItem(item)}
                      >
                        {tr('Delete', 'মুছে ফেলুন')}
                      </GhostButton>
                    </div>
                    {pauseEdit?.id === item.id && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <label className="text-sm text-mist-300">
                          {tr('Pause until', 'বন্ধ থাকবে')}{' '}
                          <input
                            type="date"
                            value={pauseEdit.date}
                            min={localDateKey(now)}
                            aria-label={tr(
                              `Pause ${item.name} until`,
                              `${item.name} বন্ধ থাকবে`,
                            )}
                            className="!w-auto"
                            onChange={(e) =>
                              setPauseEdit({ id: item.id, date: e.target.value })
                            }
                          />
                        </label>
                        <PrimaryButton
                          className="!w-auto"
                          onClick={() => confirmPause(item)}
                        >
                          {tr('Pause', 'বন্ধ রাখুন')}
                        </PrimaryButton>
                        <GhostButton
                          className="!w-auto"
                          onClick={() => setPauseEdit(null)}
                        >
                          {tr('Cancel', 'বাতিল')}
                        </GhostButton>
                        <p className="w-full text-xs text-mist-500">
                          {tr(
                            'No reminders and no missed marks during the pause. It resumes automatically the next day.',
                            'বন্ধ থাকার সময় রিমাইন্ডার আসবে না, মিস হিসেবেও গণনা হবে না। পরের দিন নিজে নিজেই আবার চালু হবে।',
                          )}
                        </p>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <SectionTitle>
              {tr('How reminders arrive', 'রিমাইন্ডার কীভাবে আসবে')}
            </SectionTitle>
            <p className="text-sm leading-relaxed text-mist-500">
              {tr(
                'Reminders fire only while this app is open (tab or installed app). For phone reminders when it is closed, export to your calendar.',
                'অ্যাপ খোলা থাকলেই (ট্যাব বা ইনস্টল করা অ্যাপ) রিমাইন্ডার আসবে। বন্ধ থাকলেও ফোনে মনে করাতে ক্যালেন্ডারে এক্সপোর্ট করুন।',
              )}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {permission === 'default' && (
                <GhostButton
                  className="!w-auto"
                  onClick={() => void requestPermission()}
                >
                  {tr('Allow notifications', 'নোটিফিকেশনের অনুমতি দিন')}
                </GhostButton>
              )}
              {items.some((item) => item.enabled) && (
                <PrimaryButton
                  className="!w-auto"
                  onClick={() =>
                    downloadIcs(
                      'panic-support-reminders.ics',
                      items,
                      icsDescription,
                    )
                  }
                >
                  {tr(
                    'Export all to calendar (.ics)',
                    'সব ক্যালেন্ডারে এক্সপোর্ট (.ics)',
                  )}
                </PrimaryButton>
              )}
            </div>
            {permission === 'granted' && (
              <p role="status" className="mt-3 text-sm text-mist-500">
                {tr('Notifications are on.', 'নোটিফিকেশন চালু আছে।')}
              </p>
            )}
            {permission === 'denied' && (() => {
              const guide = notificationRecoveryGuidance(
                detectBrowserFamily(
                  typeof navigator !== 'undefined' ? navigator.userAgent : '',
                ),
              );
              return (
                <div role="status" className="mt-3 space-y-1.5 text-sm text-mist-500">
                  <p>
                    {tr(
                      'Notifications are blocked in this browser. The in-app list above still works and reminders still appear while this app is open, or you can use the calendar export.',
                      'এই ব্রাউজারে নোটিফিকেশন বন্ধ আছে। উপরের অ্যাপের তালিকা তবু কাজ করবে এবং অ্যাপ খোলা থাকলে রিমাইন্ডার দেখাবে, অথবা ক্যালেন্ডার এক্সপোর্ট ব্যবহার করুন।',
                    )}
                  </p>
                  <p className="text-xs leading-relaxed text-mist-400">
                    {language === 'bn' ? guide.bn : guide.en}
                  </p>
                </div>
              );
            })()}
            {permission === 'unsupported' && (
              <p role="status" className="mt-3 text-sm text-mist-500">
                {tr(
                  'Notifications are not supported in this browser. The in-app list above still works — use the calendar export for phone reminders.',
                  'এই ব্রাউজারে নোটিফিকেশন সমর্থিত নয়। উপরের অ্যাপের তালিকা তবু কাজ করবে — ফোনের রিমাইন্ডারের জন্য ক্যালেন্ডার এক্সপোর্ট ব্যবহার করুন।',
                )}
              </p>
            )}
            <p className="mt-4 text-xs leading-relaxed text-mist-600">
              {signedIn
                ? tr(
                    'Reminders only — follow your doctor’s prescription. This app gives no medical advice. Your list is saved to your account database and syncs across your devices; reminders still fire only while the app is open, so use the calendar export for closed-app reminders.',
                    'শুধু মনে করিয়ে দেওয়া — চিকিৎসকের প্রেসক্রিপশন মেনে চলুন। এই অ্যাপ চিকিৎসা পরামর্শ দেয় না। আপনার তালিকা আপনার অ্যাকাউন্টের ডেটাবেসে সংরক্ষিত হয় এবং সব ডিভাইসে সিঙ্ক হয়; রিমাইন্ডার শুধু অ্যাপ খোলা থাকলেই আসে, তাই অ্যাপ বন্ধ থাকলে মনে করিয়ে দিতে ক্যালেন্ডার এক্সপোর্ট ব্যবহার করুন।',
                  )
                : tr(
                    'Reminders only — follow your doctor’s prescription. This app gives no medical advice. As a guest, your list stays on this device only; signing in does not move this guest list into an account. To move it yourself, export your guest data in Settings before signing in, then restore that backup in the account. Reminders fire only while the app is open — use the calendar export for closed-app reminders.',
                    'শুধু মনে করিয়ে দেওয়া — চিকিৎসকের প্রেসক্রিপশন মেনে চলুন। এই অ্যাপ চিকিৎসা পরামর্শ দেয় না। অতিথি হিসেবে আপনার তালিকা শুধু এই ডিভাইসেই থাকে; সাইন ইন করলে এই অতিথি তালিকা কোনো অ্যাকাউন্টে চলে যায় না। নিজে সরাতে চাইলে সাইন ইন করার আগে সেটিংস থেকে অতিথি ডেটা রপ্তানি করুন, তারপর অ্যাকাউন্টে সেই ব্যাকআপ ফিরিয়ে আনুন। রিমাইন্ডার শুধু অ্যাপ খোলা থাকলেই আসে — অ্যাপ বন্ধ থাকলে মনে করিয়ে দিতে ক্যালেন্ডার এক্সপোর্ট ব্যবহার করুন।',
                  )}
            </p>
          </Card>
        </div>
      </div>
        </>
      )}
    </Screen>
  );
}
