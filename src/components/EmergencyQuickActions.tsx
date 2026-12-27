/**
 * Compact emergency quick-action pill row for the sidebar footer /
 * mobile More sheet: one-tap call or message to the primary trusted
 * contact, plus 999 and a chevron to the full modal. No card, no
 * explanatory paragraph — the honest dialer note lives in tooltips /
 * aria-labels and in the modal. Trusted contacts only — never the separate EmergencyContacts
 * list — so the person being called is never a surprise.
 *
 * Honesty rules: a browser cannot place calls or send SMS silently;
 * tel:/sms: links open the dialer/message app and the final tap is
 * the user's. Tapping Message also attempts the existing auto-email
 * (EmailJS env / FormSubmit) to trusted contacts with an email, and
 * the status line reports only what the provider confirmed. A
 * 10-minute cooldown (hashed recipient set, no addresses stored)
 * prevents accidental email spam from repeated taps.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { TrustedContact } from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import {
  cleanTelNumber,
  isValidEmail,
  readLocalTrustedContacts,
} from '../lib/trustedContacts';
import {
  buildSmsLink,
  sendAutoEmailToContacts,
  type ContactAutoEmailResult,
} from '../lib/reachOut';
import { IconChevronRight, IconMessage, IconPhone } from './icons';

const COOLDOWN_KEY = 'psw_emergency_email_cooldown';
const COOLDOWN_MS = 10 * 60 * 1000;

type EmailStatus =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent'; count: number }
  | { kind: 'activation' }
  | { kind: 'failed' }
  | { kind: 'cooldown' }
  | { kind: 'no-email' };

/** Non-reversible tag for a recipient set; addresses never persist. */
function recipientTag(contacts: TrustedContact[]): string {
  const joined = contacts
    .map((c) => c.email?.trim().toLowerCase() ?? '')
    .filter(Boolean)
    .sort()
    .join(',');
  let hash = 0;
  for (let i = 0; i < joined.length; i += 1) {
    hash = (hash * 31 + joined.charCodeAt(i)) | 0;
  }
  return String(hash);
}

