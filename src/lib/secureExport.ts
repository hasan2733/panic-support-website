/**
 * Passphrase-locked backup file: one encrypted file, WebCrypto only.
 *
 * The plain export (lib/db exportUserDataV2) is already complete and
 * scope-correct, so this module only seals that payload. PBKDF2-HMAC-SHA256
 * turns the passphrase into a 256-bit AES-GCM key with a fresh 16-byte salt,
 * and every file gets a fresh 12-byte IV. The envelope header (format,
 * version, KDF cost, salt, IV) is authenticated as AES-GCM additional data,
 * so editing any of it makes the file fail to open instead of quietly
 * deriving a different key.
 *
 * No network, no dependencies, no storage. The passphrase never leaves this
 * module's call stack: it is not written to the file, not kept in
 * localStorage and never logged. There is no recovery path — a forgotten
 * passphrase means the file cannot be opened by anyone, including the person
 * who made it.
 */
import {
  canonicalJson,
  validateBackup,
  type ValidatedBackup,
} from './dataStores';

export const SECURE_FILE_FORMAT = 'panic-support-secure-export';
export const SECURE_FILE_VERSION = 1;
/**
 * OWASP's 2023 floor for PBKDF2-HMAC-SHA256 is 600,000 iterations; the same
 * work factor already guards the PIN lock (lib/pinLock). A backup is written
 * and opened rarely, so ~0.3 s of key stretching on a phone is a fair trade
 * for making a stolen file expensive to guess against.
 */
export const SECURE_FILE_ITERATIONS = 600_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BITS = 128;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 4_000_000;
/** Guards against an absurd file before it reaches atob/AES-GCM. */
const MAX_CIPHERTEXT_BYTES = 128 * 1024 * 1024;

export type SecureFileErrorCode =
  | 'not-a-backup'
  | 'unsupported-version'
  | 'damaged'
  | 'wrong-passphrase'
  | 'missing-passphrase';

/** Calm, non-technical copy. The UI shows `message` as-is. */
const MESSAGES: Record<SecureFileErrorCode, string> = {
  'not-a-backup':
    'That file is not a panic-support encrypted backup. Choose the file you saved from this app.',
  'unsupported-version':
    'That backup was made by a different version of this app, so this version cannot open it. Update the app and try again. Your file has not been changed.',
  damaged:
    'That backup file looks incomplete or damaged, so it could not be opened. Try the original file again. Nothing on this device was changed.',
  'wrong-passphrase':
    'That passphrase did not open this backup. Check it and try again — or the file may have been changed after it was saved. Nothing on this device was changed.',
  'missing-passphrase': 'Enter the passphrase for this backup first.',
};

export class SecureFileError extends Error {
  readonly code: SecureFileErrorCode;

  constructor(code: SecureFileErrorCode, message = MESSAGES[code]) {
    super(message);
    this.name = 'SecureFileError';
    this.code = code;
  }
}

export interface SecureFileEnvelope {
  format: string;
  version: number;
  app: string;
  createdAt: number;
  kdf: {
    name: 'PBKDF2';
    hash: 'SHA-256';
    iterations: number;
    salt: string;
  };
  cipher: { name: 'AES-GCM'; iv: string; tagBits: number };
  payload: 'json';
  ciphertext: string;
}

type SecureFileHeader = Omit<SecureFileEnvelope, 'ciphertext'>;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function readBase64(
  value: unknown,
  expectedBytes?: number,
): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || value.length === 0) {
    throw new SecureFileError('damaged');
  }
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = base64ToBytes(value);
  } catch {
    throw new SecureFileError('damaged');
  }
  if (bytes.length === 0) throw new SecureFileError('damaged');
  if (expectedBytes !== undefined && bytes.length !== expectedBytes) {
    throw new SecureFileError('damaged');
  }
  return bytes;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function headerOf(envelope: SecureFileEnvelope): SecureFileHeader {
  return {
    format: envelope.format,
    version: envelope.version,
    app: envelope.app,
    createdAt: envelope.createdAt,
    kdf: envelope.kdf,
    cipher: envelope.cipher,
    payload: envelope.payload,
  };
}

