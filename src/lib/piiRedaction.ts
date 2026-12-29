/**
 * On-device, best-effort PII redaction for provider payloads only.
 *
 * This module is pure: it never mutates stored/UI text. Callers apply
 * it to the exact strings about to leave the device (companion
 * history + current message, chat history + summary + new message,
 * for keyless and own-key providers alike), before truncation and
 * character-budget accounting, so a value split by a later cut can
 * never leak in part.
 *
 * Scope, deliberately narrow and deterministic (no model, no
 * network): email addresses, Bangladeshi and international phone
 * numbers, labelled ID / password / OTP / PIN / API-key values,
 * labelled self-introduction names (plus later bare mentions of a
 * name introduced that way in the same conversation), and
 * house-level address segments.
 *
 * Safety numbers are protected first and restored byte-for-byte:
 * 999, ৯৯৯ and every Kaan Pete Roi 09612-119911 variant (spacing,
 * dashes, +880 prefix, Bengali digits). Grounding/breathing numbers,
 * scales, dates, amounts, feelings ("I am scared") and city/area-only
 * locations are preserved — over-redacting those would damage the
 * supportive reply and the safety guidance.
 *
 * This is a best effort, not a guarantee: an unlabelled name, a
 * third person's name, or an address written in an unrecognised
 * shape can still slip through. Privacy copy must say so honestly.
 */

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
/** One digit, ASCII or Bengali. */
const D = '[0-9\\u09e6-\\u09ef]';
/** A specific digit in either script, e.g. digitClass(9) = [9৯]. */
function digitClass(n: number): string {
  return `[${n}${BN_DIGITS[n]}]`;
}
function digitSeq(seq: string): string {
  return [...seq].map((c) => digitClass(Number(c))).join('');
}
/** Optional single separator inside a phone number. */
const SEP = '[ \\t.\\-\\u2013\\u2014]?';

const PLACEHOLDER = {
  email: '[email removed]',
  phone: '[phone removed]',
  name: '[name removed]',
  address: '[address removed]',
  code: '[code removed]',
  password: '[password removed]',
  id: '[id removed]',
} as const;

/* ------------------------------------------------------------------ */
/* Protected safety numbers                                            */
/* ------------------------------------------------------------------ */

/**
 * Kaan Pete Roi variants: 09612-119911, 09612119911, 09612 119 911,
 * +8809612-119911, 880 9612 119911, 00880..., Bengali/mixed digits.
 * 999 / ৯৯৯ / mixed-script 9s as a standalone number (not part of a
 * longer digit run, so years like 1999 are untouched by this pass).
 */
const KAAN_RE = new RegExp(
  `(?<![0-9\\u09e6-\\u09ef+])` +
    `(?:(?:\\+|00)${digitSeq('880')}${SEP}${digitClass(0)}?` +
    `|${digitSeq('880')}${SEP}${digitClass(0)}?` +
    `|${digitClass(0)})` +
    `${digitSeq('9612')}${SEP}${digitSeq('119')}${SEP}${digitSeq('911')}` +
    `(?![0-9\\u09e6-\\u09ef])`,
  'g',
);
const EMERGENCY_RE = new RegExp(
  `(?<![0-9\\u09e6-\\u09ef])${digitClass(9)}${digitClass(9)}${digitClass(9)}` +
    `(?![0-9\\u09e6-\\u09ef])`,
  'g',
);

interface Protected {
  text: string;
  restore: (text: string) => string;
}

function protectSafetyNumbers(input: string): Protected {
  // Strip any pre-existing private-use token characters so user text
  // cannot forge a protected-number placeholder.
  let text = input.replace(/[\ue000-\ue002]/g, ' ');
  const saved: string[] = [];
  const stash = (match: string) => {
    const token = `\ue000${saved.length}\ue001`;
    saved.push(match);
    return token;
  };
  text = text.replace(KAAN_RE, stash).replace(EMERGENCY_RE, stash);
  return {
    text,
    restore: (value) =>
      value.replace(/\ue000(\d+)\ue001/g, (whole, index: string) => {
        const original = saved[Number(index)];
        return original === undefined ? whole : original;
      }),
  };
}

/* ------------------------------------------------------------------ */
/* Self-introduction names                                             */
/* ------------------------------------------------------------------ */

/**
 * Words that follow "I am / ami / আমি" without being a name:
 * feelings, states, roles, places and function words. An explicit
 * label ("my name is …", "আমার নাম …", "call me …") overrides most
 * of this list — only pure function words stop capture there.
 */
