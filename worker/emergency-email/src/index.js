/**
 * Free emergency-email Worker for Panic Support (issue #122).
 *
 * Cloudflare Workers Free + Brevo Free transactional email. Holds the
 * Brevo API key as a Worker secret (never in repo/client/chat).
 *
 * Anti-spam-relay contract (security review, 2026-12-28):
 * - NO free-form subject/message from the client. The client sends a
 *   templateId from a fixed allowlist plus structured fields (note
 *   capped at 500 chars, symptoms from a fixed allowlist, optional
 *   validated/rounded location). Subject/body are built server-side
 *   with a 999 / not-an-emergency-service footer.
 * - Contact IDs only; recipient addresses are resolved server-side
 *   from users/{uid}/settings/trustedContacts, read with the caller's
 *   own Firebase ID token. Client-supplied addresses are rejected.
 * - Token fully verified (RS256 pinned, kid required, JWKS with one
 *   refetch on unknown kid, iss/aud/exp/iat/auth_time/sub) and must
 *   mirror firestore.rules isVerifiedUser(): email_verified, or
 *   github.com/google.com sign-in provider. Anonymous is rejected.
 * - KV (RATE_LIMIT_KV) is REQUIRED in production: unbound -> 503
 *   (client falls back) unless ALLOW_UNBOUND_KV_DEV="true" for local
 *   dev only. Caps: per-user 3/hour + 10/day, per-recipient (hashed)
 *   2/day, global 250/day, max 10 recipients, deduped. Counters and
 *   the idempotency record are reserved BEFORE sending; replaying a
 *   completed key returns stored results with zero extra sends.
 *   KV is eventually consistent, so caps are soft abuse damping;
 *   Brevo's 300/day free cap is the backstop.
 * - Kill switch: EMERGENCY_EMAIL_DISABLED="true" -> 503 fallback.
 * - CORS: exact-origin allowlist from ALLOWED_ORIGINS; default is
 *   only https://anotherpanicattack.web.app (no wildcard, no
 *   localhost in production by default).
 * - Nothing sensitive is logged: no contactIds, emails, message,
 *   location, or raw uid. KV keys use SHA-256 hashes, TTL <= 48h.
 * - "sent" means handed to Brevo, never inbox-delivered. Brevo error
 *   bodies/secrets are never echoed. This is not an emergency service.
 */

export const FETCH_TIMEOUTS_MS = { jwks: 5_000, firestore: 5_000, brevo: 10_000 };

/** AbortSignal.timeout with AbortController fallback (older runtimes/tests). */
export function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function isTimeoutError(error) {
  return (
    error?.name === 'TimeoutError' || error?.name === 'AbortError'
  );
}

export const DEFAULT_ALLOWED_ORIGINS = ['https://anotherpanicattack.web.app'];

export const LIMITS = {
  maxContactIds: 10,
  maxContactIdLength: 128,
  maxNoteLength: 500,
  maxSenderNameLength: 80,
  maxSymptoms: 9,
  hourlySendsPerUser: 3,
  dailySendsPerUser: 10,
  dailySendsPerRecipient: 2,
  dailySendsGlobal: 250,
};

