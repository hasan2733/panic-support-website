/**
 * Expiring clinician share packet (#387).
 *
 * Design & privacy limits (zero-cost $0, zero backend):
 * - Everything is encrypted client-side with a fresh 256-bit AES-GCM key
 *   and random 12-byte IV, binding the random packet `id` as AAD.
 * - The decryption key lives strictly in the URL `#share=...&k=...`
 *   fragment (or QR / user-supplied paste) and is NEVER sent to a server,
 *   NEVER included in the encrypted envelope or `.psw-share.json` file,
 *   and NEVER saved to localStorage/IndexedDB/Firestore.
 * - Expiry (`1h` / `24h` / `7d`) is verified inside the authenticated
 *   ciphertext, so tampering with the expiry or payload fails GCM auth.
 * - Revocation: because no server holds share packets or plaintext,
 *   revoking records the opaque packet UUID locally on this device
 *   (`psw_share_revoked_v1`), immediately blocking reopening here. It
 *   cannot remotely erase a link or file already opened on another device.
 * - Guest behaviour: explicitly supported using device-local encrypted
 *   data only (check-ins + medicine/routine reminders); no account needed.
 */
import {
  alwaysScopedKey,
  getActiveDataScope,
  type DataScope,
} from './dataStores';

export type ShareExpiryOption = '1h' | '24h' | '7d';
export type ShareSectionId = 'checkIns' | 'episodes' | 'routine';

export const SHARE_PACKETS_KEY = 'psw_share_packets_v1';
export const SHARE_REVOKED_KEY = 'psw_share_revoked_v1';

export const EXPIRY_MS: Record<ShareExpiryOption, number> = {
  '1h': 60 * 60_000,
  '24h': 24 * 60 * 60_000,
  '7d': 7 * 24 * 60 * 60_000,
};

export interface SharedCheckInRow {
  date: string;
  mood: number | null;
  anxietyAvg: number | null;
  sleepHours: number | null;
  note?: string;
}

export interface SharedEpisodeRow {
  date: string;
  classification: 'yes' | 'no' | 'unsure';
  intensity: number;
  symptoms: string[];
  context: string;
  afterwards: string;
  minutesToNormal: number | null;
}

export interface SharedRoutineRow {
  name: string;
  type: string;
  times: string[];
  food: string | null;
  enabled: boolean;
}

export interface SharePacketData {
  checkIns?: SharedCheckInRow[];
  episodes?: SharedEpisodeRow[];
  routine?: SharedRoutineRow[];
}

export interface SharePacketPayload {
  v: 1;
  id: string;
  createdAt: number;
  expiresAt: number;
  rangeStart: string;
  rangeEnd: string;
  lang: 'en' | 'bn';
  sections: ShareSectionId[];
  data: SharePacketData;
}

export interface EncryptedShareEnvelope {
  v: 1;
  id: string;
  iv: string;
  ct: string;
}

export interface SharePacketMeta {
  id: string;
  createdAt: number;
  expiresAt: number;
  rangeStart: string;
  rangeEnd: string;
  sections: ShareSectionId[];
  revoked: boolean;
}

export type DecryptPacketResult =
  | { status: 'ok'; payload: SharePacketPayload }
  | { status: 'expired'; expiresAt: number }
  | { status: 'revoked'; packetId: string }
  | { status: 'invalid' };

export interface CreateSharePacketInput {
  sections: readonly ShareSectionId[];
  data: SharePacketData;
  rangeStart: string;
  rangeEnd: string;
  lang: 'en' | 'bn';
  expiresIn: ShareExpiryOption;
  baseUrl?: string;
  nowMs?: number;
}

export interface CreatedSharePacket {
  envelope: EncryptedShareEnvelope;
  keyBase64Url: string;
  shareUrl: string;
  fragment: string;
  meta: SharePacketMeta;
  payload: SharePacketPayload;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function makePacketId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const rnd = crypto.getRandomValues(new Uint8Array(16));
  return bytesToBase64Url(rnd);
}

/**
 * Strictly picks only the user-consented sections and safe fields.
 * Nothing extra (email, uid, chat content, unrequested sections) ever
 * enters the encrypted payload.
 */