const NOT_A_NAME = new Set([
  // English feelings / states / roles / function words
  'a',
  'an',
  'the',
  'not',
  'so',
  'very',
  'really',
  'just',
  'also',
  'now',
  'today',
  'here',
  'there',
  'from',
  'in',
  'at',
  'on',
  'feeling',
  'having',
  'going',
  'trying',
  'looking',
  'working',
  'living',
  'staying',
  'scared',
  'afraid',
  'anxious',
  'panicking',
  'shaking',
  'crying',
  'worried',
  'stressed',
  'depressed',
  'exhausted',
  'overwhelmed',
  'numb',
  'dizzy',
  'hopeless',
  'helpless',
  'worthless',
  'guilty',
  'ashamed',
  'lonely',
  'empty',
  'lost',
  'confused',
  'frustrated',
  'restless',
  'sleepless',
  'hungry',
  'thirsty',
  'tired',
  'sad',
  'happy',
  'angry',
  'sick',
  'ill',
  'fine',
  'okay',
  'ok',
  'alone',
  'safe',
  'unsafe',
  'sorry',
  'ready',
  'sure',
  'young',
  'old',
  'married',
  'single',
  'pregnant',
  'student',
  'teacher',
  'doctor',
  'nurse',
  'engineer',
  'patient',
  'survivor',
  'unemployed',
  'employed',
  'retired',
  'disabled',
  'male',
  'female',
  'man',
  'woman',
  'boy',
  'girl',
  'mother',
  'father',
  'sister',
  'brother',
  'wife',
  'husband',
  'friend',
  'human',
  'person',
  'muslim',
  'hindu',
  'christian',
  'buddhist',
  'jewish',
  'atheist',
  'bangladeshi',
  'sorry',
  'grateful',
  'thankful',
  'proud',
  'calm',
  'better',
  'worse',
  'unable',
  'able',
  'willing',
  'looking',
  'waiting',
  'sitting',
  'standing',
  // Roman Bangla feelings / states / places / function words
  'bhalo',
  'valo',
  'kharap',
  'osthir',
  'bhoy',
  'voy',
  'ekhon',
  'ajke',
  'kalke',
  'bus',
  'class',
  'bashay',
  'basay',
  'ghore',
  'baire',
  'ekhane',
  'okhane',
  'khub',
  'onek',
  'ektu',
  'ar',
  'na',
  'nai',
  'pari',
  'parchi',
  'chai',
  'jai',
  'ashi',
  'thaki',
  'achi',
  'chilam',
  'hobo',
  'mone',
  'ghum',
  'kanna',
  'eka',
  'klanto',
  'durbol',
  'osustho',
  'sustho',
  'pagol',
  'manush',
  'meye',
  'chele',
  'ma',
  'baba',
  'bon',
  'bhai',
  'bondhu',
  'bibahito',
  'obibahito',
  'panic',
  'anxiety',
  'depression',
  'hospital',
  'office',
  'school',
  'college',
  'university',
  'basha',
  'bari',
  'gram',
  'shohor',
  'dhaka',
  'chattogram',
  'chittagong',
  'khulna',
  'rajshahi',
  'sylhet',
  'barishal',
  'rangpur',
  'mymensingh',
  'cumilla',
  'comilla',
  'narayanganj',
  'gazipur',
  'mirpur',
  'uttara',
  'dhanmondi',
  'banani',
  'gulshan',
  'mohammadpur',
  'motijheel',
  'jatrabari',
  'savar',
  'tongi',
  'dhakay',
  'musolman',
  'chakri',
  'kaj',
  'ghumate',
  'khete',
  'porte',
  'bolchi',
  'likhchi',
  'boltesi',
  'kemon',
  'keno',
  'kothay',
  'kokhon',
  // Bangla script feelings / states / roles / places
  'ভয়',
  'খুব',
  'এখন',
  'আজ',
  'কাল',
  'ছাত্র',
  'ছাত্রী',
  'শিক্ষক',
  'ডাক্তার',
  'অসুস্থ',
  'সুস্থ',
  'ক্লান্ত',
  'একা',
  'অস্থির',
  'উদ্বিগ্ন',
  'দুঃখিত',
  'খুশি',
  'বিবাহিত',
  'অবিবাহিত',
  'মুসলিম',
  'হিন্দু',
  'খ্রিস্টান',
  'বৌদ্ধ',
  'বাংলাদেশি',
  'ঢাকায়',
  'বাসায়',
  'বাড়িতে',
  'হাসপাতালে',
  'অফিসে',
  'স্কুলে',
  'কলেজে',
  'বাসে',
  'ক্লাসে',
  'ঘরে',
  'বাইরে',
  'এখানে',
  'ওখানে',
  'প্যানিক',
  'উদ্বেগ',
  'বিষণ্ণ',
  'মা',
  'বাবা',
  'ভাই',
  'বোন',
  'বন্ধু',
  'মানুষ',
  'মেয়ে',
  'ছেলে',
  'মহিলা',
  'পুরুষ',
  'রোগী',
  'ভালো',
  'খারাপ',
  'কেমন',
  'কেন',
  'কোথায়',
  'কখন',
  'আছি',
  'ছিলাম',
]);