export const TEMPLATES = {
  panic: {
    subject: {
      en: 'Please check on me now: Panic wave',
      bn: 'দয়া করে এখনই আমার খোঁজ নিন: প্যানিকের ঢেউ',
    },
    body: {
      en: "I'm having a panic wave right now and I don't feel able to judge how I am. Could you call or stay on text with me for a few minutes? If I stop replying or say I have chest pain, trouble breathing, or feel faint, please call 999.",
      bn: 'আমার এখন প্যানিকের ঢেউ চলছে, আর নিজের অবস্থা বিচার করার মতো অবস্থায় আমি নেই। আপনি কি কল করতে বা কয়েক মিনিট মেসেজে আমার সঙ্গে থাকতে পারবেন? আমি উত্তর দেওয়া বন্ধ করলে, বা বুকে ব্যথা, শ্বাসকষ্ট বা অজ্ঞান লাগার কথা বললে, দয়া করে 999-এ কল করুন।',
    },
  },
  anxiety: {
    subject: {
      en: 'Please check on me now: Heavy anxiety',
      bn: 'দয়া করে এখনই আমার খোঁজ নিন: ভারী উদ্বেগ',
    },
    body: {
      en: 'My anxiety is really loud right now and I could use a calm voice. Are you free to talk briefly?',
      bn: 'আমার উদ্বেগ এখন খুব জোরে অনুভূত হচ্ছে, একটি শান্ত কণ্ঠ পেলে ভালো হতো। অল্প সময় কথা বলতে পারবেন?',
    },
  },
  low: {
    subject: {
      en: 'Please check on me now: Low / depressed day',
      bn: 'দয়া করে এখনই আমার খোঁজ নিন: মন খারাপ / বিষণ্ণ দিন',
    },
    body: {
      en: "I'm having a really heavy, low-energy day and don't want to isolate. Just wanted to check in with you.",
      bn: 'আজ আমার দিনটা খুব ভারী ও শক্তিহীন লাগছে, একা হয়ে যেতে চাই না। শুধু আপনার সঙ্গে যোগাযোগ করতে চেয়েছিলাম।',
    },
  },
  quick: {
    subject: {
      en: 'I need support right now',
      bn: 'আমার এখন সহায়তা দরকার',
    },
    body: {
      en: "I need support right now. I'm having a difficult moment — please call or message me when you see this.",
      bn: 'আমার এখন সহায়তা দরকার। আমি কঠিন সময় পার করছি — দেখলেই দয়া করে কল বা মেসেজ করো।',
    },
  },
};

export const ALLOWED_SYMPTOMS = [
  'Racing or pounding heart',
  'Shortness of breath',
  'Dizziness or lightheadedness',
  'Chest tightness or pain',
  'Sweating or chills',
  'Trembling or shaking',
  'Nausea or stomach upset',
  'Feeling detached or unreal',
  'Heavy sadness / exhaustion',
];

const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const BREVO_SEND_URL = 'https://api.brevo.com/v3/smtp/email';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const stripCrLf = (value) => String(value).replace(/[\r\n]+/g, ' ').trim();

// Stage + category only; never recipient/message/token/secret.
export function logFailure(stage, category) {
  console.error(`stage=${stage} error=${category}`);
}

/**
 * Brevo requires headers.idempotencyKey to be a UUID. Derive a
 * deterministic v4-shaped UUID per recipient from
 * SHA-256(idempotencyKey + ':' + contactId): same retry -> same
 * UUID (Brevo dedupes), different recipient -> different UUID, and
 * the contactId (which may embed an email) never leaves the Worker.
 */