export function buildConsentedData(
  sections: readonly ShareSectionId[],
  source: SharePacketData,
): SharePacketData {
  const selected = new Set(sections);
  const out: SharePacketData = {};
  if (selected.has('checkIns') && source.checkIns) {
    out.checkIns = source.checkIns.map((c) => ({
      date: c.date,
      mood: c.mood,
      anxietyAvg: c.anxietyAvg,
      sleepHours: c.sleepHours,
      ...(c.note?.trim() ? { note: c.note.trim().slice(0, 500) } : {}),
    }));
  }
  if (selected.has('episodes') && source.episodes) {
    out.episodes = source.episodes.map((e) => ({
      date: e.date,
      classification: e.classification,
      intensity: e.intensity,
      symptoms: [...e.symptoms],
      context: e.context.slice(0, 200),
      afterwards: e.afterwards.slice(0, 300),
      minutesToNormal: e.minutesToNormal,
    }));
  }
  if (selected.has('routine') && source.routine) {
    out.routine = source.routine.map((r) => ({
      name: r.name.slice(0, 80),
      type: r.type,
      times: [...r.times],
      food: r.food,
      enabled: Boolean(r.enabled),
    }));
  }
  return out;
}

export function encodeShareFragment(
  envelope: EncryptedShareEnvelope,
  keyBase64Url: string,
): string {
  const envB64 = bytesToBase64Url(
    new TextEncoder().encode(JSON.stringify(envelope)),
  );
  return `#share=${envB64}&k=${keyBase64Url}`;
}

export function parseShareFragment(hash: string): {
  envelope: EncryptedShareEnvelope;
  keyBase64Url: string;
} | null {
  try {
    if (!hash.startsWith('#share=')) return null;
    const params = new URLSearchParams(hash.slice(1));
    const rawEnv = params.get('share');
    const key = params.get('k');
    if (!rawEnv || !key || key.length < 32) return null;
    const envJson = new TextDecoder().decode(base64UrlToBytes(rawEnv));
    const parsed = JSON.parse(envJson) as Partial<EncryptedShareEnvelope>;
    if (
      parsed.v !== 1 ||
      typeof parsed.id !== 'string' ||
      !parsed.id ||
      typeof parsed.iv !== 'string' ||
      typeof parsed.ct !== 'string'
    ) {
      return null;
    }
    return {
      envelope: { v: 1, id: parsed.id, iv: parsed.iv, ct: parsed.ct },
      keyBase64Url: key,
    };
  } catch {
    return null;
  }
}

export async function createSharePacket(
  input: CreateSharePacketInput,
): Promise<CreatedSharePacket> {
  const nowMs = input.nowMs ?? Date.now();
  const id = makePacketId();
  const expiresAt = nowMs + EXPIRY_MS[input.expiresIn];
  const sections = [...new Set(input.sections)];
  const data = buildConsentedData(sections, input.data);
  const payload: SharePacketPayload = {
    v: 1,
    id,
    createdAt: nowMs,
    expiresAt,
    rangeStart: input.rangeStart,
    rangeEnd: input.rangeEnd,
    lang: input.lang,
    sections,
    data,
  };

  const key = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
  const rawKey = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  const keyBase64Url = bytesToBase64Url(rawKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const aad = new TextEncoder().encode(id);

  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      key,
      plaintext,
    ),
  );

  const envelope: EncryptedShareEnvelope = {
    v: 1,
    id,
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(ciphertext),
  };
  const fragment = encodeShareFragment(envelope, keyBase64Url);
  const origin =
    input.baseUrl ??
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://anotherpanicattack.web.app/');

  return {
    envelope,
    keyBase64Url,
    fragment,
    shareUrl: `${origin}${fragment}`,
    payload,
    meta: {
      id,
      createdAt: nowMs,
      expiresAt,
      rangeStart: input.rangeStart,
      rangeEnd: input.rangeEnd,
      sections,
      revoked: false,
    },
  };
}

