/**
 * Settings: Appearance, AI chat provider & key/presets, Safety plan,
 * Trusted relatives/friends contacts, data export, delete-all, and sign out.
 */
import { clearLocalFeatureData } from '../lib/checkin';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { THEMES, useAppearance, type Theme } from '../context/AppearanceContext';
import { useLanguage, type StringKey } from '../i18n/LanguageContext';
import {
  exportUserData,
  getUserDoc,
  importUserDataV2,
  setUserDoc,
  wipeUserData,
} from '../lib/db';
// validateImportData() returns only the Firestore collections, dropping
// the v2 envelope's local section and exportedAt — validateBackup()
// keeps the whole shape, and the raw parsed file is what
// importUserDataV2() restores from.
import { validateBackup } from '../lib/dataStores';
import type { PlanDoc, SupportMessageTemplate, TrustedContact } from '../types';
import {
  clearSyncedSettings,
  getStoredKey,
  getStoredModel,
  pushSyncedSettings,
  setSyncPref,
  useSyncedSettings,
} from '../hooks/useSyncedSettings';
import {
  OPENROUTER_FREE_PRESETS,
  getChatProvider,
  setChatProvider,
  type ChatProvider,
} from '../lib/chatProvider';
import {
  loadTrustedContacts,
  saveTrustedContacts,
} from '../lib/trustedContacts';
import {
  DEFAULT_SUPPORT_MESSAGES,
  loadCustomSupportMessages,
  saveCustomSupportMessages,
} from '../lib/supportMessages';
import { IconCheck } from './icons';
import IslamicComfortSettings from './IslamicComfortSettings';
import LanguageSettings from './LanguageSettings';
import PinLockSettings from './PinLockSettings';
import {
  DEFAULT_REMINDER,
  REMINDER_CHANGED_EVENT,
  REMINDER_STORAGE_KEY,
  isValidReminderTime,
  readCheckInReminder,
  saveCheckInReminder,
  type CheckInReminderSettings,
} from '../hooks/useCheckInReminder';
import {
  SUGGESTED_COPING_STEPS,
  buildSafetyPlanPrintHtml,
  buildSafetyPlanText,
  copyTextToClipboard,
  formatPlanLines,
  formatPlanSteps,
  isSafetyPlanEmpty,
  parsePlanLines,
  parsePlanSteps,
  type SafetyPlanFields,
} from '../lib/safetyPlan';
import {
  Card,
  Field,
  GhostButton,
  PageHeader,
  PrimaryButton,
  SafetyNote,
  Screen,
  Switch,
} from './ui';

const KEY_STORAGE = 'psw_openrouter_key';
const MODEL_STORAGE = 'psw_openrouter_model';
const emergencyContactsStorageKey = (uid: string | null) =>
  `psw_emergency_contacts_${uid ?? 'guest'}`;

const THEME_SWATCH: Record<Theme, { bg: string; accent: string; labelKey: StringKey }> = {
  day: { bg: '#f7f8f4', accent: '#3f7659', labelKey: 'theme.day' },
  ocean: { bg: '#eef5f5', accent: '#257a72', labelKey: 'theme.ocean' },
  sage: { bg: '#f2f6ee', accent: '#4a7a41', labelKey: 'theme.sage' },
  lavender: { bg: '#f4f1f9', accent: '#6f5aa3', labelKey: 'theme.lavender' },
  rose: { bg: '#faf2f1', accent: '#a05260', labelKey: 'theme.rose' },
  read: { bg: '#f4efe2', accent: '#526a46', labelKey: 'theme.read' },
  night: { bg: '#101713', accent: '#8bc39e', labelKey: 'theme.night' },
  midnight: { bg: '#0c1424', accent: '#7fb0dd', labelKey: 'theme.midnight' },
};

interface ImportPreviewState {
  /** Raw parsed backup file, handed unchanged to importUserDataV2. */
  data: unknown;
  counts: Record<string, number>;
  localStores: string[];
}