export async function brevoIdempotencyUuid(idempotencyKey, contactId) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${idempotencyKey}:${contactId}`),
  );
  const bytes = new Uint8Array(digest).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10xx
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(String(value)),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/* ------------------------------------------------------------------ */
/* Pure helpers (unit-tested from src/lib)                             */
/* ------------------------------------------------------------------ */

export function allowedOrigins(env = {}) {
  const raw = typeof env.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS : '';
  const list = raw.split(',').map((s) => s.trim()).filter(Boolean);
  return list.length > 0 ? list : [...DEFAULT_ALLOWED_ORIGINS];
}

export function corsHeaders(origin, env = {}) {
  if (!origin || !allowedOrigins(env).includes(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

/**
 * Validate the structured request body. Free-form subject/message and
 * recipient addresses are rejected outright.
 */
export function validateBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'invalid_body' };
  }
  for (const field of [
    'to', 'toEmail', 'email', 'recipients', 'cc', 'bcc', 'subject', 'message',
  ]) {
    if (field in body) return { ok: false, error: 'field_not_allowed' };
  }
  const {
    contactIds, templateId, lang, note, symptoms,
    includeLocation, location, senderName, idempotencyKey,
  } = body;
  if (
    !Array.isArray(contactIds) ||
    contactIds.length === 0 ||
    contactIds.length > LIMITS.maxContactIds ||
    contactIds.some(
      (id) =>
        typeof id !== 'string' ||
        id.trim() === '' ||
        id.length > LIMITS.maxContactIdLength,
    )
  ) {
    return { ok: false, error: 'invalid_contact_ids' };
  }
  if (typeof templateId !== 'string' || !(templateId in TEMPLATES)) {
    return { ok: false, error: 'invalid_template' };
  }
  const language = lang === 'bn' ? 'bn' : lang === undefined || lang === 'en' ? 'en' : null;
  if (!language) return { ok: false, error: 'invalid_lang' };
  if (
    note !== undefined &&
    (typeof note !== 'string' || note.length > LIMITS.maxNoteLength)
  ) {
    return { ok: false, error: 'invalid_note' };
  }
  let cleanSymptoms = [];
  if (symptoms !== undefined) {
    if (
      !Array.isArray(symptoms) ||
      symptoms.length > LIMITS.maxSymptoms ||
      symptoms.some((s) => !ALLOWED_SYMPTOMS.includes(s))
    ) {
      return { ok: false, error: 'invalid_symptoms' };
    }
    cleanSymptoms = [...new Set(symptoms)];
  }
  let cleanLocation;
  if (includeLocation === true) {
    const lat = location?.latitude;
    const lng = location?.longitude;
    if (
      typeof lat !== 'number' || typeof lng !== 'number' ||
      !Number.isFinite(lat) || !Number.isFinite(lng) ||
      lat < -90 || lat > 90 || lng < -180 || lng > 180
    ) {
      return { ok: false, error: 'invalid_location' };
    }
    cleanLocation = {
      latitude: Math.round(lat * 10000) / 10000,
      longitude: Math.round(lng * 10000) / 10000,
    };
  } else if (includeLocation !== undefined && includeLocation !== false) {
    return { ok: false, error: 'invalid_location' };
  }
  if (
    senderName !== undefined &&
    (typeof senderName !== 'string' ||
      senderName.length > LIMITS.maxSenderNameLength)
  ) {
    return { ok: false, error: 'invalid_sender_name' };
  }
  if (
    typeof idempotencyKey !== 'string' ||
    idempotencyKey.length < 8 ||
    idempotencyKey.length > 128
  ) {
    return { ok: false, error: 'invalid_idempotency_key' };
  }
  return {
    ok: true,
    value: {
      contactIds: [...new Set(contactIds.map((id) => id.trim()))],
      templateId,
      lang: language,
      note: note?.trim() ? stripCrLf(note).slice(0, LIMITS.maxNoteLength) : undefined,
      symptoms: cleanSymptoms,
      location: cleanLocation,
      senderName: senderName ? stripCrLf(senderName) : undefined,
      idempotencyKey,
    },
  };
}

/** Build subject/body server-side from the template allowlist. */
export function buildEmailText(value) {
  const template = TEMPLATES[value.templateId];
  const lang = value.lang === 'bn' ? 'bn' : 'en';
  const lines = [template.body[lang]];
  if (value.symptoms?.length) {
    lines.push(
      lang === 'bn'
        ? `লক্ষণ: ${value.symptoms.join(', ')}`
        : `Symptoms: ${value.symptoms.join(', ')}`,
    );
  }
  if (value.note) lines.push(value.note);
  if (value.location) {
    lines.push(
      `${lang === 'bn' ? 'আমার অবস্থান' : 'My location'}: https://maps.google.com/?q=${value.location.latitude},${value.location.longitude}`,
    );
  }
  if (value.senderName) lines.push(`— ${value.senderName}`);
  lines.push(
    lang === 'bn'
      ? 'Panic Support অ্যাপ থেকে পাঠানো। এটি জরুরি সেবা নয় — তাৎক্ষণিক বিপদে 999-এ কল করুন।'
      : 'Sent via the Panic Support app. This is not an emergency service — in immediate danger, call 999.',
  );
  return { subject: template.subject[lang], text: lines.join('\n\n') };
}

/** Parse a Firestore REST document into trusted contacts, defensively. */
export function parseTrustedContactsDoc(doc) {
  const values = doc?.fields?.contacts?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  const contacts = [];
  for (const entry of values.slice(0, 100)) {
    const fields = entry?.mapValue?.fields ?? {};
    const str = (name) =>
      typeof fields[name]?.stringValue === 'string'
        ? fields[name].stringValue
        : undefined;
    const id = str('id');
    if (!id || id.length > LIMITS.maxContactIdLength) continue;
    const email = str('email') ? stripCrLf(str('email')) : undefined;
    contacts.push({
      id,
      name: str('name') ? stripCrLf(str('name')).slice(0, 80) : undefined,
      email: email && email.length <= 254 ? email : undefined,
    });
  }
  return contacts;
}