/** Function words that stop even an explicitly labelled name. */
const NAME_STOP = new Set([
  'and',
  'from',
  'i',
  'live',
  'living',
  'am',
  'is',
  'the',
  'a',
  'an',
  'ebong',
  'ar',
  'ami',
  'amar',
  'thaki',
  'achi',
  'bolchi',
  'likhchi',
  'at',
  'on',
  'please',
  'thanks',
  'thank',
  'speaking',
  'calling',
  'writing',
  'help',
  'age',
  'বলছি',
  'লিখছি',
  'আমি',
  'আমার',
  'থাকি',
  'আছি',
  'এবং',
  'আর',
  'হলো',
  'হচ্ছে',
  'কী',
  'কি',
]);

/** Generic name prefixes: never redacted as a lone alias. */
const NAME_PREFIXES = new Set([
  'md',
  'md.',
  'mohammad',
  'mohammed',
  'muhammad',
  'mst',
  'mst.',
  'most',
  'মো',
  'মো.',
  'মোহাম্মদ',
  'মোসা',
  'মোসা.',
]);

/**
 * Common English words that can also be given names. As a lone alias
 * they are only matched capitalised, so "hope" the verb survives
 * while "Hope" the person is removed.
 */
const COMMON_WORD_NAMES = new Set([
  'hope',
  'faith',
  'grace',
  'joy',
  'bill',
  'mark',
  'will',
  'may',
  'june',
  'april',
  'august',
  'chase',
  'grant',
  'frank',
  'ruby',
  'pearl',
  'rose',
  'lily',
  'dawn',
  'summer',
  'autumn',
  'sky',
  'star',
  'angel',
  'king',
  'prince',
  'queen',
  'victor',
  'roman',
  'christian',
  'muslim',
]);

interface CleanName {
  name: string;
  /** Offset in the raw capture just past the accepted name. */
  consumed: number;
}

/**
 * Validates a raw captured name phrase token by token. Capture
 * regexes are generous; this decides where the name really ends
 * (e.g. "rahim uddin and i live…" stops before "and").
 */
function cleanName(raw: string, explicit: boolean): CleanName | null {
  const tokens = [...raw.matchAll(/\S+/g)];
  const accepted: string[] = [];
  let consumed = 0;
  for (const tokenMatch of tokens) {
    const token = tokenMatch[0];
    const lower = token.toLowerCase().replace(/[.,!?।]+$/, '');
    if (accepted.length >= 4) break;
    if (NAME_STOP.has(lower)) break;
    if (!explicit && NOT_A_NAME.has(lower)) break;
    if (/[0-9\u09e6-\u09ef]/.test(token)) break;
    if (!explicit && accepted.length === 0) {
      // "আমি ঢাকায় থাকি" / "আমি খেয়ে এসেছি": locative and verb
      // endings after আমি are not a name introduction.
      // য় / তে endings; a name rarely ends this way.
      if (token.length > 2 && /(য়|তে)$/.test(token)) break;
      if (/(ছি|ছিলাম|য়ে)$/.test(token)) break;
    }
    accepted.push(token.replace(/[.,!?।]+$/, ''));
    consumed = (tokenMatch.index ?? 0) + token.replace(/[.,!?।]+$/, '').length;
    // A token carrying sentence punctuation ends the name.
    if (/[.,!?।]$/.test(token)) break;
  }
  if (accepted.length === 0) return null;
  if (accepted.every((t) => NAME_PREFIXES.has(t.toLowerCase()))) return null;
  return { name: accepted.join(' '), consumed };
}

interface IntroPattern {
  re: RegExp;
  explicit: boolean;
}

/** Latin-script name phrase: 1-4 word tokens. */
const LATIN_NAME = String.raw`[A-Za-z][A-Za-z'’.-]*(?:[ \t]+[A-Za-z][A-Za-z'’.-]*){0,3}`;
/** Capitalised Latin name phrase (for "I am …"). */
const CAPITAL_NAME = String.raw`[A-Z][A-Za-z'’.-]*(?:[ \t]+[A-Z][A-Za-z'’.-]*){0,3}`;
/** Bangla-script name phrase: 1-4 word tokens. */
const BN_NAME = String.raw`[\u0980-\u09ff][\u0980-\u09ff.]*(?:[ \t]+[\u0980-\u09ff][\u0980-\u09ff.]*){0,3}`;