export async function decryptSharePacket(
  envelope: EncryptedShareEnvelope,
  keyBase64Url: string,
  options: { nowMs?: number; revokedIds?: readonly string[] } = {},
): Promise<DecryptPacketResult> {
  const nowMs = options.nowMs ?? Date.now();
  const revoked = new Set(options.revokedIds ?? readRevokedIds());
  if (revoked.has(envelope.id)) {
    return { status: 'revoked', packetId: envelope.id };
  }
  try {
    if (
      envelope.v !== 1 ||
      typeof envelope.id !== 'string' ||
      !envelope.id ||
      typeof envelope.iv !== 'string' ||
      typeof envelope.ct !== 'string'
    ) {
      return { status: 'invalid' };
    }
    const keyBytes = base64UrlToBytes(keyBase64Url.trim());
    if (keyBytes.length !== 32) return { status: 'invalid' };
    const key = await crypto.subtle.importKey(
      'raw',
      keyBytes,
      { name: 'AES-GCM' },
      false,
      ['decrypt'],
    );
    const iv = base64UrlToBytes(envelope.iv);
    const ct = base64UrlToBytes(envelope.ct);
    const aad = new TextEncoder().encode(envelope.id);
    const plainBytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      key,
      ct,
    );
    const parsed = JSON.parse(
      new TextDecoder().decode(plainBytes),
    ) as SharePacketPayload;
    if (
      !parsed ||
      parsed.v !== 1 ||
      parsed.id !== envelope.id ||
      typeof parsed.expiresAt !== 'number' ||
      !Number.isFinite(parsed.expiresAt) ||
      !parsed.data ||
      typeof parsed.data !== 'object'
    ) {
      return { status: 'invalid' };
    }
    if (revoked.has(parsed.id)) {
      return { status: 'revoked', packetId: parsed.id };
    }
    if (nowMs >= parsed.expiresAt) {
      return { status: 'expired', expiresAt: parsed.expiresAt };
    }
    return { status: 'ok', payload: parsed };
  } catch {
    return { status: 'invalid' };
  }
}

/* ------------------------------------------------------------------ */
/* Scoped local metadata & revocation registry (no health data, no key)*/
/* ------------------------------------------------------------------ */

const packetsStorageKey = (scope: DataScope) =>
  alwaysScopedKey(SHARE_PACKETS_KEY, scope);
const revokedStorageKey = (scope: DataScope) =>
  alwaysScopedKey(SHARE_REVOKED_KEY, scope);

export function readRevokedIds(
  scope: DataScope = getActiveDataScope(),
): string[] {
  try {
    const raw = localStorage.getItem(revokedStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

export function isPacketRevoked(
  id: string,
  scope: DataScope = getActiveDataScope(),
): boolean {
  return readRevokedIds(scope).includes(id);
}

export function listSharePacketMeta(
  scope: DataScope = getActiveDataScope(),
): SharePacketMeta[] {
  try {
    const raw = localStorage.getItem(packetsStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const revoked = new Set(readRevokedIds(scope));
    return parsed
      .filter((x): x is SharePacketMeta => Boolean(x && typeof x.id === 'string'))
      .map((m) => ({ ...m, revoked: m.revoked || revoked.has(m.id) }))
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export function recordSharePacketMeta(
  meta: SharePacketMeta,
  scope: DataScope = getActiveDataScope(),
): void {
  const next = [
    meta,
    ...listSharePacketMeta(scope).filter((m) => m.id !== meta.id),
  ].slice(0, 20);
  try {
    localStorage.setItem(packetsStorageKey(scope), JSON.stringify(next));
  } catch {
    /* best effort */
  }
}

export function revokeSharePacket(
  id: string,
  scope: DataScope = getActiveDataScope(),
): void {
  const revoked = [...new Set([id, ...readRevokedIds(scope)])].slice(0, 200);
  const meta = listSharePacketMeta(scope).map((m) =>
    m.id === id ? { ...m, revoked: true } : m,
  );
  try {
    localStorage.setItem(revokedStorageKey(scope), JSON.stringify(revoked));
    localStorage.setItem(packetsStorageKey(scope), JSON.stringify(meta));
  } catch {
    /* best effort */
  }
}

export function clearSharePacketRegistry(
  scope: DataScope = getActiveDataScope(),
): void {
  try {
    localStorage.removeItem(packetsStorageKey(scope));
    localStorage.removeItem(revokedStorageKey(scope));
  } catch {
    /* ignore */
  }
}