export function resolveRecipients(contactIds, savedContacts) {
  const byId = new Map(savedContacts.map((c) => [c.id, c]));
  return contactIds.map((contactId) => {
    const contact = byId.get(contactId);
    if (!contact) return { contactId, ok: false, error: 'unknown_contact' };
    const email = contact.email?.trim() ?? '';
    if (!EMAIL_RE.test(email)) {
      return { contactId, ok: false, error: 'no_valid_email' };
    }
    return { contactId, ok: true, email, name: contact.name?.trim() || undefined };
  });
}

/* ------------------------------------------------------------------ */
/* KV rate limits + idempotency (hashed keys, reserve-before-send)     */
/* ------------------------------------------------------------------ */

async function bumpCounter(kv, key, cap, ttlSeconds) {
  const current = Number.parseInt((await kv.get(key)) ?? '0', 10) || 0;
  if (current >= cap) return false;
  await kv.put(key, String(current + 1), { expirationTtl: ttlSeconds });
  return true;
}

/**
 * Reserve idempotency + per-user/global counters before any send.
 * Returns { state: 'reserved'|'duplicate'|'in_progress'|'rate_limited',
 * idemKey?, duplicateResults? }.
 */
/**
 * Peek the idempotency record WITHOUT reserving caps. Must run
 * before loading contacts: a replay (stored results or in-flight)
 * must return/409 even if Firestore is down, otherwise a definitive
 * contacts failure would make the client fall back and duplicate a
 * send that already happened (or is happening).
 */
export async function peekIdempotency(kv, uid, idempotencyKey) {
  const uidHash = (await sha256Hex(uid)).slice(0, 32);
  const idemKey = `idem:${uidHash}:${await sha256Hex(idempotencyKey)}`;
  const previous = await kv.get(idemKey);
  if (!previous) return { state: 'new', idemKey, uidHash };
  try {
    const parsed = JSON.parse(previous);
    if (parsed?.state === 'done' && Array.isArray(parsed.results)) {
      return { state: 'duplicate', duplicateResults: parsed.results, idemKey, uidHash };
    }
  } catch { /* fall through to in-progress */ }
  return { state: 'in_progress', idemKey, uidHash };
}

export async function reserveSend(kv, uid, idempotencyKey, now = new Date(), peeked = null) {
  const peek = peeked ?? (await peekIdempotency(kv, uid, idempotencyKey));
  if (peek.state === 'duplicate') {
    return { state: 'duplicate', duplicateResults: peek.duplicateResults };
  }
  if (peek.state === 'in_progress') return { state: 'in_progress' };
  const { uidHash, idemKey } = peek;
  const iso = now.toISOString();
  const hourKey = `rl:u:${uidHash}:h:${iso.slice(0, 13)}`;
  const dayKey = `rl:u:${uidHash}:d:${iso.slice(0, 10)}`;
  const globalKey = `rl:g:d:${iso.slice(0, 10)}`;
  if (!(await bumpCounter(kv, hourKey, LIMITS.hourlySendsPerUser, 3600))) {
    return { state: 'rate_limited' };
  }
  if (!(await bumpCounter(kv, dayKey, LIMITS.dailySendsPerUser, 172800))) {
    return { state: 'rate_limited' };
  }
  if (!(await bumpCounter(kv, globalKey, LIMITS.dailySendsGlobal, 172800))) {
    return { state: 'rate_limited' };
  }
  await kv.put(idemKey, JSON.stringify({ state: 'pending' }), {
    expirationTtl: 172800,
  });
  return { state: 'reserved', idemKey };
}

export async function reserveRecipient(kv, email, now = new Date()) {
  const hash = (await sha256Hex(email.toLowerCase())).slice(0, 32);
  const key = `rl:r:${hash}:d:${now.toISOString().slice(0, 10)}`;
  return bumpCounter(kv, key, LIMITS.dailySendsPerRecipient, 172800);
}

