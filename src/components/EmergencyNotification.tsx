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
  cleanWhatsAppDigits,
  loadTrustedContacts,
  saveTrustedContacts,
} from '../lib/trustedContacts';
import {
  DEFAULT_SUPPORT_MESSAGES,
  loadCustomSupportMessages,
} from '../lib/supportMessages';
import { PANIC_SYMPTOMS } from '../data/symptoms';
import { Card, Field, GhostButton, PrimaryButton } from './ui';
import { IconClose, IconGround, IconHeart, IconSend } from './icons';

const SYMPTOMS: string[] = [
  ...PANIC_SYMPTOMS,
  'Feeling detached or unreal',
  'Heavy sadness / exhaustion',
];

export function EmergencyNotification({
  onClose,
  onOpenSettings,
}: {
  onClose: () => void;
  onOpenSettings?: () => void;
}) {
  const { user } = useAuth();
  const dialogRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useModalDialog(dialogRef, onClose, titleRef);
  const uid = user?.uid ?? null;

  const [contacts, setContacts] = useState<TrustedContact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(true);
  const [customTemplates, setCustomTemplates] = useState<SupportMessageTemplate[]>([]);
  const [templateId, setTemplateId] = useState<string>(DEFAULT_SUPPORT_MESSAGES[0].id);
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [note, setNote] = useState<string>(DEFAULT_SUPPORT_MESSAGES[0].text);
  const [noteCustomized, setNoteCustomized] = useState(false);
  const [includeLocation, setIncludeLocation] = useState(false);
  const [location, setLocation] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number;
  } | null>(null);
  const [locationError, setLocationError] = useState('');
  const [locLoading, setLocLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Inline quick-add contact form
  const [addingContact, setAddingContact] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRelation, setNewRelation] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newMessage, setNewMessage] = useState('');
  const [addError, setAddError] = useState('');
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
      setLocationError('Location is not supported in this browser — you can still reach out normally.');
      return;
    }
    setLocLoading(true);
    setLocationError('');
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
            ? 'Location permission was skipped. You can still call or message normally.'
            : 'Could not detect GPS right now. You can still call or message normally.',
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
    allTemplates.find((t) => t.id === templateId) ?? DEFAULT_SUPPORT_MESSAGES[0];

  const senderName =
    user?.displayName || user?.email?.split('@')[0] || 'Your loved one';

  const preparedMessage = useMemo(
    () =>
      buildSupportMessage({
        senderName,
        templateLabel: activeTemplate.label,
        symptoms,
        note,
        location: includeLocation ? location : null,
      }),
    [activeTemplate.label, includeLocation, location, note, senderName, symptoms],
  );

  const messageForContact = (contact: TrustedContact): string => {
    if (!noteCustomized && contact.message?.trim()) {
      return buildSupportMessage({
        senderName,
        templateLabel: `Personal check-in for ${contact.name}`,
        symptoms,
        note: contact.message,
        location: includeLocation ? location : null,
      });
    }
    return preparedMessage;
  };

  const emailContacts = contacts.filter((c) => Boolean(c.email));
  const mailtoAll = useMemo(() => {
    if (emailContacts.length === 0) return '';
    return `mailto:${emailContacts.map((c) => c.email).join(',')}?subject=${encodeURIComponent(
      `Support check-in: ${activeTemplate.label}`,
    )}&body=${encodeURIComponent(preparedMessage)}`;
  }, [activeTemplate.label, emailContacts, preparedMessage]);

  const toggleSymptom = (symptom: string) => {
    setSymptoms((current) =>
      current.includes(symptom)
        ? current.filter((item) => item !== symptom)
        : [...current, symptom],
    );
  };

  const quickAdd = async () => {
    setAddError('');
    if (!newName.trim()) {
      setAddError('Enter a name (for example: Mom or Best Friend).');
      return;
    }
    if (!newPhone.trim() && !newEmail.trim()) {
      setAddError('Add a phone/WhatsApp number or an email address.');
      return;
    }
    if (newEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim())) {
      setAddError('That email address does not look valid.');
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
      setAddError('Could not save contact right now. Try again.');
    } finally {
      setSavingContact(false);
    }
  };

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(preparedMessage);
      setStatusMsg('Message copied — paste it into any app.');
    } catch {
      setStatusMsg('Could not copy automatically. You can select and copy the text.');
    }
  };

  const shareNative = async () => {
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      try {
        await navigator.share({
          title: `Support check-in (${activeTemplate.label})`,
          text: preparedMessage,
        });
        setStatusMsg('Share sheet opened.');
        return;
      } catch {
        /* user cancelled or share unavailable */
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
              Trusted circle
            </p>
            <h2 ref={titleRef} id="emergency-title" tabIndex={-1} className="font-display text-2xl text-mist-50 outline-none">
              Reach a relative or friend
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-mist-500">
              One tap to call, WhatsApp, SMS, share, or email someone you trust — works even without GPS.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close support outreach"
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
              Your trusted people
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAddingContact((v) => !v)}
                className="rounded-full border border-glow-400/35 bg-glow-500/15 px-3 py-1 text-xs font-semibold text-glow-300"
              >
                {addingContact ? 'Cancel' : '+ Quick add'}
              </button>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="text-xs font-medium text-mist-500 underline"
                >
                  Manage in Settings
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
                  placeholder="Name (e.g. Mom, Sara)"
                  aria-label="Contact name"
                />
                <input
                  value={newRelation}
                  onChange={(e) => setNewRelation(e.target.value)}
                  placeholder="Relation (e.g. Sister, Friend)"
                  aria-label="Relation"
                />
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="Phone / WhatsApp (+8801...)"
                  aria-label="Phone or WhatsApp number"
                />
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="Email (optional)"
                  aria-label="Email address"
                />
                <textarea
                  rows={2}
                  maxLength={500}
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder="Personal message for this person (optional)"
                  aria-label="Personal message for this contact"
                  className="sm:col-span-2"
                />
              </div>
              {addError && <p className="mt-2 text-xs text-rosesoft-300">{addError}</p>}
              <PrimaryButton
                onClick={() => void quickAdd()}
                disabled={savingContact}
                className="mt-3 !py-2.5 text-sm"
              >
                {savingContact ? 'Saving…' : 'Save trusted contact'}
              </PrimaryButton>
            </div>
          )}

          {contactsLoading ? (
            <p className="text-xs text-mist-500">Loading contacts…</p>
          ) : contacts.length === 0 ? (
            <p className="text-sm text-mist-300">
              No contacts saved yet. Tap <strong className="text-glow-300">+ Quick add</strong> above to save a relative or friend&apos;s phone/WhatsApp/email, or use Share / Copy below for any app.
            </p>
          ) : (
            <div className="space-y-2.5">
              {contacts.map((c) => {
                const tel = cleanTelNumber(c.phone);
                const wa = cleanWhatsAppDigits(c.phone);
                const encodedText = encodeURIComponent(messageForContact(c));
                return (
                  <div
                    key={c.id}
                    className="rounded-2xl border border-night-700/80 bg-night-950/50 p-3"
                  >
                    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <span className="font-semibold text-mist-50">{c.name}</span>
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
                            {!noteCustomized ? 'Auto-sending personal message: ' : 'Saved message: '}
                          </span>
                          {c.message}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setNote(c.message ?? '');
                            setNoteCustomized(true);
                          }}
                          aria-label={`Edit before sending — ${c.name}`}
                          className="shrink-0 text-[11px] font-semibold text-glow-300 underline"
                        >
                          Edit before sending
                        </button>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {tel && (
                        <a
                          href={`tel:${tel}`}
                          aria-label={`Call now — ${c.name}`}
                          className="inline-flex min-h-10 items-center rounded-xl border border-glow-400/40 bg-glow-500/20 px-3 text-xs font-semibold text-glow-300 hover:bg-glow-500/30"
                        >
                          Call now
                        </a>
                      )}
                      {wa && (
                        <a
                          href={`https://wa.me/${wa}?text=${encodedText}`}
                          aria-label={`WhatsApp — ${c.name}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-10 items-center rounded-xl border border-glow-400/35 bg-glow-500/10 px-3 text-xs font-semibold text-glow-300 hover:bg-glow-500/20"
                        >
                          WhatsApp ↗
                        </a>
                      )}
                      {tel && (
                        <a
                          href={`sms:${tel}?body=${encodedText}`}
                          aria-label={`SMS — ${c.name}`}
                          className="inline-flex min-h-10 items-center rounded-xl border border-night-700 bg-night-800 px-3 text-xs font-semibold text-mist-100 hover:bg-night-700"
                        >
                          SMS
                        </a>
                      )}
                      {c.email && (
                        <a
                          href={`mailto:${c.email}?subject=${encodeURIComponent(
                            `Support check-in: ${activeTemplate.label}`,
                          )}&body=${encodedText}`}
                          aria-label={`Email — ${c.name}`}
                          className="inline-flex min-h-10 items-center rounded-xl border border-night-700 bg-night-800 px-3 text-xs font-semibold text-mist-100 hover:bg-night-700"
                        >
                          Email
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* 2. One-Tap Situation Templates + Editable Message */}
        <Card className="mb-4 !p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-mist-500">
            Quick message template
          </p>
          <div className="mb-3 flex flex-wrap gap-2">
            {allTemplates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                aria-pressed={templateId === tpl.id}
                onClick={() => {
                  setTemplateId(tpl.id);
                  setNote(tpl.text);
                  setNoteCustomized(true);
                }}
                className={`min-h-10 rounded-full border px-3 text-xs font-semibold ${
                  templateId === tpl.id
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700 text-mist-500 hover:text-mist-100'
                }`}
              >
                {tpl.label}
              </button>
            ))}
          </div>

          <Field
            label="Message to send"
            hint={
              contacts.some((c) => c.message)
                ? noteCustomized
                  ? 'Using your selected message above for everyone.'
                  : 'People with a saved personal message will get theirs automatically unless you pick/type a message here.'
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
              placeholder="Write what you need right now…"
            />
          </Field>

          <p className="mb-2 text-xs font-medium text-mist-500">
            Add what you&apos;re feeling (optional):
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
                {symptom}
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
              Attach current GPS location (optional)
            </label>
            <button
              type="button"
              onClick={requestLocation}
              className="text-xs font-medium text-glow-300 underline"
            >
              {locLoading ? 'Detecting…' : 'Refresh GPS'}
            </button>
          </div>
          {location && includeLocation && (
            <p className="mt-1.5 text-xs text-mist-500">
              Ready: {location.latitude.toFixed(4)}, {location.longitude.toFixed(4)} (±
              {Math.round(location.accuracy)} m)
            </p>
          )}
          {locationError && (
            <p className="mt-1.5 text-xs text-mist-500">{locationError}</p>
          )}
        </Card>

        {statusMsg && (
          <p role="status" className="mb-3 text-sm font-medium text-glow-300">
            {statusMsg}
          </p>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <GhostButton onClick={onClose}>Close</GhostButton>
          <GhostButton onClick={() => void copyMessage()}>Copy message</GhostButton>
          <PrimaryButton onClick={() => void shareNative()}>
            <span className="inline-flex items-center justify-center gap-2">
              <IconSend className="h-4 w-4" />
              Share to any app
            </span>
          </PrimaryButton>
          {mailtoAll && (
            <a
              href={mailtoAll}
              aria-label={`Email all — ${emailContacts.map((c) => c.name).join(', ')}`}
              className="inline-flex w-full items-center justify-center rounded-2xl border border-glow-400/35 bg-glow-500/15 px-4 py-3 text-sm font-semibold text-glow-300 hover:bg-glow-500/25"
            >
              Email all
            </a>
          )}
        </div>
      </section>
    </div>
  );
}