const INTRO_PATTERNS: IntroPattern[] = [
  // Explicit English / Roman Bangla labels (any capitalisation).
  {
    re: new RegExp(
      String.raw`\b(my name is|my name's|amar nam|amar naam|nam holo|naam holo|call me|this is)\s+(${LATIN_NAME})`,
      'gi',
    ),
    explicit: true,
  },
  {
    re: new RegExp(
      String.raw`\b(name|nam|naam)\s*[:=]\s*(${LATIN_NAME})`,
      'gi',
    ),
    explicit: true,
  },
  {
    re: new RegExp(
      String.raw`\b(amake)\s+(${LATIN_NAME}?)\s+bole\s+(?:dakun|dako|dakben|dakle|dakte)\b`,
      'gi',
    ),
    explicit: true,
  },
  {
    re: new RegExp(String.raw`\b(myself)\s+(${CAPITAL_NAME})`, 'g'),
    explicit: true,
  },
  // "I am Rahim Uddin" — capitalised only, so "I am scared" is safe
  // even before the stoplist check in cleanName.
  {
    re: new RegExp(String.raw`\b(I am|I'm|I’m)\s+(${CAPITAL_NAME})`, 'g'),
    explicit: false,
  },
  // Roman Bangla "ami rahim" — stoplist does the heavy lifting.
  {
    re: new RegExp(String.raw`\b(ami)\s+(${LATIN_NAME})`, 'gi'),
    explicit: false,
  },
  // Bangla script.
  {
    re: new RegExp(
      String.raw`(আমার নাম(?: হলো)?|নাম)\s*(?::|ঃ)?\s+(${BN_NAME})`,
      'g',
    ),
    explicit: true,
  },
  {
    re: new RegExp(
      String.raw`(আমাকে)\s+(${BN_NAME}?)\s+বলে\s+(?:ডাকুন|ডাকবেন|ডাকো|ডাকতে)`,
      'g',
    ),
    explicit: true,
  },
  {
    re: new RegExp(String.raw`(আমি(?: হলাম)?)\s+(${BN_NAME})`, 'g'),
    explicit: false,
  },
];

/**
 * Names a person introduced themselves with in the given texts
 * ("my name is …", "আমার নাম …", "ami …", "call me …"). Feed it the
 * user-role texts of a conversation (plus any summary/new message)
 * so later bare mentions can be redacted too. Assistant text should
 * not be fed in: "my name is Joya" is the companion, not the user.
 */
export function findSelfIntroducedNames(texts: readonly string[]): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const text of texts) {
    const { text: protectedText } = protectSafetyNumbers(text);
    for (const { re, explicit } of INTRO_PATTERNS) {
      re.lastIndex = 0;
      for (const match of protectedText.matchAll(re)) {
        const cleaned = cleanName(match[2] ?? '', explicit);
        if (!cleaned) continue;
        const key = cleaned.name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        names.push(cleaned.name);
      }
    }
  }
  return names;
}