export async function completeSend(kv, idemKey, results) {
  if (!kv || !idemKey) return;
  await kv.put(idemKey, JSON.stringify({ state: 'done', results }), {
    expirationTtl: 172800,
  });
}

/* ------------------------------------------------------------------ */
/* Firebase ID-token verification                                      */
/* ------------------------------------------------------------------ */

function base64UrlToBytes(segment) {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJsonSegment(segment) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment)));
}

let jwksCache = { keys: null, fetchedAt: 0 };

async function fetchJwks(fetchFn, force = false) {
  if (!force && jwksCache.keys && Date.now() - jwksCache.fetchedAt < 3600_000) {
    return jwksCache.keys;
  }
  let res;
  try {
    res = await fetchFn(JWKS_URL, { signal: timeoutSignal(FETCH_TIMEOUTS_MS.jwks) });
  } catch {
    return null; // JWKS timeout/network: definitive, nothing sent yet.
  }
  if (!res.ok) return null;
  let jwks;
  try {
    jwks = await res.json();
  } catch {
    return null; // JWKS body timeout/parse: definitive, nothing sent.
  }
  jwksCache = { keys: jwks.keys ?? [], fetchedAt: Date.now() };
  return jwksCache.keys;
}

/** Mirror of firestore.rules isVerifiedUser(). */
export function isVerifiedPayload(payload) {
  if (payload?.email_verified === true) return true;
  const provider = payload?.firebase?.sign_in_provider;
  return provider === 'github.com' || provider === 'google.com';
}

export async function verifyFirebaseIdToken(
  token,
  projectId,
  { fetchFn = fetch, nowSeconds = Math.floor(Date.now() / 1000) } = {},
) {
  if (typeof token !== 'string' || !projectId) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header;
  let payload;
  try {
    header = decodeJsonSegment(parts[0]);
    payload = decodeJsonSegment(parts[1]);
  } catch {
    return null;
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (payload.aud !== projectId) return null;
  if (typeof payload.sub !== 'string' || payload.sub === '') return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSeconds + 300) return null;
  if (typeof payload.auth_time !== 'number' || payload.auth_time > nowSeconds + 300) {
    return null;
  }
  if (!isVerifiedPayload(payload)) return null;

  let keys = await fetchJwks(fetchFn);
  let jwk = keys?.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchJwks(fetchFn, true);
    jwk = keys?.find((k) => k.kid === header.kid);
  }
  if (!jwk) return null;
  let key;
  try {
    key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
  } catch {
    return null;
  }
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64UrlToBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!valid) return null;
  return {
    uid: payload.sub,
    email:
      payload.email_verified === true && typeof payload.email === 'string'
        ? stripCrLf(payload.email)
        : undefined,
  };
}

/* ------------------------------------------------------------------ */
/* Firestore + Brevo                                                   */
/* ------------------------------------------------------------------ */

export async function loadSavedContacts(projectId, uid, idToken, fetchFn = fetch) {
  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/(default)/documents/users/${encodeURIComponent(uid)}` +
    `/settings/trustedContacts`;
  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${idToken}` },
    signal: timeoutSignal(FETCH_TIMEOUTS_MS.firestore),
  });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error('contacts_unavailable');
  return parseTrustedContactsDoc(await res.json());
}

