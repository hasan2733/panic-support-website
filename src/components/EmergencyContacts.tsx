/**
 * Emergency contacts + safety rules.
 *
 * Full mode (Settings / Reach): verified predefined helplines grouped
 * separately from the user's own contacts, tap-to-call, hide/restore
 * for predefined lines, add/edit/delete for own contacts, and the
 * safety-rules list. Compact mode (Panic Mode): tap-to-call only —
 * no forms, no editing in a crisis moment.
 *
 * All state comes from lib/emergencyContacts (single localStorage
 * source + change event), so every mounted copy stays in sync.
 * Language comes from useLanguage(); copy uses the tr(en, bn)
 * pattern used across the app.
 */
import { useEffect, useRef, useState } from 'react';
import { SAFETY_RULES, type Helpline } from '../data/helplines';
import { useLanguage } from '../i18n/LanguageContext';
import {
  addEmergencyContact,
  deleteEmergencyContact,
  hiddenPredefinedHelplines,
  isHelplineStale,
  hidePredefinedHelpline,
  emptyEmergencyContactsState,
  readEmergencyContactsState,
  restoreAllPredefinedHelplines,
  restorePredefinedHelpline,
  subscribeEmergencyContacts,
  telHref,
  updateEmergencyContact,
  visiblePredefinedHelplines,
  filterHelplinesByCategory,
  HELPLINE_FILTERS,
  type HelplineFilter,
  type EmergencyContact,
  type EmergencyContactError,
  type EmergencyContactsState,
} from '../lib/emergencyContacts';
import { helplineStatus } from '../lib/helplineHours';
import { Card, Field, GhostButton, PrimaryButton, SectionTitle, NewTabHint } from './ui';
import { useDirectoryOverrides } from '../hooks/useDirectoryOverrides';
import { applyHelplineOverrides } from '../lib/directoryProvenance';

const callLinkClass =
  'inline-flex min-h-12 w-full shrink-0 items-center justify-center rounded-full bg-glow-400 px-5 py-3 font-semibold text-on-accent hover:bg-glow-300 active:scale-[0.99] transition-transform sm:w-auto';

const smallButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-full border border-night-700/70 px-4 py-2 text-sm font-medium text-mist-300 hover:bg-night-850 hover:text-mist-100 active:scale-[0.99]';

function useEmergencyContactsState(
  includePersonal = true,
): EmergencyContactsState {
  const [state, setState] = useState<EmergencyContactsState>(() =>
    includePersonal
      ? readEmergencyContactsState()
      : emptyEmergencyContactsState(),
  );
  useEffect(() => {
    if (!includePersonal) {
      // PIN-lock / guest rendering of a signed-in account: personal
      // contacts are never read into state, only public helplines.
      setState(emptyEmergencyContactsState());
      return;
    }
    setState(readEmergencyContactsState());
    return subscribeEmergencyContacts(() =>
      setState(readEmergencyContactsState()),
    );
  }, [includePersonal]);
  return state;
}

/**
 * Copy-number button (#423): clipboard with honest feedback. Never
 * replaces the Call link; on failure it says so instead of faking
 * success. Works for helpline and own-contact cards.
 */
function CopyNumberButton({ phone, name }: { phone: string; name: string }) {
  const { tr } = useLanguage();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(phone);
      setState('copied');
    } catch {
      setState('failed');
    }
  };
  return (
    <span className="inline-flex flex-col items-stretch gap-1">
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={tr(
          `Copy number ${phone} for ${name}`,
          `নম্বর কপি করুন: ${name} ${phone}`,
        )}
        className={smallButtonClass}
      >
        {state === 'copied'
          ? tr('Copied', 'কপি হয়েছে')
          : tr('Copy number', 'নম্বর কপি করুন')}
      </button>
      <span role="status" aria-live="polite" className="text-center text-xs text-mist-400">
        {state === 'failed'
          ? tr(
              'Copy did not work — the number is shown above.',
              'কপি হয়নি — নম্বরটি ওপরে দেখানো আছে।',
            )
          : ''}
      </span>
    </span>
  );
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
function bnDigits(value: string): string {
  return value.replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
}

/**
 * Open/closed badge (#475): text first, never colour-only. Shown
 * only for verified structured hours; unknown hours get no badge.
 * A closed line stays visible and callable — the Call link below
 * is never disabled by this badge. 999 is 24h, so it never shows
 * a closed state.
 */