/** Replaces the name inside each self-introduction with a placeholder. */
function redactIntroductions(text: string): string {
  let out = text;
  for (const { re, explicit } of INTRO_PATTERNS) {
    re.lastIndex = 0;
    out = out.replace(re, (match: string, _label: string, raw: string) => {
      const cleaned = cleanName(raw ?? '', explicit);
      if (!cleaned) return match;
      const at = match.indexOf(raw);
      if (at < 0) return match;
      return (
        match.slice(0, at) +
        PLACEHOLDER.name +
        raw.slice(cleaned.consumed) +
        match.slice(at + raw.length)
      );
    });
  }
  return out;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Alias pass: bare mentions of an introduced name (full name, then
 * individual name tokens) anywhere in the payload text, including
 * assistant echoes. Bangla suffixes (রহিমকে, রহিমের) are kept after
 * the placeholder so the sentence still reads grammatically.
 */
function redactAliases(text: string, names: readonly string[]): string {
  if (names.length === 0) return text;
  const aliases = new Map<
    string,
    { value: string; capitalisedOnly: boolean }
  >();
  const add = (value: string, capitalisedOnly: boolean) => {
    const key = value.toLowerCase();
    const existing = aliases.get(key);
    if (!existing || (existing.capitalisedOnly && !capitalisedOnly)) {
      aliases.set(key, { value, capitalisedOnly });
    }
  };
  for (const name of names) {
    add(name, false);
    for (const token of name.split(/\s+/)) {
      const bare = token.replace(/[.,!?।]+$/, '');
      const lower = bare.toLowerCase();
      if (NAME_PREFIXES.has(lower) || NAME_STOP.has(lower)) continue;
      if ([...bare].length < 3) continue;
      add(bare, COMMON_WORD_NAMES.has(lower));
    }
  }
  const ordered = [...aliases.values()].sort(
    (a, b) => b.value.length - a.value.length,
  );
  let out = text;
  for (const { value, capitalisedOnly } of ordered) {
    const isBangla = /[\u0980-\u09ff]/.test(value);
    const body = escapeRegExp(value).replace(/\s+/g, '\\s+');
    const re = isBangla
      ? new RegExp(
          `(?<![\\u0980-\\u09ff])${body}(?=(?:কে|দের|ের|র|রা|ও|ই)?(?![\\u0980-\\u09ff]))`,
          'g',
        )
      : new RegExp(
          `(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`,
          capitalisedOnly ? 'gu' : 'giu',
        );
    out = out.replace(re, PLACEHOLDER.name);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Email                                                               */
/* ------------------------------------------------------------------ */

const EMAIL_RE =
  /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}][\p{L}\p{N}._%+-]{0,63}@[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?(?:\.[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?)+/gu;

/** Labelled email, including "rahim at gmail dot com" spellings. */
const LABELLED_EMAIL_RE =
  /(?<![\p{L}\p{N}])(email|e-mail|mail address|ইমেইল|ই-মেইল)(\s+(?:is|holo|address))?\s*[:=]?\s+([^\s,;]+(?:\s+(?:at|@)\s+[^\s,;]+\s+(?:dot|\.)\s+[A-Za-z]{2,})?)/giu;

function redactEmails(text: string): string {
  return text
    .replace(EMAIL_RE, (match) => {
      // A trailing sentence dot or a bare host without a real TLD
      // is not an email; the regex already requires a dotted host.
      const tld = match.split('.').pop() ?? '';
      return /^[A-Za-z]{2,}$/.test(tld) ? PLACEHOLDER.email : match;
    })
    .replace(LABELLED_EMAIL_RE, (match, label: string, mid: string) => {
      const value = match.slice(label.length + (mid?.length ?? 0));
      return /@|\bat\b/i.test(value)
        ? `${label}${mid ?? ''} ${PLACEHOLDER.email}`
        : match;
    });
}

/* ------------------------------------------------------------------ */
/* Labelled secrets and IDs                                            */
/* ------------------------------------------------------------------ */

const CONNECTOR = String.raw`(?:\s+(?:is|holo|hoilo|হলো|হচ্ছে|নম্বর|number|no\.?))?\s*[:=#-]?\s+`;

/** Value words that mean the label was discussed, not disclosed. */
const NOT_A_SECRET = new Set([
  'wrong',
  'incorrect',
  'invalid',
  'forgotten',
  'forgot',
  'reset',
  'required',
  'needed',
  'changed',
  'expired',
  'locked',
  'weak',
  'strong',
  'not',
  'no',
  'the',
  'a',
  'an',
  'my',
  'your',
  'ভুল',
  'মনে',
  'নেই',
  'bhul',
  'mone',
  'nai',
]);

const PASSWORD_RE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(password|passcode|passphrase|pass phrase|(?:পাসওয়ার্ড|পাসকোড)(?:টি|টা)?)${CONNECTOR}` +
    String.raw`(?:"([^"\n]{1,64})"|'([^'\n]{1,64})'|([^\s,;।\ue000-\ue002]{1,64}))`,
  'giu',
);

const API_KEY_RE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(api key|secret key|access token|auth token|এপিআই কী)${CONNECTOR}` +
    String.raw`([^\s,;।\ue000-\ue002]{4,128})`,
  'giu',
);

/** Unlabelled provider-key shape, e.g. sk-or-… pasted into chat. */
const SK_KEY_RE = /\bsk-[A-Za-z0-9][A-Za-z0-9_-]{15,}\b/g;

/** OTP / PIN / verification code: value must contain a digit. */
const CODE_RE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(otp|one[- ]time code|verification code|security code|pin code|pin|code|(?:ওটিপি|পিন কোড|পিন|যাচাই কোড|নিরাপত্তা কোড|কোড)(?:টি|টা)?)${CONNECTOR}` +
    String.raw`(${D}(?:[ \t-]?${D}){2,7}|[A-Za-z0-9]*${D}[A-Za-z0-9-]*)`,
  'giu',
);

/** "246810 is my OTP" — value before the label. */
const CODE_REVERSE_RE = new RegExp(
  String.raw`(?<![0-9\u09e6-\u09ef])(${D}(?:[ \t-]?${D}){2,7})` +
    String.raw`(\s+(?:is|holo)\s+(?:my|amar|আমার)\s+(?:otp|pin|code|ওটিপি|পিন|কোড))\b`,
  'gi',
);

const ID_LABEL = String.raw`(?:national id|nid|passport(?:\s+(?:number|no\.?))?|student id|employee id|account number|bank account|card number|credit card|debit card|user ?name|user id|id number|id|জাতীয় পরিচয়পত্র|এনআইডি|পাসপোর্ট(?:\s+নম্বর)?|ছাত্র আইডি|অ্যাকাউন্ট নম্বর|কার্ড নম্বর|আইডি নম্বর|আইডি(?:টি|টা)?|ইউজারনেম)`;