export default function Settings() {
  const { user, logOut, updateNickname, deleteAccount } = useAuth();
  const { theme, fontSize, setTheme, setFontSize } = useAppearance();
  const { t } = useLanguage();
  const uid = user?.uid ?? null;
  const { enabled: syncedSettings, error: syncError } = useSyncedSettings(uid);

  const [key, setKey] = useState('');
  const [keySaved, setKeySaved] = useState(false);
  const [model, setModel] = useState('');
  const [modelMsg, setModelMsg] = useState('');
  const [sync, setSync] = useState(false);
  const [syncActionError, setSyncActionError] = useState('');
  const [chatProvider, setChatProviderState] = useState<ChatProvider>(() =>
    getChatProvider(),
  );

  // Nickname editing
  const [nickname, setNickname] = useState(user?.displayName ?? '');
  const [nicknameSaving, setNicknameSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState('');

  // Structured Trusted Relatives & Friends
  const [trustedList, setTrustedList] = useState<TrustedContact[]>([]);
  const [contactName, setContactName] = useState('');
  const [contactRelation, setContactRelation] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [contactBusy, setContactBusy] = useState(false);
  const [contactsStatus, setContactsStatus] = useState('');
  const [contactsError, setContactsError] = useState('');

  // Reusable custom support messages for trusted circle outreach
  const [customMessages, setCustomMessages] = useState<SupportMessageTemplate[]>([]);
  const [msgLabel, setMsgLabel] = useState('');
  const [msgText, setMsgText] = useState('');
  const [msgBusy, setMsgBusy] = useState(false);
  const [msgFeedback, setMsgFeedback] = useState('');
  const [msgError, setMsgError] = useState('');

  // Safety plan
  const [steps, setSteps] = useState('');
  const [contacts, setContacts] = useState('');
  const [emergency, setEmergency] = useState('');
  const [newStepText, setNewStepText] = useState('');
  const [editingStepIdx, setEditingStepIdx] = useState<number | null>(null);
  const [editingStepText, setEditingStepText] = useState('');
  const [newEmergencyText, setNewEmergencyText] = useState('');
  const [editingEmergencyIdx, setEditingEmergencyIdx] = useState<number | null>(null);
  const [editingEmergencyText, setEditingEmergencyText] = useState('');
  const [showBackupNotes, setShowBackupNotes] = useState(false);
  const [confirmClearPlan, setConfirmClearPlan] = useState(false);
  const [planMsg, setPlanMsg] = useState('');
  // Safety-plan load guard (same pattern as the coping card in
  // PanicMode): editing stays paused until the saved plan has loaded
  // successfully, so a failed/malformed load can never overwrite the
  // cloud plan with a blank one. Signed-out has no cloud plan to lose.
  const [planLoaded, setPlanLoaded] = useState(() => !uid);
  const [planLoadFailed, setPlanLoadFailed] = useState(false);

  const [exportMsg, setExportMsg] = useState('');
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState('');
  const [wipeBusy, setWipeBusy] = useState(false);
  const [wipeError, setWipeError] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [importPreview, setImportPreview] =
    useState<ImportPreviewState | null>(null);
  // Deleted-after-backup items an import skipped. They are restored
  // only if the user explicitly asks — never silently resurrected.
  const [pendingResurrect, setPendingResurrect] = useState<{
    data: unknown;
    skippedDeleted: number;
  } | null>(null);
  const [importMsg, setImportMsg] = useState('');
  const [deleteWord, setDeleteWord] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [wipeWord, setWipeWord] = useState('');
  const [reminder, setReminder] = useState<CheckInReminderSettings>(() =>
    readCheckInReminder(),
  );
  const [reminderMsg, setReminderMsg] = useState('');

  // Latest uid for async completions: a save/load started under
  // account A must not write its result into account B's screen.
  const uidRef = useRef(uid);
  // Bumped on every local contacts/messages mutation so a slow
  // initial load cannot overwrite a just-saved list with stale data.
  const contactsVersionRef = useRef(0);
  const messagesVersionRef = useRef(0);
  useEffect(() => {
    uidRef.current = uid;
  }, [uid]);

  // Cross-account reset: when the signed-in account changes (shared
  // device, multi-tab sign-in), drop the previous account's safety
  // plan, trusted contacts and support messages — including form
  // drafts and editing ids — before anything for the new account
  // renders, so nothing of A's can be shown or saved into B.
  const [stateUid, setStateUid] = useState(uid);
  if (uid !== stateUid) {
    setStateUid(uid);
    setNickname(user?.displayName ?? '');
    setTrustedList([]);
    setContactName('');
    setContactRelation('');
    setContactPhone('');
    setContactEmail('');
    setContactMessage('');
    setEditingContactId(null);
    setContactBusy(false);
    setContactsStatus('');
    setContactsError('');
    setCustomMessages([]);
    setMsgLabel('');
    setMsgText('');
    setMsgBusy(false);
    setMsgFeedback('');
    setMsgError('');
    setSteps('');
    setContacts('');
    setEmergency('');
    setNewStepText('');
    setEditingStepIdx(null);
    setEditingStepText('');
    setNewEmergencyText('');
    setEditingEmergencyIdx(null);
    setEditingEmergencyText('');
    setShowBackupNotes(false);
    setConfirmClearPlan(false);
    setPlanMsg('');
    setPlanError('');
    setPlanBusy(false);
    setPlanLoaded(!uid);
    setPlanLoadFailed(false);
    setImportPreview(null);
    setPendingResurrect(null);
    setImportMsg('');
    setDeleteWord('');
    setDeletePassword('');
    setDeleteBusy(false);
    setDeleteError('');
    setConfirmWipe(false);
    setWipeWord('');
    setWipeBusy(false);
    setWipeError('');
    setExportBusy(false);
  }

  const planEditingPaused = Boolean(uid) && !planLoaded;

  const planLoadSeqRef = useRef(0);
  const loadSafetyPlan = useCallback(async (forUid: string) => {
    const seq = ++planLoadSeqRef.current;
    const stale = () =>
      uidRef.current !== forUid || planLoadSeqRef.current !== seq;
    try {
      const p = await getUserDoc<PlanDoc>(forUid, 'plans', 'safety-plan');
      if (stale()) return;
      if (!p) {
        // No saved plan yet: a blank plan is the real state.
        setSteps('');
        setContacts('');
        setEmergency('');
        setShowBackupNotes(false);
        setPlanLoadFailed(false);
        setPlanLoaded(true);
        return;
      }
      const parsed: unknown = JSON.parse(p.body);
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed) ||
        ['steps', 'contacts', 'emergency'].some((field) => {
          const value = (parsed as Record<string, unknown>)[field];
          return value !== undefined && typeof value !== 'string';
        })
      ) {
        throw new Error('Malformed safety plan');
      }
      const plan = parsed as SafetyPlanFields;
      setSteps(plan.steps ?? '');
      setContacts(plan.contacts ?? '');
      setEmergency(plan.emergency ?? '');
      setShowBackupNotes(Boolean(plan.contacts?.trim()));
      setPlanError('');
      setPlanLoadFailed(false);
      setPlanLoaded(true);
    } catch {
      if (stale()) return;
      // Failed or malformed load: keep editing paused (planLoaded
      // stays false) so the saved cloud plan is not overwritten.
      setPlanLoaded(false);
      setPlanLoadFailed(true);
      setPlanError(
        'Your saved safety plan could not be loaded. Editing is paused so it is not overwritten — check your connection and try again.',
      );
    }
  }, []);

  useEffect(() => {
    setKeySaved(getStoredKey().length > 0);
    setModel(getStoredModel());
    let active = true;
    // loadTrustedContacts writes the local cache, which dispatches
    // 'psw-contacts-changed' — without an in-flight guard that event
    // reloads, writes, dispatches again, and loops forever.
    let contactsLoadInFlight = false;
    const reloadTrustedContacts = () => {
      if (contactsLoadInFlight) return;
      contactsLoadInFlight = true;
      const version = contactsVersionRef.current;
      void loadTrustedContacts(uid)
        .then((list) => {
          if (active && contactsVersionRef.current === version) {
            setTrustedList(list);
          }
        })
        .finally(() => {
          contactsLoadInFlight = false;
        });
    };
    reloadTrustedContacts();
    const messagesVersion = messagesVersionRef.current;
    void loadCustomSupportMessages(uid).then((list) => {
      if (active && messagesVersionRef.current === messagesVersion) {
        setCustomMessages(list);
      }
    });
    const onContactsChanged = reloadTrustedContacts;
    window.addEventListener('psw-contacts-changed', onContactsChanged);
    if (uid) void loadSafetyPlan(uid);
    return () => {
      active = false;
      window.removeEventListener('psw-contacts-changed', onContactsChanged);
    };
  }, [uid, loadSafetyPlan]);

  useEffect(() => {
    setNickname(user?.displayName ?? '');
  }, [user?.displayName]);

  useEffect(() => {
    setSync(syncedSettings);
    setKeySaved(getStoredKey().length > 0);
    setModel(getStoredModel());
  }, [syncedSettings]);

  useEffect(() => {
    const syncReminder = () => setReminder(readCheckInReminder());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === REMINDER_STORAGE_KEY) syncReminder();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(REMINDER_CHANGED_EVENT, syncReminder);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(REMINDER_CHANGED_EVENT, syncReminder);
    };
  }, []);

  const toggleReminder = async (on: boolean) => {
    setReminderMsg('');
    if (!on) {
      saveCheckInReminder({ ...reminder, enabled: false });
      return;
    }
    if (!('Notification' in window)) {
      setReminderMsg('Notifications are not supported in this browser.');
      return;
    }
    let permission = Notification.permission;
    if (permission === 'default') permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setReminderMsg('Notification permission was not granted, so the reminder stays off.');
      return;
    }
    const time = isValidReminderTime(reminder.time)
      ? reminder.time
      : readCheckInReminder().time;
    saveCheckInReminder({ enabled: true, time });
    setReminderMsg('Daily check-in reminder is on. It fires from an open tab and can arrive a little late.');
  };

  const changeReminderTime = (time: string) => {
    setReminder((prev) => ({ ...prev, time }));
    if (!isValidReminderTime(time)) return;
    saveCheckInReminder({ ...reminder, time });
  };

  const notifySettingsChanged = () => {
    window.dispatchEvent(new Event('psw-settings-changed'));
  };

  const saveKey = async () => {
    const trimmed = key.trim();
    if (!trimmed) return;
    localStorage.setItem(KEY_STORAGE, trimmed);
    setKey('');
    setKeySaved(true);
    setSyncActionError('');
    notifySettingsChanged();
    if (sync) {
      try {
        await pushSyncedSettings(uid, trimmed, getStoredModel());
      } catch (error) {
        setSyncActionError(
          `Key saved on this device, but could not sync: ${
            error instanceof Error ? error.message : 'Unknown error.'
          }`,
        );
      }
    }
  };

  const clearKey = async () => {
    setSyncActionError('');
    if (sync) {
      try {
        await clearSyncedSettings(uid);
        setSync(false);
        setSyncPref(false);
      } catch (error) {
        setSyncActionError(
          `Could not remove the synced key: ${
            error instanceof Error ? error.message : 'Unknown error.'
          }`,
        );
        return;
      }
    }
    localStorage.removeItem(KEY_STORAGE);
    setKeySaved(false);
    notifySettingsChanged();
  };

  const saveModel = async (overrideModel?: string) => {
    const value = (overrideModel ?? model).trim() || 'openai/gpt-oss-20b:free';
    setModel(value);
    localStorage.setItem(MODEL_STORAGE, value);
    setSyncActionError('');
    setModelMsg('Model saved.');
    notifySettingsChanged();
    window.setTimeout(() => setModelMsg(''), 2500);
    if (sync) {
      try {
        await pushSyncedSettings(uid, getStoredKey(), value);
      } catch (error) {
        setSyncActionError(
          `Model saved on this device, but could not sync: ${
            error instanceof Error ? error.message : 'Unknown error.'
          }`,
        );
      }
    }
  };

  const toggleSync = async (on: boolean) => {
    setSyncActionError('');
    setSync(on);
    setSyncPref(on);
    try {
      if (on) {
        await pushSyncedSettings(uid, getStoredKey(), getStoredModel());
      } else {
        await clearSyncedSettings(uid);
      }
    } catch (error) {
      setSync(!on);
      setSyncPref(!on);
      setSyncActionError(
        `Could not ${on ? 'enable' : 'disable'} account sync: ${
          error instanceof Error ? error.message : 'Unknown error.'
        }`,
      );
    }
  };

  const saveNickname = async () => {
    if (!uid || !nickname.trim()) return;
    setNicknameSaving(true);
    try {
      await updateNickname(nickname.trim());
      setNicknameSaving(false);
      setProfileMsg('Name saved.');
      window.setTimeout(() => setProfileMsg(''), 3000);
    } catch (error) {
      setNicknameSaving(false);
      setProfileMsg(
        `Failed to save nickname: ${
          error instanceof Error ? error.message : 'Unknown error.'
        }`,
      );
    }
  };

  const resetContactForm = () => {
    setEditingContactId(null);
    setContactName('');
    setContactRelation('');
    setContactPhone('');
    setContactEmail('');
    setContactMessage('');
    setContactsError('');
  };

  const startEditContact = (contact: TrustedContact) => {
    setContactsError('');
    setContactsStatus('');
    setEditingContactId(contact.id);
    setContactName(contact.name);
    setContactRelation(contact.relation ?? '');
    setContactPhone(contact.phone ?? '');
    setContactEmail(contact.email ?? '');
    setContactMessage(contact.message ?? '');
  };

  const saveContactForm = async () => {
    if (contactBusy) return;
    setContactsError('');
    setContactsStatus('');
    if (!contactName.trim()) {
      setContactsError('Please enter the person’s name.');
      return;
    }
    if (!contactPhone.trim() && !contactEmail.trim()) {
      setContactsError('Please add a phone/WhatsApp number or an email address.');
      return;
    }
    if (
      contactEmail.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())
    ) {
      setContactsError(`Check this email address: ${contactEmail.trim()}`);
      return;
    }
    const updatedContact: TrustedContact = {
      id: editingContactId ?? `c-${Date.now()}`,
      name: contactName.trim(),
      ...(contactRelation.trim() ? { relation: contactRelation.trim() } : {}),
      ...(contactPhone.trim() ? { phone: contactPhone.trim() } : {}),
      ...(contactEmail.trim() ? { email: contactEmail.trim() } : {}),
      ...(contactMessage.trim() ? { message: contactMessage.trim() } : {}),
    };
    const isEditing = editingContactId !== null;
    const next = isEditing
      ? trustedList.map((c) => (c.id === editingContactId ? updatedContact : c))
      : [...trustedList, updatedContact];
    const forUid = uid;
    contactsVersionRef.current += 1;
    setContactBusy(true);
    try {
      await saveTrustedContacts(forUid, next);
      if (uidRef.current !== forUid) return;
      setTrustedList(next);
      resetContactForm();
      setContactsStatus(
        isEditing ? 'Contact updated and synced.' : 'Contact added and synced.',
      );
      window.setTimeout(() => setContactsStatus(''), 3000);
    } catch {
      if (uidRef.current === forUid) {
        setContactsError('Could not save contact right now. Please try again.');
      }
    } finally {
      if (uidRef.current === forUid) setContactBusy(false);
    }
  };

  const removeTrustedContact = async (id: string) => {
    setContactsError('');
    setContactsStatus('');
    try {
      const forUid = uid;
      contactsVersionRef.current += 1;
      const next = trustedList.filter((c) => c.id !== id);
      await saveTrustedContacts(forUid, next);
      if (uidRef.current !== forUid) return;
      setTrustedList(next);
      if (editingContactId === id) resetContactForm();
      setContactsStatus('Contact removed.');
      window.setTimeout(() => setContactsStatus(''), 3000);
    } catch {
      if (uidRef.current === uid) {
        setContactsError('Could not remove contact right now.');
      }
    }
  };

  const addCustomSupportMessage = async () => {
    if (msgBusy) return;
    setMsgError('');
    setMsgFeedback('');
    if (!msgText.trim()) {
      setMsgError('Write a short message to save.');
      return;
    }
    const created: SupportMessageTemplate = {
      id: `msg-${Date.now()}`,
      label: msgLabel.trim() || `Saved message ${customMessages.length + 1}`,
      text: msgText.trim(),
    };
    const forUid = uid;
    messagesVersionRef.current += 1;
    setMsgBusy(true);
    try {
      const next = [...customMessages, created];
      await saveCustomSupportMessages(forUid, next);
      if (uidRef.current !== forUid) return;
      setCustomMessages(next);
      setMsgLabel('');
      setMsgText('');
      setMsgFeedback('Message saved for trusted person outreach.');
      window.setTimeout(() => setMsgFeedback(''), 3000);
    } catch {
      if (uidRef.current === forUid) {
        setMsgError('Could not save message right now. Please try again.');
      }
    } finally {
      if (uidRef.current === forUid) setMsgBusy(false);
    }
  };

  const removeCustomSupportMessage = async (id: string) => {
    setMsgError('');
    setMsgFeedback('');
    try {
      const forUid = uid;
      messagesVersionRef.current += 1;
      const next = customMessages.filter((item) => item.id !== id);
      await saveCustomSupportMessages(forUid, next);
      if (uidRef.current !== forUid) return;
      setCustomMessages(next);
      setMsgFeedback('Saved message removed.');
      window.setTimeout(() => setMsgFeedback(''), 3000);
    } catch {
      if (uidRef.current === uid) {
        setMsgError('Could not remove message right now.');
      }
    }
  };

  const persistPlan = async (
    nextPlan: SafetyPlanFields,
    successText: string,
  ) => {
    if (planEditingPaused) {
      setPlanError(
        'Your saved safety plan has not loaded yet. Editing is paused so it is not overwritten — check your connection and try again.',
      );
      return;
    }
    const forUid = uid;
    planLoadSeqRef.current += 1;
    setSteps(nextPlan.steps);
    setContacts(nextPlan.contacts);
    setEmergency(nextPlan.emergency);
    setPlanError('');
    setPlanMsg('');
    if (!forUid) {
      setPlanMsg(successText);
      window.setTimeout(() => setPlanMsg(''), 3000);
      return;
    }
    setPlanBusy(true);
    try {
      await setUserDoc(forUid, 'plans', 'safety-plan', {
        title: 'Safety plan',
        body: JSON.stringify(nextPlan),
        updatedAt: Date.now(),
      });
      if (uidRef.current !== forUid) return;
      setPlanMsg(successText);
      window.setTimeout(() => setPlanMsg(''), 3000);
    } catch {
      if (uidRef.current === forUid) {
        setPlanError(
          'Your safety plan could not be saved. Your changes are still visible — please try again.',
        );
      }
    } finally {
      if (uidRef.current === forUid) setPlanBusy(false);
    }
  };

  const stepItems = parsePlanSteps(steps);
  const emergencyItems = parsePlanLines(emergency);

  const addPlanStep = async (rawText = newStepText) => {
    if (planEditingPaused) return;
    const clean = rawText.replace(/\s*\n+\s*/g, ' ').trim();
    if (!clean) {
      setPlanError('Write a coping step first before adding.');
      return;
    }
    const nextSteps = formatPlanSteps([...stepItems, clean]);
    if (rawText === newStepText) setNewStepText('');
    await persistPlan({ steps: nextSteps, contacts, emergency }, 'Coping step added and saved.');
  };

  const saveEditedStep = async () => {
    if (planEditingPaused) return;
    if (editingStepIdx === null) return;
    const clean = editingStepText.replace(/\s*\n+\s*/g, ' ').trim();
    if (!clean) {
      await removePlanStep(editingStepIdx);
      setEditingStepIdx(null);
      setEditingStepText('');
      return;
    }
    const updated = stepItems.map((item, idx) => (idx === editingStepIdx ? clean : item));
    setEditingStepIdx(null);
    setEditingStepText('');
    await persistPlan({ steps: formatPlanSteps(updated), contacts, emergency }, 'Coping step updated.');
  };

  const removePlanStep = async (index: number) => {
    if (planEditingPaused) return;
    const remaining = stepItems.filter((_, idx) => idx !== index);
    if (editingStepIdx === index) {
      setEditingStepIdx(null);
      setEditingStepText('');
    }
    await persistPlan({ steps: formatPlanSteps(remaining), contacts, emergency }, 'Coping step removed.');
  };

  const addEmergencyItem = async () => {
    if (planEditingPaused) return;
    const clean = newEmergencyText.replace(/\s*\n+\s*/g, ' ').trim();
    if (!clean) {
      setPlanError('Enter an emergency number, clinic, or backup note first.');
      return;
    }
    setNewEmergencyText('');
    await persistPlan(
      { steps, contacts, emergency: formatPlanLines([...emergencyItems, clean]) },
      'Emergency note added and saved.',
    );
  };

  const saveEditedEmergencyItem = async () => {
    if (planEditingPaused) return;
    if (editingEmergencyIdx === null) return;
    const clean = editingEmergencyText.replace(/\s*\n+\s*/g, ' ').trim();
    if (!clean) {
      await removeEmergencyItem(editingEmergencyIdx);
      setEditingEmergencyIdx(null);
      setEditingEmergencyText('');
      return;
    }
    const updated = emergencyItems.map((item, idx) => (idx === editingEmergencyIdx ? clean : item));
    setEditingEmergencyIdx(null);
    setEditingEmergencyText('');
    await persistPlan(
      { steps, contacts, emergency: formatPlanLines(updated) },
      'Emergency note updated.',
    );
  };

  const removeEmergencyItem = async (index: number) => {
    if (planEditingPaused) return;
    const remaining = emergencyItems.filter((_, idx) => idx !== index);
    if (editingEmergencyIdx === index) {
      setEditingEmergencyIdx(null);
      setEditingEmergencyText('');
    }
    await persistPlan(
      { steps, contacts, emergency: formatPlanLines(remaining) },
      'Emergency note removed.',
    );
  };

  const clearBackupNotes = async () => {
    if (planEditingPaused) return;
    setShowBackupNotes(false);
    await persistPlan({ steps, contacts: '', emergency }, 'Backup contact notes cleared.');
  };

  const clearEntirePlan = async () => {
    if (planEditingPaused) return;
    setConfirmClearPlan(false);
    setEditingStepIdx(null);
    setEditingEmergencyIdx(null);
    setNewStepText('');
    setNewEmergencyText('');
    setShowBackupNotes(false);
    await persistPlan({ steps: '', contacts: '', emergency: '' }, 'Safety plan cleared.');
  };

  const savePlan = async () => {
    if (!uid || planBusy || planEditingPaused) return;
    await persistPlan({ steps, contacts, emergency }, 'Safety plan saved.');
  };

  const currentPlan = (): SafetyPlanFields => ({ steps, contacts, emergency });

  const printPlan = () => {
    setPlanMsg('');
    setPlanError('');
    if (isSafetyPlanEmpty(currentPlan())) {
      setPlanError('Add something to your safety plan first, then print it.');
      return;
    }
    const win = window.open('', '_blank', 'width=860,height=900');
    if (!win) {
      setPlanError('Your browser blocked the print window. Allow pop-ups for this site and try again.');
      return;
    }
    const dateStr = new Date().toLocaleDateString(undefined, {
      year: 'numeric', month: 'long', day: 'numeric',
    });
    win.document.write(buildSafetyPlanPrintHtml(currentPlan(), dateStr));
    win.document.close();
    win.opener = null;
    win.focus();
    win.onafterprint = () => { try { win.close(); } catch { /* already closed */ } };
    win.print();
  };

  const copyPlan = async () => {
    setPlanMsg('');
    setPlanError('');
    if (isSafetyPlanEmpty(currentPlan())) {
      setPlanError('Add something to your safety plan first, then copy it.');
      return;
    }
    const copied = await copyTextToClipboard(buildSafetyPlanText(currentPlan()));
    if (copied) {
      setPlanMsg('Safety plan copied as text.');
      window.setTimeout(() => setPlanMsg(''), 3000);
    } else {
      setPlanError('Could not copy automatically. Select the text above and copy it manually.');
    }
  };

  const doExport = async () => {
    if (!uid || exportBusy) return;
    setExportBusy(true);
    setExportError('');
    setExportMsg('');
    let url = '';
    try {
      const data = await exportUserData(uid);
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `panic-support-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setExportMsg('Downloaded your data as JSON.');
      window.setTimeout(() => setExportMsg(''), 3000);
    } catch {
      setExportError(
        'Your data could not be exported. Please check your connection and try again.',
      );
    } finally {
      if (url) URL.revokeObjectURL(url);
      setExportBusy(false);
    }
  };

  const doExportCsv = async () => {
    if (!uid || exportBusy) return;
    setExportBusy(true);
    setExportError('');
    setExportMsg('');
    let url = '';
    try {
      const data = await exportUserData(uid);
      const cell = (v: unknown) => {
        const text = Array.isArray(v) ? v.join('; ') : v == null ? '' : String(v);
        return `"${text.replace(/"/g, '""')}"`;
      };
      const dateOf = (row: Record<string, unknown>) =>
        typeof row.createdAt === 'number' ? new Date(row.createdAt).toISOString() : '';
      const lines: string[] = ['collection,date,intensity_or_mood,symptoms_or_context,details'];
      for (const row of (data.episodes ?? []) as Record<string, unknown>[]) {
        lines.push(['episodes', dateOf(row), row.intensity ?? '', row.symptoms ?? '', row.context ?? ''].map(cell).join(','));
      }
      for (const row of (data.moodLogs ?? []) as Record<string, unknown>[]) {
        lines.push(['moodLogs', dateOf(row), row.mood ?? '', row.note ?? '', ''].map(cell).join(','));
      }
      const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
      url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `panic-support-export-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setExportMsg('Downloaded episodes and mood logs as CSV.');
      window.setTimeout(() => setExportMsg(''), 3000);
    } catch {
      setExportError('Your data could not be exported. Please check your connection and try again.');
    } finally {
      if (url) URL.revokeObjectURL(url);
      setExportBusy(false);
    }
  };

  const onImportFile = async (file: File | undefined) => {
    const forUid = uid;
    setImportMsg('');
    setExportError('');
    setImportPreview(null);
    setPendingResurrect(null);
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (uidRef.current !== forUid) return;
      // Full-shape validation (Firestore collections + local section);
      // keep the raw file so importUserDataV2 can restore both.
      const validated = validateBackup(parsed);
      setImportPreview({
        data: parsed,
        counts: Object.fromEntries(
          Object.entries(validated.firestore).map(([k, v]) => [k, v.length]),
        ),
        localStores: Object.keys(validated.local),
      });
    } catch (e) {
      if (uidRef.current === forUid) {
        setExportError(e instanceof Error ? e.message : 'That file could not be read as a JSON backup.');
      }
    }
  };

  const runImport = async (
    data: unknown,
    allowResurrectDeleted: boolean,
  ): Promise<boolean> => {
    if (!uid || exportBusy) return false;
    const forUid = uid;
    setExportBusy(true);
    setExportError('');
    try {
      const result = await importUserDataV2(forUid, data, {
        allowResurrectDeleted,
      });
      if (uidRef.current !== forUid) return true;
      const total = Object.values(result.counts).reduce((a, b) => a + b, 0);
      const parts = [
        `Restored ${total} records (${Object.entries(result.counts).map(([k, v]) => `${k}: ${v}`).join(', ') || 'no account records'}).`,
      ];
      if (result.localStores.length > 0) {
        parts.push(`Restored on-device data: ${result.localStores.join(', ')}.`);
      }
      if (result.skippedDeleted > 0 && !allowResurrectDeleted) {
        parts.push(
          `${result.skippedDeleted} item${result.skippedDeleted === 1 ? '' : 's'} deleted after this backup ${result.skippedDeleted === 1 ? 'was' : 'were'} not restored.`,
        );
        setPendingResurrect({ data, skippedDeleted: result.skippedDeleted });
      } else {
        setPendingResurrect(null);
      }
      setImportMsg(parts.join(' '));
      // Refresh what this screen shows so restored contacts, messages
      // and safety plan appear without a reload.
      // Via the event so the effect's in-flight guard applies (a
      // direct load would re-trigger itself through the local-cache
      // write event and loop).
      contactsVersionRef.current += 1;
      messagesVersionRef.current += 1;
      window.dispatchEvent(new Event('psw-contacts-changed'));
      const messagesVersion = messagesVersionRef.current;
      void loadCustomSupportMessages(forUid).then((list) => {
        if (
          uidRef.current === forUid &&
          messagesVersionRef.current === messagesVersion
        ) {
          setCustomMessages(list);
        }
      });
      void loadSafetyPlan(forUid);
      setReminder(readCheckInReminder());
      notifySettingsChanged();
      return true;
    } catch {
      if (uidRef.current === forUid) {
        setExportError('Restore failed part-way. Check your connection and try again — restoring again will not duplicate records, and deleted items stay deleted unless you explicitly choose to bring them back.');
      }
      return false;
    } finally {
      if (uidRef.current === forUid) setExportBusy(false);
    }
  };

  const doImport = async () => {
    if (!importPreview) return;
    const forUid = uid;
    // First pass never resurrects deleted items.
    if (
      (await runImport(importPreview.data, false)) &&
      uidRef.current === forUid
    ) {
      setImportPreview(null);
    }
  };

  const restoreDeletedAnyway = async () => {
    if (!pendingResurrect) return;
    await runImport(pendingResurrect.data, true);
  };

  const doDeleteAccount = async () => {
    if (!uid || deleteBusy || deleteWord !== 'DELETE') return;
    const forUid = uid;
    setDeleteBusy(true);
    setDeleteError('');
    // deleteAccount re-authenticates FIRST, then runs beforeDelete
    // (the data wipe), then deletes the account. Track the stage so
    // the error copy says honestly what did and did not happen: a
    // wrong password / cancelled prompt deletes nothing.
    let stage: 'verify' | 'wipe' | 'delete' = 'verify';
    try {
      await deleteAccount(deletePassword || undefined, {
        beforeDelete: async () => {
          stage = 'wipe';
          // No tombstone is kept — the account itself is about to
          // stop existing.
          await wipeUserData(forUid, { keepTombstone: false });
          clearLocalFeatureData(forUid);
          planLoadSeqRef.current += 1;
          if (uidRef.current !== forUid) {
            stage = 'delete';
            return;
          }
          // Data is gone; stop showing it even if deleting the
          // account itself needs a retry.
          contactsVersionRef.current += 1;
          messagesVersionRef.current += 1;
          setTrustedList([]);
          setCustomMessages([]);
          resetContactForm();
          setMsgLabel('');
          setMsgText('');
          setSteps('');
          setContacts('');
          setEmergency('');
          setNewStepText('');
          setNewEmergencyText('');
          setEditingStepIdx(null);
          setEditingEmergencyIdx(null);
          setShowBackupNotes(false);
          setPlanLoaded(true);
          setPlanLoadFailed(false);
          setKeySaved(false);
          setSync(false);
          setSyncPref(false);
          setImportPreview(null);
          setPendingResurrect(null);
          stage = 'delete';
        },
      });
    } catch (e) {
      if (uidRef.current !== forUid) return;
      const detail = e instanceof Error ? e.message : 'unknown error';
      setDeleteError(
        stage === 'verify'
          ? `Nothing was deleted. We could not verify it is you (${detail}) Check your password, or finish the sign-in prompt, and try again.`
          : stage === 'wipe'
            ? 'Your identity was verified, but your stored data could not be fully deleted, so the account was NOT deleted. Check your connection and try again.'
            : `Your stored data was deleted, but the account itself could not be deleted yet (${detail}) Sign in again and retry to finish deleting the empty account.`,
      );
      setDeleteBusy(false);
    }
  };

  const doWipe = async () => {
    if (!uid || wipeBusy) return;
    const forUid = uid;
    setWipeBusy(true);
    setWipeError('');
    try {
      await wipeUserData(forUid);
      await clearSyncedSettings(forUid);
    } catch {
      if (uidRef.current === forUid) {
        setWipeError(
          'Delete did not finish, so some data may still remain. Please check your connection and try again.',
        );
        setWipeBusy(false);
      }
      return;
    }
    planLoadSeqRef.current += 1;
    if (uidRef.current !== forUid) return;
    setConfirmWipe(false);
    setWipeWord('');
    localStorage.removeItem(KEY_STORAGE);
    localStorage.removeItem(MODEL_STORAGE);
    localStorage.removeItem('psw_chat_provider');
    localStorage.removeItem('psw_keyless_model');
    localStorage.removeItem(emergencyContactsStorageKey(forUid));
    localStorage.removeItem(`psw_trusted_contacts_${forUid}`);
    localStorage.removeItem(`psw_trusted_contacts_enc_${forUid}`);
    localStorage.removeItem(`psw_support_messages_enc_${forUid}`);
    localStorage.removeItem(REMINDER_STORAGE_KEY);
    clearLocalFeatureData(forUid);
    window.dispatchEvent(new Event(REMINDER_CHANGED_EVENT));
    setReminder({ ...DEFAULT_REMINDER });
    contactsVersionRef.current += 1;
    messagesVersionRef.current += 1;
    setTrustedList([]);
    setCustomMessages([]);
    resetContactForm();
    setMsgLabel('');
    setMsgText('');
    setSteps('');
    setContacts('');
    setEmergency('');
    setNewStepText('');
    setNewEmergencyText('');
    setEditingStepIdx(null);
    setEditingEmergencyIdx(null);
    setShowBackupNotes(false);
    setConfirmClearPlan(false);
    setPlanError('');
    setPlanLoaded(true);
    setPlanLoadFailed(false);
    setImportPreview(null);
    setPendingResurrect(null);
    setKeySaved(false);
    setSync(false);
    setSyncPref(false);
    setWipeBusy(false);
    notifySettingsChanged();
  };

  return (
    <Screen>
      <PageHeader
        kicker="Account"
        title="Settings"
        sub="Appearance, AI chat options, trusted relatives/friends, safety plan, and private data controls."
      />

      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        <div className="space-y-5">
          {/* Appearance */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">
              Appearance &amp; reading
            </h3>
            <p className="mb-4 text-sm leading-relaxed text-mist-500">
              These preferences apply throughout the app and stay saved on this device.
            </p>
            <fieldset className="mb-5">
              <legend className="mb-2 text-sm font-medium text-mist-300">{t('theme.legend')}</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {THEMES.map((option) => {
                  const swatch = THEME_SWATCH[option];
                  const selected = theme === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setTheme(option)}
                      aria-pressed={selected}
                      className={`flex min-h-14 items-center gap-3 rounded-2xl p-3 text-left transition-colors ${
                        selected
                          ? 'border-2 border-glow-400 bg-glow-500/12'
                          : 'border border-night-700/70 bg-night-950/50 hover:border-glow-400/40 hover:bg-night-900/70'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-night-700/60"
                        style={{ background: swatch.bg }}
                      >
                        <span
                          className="h-5 w-5 rounded-full border-2"
                          style={{ borderColor: swatch.accent, background: `${swatch.accent}33` }}
                        />
                      </span>
                      <span className="flex-1 text-sm font-medium leading-snug text-mist-100">
                        {t(swatch.labelKey)}
                      </span>
                      {selected && <IconCheck className="h-4 w-4 shrink-0 text-glow-300" />}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <fieldset>
              <legend className="text-sm font-medium text-mist-300">Text size</legend>
              <p className="mb-1.5 mt-1 text-xs leading-relaxed text-mist-500">
                Choose a comfortable size. Larger sizes also increase spacing.
              </p>
              <div className="flex flex-col gap-2">
                {(['normal', 'large', 'larger'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setFontSize(f)}
                    aria-pressed={fontSize === f}
                    className={`flex items-center gap-3 rounded-xl p-3 text-left transition-all ${
                      fontSize === f
                        ? 'border-2 border-glow-300 bg-gradient-to-r from-glow-400/20 to-glow-500/5 shadow-[0_0_0_2px_rgba(151,190,144,0.08)]'
                        : 'border border-night-700/60 bg-night-950/60 hover:border-glow-400/30 hover:bg-night-900/80'
                    }`}
                  >
                    <span className="w-16 text-xs text-mist-500">
                      {f === 'normal' ? 'Normal' : f === 'large' ? 'Large' : 'XL'}
                    </span>
                    <span className="flex-1 text-sm font-medium text-mist-100">
                      {f === 'normal'
                        ? 'Normal (16px)'
                        : f === 'large'
                          ? 'Large (18px)'
                          : 'Extra large (20px)'}
                    </span>
                    {fontSize === f && <IconCheck className="h-4 w-4 text-glow-300" />}
                  </button>
                ))}
              </div>
            </fieldset>
          </Card>

          {/* Islamic comfort opt-in (#125): device-local, off by default */}
          <IslamicComfortSettings />

          {/* Language (#78): English / Bangla core UI */}
          <LanguageSettings />

          {/* PIN lock (#80): optional, device-local, off by default */}
          <PinLockSettings />

          {/* Daily check-in reminder */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">
              Daily check-in reminder
            </h3>
            <p className="mb-3 text-xs leading-relaxed text-mist-600">
              Optional and local to this device. When this tab is open in the
              background at your chosen time, a gentle notification invites a
              check-in. Nothing is sent to a server.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm text-mist-100">
                Remind me at
                <input
                  type="time"
                  value={reminder.time}
                  onChange={(e) => changeReminderTime(e.target.value)}
                  onBlur={() => setReminder(readCheckInReminder())}
                  aria-label="Daily check-in reminder time"
                  className="!w-auto"
                />
              </label>
              <Switch
                checked={reminder.enabled}
                onChange={(next) => void toggleReminder(next)}
                label="Daily check-in reminder"
              />
            </div>
            {reminderMsg && (
              <p role="status" className="mt-2 text-xs leading-relaxed text-mist-500">
                {reminderMsg}
              </p>
            )}
          </Card>

          {/* AI Chat Settings */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">AI chat provider</h3>
            <p className="mb-3 text-xs leading-relaxed text-mist-600">
              Keyless AI works immediately with multiple free models (LLM7, Pollinations, and Offline CBT Guide). You can also add your own OpenRouter key below.
            </p>
            <div
              className="mb-4 grid gap-2 sm:grid-cols-2"
              role="group"
              aria-label="Choose AI chat provider"
            >
              {(
                [
                  { id: 'keyless', label: 'Keyless AI', hint: 'No key needed · multiple free models' },
                  { id: 'own-key', label: 'My own API key', hint: 'OpenRouter key below' },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={chatProvider === option.id}
                  onClick={() => {
                    setChatProviderState(option.id);
                    setChatProvider(option.id);
                    notifySettingsChanged();
                  }}
                  className={`rounded-2xl border p-3 text-left ${
                    chatProvider === option.id
                      ? 'border-glow-400/50 bg-glow-500/15'
                      : 'border-night-700/60 hover:bg-night-850'
                  }`}
                >
                  <span className="block text-sm font-semibold text-mist-50">
                    {option.label}
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-mist-500">
                    {option.hint}
                  </span>
                </button>
              ))}
            </div>

            <h4 className="mb-1 text-sm font-semibold text-mist-100">
              OpenRouter API key
            </h4>
            <p className="mb-3 text-xs leading-relaxed text-mist-600">
              Stored on this device by default (or synced privately under your account if enabled). Never sent to keyless providers.
            </p>
            {keySaved ? (
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-sm text-glow-300">●●●●●●●● saved ✓</span>
                <button
                  onClick={clearKey}
                  className="inline-flex min-h-11 items-center px-2 text-xs text-rosesoft-300/80"
                >
                  Remove key
                </button>
              </div>
            ) : (
              <div className="mb-3 flex gap-2">
                <input
                  type="password"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  placeholder="sk-or-v1-…"
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-label="OpenRouter API key"
                  enterKeyHint="done"
                />
                <button
                  onClick={saveKey}
                  disabled={!key.trim()}
                  className="shrink-0 rounded-2xl bg-glow-400 px-4 font-semibold text-on-accent hover:bg-glow-300 disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            )}

            <Field label="OpenRouter model" hint="Tap a free preset or enter any OpenRouter model ID.">
              <div className="mb-2 flex flex-wrap gap-1.5">
                {OPENROUTER_FREE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => void saveModel(preset.id)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                      model === preset.id
                        ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                        : 'border-night-700 text-mist-500 hover:text-mist-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="openai/gpt-oss-20b:free"
                  enterKeyHint="done"
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => void saveModel()}
                  className="shrink-0 rounded-2xl border border-night-700/60 px-4 text-sm text-mist-300 hover:bg-night-850"
                >
                  Save
                </button>
              </div>
              {modelMsg && (
                <span role="status" className="mt-1.5 block text-xs font-medium text-glow-300">
                  {modelMsg}
                </span>
              )}
            </Field>

            <div className="mt-4 rounded-2xl border border-night-700/50 p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-mist-100">Sync key across devices</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-mist-600">
                    Stores your OpenRouter key + model under your signed-in account.
                  </p>
                </div>
                <Switch
                  checked={sync}
                  onChange={(next) => void toggleSync(next)}
                  label="Sync AI chat settings across devices"
                />
              </div>
            </div>
            {(syncError || syncActionError) && (
              <p className="mt-2 text-xs text-rosesoft-300">
                {syncActionError || `Could not load synced chat settings: ${syncError}`}
              </p>
            )}
          </Card>

          {/* Profile */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">Profile</h3>
            <p className="mb-3 text-xs leading-relaxed text-mist-600">
              This is the name shown on your dashboard.
            </p>
            <Field label="Dashboard name">
              <input
                type="text"
                required
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="Your name"
                enterKeyHint="done"
                className={nicknameSaving ? 'opacity-50' : ''}
              />
            </Field>
            {profileMsg && (
              <p
                role="status"
                className={`mb-2 text-sm ${
                  profileMsg === 'Name saved.' ? 'text-glow-300' : 'text-rosesoft-300'
                }`}
              >
                {profileMsg}
              </p>
            )}
            <PrimaryButton
              onClick={saveNickname}
              disabled={nicknameSaving || !nickname.trim()}
            >
              {nicknameSaving ? 'Saving...' : 'Save name'}
            </PrimaryButton>
          </Card>
        </div>

        <div className="space-y-5">
          {/* Trusted Relatives & Friends */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">
              Trusted relatives &amp; friends
            </h3>
            <p className="mb-3 text-xs leading-relaxed text-mist-500">
              Add family or friends to your Trusted Circle so you can call, WhatsApp, SMS, Share, or Email them in 1 tap from &ldquo;Reach someone&rdquo;.
            </p>

            {/* Saved contacts list */}
            {trustedList.length === 0 ? (
              <p className="mb-4 rounded-2xl border border-dashed border-night-700/80 px-3 py-3 text-xs text-mist-500">
                No trusted people added yet. Use the form below to add someone (for example, Mom, brother, or a close friend).
              </p>
            ) : (
              <div className="mb-4 space-y-2.5">
                {trustedList.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-2xl border border-night-700/80 bg-night-950/50 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-mist-100">
                          {c.name}
                          {c.relation && (
                            <span className="ml-2 rounded-full border border-night-700 px-2 py-0.5 text-[11px] font-normal text-mist-500">
                              {c.relation}
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 break-all text-xs text-mist-500">
                          {[c.phone, c.email].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEditContact(c)}
                          aria-label={`Edit trusted contact ${c.name}`}
                          className="min-h-9 rounded-lg px-2 text-xs font-medium text-glow-300 hover:bg-glow-500/10"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeTrustedContact(c.id)}
                          aria-label={`Remove trusted contact ${c.name}`}
                          className="min-h-9 rounded-lg px-2 text-xs font-medium text-rosesoft-300 hover:bg-rosesoft-300/10"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                    {c.message && (
                      <p className="mt-2 rounded-xl border border-night-700/70 bg-night-900/60 px-2.5 py-2 text-xs leading-relaxed text-mist-300">
                        <span className="font-semibold text-mist-500">Personal message: </span>
                        {c.message}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Add / Edit Contact Form */}
            <div className="rounded-2xl border border-night-700/80 bg-night-950/35 p-3.5">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-glow-300">
                  {editingContactId ? 'Edit trusted person' : 'Add a trusted person'}
                </p>
                {editingContactId && (
                  <button
                    type="button"
                    onClick={resetContactForm}
                    className="text-xs text-mist-500 underline hover:text-mist-200"
                  >
                    Cancel edit
                  </button>
                )}
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-xs text-mist-500">Name *</span>
                  <input
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="e.g. Mom, Ali"
                    aria-label="Trusted contact name"
                    enterKeyHint="next"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-mist-500">Relation (optional)</span>
                  <input
                    value={contactRelation}
                    onChange={(e) => setContactRelation(e.target.value)}
                    placeholder="e.g. Mother, Friend"
                    aria-label="Trusted contact relation"
                    enterKeyHint="next"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-mist-500">Phone / WhatsApp</span>
                  <input
                    type="tel"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="e.g. +8801..."
                    aria-label="Trusted contact phone"
                    inputMode="tel"
                    enterKeyHint="next"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-mist-500">Email (optional)</span>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="name@example.com"
                    aria-label="Trusted contact email"
                    inputMode="email"
                    enterKeyHint="done"
                  />
                </label>
              </div>

              <div className="mt-2.5">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="contact-custom-msg" className="text-xs text-mist-500">
                    Message for this person (optional)
                  </label>
                  {contactMessage.trim() && (
                    <button
                      type="button"
                      onClick={() => setContactMessage('')}
                      className="text-[11px] text-rosesoft-300 underline"
                    >
                      Clear message
                    </button>
                  )}
                </div>
                <div className="mb-1.5 flex flex-wrap gap-1.5">
                  {DEFAULT_SUPPORT_MESSAGES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setContactMessage(tpl.text)}
                      className="rounded-full border border-night-700 px-2.5 py-0.5 text-[11px] text-mist-400 hover:border-glow-400/50 hover:text-mist-100"
                    >
                      + {tpl.label}
                    </button>
                  ))}
                </div>
                <textarea
                  id="contact-custom-msg"
                  rows={2}
                  maxLength={500}
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  placeholder="Optional personal note sent when you reach this person (e.g. Mom, I'm having a panic wave right now, please call me)."
                  aria-label="Personal message for this trusted person"
                />
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <PrimaryButton
                  onClick={() => void saveContactForm()}
                  disabled={contactBusy}
                >
                  {contactBusy
                    ? 'Saving…'
                    : editingContactId
                      ? 'Save contact changes'
                      : 'Add trusted contact'}
                </PrimaryButton>
                {editingContactId && (
                  <GhostButton onClick={resetContactForm}>Cancel</GhostButton>
                )}
              </div>
            </div>

            {contactsStatus && (
              <p role="status" className="mt-2 text-sm text-glow-300">
                {contactsStatus}
              </p>
            )}
            {contactsError && (
              <p role="alert" className="mt-2 text-sm text-rosesoft-300">
                {contactsError}
              </p>
            )}

            {/* Reusable messages for trusted circle */}
            <div className="mt-4 border-t border-night-700/70 pt-4">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-mist-500">
                Saved messages for trusted person
              </p>
              <p className="mb-3 text-xs leading-relaxed text-mist-500">
                Add or remove custom one-tap messages used in &ldquo;Reach someone&rdquo;. Built-in starters are always available too.
              </p>

              {customMessages.length > 0 && (
                <div className="mb-3 space-y-2">
                  {customMessages.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-2 rounded-2xl border border-night-700/80 bg-night-950/45 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-glow-300">{item.label}</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-mist-300">{item.text}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void removeCustomSupportMessage(item.id)}
                        aria-label={`Remove saved message ${item.label}`}
                        className="min-h-9 shrink-0 rounded-lg px-2 text-xs text-rosesoft-300 hover:bg-rosesoft-300/10"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-2xl border border-night-700/70 bg-night-950/30 p-3">
                <div className="grid gap-2">
                  <input
                    value={msgLabel}
                    onChange={(e) => setMsgLabel(e.target.value)}
                    placeholder="Short label (e.g. Need a calm call)"
                    aria-label="Custom message label"
                    enterKeyHint="done"
                  />
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    placeholder="Write a message you want ready in 1 tap when reaching out…"
                    aria-label="Custom message text"
                  />
                </div>
                <PrimaryButton
                  onClick={() => void addCustomSupportMessage()}
                  disabled={msgBusy}
                  className="mt-2.5"
                >
                  {msgBusy ? 'Saving…' : 'Add message template'}
                </PrimaryButton>
                {msgFeedback && (
                  <p role="status" className="mt-2 text-xs text-glow-300">
                    {msgFeedback}
                  </p>
                )}
                {msgError && (
                  <p role="alert" className="mt-2 text-xs text-rosesoft-300">
                    {msgError}
                  </p>
                )}
              </div>
            </div>
          </Card>

          {/* Safety plan */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">Safety plan</h3>
            <p className="mb-4 text-xs leading-relaxed text-mist-500">
              Write this when calm. Add clear coping steps and emergency notes — each item is shown in full and can be edited or removed anytime.
            </p>
            {planEditingPaused && (
              <div className="mb-4 rounded-2xl border border-rosesoft-300/30 p-3">
                <p role="status" className="text-sm leading-relaxed text-rosesoft-300">
                  {planLoadFailed
                    ? 'Your saved safety plan could not be loaded, so editing is paused to avoid overwriting it.'
                    : 'Loading your saved safety plan… editing is paused until it arrives.'}
                </p>
                {planLoadFailed && uid && (
                  <GhostButton
                    onClick={() => void loadSafetyPlan(uid)}
                    className="mt-2"
                  >
                    Try loading again
                  </GhostButton>
                )}
              </div>
            )}

            {/* 1. Coping steps list (Add / Edit / Remove) */}
            <div className="mb-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-mist-500">
                My coping steps ({stepItems.length})
              </p>

              {stepItems.length === 0 ? (
                <p className="mb-3 rounded-2xl border border-dashed border-night-700/80 px-3 py-3 text-xs text-mist-500">
                  No coping steps saved yet. Add your first step below or tap a quick suggestion.
                </p>
              ) : (
                <ol className="mb-3 space-y-2">
                  {stepItems.map((step, idx) => (
                    <li
                      key={`${idx}-${step.slice(0, 24)}`}
                      className="rounded-2xl border border-night-700/80 bg-night-950/50 p-3"
                    >
                      {editingStepIdx === idx ? (
                        <div className="space-y-2">
                          <textarea
                            rows={3}
                            value={editingStepText}
                            onChange={(e) => setEditingStepText(e.target.value)}
                            disabled={planEditingPaused}
                            aria-label={`Edit coping step ${idx + 1}`}
                          />
                          <div className="flex flex-wrap gap-2">
                            <PrimaryButton onClick={() => void saveEditedStep()} disabled={planEditingPaused}>
                              Save step
                            </PrimaryButton>
                            <GhostButton
                              onClick={() => {
                                setEditingStepIdx(null);
                                setEditingStepText('');
                              }}
                            >
                              Cancel
                            </GhostButton>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-3">
                          <p className="min-w-0 text-sm leading-relaxed text-mist-100">
                            <span className="mr-1.5 font-semibold text-glow-300">{idx + 1}.</span>
                            {step}
                          </p>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStepIdx(idx);
                                setEditingStepText(step);
                              }}
                              disabled={planEditingPaused}
                            aria-label={`Edit coping step ${idx + 1}`}
                              className="min-h-9 rounded-lg px-2 text-xs font-medium text-glow-300 hover:bg-glow-500/10"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void removePlanStep(idx)}
                              disabled={planEditingPaused}
                              aria-label={`Remove coping step ${idx + 1}`}
                              className="min-h-9 rounded-lg px-2 text-xs font-medium text-rosesoft-300 hover:bg-rosesoft-300/10"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}

              {/* Add coping step form */}
              <div className="rounded-2xl border border-night-700/70 bg-night-950/35 p-3">
                <label
                  htmlFor="new-safety-step"
                  className="mb-1.5 block text-xs font-medium text-mist-400"
                >
                  Add a coping step
                </label>
                <textarea
                  id="new-safety-step"
                  disabled={planEditingPaused}
                  rows={2}
                  value={newStepText}
                  onChange={(e) => setNewStepText(e.target.value)}
                  placeholder="e.g. Breathe in 4s, out 6s; sit somewhere cool and quiet."
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  <PrimaryButton onClick={() => void addPlanStep()} disabled={planBusy || planEditingPaused}>
                    {planBusy ? 'Saving…' : 'Add step'}
                  </PrimaryButton>
                </div>

                {SUGGESTED_COPING_STEPS.some(
                  (suggestion) =>
                    !stepItems.some(
                      (existing) => existing.toLowerCase() === suggestion.toLowerCase(),
                    ),
                ) && (
                  <div className="mt-3">
                    <p className="mb-1.5 text-[11px] text-mist-500">Quick suggestions:</p>
                    <div className="flex flex-wrap gap-1.5">
                      {SUGGESTED_COPING_STEPS.filter(
                        (suggestion) =>
                          !stepItems.some(
                            (existing) => existing.toLowerCase() === suggestion.toLowerCase(),
                          ),
                      ).map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          disabled={planEditingPaused}
                        onClick={() => void addPlanStep(suggestion)}
                          className="rounded-full border border-night-700 px-2.5 py-1 text-left text-[11px] text-mist-400 hover:border-glow-400/50 hover:text-mist-100"
                        >
                          + {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 2. Trusted circle summary (no duplicate phone box!) + optional backup notes */}
            <div className="mb-4 rounded-2xl border border-night-700/70 bg-night-950/35 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-mist-500">
                  Trusted people on your plan
                </p>
                {!showBackupNotes && (
                  <button
                    type="button"
                    disabled={planEditingPaused}
                    onClick={() => setShowBackupNotes(true)}
                    className="text-xs text-glow-300 underline"
                  >
                    + Add extra backup contact note
                  </button>
                )}
              </div>
              {trustedList.length > 0 ? (
                <p className="mt-1.5 text-xs leading-relaxed text-mist-300">
                  Linked from &ldquo;Trusted relatives &amp; friends&rdquo; above:{' '}
                  <span className="font-medium text-mist-100">
                    {trustedList
                      .map((c) => `${c.name}${c.relation ? ` (${c.relation})` : ''}`)
                      .join(', ')}
                  </span>
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-mist-500">
                  Add people in &ldquo;Trusted relatives &amp; friends&rdquo; above so they appear for 1-tap calls &amp; messages.
                </p>
              )}

              {showBackupNotes && (
                <div className="mt-3 border-t border-night-700/60 pt-2.5">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label htmlFor="safety-backup-contacts" className="text-xs text-mist-400">
                      Extra backup contact notes (for Print / Copy)
                    </label>
                    {(contacts.trim() || showBackupNotes) && (
                      <button
                        type="button"
                        disabled={planEditingPaused}
                      onClick={() => void clearBackupNotes()}
                        className="text-xs text-rosesoft-300 underline"
                      >
                        Remove notes
                      </button>
                    )}
                  </div>
                  <textarea
                    id="safety-backup-contacts"
                    disabled={planEditingPaused}
                    rows={2}
                    value={contacts}
                    onChange={(e) => setContacts(e.target.value)}
                    placeholder="Optional offline backup numbers or doctor name for printing."
                  />
                </div>
              )}
            </div>

            {/* 3. Emergency notes list (Add / Remove) */}
            <div className="mb-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-mist-500">
                Emergency &amp; doctor notes ({emergencyItems.length})
              </p>

              {emergencyItems.length > 0 && (
                <ul className="mb-2.5 space-y-2">
                  {emergencyItems.map((note, idx) => (
                    <li
                      key={`${idx}-${note.slice(0, 24)}`}
                      className="rounded-2xl border border-night-700/80 bg-night-950/50 px-3 py-2.5"
                    >
                      {editingEmergencyIdx === idx ? (
                        <div className="space-y-2">
                          <input
                            value={editingEmergencyText}
                            onChange={(e) => setEditingEmergencyText(e.target.value)}
                            enterKeyHint="done"
                            disabled={planEditingPaused}
                            aria-label={`Edit emergency note ${idx + 1}`}
                          />
                          <div className="flex flex-wrap gap-2">
                            <PrimaryButton onClick={() => void saveEditedEmergencyItem()} disabled={planEditingPaused}>
                              Save note
                            </PrimaryButton>
                            <GhostButton
                              onClick={() => {
                                setEditingEmergencyIdx(null);
                                setEditingEmergencyText('');
                              }}
                            >
                              Cancel
                            </GhostButton>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <p className="min-w-0 text-sm text-mist-100">{note}</p>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingEmergencyIdx(idx);
                                setEditingEmergencyText(note);
                              }}
                              disabled={planEditingPaused}
                            aria-label={`Edit emergency note ${idx + 1}`}
                              className="min-h-9 rounded-lg px-2 text-xs font-medium text-glow-300 hover:bg-glow-500/10"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeEmergencyItem(idx)}
                              disabled={planEditingPaused}
                              aria-label={`Remove emergency note ${idx + 1}`}
                              className="min-h-9 rounded-lg px-2 text-xs font-medium text-rosesoft-300 hover:bg-rosesoft-300/10"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  value={newEmergencyText}
                  onChange={(e) => setNewEmergencyText(e.target.value)}
                  placeholder="e.g. National emergency: 999 or nearest hospital"
                  disabled={planEditingPaused}
                  aria-label="Add emergency note"
                  enterKeyHint="done"
                />
                <GhostButton
                  disabled={planEditingPaused}
                  onClick={() => void addEmergencyItem()}
                  className="sm:w-auto sm:shrink-0"
                >
                  Add note
                </GhostButton>
              </div>
            </div>

            {showBackupNotes && (
              <PrimaryButton onClick={() => void savePlan()} disabled={planBusy || planEditingPaused} className="mb-2">
                {planBusy ? 'Saving…' : 'Save safety plan'}
              </PrimaryButton>
            )}

            <div className="grid grid-cols-2 gap-2">
              <GhostButton onClick={printPlan} disabled={planEditingPaused}>Print</GhostButton>
              <GhostButton onClick={() => void copyPlan()} disabled={planEditingPaused}>Copy as text</GhostButton>
            </div>

            {!isSafetyPlanEmpty(currentPlan()) && (
              <div className="mt-2">
                {!confirmClearPlan ? (
                  <GhostButton danger disabled={planEditingPaused} onClick={() => setConfirmClearPlan(true)}>
                    Remove entire safety plan
                  </GhostButton>
                ) : (
                  <div className="rounded-2xl border border-rosesoft-300/30 p-3">
                    <p className="mb-2 text-xs text-rosesoft-300">
                      Clear all coping steps and notes from your safety plan?
                    </p>
                    <div className="flex gap-2">
                      <GhostButton onClick={() => setConfirmClearPlan(false)}>
                        Cancel
                      </GhostButton>
                      <GhostButton danger disabled={planEditingPaused} onClick={() => void clearEntirePlan()}>
                        Yes, clear safety plan
                      </GhostButton>
                    </div>
                  </div>
                )}
              </div>
            )}

            <p className="mt-2 text-xs leading-relaxed text-mist-600">
              Print and copy include your coping steps, backup contact notes, and emergency notes on this device. Your private trusted circle contacts are managed above.
            </p>
            {planError && (
              <p role="alert" className="mt-2 text-sm text-rosesoft-300">
                {planError}
              </p>
            )}
            {planMsg && (
              <p role="status" className="mt-2 text-sm text-glow-300">
                {planMsg}
              </p>
            )}
          </Card>

          {/* Data controls */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">Your data</h3>
            <p className="mb-3 text-xs leading-relaxed text-mist-600">
              Everything is stored under your account only. Export a copy anytime; deletion is permanent.
            </p>
            <div className="space-y-2">
              <GhostButton onClick={doExport} disabled={exportBusy}>
                {exportBusy ? 'Preparing export…' : 'Export all data (JSON)'}
              </GhostButton>
              <GhostButton onClick={doExportCsv} disabled={exportBusy}>
                Export episodes & mood logs (CSV)
              </GhostButton>
              <label className="block text-sm text-mist-300">
                Restore from a JSON backup
                <input
                  type="file"
                  accept="application/json,.json"
                  className="mt-1.5 block w-full text-sm"
                  onChange={(e) => void onImportFile(e.target.files?.[0])}
                />
              </label>
              {importPreview && (
                <div className="rounded-2xl border border-glow-400/30 p-3.5">
                  <p className="mb-2 text-sm leading-relaxed text-mist-100">
                    Backup contains:{' '}
                    {[
                      ...Object.entries(importPreview.counts).map(
                        ([k, v]) => `${k}: ${v}`,
                      ),
                      ...(importPreview.localStores.length > 0
                        ? [`on-device data (${importPreview.localStores.join(', ')})`]
                        : []),
                    ].join(', ') || 'nothing'}
                    . Restoring merges into your account and will not
                    duplicate records. Anything you deleted after this
                    backup was made stays deleted, unless you explicitly
                    choose to bring it back afterwards.
                  </p>
                  <div className="flex gap-2">
                    <GhostButton onClick={() => setImportPreview(null)}>Cancel</GhostButton>
                    <PrimaryButton onClick={() => void doImport()} disabled={exportBusy}>
                      {exportBusy ? 'Restoring…' : 'Restore backup'}
                    </PrimaryButton>
                  </div>
                </div>
              )}
              {importMsg && <p role="status" className="text-sm text-glow-300">{importMsg}</p>}
              {pendingResurrect && (
                <div className="rounded-2xl border border-rosesoft-300/30 p-3.5">
                  <p className="mb-2 text-sm leading-relaxed text-mist-100">
                    {pendingResurrect.skippedDeleted} deleted item
                    {pendingResurrect.skippedDeleted === 1 ? ' was' : 's were'}{' '}
                    left out. Restoring {pendingResurrect.skippedDeleted === 1 ? 'it' : 'them'}{' '}
                    will bring back data you deleted after this backup.
                    Only do this if that is what you want.
                  </p>
                  <div className="flex gap-2">
                    <GhostButton
                      onClick={() => setPendingResurrect(null)}
                      disabled={exportBusy}
                    >
                      Keep them deleted
                    </GhostButton>
                    <PrimaryButton
                      onClick={() => void restoreDeletedAnyway()}
                      disabled={exportBusy}
                    >
                      {exportBusy ? 'Restoring…' : 'Restore deleted items anyway'}
                    </PrimaryButton>
                  </div>
                </div>
              )}
              {exportError && (
                <p role="alert" className="text-sm text-rosesoft-300">
                  {exportError}
                </p>
              )}
              {exportMsg && (
                <p role="status" className="text-sm text-glow-300">
                  {exportMsg}
                </p>
              )}
              {!confirmWipe ? (
                <GhostButton danger onClick={() => setConfirmWipe(true)}>
                  Delete all my data…
                </GhostButton>
              ) : (
                <div className="rounded-2xl border border-rosesoft-300/30 p-3.5">
                  <p className="mb-3 text-sm leading-relaxed text-rosesoft-300">
                    This permanently deletes every journal entry, episode, note and message. This cannot be undone.
                  </p>
                  <p className="mb-1.5 text-xs text-mist-500">
                    Type <span className="font-semibold text-mist-100">DELETE</span> to confirm.
                  </p>
                  <input
                    type="text"
                    value={wipeWord}
                    onChange={(event) => setWipeWord(event.target.value)}
                    placeholder="DELETE"
                    enterKeyHint="done"
                    autoComplete="off"
                    spellCheck={false}
                    className="mb-3 w-full"
                  />
                  <div className="flex gap-2">
                    <GhostButton
                      disabled={wipeBusy}
                      onClick={() => {
                        setConfirmWipe(false);
                        setWipeWord('');
                        setWipeError('');
                      }}
                    >
                      Cancel
                    </GhostButton>
                    <button
                      onClick={doWipe}
                      disabled={wipeWord !== 'DELETE' || wipeBusy}
                      className="w-full rounded-2xl bg-rosesoft-300/80 px-4 py-2.5 text-sm font-semibold text-on-accent hover:bg-rosesoft-300 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {wipeBusy ? 'Deleting…' : 'Yes, delete everything'}
                    </button>
                  </div>
                  {wipeError && (
                    <p role="alert" className="mt-3 text-sm text-rosesoft-300">
                      {wipeError}
                    </p>
                  )}
                </div>
              )}
            </div>
          </Card>

          {/* Disclaimer + Account */}
          <Card>
            <h3 className="mb-2 font-display text-lg text-mist-50">Important</h3>
            <p className="text-sm leading-relaxed text-mist-300">
              This app is a personal support tool. It is not medical advice, not a diagnosis, and not a replacement for professional treatment. If you notice new or severe physical symptoms, seek urgent medical evaluation rather than assuming they are anxiety.
            </p>
          </Card>

          <Card>
            <p className="mb-1 text-sm text-mist-500">Signed in as</p>
            <p className="mb-4 text-sm font-medium text-mist-100">{user?.email}</p>
            <GhostButton onClick={() => logOut()}>Sign out</GhostButton>
            <div className="mt-5 rounded-2xl border border-rosesoft-300/30 p-3.5">
              <h4 className="mb-1 text-sm font-semibold text-rosesoft-300">Delete my account</h4>
              <p className="mb-3 text-xs leading-relaxed text-mist-500">
                First we verify it is you — your password, or a sign-in
                prompt for Google/GitHub. Only after that succeeds are
                your stored data and then the account itself deleted.
                If verification fails, nothing is deleted. This cannot
                be undone.
              </p>
              <input
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="Your password (email sign-in only)"
                autoComplete="current-password"
                aria-label="Your password"
                enterKeyHint="done"
                className="mb-2 w-full"
              />
              <input
                type="text"
                value={deleteWord}
                onChange={(e) => setDeleteWord(e.target.value)}
                placeholder="Type DELETE to confirm"
                autoComplete="off"
                spellCheck={false}
                aria-label="Type DELETE to confirm account deletion"
                enterKeyHint="done"
                className="mb-3 w-full"
              />
              <button
                type="button"
                onClick={() => void doDeleteAccount()}
                disabled={deleteWord !== 'DELETE' || deleteBusy}
                className="w-full rounded-2xl bg-rosesoft-300/80 px-4 py-2.5 text-sm font-semibold text-on-accent disabled:cursor-not-allowed disabled:opacity-40"
              >
                {deleteBusy ? 'Deleting…' : 'Delete my account permanently'}
              </button>
              {deleteError && <p role="alert" className="mt-3 text-sm text-rosesoft-300">{deleteError}</p>}
            </div>
          </Card>
        </div>
      </div>

      <SafetyNote />
    </Screen>
  );
}