/** Sorted-key bytes: encrypt and decrypt must build identical AAD. */
function headerBytes(header: SecureFileHeader): Uint8Array<ArrayBuffer> {
  return textEncoder.encode(canonicalJson(header));
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Seal a plain export payload into a versioned, authenticated envelope. */
export async function lockPayload(
  payload: unknown,
  passphrase: string,
): Promise<SecureFileEnvelope> {
  if (!passphrase) throw new SecureFileError('missing-passphrase');
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const header: SecureFileHeader = {
    format: SECURE_FILE_FORMAT,
    version: SECURE_FILE_VERSION,
    app: 'panic-support-website',
    createdAt: Date.now(),
    kdf: {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations: SECURE_FILE_ITERATIONS,
      salt: bytesToBase64(salt),
    },
    cipher: {
      name: 'AES-GCM',
      iv: bytesToBase64(iv),
      tagBits: TAG_BITS,
    },
    payload: 'json',
  };
  const key = await deriveKey(passphrase, salt, SECURE_FILE_ITERATIONS);
  const sealed = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: headerBytes(header),
      tagLength: TAG_BITS,
    },
    key,
    textEncoder.encode(JSON.stringify(payload)),
  );
  return { ...header, ciphertext: bytesToBase64(new Uint8Array(sealed)) };
}

/**
 * Shape-check an envelope before any key work. Version is checked first so a
 * newer file gets "update the app" rather than a misleading passphrase error,
 * and every header field is range-checked so a hostile file cannot make the
 * KDF run for minutes.
 */
export function readEnvelope(file: unknown): SecureFileEnvelope {
  if (!isRecord(file)) throw new SecureFileError('not-a-backup');
  if (file.format !== SECURE_FILE_FORMAT) {
    throw new SecureFileError('not-a-backup');
  }
  if (file.version !== SECURE_FILE_VERSION) {
    throw new SecureFileError('unsupported-version');
  }
  if (file.app !== 'panic-support-website' || file.payload !== 'json') {
    throw new SecureFileError('damaged');
  }
  if (
    typeof file.createdAt !== 'number' ||
    !Number.isFinite(file.createdAt) ||
    file.createdAt <= 0
  ) {
    throw new SecureFileError('damaged');
  }
  const kdf = file.kdf;
  if (
    !isRecord(kdf) ||
    kdf.name !== 'PBKDF2' ||
    kdf.hash !== 'SHA-256' ||
    typeof kdf.iterations !== 'number' ||
    !Number.isInteger(kdf.iterations) ||
    kdf.iterations < MIN_ITERATIONS ||
    kdf.iterations > MAX_ITERATIONS
  ) {
    throw new SecureFileError('damaged');
  }
  const cipher = file.cipher;
  if (
    !isRecord(cipher) ||
    cipher.name !== 'AES-GCM' ||
    cipher.tagBits !== TAG_BITS
  ) {
    throw new SecureFileError('damaged');
  }
  readBase64(kdf.salt);
  readBase64(cipher.iv, IV_BYTES);
  readBase64(file.ciphertext);
  return file as unknown as SecureFileEnvelope;
}

/** Parse the file text a user picked, then shape-check the envelope. */
export function parseSecureFile(text: string): SecureFileEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new SecureFileError('not-a-backup');
  }
  return readEnvelope(parsed);
}

/**
 * Open an envelope with the passphrase and return the payload it holds.
 * A wrong passphrase and a changed file are indistinguishable by design
 * (AES-GCM authentication), so both get the same calm message.
 */
export async function openPayload(
  file: unknown,
  passphrase: string,
): Promise<unknown> {
  const envelope = readEnvelope(file);
  if (!passphrase) throw new SecureFileError('missing-passphrase');
  const salt = readBase64(envelope.kdf.salt);
  const iv = readBase64(envelope.cipher.iv, IV_BYTES);
  const sealed = readBase64(envelope.ciphertext);
  if (sealed.length > MAX_CIPHERTEXT_BYTES) {
    throw new SecureFileError('damaged');
  }
  const key = await deriveKey(passphrase, salt, envelope.kdf.iterations);
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: headerBytes(headerOf(envelope)),
        tagLength: TAG_BITS,
      },
      key,
      sealed,
    );
  } catch {
    throw new SecureFileError('wrong-passphrase');
  }
  try {
    return JSON.parse(textDecoder.decode(plaintext)) as unknown;
  } catch {
    throw new SecureFileError('damaged');
  }
}