function HelplineHoursBadge({ helpline, now }: { helpline: Helpline; now: Date }) {
  const { tr } = useLanguage();
  const status = helplineStatus(helpline.structuredHours, now);
  if (!status) return null;
  const open = status.state === 'open';
  return (
    <span
      data-helpline-status={status.state}
      className={`mt-1.5 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
        open
          ? 'border-glow-400/50 text-glow-300'
          : 'border-rosesoft-300/40 text-rosesoft-300'
      }`}
    >
      <span aria-hidden="true">{open ? '●' : '○'}</span>
      {open
        ? tr('Open now', 'এখন খোলা আছে')
        : tr(
            `Closed now — opens ${status.opensAt}`,
            `এখন বন্ধ — ${bnDigits(status.opensAt)}-এ খুলবে`,
          )}
    </span>
  );
}

function HelplineRow({
  helpline,
  compact,
  now,
  onHide,
}: {
  helpline: Helpline;
  compact: boolean;
  now: Date;
  onHide?: (id: string) => void;
}) {
  const { language, tr } = useLanguage();
  const name = helpline.name[language];
  return (
    <li className="rounded-2xl border border-night-600/60 bg-night-900/40 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-mist-50">{name}</p>
          <p className="mt-0.5 text-lg font-semibold tracking-wide text-mist-100">
            {helpline.phone}
          </p>
          <HelplineHoursBadge helpline={helpline} now={now} />
          {!compact && (
            <>
              <p className="mt-1 text-sm leading-relaxed text-mist-400">
                {helpline.description[language]}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-mist-400">
                {helpline.hours[language]} · {helpline.cost[language]}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-mist-500">
                {tr(
                  `Last verified ${helpline.verifiedOn} · Source: `,
                  `সর্বশেষ যাচাই ${helpline.verifiedOn} · উৎস: `,
                )}
                <a
                  href={helpline.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center break-words underline decoration-mist-500 underline-offset-2 hover:text-mist-100"
                >
                  {helpline.sourceName[language]}
                 <NewTabHint /></a>
                {helpline.overrideApplied &&
                  tr(
                    ' · Updated after human review.',
                    ' · মানব পর্যালোচনার পর হালনাগাদ হয়েছে।',
                  )}
                {isHelplineStale(helpline.verifiedOn) &&
                  tr(
                    ' · This listing may be out of date — if it does not work, call 999.',
                    ' · এই তালিকা পুরনো হতে পারে — কাজ না করলে 999-এ কল করুন।',
                  )}
              </p>
            </>
          )}
          {compact && (
            <p className="mt-0.5 text-xs leading-relaxed text-mist-400">
              {helpline.hours[language]} · {helpline.cost[language]}
              {helpline.overrideApplied &&
                tr(
                  ` · Updated after human review, last verified ${helpline.verifiedOn}.`,
                  ` · মানব পর্যালোচনার পর হালনাগাদ, সর্বশেষ যাচাই ${helpline.verifiedOn}।`,
                )}
            </p>
          )}
        </div>
        <span className="flex w-full shrink-0 flex-col gap-2 sm:w-auto">
          <a
            href={telHref(helpline.tel)}
            aria-label={tr(
              `Call ${name} at ${helpline.phone}`,
              `${name} — ${helpline.phone} নম্বরে কল করুন`,
            )}
            className={callLinkClass}
          >
            {tr('Call', 'কল করুন')}
          </a>
          <CopyNumberButton phone={helpline.phone} name={name} />
        </span>
      </div>
      {!compact && onHide && (
        <button
          type="button"
          onClick={() => onHide(helpline.id)}
          aria-label={tr(
            `Hide from my list: ${name}`,
            `আমার তালিকা থেকে লুকান: ${name}`,
          )}
          className={`${smallButtonClass} mt-3`}
        >
          {tr('Hide from my list', 'আমার তালিকা থেকে লুকান')}
        </button>
      )}
    </li>
  );
}

function OwnContactRow({
  contact,
  compact,
  onEdit,
  onDelete,
}: {
  contact: EmergencyContact;
  compact: boolean;
  onEdit?: (contact: EmergencyContact) => void;
  onDelete?: (id: string) => void;
}) {
  const { tr } = useLanguage();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  return (
    <li className="rounded-2xl border border-night-600/60 bg-night-900/40 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-mist-50">{contact.name}</p>
          <p className="mt-0.5 text-lg font-semibold tracking-wide text-mist-100">
            {contact.phone}
          </p>
          {contact.note && (
            <p className="mt-1 text-sm leading-relaxed text-mist-400">
              {contact.note}
            </p>
          )}
        </div>
        <span className="flex w-full shrink-0 flex-col gap-2 sm:w-auto">
          <a
            href={telHref(contact.phone)}
            aria-label={tr(
              `Call ${contact.name} at ${contact.phone}`,
              `${contact.name} — ${contact.phone} নম্বরে কল করুন`,
            )}
            className={callLinkClass}
          >
            {tr('Call', 'কল করুন')}
          </a>
          <CopyNumberButton phone={contact.phone} name={contact.name} />
        </span>
      </div>
      {!compact && onEdit && onDelete && (
        <div className="mt-3 flex flex-wrap gap-2">
          {confirmingDelete ? (
            <>
              <span className="inline-flex min-h-11 items-center text-sm text-mist-300">
                {tr(`Delete ${contact.name}?`, `${contact.name} মুছে ফেলবেন?`)}
              </span>
              <button
                type="button"
                onClick={() => onDelete(contact.id)}
                className="inline-flex min-h-11 items-center justify-center rounded-full border border-rosesoft-300/40 px-4 py-2 text-sm font-medium text-rosesoft-300 hover:bg-rosesoft-300/10"
              >
                {tr('Yes, delete', 'হ্যাঁ, মুছুন')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className={smallButtonClass}
              >
                {tr('Keep', 'রাখুন')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onEdit(contact)}
                aria-label={tr(
                  `Edit ${contact.name}`,
                  `${contact.name} সম্পাদনা করুন`,
                )}
                className={smallButtonClass}
              >
                {tr('Edit', 'সম্পাদনা')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                aria-label={tr(`Delete ${contact.name}`, `${contact.name} মুছুন`)}
                className={smallButtonClass}
              >
                {tr('Delete', 'মুছুন')}
              </button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

export function SafetyRulesList({ compact = false }: { compact?: boolean }) {
  const { language, tr } = useLanguage();
  return (
    <div>
      <h3 className="mb-3 font-display text-lg text-mist-50">
        {tr('Safety rules', 'নিরাপত্তার নিয়ম')}
      </h3>
      <ol className={compact ? 'space-y-3' : 'grid gap-3 lg:grid-cols-2'}>
        {SAFETY_RULES.map((rule, index) => (
          <li
            key={rule.id}
            className="rounded-2xl border border-night-600/60 bg-night-900/40 p-4"
          >
            <p className="font-medium text-mist-50">
              {index + 1}. {rule.title[language]}
            </p>
            <p className="mt-1 text-sm leading-relaxed text-mist-400">
              {rule.body[language]}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function EmergencyContacts({
  compact = false,
  showSafetyRules = true,
  hidePersonalContacts = false,
}: {
  /** Tap-to-call only (Panic Mode). No forms or editing. */
  compact?: boolean;
  showSafetyRules?: boolean;
  /**
   * Public helplines only: never read or show the account's own
   * contacts (PIN-lock / verify-email / guest view of a signed-in
   * account on a shared or locked phone).
   */
  hidePersonalContacts?: boolean;
}) {
  const { language, tr } = useLanguage();
  const state = useEmergencyContactsState(!hidePersonalContacts);
  const [categoryFilter, setCategoryFilter] =
    useState<HelplineFilter>('all');
  // Approved directory overrides (#394): phone + provenance only,
  // 999/Kaan guards in the lib; guests/offline fall back to the
  // verified built-in entries with identical crisis numbers.
  const directoryOverrides = useDirectoryOverrides();
  const visibleAll = applyHelplineOverrides(
    visiblePredefinedHelplines(state),
    directoryOverrides,
  );
  // Recompute open/closed badges every minute (#475).
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const visible = compact
    ? visibleAll
    : filterHelplinesByCategory(visibleAll, categoryFilter);
  const hidden = applyHelplineOverrides(
    hiddenPredefinedHelplines(state),
    directoryOverrides,
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formNote, setFormNote] = useState('');
  const [formError, setFormError] = useState('');
  // Which field the error belongs to, so it can be announced with that
  // field (aria-invalid + aria-describedby via Field) and focus moved to
  // it. Null for errors that are not about one field (e.g. delete).
  const [formErrorField, setFormErrorField] = useState<
    'name' | 'phone' | 'note' | null
  >(null);
  const [formMsg, setFormMsg] = useState('');
  const nameInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const noteInputRef = useRef<HTMLInputElement>(null);

  const errorText = (error: EmergencyContactError): string => {
    switch (error) {
      case 'name-required':
        return tr('Enter a name first.', 'প্রথমে নাম লিখুন।');
      case 'name-too-long':
        return tr('That name is too long.', 'নামটি খুব লম্বা।');
      case 'phone-required':
        return tr('Enter a phone number first.', 'প্রথমে ফোন নম্বর লিখুন।');
      case 'phone-invalid':
        return tr(
          'That phone number does not look dialable. Use digits, spaces, dashes, and a leading + if needed.',
          'ফোন নম্বরটি ডায়াল করার মতো মনে হচ্ছে না। অঙ্ক, স্পেস, ড্যাশ এবং প্রয়োজনে শুরুতে + ব্যবহার করুন।',
        );
      case 'note-too-long':
        return tr('That note is too long.', 'নোটটি খুব লম্বা।');
      case 'duplicate-phone':
        return tr(
          'That number is already in your contacts.',
          'এই নম্বরটি ইতিমধ্যে আপনার যোগাযোগে আছে।',
        );
      case 'not-found':
        return tr(
          'That contact is no longer there. The list has been refreshed.',
          'সেই যোগাযোগটি আর নেই। তালিকা হালনাগাদ হয়েছে।',
        );
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setFormName('');
    setFormPhone('');
    setFormNote('');
    setFormError('');
    setFormErrorField(null);
  };

  const startEdit = (contact: EmergencyContact) => {
    setEditingId(contact.id);
    setFormName(contact.name);
    setFormPhone(contact.phone);
    setFormNote(contact.note ?? '');
    setFormError('');
    setFormErrorField(null);
    setFormMsg('');
  };

  const submitForm = () => {
    const input = { name: formName, phone: formPhone, note: formNote };
    const result = editingId
      ? updateEmergencyContact(editingId, input)
      : addEmergencyContact(input);
    if (!result.ok) {
      setFormError(errorText(result.error));
      const field =
        result.error === 'name-required' || result.error === 'name-too-long'
          ? 'name'
          : result.error === 'note-too-long'
            ? 'note'
            : result.error === 'not-found'
              ? null
              : 'phone';
      setFormErrorField(field);
      setFormMsg('');
      // Move focus to the offending field; Field announces the error
      // through aria-describedby when the field is focused.
      (field === 'name'
        ? nameInputRef
        : field === 'note'
          ? noteInputRef
          : field === 'phone'
            ? phoneInputRef
            : null
      )?.current?.focus();
      return;
    }
    setFormMsg(
      editingId
        ? tr('Contact updated.', 'যোগাযোগ হালনাগাদ হয়েছে।')
        : tr('Contact added.', 'যোগাযোগ যোগ হয়েছে।'),
    );
    resetForm();
  };

  const removeContact = (id: string) => {
    const result = deleteEmergencyContact(id);
    if (!result.ok) {
      setFormError(errorText(result.error));
      setFormErrorField(null);
      return;
    }
    if (editingId === id) resetForm();
    setFormMsg(tr('Contact deleted.', 'যোগাযোগ মুছে ফেলা হয়েছে।'));
  };

  const groups = (
    <>
      <div>
        <h3 className="mb-3 font-display text-lg text-mist-50">
          {tr('Helplines in Bangladesh', 'বাংলাদেশের হেল্পলাইন')}
        </h3>
        {!compact && visibleAll.length > 0 && (
          <div
            className="mb-3 flex flex-wrap gap-1.5"
            role="group"
            aria-label={tr('Filter helplines by category', 'ধরন অনুযায়ী হেল্পলাইন বাছুন')}
          >
            {HELPLINE_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={categoryFilter === f.value}
                onClick={() => setCategoryFilter(f.value)}
                className={`inline-flex min-h-11 items-center rounded-full border px-3.5 text-sm font-medium ${
                  categoryFilter === f.value
                    ? 'border-glow-400 bg-glow-500/20 text-glow-300'
                    : 'border-night-700/70 text-mist-300 hover:bg-night-850 hover:text-mist-100'
                }`}
              >
                {language === 'bn' ? f.bn : f.en}
              </button>
            ))}
          </div>
        )}
        {visible.length === 0 ? (
          <p className="text-sm leading-relaxed text-mist-400">
            {tr(
              'You have hidden every helpline. You can restore them below — 999 still works from your phone keypad.',
              'আপনি সব হেল্পলাইন লুকিয়েছেন। নিচে থেকে ফিরিয়ে আনতে পারেন — ফোনের কিপ্যাড থেকে 999 এখনও কাজ করে।',
            )}
          </p>
        ) : (
          <>
            <ul className={compact ? 'space-y-3' : 'grid gap-3 lg:grid-cols-2'}>
              {visible.map((helpline) => (
                <HelplineRow
                  key={helpline.id}
                  helpline={helpline}
                  compact={compact}
                  now={now}
                  onHide={compact ? undefined : hidePredefinedHelpline}
                />
              ))}
            </ul>
            {!compact &&
              categoryFilter !== 'all' &&
              visible.every((h) => h.id === 'bd-999') && (
                <p className="mt-3 text-sm leading-relaxed text-mist-400">
                  {tr(
                    'No helpline in this category is showing right now. 999 above always works — or choose All to see every line.',
                    'এই ধরনের কোনো হেল্পলাইন এখন দেখাচ্ছে না। উপরের 999 সবসময় কাজ করে — অথবা সব লাইন দেখতে “সব” বাছুন।',
                  )}
                </p>
              )}
          </>
        )}
        {!compact && hidden.length > 0 && (
          <div className="mt-4 rounded-2xl border border-dashed border-night-600/70 p-4">
            <p className="text-sm font-medium text-mist-300">
              {tr('Hidden helplines', 'লুকানো হেল্পলাইন')}
            </p>
            <ul className="mt-2 space-y-2">
              {hidden.map((helpline) => (
                <li
                  key={helpline.id}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="text-sm text-mist-400">
                    {helpline.name[language]} · {helpline.phone}
                  </span>
                  <button
                    type="button"
                    onClick={() => restorePredefinedHelpline(helpline.id)}
                    aria-label={tr(
                      `Restore ${helpline.name.en}`,
                      `${helpline.name.bn} ফিরিয়ে আনুন`,
                    )}
                    className={smallButtonClass}
                  >
                    {tr('Restore', 'ফিরিয়ে আনুন')}
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <GhostButton onClick={restoreAllPredefinedHelplines}>
                {tr('Restore all helplines', 'সব হেল্পলাইন ফিরিয়ে আনুন')}
              </GhostButton>
            </div>
          </div>
        )}
        {/* Directory footer (#424): newest verification date across
            the listed helplines, so staleness is visible at a glance. */}
        {visibleAll.length > 0 && (
          <p className="mt-4 text-xs leading-relaxed text-mist-500">
            {tr(
              `Helpline directory last verified ${[...visibleAll.map((h) => h.verifiedOn)].sort()[
                visibleAll.length - 1
              ]}. Hours and charges can change — if a line is closed or unanswered, call 999.`,
              `হেল্পলাইন তালিকা সর্বশেষ যাচাই ${[...visibleAll.map((h) => h.verifiedOn)].sort()[
                visibleAll.length - 1
              ]}। সময় ও চার্জ বদলাতে পারে — কোনো লাইন বন্ধ থাকলে বা না ধরলে 999-এ কল করুন।`,
            )}
          </p>
        )}
      </div>

      {!hidePersonalContacts && (
      <div className="mt-8">
        <h3 className="mb-3 font-display text-lg text-mist-50">
          {tr('My contacts', 'আমার যোগাযোগ')}
        </h3>
        {state.contacts.length === 0 ? (
          <p className="text-sm leading-relaxed text-mist-400">
            {compact
              ? tr(
                  'No personal contacts saved yet. Add them in Settings while you feel calm.',
                  'এখনও ব্যক্তিগত যোগাযোগ সংরক্ষিত নেই। শান্ত থাকা অবস্থায় সেটিংস থেকে যোগ করুন।',
                )
              : tr(
                  'No personal contacts yet.',
                  'এখনও ব্যক্তিগত যোগাযোগ নেই।',
                )}
          </p>
        ) : (
          <ul className={compact ? 'space-y-3' : 'grid gap-3 lg:grid-cols-2'}>
            {state.contacts.map((contact) => (
              <OwnContactRow
                key={contact.id}
                contact={contact}
                compact={compact}
                onEdit={compact ? undefined : startEdit}
                onDelete={compact ? undefined : removeContact}
              />
            ))}
          </ul>
        )}
      </div>
      )}
    </>
  );

  if (compact) {
    return (
      <div>
        <p className="mb-4 text-sm leading-relaxed text-mist-400">
          {tr(
            'In immediate danger, call 999 first. If a line is closed or unanswered, call a trusted person or 999 instead of waiting.',
            'সরাসরি বিপদে প্রথমে 999-এ কল করুন। কোনো লাইন বন্ধ থাকলে বা না ধরলে অপেক্ষা না করে বিশ্বস্ত কাউকে বা 999-এ কল করুন।',
          )}
        </p>
        {groups}
        {showSafetyRules && (
          <div className="mt-8">
            <SafetyRulesList compact />
          </div>
        )}
      </div>
    );
  }

  return (
    <Card>
      <SectionTitle
        sub={tr(
          'Verified helplines plus your own people, one tap away. Hours and charges are labelled as checked; if a line is closed or unanswered, call 999 or a trusted person.',
          'যাচাই করা হেল্পলাইন আর আপনার নিজের মানুষ — এক ট্যাপেই। সময় ও চার্জ যাচাই অনুযায়ী লেখা; কোনো লাইন বন্ধ থাকলে বা না ধরলে 999 বা বিশ্বস্ত কাউকে কল করুন।',
        )}
      >
        {tr('Emergency contacts', 'জরুরি যোগাযোগ')}
      </SectionTitle>

      {groups}

      <form
        noValidate
        className="mt-8"
        onSubmit={(event) => {
          event.preventDefault();
          submitForm();
        }}
      >
        <h3 className="mb-3 font-display text-lg text-mist-50">
          {editingId
            ? tr('Edit contact', 'যোগাযোগ সম্পাদনা')
            : tr('Add my contact', 'আমার যোগাযোগ যোগ করুন')}
        </h3>
        <div className="mb-4 grid gap-4 sm:grid-cols-2">
        <Field
          label={tr('Name', 'নাম')}
          className="!mb-0"
          error={formErrorField === 'name' ? formError : undefined}
        >
          <input
            ref={nameInputRef}
            aria-required="true"
            value={formName}
            onChange={(event) => setFormName(event.target.value)}
            placeholder={tr(
              'e.g. Mother, Dr. Rahman, neighbour',
              'যেমন: মা, ডা. রহমান, প্রতিবেশী',
            )}
            autoComplete="name"
            enterKeyHint="next"
          />
        </Field>
        <Field
          className="!mb-0"
          error={formErrorField === 'phone' ? formError : undefined}
          label={tr('Phone number', 'ফোন নম্বর')}
          hint={tr(
            'Digits, spaces and dashes are fine. Add +880 if the number is outside Bangladesh.',
            'অঙ্ক, স্পেস ও ড্যাশ চলবে। বাংলাদেশের বাইরের নম্বর হলে +880-এর মতো কোড যোগ করুন।',
          )}
        >
          <input
            ref={phoneInputRef}
            aria-required="true"
            value={formPhone}
            onChange={(event) => setFormPhone(event.target.value)}
            placeholder="01XXX-XXXXXX"
            inputMode="tel"
            autoComplete="tel"
            enterKeyHint="next"
          />
        </Field>
        </div>
        <Field
          label={tr('Note (optional)', 'নোট (ঐচ্ছিক)')}
          error={formErrorField === 'note' ? formError : undefined}
        >
          <input
            ref={noteInputRef}
            value={formNote}
            onChange={(event) => setFormNote(event.target.value)}
            placeholder={tr(
              'e.g. lives nearby, call any time',
              'যেমন: কাছেই থাকে, যেকোনো সময় কল করা যায়',
            )}
            enterKeyHint="done"
          />
        </Field>
        {formError && !formErrorField && (
          <p
            role="alert"
            className="mb-3 text-sm leading-relaxed text-rosesoft-300"
          >
            {formError}
          </p>
        )}
        {formMsg && (
          <p
            role="status"
            className="mb-3 text-sm leading-relaxed text-glow-300"
          >
            {formMsg}
          </p>
        )}
        <PrimaryButton type="submit">
          {editingId
            ? tr('Save changes', 'পরিবর্তন সংরক্ষণ করুন')
            : tr('Add contact', 'যোগাযোগ যোগ করুন')}
        </PrimaryButton>
        {editingId && (
          <div className="mt-2">
            <GhostButton onClick={resetForm}>
              {tr('Cancel editing', 'সম্পাদনা বাতিল করুন')}
            </GhostButton>
          </div>
        )}
      </form>

      {showSafetyRules && (
        <div className="mt-8">
          <SafetyRulesList />
        </div>
      )}
    </Card>
  );
}