const LABELLED_ID_RE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(${ID_LABEL})${CONNECTOR}` +
    // First token, plus following groups only when they contain a
    // digit ("NID 1990 123456 789" yes, "id 12345 and I…" stops).
    String.raw`([A-Za-z0-9\u09e6-\u09ef]+(?:[._/-][A-Za-z0-9\u09e6-\u09ef]+)*` +
    String.raw`(?:[ \t]+[A-Za-z0-9._/-]*${D}[A-Za-z0-9._/-]*){0,4})`,
  'giu',
);

function redactLabelledSecrets(text: string): string {
  return text
    .replace(PASSWORD_RE, (match, _label: string, dq, sq, bare) => {
      const value = String(dq ?? sq ?? bare ?? '');
      if (
        value.startsWith('[') ||
        NOT_A_SECRET.has(value.toLowerCase().replace(/[.!?।]+$/, ''))
      ) {
        return match;
      }
      const at = match.indexOf(value);
      return (
        match.slice(0, at) +
        PLACEHOLDER.password +
        match.slice(at + value.length)
      );
    })
    .replace(API_KEY_RE, (match, _label: string, value: string) => {
      if (value.startsWith('[')) return match;
      const at = match.lastIndexOf(value);
      return match.slice(0, at) + PLACEHOLDER.password;
    })
    .replace(SK_KEY_RE, PLACEHOLDER.password)
    .replace(CODE_RE, (match, _label: string, value: string) => {
      const at = match.lastIndexOf(value);
      return match.slice(0, at) + PLACEHOLDER.code;
    })
    .replace(
      CODE_REVERSE_RE,
      (_match, _value: string, rest: string) => `${PLACEHOLDER.code}${rest}`,
    )
    .replace(LABELLED_ID_RE, (match, label: string, value: string) => {
      // "id is required" / "passport is lost": no digit and not a
      // username/passport token shape means nothing was disclosed.
      const hasDigit = /[0-9\u09e6-\u09ef]/.test(value);
      const tokenLabel = /user|passport|পাসপোর্ট|ইউজারনেম/i.test(label);
      if (!hasDigit && !tokenLabel) return match;
      if (value.startsWith('[') || NOT_A_SECRET.has(value.toLowerCase()))
        return match;
      const at = match.lastIndexOf(value);
      return match.slice(0, at) + PLACEHOLDER.id;
    });
}

/* ------------------------------------------------------------------ */
/* House-level address                                                 */
/* ------------------------------------------------------------------ */

/**
 * Address identifier: contains a digit (12, 12A, 4B, ১২, 12/3) or is
 * a short letter code (Block C, ব্লক সি). A plain word is not an
 * identifier, so "house in Dhaka" and "road to recovery" survive.
 */
const ADDRESS_ID =
  String.raw`(?:${D}+(?:[/-][A-Za-z0-9\u09e6-\u09ef]+)?[A-Za-z]?` +
  String.raw`|[A-Za-z]${D}*|[\u0980-\u09ff]{1,3}${D}?)`;
const HOUSE_SEGMENT =
  String.raw`(?:house|holding|flat|apartment|apt\.?|বাসা|বাড়ি|হোল্ডিং|ফ্ল্যাট|basha|bari)` +
  String.raw`[\s#-]*(?:no\.?|number|নং|নম্বর)?[\s#-]*${ADDRESS_ID}`;
/** Room/unit alone is not house-level; only inside a chain/label. */
const UNIT_SEGMENT = String.raw`(?:unit|room)[\s#-]*(?:no\.?|number)?[\s#-]*${ADDRESS_ID}`;
const ROAD_NUMBER_SEGMENT =
  String.raw`(?:road|street|avenue|lane|সড়ক|রোড|গলি|rd\.?)` +
  String.raw`[\s#-]*(?:no\.?|number|নং|নম্বর)?[\s#-]*${ADDRESS_ID}`;
const NAMED_ROAD_SEGMENT = String.raw`(?:[A-Za-z\u0980-\u09ff]+[ \t]+){1,2}(?:road|street|avenue|lane|সড়ক|রোড|গলি)`;
const BLOCK_SEGMENT = String.raw`(?:block|sector|ব্লক|সেক্টর)[\s#-]*${ADDRESS_ID}`;
const HOUSE_FRACTION_SEGMENT = String.raw`${D}+[/-]${D}+[A-Za-z]?`;
const BUILDING_SEGMENT = String.raw`(?:[A-Za-z\u0980-\u09ff]+[ \t]+){0,2}(?:apartment|building|tower|complex|ভবন)`;

const ADDRESS_SEGMENT =
  `(?:${HOUSE_SEGMENT}|${UNIT_SEGMENT}|${ROAD_NUMBER_SEGMENT}` +
  `|${NAMED_ROAD_SEGMENT}|${BLOCK_SEGMENT}` +
  `|${HOUSE_FRACTION_SEGMENT}|${BUILDING_SEGMENT})`;

/**
 * A chain of address segments ("House 12, Road 5, Block C"). The
 * chain stops at the first non-address segment, so a following
 * area/city ("…, Dhanmondi, Dhaka") is preserved. A lone block/
 * sector or a lone named major road is area-level and kept; the
 * callback enforces that.
 */
const ADDRESS_CHAIN_RE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])${ADDRESS_SEGMENT}` +
    String.raw`(?:(?:\s*,\s*|\s+)${ADDRESS_SEGMENT}){0,5}` +
    String.raw`(?![\p{L}\p{N}])`,
  'giu',
);

const HOUSE_LEVEL_RE = new RegExp(
  `(?:${HOUSE_SEGMENT}|${ROAD_NUMBER_SEGMENT})`,
  'iu',
);

function redactAddressChains(text: string): string {
  return text.replace(ADDRESS_CHAIN_RE, (match) => {
    if (HOUSE_LEVEL_RE.test(match)) return PLACEHOLDER.address;
    // "12/3 Mirpur Road": house fraction + named road is exact.
    if (
      new RegExp(HOUSE_FRACTION_SEGMENT, 'u').test(match) &&
      /(road|street|avenue|lane|সড়ক|রোড|গলি)/iu.test(match)
    ) {
      return PLACEHOLDER.address;
    }
    return match;
  });
}

/** One comma segment of a labelled address: exact or area-level? */
function isHouseLevelSegment(segment: string): boolean {
  const s = segment.trim();
  if (!s) return false;
  if (
    new RegExp(
      `^(?:${HOUSE_SEGMENT}|${UNIT_SEGMENT}|${ROAD_NUMBER_SEGMENT}|${BLOCK_SEGMENT})$`,
      'iu',
    ).test(s)
  )
    return true;
  if (new RegExp(`^${HOUSE_FRACTION_SEGMENT}$`, 'u').test(s)) return true;
  // "12 Green Road" / "Green Road 12" inside a labelled address.
  if (
    /\d|[\u09e6-\u09ef]/.test(s) &&
    /(road|street|avenue|lane|সড়ক|রোড|গলি)/iu.test(s)
  )
    return true;
  if (/(apartment|building|tower|complex|ভবন|p\.?\s?o\.?\s?box)/iu.test(s))
    return true;
  if (new RegExp(`^(?:${NAMED_ROAD_SEGMENT})$`, 'iu').test(s)) return true;
  return false;
}

const LABELLED_ADDRESS_RE =
  /(my address is|address|ঠিকানা|amar thikana|thikana holo|i live at|আমি থাকি)\s*(?::|ঃ|=)?\s+([^\n.!?।]{1,160})/gi;

function redactLabelledAddress(text: string): string {
  return text.replace(
    LABELLED_ADDRESS_RE,
    (match, label: string, value: string) => {
      // "address" as a verb ("address the problem") is not a label:
      // require a colon or a house-level segment for the bare word.
      const bareAddress =
        /^address$/i.test(label) &&
        !/[:=]/.test(match.slice(label.length, label.length + 3));
      const segments = value.split(',');
      let changed = false;
      const kept = segments.map((segment) => {
        if (isHouseLevelSegment(segment)) {
          changed = true;
          return ` ${PLACEHOLDER.address}`;
        }
        return segment;
      });
      if (!changed) {
        // Space-separated exact address with no commas, e.g.
        // "my address is House 12 Road 5 Dhanmondi".
        const chained = redactAddressChains(value);
        if (chained === value) return match;
        const at = match.indexOf(value);
        return match.slice(0, at) + chained;
      }
      if (bareAddress && segments.length === 1) return match;
      const at = match.indexOf(value);
      const joined = kept
        .join(',')
        .replace(
          new RegExp(`(${escapeRegExp(PLACEHOLDER.address)},?\\s*){2,}`, 'g'),
          `${PLACEHOLDER.address}, `,
        )
        .replace(/,\s*$/, '');
      return match.slice(0, at) + joined.trimStart();
    },
  );
}

/* ------------------------------------------------------------------ */
/* Phone numbers and long digit runs                                   */
/* ------------------------------------------------------------------ */

/** BD mobile: 01712-345678, +880 1712 345678, ০১৭১২৩৪৫৬৭৮, spaced digits. */
const BD_MOBILE_RE = new RegExp(
  String.raw`(?<![0-9\u09e6-\u09ef+])` +
    String.raw`(?:(?:\+|00)${digitSeq('880')}${SEP}${digitClass(0)}?` +
    String.raw`|${digitSeq('880')}${SEP}${digitClass(0)}?` +
    String.raw`|${digitClass(0)})` +
    String.raw`${SEP}${digitClass(1)}${SEP}[3-9${BN_DIGITS[3]}-${BN_DIGITS[9]}]` +
    String.raw`(?:${SEP}${D}){8}` +
    String.raw`(?![0-9\u09e6-\u09ef])`,
  'g',
);

/**
 * BD landline / hotline shapes: 02-1234567, 031-123456, 09611-123456.
 * A separator after the area code is required so plain digit runs
 * (amounts, IDs already handled, dates) are not swept up. Kaan Pete
 * Roi is protected before this ever runs.
 */
const BD_LANDLINE_RE = new RegExp(
  String.raw`(?<![0-9\u09e6-\u09ef+])\(?${digitClass(0)}${D}{1,4}\)?[ \t-]` +
    String.raw`${D}(?:${SEP}${D}){5,7}(?![0-9\u09e6-\u09ef])`,
  'g',
);

/** International: +1 415 555 0132, +44 20 7946 0958 (7-15 digits). */
const INTERNATIONAL_RE = new RegExp(
  String.raw`(?<![0-9\u09e6-\u09ef])\+[1-9\u09e7-\u09ef](?:${SEP}${D}){6,14}` +
    String.raw`(?![0-9\u09e6-\u09ef])`,
  'g',
);

/** North-American shape without a country code: (415) 555-0132. */
const NANP_RE = new RegExp(
  String.raw`(?<![0-9\u09e6-\u09ef])\(?${D}{3}\)?[ \t-]${D}{3}[ \t-]${D}{4}` +
    String.raw`(?![0-9\u09e6-\u09ef])`,
  'g',
);

const PHONE_LABEL = String.raw`(?:phone number|mobile number|contact number|whatsapp number|bkash number|nagad number|rocket number|my number|phone|mobile|contact|call me at|call me on|reach me at|reach me on|text me at|মোবাইল নম্বর|ফোন নম্বর|যোগাযোগের নম্বর|আমার নম্বর|নম্বর(?:টি|টা)?|amar number|number ta holo|number holo|phone number holo|mobile number holo)`;

const LABELLED_PHONE_RE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(${PHONE_LABEL})${CONNECTOR}` +
    String.raw`(\+?${D}(?:[ \t.-]?${D}){6,14})` +
    String.raw`(?![0-9\u09e6-\u09ef])`,
  'giu',
);