export async function sendViaBrevo(
  env,
  { recipient, subject, text, replyToEmail, idempotencyKey },
  fetchFn = fetch,
) {
  const payload = {
    sender: {
      email: stripCrLf(env.BREVO_SENDER_EMAIL),
      name: stripCrLf(env.BREVO_SENDER_NAME || 'Panic Support'),
    },
    to: [
      recipient.name
        ? { email: recipient.email, name: stripCrLf(recipient.name) }
        : { email: recipient.email },
    ],
    subject: stripCrLf(subject),
    textContent: text,
    // Brevo requires htmlContent when no templateId is used; escaped
    // plain text only, never client-supplied HTML.
    htmlContent: `<p>${escapeHtml(text).replaceAll('\n', '<br>')}</p>`,
    tags: ['panic-support-emergency'],
    headers: { idempotencyKey },
  };
  if (replyToEmail && EMAIL_RE.test(replyToEmail)) {
    payload.replyTo = { email: replyToEmail };
  }
  let res;
  try {
    res = await fetchFn(BREVO_SEND_URL, {
    method: 'POST',
    signal: timeoutSignal(FETCH_TIMEOUTS_MS.brevo),
    headers: {
      'api-key': env.BREVO_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
    });
  } catch (error) {
    // ANY throw after the request left (timeout, network reset, DNS):
    // Brevo may have accepted it. Unconfirmed, never a definitive
    // failure (no client fallback, no double-send). Caps stay
    // consumed; no refund.
    const category = isTimeoutError(error) ? 'brevo_timeout' : 'brevo_unconfirmed';
    logFailure('brevo_send', category);
    return { status: 'unconfirmed', provider: 'brevo', error: category };
  }
  // Never echo Brevo error bodies/messages (may contain account or
  // recipient detail). Surface only HTTP status + Brevo error code
  // category (e.g. brevo_http_400_missing_parameter) for diagnosis.
  if (res.ok) return { status: 'sent', provider: 'brevo' };
  let code = '';
  try {
    const body = await res.json();
    if (typeof body?.code === 'string' && /^[a-z0-9_]{1,64}$/i.test(body.code)) {
      code = `_${body.code.toLowerCase()}`;
    }
  } catch { /* non-JSON error body: status only */ }
  // Stage + status category only; never message/recipient/secret.
  logFailure('brevo_send', `brevo_http_${res.status}${code}`);
  // 5xx: Brevo-side failure, acceptance unknown -> unconfirmed, no
  // client fallback. 4xx/429: definitive rejection -> failed, the
  // client may safely fall back.
  return {
    status: res.status >= 500 ? 'unconfirmed' : 'failed',
    provider: 'brevo',
    error: `brevo_http_${res.status}${code}`,
  };
}

/* ------------------------------------------------------------------ */
/* Worker entry                                                        */
/* ------------------------------------------------------------------ */

function jsonResponse(body, status, cors) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...(cors ?? {}) },
  });
}

const failedResults = (contactIds, error) =>
  contactIds.map((contactId) => ({
    contactId,
    status: 'failed',
    provider: 'brevo',
    error,
  }));

