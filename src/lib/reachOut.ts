/**
 * Reach a trusted friend/family member — auto-email plus fallbacks.
 *
 * Auto-email paths, in order:
 *
 * 0. Free Worker + Brevo (only when VITE_EMERGENCY_EMAIL_ENDPOINT is
 *    configured AND the user is signed in): POST contact IDs + the
 *    Firebase ID token to worker/emergency-email, which resolves the
 *    saved trusted-contact emails server-side and sends via Brevo.
 *    No per-recipient activation, no secret in the client. On a
 *    definitive worker failure the chain below still runs; on a
 *    network/timeout/unconfirmed worker result it does NOT, because
 *    the email may already have been sent and a second provider would
 *    duplicate a panic email.
 * 1. EmailJS (only when configured): if VITE_EMAILJS_SERVICE_ID,
 *    VITE_EMAILJS_TEMPLATE_ID and VITE_EMAILJS_PUBLIC_KEY are present
 *    in the build env, POST to the EmailJS REST API. The public key is
 *    a publishable identifier, not a secret. IMPORTANT: the EmailJS
 *    template's "To Email" field must be set to {{to_email}} in the
 *    EmailJS dashboard, otherwise every mail goes to the template's
 *    fixed address instead of the chosen contact. Free tier is
 *    rate/volume limited by EmailJS.
 * 2. FormSubmit AJAX (default, no config): POST
 *    https://formsubmit.co/ajax/<recipient-email> — the address goes
 *    in the path exactly as written (FormSubmit's documented form);
 *    percent-encoding the `@` makes it reject the address as badly
 *    formatted. FormSubmit is a third party: the recipient address,
 *    the message, and the optional location link (only when the user
 *    explicitly opted in) pass through formsubmit.co. FIRST-SEND
 *    ACTIVATION: the first submission to a given recipient does NOT
 *    deliver the message as a normal email — FormSubmit emails that
 *    recipient an "Activate Form" link; it says pre-activation
 *    submissions are held (30 days) and may be delivered once they
 *    click, so the UI tells the user to send again after activation
 *    to be sure (a duplicate is then possible). That state is
 *    reported as `activation-needed`, never as sent.
 *
 *    Deployment requirement: the hosting CSP `connect-src` must list
 *    https://formsubmit.co (and https://api.emailjs.com for path 1),
 *    otherwise the browser blocks the fetch before it leaves the
 *    page and every send fails as an opaque network error — that was
 *    the original "could not be confirmed" bug. A regression test
 *    pins both hosts in firebase.json.
 *
 * Honesty contract: `sent` is returned only when the provider's API
 * confirms success. Network errors, timeouts, non-2xx responses and
 * unparseable/unconfirmed bodies are `failed` (the message may or may
 * not have arrived — the UI must say it is not counted as sent and
 * offer the mailto/SMS/WhatsApp/share fallbacks below).
 */
import type { TrustedContact } from '../types';
import type { WorkerEmailFields } from './workerEmail';
export type { WorkerEmailFields } from './workerEmail';
import {
  cleanTelNumber,
  cleanWhatsAppDigits,
  isValidEmail,
} from './trustedContacts';

export type AutoEmailProvider = 'brevo' | 'emailjs' | 'formsubmit';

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
        | 'invalid-email'
        | 'network'
        | 'timeout'
        | 'rejected'
        | 'unconfirmed'
        /** Provider said the recipient address is badly formatted. */
        | 'bad-recipient'
        /** Provider refused the page context (no Referer / not a web page). */
        | 'blocked-page';
      detail?: string;
    };