/** True when a plain export payload holds anything worth backing up. */
export function payloadHasData(payload: unknown): boolean {
  if (!isRecord(payload)) return false;
  const local = payload.local;
  if (isRecord(local) && Object.keys(local).length > 0) return true;
  const firestore = payload.firestore;
  if (!isRecord(firestore)) return false;
  return Object.values(firestore).some(
    (rows) => Array.isArray(rows) && rows.length > 0,
  );
}

interface ItemLabel {
  one: string;
  many: string;
  bn: string;
}

/** Plain-language names so the summary never shows registry ids. */
const COLLECTION_LABELS: Record<string, ItemLabel> = {
  thoughtRecords: {
    one: 'thought record',
    many: 'thought records',
    bn: 'থট রেকর্ড',
  },
  episodes: { one: 'episode', many: 'episodes', bn: 'এপিসোড' },
  reflections: { one: 'reflection', many: 'reflections', bn: 'রিফ্লেকশন' },
  practiceSessions: {
    one: 'practice session',
    many: 'practice sessions',
    bn: 'অনুশীলন সেশন',
  },
  favorites: { one: 'favourite', many: 'favourites', bn: 'প্রিয়' },
  faithNotes: { one: 'faith note', many: 'faith notes', bn: 'বিশ্বাসের নোট' },
  chatMessages: {
    one: 'chat message',
    many: 'chat messages',
    bn: 'চ্যাট বার্তা',
  },
  plans: { one: 'plan', many: 'plans', bn: 'প্ল্যান' },
  copingCards: { one: 'coping card', many: 'coping cards', bn: 'কোপিং কার্ড' },
  moodLogs: { one: 'mood log', many: 'mood logs', bn: 'মুড লগ' },
  sleepLogs: { one: 'sleep log', many: 'sleep logs', bn: 'ঘুমের লগ' },
  dailyCheckins: {
    one: 'daily check-in',
    many: 'daily check-ins',
    bn: 'দৈনিক চেক-ইন',
  },
  exposureSteps: {
    one: 'exposure step',
    many: 'exposure steps',
    bn: 'এক্সপোজার ধাপ',
  },
  routineItems: {
    one: 'routine reminder',
    many: 'routine reminders',
    bn: 'রুটিন রিমাইন্ডার',
  },
  routineLog: {
    one: 'routine log row',
    many: 'routine log rows',
    bn: 'রুটিন লগ',
  },
  copingFeedback: {
    one: 'coping feedback row',
    many: 'coping feedback rows',
    bn: 'কোপিং ফিডব্যাক',
  },
  prescriptions: {
    one: 'prescription record',
    many: 'prescription records',
    bn: 'প্রেসক্রিপশনের রেকর্ড',
  },
  prescriptionProfile: {
    one: 'patient profile',
    many: 'patient profiles',
    bn: 'রোগীর প্রোফাইল',
  },
  settings: { one: 'setting', many: 'settings', bn: 'সেটিং' },
  consents: {
    one: 'consent record',
    many: 'consent records',
    bn: 'সম্মতির রেকর্ড',
  },
};

