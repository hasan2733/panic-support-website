/**
 * Reach a trusted friend/family member — auto-email plus fallbacks.
 *
 * Auto-email without a backend or any secret, as far as that honestly
 * goes:
 *
 * 1. EmailJS (only when configured): if VITE_EMAILJS_SERVICE_ID,
 *    VITE_EMAILJS_TEMPLATE_ID and VITE_EMAILJS_PUBLIC_KEY are present
 *    in the build env, POST to the EmailJS REST API. The public key is
 *    a publishable identifier, not a secret. IMPORTANT: the EmailJS
 *    template's "To Email" field must be set to {{to_email}} in the
 *    EmailJS dashboard, otherwise every mail goes to the template's
 *    fixed address instead of the chosen contact. Free tier is
 *    rate/volume limited by EmailJS.
 * 2. FormSubmit AJAX (default, no config): POST
 *    https://formsubmit.co/ajax/<recipient-email>. FormSubmit is a
 *    third party: the recipient address, the message, and the
 *    optional location link (only when the user explicitly opted in)
 *    pass through formsubmit.co. FIRST-SEND ACTIVATION: the first
 *    submission to a given recipient does NOT deliver the message —
 *    FormSubmit emails that recipient an "Activate Form" link and
 *    only delivers submissions after they click it. That state is
 *    reported as `activation-needed`, never as sent.
 *
 * Honesty contract: `sent` is returned only when the provider's API
 * confirms success. Network errors, timeouts, non-2xx responses and
 * unparseable/unconfirmed bodies are `failed` (the message may or may
 * not have arrived — the UI must say it is not counted as sent and
 * offer the mailto/SMS/WhatsApp/share fallbacks below).
 */
import type { TrustedContact } from '../types';
import {
  cleanTelNumber,
  cleanWhatsAppDigits,
  isValidEmail,
} from './trustedContacts';

export type AutoEmailProvider = 'emailjs' | 'formsubmit';

export type AutoEmailResult =
  | { status: 'sent'; provider: AutoEmailProvider }
  | {
      status: 'activation-needed';
      provider: 'formsubmit';
      detail?: string;
    }
  | {
      status: 'failed';
      reason:
        'invalid-email' | 'network' | 'timeout' | 'rejected' | 'unconfirmed';
      detail?: string;
    };

export interface AutoEmailInput {
  toEmail: string;
  toName?: string;
  senderName: string;
  /** Reply-to, only when the signed-in user's own email is known. */
  senderEmail?: string;
  subject: string;
  message: string;
}

export interface EmailJsConfig {
  serviceId: string;
  templateId: string;
  publicKey: string;
}

type EnvLike = Record<string, string | undefined>;

/** EmailJS config from build env; null (path skipped) unless complete. */
export function readEmailJsConfig(
  env: EnvLike = import.meta.env as EnvLike,
): EmailJsConfig | null {
  const serviceId = env.VITE_EMAILJS_SERVICE_ID?.trim();
  const templateId = env.VITE_EMAILJS_TEMPLATE_ID?.trim();
  const publicKey = (
    env.VITE_EMAILJS_PUBLIC_KEY ?? env.VITE_EMAILJS_USER_ID
  )?.trim();
  if (!serviceId || !templateId || !publicKey) return null;
  return { serviceId, templateId, publicKey };
}

export function isEmailJsConfigured(env?: EnvLike): boolean {
  return readEmailJsConfig(env) !== null;
}

export interface SendAutoEmailOptions {
  /** Injectable for tests; defaults to global fetch. */
  fetchFn?: typeof fetch;
  /** Pass null to force FormSubmit; undefined reads the build env. */
  emailJsConfig?: EmailJsConfig | null;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: string }).name === 'AbortError'
  );
}

async function sendViaEmailJs(
  input: AutoEmailInput,
  config: EmailJsConfig,
  fetchFn: typeof fetch,
  timeoutMs: number,
): Promise<AutoEmailResult> {
  let response: Response;
  try {
    response = await fetchWithTimeout(
      fetchFn,
      'https://api.emailjs.com/api/v1.0/email/send',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_id: config.serviceId,
          template_id: config.templateId,
          user_id: config.publicKey,
          template_params: {
            to_email: input.toEmail.trim(),
            to_name: input.toName ?? '',
            from_name: input.senderName,
            reply_to: isValidEmail(input.senderEmail)
              ? input.senderEmail!.trim()
              : '',
            subject: input.subject,
            message: input.message,
          },
        }),
      },
      timeoutMs,
    );
  } catch (error) {
    return {
      status: 'failed',
      reason: isAbortError(error) ? 'timeout' : 'network',
    };
  }
  // EmailJS answers 200 "OK" on success; anything else is a rejection.
  if (response.ok) return { status: 'sent', provider: 'emailjs' };
  return {
    status: 'failed',
    reason: 'rejected',
    detail: `EmailJS HTTP ${response.status}`,
  };
}

