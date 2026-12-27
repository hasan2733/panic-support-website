/**
 * Prescription photo assist (Phase 2): transcribe a prescription photo
 * into editable routine drafts using the user's OWN OpenRouter key
 * (Settings pattern). No bundled/paid key, no keyless fallback —
 * keyless models are not relied on for vision or health data.
 *
 * Safety contract (medicine-ai-design.md):
 * - The image is held in memory only for the request; never stored.
 * - Transcription only: never infer doses, add medicines, or advise.
 * - Output is a draft. Nothing is saved until the user confirms each
 *   item on the confirm/edit screen.
 */
import { getStoredKey, getStoredModel } from '../hooks/useSyncedSettings';
import type { RoutineFood } from './routine';

export interface PrescriptionDraft {
  name: string;
  times: string[];
  food: RoutineFood | null;
  days: number[];
  note: string;
  confidence: number;
  uncertainFields: string[];
}

export const PRESCRIPTION_PROMPT = [
  'Transcribe this prescription photo into strict JSON only, no other text:',
  '{"items":[{"name":"...","times":["HH:MM"],"food":"before|after|with|null",',
  '"days":[0-6]|null,"note":"...","confidence":0.0,"uncertainFields":["name"]}]}',
  'Rules: copy only what is written. Never infer or change a dose, never add',
  'a medicine, never give medical advice. If a field is illegible, leave it',
  'empty/null and list it in uncertainFields. Times must be 24h HH:MM; if the',
  'prescription says morning/night without a clock time, leave times empty',
  'and mark "times" uncertain. Put dose text exactly as written in note.',
].join(' ');

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function sanitizeDraft(value: unknown): PrescriptionDraft | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  if (!name) return null;
  const times = Array.isArray(raw.times)
    ? [...new Set(raw.times.filter((t): t is string => typeof t === 'string' && TIME_RE.test(t)))].sort()
    : [];
  const food =
    raw.food === 'before' || raw.food === 'after' || raw.food === 'with'
      ? raw.food
      : null;
  const days = Array.isArray(raw.days)
    ? [...new Set(raw.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : [];
  const confidence =
    typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)
      ? Math.min(1, Math.max(0, raw.confidence))
      : 0;
  const uncertainFields = Array.isArray(raw.uncertainFields)
    ? raw.uncertainFields.filter((f): f is string => typeof f === 'string').slice(0, 8)
    : [];
  return {
    name,
    times,
    food,
    days,
    note: typeof raw.note === 'string' ? raw.note.trim().slice(0, 300) : '',
    confidence,
    uncertainFields,
  };
}

/** Parses the model reply; malformed output yields no drafts, never a guess. */
export function parsePrescriptionReply(text: string): PrescriptionDraft[] {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    if (!Array.isArray(parsed.items)) return [];
    return parsed.items
      .map(sanitizeDraft)
      .filter((d): d is PrescriptionDraft => d !== null)
      .slice(0, 20);
  } catch {
    return [];
  }
}

export type PrescriptionResult =
  | { ok: true; drafts: PrescriptionDraft[] }
  | { ok: false; reason: 'no-key' | 'provider' | 'empty' };

/**
 * Sends the in-memory image data URL to OpenRouter with the user's own
 * key. The caller owns the image lifecycle and must drop it after.
 */
export async function extractPrescription(
  imageDataUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PrescriptionResult> {
  const key = getStoredKey();
  if (!key) return { ok: false, reason: 'no-key' };
  try {
    const response = await fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
        'HTTP-Referer': typeof location !== 'undefined' ? location.origin : '',
        'X-Title': 'Panic Support Website',
      },
      body: JSON.stringify({
        model: getStoredModel(),
        max_tokens: 1200,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: PRESCRIPTION_PROMPT },
              { type: 'image_url', image_url: { url: imageDataUrl } },
            ],
          },
        ],
      }),
    });
    if (!response.ok) return { ok: false, reason: 'provider' };
    const data = (await response.json()) as {
      choices?: { message?: { content?: unknown } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    const drafts = parsePrescriptionReply(typeof content === 'string' ? content : '');
    return drafts.length ? { ok: true, drafts } : { ok: false, reason: 'empty' };
  } catch {
    return { ok: false, reason: 'provider' };
  }
}

/**
 * Downscales a picked photo in memory (max 1600px, JPEG). Re-encoding
 * via canvas strips EXIF. Returns null when the file is not a readable
 * image. Nothing is written to storage.
 */
export async function preparePrescriptionImage(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
