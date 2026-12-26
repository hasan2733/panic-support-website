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
  sendAutoEmail,
  sendAutoEmailToContacts,
  type AutoEmailResult,
} from '../lib/reachOut';
import { PANIC_SYMPTOMS, symptomBn } from '../data/symptoms';
import { Card, Field, GhostButton, PrimaryButton } from './ui';
import { useLanguage } from '../i18n/LanguageContext';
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
  | { status: 'failed' };

const toUiState = (result: AutoEmailResult): AutoEmailUiState =>
  result.status === 'sent'
    ? { status: 'sent', provider: result.provider }
    : result.status === 'activation-needed'
      ? { status: 'activation-needed' }
      : { status: 'failed' };

export function EmergencyNotification({
  onClose,
  onOpenSettings,
}: {
  onClose: () => void;
  onOpenSettings?: () => void;
}) {
  const { user } = useAuth();
  const { tr, language } = useLanguage();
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
  });

  const autoEmailOne = async (contact: TrustedContact) => {
    if (!isValidEmail(contact.email)) return;
    if (autoEmailState[contact.id]?.status === 'sending') return;
    setAutoEmailState((prev) => ({
      ...prev,
      [contact.id]: { status: 'sending' },
    }));
    const result = await sendAutoEmail({
      ...autoEmailInput(contact),
      toEmail: contact.email!,
      toName: contact.name,
    });
    setAutoEmailState((prev) => ({ ...prev, [contact.id]: toUiState(result) }));
  };

  const autoEmailAll = async () => {
    if (autoEmailAllSending || emailContacts.length === 0) return;
    setAutoEmailAllSending(true);
    setAutoEmailState((prev) => {
      const next = { ...prev };
      for (const c of emailContacts) next[c.id] = { status: 'sending' };
      return next;
    });
    try {
      const results = await sendAutoEmailToContacts(
        emailContacts,
        autoEmailInput,
      );
      setAutoEmailState((prev) => {
        const next = { ...prev };
        for (const r of results) next[r.contactId] = toUiState(r.result);
        return next;
      });
    } finally {
      setAutoEmailAllSending(false);
    }
  };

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
          en: `Not delivered yet: ${contact.name} must open the FormSubmit activation email in their inbox and tap “Activate Form”, then you send again. If this is urgent, use WhatsApp, SMS or Call now.`,
          bn: `এখনো পৌঁছায়নি: ${contact.name}-কে তাঁর ইনবক্সে FormSubmit-এর সক্রিয়করণ ইমেইল খুলে “Activate Form”-এ ট্যাপ করতে হবে, তারপর আবার পাঠান। জরুরি হলে এখন WhatsApp, SMS বা কল ব্যবহার করুন।`,
        };
      case 'failed':
        return {
          en: `Auto email to ${contact.name} could not be confirmed, so it is not counted as sent. Use WhatsApp, SMS, Call, or the Email app button instead.`,
          bn: `${contact.name}-এর কাছে স্বয়ংক্রিয় ইমেইল নিশ্চিত করা যায়নি, তাই এটি পাঠানো হয়েছে বলে ধরা হচ্ছে না। এর বদলে WhatsApp, SMS, কল বা ইমেইল অ্যাপের বোতাম ব্যবহার করুন।`,
        };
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
      await navigator.clipboard.writeText(preparedMessage);
      setStatusMsg({
        en: 'Message copied — paste it into any app.',
        bn: 'বার্তা কপি হয়েছে — যেকোনো অ্যাপে বসিয়ে দিন।',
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
            <p className="mt-1 text-xs leading-relaxed text-mist-500">
              {tr(
                'One tap to call, WhatsApp, SMS, share, or auto-email someone you trust — works even without GPS. Location is only included if you tick it below.',
                'এক ট্যাপে বিশ্বস্ত কারো কাছে কল, WhatsApp, SMS, শেয়ার বা স্বয়ংক্রিয় ইমেইল করুন — GPS ছাড়াও কাজ করে। নিচে টিক দিলেই কেবল লোকেশন যোগ হবে।',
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

        {/* 1. Saved Relatives & Friends */}
        <Card className="mb-4 !p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-medium text-mist-100">
              <IconHeart className="h-4 w-4 text-rosesoft-300" />
              {tr('Your trusted people', 'আপনার বিশ্বস্ত মানুষজন')}
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAddingContact((v) => !v)}
                className="rounded-full border border-glow-400/35 bg-glow-500/15 px-3 py-1 text-xs font-semibold text-glow-300"
              >
                {addingContact
                  ? tr('Cancel', 'বাতিল')
                  : tr('+ Quick add', '+ দ্রুত যোগ করুন')}
              </button>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="text-xs font-medium text-mist-500 underline"
                >
                  {tr('Manage in Settings', 'সেটিংসে পরিচালনা করুন')}
                </button>
              )}
            </div>
          </div>

          {addingContact && (
            <div className="mb-4 rounded-2xl border border-night-700 bg-night-950/60 p-3">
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
                <p className="mt-2 text-xs text-rosesoft-300">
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
            <p className="text-xs text-mist-500">
              {tr('Loading contacts…', 'কন্টাক্ট লোড হচ্ছে…')}
            </p>
          ) : contacts.length === 0 ? (
            <p className="text-sm text-mist-300">
              {tr(
                'No contacts saved yet. Tap ',
                'এখনো কোনো কন্টাক্ট সংরক্ষিত নেই। আত্মীয় বা বন্ধুর ফোন/WhatsApp/ইমেইল সংরক্ষণ করতে উপরে ',
              )}
              <strong className="text-glow-300">
                {tr('+ Quick add', '+ দ্রুত যোগ করুন')}
              </strong>
              {tr(
                " above to save a relative or friend's phone/WhatsApp/email, or use Share / Copy below for any app.",
                ' ট্যাপ করুন, অথবা যেকোনো অ্যাপের জন্য নিচের শেয়ার / কপি ব্যবহার করুন।',
              )}
            </p>
          ) : (
            <div className="space-y-2.5">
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
                    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <span className="font-semibold text-mist-50">
                          {c.name}
                        </span>
                        {c.relation && (
                          <span className="ml-2 rounded-full border border-night-700 px-2 py-0.5 text-[11px] text-mist-500">
                            {c.relation}
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-mist-600">
                        {[c.phone, c.email].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    {c.message && (
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-night-700/60 bg-night-900/60 px-2.5 py-1.5 text-xs text-mist-300">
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
                          className="shrink-0 text-[11px] font-semibold text-glow-300 underline"
                        >
                          {tr('Edit before sending', 'পাঠানোর আগে সম্পাদনা করুন')}
                        </button>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {tel && (
                        <a
                          href={`tel:${tel}`}
                          aria-label={tr(
                            `Call now — ${c.name}`,
                            `এখনই কল করুন — ${c.name}`,
                          )}
                          className="inline-flex min-h-10 items-center rounded-xl border border-glow-400/40 bg-glow-500/20 px-3 text-xs font-semibold text-glow-300 hover:bg-glow-500/30"
                        >
                          {tr('Call now', 'এখনই কল করুন')}
                        </a>
                      )}
                      {waLink && (
                        <a
                          href={waLink}
                          aria-label={`WhatsApp — ${c.name}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-10 items-center rounded-xl border border-glow-400/35 bg-glow-500/10 px-3 text-xs font-semibold text-glow-300 hover:bg-glow-500/20"
                        >
                          WhatsApp ↗
                        </a>
                      )}
                      {smsLink && (
                        <a
                          href={smsLink}
                          aria-label={`SMS — ${c.name}`}
                          className="inline-flex min-h-10 items-center rounded-xl border border-night-700 bg-night-800 px-3 text-xs font-semibold text-mist-100 hover:bg-night-700"
                        >
                          SMS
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
                            className="inline-flex min-h-10 items-center rounded-xl border border-glow-400/40 bg-glow-500/20 px-3 text-xs font-semibold text-glow-300 hover:bg-glow-500/30 disabled:opacity-50"
                          >
                            {autoState?.status === 'sending'
                              ? tr('Sending…', 'পাঠানো হচ্ছে…')
                              : includeLocation && locLoading
                                ? tr('Waiting for GPS…', 'GPS-এর জন্য অপেক্ষা…')
                                : tr('Auto email', 'স্বয়ংক্রিয় ইমেইল')}
                          </button>
                          <a
                            href={mailtoLink}
                            aria-label={tr(
                              `Email — ${c.name}`,
                              `ইমেইল — ${c.name}`,
                            )}
                            className="inline-flex min-h-10 items-center rounded-xl border border-night-700 bg-night-800 px-3 text-xs font-semibold text-mist-100 hover:bg-night-700"
                          >
                            {tr('Email app', 'ইমেইল অ্যাপ')}
                          </a>
                        </>
                      )}
                    </div>
                    {c.email && !isValidEmail(c.email) && (
                      <p className="mt-2 text-xs text-rosesoft-300">
                        {tr(
                          `This email looks invalid (${c.email}), so email is unavailable for ${c.name}. Fix it in Settings or quick-add a corrected contact.`,
                          `এই ইমেইলটি সঠিক মনে হচ্ছে না (${c.email}), তাই ${c.name}-এর জন্য ইমেইল পাওয়া যাচ্ছে না। সেটিংসে ঠিক করুন অথবা সংশোধিত কন্টাক্ট দ্রুত যোগ করুন।`,
                        )}
                      </p>
                    )}
                    {autoState && (
                      <p
                        role="status"
                        className={`mt-2 text-xs font-medium ${
                          autoState.status === 'sent'
                            ? 'text-glow-300'
                            : autoState.status === 'sending'
                              ? 'text-mist-300'
                              : 'text-rosesoft-300'
                        }`}
                      >
                        {tr(
                          autoEmailStatusText(c, autoState).en,
                          autoEmailStatusText(c, autoState).bn,
                        )}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {emailContacts.length > 0 && (
            <div className="mt-3 rounded-2xl border border-night-700/80 bg-night-950/50 p-3">
              <p className="text-xs leading-relaxed text-mist-500">
                {emailJsConfigured
                  ? tr(
                      'Auto email sends through the configured EmailJS service — no email app opens. It is only shown as sent when EmailJS confirms. If it cannot be confirmed, use WhatsApp, SMS, Call, or Email app instead.',
                      'স্বয়ংক্রিয় ইমেইল কনফিগার করা EmailJS সেবার মাধ্যমে পাঠানো হয় — কোনো ইমেইল অ্যাপ খোলে না। EmailJS নিশ্চিত করলেই কেবল পাঠানো হয়েছে বলে দেখানো হয়। নিশ্চিত না হলে WhatsApp, SMS, কল বা ইমেইল অ্যাপ ব্যবহার করুন।',
                    )
                  : tr(
                      'Auto email sends through FormSubmit (a third-party service) — no email app opens, and your message (plus location only if you tick it below) passes through formsubmit.co. The first time for each person, FormSubmit emails them an activation link instead of your message: they must tap “Activate Form” once, then you send again. It is only shown as sent when FormSubmit confirms.',
                      'স্বয়ংক্রিয় ইমেইল FormSubmit (একটি তৃতীয়-পক্ষের সেবা) দিয়ে পাঠানো হয় — কোনো ইমেইল অ্যাপ খোলে না, এবং আপনার বার্তা (নিচে টিক দিলে তবেই লোকেশনসহ) formsubmit.co হয়ে যায়। প্রতিটি ব্যক্তির ক্ষেত্রে প্রথমবার FormSubmit আপনার বার্তার বদলে তাঁকে একটি সক্রিয়করণ লিংক পাঠায়: তাঁকে একবার “Activate Form”-এ ট্যাপ করতে হবে, তারপর আবার পাঠান। FormSubmit নিশ্চিত করলেই কেবল পাঠানো হয়েছে বলে দেখানো হয়।',
                    )}
              </p>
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
                className="mt-2 inline-flex min-h-10 items-center rounded-xl border border-glow-400/40 bg-glow-500/20 px-3 text-xs font-semibold text-glow-300 hover:bg-glow-500/30 disabled:opacity-50"
              >
                {autoEmailAllSending
                  ? tr('Sending auto emails…', 'স্বয়ংক্রিয় ইমেইল পাঠানো হচ্ছে…')
                  : tr('Auto email all', 'সবাইকে স্বয়ংক্রিয় ইমেইল করুন')}
              </button>
            </div>
          )}
        </Card>

        {/* 2. One-Tap Situation Templates + Editable Message */}
        <Card className="mb-4 !p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-mist-500">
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
                className={`min-h-10 rounded-full border px-3 text-xs font-semibold ${
                  templateId === tpl.id
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-500 hover:text-mist-100'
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
              rows={3}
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

          <p className="mb-2 text-xs font-medium text-mist-500">
            {tr(
              "Add what you're feeling (optional):",
              'কেমন অনুভব করছেন যোগ করুন (ঐচ্ছিক):',
            )}
          </p>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {SYMPTOMS.map((symptom) => (
              <label
                key={symptom}
                className="flex cursor-pointer items-center gap-2 rounded-xl px-1 py-1 text-xs text-mist-300"
              >
                <input
                  type="checkbox"
                  checked={symptoms.includes(symptom)}
                  onChange={() => toggleSymptom(symptom)}
                />
                {tr(symptom, symptomDisplayBn(symptom))}
              </label>
            ))}
          </div>
        </Card>

        {/* 3. Optional Location Attachment */}
        <Card className="mb-4 !p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-mist-100">
              <input
                type="checkbox"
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
              className="text-xs font-medium text-glow-300 underline"
            >
              {locLoading
                ? tr('Detecting…', 'শনাক্ত করা হচ্ছে…')
                : tr('Refresh GPS', 'GPS রিফ্রেশ করুন')}
            </button>
          </div>
          {location && includeLocation && (
            <p className="mt-1.5 text-xs text-mist-500">
              {tr(
                `Ready: ${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)} (±${Math.round(location.accuracy)} m)`,
                `প্রস্তুত: ${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)} (±${Math.round(location.accuracy)} মি.)`,
              )}
            </p>
          )}
          {locationError && (
            <p className="mt-1.5 text-xs text-mist-500">
              {tr(locationError.en, locationError.bn)}
            </p>
          )}
        </Card>

        {statusMsg && (
          <p role="status" className="mb-3 text-sm font-medium text-glow-300">
            {tr(statusMsg.en, statusMsg.bn)}
          </p>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <GhostButton onClick={onClose}>{tr('Close', 'বন্ধ করুন')}</GhostButton>
          <GhostButton onClick={() => void copyMessage()}>
            {tr('Copy message', 'বার্তা কপি করুন')}
          </GhostButton>
          <PrimaryButton onClick={() => void shareNative()}>
            <span className="inline-flex items-center justify-center gap-2">
              <IconSend className="h-4 w-4" />
              {tr('Share to any app', 'যেকোনো অ্যাপে শেয়ার করুন')}
            </span>
          </PrimaryButton>
          {mailtoAll && (
            <a
              href={mailtoAll}
              aria-label={tr(
                `Email all — ${emailContacts.map((c) => c.name).join(', ')}`,
                `সবাইকে ইমেইল করুন — ${emailContacts.map((c) => c.name).join(', ')}`,
              )}
              className="inline-flex w-full items-center justify-center rounded-2xl border border-glow-400/35 bg-glow-500/15 px-4 py-3 text-sm font-semibold text-glow-300 hover:bg-glow-500/25"
            >
              {tr('Email all', 'সবাইকে ইমেইল করুন')}
            </a>
          )}
        </div>
      </section>
    </div>
  );
}