async function sendViaFormSubmit(
  input: AutoEmailInput,
  fetchFn: typeof fetch,
  timeoutMs: number,
): Promise<AutoEmailResult> {
  const to = input.toEmail.trim();
  let response: Response;
  try {
    response = await fetchWithTimeout(
      fetchFn,
      `https://formsubmit.co/ajax/${encodeURIComponent(to)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          name: input.senderName,
          ...(isValidEmail(input.senderEmail)
            ? {
                email: input.senderEmail!.trim(),
                _replyto: input.senderEmail!.trim(),
              }
            : {}),
          _subject: input.subject,
          message: input.message,
          // No captcha challenge can be solved from this AJAX call;
          // FormSubmit's own spam filtering still applies.
          _captcha: 'false',
          _template: 'basic',
        }),
      },
      timeoutMs,
    );
  } catch (error) {
    return {
      status: 'failed',
      reason: isAbortError(error) ? 'timeout' : 'network',
    };
  }

  const payload = (await response.json().catch(() => null)) as {
    success?: unknown;
    message?: unknown;
  } | null;
  const detail =
    typeof payload?.message === 'string' ? payload.message : undefined;

  // First submission to this recipient: FormSubmit sends them an
  // activation email instead of delivering this message.
  if (detail && /activat/i.test(detail)) {
    return { status: 'activation-needed', provider: 'formsubmit', detail };
  }
  const confirmed = payload?.success === true || payload?.success === 'true';
  if (response.ok && confirmed) {
    return { status: 'sent', provider: 'formsubmit' };
  }
  if (!response.ok) {
    return {
      status: 'failed',
      reason: 'rejected',
      detail: detail ?? `FormSubmit HTTP ${response.status}`,
    };
  }
  // 2xx without an explicit success confirmation: do not claim sent.
  return { status: 'failed', reason: 'unconfirmed', detail };
}

/**
 * Send one auto-email. EmailJS first when configured (no per-recipient
 * activation); on a definitive EmailJS failure, fall back to
 * FormSubmit. Never throws; never reports `sent` without provider
 * confirmation.
 */
export async function sendAutoEmail(
  input: AutoEmailInput,
  options: SendAutoEmailOptions = {},
): Promise<AutoEmailResult> {
  if (!isValidEmail(input.toEmail)) {
    return { status: 'failed', reason: 'invalid-email' };
  }
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const emailJs =
    options.emailJsConfig === undefined
      ? readEmailJsConfig()
      : options.emailJsConfig;

  if (emailJs) {
    const viaEmailJs = await sendViaEmailJs(input, emailJs, fetchFn, timeoutMs);
    if (viaEmailJs.status === 'sent') return viaEmailJs;
    // Whatever FormSubmit answers is the final, most actionable state
    // (sent / activation-needed / failed) — the EmailJS failure alone
    // must not mask it.
    return sendViaFormSubmit(input, fetchFn, timeoutMs);
  }
  return sendViaFormSubmit(input, fetchFn, timeoutMs);
}

export interface ContactAutoEmailResult {
  contactId: string;
  name: string;
  email: string;
  result: AutoEmailResult;
}

/**
 * Auto-email every contact with a valid, de-duplicated email address,
 * sequentially (gentle on free-tier rate limits, and each recipient's
 * FormSubmit activation state is reported separately).
 */
export async function sendAutoEmailToContacts(
  contacts: TrustedContact[],
  buildInput: (
    contact: TrustedContact,
  ) => Omit<AutoEmailInput, 'toEmail' | 'toName'>,
  options: SendAutoEmailOptions = {},
): Promise<ContactAutoEmailResult[]> {
  const seen = new Set<string>();
  const results: ContactAutoEmailResult[] = [];
  for (const contact of contacts) {
    const email = contact.email?.trim() ?? '';
    if (!isValidEmail(email)) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const result = await sendAutoEmail(
      { ...buildInput(contact), toEmail: email, toName: contact.name },
      options,
    );
    results.push({ contactId: contact.id, name: contact.name, email, result });
  }
  return results;
}

/* ------------------------------------------------------------------ */
/* Fallback deep links (open the user's own app; nothing is sent       */
/* until the user presses send there — the UI must word it that way).  */
/* ------------------------------------------------------------------ */

export function buildMailtoLink(
  email: string,
  subject: string,
  message: string,
): string {
  if (!isValidEmail(email)) return '';
  return `mailto:${email.trim()}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
}

export function buildMailtoAllLink(
  emails: string[],
  subject: string,
  message: string,
): string {
  const valid = emails.map((e) => e.trim()).filter(isValidEmail);
  if (valid.length === 0) return '';
  return `mailto:${valid.join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
}

export function buildSmsLink(
  phone: string | undefined,
  message: string,
): string {
  const tel = cleanTelNumber(phone);
  return tel ? `sms:${tel}?body=${encodeURIComponent(message)}` : '';
}

export function buildWhatsAppLink(
  phone: string | undefined,
  message: string,
): string {
  const digits = cleanWhatsAppDigits(phone);
  return digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
    : '';
}