export function EmergencyQuickActions({
  uid = null,
  senderName,
  senderEmail,
  onMoreOptions,
  onAddContact,
  contactsOverride,
  sendEmail = sendAutoEmailToContacts,
}: {
  uid?: string | null;
  senderName?: string;
  senderEmail?: string;
  onMoreOptions: () => void;
  onAddContact?: () => void;
  /** Test seam; production reads the encrypted local trusted list. */
  contactsOverride?: TrustedContact[];
  sendEmail?: typeof sendAutoEmailToContacts;
}) {
  const { tr, language } = useLanguage();
  const [contacts, setContacts] = useState<TrustedContact[]>(
    contactsOverride ?? [],
  );
  const [status, setStatus] = useState<EmailStatus>({ kind: 'idle' });
  const sendingRef = useRef(false);

  const reload = useCallback(() => {
    if (contactsOverride) {
      setContacts(contactsOverride);
      return;
    }
    void readLocalTrustedContacts(uid)
      .then(setContacts)
      .catch(() => setContacts([]));
  }, [uid, contactsOverride]);

  useEffect(() => {
    reload();
    window.addEventListener('psw-contacts-changed', reload);
    return () => window.removeEventListener('psw-contacts-changed', reload);
  }, [reload]);

  const primary = contacts.find((c) => cleanTelNumber(c.phone));
  const emailContacts = contacts.filter((c) => isValidEmail(c.email));
  const message = tr(
    "I need support right now. I'm having a difficult moment — please call or message me when you see this.",
    'আমার এখন সহায়তা দরকার। আমি কঠিন সময় পার করছি — দেখলেই দয়া করে কল বা মেসেজ করো।',
  );
  const smsHref = primary ? buildSmsLink(primary.phone, message) : '';

  const attemptAutoEmail = useCallback(async () => {
    if (sendingRef.current) return;
    if (emailContacts.length === 0) {
      setStatus({ kind: 'no-email' });
      return;
    }
    const tag = recipientTag(emailContacts);
    try {
      const raw = localStorage.getItem(COOLDOWN_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { tag?: string; at?: number };
        if (
          saved.tag === tag &&
          typeof saved.at === 'number' &&
          Date.now() - saved.at < COOLDOWN_MS
        ) {
          setStatus({ kind: 'cooldown' });
          return;
        }
      }
    } catch {
      /* storage unavailable: proceed, provider limits still apply */
    }
    sendingRef.current = true;
    setStatus({ kind: 'sending' });
    try {
      const results: ContactAutoEmailResult[] = await sendEmail(
        emailContacts,
        () => ({
          senderName:
            senderName?.trim() ||
            tr('Your loved one', 'আপনার প্রিয়জন'),
          senderEmail,
          subject: tr(
            'I need support right now',
            'আমার এখন সহায়তা দরকার',
          ),
          message,
        }),
      );
      const sent = results.filter((r) => r.result.status === 'sent').length;
      if (sent > 0) {
        try {
          localStorage.setItem(
            COOLDOWN_KEY,
            JSON.stringify({ tag, at: Date.now() }),
          );
        } catch {
          /* ignore */
        }
        setStatus({ kind: 'sent', count: sent });
      } else if (
        results.some((r) => r.result.status === 'activation-needed')
      ) {
        setStatus({ kind: 'activation' });
      } else {
        setStatus({ kind: 'failed' });
      }
    } catch {
      setStatus({ kind: 'failed' });
    } finally {
      sendingRef.current = false;
    }
    // language/message are derived from tr; rerun identity is fine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailContacts, sendEmail, senderName, senderEmail, language]);

  const statusText = (() => {
    switch (status.kind) {
      case 'sending':
        return tr('Sending email…', 'ইমেইল পাঠানো হচ্ছে…');
      case 'sent':
        return tr(
          `Email sent to ${status.count} trusted ${status.count === 1 ? 'person' : 'people'}.`,
          `${status.count} জন বিশ্বস্ত মানুষকে ইমেইল পাঠানো হয়েছে।`,
        );
      case 'activation':
        return tr(
          'Email needs one-time activation by the recipient — not counted as sent. Use call or SMS.',
          'ইমেইলের জন্য প্রাপকের একবারের সক্রিয়করণ দরকার — পাঠানো হয়েছে ধরা যাবে না। কল বা SMS ব্যবহার করুন।',
        );
      case 'failed':
        return tr(
          'Email could not be confirmed as sent. Use call or SMS.',
          'ইমেইল পাঠানো নিশ্চিত করা যায়নি। কল বা SMS ব্যবহার করুন।',
        );
      case 'cooldown':
        return tr(
          'Email was already sent recently, so it was not sent again.',
          'সম্প্রতি ইমেইল পাঠানো হয়েছে, তাই আবার পাঠানো হয়নি।',
        );
      case 'no-email':
        return tr(
          'No trusted contact has an email saved.',
          'কোনো বিশ্বস্ত মানুষের ইমেইল সংরক্ষিত নেই।',
        );
      default:
        return '';
    }
  })();

  const pillClass =
    'flex min-h-11 items-center justify-center gap-1 rounded-full px-1.5 text-[11px] font-semibold transition-colors';
  const dialerNote = tr(
    'Opens your dialer/message app — you press call/send there.',
    'আপনার ডায়ালার/মেসেজ অ্যাপ খুলবে — সেখানে কল/পাঠান চাপুন।',
  );

  return (
    <section aria-label={tr('Emergency quick actions', 'জরুরি দ্রুত পদক্ষেপ')}>
      <div className="flex items-center gap-1">
        {primary ? (
          <>
            <a
              href={`tel:${cleanTelNumber(primary.phone)}`}
              title={dialerNote}
              aria-label={tr(
                `Call ${primary.name} (opens your dialer)`,
                `${primary.name}-কে কল করুন (ডায়ালার খুলবে)`,
              )}
              className={`${pillClass} min-w-0 flex-1 bg-rosesoft-300/25 text-mist-50 hover:bg-rosesoft-300/35`}
            >
              <IconPhone className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {primary.name}
              </span>
            </a>
            <a
              href={smsHref}
              onClick={() => void attemptAutoEmail()}
              title={dialerNote}
              aria-label={tr(
                `Message ${primary.name} (opens your message app; also tries email)`,
                `${primary.name}-কে মেসেজ করুন (মেসেজ অ্যাপ খুলবে; ইমেইলও চেষ্টা করা হবে)`,
              )}
              className={`${pillClass} shrink-0 border border-rosesoft-300/40 text-mist-50 hover:bg-rosesoft-300/20`}
            >
              <IconMessage className="h-3.5 w-3.5 shrink-0" />
              {tr('Message', 'মেসেজ')}
            </a>
          </>
        ) : (
          <button
            type="button"
            onClick={onAddContact ?? onMoreOptions}
            className={`${pillClass} min-w-0 flex-1 bg-rosesoft-300/25 text-mist-50 hover:bg-rosesoft-300/35`}
          >
            <IconPhone className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {tr('Add emergency contact', 'জরুরি যোগাযোগ যোগ করুন')}
            </span>
          </button>
        )}
        <a
          href="tel:999"
          title={dialerNote}
          aria-label={tr(
            'Call National Emergency Service 999',
            'জাতীয় জরুরি সেবা ৯৯৯-এ কল করুন',
          )}
          className={`${pillClass} shrink-0 border border-night-700 text-mist-50 hover:bg-night-850`}
        >
          999
        </a>
        <button
          type="button"
          onClick={onMoreOptions}
          title={tr('More options', 'আরও বিকল্প')}
          aria-label={tr('More options', 'আরও বিকল্প')}
          className="flex min-h-11 w-7 shrink-0 items-center justify-center rounded-full text-mist-300 transition-colors hover:bg-night-850 hover:text-mist-50"
        >
          <IconChevronRight className="h-4 w-4" />
        </button>
      </div>
      <p
        role="status"
        aria-live="polite"
        className="mt-1 text-[11px] leading-snug text-mist-300 empty:hidden"
      >
        {statusText}
      </p>
    </section>
  );
}