const LOCAL_STORE_LABELS: Record<string, ItemLabel> = {
  consents: {
    one: 'consent record',
    many: 'consent records',
    bn: 'সম্মতির রেকর্ড',
  },
  dailyCheckinsLocal: { one: 'check-in', many: 'check-ins', bn: 'চেক-ইন' },
  checkinLearned: {
    one: 'check-in tip',
    many: 'check-in tips',
    bn: 'চেক-ইন টিপস',
  },
  calmRehearsals: {
    one: 'calm rehearsal practice',
    many: 'calm rehearsal practice',
    bn: 'শান্ত অনুশীলন',
  },
  dramaRecent: {
    one: 'recent practice',
    many: 'recent practice',
    bn: 'সাম্প্রতিক অনুশীলন',
  },
  trustedContactsLocal: {
    one: 'trusted contact',
    many: 'trusted contacts',
    bn: 'বিশ্বস্ত পরিচিতজন',
  },
  supportMessagesLocal: {
    one: 'support message',
    many: 'support messages',
    bn: 'সহায়তার বার্তা',
  },
  islamicComfortOptIn: {
    one: 'comfort preference',
    many: 'comfort preference',
    bn: 'সান্ত্বনার পছন্দ',
  },
  checkinReminder: {
    one: 'check-in reminder',
    many: 'check-in reminder',
    bn: 'চেক-ইন রিমাইন্ডার',
  },
  routineLog: { one: 'routine log', many: 'routine log', bn: 'রুটিন লগ' },
  routineItems: {
    one: 'routine reminder',
    many: 'routine reminders',
    bn: 'রুটিন রিমাইন্ডার',
  },
  toolbox: { one: 'toolbox', many: 'toolbox', bn: 'টুলবক্স' },
  chatProvider: { one: 'chat setting', many: 'chat setting', bn: 'চ্যাট সেটিং' },
  keylessModel: { one: 'chat model', many: 'chat model', bn: 'চ্যাট মডেল' },
  openrouterModel: { one: 'chat model', many: 'chat model', bn: 'চ্যাট মডেল' },
  appearance: { one: 'appearance', many: 'appearance', bn: 'অ্যাপিয়ারেন্স' },
  onboardingSeen: {
    one: 'welcome introduction',
    many: 'welcome introduction',
    bn: 'স্বাগতম পরিচিতি',
  },
  onboardingCopingTool: {
    one: 'first coping tool',
    many: 'first coping tool',
    bn: 'প্রথম শান্ত হওয়ার উপায়',
  },
  language: { one: 'language', many: 'language', bn: 'ভাষা' },
  voiceLanguage: {
    one: 'voice language',
    many: 'voice language',
    bn: 'ভয়েসের ভাষা',
  },
  voiceAutoSend: {
    one: 'voice auto-send setting',
    many: 'voice auto-send setting',
    bn: 'ভয়েস অটো-সেন্ড সেটিং',
  },
  summaryLanguage: {
    one: 'summary language',
    many: 'summary language',
    bn: 'সারাংশের ভাষা',
  },
  soundGardenMuted: {
    one: 'sound setting',
    many: 'sound setting',
    bn: 'শব্দ সেটিং',
  },
  soundGardenVolume: {
    one: 'sound volume setting',
    many: 'sound volume setting',
    bn: 'শব্দের মাত্রার সেটিং',
  },
  calmSetup: { one: 'calm setup', many: 'calm setup', bn: 'শান্ত সেটআপ' },
  toolFeedback: {
    one: 'tool feedback',
    many: 'tool feedback',
    bn: 'টুল মতামত',
  },
  calmSkillsPath: {
    one: 'Calm Skills Path progress',
    many: 'Calm Skills Path progress',
    bn: 'কাম স্কিলস পাথের অগ্রগতি',
  },
  carePartnerCard: {
    one: 'care partner card',
    many: 'care partner card',
    bn: 'কেয়ার পার্টনার কার্ড',
  },
  chatMemory: { one: 'chat memory', many: 'chat memory', bn: 'চ্যাট মেমোরি' },
  copingFeedback: {
    one: 'coping feedback',
    many: 'coping feedback',
    bn: 'কোপিং ফিডব্যাক',
  },
  dramaReflections: {
    one: 'practice reflection',
    many: 'practice reflections',
    bn: 'অনুশীলনের প্রতিফলন',
  },
  emergencyContacts: {
    one: 'emergency contact',
    many: 'emergency contacts',
    bn: 'জরুরি পরিচিতি',
  },
  faithChoice: {
    one: 'faith setting',
    many: 'faith setting',
    bn: 'বিশ্বাসের সেটিং',
  },
  ambientBreathing: {
    one: 'ambient breathing setting',
    many: 'ambient breathing setting',
    bn: 'পরিবেশগত শ্বাস সেটিং',
  },
  gentleVibration: {
    one: 'gentle vibration setting',
    many: 'gentle vibration setting',
    bn: 'হালকা কম্পন সেটিং',
  },
  breathingAnnounce: {
    one: 'announce breathing phases setting',
    many: 'announce breathing phases setting',
    bn: 'শ্বাসের ধাপ ঘোষণার সেটিং',
  },
  voiceNav: {
    one: 'voice navigation setting',
    many: 'voice navigation setting',
    bn: 'ভয়েস নেভিগেশন সেটিং',
  },
  guestMotivationalNotes: {
    one: 'motivational notes',
    many: 'motivational notes',
    bn: 'অনুপ্রেরণামূলক নোট',
  },
  headerThemePair: { one: 'theme', many: 'theme', bn: 'থিম' },
  journalDraft: {
    one: 'journal draft',
    many: 'journal draft',
    bn: 'জার্নাল খসড়া',
  },
  learningProgress: {
    one: 'learning progress',
    many: 'learning progress',
    bn: 'শেখার অগ্রগতি',
  },
  oneHandSide: {
    one: 'one-hand setting',
    many: 'one-hand setting',
    bn: 'একহাত সেটিং',
  },
  guestSafetyPlan: {
    one: 'safety plan',
    many: 'safety plan',
    bn: 'সেফটি প্ল্যান',
  },
  guestGameSessions: {
    one: 'calm-game history',
    many: 'calm-game history',
    bn: 'শান্ত করার খেলার ইতিহাস',
  },
};