export async function handleRequest(request, env = {}, deps = {}) {
  const fetchFn = deps.fetchFn ?? fetch;
  const origin = request.headers.get('Origin');
  const cors = corsHeaders(origin, env);

  if (request.method === 'OPTIONS') {
    if (!cors) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers: cors });
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'method_not_allowed' }, 405, cors);
  }
  if (!cors) { logFailure('cors', 'origin_not_allowed'); return jsonResponse({ error: 'origin_not_allowed' }, 403, null); }

  if (env.EMERGENCY_EMAIL_DISABLED === 'true') {
    logFailure('config', 'email_disabled');
    return jsonResponse({ error: 'email_disabled' }, 503, cors);
  }
  const kv = env.RATE_LIMIT_KV ?? null;
  if (!kv && env.ALLOW_UNBOUND_KV_DEV !== 'true') {
    logFailure('config', 'kv_unbound');
    return jsonResponse({ error: 'email_not_configured' }, 503, cors);
  }
  if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) {
    logFailure('config', 'brevo_not_configured');
    return jsonResponse({ error: 'email_not_configured' }, 503, cors);
  }

  const projectId = env.FIREBASE_PROJECT_ID || 'anotherpanicattack';
  const authHeader = request.headers.get('Authorization') ?? '';
  const idToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice('Bearer '.length).trim()
    : '';
  const caller = idToken
    ? await verifyFirebaseIdToken(idToken, projectId, { fetchFn })
    : null;
  if (!caller) { logFailure('auth', 'unauthenticated'); return jsonResponse({ error: 'unauthenticated' }, 401, cors); }

  let body;
  try {
    body = await request.json();
  } catch {
    logFailure('validate', 'invalid_json');
    return jsonResponse({ error: 'invalid_json' }, 400, cors);
  }
  const validated = validateBody(body);
  if (!validated.ok) { logFailure('validate', validated.error); return jsonResponse({ error: validated.error }, 400, cors); }
  const value = validated.value;

  // Peek idempotency BEFORE loading contacts: a replay returns its
  // stored results (or 409 in-flight) even if Firestore is down, so
  // a contacts failure can never make the client fall back and
  // duplicate an already-sent/in-flight alert.
  let peeked = null;
  if (kv) {
    peeked = await peekIdempotency(kv, caller.uid, value.idempotencyKey);
    if (peeked.state === 'duplicate') {
      return jsonResponse(
        { results: peeked.duplicateResults, duplicate: true },
        200,
        cors,
      );
    }
    if (peeked.state === 'in_progress') {
      logFailure('idempotency', 'duplicate_in_progress');
      return jsonResponse({ error: 'duplicate_in_progress' }, 409, cors);
    }
  }

  // Resolve contacts BEFORE reserving caps: a Firestore timeout here
  // is definitive (nothing sent, no caps consumed) and the client
  // may safely fall back. Only a brand-new key reaches this point.
  let savedContacts;
  try {
    savedContacts = await loadSavedContacts(projectId, caller.uid, idToken, fetchFn);
  } catch {
    logFailure('contacts_load', 'contacts_unavailable');
    const results = failedResults(value.contactIds, 'contacts_unavailable');
    return jsonResponse({ error: 'contacts_unavailable', results }, 502, cors);
  }

  let reservation = { state: 'reserved', idemKey: null };
  if (kv) {
    reservation = await reserveSend(
      kv, caller.uid, value.idempotencyKey, new Date(), peeked,
    );
    if (reservation.state === 'duplicate') {
      return jsonResponse(
        { results: reservation.duplicateResults, duplicate: true },
        200,
        cors,
      );
    }
    if (reservation.state === 'in_progress') {
      logFailure('idempotency', 'duplicate_in_progress');
      return jsonResponse({ error: 'duplicate_in_progress' }, 409, cors);
    }
    if (reservation.state === 'rate_limited') {
      logFailure('rate_limit', 'rate_limited');
      return jsonResponse(
        { error: 'rate_limited', results: failedResults(value.contactIds, 'rate_limited') },
        429,
        cors,
      );
    }
  }


  const { subject, text } = buildEmailText(value);
  const recipients = resolveRecipients(value.contactIds, savedContacts);
  // Bounded parallel (3) so 10 recipients x 10s Brevo timeout cannot
  // blow the client's 30s Worker budget serially. Order preserved;
  // each result is distinctly sent / unconfirmed / failed.
  const results = new Array(recipients.length);
  let nextIndex = 0;
  async function sendOne(recipient) {
    if (!recipient.ok) {
      logFailure('recipient_resolve', recipient.error);
      return {
        contactId: recipient.contactId,
        status: 'failed',
        provider: 'brevo',
        error: recipient.error,
      };
    }
    if (kv && !(await reserveRecipient(kv, recipient.email))) {
      logFailure('rate_limit', 'recipient_rate_limited');
      return {
        contactId: recipient.contactId,
        status: 'failed',
        provider: 'brevo',
        error: 'recipient_rate_limited',
      };
    }
    try {
      const sent = await sendViaBrevo(
        env,
        {
          recipient,
          subject,
          text,
          replyToEmail: caller.email,
          idempotencyKey: await brevoIdempotencyUuid(value.idempotencyKey, recipient.contactId),
        },
        fetchFn,
      );
      return { contactId: recipient.contactId, ...sent };
    } catch {
      logFailure('brevo_send', 'brevo_unconfirmed');
      // Unexpected throw around the Brevo call: acceptance unknown.
      return {
        contactId: recipient.contactId,
        status: 'unconfirmed',
        provider: 'brevo',
        error: 'brevo_unconfirmed',
      };
    }
  }
  async function lane() {
    while (nextIndex < recipients.length) {
      const i = nextIndex;
      nextIndex += 1;
      results[i] = await sendOne(recipients[i]);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(3, recipients.length) }, () => lane()),
  );

  await completeSend(kv, reservation.idemKey, results);
  return jsonResponse({ results }, 200, cors);
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
