/**
 * In-progress CBT journal draft, AES-GCM encrypted at rest.
 *
 * The draft holds sensitive free text, so it gets the same
 * treatment as check-ins/emergency contacts: an encrypted envelope
 * under the account-scoped key `psw_journal_draft_<uid|guest>`
 * (registered in dataStores, so export/delete-all/logout cover it).
 * Pre-encryption plain-JSON drafts are read once and re-saved
 * encrypted. The legacy unscoped key is never adopted — it cannot
 * be attributed to an account safely — and is deleted on sight by
 * the component / registry legacy cleanup.
 */
import type { DataScope } from './dataStores';
import { createEncryptedObjectStore } from './encryptedObjectStore';

export const JOURNAL_DRAFT_FIELDS = [
  'situation',
  'automaticThought',
  'evidenceFor',
  'evidenceAgainst',
  'alternativeThought',
  'balancedResponse',
  'nextAction',
] as const;

export type JournalDraftField = (typeof JOURNAL_DRAFT_FIELDS)[number];
export type JournalDraft = Record<JournalDraftField, string>;

export const emptyJournalDraft = (): JournalDraft => ({
  situation: '',
  automaticThought: '',
  evidenceFor: '',
  evidenceAgainst: '',
  alternativeThought: '',
  balancedResponse: '',
  nextAction: '',
});

export function parseJournalDraft(value: unknown): JournalDraft {
  const draft = emptyJournalDraft();
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    for (const field of JOURNAL_DRAFT_FIELDS) {
      if (typeof record[field] === 'string') draft[field] = record[field];
    }
  }
  return draft;
}

export const isJournalDraftEmpty = (draft: JournalDraft): boolean =>
  JOURNAL_DRAFT_FIELDS.every((field) => !draft[field].trim());

export const journalDraftStorageKey = (scope: DataScope): string =>
  `psw_journal_draft_${scope ?? 'guest'}`;

const store = createEncryptedObjectStore<JournalDraft>({
  keyId: 'journal-draft-aes-gcm',
  storageKey: journalDraftStorageKey,
  storageKeyPrefix: 'psw_journal_draft_',
  parse: parseJournalDraft,
  empty: emptyJournalDraft,
  changedEvent: 'psw-journal-draft-changed',
});

/** Sync read; `pending` while an encrypted draft is decrypting. */
export const readJournalDraft = (
  scope: DataScope,
): { draft: JournalDraft; pending: boolean } => {
  const { value, pending } = store.read(scope);
  return { draft: value, pending };
};

/** Async read that waits for decryption/migration (export/import). */
export const readJournalDraftAsync = (
  scope: DataScope,
): Promise<JournalDraft> => store.readAsync(scope);

export const writeJournalDraft = (
  draft: JournalDraft,
  scope: DataScope,
): void => store.write(draft, scope);

export const removeJournalDraft = (scope: DataScope): void =>
  store.remove(scope);

export const flushJournalDraftWrites = (scope: DataScope): Promise<void> =>
  store.flush(scope);

export const decryptJournalDraft = (raw: string): Promise<JournalDraft> =>
  store.decryptRaw(raw);
export const clearJournalDraftCache = (scope: DataScope): void =>
  store.clearCache(scope);

export const subscribeJournalDraft = (onChange: () => void): (() => void) =>
  store.subscribe(onChange);