export interface AutoEmailInput {
  /** Saved trusted-contact ID; required for the Worker/Brevo path. */
  contactId?: string;
  toEmail: string;
  toName?: string;
  senderName: string;
  /** Reply-to, only when the signed-in user's own email is known. */
  senderEmail?: string;
  subject: string;
  message: string;
  /** Structured fields for the Worker/Brevo path; absent = skip it. */
  worker?: WorkerEmailFields;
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

/**
 * Free Worker endpoint (public URL, not a secret); null unless a valid
 * http(s) URL is configured. See worker/emergency-email/README.md.
 */
export function readWorkerEndpoint(
  env: EnvLike = import.meta.env as EnvLike,
): string | null {
  const raw = env.VITE_EMERGENCY_EMAIL_ENDPOINT?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return raw.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function isWorkerEmailConfigured(env?: EnvLike): boolean {
  return readWorkerEndpoint(env) !== null;
}

export interface SendAutoEmailOptions {
  /** Injectable for tests; defaults to global fetch. */
  fetchFn?: typeof fetch;
  /** Pass null to force FormSubmit; undefined reads the build env. */
  emailJsConfig?: EmailJsConfig | null;
  /** Pass null to skip the Worker path; undefined reads the build env. */
  workerEndpoint?: string | null;
  /**
   * Firebase ID-token getter for the signed-in user. The Worker path
   * runs only when this returns a token (guests keep EmailJS/FormSubmit).
   */
  getIdToken?: () => Promise<string | null>;
  /** Idempotency key for the Worker path; generated when omitted. */
  idempotencyKey?: string;
  timeoutMs?: number;
  /**
   * Public URL of the page sending the form, sent to FormSubmit as
   * `_url`. FormSubmit refuses submissions with no Referer ("open
   * this page through a web server"); `_url` is its documented
   * substitute when a browser/privacy setting strips the header.
   * Defaults to the site origin root (stable across routes).
   */
  pageUrl?: string;
}

function defaultPageUrl(): string | undefined {
  try {
    const { protocol, origin } = window.location;
    if (protocol !== 'https:' && protocol !== 'http:') return undefined;
    // Origin root only: stable across routes, so a recipient's
    // one-time activation is not tied to whichever page was open.
    return `${origin}/`;
  } catch {
    return undefined;
  }
}

const DEFAULT_TIMEOUT_MS = 15_000;
/** Worker path: cold JWKS/Firestore/KV + Brevo need more headroom. */
export const WORKER_TIMEOUT_MS = 30_000;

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
  pageUrl?: string,
): Promise<AutoEmailResult> {
  const to = input.toEmail.trim();
  const url = pageUrl ?? defaultPageUrl();
  let response: Response;
  try {
    response = await fetchWithTimeout(
      fetchFn,
      // Documented endpoint form: the plain address in the path.
      // `to` is already validated (no spaces/slashes), and `+` tags
      // stay literal in a path segment. Do NOT encodeURIComponent
      // this — `%40` is rejected as a badly formatted address.
      `https://formsubmit.co/ajax/${to}`,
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
          _honey: '',
          ...(url ? { _url: url } : {}),
        }),
      },
      timeoutMs,
    );
  } catch (error) {
    // Includes CSP/CORS blocks and offline: the browser gives no
    // detail, so this stays an honest generic network failure.
    return {
      status: 'failed',
      reason: isAbortError(error) ? 'timeout' : 'network',
    };
  }

  // FormSubmit answers almost everything with HTTP 200 and
  // {"success":"true"|"false","message":"…"} — the string matters,
  // not the status code. Read as text first so a JSON body served
  // with a non-JSON content type still parses.
  const raw = (await response.text?.().catch(() => '')) ?? '';
  let payload: { success?: unknown; message?: unknown } | null;
  try {
    payload = JSON.parse(raw) as { success?: unknown; message?: unknown };
  } catch {
    payload = null;
  }
  const detail =
    typeof payload?.message === 'string' && payload.message.trim()
      ? payload.message.trim()
      : undefined;

  // First submission to this recipient: FormSubmit sends them an
  // activation email instead of delivering this message normally.
  // (Its AJAX wording even misspells it "will be actived".)
  if (detail && /activat/i.test(detail)) {
    return { status: 'activation-needed', provider: 'formsubmit', detail };
  }
  const confirmed =
    payload?.success === true ||
    (typeof payload?.success === 'string' &&
      payload.success.trim().toLowerCase() === 'true');
  if (response.ok && confirmed) {
    return { status: 'sent', provider: 'formsubmit' };
  }
  if (detail && /check email|not formatted correctly/i.test(detail)) {
    return { status: 'failed', reason: 'bad-recipient', detail };
  }
  if (detail && /web server|html files/i.test(detail)) {
    return { status: 'failed', reason: 'blocked-page', detail };
  }
  if (
    !response.ok ||
    payload?.success === false ||
    (typeof payload?.success === 'string' &&
      payload.success.trim().toLowerCase() === 'false')
  ) {
    return {
      status: 'failed',
      reason: 'rejected',
      detail: detail ?? `FormSubmit HTTP ${response.status}`,
    };
  }
  // 2xx without an explicit success confirmation: do not claim sent.
  return { status: 'failed', reason: 'unconfirmed', detail };
}


function newIdempotencyKey(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `psw-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

/**
 * Send one auto-email. Worker/Brevo first when configured + signed in;
 * then EmailJS when configured (no per-recipient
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
  const workerEndpoint =
    options.workerEndpoint === undefined
      ? readWorkerEndpoint()
      : options.workerEndpoint;

  let workerFailureDetail: string | undefined;
  if (workerEndpoint && input.contactId && input.worker && options.getIdToken) {
    const idToken = await options.getIdToken().catch(() => null);
    if (idToken) {
      const { sendViaWorker } = await import('./workerEmail');
      const attempt = await sendViaWorker(
        input,
        workerEndpoint,
        idToken,
        fetchFn,
        options.timeoutMs ?? WORKER_TIMEOUT_MS,
        options.idempotencyKey ?? newIdempotencyKey(),
      );
      if (attempt.kind === 'sent' || attempt.kind === 'unconfirmed') {
        return attempt.result;
      }
      // Definitive worker failure: fall through to EmailJS/FormSubmit,
      // but keep the safe category (e.g. brevo_http_400) so a slow
      // fallback timeout does not mask the root cause.
      if (attempt.result.status === 'failed') {
        workerFailureDetail = attempt.result.detail;
      }
    }
  }

  const withWorkerDetail = (result: AutoEmailResult): AutoEmailResult =>
    result.status === 'failed' && workerFailureDetail && !result.detail
      ? { ...result, detail: `worker:${workerFailureDetail}` }
      : result;
  if (emailJs) {
    const viaEmailJs = await sendViaEmailJs(input, emailJs, fetchFn, timeoutMs);
    if (viaEmailJs.status === 'sent') return viaEmailJs;
    // Whatever FormSubmit answers is the final, most actionable state
    // (sent / activation-needed / failed) — the EmailJS failure alone
    // must not mask it.
    return withWorkerDetail(
      await sendViaFormSubmit(input, fetchFn, timeoutMs, options.pageUrl),
    );
  }
  return withWorkerDetail(
    await sendViaFormSubmit(input, fetchFn, timeoutMs, options.pageUrl),
  );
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
      {
        ...buildInput(contact),
        contactId: contact.id,
        toEmail: email,
        toName: contact.name,
      },
      // A caller-supplied idempotency key is per-send; never reuse it
      // across recipients or the Worker would dedupe real sends.
      options.idempotencyKey
        ? { ...options, idempotencyKey: `${options.idempotencyKey}:${contact.id}` }
        : options,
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