/** Card-shaped groups: 4111 1111 1111 1111, 3782 822463 10005. */
const CARD_RE = new RegExp(
  String.raw`(?<![0-9\u09e6-\u09ef])(?:${D}{4}[ \t-]){3}${D}{4}` +
    String.raw`|(?<![0-9\u09e6-\u09ef])${D}{4}[ \t-]${D}{6}[ \t-]${D}{5}` +
    String.raw`(?![0-9\u09e6-\u09ef])`,
  'g',
);

/** Contiguous run of 13+ digits: NID / account / phone-like ID. */
const LONG_DIGITS_RE = new RegExp(
  String.raw`(?<![0-9\u09e6-\u09ef])${D}{13,}(?![0-9\u09e6-\u09ef])`,
  'g',
);

function digitCount(value: string): number {
  return (value.match(/[0-9\u09e6-\u09ef]/g) ?? []).length;
}

function isDateLike(value: string): boolean {
  const groups = value
    .trim()
    .split(/[ \t.-]+/)
    .filter(Boolean);
  const lengths = groups.map((g) => digitCount(g));
  return (
    (lengths.join('-') === '2-2-4' || lengths.join('-') === '4-2-2') &&
    groups.every((g) => /^[0-9\u09e6-\u09ef]+$/.test(g))
  );
}

