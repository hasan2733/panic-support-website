/**
 * Free Worker/Brevo attempt (issue #122), lazy-loaded from reachOut so
 * the entry bundle does not grow for a path that only runs when
 * VITE_EMERGENCY_EMAIL_ENDPOINT is configured and the user is signed in.
 *
 * The client sends a templateId + structured fields only — never a
 * free-form subject/message and never recipient addresses. The Worker
 * builds the email server-side (anti-spam-relay) and resolves saved
 * trusted-contact IDs to emails itself.
 */
import type { AutoEmailInput, AutoEmailResult } from './reachOut';

export interface WorkerEmailFields {
  templateId: 'panic' | 'anxiety' | 'low' | 'quick';
  lang: 'en' | 'bn';
  /** Optional user note, capped at 500 chars by the Worker. */
  note?: string;
  /** Stored English symptom wordings from the fixed allowlist. */
  symptoms?: string[];
  includeLocation?: boolean;
  location?: { latitude: number; longitude: number } | null;
}

export type WorkerAttempt =
  | { kind: 'sent'; result: AutoEmailResult }
  | { kind: 'definitive-failure'; result: AutoEmailResult }
  | { kind: 'unconfirmed'; result: AutoEmailResult };

export async function sendViaWorker(
  input: AutoEmailInput,
  endpoint: string,
  idToken: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
  idempotencyKey: string,
): Promise<WorkerAttempt> {
  const fields = input.worker;
  if (!fields || !input.contactId) {
    return {
      kind: 'definitive-failure',
      result: { status: 'failed', reason: 'rejected', detail: 'no_worker_fields' },
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        contactIds: [input.contactId],
        templateId: fields.templateId,
        lang: fields.lang,
        ...(fields.note?.trim()
          ? { note: fields.note.trim().slice(0, 500) }
          : {}),
        ...(fields.symptoms?.length ? { symptoms: fields.symptoms } : {}),
        ...(fields.includeLocation && fields.location
          ? {
              includeLocation: true,
              location: {
                latitude: Math.round(fields.location.latitude * 10000) / 10000,
                longitude:
                  Math.round(fields.location.longitude * 10000) / 10000,
              },
            }
          : {}),
        senderName: input.senderName,
        idempotencyKey,
      }),
    });
  } catch (error) {
    const aborted =
      typeof error === 'object' &&
      error !== null &&
      (error as { name?: string }).name === 'AbortError';
    return {
      kind: 'unconfirmed',
      result: { status: 'failed', reason: aborted ? 'timeout' : 'network' },
    };
  } finally {
    clearTimeout(timer);
  }

  const raw = (await response.text?.().catch(() => '')) ?? '';
  let payload: {
    error?: unknown;
    results?: Array<{ contactId?: unknown; status?: unknown; error?: unknown }>;
  } | null;
  try {
    payload = JSON.parse(raw) as typeof payload;
  } catch {
    payload = null;
  }
  const mine = payload?.results?.find((r) => r.contactId === input.contactId);
  if (response.ok && mine?.status === 'sent') {
    return { kind: 'sent', result: { status: 'sent', provider: 'brevo' } };
  }
  // 409 = same idempotency key already in flight: the original may
  // still send, so never fall back to another provider.
  // Per-recipient Brevo timeout: may already have sent — never fall back.
  // Keep the safe error category as detail (allowlisted shape only,
  // never arbitrary Worker strings) so failures are diagnosable.
  const safeDetail = (v: unknown): string | undefined =>
    typeof v === 'string' && /^[a-z0-9_]{1,80}$/.test(v) ? v : undefined;
  if (mine?.status === 'unconfirmed') {
    const detail = safeDetail(mine.error);
    return {
      kind: 'unconfirmed',
      result: {
        status: 'failed',
        reason: 'timeout',
        ...(detail ? { detail } : {}),
      },
    };
  }
  if (response.status === 409) {
    const detail = safeDetail(payload?.error);
    return {
      kind: 'unconfirmed',
      result: {
        status: 'failed',
        reason: 'unconfirmed',
        ...(detail ? { detail } : {}),
      },
    };
  }
  // Definitive answers (401/403/400/429/502/503 or a per-contact
  // failure) mean the Worker did not send: safe to fall back.
  if (mine?.status === 'failed' || (!response.ok && payload?.error)) {
    return {
      kind: 'definitive-failure',
      result: {
        status: 'failed',
        reason: 'rejected',
        detail:
          safeDetail(mine?.error) ??
          safeDetail(payload?.error) ??
          `Worker HTTP ${response.status}`,
      },
    };
  }
  // Malformed/unconfirmed 200: may have sent, do not fall back.
  return { kind: 'unconfirmed', result: { status: 'failed', reason: 'unconfirmed' } };
}
