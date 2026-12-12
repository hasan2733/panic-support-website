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
import type { PlanDoc, TrustedContact } from '../types';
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
  buildSafetyPlanPrintHtml,
  buildSafetyPlanText,
  copyTextToClipboard,
  isSafetyPlanEmpty,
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
  const [contactsSaved, setContactsSaved] = useState(false);
  const [contactsError, setContactsError] = useState('');

  // Safety plan
  const [steps, setSteps] = useState('');
  const [contacts, setContacts] = useState('');
  const [emergency, setEmergency] = useState('');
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
    if (!uid) return;
    void loadTrustedContacts(uid).then(setTrustedList);
    getUserDoc<PlanDoc>(uid, 'plans', 'safety-plan').then((p) => {
      if (!p) return;
      try {
        const parsed = JSON.parse(p.body) as {
          steps?: string;
          contacts?: string;
          emergency?: string;
        };
        setSteps(parsed.steps ?? '');
        setContacts(parsed.contacts ?? '');
        setEmergency(parsed.emergency ?? '');
      } catch {
        /* ignore malformed plan */
      }
    }).catch(() => {
      setPlanError(
        'Your saved safety plan could not be loaded. Check your connection and reopen Settings.',
      );
    });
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

  const addTrustedContact = async () => {
    setContactsError('');
    setContactsSaved(false);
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
    const created: TrustedContact = {
      id: `c-${Date.now()}`,
      name: contactName.trim(),
      relation: contactRelation.trim() || undefined,
      phone: contactPhone.trim() || undefined,
      email: contactEmail.trim() || undefined,
    };
    try {
      const next = [...trustedList, created];
      await saveTrustedContacts(uid, next);
      setTrustedList(next);
      setContactName('');
      setContactRelation('');
      setContactPhone('');
      setContactEmail('');
      setContactsSaved(true);
      window.setTimeout(() => setContactsSaved(false), 3000);
    } catch {
      setContactsError('Could not save contact right now. Please try again.');
    }
  };

  const removeTrustedContact = async (id: string) => {
    setContactsError('');
    try {
      const next = trustedList.filter((c) => c.id !== id);
      await saveTrustedContacts(uid, next);
      setTrustedList(next);
    } catch {
      setContactsError('Could not remove contact right now.');
    }
  };

  const savePlan = async () => {
    if (!uid || planBusy) return;
    setPlanBusy(true);
    setPlanError('');
    setPlanMsg('');
    try {
      await setUserDoc(uid, 'plans', 'safety-plan', {
        title: 'Safety plan',
        body: JSON.stringify({ steps, contacts, emergency }),
        updatedAt: Date.now(),
      });
      setPlanMsg('Safety plan saved.');
      window.setTimeout(() => setPlanMsg(''), 3000);
    } catch {
      setPlanError(
        'Your safety plan could not be saved. Your text is still here — please try again.',
      );
    } finally {
      setPlanBusy(false);
    }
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
    localStorage.removeItem(REMINDER_STORAGE_KEY);
    window.dispatchEvent(new Event(REMINDER_CHANGED_EVENT));
    setReminder({ ...DEFAULT_REMINDER });
    setTrustedList([]);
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
              Synced under your private account so you can reach family or friends in 1 tap from your phone or computer (Call, WhatsApp, SMS, Share, or Email).
            </p>

            {trustedList.length > 0 && (
              <div className="mb-4 space-y-2">
                {trustedList.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-night-700/80 bg-night-950/50 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-mist-100">
                        {c.name}
                        {c.relation && (
                          <span className="ml-2 text-xs font-normal text-mist-500">
                            ({c.relation})
                          </span>
                        )}
                      </p>
                      <p className="truncate text-xs text-mist-600">
                        {[c.phone, c.email].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void removeTrustedContact(c.id)}
                      className="min-h-10 shrink-0 px-2 text-xs text-rosesoft-300"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Name (e.g. Mom, Ali)"
                aria-label="Trusted contact name"
              />
              <input
                value={contactRelation}
                onChange={(e) => setContactRelation(e.target.value)}
                placeholder="Relation (e.g. Brother, Friend)"
                aria-label="Trusted contact relation"
              />
              <input
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="Phone / WhatsApp (+8801...)"
                aria-label="Trusted contact phone"
              />
              <input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="Email (optional)"
                aria-label="Trusted contact email"
              />
            </div>
            <PrimaryButton onClick={() => void addTrustedContact()} className="mt-3">
              Add trusted contact
            </PrimaryButton>
            {contactsSaved && (
              <p role="status" className="mt-2 text-sm text-glow-300">
                Contact saved and synced.
              </p>
            )}
            {contactsError && (
              <p role="alert" className="mt-2 text-sm text-rosesoft-300">
                {contactsError}
              </p>
            )}
          </Card>

          {/* Safety plan */}
          <Card>
            <h3 className="mb-1 font-display text-lg text-mist-50">Safety plan</h3>
            <p className="mb-3 text-xs leading-relaxed text-mist-600">
              Write this when calm. In a hard moment it reminds you of your own words, people, and options.
            </p>
            <Field label="My coping steps">
              <textarea
                rows={4}
                value={steps}
                onChange={(e) => setSteps(e.target.value)}
                placeholder={'1. Slow breathing: in 4, out 6\n2. Step outside for air\n3. Call…'}
              />
            </Field>
            <Field label="Trusted contacts notes">
              <textarea
                rows={2}
                value={contacts}
                onChange={(e) => setContacts(e.target.value)}
                placeholder="Names and phone numbers of people you trust."
              />
            </Field>
            <Field
              label="Emergency notes"
              hint="e.g. local emergency number, clinic address."
            >
              <textarea
                rows={2}
                value={emergency}
                onChange={(e) => setEmergency(e.target.value)}
                placeholder="e.g. National emergency: 999"
              />
            </Field>
            <PrimaryButton onClick={savePlan} disabled={planBusy}>
              {planBusy ? 'Saving…' : 'Save safety plan'}
            </PrimaryButton>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <GhostButton onClick={printPlan}>Print</GhostButton>
              <GhostButton onClick={() => void copyPlan()}>Copy as text</GhostButton>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-mist-600">
              Print and copy use the text above, including unsaved edits, and
              stay on this device. Your structured trusted contacts are not
              included. Once copied or printed, check where you paste or
              print it.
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