function redactPhones(text: string): string {
  return text
    .replace(LABELLED_PHONE_RE, (match, _label: string, value: string) => {
      const digits = digitCount(value);
      if (digits < 7 || digits > 15 || isDateLike(value)) return match;
      const at = match.lastIndexOf(value);
      return match.slice(0, at) + PLACEHOLDER.phone;
    })
    .replace(BD_MOBILE_RE, PLACEHOLDER.phone)
    .replace(INTERNATIONAL_RE, (match, offset: number, whole: string) => {
      // "+1000000 taka" is an amount, not a phone number.
      const after = whole.slice(
        offset + match.length,
        offset + match.length + 16,
      );
      if (/^\s*(taka|tk|dollars?|usd|bdt|টাকা)\b/i.test(after)) return match;
      return PLACEHOLDER.phone;
    })
    .replace(BD_LANDLINE_RE, (match) => {
      const digits = digitCount(match);
      return digits >= 9 && digits <= 12 ? PLACEHOLDER.phone : match;
    })
    .replace(NANP_RE, PLACEHOLDER.phone)
    .replace(CARD_RE, PLACEHOLDER.id)
    .replace(LONG_DIGITS_RE, PLACEHOLDER.id);
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                  */
/* ------------------------------------------------------------------ */

/**
 * Returns a provider-safe copy of `text`. `knownNames` should come
 * from {@link findSelfIntroducedNames} over the conversation's
 * user-role texts so bare mentions are removed as well; names
 * introduced inside `text` itself are always handled.
 */
export function redactPiiForProvider(
  text: string,
  knownNames: readonly string[] = [],
): string {
  if (!text) return text;
  const { text: protectedText, restore } = protectSafetyNumbers(text);
  const names = [...knownNames, ...findSelfIntroducedNames([text])];
  let out = protectedText;
  out = redactEmails(out);
  out = redactLabelledSecrets(out);
  out = redactLabelledAddress(out);
  out = redactAddressChains(out);
  out = redactPhones(out);
  out = redactIntroductions(out);
  out = redactAliases(out, names);
  return restore(out);
}
