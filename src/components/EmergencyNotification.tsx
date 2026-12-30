/**
 * Trusted Circle Outreach — fast, mobile-friendly communication with
 * relatives or friends via Call, WhatsApp, SMS, Share/Copy, or Email.
 * Never blocks outreach if GPS location fails or is denied.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import { useAuth } from '../context/AuthContext';
import type { SupportMessageTemplate, TrustedContact } from '../types';
import {
  buildSupportMessage,
  cleanTelNumber,
  isValidEmail,
  loadTrustedContacts,
  saveTrustedContacts,
} from '../lib/trustedContacts';
import {
  DEFAULT_SUPPORT_MESSAGES,
  loadCustomSupportMessages,
  supportMessageLabel,
  supportMessageSubject,
  supportMessageText,
} from '../lib/supportMessages';
import {
  buildMailtoAllLink,
  buildMailtoLink,
  buildSmsLink,
  buildWhatsAppLink,
  isEmailJsConfigured,
  isWorkerEmailConfigured,
  sendAutoEmail,
  type AutoEmailResult,
} from '../lib/reachOut';
import { PANIC_SYMPTOMS, symptomBn } from '../data/symptoms';
import { copySensitiveText } from '../lib/sensitiveClipboard';
import { Card, Field, GhostButton, PrimaryButton } from './ui';
import { useLanguage } from '../i18n/LanguageContext';
import { isConsentGranted } from '../lib/consent';
import { useFeatureFlags } from '../context/FeatureFlagsContext';
import { IconClose, IconGround, IconHeart, IconSend } from './icons';

const SYMPTOMS: string[] = [
  ...PANIC_SYMPTOMS,
  'Feeling detached or unreal',
  'Heavy sadness / exhaustion',
];

// Bangla for the two per-screen extra symptoms above. The shared
// symptoms carry their Bangla display wording in src/data/symptoms,
// and built-in templates carry labelBn/textBn in lib/supportMessages.
// Selection state keeps the English key; display and the outgoing
// message use the chosen language.
const EXTRA_SYMPTOM_BN: Record<string, string> = {
  'Feeling detached or unreal': 'নিজেকে বিচ্ছিন্ন বা অবাস্তব মনে হওয়া',
  'Heavy sadness / exhaustion': 'গভীর দুঃখ / ক্লান্তি',
};

const symptomDisplayBn = (en: string): string =>
  EXTRA_SYMPTOM_BN[en] ?? symptomBn(en);

type Bilingual = { en: string; bn: string };

/** Per-contact auto-email UI state; `sent` only on provider confirmation. */
type AutoEmailUiState =
  | { status: 'sending' }
  | { status: 'sent'; provider: string }
  | { status: 'activation-needed' }
  | { status: 'unavailable' }
  | {
      status: 'failed';
      reason: Extract<AutoEmailResult, { status: 'failed' }>['reason'];
    };

const toUiState = (result: AutoEmailResult): AutoEmailUiState =>
  result.status === 'sent'
    ? { status: 'sent', provider: result.provider }
    : result.status === 'activation-needed'
      ? { status: 'activation-needed' }
      : { status: 'failed', reason: result.reason };

