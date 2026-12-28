/** Types for the plain-JS Worker helpers, used by unit tests in src/lib. */
export const FETCH_TIMEOUTS_MS: { jwks: number; firestore: number; brevo: number };
export function timeoutSignal(ms: number): AbortSignal;
export function isTimeoutError(error: unknown): boolean;
export function escapeHtml(value: string): string;
export const DEFAULT_ALLOWED_ORIGINS: string[];
export const LIMITS: {
  maxContactIds: number;
  maxContactIdLength: number;
  maxNoteLength: number;
  maxSenderNameLength: number;
  maxSymptoms: number;
  hourlySendsPerUser: number;
  dailySendsPerUser: number;
  dailySendsPerRecipient: number;
  dailySendsGlobal: number;
};
export const TEMPLATES: Record<
  string,
  { subject: { en: string; bn: string }; body: { en: string; bn: string } }
>;
export const ALLOWED_SYMPTOMS: string[];
export function sha256Hex(value: string): Promise<string>;
export function logFailure(stage: string, category: string): void;
export function brevoIdempotencyUuid(
  idempotencyKey: string,
  contactId: string,
): Promise<string>;
export function allowedOrigins(env?: Record<string, unknown>): string[];
export function corsHeaders(
  origin: string | null,
  env?: Record<string, unknown>,
): Record<string, string> | null;
export interface WorkerEmailValue {
  contactIds: string[];
  templateId: string;
  lang: 'en' | 'bn';
  note?: string;
  symptoms: string[];
  location?: { latitude: number; longitude: number };
  senderName?: string;
  idempotencyKey: string;
}
export function validateBody(
  body: unknown,
): { ok: true; value: WorkerEmailValue } | { ok: false; error: string };
export function buildEmailText(value: WorkerEmailValue): {
  subject: string;
  text: string;
};
export function parseTrustedContactsDoc(
  doc: unknown,
): Array<{ id: string; name?: string; email?: string }>;
export function resolveRecipients(
  contactIds: string[],
  savedContacts: Array<{ id: string; name?: string; email?: string }>,
): Array<
  | { contactId: string; ok: true; email: string; name?: string }
  | { contactId: string; ok: false; error: string }
>;
export type KvLike = {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    opts?: { expirationTtl?: number },
  ): Promise<void>;
};
export function reserveSend(
  kv: KvLike,
  uid: string,
  idempotencyKey: string,
  now?: Date,
): Promise<{
  state: 'reserved' | 'duplicate' | 'in_progress' | 'rate_limited';
  idemKey?: string | null;
  duplicateResults?: unknown[];
}>;
export function reserveRecipient(
  kv: KvLike,
  email: string,
  now?: Date,
): Promise<boolean>;
export function completeSend(
  kv: KvLike | null,
  idemKey: string | null | undefined,
  results: unknown[],
): Promise<void>;
export function isVerifiedPayload(payload: unknown): boolean;
export function verifyFirebaseIdToken(
  token: string,
  projectId: string,
  opts?: { fetchFn?: typeof fetch; nowSeconds?: number },
): Promise<{ uid: string; email?: string } | null>;
export function handleRequest(
  request: Request,
  env?: Record<string, unknown>,
  deps?: { fetchFn?: typeof fetch },
): Promise<Response>;