export const COLLECTION_LABEL_IDS = Object.keys(COLLECTION_LABELS);
export const LOCAL_STORE_LABEL_IDS = Object.keys(LOCAL_STORE_LABELS);

/** English label for one collection count; unknown names show as-is. */
export function collectionLabel(
  name: string,
  count: number,
  lang: 'en' | 'bn',
): string {
  const label = COLLECTION_LABELS[name];
  if (!label) return name;
  return lang === 'bn' ? label.bn : count === 1 ? label.one : label.many;
}

/** English label for one on-device store id; unknown ids show as-is. */
export function localStoreLabel(id: string, lang: 'en' | 'bn'): string {
  const label = LOCAL_STORE_LABELS[id];
  if (!label) return id;
  return lang === 'bn' ? label.bn : label.many;
}

export interface BackupSummary {
  /** Restorable account records per collection (settings docs excluded). */
  collections: Record<string, number>;
  /** Registry store ids in the on-device section. */
  localStores: string[];
  /** Account records that will be restored (settings docs excluded). */
  totalRecords: number;
}

/**
 * Plain-language summary for the confirm step. Mirrors what import will
 * actually attempt: the synced API key and tombstones are never imported,
 * so they are not counted.
 */
export function describeBackup(backup: ValidatedBackup): BackupSummary {
  const collections: Record<string, number> = {};
  let totalRecords = 0;
  for (const [name, rows] of Object.entries(backup.firestore)) {
    const restorable =
      name === 'settings'
        ? rows.filter(
            (row) =>
              String(row.id) !== 'openrouter' &&
              String(row.id) !== 'dataTombstones',
          ).length
        : rows.length;
    collections[name] = restorable;
    totalRecords += restorable;
  }
  return {
    collections,
    localStores: Object.keys(backup.local),
    totalRecords,
  };
}

/** Decrypt, then validate with the same rules the plain import uses. */
export async function openAndValidate(
  file: unknown,
  passphrase: string,
): Promise<{ payload: unknown; backup: ValidatedBackup }> {
  const payload = await openPayload(file, passphrase);
  return { payload, backup: validateBackup(payload) };
}

export type PassphraseStrength = 'empty' | 'short' | 'fair' | 'strong';

/**
 * Deliberately simple, offline hint — length and variety, no dictionary and
 * no network. Long passphrases are encouraged over clever short ones.
 */
export function passphraseStrength(passphrase: string): PassphraseStrength {
  if (passphrase.length === 0) return 'empty';
  if (passphrase.length < 12) return 'short';
  const classes =
    (/[a-z]/.test(passphrase) ? 1 : 0) +
    (/[A-Z]/.test(passphrase) ? 1 : 0) +
    (/\d/.test(passphrase) ? 1 : 0) +
    (/[^A-Za-z0-9]/.test(passphrase) ? 1 : 0);
  if (passphrase.length >= 16 || classes >= 3) return 'strong';
  return 'fair';
}
