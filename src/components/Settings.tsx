/**
 * Settings: Appearance, AI chat provider & key/presets, Safety plan,
 * Trusted relatives/friends contacts, data export, delete-all, and sign out.
 */
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useAppearance } from '../context/AppearanceContext';
import {
  exportUserData,
  getUserDoc,
  setUserDoc,
  wipeUserData,
} from '../lib/db';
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
} from './ui';

const KEY_STORAGE = 'psw_openrouter_key';
const MODEL_STORAGE = 'psw_openrouter_model';
const emergencyContactsStorageKey = (uid: string | null) =>
  `psw_emergency_contacts_${uid ?? 'guest'}`;

export default function Settings() {
  const { user, logOut, updateNickname } = useAuth();
  const { theme, fontSize, setTheme, setFontSize } = useAppearance();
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

  const [exportMsg, setExportMsg] = useState('');
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState('');
  const [wipeBusy, setWipeBusy] = useState(false);
  const [wipeError, setWipeError] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [wipeWord, setWipeWord] = useState('');
  const [reminder, setReminder] = useState<CheckInReminderSettings>(() =>
    readCheckInReminder(),
  );
  const [reminderMsg, setReminderMsg] = useState('');

  useEffect(() => {
    setKeySaved(getStoredKey().length > 0);
    setModel(getStoredModel());
    setNickname(user?.displayName ?? '');
    let active = true;
    void loadTrustedContacts(uid).then((list) => {
      if (active) setTrustedList(list);
    });
    void loadCustomSupportMessages(uid).then((list) => {
      if (active) setCustomMessages(list);
    });
    const onContactsChanged = () => {
      void loadTrustedContacts(uid).then((list) => {
        if (active) setTrustedList(list);
      });
    };
    window.addEventListener('psw-contacts-changed', onContactsChanged);
    if (uid) {
      getUserDoc<PlanDoc>(uid, 'plans', 'safety-plan').then((p) => {
        if (!active || !p) return;
        try {
          const parsed = JSON.parse(p.body) as {
            steps?: string;
            contacts?: string;
            emergency?: string;
          };
          setSteps(parsed.steps ?? '');
          setContacts(parsed.contacts ?? '');
          setEmergency(parsed.emergency ?? '');
          if (parsed.contacts?.trim()) setShowBackupNotes(true);
        } catch {
          /* ignore malformed plan */
        }
      }).catch(() => {
        if (active) {
          setPlanError(
            'Your saved safety plan could not be loaded. Check your connection and reopen Settings.',
          );
        }
      });
    }
    return () => {
      active = false;
      window.removeEventListener('psw-contacts-changed', onContactsChanged);
    };
  }, [uid, user?.displayName]);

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
    setContactBusy(true);
    try {
      await saveTrustedContacts(uid, next);
      setTrustedList(next);
      resetContactForm();
      setContactsStatus(
        isEditing ? 'Contact updated and synced.' : 'Contact added and synced.',
      );
      window.setTimeout(() => setContactsStatus(''), 3000);
    } catch {
      setContactsError('Could not save contact right now. Please try again.');
    } finally {
      setContactBusy(false);
    }
  };

  const removeTrustedContact = async (id: string) => {
    setContactsError('');
    setContactsStatus('');
    try {
      const next = trustedList.filter((c) => c.id !== id);
      await saveTrustedContacts(uid, next);
      setTrustedList(next);
      if (editingContactId === id) resetContactForm();
      setContactsStatus('Contact removed.');
      window.setTimeout(() => setContactsStatus(''), 3000);
    } catch {
      setContactsError('Could not remove contact right now.');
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
    setMsgBusy(true);
    try {
      const next = [...customMessages, created];
      await saveCustomSupportMessages(uid, next);
      setCustomMessages(next);
      setMsgLabel('');
      setMsgText('');
      setMsgFeedback('Message saved for trusted person outreach.');
      window.setTimeout(() => setMsgFeedback(''), 3000);
    } catch {
      setMsgError('Could not save message right now. Please try again.');
    } finally {
      setMsgBusy(false);
    }
  };

  const removeCustomSupportMessage = async (id: string) => {
    setMsgError('');
    setMsgFeedback('');
    try {
      const next = customMessages.filter((item) => item.id !== id);
      await saveCustomSupportMessages(uid, next);
      setCustomMessages(next);
      setMsgFeedback('Saved message removed.');
      window.setTimeout(() => setMsgFeedback(''), 3000);
    } catch {
      setMsgError('Could not remove message right now.');
    }
  };

  const persistPlan = async (
    nextPlan: SafetyPlanFields,
    successText: string,
  ) => {
    setSteps(nextPlan.steps);
    setContacts(nextPlan.contacts);
    setEmergency(nextPlan.emergency);
    setPlanError('');
    setPlanMsg('');
    if (!uid) {
      setPlanMsg(successText);
      window.setTimeout(() => setPlanMsg(''), 3000);
      return;
    }
    setPlanBusy(true);
    try {
      await setUserDoc(uid, 'plans', 'safety-plan', {
        title: 'Safety plan',
        body: JSON.stringify(nextPlan),
        updatedAt: Date.now(),
      });
      setPlanMsg(successText);
      window.setTimeout(() => setPlanMsg(''), 3000);
    } catch {
      setPlanError(
        'Your safety plan could not be saved. Your changes are still visible — please try again.',
      );
    } finally {
      setPlanBusy(false);
    }
  };

  const stepItems = parsePlanSteps(steps);
  const emergencyItems = parsePlanLines(emergency);

  const addPlanStep = async (rawText = newStepText) => {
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
    const remaining = stepItems.filter((_, idx) => idx !== index);
    if (editingStepIdx === index) {
      setEditingStepIdx(null);
      setEditingStepText('');
    }
    await persistPlan({ steps: formatPlanSteps(remaining), contacts, emergency }, 'Coping step removed.');
  };

  const addEmergencyItem = async () => {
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
    setShowBackupNotes(false);
    await persistPlan({ steps, contacts: '', emergency }, 'Backup contact notes cleared.');
  };

  const clearEntirePlan = async () => {
    setConfirmClearPlan(false);
    setEditingStepIdx(null);
    setEditingEmergencyIdx(null);
    setNewStepText('');
    setNewEmergencyText('');
    setShowBackupNotes(false);
    await persistPlan({ steps: '', contacts: '', emergency: '' }, 'Safety plan cleared.');
  };

  const savePlan = async () => {
    if (!uid || planBusy) return;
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

  const doWipe = async () => {
    if (!uid || wipeBusy) return;
    setWipeBusy(true);
    setWipeError('');
    try {
      await wipeUserData(uid);
      await clearSyncedSettings(uid);
    } catch {
      setWipeError(
        'Delete did not finish, so some data may still remain. Please check your connection and try again.',
      );
      setWipeBusy(false);
      return;
    }
    setConfirmWipe(false);
    setWipeWord('');
    localStorage.removeItem(KEY_STORAGE);
    localStorage.removeItem(MODEL_STORAGE);
    localStorage.removeItem('psw_chat_provider');
    localStorage.removeItem('psw_keyless_model');
    localStorage.removeItem(emergencyContactsStorageKey(uid));
    localStorage.removeItem(`psw_trusted_contacts_${uid}`);
    localStorage.removeItem(`psw_trusted_contacts_enc_${uid}`);
    localStorage.removeItem(`psw_support_messages_enc_${uid}`);
    localStorage.removeItem(REMINDER_STORAGE_KEY);
    window.dispatchEvent(new Event(REMINDER_CHANGED_EVENT));
    setReminder({ ...DEFAULT_REMINDER });
    setTrustedList([]);
    setCustomMessages([]);
    setSteps('');
    setContacts('');
    setEmergency('');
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

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <div className="space-y-4">
          {/* Appearance */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">
              Appearance &amp; reading
            </h3>
            <p className="mb-4 text-sm leading-relaxed text-mist-500">
              These preferences apply throughout the app and stay saved on this device.
            </p>
            <fieldset className="mb-4">
              <legend className="mb-1.5 text-sm font-medium text-mist-300">Theme</legend>
              <div className="flex flex-col gap-2">
                {(['day', 'night', 'read'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTheme(t)}
                    aria-pressed={theme === t}
                    className={`flex items-center gap-3 rounded-xl p-3 text-left transition-all ${
                      theme === t
                        ? 'border-2 border-glow-300 bg-gradient-to-r from-glow-400/20 to-glow-500/5 shadow-[0_0_0_2px_rgba(151,190,144,0.08)]'
                        : 'border border-white/10 bg-night-950/60 hover:border-glow-400/30 hover:bg-night-900/80'
                    }`}
                  >
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl border ${
                        t === 'day'
                          ? 'border-amber-200 bg-amber-100 text-amber-700'
                          : t === 'read'
                            ? 'border-orange-200 bg-orange-100 text-orange-800'
                            : 'border-slate-600 bg-slate-800 text-slate-100'
                      }`}
                    >
                      <span aria-hidden="true">
                        {t === 'day' ? '☀' : t === 'night' ? '☾' : '▤'}
                      </span>
                    </span>
                    <span className="flex-1 text-sm font-medium text-mist-100">
                      {t === 'day'
                        ? 'Day — light and fresh'
                        : t === 'night'
                          ? 'Night — low-light colors'
                          : 'Read — warm paper tones'}
                    </span>
                    {theme === t && <IconCheck className="h-4 w-4 text-glow-300" />}
                  </button>
                ))}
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
                        : 'border border-white/10 bg-night-950/60 hover:border-glow-400/30 hover:bg-night-900/80'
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
              <button
                type="button"
                role="switch"
                aria-checked={reminder.enabled}
                aria-label="Daily check-in reminder"
                onClick={() => void toggleReminder(!reminder.enabled)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors ${
                  reminder.enabled ? 'border-glow-400 bg-glow-400' : 'border-white/10 bg-night-700'
                }`}
              >
                <span
                  className={`absolute top-0.5 h-6 w-6 rounded-full bg-night-950 transition-transform ${
                    reminder.enabled ? 'translate-x-6' : 'translate-x-0.5'
                  }`}
                />
              </button>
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
                      : 'border-white/10 hover:bg-white/5'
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
                />
                <button
                  onClick={saveKey}
                  disabled={!key.trim()}
                  className="shrink-0 rounded-2xl bg-glow-400 px-4 font-semibold text-night-950 hover:bg-glow-300 disabled:opacity-50"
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
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => void saveModel()}
                  className="shrink-0 rounded-2xl border border-white/10 px-4 text-sm text-mist-300 hover:bg-white/5"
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

            <div className="mt-4 rounded-2xl border border-white/5 p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-mist-100">Sync key across devices</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-mist-600">
                    Stores your OpenRouter key + model under your signed-in account.
                  </p>
                </div>
                <button
                  onClick={() => toggleSync(!sync)}
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors ${
                    sync ? 'border-glow-400 bg-glow-400' : 'border-white/10 bg-night-700'
                  }`}
                  aria-pressed={sync}
                  aria-label="Sync AI chat settings across devices"
                >
                  <span
                    className={`absolute top-0.5 h-6 w-6 rounded-full bg-night-950 transition-transform ${
                      sync ? 'translate-x-6' : 'translate-x-0.5'
                    }`}
                  />
                </button>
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

        <div className="space-y-4">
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
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-mist-500">Relation (optional)</span>
                  <input
                    value={contactRelation}
                    onChange={(e) => setContactRelation(e.target.value)}
                    placeholder="e.g. Mother, Friend"
                    aria-label="Trusted contact relation"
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
                            aria-label={`Edit coping step ${idx + 1}`}
                          />
                          <div className="flex flex-wrap gap-2">
                            <PrimaryButton onClick={() => void saveEditedStep()}>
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
                              aria-label={`Edit coping step ${idx + 1}`}
                              className="min-h-9 rounded-lg px-2 text-xs font-medium text-glow-300 hover:bg-glow-500/10"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void removePlanStep(idx)}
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
                  rows={2}
                  value={newStepText}
                  onChange={(e) => setNewStepText(e.target.value)}
                  placeholder="e.g. Breathe in 4s, out 6s; sit somewhere cool and quiet."
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  <PrimaryButton onClick={() => void addPlanStep()} disabled={planBusy}>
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
                        onClick={() => void clearBackupNotes()}
                        className="text-xs text-rosesoft-300 underline"
                      >
                        Remove notes
                      </button>
                    )}
                  </div>
                  <textarea
                    id="safety-backup-contacts"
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
                            aria-label={`Edit emergency note ${idx + 1}`}
                          />
                          <div className="flex flex-wrap gap-2">
                            <PrimaryButton onClick={() => void saveEditedEmergencyItem()}>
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
                              aria-label={`Edit emergency note ${idx + 1}`}
                              className="min-h-9 rounded-lg px-2 text-xs font-medium text-glow-300 hover:bg-glow-500/10"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeEmergencyItem(idx)}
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
                  aria-label="Add emergency note"
                />
                <GhostButton
                  onClick={() => void addEmergencyItem()}
                  className="sm:w-auto sm:shrink-0"
                >
                  Add note
                </GhostButton>
              </div>
            </div>

            {showBackupNotes && (
              <PrimaryButton onClick={() => void savePlan()} disabled={planBusy} className="mb-2">
                {planBusy ? 'Saving…' : 'Save safety plan'}
              </PrimaryButton>
            )}

            <div className="grid grid-cols-2 gap-2">
              <GhostButton onClick={printPlan}>Print</GhostButton>
              <GhostButton onClick={() => void copyPlan()}>Copy as text</GhostButton>
            </div>

            {!isSafetyPlanEmpty(currentPlan()) && (
              <div className="mt-2">
                {!confirmClearPlan ? (
                  <GhostButton danger onClick={() => setConfirmClearPlan(true)}>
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
                      <GhostButton danger onClick={() => void clearEntirePlan()}>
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
                      className="w-full rounded-2xl bg-rosesoft-300/80 px-4 py-2.5 text-sm font-semibold text-night-950 hover:bg-rosesoft-300 disabled:cursor-not-allowed disabled:opacity-40"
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
          </Card>
        </div>
      </div>

      <SafetyNote />
    </Screen>
  );
}
