/**
 * AI chat provider and keyless model selection.
 *
 * Supports:
 * - Keyless AI: verified CORS-enabled keyless models (LLM7 free tier +
 *   Pollinations anonymous models) plus an always-available on-device
 *   offline CBT guide fallback.
 * - Own API key: OpenRouter with user-supplied API key and model presets.
 */
import { getStoredKey } from '../hooks/useSyncedSettings';
import { getActiveDataScope, scopedKey } from './dataStores';

export type ChatProvider = 'keyless' | 'own-key';
export type KeylessBackend = 'llm7' | 'pollinations' | 'local';

export interface KeylessModelOption {
  /** Stable identifier stored in localStorage, e.g. `llm7:gemma4:31b`. */
  id: string;
  backend: KeylessBackend;
  /** Model ID sent to the upstream endpoint. */
  model: string;
  label: string;
  badge: string;
  note: string;
}

export const KEYLESS_MODELS: KeylessModelOption[] = [
  {
    id: 'llm7:gemma4:31b',
    backend: 'llm7',
    model: 'gemma4:31b',
    label: 'Gemma 4 31B',
    badge: 'Warm & clear',
    note: 'Free via LLM7 · no key needed',
  },
  {
    id: 'llm7:gpt-oss:20b',
    backend: 'llm7',
    model: 'gpt-oss:20b',
    label: 'GPT-OSS 20B',
    badge: 'Balanced',
    note: 'Free via LLM7 · no key needed',
  },
  {
    id: 'llm7:mistral-Nemo-Instruct-2407',
    backend: 'llm7',
    model: 'mistral-Nemo-Instruct-2407',
    label: 'Mistral Nemo',
    badge: 'Fast',
    note: 'Free via LLM7 · no key needed',
  },
  {
    id: 'pollinations:openai',
    backend: 'pollinations',
    model: 'openai',
    label: 'GPT-Luna (Pollinations)',
    badge: 'Classic',
    note: 'Free via Pollinations · ~1 msg / 45s',
  },
  {
    id: 'pollinations:ovh-reasoning',
    backend: 'pollinations',
    model: 'ovh-reasoning',
    label: 'Reasoning (Pollinations)',
    badge: 'Thoughtful',
    note: 'Free via Pollinations · ~1 msg / 45s',
  },
  {
    id: 'local:cbt-coach',
    backend: 'local',
    model: 'local-cbt',
    label: 'Offline CBT Guide',
    badge: 'Instant · Offline',
    note: 'Runs privately on your device · zero limits',
  },
];

export const OPENROUTER_FREE_PRESETS: { id: string; label: string }[] = [
  { id: 'openai/gpt-oss-20b:free', label: 'GPT-OSS 20B (Free)' },
  { id: 'openrouter/free', label: 'OpenRouter Auto Free Router' },
  { id: 'google/gemma-3-27b-it:free', label: 'Gemma 3 27B (Free)' },
  {
    id: 'meta-llama/llama-3.3-70b-instruct:free',
    label: 'Llama 3.3 70B (Free)',
  },
  {
    id: 'mistralai/mistral-small-3.1-24b-instruct:free',
    label: 'Mistral Small 3.1 (Free)',
  },
];

const PROVIDER_STORAGE = 'psw_chat_provider';
const KEYLESS_MODEL_STORAGE = 'psw_keyless_model';
// Scoped per account/guest (guest keeps the historical keys) so a
// provider/model choice never leaks between accounts.
const providerKey = () => scopedKey(PROVIDER_STORAGE, getActiveDataScope());
const keylessModelKey = () =>
  scopedKey(KEYLESS_MODEL_STORAGE, getActiveDataScope());

export function getChatProvider(): ChatProvider {
  try {
    const saved = localStorage.getItem(providerKey());
    if (saved === 'keyless' || saved === 'own-key') return saved;
  } catch {
    /* storage unavailable */
  }
  return getStoredKey().length > 0 ? 'own-key' : 'keyless';
}

export function setChatProvider(provider: ChatProvider) {
  try {
    localStorage.setItem(providerKey(), provider);
  } catch {
    /* storage unavailable */
  }
}

export function getKeylessModelId(): string {
  try {
    const saved = localStorage.getItem(keylessModelKey());
    if (saved) return saved;
  } catch {
    /* storage unavailable */
  }
  return KEYLESS_MODELS[0].id;
}

export function setKeylessModelId(id: string) {
  try {
    localStorage.setItem(keylessModelKey(), id);
  } catch {
    /* storage unavailable */
  }
}

export function resolveKeylessModel(
  id: string,
  extraModels: KeylessModelOption[] = [],
): KeylessModelOption {
  const all = [...KEYLESS_MODELS, ...extraModels];
  return all.find((m) => m.id === id) ?? KEYLESS_MODELS[0];
}

interface Llm7ModelEntry {
  id?: string;
  tier?: string;
  model_type?: string;
  usage_based_only?: boolean;
}

/**
 * Discover any additional free (`turbo`) chat models currently exposed by LLM7.
 * Falls back cleanly to built-in KEYLESS_MODELS if offline or unavailable.
 */
export async function fetchLiveKeylessModels(
  signal?: AbortSignal,
): Promise<KeylessModelOption[]> {
  try {
    const res = await fetch('https://api.llm7.io/v1/models', { signal });
    if (!res.ok) return [];
    const payload = (await res.json()) as { data?: unknown };
    const entries = Array.isArray(payload?.data)
      ? payload.data.slice(0, 100)
      : [];
    const known = new Set(KEYLESS_MODELS.map((m) => m.id));
    const discovered: KeylessModelOption[] = [];
    for (const rawEntry of entries) {
      const entry = rawEntry as Llm7ModelEntry;
      if (
        typeof entry.id !== 'string' ||
        entry.id.length > 100 ||
        !/^[A-Za-z0-9._:/-]+$/.test(entry.id) ||
        entry.model_type !== 'chat' ||
        entry.usage_based_only === true ||
        entry.tier !== 'turbo'
      ) {
        continue;
      }
      const optionId = `llm7:${entry.id}`;
      if (known.has(optionId)) continue;
      known.add(optionId);
      discovered.push({
        id: optionId,
        backend: 'llm7',
        model: entry.id,
        label: entry.id,
        badge: 'Free · Live',
        note: 'Free via LLM7 · no key needed',
      });
    }
    return discovered.slice(0, 20);
  } catch {
    return [];
  }
}