export function EmergencyNotification({
  onClose,
  onOpenSettings,
}: {
  onClose: () => void;
  onOpenSettings?: () => void;
}) {
  const { user } = useAuth();
  const { tr, language } = useLanguage();
  const featureFlags = useFeatureFlags();
  const dialogRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useModalDialog(dialogRef, onClose, titleRef);
  const uid = user?.uid ?? null;

  const [contacts, setContacts] = useState<TrustedContact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(true);
  const [customTemplates, setCustomTemplates] = useState<
    SupportMessageTemplate[]
  >([]);
  const [templateId, setTemplateId] = useState<string>(
    DEFAULT_SUPPORT_MESSAGES[0].id,
  );
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [note, setNote] = useState<string>(() =>
    supportMessageText(DEFAULT_SUPPORT_MESSAGES[0], language),
  );
  const [noteCustomized, setNoteCustomized] = useState(false);
  const [includeLocation, setIncludeLocation] = useState(false);
  const [location, setLocation] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number;
  } | null>(null);
  const [locationError, setLocationError] = useState<Bilingual | null>(null);
  const [locLoading, setLocLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<Bilingual | null>(null);
  const [autoEmailState, setAutoEmailState] = useState<
    Record<string, AutoEmailUiState>
  >({});
  const [autoEmailAllSending, setAutoEmailAllSending] = useState(false);
  const emailJsConfigured = isEmailJsConfigured();
  const workerEmailConfigured = isWorkerEmailConfigured();

  // Inline quick-add contact form
  const [addingContact, setAddingContact] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRelation, setNewRelation] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newMessage, setNewMessage] = useState('');
  const [addError, setAddError] = useState<Bilingual | null>(null);
  const [savingContact, setSavingContact] = useState(false);

  useEffect(() => {
    let active = true;
    const loadAll = () => {
      void loadTrustedContacts(uid).then((list) => {
        if (!active) return;
        setContacts(list);
        setContactsLoading(false);
      });
      void loadCustomSupportMessages(uid).then((list) => {
        if (active) setCustomTemplates(list);
      });
    };
    loadAll();
    window.addEventListener('psw-contacts-changed', loadAll);
    window.addEventListener('psw-support-messages-changed', loadAll);
    return () => {
      active = false;
      window.removeEventListener('psw-contacts-changed', loadAll);
      window.removeEventListener('psw-support-messages-changed', loadAll);
    };
  }, [uid]);

  const requestLocation = () => {
    if (!isConsentGranted('location')) {
      setLocationError({
        en: 'Location is off in Settings → Privacy Center, so it was not requested. You can still call or message normally.',
        bn: 'সেটিংস → গোপনীয়তা কেন্দ্রে অবস্থান বন্ধ আছে, তাই চাওয়া হয়নি। আপনি স্বাভাবিকভাবেই কল বা মেসেজ করতে পারবেন।',
      });
      return;
    }
    if (!navigator.geolocation) {
      setLocationError({
        en: 'Location is not supported in this browser — you can still reach out normally.',
        bn: 'এই ব্রাউজারে লোকেশন সমর্থিত নয় — আপনি স্বাভাবিকভাবেই যোগাযোগ করতে পারবেন।',
      });
      return;
    }
    setLocLoading(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        });
        setLocLoading(false);
      },
      (error) => {
        setLocationError(
          error.code === error.PERMISSION_DENIED
            ? {
                en: 'Location permission was skipped. You can still call or message normally.',
                bn: 'লোকেশনের অনুমতি দেওয়া হয়নি। আপনি স্বাভাবিকভাবেই কল বা মেসেজ করতে পারবেন।',
              }
            : {
                en: 'Could not detect GPS right now. You can still call or message normally.',
                bn: 'এখন GPS শনাক্ত করা যায়নি। আপনি স্বাভাবিকভাবেই কল বা মেসেজ করতে পারবেন।',
              },
        );
        setLocLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const allTemplates = useMemo(
    () => [...DEFAULT_SUPPORT_MESSAGES, ...customTemplates],
    [customTemplates],
  );

  const activeTemplate =
    allTemplates.find((t) => t.id === templateId) ??
    DEFAULT_SUPPORT_MESSAGES[0];

  const templateLabel = (tpl: SupportMessageTemplate): string =>
    supportMessageLabel(
      tpl,
      language,
      customTemplates.indexOf(tpl) >= 0
        ? customTemplates.indexOf(tpl)
        : undefined,
    );
  const templateText = (tpl: SupportMessageTemplate): string =>
    supportMessageText(tpl, language);
  const localizedSymptoms = symptoms.map((s) => tr(s, symptomDisplayBn(s)));

  const senderName =
    user?.displayName ||
    user?.email?.split('@')[0] ||
    tr('Your loved one', 'আপনার প্রিয়জন');

  const preparedMessage = useMemo(
    () =>
      buildSupportMessage({
        senderName,
        templateLabel: templateLabel(activeTemplate),
        symptoms: localizedSymptoms,
        note,
        location: includeLocation ? location : null,
        lang: language,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      activeTemplate,
      includeLocation,
      language,
      location,
      note,
      senderName,
      symptoms,
    ],
  );

  const messageForContact = (contact: TrustedContact): string => {
    if (!noteCustomized && contact.message?.trim()) {
      return buildSupportMessage({
        senderName,
        templateLabel: tr(
          `Personal check-in for ${contact.name}`,
          `${contact.name}-এর জন্য ব্যক্তিগত খোঁজ`,
        ),
        symptoms: localizedSymptoms,
        note: contact.message,
        location: includeLocation ? location : null,
        lang: language,
      });
    }
    return preparedMessage;
  };

  const emailContacts = contacts.filter((c) => isValidEmail(c.email));
  const emailSubject = supportMessageSubject(
    templateLabel(activeTemplate),
    language,
  );
  const mailtoAll = buildMailtoAllLink(
    emailContacts.map((c) => c.email ?? ''),
    emailSubject,
    preparedMessage,
  );

  const autoEmailInput = (contact: TrustedContact) => ({
    senderName,
    ...(isValidEmail(user?.email) ? { senderEmail: user!.email! } : {}),
    subject: emailSubject,
    message: messageForContact(contact),
    // Structured fields for the free Worker/Brevo path: template ID +
    // capped note + allowlisted symptoms only, never free-form
    // subject/message (the Worker builds the email server-side).
    worker: {
      templateId: (['panic', 'anxiety', 'low'].includes(activeTemplate.id)
        ? activeTemplate.id
        : 'panic') as 'panic' | 'anxiety' | 'low',
      lang: language,
      note: noteCustomized
        ? note
        : contact.message?.trim()
          ? contact.message
          : undefined,
      symptoms,
      includeLocation,
      location: includeLocation ? location : null,
    },
  });

  // Signed-in only: the free Worker/Brevo path needs the ID token and
  // resolves the saved contact server-side. Guests keep EmailJS/FormSubmit.
  const autoEmailOptions = user
    ? { getIdToken: () => user.getIdToken() }
    : undefined;

  const autoEmailOne = async (contact: TrustedContact) => {
    if (!isValidEmail(contact.email)) return;
    // F25 kill switch: auto-email off -> do not send; call/message/
    // mailto paths stay available.
    if (!featureFlags.autoEmail) {
      setAutoEmailState((prev) => ({
        ...prev,
        [contact.id]: { status: 'unavailable' },
      }));
      return;
    }
    if (autoEmailState[contact.id]?.status === 'sending') return;
    setAutoEmailState((prev) => ({
      ...prev,
      [contact.id]: { status: 'sending' },
    }));
    const result = await sendAutoEmail(
      {
        ...autoEmailInput(contact),
        contactId: contact.id,
        toEmail: contact.email!,
        toName: contact.name,
      },
      autoEmailOptions,
    );
    setAutoEmailState((prev) => ({ ...prev, [contact.id]: toUiState(result) }));
  };

  /**
   * Send to several people one at a time, updating each person's
   * status as their own result lands (never mark everyone "sending"
   * up front). Same address saved twice is emailed once; both cards
   * show that one result. Retry is manual on purpose: FormSubmit has
   * no idempotency key, so an automatic retry could double-send a
   * panic email that actually went through.
   */
  const runAutoEmail = async (targets: TrustedContact[]) => {
    if (autoEmailAllSending || targets.length === 0) return;
    if (!featureFlags.autoEmail) {
      setAutoEmailState((prev) => {
        const next = { ...prev };
        for (const contact of targets) {
          next[contact.id] = { status: 'unavailable' };
        }
        return next;
      });
      return;
    }
    setAutoEmailAllSending(true);
    try {
      const byAddress = new Map<string, AutoEmailUiState>();
      for (const contact of targets) {
        const key = (contact.email ?? '').trim().toLowerCase();
        const already = byAddress.get(key);
        if (already) {
          setAutoEmailState((prev) => ({ ...prev, [contact.id]: already }));
          continue;
        }
        setAutoEmailState((prev) => ({
          ...prev,
          [contact.id]: { status: 'sending' },
        }));
        const result = await sendAutoEmail(
          {
            ...autoEmailInput(contact),
            contactId: contact.id,
            toEmail: contact.email!,
            toName: contact.name,
          },
          autoEmailOptions,
        );
        const ui = toUiState(result);
        byAddress.set(key, ui);
        setAutoEmailState((prev) => ({ ...prev, [contact.id]: ui }));
      }
    } finally {
      setAutoEmailAllSending(false);
    }
  };

  const autoEmailAll = () => runAutoEmail(emailContacts);

  const failedEmailContacts = emailContacts.filter(
    (c) =>
      autoEmailState[c.id]?.status === 'failed' ||
      autoEmailState[c.id]?.status === 'unavailable',
  );
  const autoEmailCounts = {
    sent: emailContacts.filter((c) => autoEmailState[c.id]?.status === 'sent')
      .length,
    activation: emailContacts.filter(
      (c) => autoEmailState[c.id]?.status === 'activation-needed',
    ).length,
    failed: failedEmailContacts.length,
  };
  const hasAutoEmailResults =
    autoEmailCounts.sent + autoEmailCounts.activation + autoEmailCounts.failed >
    0;

  const autoEmailStatusText = (
    contact: TrustedContact,
    state: AutoEmailUiState,
  ): Bilingual => {
    switch (state.status) {
      case 'sending':
        return {
          en: `Sending auto email to ${contact.name}…`,
          bn: `${contact.name}-এর কাছে স্বয়ংক্রিয় ইমেইল পাঠানো হচ্ছে…`,
        };
      case 'sent':
        return {
          en: `Auto email confirmed sent to ${contact.name}.`,
          bn: `${contact.name}-এর কাছে স্বয়ংক্রিয় ইমেইল পাঠানো নিশ্চিত হয়েছে।`,
        };
      case 'activation-needed':
        return {
          en: `Not delivered yet: ${contact.name} must open the FormSubmit activation email in their inbox (check Spam/Promotions too) and tap “Activate Form”. After that, tap “Send again” here to be sure — a held copy may also arrive, so a duplicate is possible. If this is urgent, use WhatsApp, SMS or Call now.`,
          bn: `এখনো পৌঁছায়নি: ${contact.name}-কে তাঁর ইনবক্সে (Spam/Promotions-ও দেখুন) FormSubmit-এর সক্রিয়করণ ইমেইল খুলে “Activate Form”-এ ট্যাপ করতে হবে। তারপর নিশ্চিত হতে এখানে “আবার পাঠান” ট্যাপ করুন — আটকে থাকা কপিও পৌঁছাতে পারে, তাই দুটি কপি যাওয়া সম্ভব। জরুরি হলে এখন WhatsApp, SMS বা কল ব্যবহার করুন।`,
        };
      case 'unavailable':
        return {
          en: `Auto email is temporarily unavailable, so nothing was sent to ${contact.name}. Use WhatsApp, SMS, Call, or the Email app button instead.`,
          bn: `স্বয়ংক্রিয় ইমেইল সাময়িকভাবে পাওয়া যাচ্ছে না, তাই ${contact.name}-এর কাছে কিছু পাঠানো হয়নি। এর বদলে WhatsApp, SMS, কল বা ইমেইল অ্যাপের বোতাম ব্যবহার করুন।`,
        };
      case 'failed':
        switch (state.reason) {
          case 'timeout':
            return {
              en: `Auto email to ${contact.name} could not be confirmed, so it is not counted as sent. It timed out and may still arrive — check with ${contact.name} before retrying to avoid a duplicate. For urgent help use WhatsApp, SMS or Call now.`,
              bn: `${contact.name}-এর কাছে স্বয়ংক্রিয় ইমেইল নিশ্চিত করা যায়নি, তাই এটি পাঠানো হয়েছে বলে ধরা হচ্ছে না। সময় শেষ হয়ে গেছে এবং এটি এখনো পৌঁছাতে পারে — দুটি কপি এড়াতে আবার চেষ্টার আগে ${contact.name}-এর কাছে জেনে নিন। জরুরি সাহায্যের জন্য এখন WhatsApp, SMS বা কল ব্যবহার করুন।`,
            };
          case 'bad-recipient':
          case 'invalid-email':
            return {
              en: `Auto email to ${contact.name} was not sent: the email address (${contact.email}) was rejected as badly formatted. Check the spelling in Settings, or use WhatsApp, SMS, Call, or the Email app button instead.`,
              bn: `${contact.name}-এর কাছে স্বয়ংক্রিয় ইমেইল পাঠানো হয়নি: ইমেইল ঠিকানাটি (${contact.email}) ভুল ফরম্যাট বলে ফিরিয়ে দেওয়া হয়েছে। সেটিংসে বানান দেখুন, অথবা WhatsApp, SMS, কল বা ইমেইল অ্যাপের বোতাম ব্যবহার করুন।`,
            };
          case 'blocked-page':
            return {
              en: `Auto email to ${contact.name} could not be confirmed, so it is not counted as sent. FormSubmit refused this page context. Open the site directly in your browser and try again, or use WhatsApp, SMS, Call, or the Email app button now.`,
              bn: `${contact.name}-এর কাছে স্বয়ংক্রিয় ইমেইল নিশ্চিত করা যায়নি, তাই এটি পাঠানো হয়েছে বলে ধরা হচ্ছে না। FormSubmit এই পেজের প্রেক্ষাপট গ্রহণ করেনি। সাইটটি সরাসরি ব্রাউজারে খুলে আবার চেষ্টা করুন, অথবা এখন WhatsApp, SMS, কল বা ইমেইল অ্যাপের বোতাম ব্যবহার করুন।`,
            };
          case 'network':
            return {
              en: `Auto email to ${contact.name} could not be confirmed, so it is not counted as sent. The connection or browser blocked it — check your internet and try again, or use WhatsApp, SMS, Call, or the Email app button now.`,
              bn: `${contact.name}-এর কাছে স্বয়ংক্রিয় ইমেইল নিশ্চিত করা যায়নি, তাই এটি পাঠানো হয়েছে বলে ধরা হচ্ছে না। সংযোগ বা ব্রাউজার এটি আটকে দিয়েছে — ইন্টারনেট দেখে আবার চেষ্টা করুন, অথবা এখন WhatsApp, SMS, কল বা ইমেইল অ্যাপের বোতাম ব্যবহার করুন।`,
            };
          default:
            return {
              en: `Auto email to ${contact.name} could not be confirmed, so it is not counted as sent. The email service did not confirm it. Try again, or use WhatsApp, SMS, Call, or the Email app button instead.`,
              bn: `${contact.name}-এর কাছে স্বয়ংক্রিয় ইমেইল নিশ্চিত করা যায়নি, তাই এটি পাঠানো হয়েছে বলে ধরা হচ্ছে না। ইমেইল সেবাটি এটি নিশ্চিত করেনি। আবার চেষ্টা করুন, অথবা WhatsApp, SMS, কল বা ইমেইল অ্যাপের বোতাম ব্যবহার করুন।`,
            };
        }
    }
  };

  const toggleSymptom = (symptom: string) => {
    setSymptoms((current) =>
      current.includes(symptom)
        ? current.filter((item) => item !== symptom)
        : [...current, symptom],
    );
  };

  const quickAdd = async () => {
    setAddError(null);
    if (!newName.trim()) {
      setAddError({
        en: 'Enter a name (for example: Mom or Best Friend).',
        bn: 'একটি নাম লিখুন (যেমন: মা বা সবচেয়ে ভালো বন্ধু)।',
      });
      return;
    }
    if (!newPhone.trim() && !newEmail.trim()) {
      setAddError({
        en: 'Add a phone/WhatsApp number or an email address.',
        bn: 'একটি ফোন/WhatsApp নম্বর বা ইমেইল ঠিকানা যোগ করুন।',
      });
      return;
    }
    if (newEmail.trim() && !isValidEmail(newEmail)) {
      setAddError({
        en: 'That email address does not look valid.',
        bn: 'ইমেইল ঠিকানাটি সঠিক মনে হচ্ছে না।',
      });
      return;
    }
    const created: TrustedContact = {
      id: `c-${Date.now()}`,
      name: newName.trim(),
      ...(newRelation.trim() ? { relation: newRelation.trim() } : {}),
      ...(newPhone.trim() ? { phone: newPhone.trim() } : {}),
      ...(newEmail.trim() ? { email: newEmail.trim() } : {}),
      ...(newMessage.trim() ? { message: newMessage.trim() } : {}),
    };
    setSavingContact(true);
    try {
      const next = [...contacts, created];
      await saveTrustedContacts(uid, next);
      setContacts(next);
      setNewName('');
      setNewRelation('');
      setNewPhone('');
      setNewEmail('');
      setNewMessage('');
      setAddingContact(false);
    } catch {
      setAddError({
        en: 'Could not save contact right now. Try again.',
        bn: 'এখন কন্টাক্ট সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।',
      });
    } finally {
      setSavingContact(false);
    }
  };

  const copyMessage = async () => {
    try {
      // Personal message (may include location): auto-clear the
      // clipboard in 60s if it still holds this text (#511).
      await copySensitiveText(preparedMessage);
      setStatusMsg({
        en: 'Message copied — paste it into any app. For your safety, the clipboard clears in 60 seconds if it still holds this message.',
        bn: 'বার্তা কপি হয়েছে — যেকোনো অ্যাপে বসিয়ে দিন। আপনার নিরাপত্তার জন্য, ক্লিপবোর্ডে এই বার্তাটিই থাকলে ৬০ সেকেন্ডে তা মুছে যাবে।',
      });
    } catch {
      setStatusMsg({
        en: 'Could not copy automatically. You can select and copy the text.',
        bn: 'স্বয়ংক্রিয়ভাবে কপি করা যায়নি। লেখাটি বেছে নিয়ে কপি করতে পারেন।',
      });
    }
  };

  const shareNative = async () => {
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      try {
        await navigator.share({
          title: emailSubject,
          text: preparedMessage,
        });
        setStatusMsg({
          en: 'Share finished — check the app you chose to confirm it went through.',
          bn: 'শেয়ার শেষ হয়েছে — পাঠানো হয়েছে কিনা নিশ্চিত হতে বেছে নেওয়া অ্যাপটি দেখুন।',
        });
        return;
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          (error as { name?: string }).name === 'AbortError'
        ) {
          // User cancelled the share sheet: nothing was sent, and
          // silently copying instead would misrepresent that.
          setStatusMsg({
            en: 'Share cancelled — nothing was sent.',
            bn: 'শেয়ার বাতিল হয়েছে — কিছুই পাঠানো হয়নি।',
          });
          return;
        }
        /* share unavailable: fall through to copy */
      }
    }
    await copyMessage();
  };

  const actionBtn =
    'flex min-h-11 flex-col items-center justify-center rounded-2xl border px-3 py-2 text-center';
  const actionLabel = 'text-sm font-semibold leading-tight';
  const actionHint = 'mt-0.5 text-xs leading-tight opacity-80';

  return (
    <div
      className="fixed inset-0 z-[60] overflow-y-auto bg-night-950/85 p-3 backdrop-blur-sm sm:grid sm:place-items-center sm:p-4"
      onClick={onClose}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="emergency-title"
        className="mx-auto my-3 w-full max-w-2xl rounded-3xl border border-night-700 bg-night-900 p-4 shadow-2xl sm:my-0 sm:p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-rosesoft-300">
              {tr('Trusted circle', 'বিশ্বস্ত মানুষ')}
            </p>
            <h2
              ref={titleRef}
              id="emergency-title"
              tabIndex={-1}
              className="font-display text-2xl text-mist-50 outline-none"
            >
              {tr(
                'Reach a relative or friend',
                'আত্মীয় বা বন্ধুর সঙ্গে যোগাযোগ করুন',
              )}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-mist-300">
              {tr(
                'Step 1: check your message. Step 2: pick a person and how to reach them. In a hurry, Call is fastest — you can skip straight to step 2.',
                'ধাপ ১: আপনার বার্তা দেখে নিন। ধাপ ২: একজন মানুষ ও যোগাযোগের উপায় বেছে নিন। তাড়া থাকলে কল সবচেয়ে দ্রুত — সরাসরি ধাপ ২-এ যেতে পারেন।',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(
              'Close support outreach',
              'সহায়তার জন্য যোগাযোগ বন্ধ করুন',
            )}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-night-700 text-mist-300 hover:bg-night-850 hover:text-mist-100"
          >
            <IconClose className="h-5 w-5" />
          </button>
        </div>

        {/* Crisis numbers first: a user with no trusted contacts saved
            must still find 999 without leaving this modal. */}
        <div className="mb-4 flex flex-wrap gap-2">
          <a
            href="tel:999"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-rosesoft-300/50 bg-rosesoft-300/20 px-4 text-sm font-semibold text-rosesoft-300 hover:bg-rosesoft-300/30"
          >
            <IconHeart className="h-4 w-4 shrink-0" />
            {tr('Call 999 first (emergency)', 'প্রথমে 999-এ কল করুন (জরুরি)')}
          </a>
          <a
            href="tel:09612119911"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-night-700 px-4 text-sm font-semibold text-mist-100 hover:bg-night-850"
          >
            <IconHeart className="h-4 w-4 shrink-0" />
            {tr(
              'Kaan Pete Roi 09612-119911 (daily 3pm–3am, not 24/7; normal call charge may apply)',
              'কান পেতে রই 09612-119911 (প্রতিদিন বিকেল ৩টা–রাত ৩টা, ২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)',
            )}
          </a>
        </div>

        {/* 1. Message first, so nothing is sent before it is seen. */}
        <Card className="mb-4 !p-4">
          <h3 className="mb-3 font-medium text-mist-100">
            {tr('1 · Your message', '১ · আপনার বার্তা')}
          </h3>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-mist-300">
            {tr('Quick message template', 'দ্রুত বার্তার টেমপ্লেট')}
          </p>
          <div className="mb-3 flex flex-wrap gap-2">
            {allTemplates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                aria-pressed={templateId === tpl.id}
                onClick={() => {
                  setTemplateId(tpl.id);
                  setNote(templateText(tpl));
                  setNoteCustomized(true);
                }}
                className={`min-h-11 rounded-full border px-3.5 text-[13px] font-semibold ${
                  templateId === tpl.id
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-300 hover:text-mist-100'
                }`}
              >
                {templateLabel(tpl)}
              </button>
            ))}
          </div>

          <Field
            label={tr('Message to send', 'পাঠানোর বার্তা')}
            hint={
              contacts.some((c) => c.message)
                ? noteCustomized
                  ? tr(
                      'Using your selected message above for everyone.',
                      'সবার জন্য উপরে বেছে নেওয়া আপনার বার্তাটি ব্যবহার করা হচ্ছে।',
                    )
                  : tr(
                      'People with a saved personal message will get theirs automatically unless you pick/type a message here.',
                      'যাদের সংরক্ষিত ব্যক্তিগত বার্তা আছে, তারা সেটিই স্বয়ংক্রিয়ভাবে পাবেন — যদি না আপনি এখানে বার্তা বেছে নেন বা লেখেন।',
                    )
                : undefined
            }
          >
            <textarea
              rows={4}
              className="min-h-28 [field-sizing:content]"
              maxLength={500}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                setNoteCustomized(true);
              }}
              placeholder={tr(
                'Write what you need right now…',
                'এখন আপনার যা দরকার তা লিখুন…',
              )}
            />
          </Field>

          <details className="mb-3 rounded-2xl border border-night-700/80 bg-night-950/50 px-3">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-mist-100">
              {tr(
                `Add what you're feeling (optional)${symptoms.length ? ` — ${symptoms.length} selected` : ''}`,
                `কেমন অনুভব করছেন যোগ করুন (ঐচ্ছিক)${symptoms.length ? ` — ${symptoms.length}টি বেছে নেওয়া হয়েছে` : ''}`,
              )}
            </summary>
            <div className="grid gap-1.5 pb-3 sm:grid-cols-2">
              {SYMPTOMS.map((symptom) => (
                <label
                  key={symptom}
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-night-700/60 px-3 py-2 text-[13px] text-mist-100"
                >
                  <input
                    type="checkbox"
                    className="h-5 w-5 shrink-0"
                    checked={symptoms.includes(symptom)}
                    onChange={() => toggleSymptom(symptom)}
                  />
                  {tr(symptom, symptomDisplayBn(symptom))}
                </label>
              ))}
            </div>
          </details>

          <div className="rounded-2xl border border-night-700/80 bg-night-950/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-mist-100">
                <input
                  type="checkbox"
                  className="h-5 w-5 shrink-0"
                  checked={includeLocation}
                  onChange={(e) => {
                    setIncludeLocation(e.target.checked);
                    if (e.target.checked && !location) requestLocation();
                  }}
                />
                <IconGround className="h-4 w-4 text-glow-300" />
                {tr(
                  'Attach current GPS location (optional)',
                  'বর্তমান GPS লোকেশন যোগ করুন (ঐচ্ছিক)',
                )}
              </label>
              <button
                type="button"
                onClick={requestLocation}
                className="min-h-11 px-2 text-[13px] font-semibold text-glow-300 underline"
              >
                {locLoading
                  ? tr('Detecting…', 'শনাক্ত করা হচ্ছে…')
                  : tr('Refresh GPS', 'GPS রিফ্রেশ করুন')}
              </button>
            </div>
            <p className="text-[13px] leading-relaxed text-mist-300">
              {tr(
                'Off unless you tick it. If ticked, a map link is added to the message — and with Auto email it also passes through FormSubmit.',
                'টিক না দিলে বন্ধ থাকে। টিক দিলে বার্তায় মানচিত্রের লিংক যোগ হয় — এবং স্বয়ংক্রিয় ইমেইলের ক্ষেত্রে তা FormSubmit হয়েও যায়।',
              )}
            </p>
            {location && includeLocation && (
              <p className="mt-1.5 text-[13px] font-medium text-mist-100">
                {tr(
                  `Location ready: ${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)} (±${Math.round(location.accuracy)} m)`,
                  `লোকেশন প্রস্তুত: ${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)} (±${Math.round(location.accuracy)} মি.)`,
                )}
              </p>
            )}
            {includeLocation && !location && !locLoading && (
              <p className="mt-1.5 text-[13px] font-medium text-rosesoft-300">
                {tr(
                  'Location is not ready yet — if you send now, the message goes without it.',
                  'লোকেশন এখনো প্রস্তুত নয় — এখন পাঠালে বার্তাটি লোকেশন ছাড়াই যাবে।',
                )}
              </p>
            )}
            {locationError && (
              <p className="mt-1.5 text-[13px] text-mist-300">
                {tr(locationError.en, locationError.bn)}
              </p>
            )}
          </div>

          <details className="mt-3 rounded-2xl border border-night-700/80 bg-night-950/50 px-3">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-mist-100">
              {tr('Preview the exact message', 'হুবহু বার্তাটি দেখুন')}
            </summary>
            <div className="pb-3">
              <pre className="whitespace-pre-wrap break-words rounded-xl bg-night-900/70 p-3 font-sans text-[13px] leading-relaxed text-mist-100">
                {preparedMessage}
              </pre>
              {contacts.some((c) => c.message) && !noteCustomized && (
                <p className="mt-2 text-[13px] text-mist-300">
                  {tr(
                    'People with a saved personal message get that text instead of this preview.',
                    'যাদের সংরক্ষিত ব্যক্তিগত বার্তা আছে, তাঁরা এই প্রিভিউয়ের বদলে সেই লেখাটিই পাবেন।',
                  )}
                </p>
              )}
            </div>
          </details>
        </Card>

        {/* 2. People + one clear action grid each. */}
        <Card className="mb-4 !p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-medium text-mist-100">
              <IconHeart className="h-4 w-4 text-rosesoft-300" />
              {tr('2 · Who to reach', '২ · কার সঙ্গে যোগাযোগ করবেন')}
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAddingContact((v) => !v)}
                className="min-h-11 rounded-full border border-glow-400/35 bg-glow-500/15 px-3.5 text-[13px] font-semibold text-glow-300"
              >
                {addingContact
                  ? tr('Cancel', 'বাতিল')
                  : tr('+ Quick add', '+ দ্রুত যোগ করুন')}
              </button>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="min-h-11 px-1 text-[13px] font-medium text-mist-300 underline"
                >
                  {tr('Manage in Settings', 'সেটিংসে পরিচালনা করুন')}
                </button>
              )}
            </div>
          </div>

          {addingContact && (
            <div className="mb-4 rounded-2xl border border-night-700 bg-night-950/60 p-3">
              <p className="mb-2 text-[13px] text-mist-300">
                {tr(
                  'Phone number enables Call, WhatsApp and SMS. Email enables Auto email and Email app.',
                  'ফোন নম্বর থাকলে কল, WhatsApp ও SMS করা যাবে। ইমেইল থাকলে স্বয়ংক্রিয় ইমেইল ও ইমেইল অ্যাপ ব্যবহার করা যাবে।',
                )}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={tr(
                    'Name (e.g. Mom, Sara)',
                    'নাম (যেমন: মা, সারা)',
                  )}
                  aria-label={tr('Contact name', 'কন্টাক্টের নাম')}
                />
                <input
                  value={newRelation}
                  onChange={(e) => setNewRelation(e.target.value)}
                  placeholder={tr(
                    'Relation (e.g. Sister, Friend)',
                    'সম্পর্ক (যেমন: বোন, বন্ধু)',
                  )}
                  aria-label={tr('Relation', 'সম্পর্ক')}
                />
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder={tr(
                    'Phone / WhatsApp (+8801...)',
                    'ফোন / WhatsApp (+8801...)',
                  )}
                  aria-label={tr(
                    'Phone or WhatsApp number',
                    'ফোন বা WhatsApp নম্বর',
                  )}
                />
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder={tr('Email (optional)', 'ইমেইল (ঐচ্ছিক)')}
                  aria-label={tr('Email address', 'ইমেইল ঠিকানা')}
                />
                <textarea
                  rows={2}
                  maxLength={500}
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder={tr(
                    'Personal message for this person (optional)',
                    'এই ব্যক্তির জন্য ব্যক্তিগত বার্তা (ঐচ্ছিক)',
                  )}
                  aria-label={tr(
                    'Personal message for this contact',
                    'এই কন্টাক্টের জন্য ব্যক্তিগত বার্তা',
                  )}
                  className="sm:col-span-2"
                />
              </div>
              {addError && (
                <p className="mt-2 text-[13px] font-medium text-rosesoft-300">
                  {tr(addError.en, addError.bn)}
                </p>
              )}
              <PrimaryButton
                onClick={() => void quickAdd()}
                disabled={savingContact}
                className="mt-3 !py-2.5 text-sm"
              >
                {savingContact
                  ? tr('Saving…', 'সংরক্ষণ হচ্ছে…')
                  : tr('Save trusted contact', 'বিশ্বস্ত কন্টাক্ট সংরক্ষণ করুন')}
              </PrimaryButton>
            </div>
          )}

          {contactsLoading ? (
            <p className="text-[13px] text-mist-300">
              {tr('Loading contacts…', 'কন্টাক্ট লোড হচ্ছে…')}
            </p>
          ) : contacts.length === 0 ? (
            <p className="text-sm leading-relaxed text-mist-100">
              {tr(
                'No contacts saved yet. Tap ',
                'এখনো কোনো কন্টাক্ট সংরক্ষিত নেই। আত্মীয় বা বন্ধুর ফোন/WhatsApp/ইমেইল সংরক্ষণ করতে উপরে ',
              )}
              <strong className="text-glow-300">
                {tr('+ Quick add', '+ দ্রুত যোগ করুন')}
              </strong>
              {tr(
                ' above to save a relative or friend, or use Share / Copy below for any app.',
                ' ট্যাপ করুন, অথবা যেকোনো অ্যাপের জন্য নিচের শেয়ার / কপি ব্যবহার করুন।',
              )}
            </p>
          ) : (
            <div className="space-y-3">
              {contacts.map((c) => {
                const tel = cleanTelNumber(c.phone);
                const contactMessage = messageForContact(c);
                const waLink = buildWhatsAppLink(c.phone, contactMessage);
                const smsLink = buildSmsLink(c.phone, contactMessage);
                const mailtoLink = c.email
                  ? buildMailtoLink(c.email, emailSubject, contactMessage)
                  : '';
                const autoState = autoEmailState[c.id];
                const autoBusy =
                  autoEmailAllSending || autoState?.status === 'sending';
                return (
                  <div
                    key={c.id}
                    className="rounded-2xl border border-night-700/80 bg-night-950/50 p-3"
                  >
                    <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <div>
                        <span className="text-base font-semibold text-mist-50">
                          {c.name}
                        </span>
                        {c.relation && (
                          <span className="ml-2 rounded-full border border-night-700 px-2 py-0.5 text-xs text-mist-300">
                            {c.relation}
                          </span>
                        )}
                      </div>
                      <span className="break-all text-[13px] text-mist-300">
                        {[c.phone, c.email].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    {c.message && (
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-night-700/60 bg-night-900/60 px-2.5 py-1.5 text-[13px] text-mist-100">
                        <span className="min-w-0 flex-1">
                          <span className="font-semibold text-glow-300">
                            {!noteCustomized
                              ? tr(
                                  'Personal message will be used: ',
                                  'ব্যক্তিগত বার্তাটি ব্যবহার করা হবে: ',
                                )
                              : tr('Saved message: ', 'সংরক্ষিত বার্তা: ')}
                          </span>
                          {c.message}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setNote(c.message ?? '');
                            setNoteCustomized(true);
                          }}
                          aria-label={tr(
                            `Edit before sending — ${c.name}`,
                            `পাঠানোর আগে সম্পাদনা করুন — ${c.name}`,
                          )}
                          className="min-h-11 shrink-0 px-1 text-[13px] font-semibold text-glow-300 underline"
                        >
                          {tr('Edit before sending', 'পাঠানোর আগে সম্পাদনা করুন')}
                        </button>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {tel && (
                        <a
                          href={`tel:${tel}`}
                          aria-label={tr(
                            `Call now — ${c.name}`,
                            `এখনই কল করুন — ${c.name}`,
                          )}
                          className={`${actionBtn} border-glow-400/50 bg-glow-500/25 text-glow-300 hover:bg-glow-500/35`}
                        >
                          <span className={actionLabel}>
                            {tr('Call now', 'এখনই কল করুন')}
                          </span>
                          <span className={actionHint}>
                            {tr('fastest', 'সবচেয়ে দ্রুত')}
                          </span>
                        </a>
                      )}
                      {waLink && (
                        <a
                          href={waLink}
                          aria-label={tr(`WhatsApp — ${c.name} (opens in a new tab)`, `WhatsApp — ${c.name} (নতুন ট্যাবে খুলবে)`)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${actionBtn} border-glow-400/40 bg-glow-500/15 text-glow-300 hover:bg-glow-500/25`}
                        >
                          <span className={actionLabel}>WhatsApp ↗</span>
                          <span className={actionHint}>
                            {tr(
                              'opens app · you press send',
                              'অ্যাপ খুলবে · আপনি পাঠাবেন',
                            )}
                          </span>
                        </a>
                      )}
                      {smsLink && (
                        <a
                          href={smsLink}
                          aria-label={`SMS — ${c.name}`}
                          className={`${actionBtn} border-night-700 bg-night-800 text-mist-100 hover:bg-night-700`}
                        >
                          <span className={actionLabel}>SMS</span>
                          <span className={actionHint}>
                            {tr(
                              'opens app · you press send',
                              'অ্যাপ খুলবে · আপনি পাঠাবেন',
                            )}
                          </span>
                        </a>
                      )}
                      {mailtoLink && (
                        <>
                          <button
                            type="button"
                            disabled={
                              autoBusy || (includeLocation && locLoading)
                            }
                            onClick={() => void autoEmailOne(c)}
                            aria-label={tr(
                              `Auto email — ${c.name}`,
                              `স্বয়ংক্রিয় ইমেইল — ${c.name}`,
                            )}
                            className={`${actionBtn} border-glow-400/50 bg-glow-500/25 text-glow-300 hover:bg-glow-500/35 disabled:opacity-50`}
                          >
                            <span className={actionLabel}>
                              {autoState?.status === 'sending'
                                ? tr('Sending…', 'পাঠানো হচ্ছে…')
                                : includeLocation && locLoading
                                  ? tr('Waiting for GPS…', 'GPS-এর জন্য অপেক্ষা…')
                                  : tr('Auto email', 'স্বয়ংক্রিয় ইমেইল')}
                            </span>
                            <span className={actionHint}>
                              {tr(
                                'sends now · no app opens',
                                'এখনই পাঠায় · অ্যাপ খোলে না',
                              )}
                            </span>
                          </button>
                          <a
                            href={mailtoLink}
                            aria-label={tr(
                              `Email — ${c.name}`,
                              `ইমেইল — ${c.name}`,
                            )}
                            className={`${actionBtn} border-night-700 bg-night-800 text-mist-100 hover:bg-night-700`}
                          >
                            <span className={actionLabel}>
                              {tr('Email app', 'ইমেইল অ্যাপ')}
                            </span>
                            <span className={actionHint}>
                              {tr(
                                'opens app · you press send',
                                'অ্যাপ খুলবে · আপনি পাঠাবেন',
                              )}
                            </span>
                          </a>
                        </>
                      )}
                    </div>
                    {c.email && !isValidEmail(c.email) && (
                      <p className="mt-2 text-[13px] font-medium leading-relaxed text-rosesoft-300">
                        {tr(
                          `This email looks invalid (${c.email}), so email is unavailable for ${c.name}. Fix it in Settings or quick-add a corrected contact.`,
                          `এই ইমেইলটি সঠিক মনে হচ্ছে না (${c.email}), তাই ${c.name}-এর জন্য ইমেইল পাওয়া যাচ্ছে না। সেটিংসে ঠিক করুন অথবা সংশোধিত কন্টাক্ট দ্রুত যোগ করুন।`,
                        )}
                      </p>
                    )}
                    {autoState && (
                      <div
                        role="status"
                        className={`mt-2.5 rounded-xl border px-3 py-2.5 text-[13px] leading-relaxed text-mist-100 ${
                          autoState.status === 'sent'
                            ? 'border-glow-400/50 bg-glow-500/15'
                            : autoState.status === 'sending'
                              ? 'border-night-700 bg-night-900/60'
                              : 'border-rosesoft-300/50 bg-rosesoft-300/10'
                        }`}
                      >
                        <p>
                          <span aria-hidden="true" className="mr-1.5 font-bold">
                            {autoState.status === 'sent'
                              ? '✓'
                              : autoState.status === 'sending'
                                ? '…'
                                : '!'}
                          </span>
                          {tr(
                            autoEmailStatusText(c, autoState).en,
                            autoEmailStatusText(c, autoState).bn,
                          )}
                        </p>
                        {(autoState.status === 'failed' ||
                          autoState.status === 'activation-needed') && (
                          <button
                            type="button"
                            disabled={autoBusy}
                            onClick={() => void autoEmailOne(c)}
                            aria-label={
                              autoState.status === 'failed'
                                ? tr(
                                    `Try auto email again — ${c.name}`,
                                    `স্বয়ংক্রিয় ইমেইল আবার চেষ্টা করুন — ${c.name}`,
                                  )
                                : tr(
                                    `Send again after activation — ${c.name}`,
                                    `সক্রিয়করণের পর আবার পাঠান — ${c.name}`,
                                  )
                            }
                            className="mt-2 inline-flex min-h-11 items-center rounded-xl border border-glow-400/50 bg-glow-500/20 px-3.5 text-[13px] font-semibold text-glow-300 hover:bg-glow-500/30 disabled:opacity-50"
                          >
                            {autoState.status === 'failed'
                              ? tr(
                                  'Try auto email again',
                                  'স্বয়ংক্রিয় ইমেইল আবার চেষ্টা করুন',
                                )
                              : tr(
                                  'Send again after activation',
                                  'সক্রিয়করণের পর আবার পাঠান',
                                )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {emailContacts.length > 0 && (
            <div className="mt-3 rounded-2xl border border-night-700/80 bg-night-950/50 p-3">
              <h4 className="mb-2 text-sm font-semibold text-mist-100">
                {tr('How Auto email works', 'স্বয়ংক্রিয় ইমেইল যেভাবে কাজ করে')}
              </h4>
              {workerEmailConfigured && user ? (
                <p className="text-[13px] leading-relaxed text-mist-300">
                  {tr(
                    'Auto email sends through Cloudflare and the free Brevo email service, which process the recipient address and message — no email app opens. It is only shown as sent when Brevo confirms it accepted the email. If it cannot be confirmed, use WhatsApp, SMS, Call, or Email app instead.',
                    'স্বয়ংক্রিয় ইমেইল Cloudflare ও ফ্রি Brevo ইমেইল সেবার মাধ্যমে পাঠানো হয়, যারা প্রাপকের ঠিকানা ও বার্তা প্রক্রিয়া করে — কোনো ইমেইল অ্যাপ খোলে না। Brevo ইমেইলটি গ্রহণ করেছে নিশ্চিত করলেই কেবল পাঠানো হয়েছে বলে দেখানো হয়। নিশ্চিত না হলে WhatsApp, SMS, কল বা ইমেইল অ্যাপ ব্যবহার করুন।',
                  )}
                </p>
              ) : emailJsConfigured ? (
                <p className="text-[13px] leading-relaxed text-mist-300">
                  {tr(
                    'Auto email sends through the configured EmailJS service — no email app opens. It is only shown as sent when EmailJS confirms. If it cannot be confirmed, use WhatsApp, SMS, Call, or Email app instead.',
                    'স্বয়ংক্রিয় ইমেইল কনফিগার করা EmailJS সেবার মাধ্যমে পাঠানো হয় — কোনো ইমেইল অ্যাপ খোলে না। EmailJS নিশ্চিত করলেই কেবল পাঠানো হয়েছে বলে দেখানো হয়। নিশ্চিত না হলে WhatsApp, SMS, কল বা ইমেইল অ্যাপ ব্যবহার করুন।',
                  )}
                </p>
              ) : (
                <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-mist-300">
                  <li>
                    {tr(
                      'Tap Auto email: it sends straight away through FormSubmit (a third-party service) — no email app opens. Your message, and location only if you ticked it above, passes through formsubmit.co.',
                      'স্বয়ংক্রিয় ইমেইল ট্যাপ করুন: এটি FormSubmit (একটি তৃতীয়-পক্ষের সেবা) দিয়ে সরাসরি পাঠানো হয় — কোনো ইমেইল অ্যাপ খোলে না। আপনার বার্তা, এবং উপরে টিক দিলে তবেই লোকেশন, formsubmit.co হয়ে যায়।',
                    )}
                  </li>
                  <li>
                    {tr(
                      'The first time for each person, FormSubmit emails them an activation link instead of your message. They must open it (check Spam/Promotions) and tap “Activate Form” once. Until then, your message is not delivered.',
                      'প্রতিটি ব্যক্তির ক্ষেত্রে প্রথমবার FormSubmit আপনার বার্তার বদলে তাঁকে একটি সক্রিয়করণ লিংক পাঠায়। তাঁকে সেটি খুলে (Spam/Promotions-ও দেখুন) একবার “Activate Form”-এ ট্যাপ করতে হবে। ততক্ষণ আপনার বার্তা পৌঁছায় না।',
                    )}
                  </li>
                  <li>
                    {tr(
                      'After they activate, tap Auto email / Send again here. It is only shown as “confirmed sent” when FormSubmit confirms — anything else means use WhatsApp, SMS, Call or Email app.',
                      'তিনি সক্রিয় করার পর এখানে স্বয়ংক্রিয় ইমেইল / আবার পাঠান ট্যাপ করুন। FormSubmit নিশ্চিত করলেই কেবল “পাঠানো নিশ্চিত” দেখানো হয় — অন্য কিছু মানে WhatsApp, SMS, কল বা ইমেইল অ্যাপ ব্যবহার করুন।',
                    )}
                  </li>
                </ol>
              )}
              {hasAutoEmailResults && (
                <p
                  role="status"
                  className="mt-3 text-[13px] font-medium text-mist-100"
                >
                  {tr(
                    `Auto email results: ${autoEmailCounts.sent} confirmed sent · ${autoEmailCounts.activation} waiting for activation · ${autoEmailCounts.failed} not confirmed.`,
                    `স্বয়ংক্রিয় ইমেইলের ফলাফল: ${autoEmailCounts.sent}টি পাঠানো নিশ্চিত · ${autoEmailCounts.activation}টি সক্রিয়করণের অপেক্ষায় · ${autoEmailCounts.failed}টি নিশ্চিত নয়।`,
                  )}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={
                    autoEmailAllSending || (includeLocation && locLoading)
                  }
                  onClick={() => void autoEmailAll()}
                  aria-label={tr(
                    `Auto email all — ${emailContacts.map((c) => c.name).join(', ')}`,
                    `সবাইকে স্বয়ংক্রিয় ইমেইল করুন — ${emailContacts.map((c) => c.name).join(', ')}`,
                  )}
                  className="inline-flex min-h-11 items-center rounded-xl border border-glow-400/50 bg-glow-500/25 px-3.5 text-[13px] font-semibold text-glow-300 hover:bg-glow-500/35 disabled:opacity-50"
                >
                  {autoEmailAllSending
                    ? tr('Sending auto emails…', 'স্বয়ংক্রিয় ইমেইল পাঠানো হচ্ছে…')
                    : tr(
                        `Auto email all (${emailContacts.length})`,
                        `সবাইকে স্বয়ংক্রিয় ইমেইল করুন (${emailContacts.length})`,
                      )}
                </button>
                {failedEmailContacts.length > 0 && (
                  <button
                    type="button"
                    disabled={autoEmailAllSending}
                    onClick={() => void runAutoEmail(failedEmailContacts)}
                    aria-label={tr(
                      `Retry failed auto emails — ${failedEmailContacts.map((c) => c.name).join(', ')}`,
                      `ব্যর্থ স্বয়ংক্রিয় ইমেইল আবার চেষ্টা করুন — ${failedEmailContacts.map((c) => c.name).join(', ')}`,
                    )}
                    className="inline-flex min-h-11 items-center rounded-xl border border-night-700 bg-night-800 px-3.5 text-[13px] font-semibold text-mist-100 hover:bg-night-700 disabled:opacity-50"
                  >
                    {tr(
                      `Retry failed (${failedEmailContacts.length})`,
                      `ব্যর্থগুলো আবার চেষ্টা করুন (${failedEmailContacts.length})`,
                    )}
                  </button>
                )}
              </div>
            </div>
          )}
        </Card>

        {statusMsg && (
          <p
            role="status"
            className="mb-3 rounded-xl border border-glow-400/40 bg-glow-500/10 px-3 py-2.5 text-sm font-medium text-mist-100"
          >
            {tr(statusMsg.en, statusMsg.bn)}
          </p>
        )}

        <p className="mb-2 text-[13px] leading-relaxed text-mist-300">
          {tr(
            'Share, Copy and Email app open another app — nothing is sent until you press send there.',
            'শেয়ার, কপি ও ইমেইল অ্যাপ অন্য অ্যাপ খোলে — সেখানে পাঠানোর বোতাম না টিপলে কিছুই পাঠানো হয় না।',
          )}
        </p>
        <div className="flex flex-col gap-2">
          <PrimaryButton onClick={() => void shareNative()}>
            <span className="inline-flex items-center justify-center gap-2">
              <IconSend className="h-4 w-4" />
              {tr('Share to any app', 'যেকোনো অ্যাপে শেয়ার করুন')}
            </span>
          </PrimaryButton>
          <div className="grid grid-cols-2 gap-2">
            <GhostButton onClick={() => void copyMessage()}>
              {tr('Copy message', 'বার্তা কপি করুন')}
            </GhostButton>
            {mailtoAll ? (
              <a
                href={mailtoAll}
                aria-label={tr(
                  `Email all — ${emailContacts.map((c) => c.name).join(', ')}`,
                  `সবাইকে ইমেইল করুন — ${emailContacts.map((c) => c.name).join(', ')}`,
                )}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-glow-400/35 bg-glow-500/15 px-4 py-2.5 text-center text-sm font-semibold text-glow-300 hover:bg-glow-500/25"
              >
                {tr(
                  'Email all (opens email app)',
                  'সবাইকে ইমেইল (ইমেইল অ্যাপ খুলবে)',
                )}
              </a>
            ) : (
              <GhostButton onClick={onClose}>
                {tr('Close', 'বন্ধ করুন')}
              </GhostButton>
            )}
          </div>
          {mailtoAll && (
            <GhostButton onClick={onClose}>
              {tr('Close', 'বন্ধ করুন')}
            </GhostButton>
          )}
        </div>
      </section>
    </div>
  );
}
