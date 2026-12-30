/**
 * Roman Bangla (bn-Latn) support for core screens (#487).
 *
 * Loaded lazily the first time the user picks Roman Bangla, so EN/BN
 * users never download this chunk (it is not imported by the entry).
 *
 * Design (extends the existing LanguageContext, no parallel i18n):
 * - Dictionary keys: only keys used by core screens are romanised here;
 *   anything else falls back to Bangla script, then English, so the UI
 *   never pretends an out-of-scope screen is translated.
 * - Inline `tr(en, bn)` strings are romanised app-wide (companion and
 *   community included): natural full-string overrides win first
 *   (crisis/safety copy stays exact), then a word glossary with suffix
 *   stripping, then a deterministic syllable transliterator. Gating
 *   tr() by screen is not possible without caller identity, and mixing
 *   Bangla script into a Roman Bangla UI would be worse; quality is
 *   sampled across companion/community strings in the tests instead.
 * - User content and data-driven content (Learn chapters, faith texts,
 *   community posts, journal/notes) is rendered directly, never through
 *   this module, so it is never altered.
 *
 * The transliterator is a reading aid written the way people actually
 * type Roman Bangla; the glossary keeps repeated terms consistent. It is
 * NOT a professional translation — uncertain core copy is flagged for
 * native review in the PR.
 */
import type { StringKey } from './LanguageContext';

export interface RomanResolver {
  /** Roman text for a dictionary key, or undefined to fall back to bn/en. */
  translateKey(key: StringKey, bnText: string, enText: string): string | undefined;
  /** Roman text for an inline tr(en, bn) pair. */
  translateTr(enText: string, bnText: string): string;
}

/**
 * Full-string overrides keyed by the Bangla source text. Crisis and safety
 * copy MUST stay exact here: 999 first is component order, Kaan Pete Roi is
 * 09612-119911, daily 3pm–3am (not 24/7; normal call charge may apply).
 */
export const TR_OVERRIDES: Record<string, string> = {
  '999-এ কল করুন': 'Call 999',
  '999-এ কল': 'Call 999',
  'কান পেতে রই': 'Kaan Pete Roi',
  'প্রতিদিন বিকেল ৩টা–রাত ৩টা': 'daily 3pm–3am',
  'কান পেতে রই 09612-119911 · প্রতিদিন বিকেল ৩টা–রাত ৩টা':
    'Kaan Pete Roi 09612-119911 · daily 3pm–3am',
  'কান পেতে রই 09612-119911-এ কল করুন (প্রতিদিন বিকেল ৩টা–রাত ৩টা, ২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)':
    'Call Kaan Pete Roi 09612-119911 (daily 3pm–3am, not 24/7; normal call charge may apply)',
  'তাৎক্ষণিক জরুরি হেল্পলাইন': 'Immediate crisis helplines',
};

/**
 * Word glossary. Repeated terms use one spelling everywhere (panic, shash,
 * mon, sahajjo, joruri) and common words use the form people type, so the
 * character fallback below only handles rarer words.
 */
export const WORDS: Record<string, string> = {
  // Glossary terms (kept consistent across every screen).
  'প্যানিক': 'panic',
  'শ্বাস': 'shash',
  'মন': 'mon',
  'সাহায্য': 'sahajjo',
  'জরুরি': 'joruri',
  // Pronouns / people.
  'আমি': 'ami',
  'আমার': 'amar',
  'আমরা': 'amra',
  'আপনি': 'apni',
  'আপনার': 'apnar',
  'আপনাকে': 'apnake',
  'নিজের': 'nijer',
  'নিজে': 'nije',
  // Common verbs / states.
  'করুন': 'korun',
  'করা': 'kora',
  'করতে': 'korte',
  'করার': 'korar',
  'করে': 'kore',
  'করলে': 'korle',
  'হয়েছে': 'hoyeche',
  'হয়নি': 'hoyni',
  'হচ্ছে': 'hocche',
  'হয়': 'hoy',
  'হবে': 'hobe',
  'আছে': 'ache',
  'নেই': 'nei',
  'থাকে': 'thake',
  'থাকলে': 'thakle',
  'পারে': 'pare',
  'পারেন': 'paren',
  'চলুন': 'cholun',
  'নিন': 'nin',
  'দিন': 'din',
  'আসুন': 'ashun',
  'শুনুন': 'shunun',
  'লিখুন': 'likhun',
  'দেখুন': 'dekhun',
  'ট্যাপ': 'tap',
  'ট্যাপ করুন': 'tap korun',
  // Time / place.
  'এখন': 'ekhon',
  'এখনও': 'ekhono',
  'এখানে': 'ekhane',
  'আবার': 'abar',
  'আগে': 'age',
  'পরে': 'pore',
  'শেষ': 'shesh',
  'শুরু': 'shuru',
  'সময়': 'shomoy',
  'রাত': 'rat',
  'সকাল': 'shokal',
  'বিকেল': 'bikel',
  'আজ': 'aj',
  'আজকের': 'ajker',
  'প্রতিদিন': 'protidin',
  'থেকে': 'theke',
  'পর্যন্ত': 'porjonto',
  'সঙ্গে': 'shonge',
  // Feelings / panic flow.
  'শান্ত': 'shanto',
  'শান্তি': 'shanti',
  'ভয়': 'bhoy',
  'চিন্তা': 'chinta',
  'দুশ্চিন্তা': 'dushchinta',
  'মেজাজ': 'mejaj',
  'ভালো': 'bhalo',
  'খারাপ': 'kharap',
  'সাহস': 'shahosh',
  'নিরাপদ': 'nirapod',
  'ধীরে': 'dhire',
  'আস্তে': 'aste',
  'গভীর': 'gobhir',
  'শরীর': 'shorir',
  'মাথা': 'matha',
  'হাত': 'hat',
  'পা': 'pa',
  'চোখ': 'chokh',
  'কান': 'kan',
  'বুক': 'buk',
  // Counts / structure.
  'একটি': 'ekti',
  'একটা': 'ekta',
  'সব': 'shob',
  'সবাই': 'shobai',
  'কিছু': 'kichhu',
  'কোনো': 'kono',
  'কী': 'ki',
  'কি': 'ki',
  'কীভাবে': 'kibhabe',
  'কেন': 'keno',
  'কোথায়': 'kothay',
  'কারা': 'kara',
  'নাম': 'nam',
  'নোট': 'note',
  'ধাপ': 'dhap',
  'মিনিট': 'minute',
  'সেকেন্ড': 'second',
  'ঘণ্টা': 'ghonta',
  'বার': 'bar',
  // UI nouns.
  'সেটিংস': 'settings',
  'ডেটা': 'data',
  'ইমেইল': 'email',
  'অ্যাকাউন্ট': 'account',
  'সাইন': 'sign',
  'লগ': 'log',
  'সিঙ্ক': 'sync',
  'অ্যাপ': 'app',
  'লোড': 'load',
  'চেক': 'check',
  'ইন': 'in',
  'নোটিশ': 'notice',
  'বার্তা': 'barta',
  'পাঠানো': 'pathano',
  'সংরক্ষণ': 'songrokkhon',
  'সংরক্ষিত': 'songrokkhito',
  'মুছে': 'muche',
  'মোছা': 'mochha',
  'সম্পাদনা': 'shompadona',
  'বিশ্বস্ত': 'bishwosto',
  'অতিথি': 'otithi',
  'ডিভাইসে': 'device-e',
  'অনুশীলন': 'onushilon',
  'পরিকল্পনা': 'porikolpona',
  'সংযোগ': 'songjog',
  'যোগাযোগ': 'jogajog',
  'হেল্পলাইন': 'helpline',
  'এপিসোড': 'episode',
  'রিমাইন্ডার': 'reminder',
  'মডারেটর': 'moderator',
  'বাংলা': 'Bangla',
  'বিকল্প': 'bikolpo',
  'ভাষা': 'bhasha',
  // Remaining frequent words.
  'চেষ্টা': 'cheshta',
  'শুধু': 'shudhu',
  'জন্য': 'jonno',
  'যোগ': 'jog',
  'লেখা': 'lekha',
  'যাচাই': 'jachai',
  'ছোট': 'chhoto',
  'ব্যবহার': 'byabohar',
  'বেছে': 'beche',
  'ঐচ্ছিক': 'oichchhik',
  'ফিরিয়ে': 'phiriye',
  'কাজ': 'kaj',
  'নিচে': 'niche',
  'অথবা': 'othoba',
  'হিসেবে': 'hishebe',
  'মনে': 'mone',
  'তৈরি': 'toiri',
  'যা': 'ja',
  'যান': 'jan',
  'চিকিৎসা': 'chikitsha',
  'পড়া': 'pora',
  'যাবে': 'jabe',
  'প্রথমে': 'prothome',
  'নতুন': 'notun',
  'তাই': 'tai',
  'দেখে': 'dekhe',
  'চালু': 'chalu',
  'বন্ধ': 'bondho',
  'আর': 'ar',
  'যায়নি': 'jayni',
  'দিয়ে': 'diye',
  'মুছে ফেলুন': 'muche felun',
  'সংক্ষেপ': 'songkkhep',
  'সম্পূর্ণ': 'sompurno',
  'প্রস্তুত': 'prostut',
  'সাহায্যের': 'sahajjer',
  'সাহায্যে': 'sahajje',
  'বিশেষ': 'bishesh',
  'প্রয়োজন': 'proyojon',
  'গুরুত্বপূর্ণ': 'guruttopurno',
  'স্বাভাবিক': 'shabhabik',
  'সমস্যা': 'shomossha',
  'সুযোগ': 'shujog',
  'বন্ধু': 'bondhu',
  'পরিবার': 'poribar',
  'বিশ্বাস': 'bishwash',
  'নিরাপত্তা': 'nirapotta',
  'স্বাস্থ্য': 'shastho',
  'কঠিন': 'kothin',
  'সহজ': 'shohoj',
  'ভাল': 'bhalo',
  'খুব': 'khub',
  'অনেক': 'onek',
  'একটু': 'ektu',
  'একসাথে': 'ekshathe',
  // Navigation + connectives.
  'হোম': 'home',
  'শিখুন': 'shikhun',
  'চ্যাট': 'chat',
  'আরও': 'aro',
  'দৈনিক': 'doinik',
  'ওষুধ': 'oshudh',
  'রুটিন': 'routine',
  'ও': 'o',
  'এই': 'ei',
  'এবং': 'ebong',
  'কিন্তু': 'kintu',
  'তারপর': 'tarpor',
  'কার্ড': 'card',
  'মোড': 'mode',
  'শব্দ': 'shobdo',
  'রাখুন': 'rakhun',
  'না': 'na',
  'নয়': 'noy',
  'জায়গা': 'jayga',
  'ট্যাবে': 'tab-e',
  'ট্র্যাকার': 'tracker',
  'হাসপাতাল': 'haspatal',
  'নেভিগেশন': 'navigation',
  'জাতীয়': 'jatiyo',
  'সেবা': 'seba',
  'বিষয়বস্তুতে': 'bishoybostute',
  'বিষয়বস্তু': 'bishoybostu',
  'পরবর্তী': 'poroborti',
  'সম্পদ': 'shompod',
  'লাগছে': 'lagche',
  'ফ্রি': 'free',
  'কল': 'call',
  'চার্জ': 'charge',
  'পাসওয়ার্ড': 'password',
  'শ্বাসকষ্ট': 'shashkoshto',
  'করছি': 'korchi',
  'দিনটা': 'dinta',
  'লাগবে': 'lagbe',
  'ভাবনার': 'bhabnar',
  'জার্নাল': 'journal',
  'জার্নালের': 'journaler',
  'আরামদায়ক': 'aramdayok',
  'অস্বস্তি': 'oshosti',
  'সাপোর্ট': 'support',
  'পারসন': 'person',
  'ডিভাইস': 'device',
  'লাইব্রেরি': 'library',
  'সান্ত্বনা': 'shantona',
  'আত্মবিশ্বাস': 'atmobishwas',
  'থাকবে': 'thakbe',
  'করবে': 'korbe',
  'পারবে': 'parbe',
  'বলবে': 'bolbe',
  // Review fixes (#677): loanwords people write in English, frequent
  // core words, and spellings the character fallback gets wrong.
  'অ্যাডমিন': 'admin',
  'অ্যাটাক': 'attack',
  'অফলাইন': 'offline',
  'অডিও': 'audio',
  'ইন্টারঅ্যাক্টিভ': 'interactive',
  'ইনবক্স': 'inbox',
  'এক': 'ek',
  'কখন': 'kokhon',
  'কাছ': 'kachh',
  'কাছে': 'kachhe',
  'কীবোর্ড': 'keyboard',
  'ক্লাউড': 'cloud',
  'ক্লিনিক': 'clinic',
  'কন্ট্রোল': 'control',
  'কনসোল': 'console',
  'কমিউনিটি': 'community',
  'ক্যামেরা': 'camera',
  'কোড': 'code',
  'গাইড': 'guide',
  'গাইডেড': 'guided',
  'গার্ডেন': 'garden',
  'গ্যালারি': 'gallery',
  'গ্রাউন্ডিং': 'grounding',
  'ঘুম': 'ghum',
  'চিহ্ন': 'chinho',
  'চিহ্নিত': 'chihnito',
  'চেকবক্স': 'checkbox',
  'ছিল': 'chhilo',
  'ছিলেন': 'chhilen',
  'ছিলাম': 'chhilam',
  'জিনিস': 'jinis',
  'টুল': 'tool',
  'টুলবক্স': 'toolbox',
  'ট্যাব': 'tab',
  'ডায়ালগ': 'dialog',
  'ডিরেক্টরি': 'directory',
  'ড্যাশবোর্ড': 'dashboard',
  'থিম': 'theme',
  'দুঃখ': 'dukkho',
  'দ্বিগুণ': 'digun',
  'দ্বিতীয়': 'ditiyo',
  'ধন্যবাদ': 'dhonnobad',
  'নিয়োগ': 'niyog',
  'নির্দেশনা': 'nirdeshona',
  'পাওয়া': 'pawa',
  'প্যাটার্ন': 'pattern',
  'প্যাকেজ': 'package',
  'প্রশ্বাস': 'proshshash',
  'প্রোভাইডার': 'provider',
  'ফোন': 'phone',
  'ফোল্ডার': 'folder',
  'বিষয়': 'bishoy',
  'ব্যক্তি': 'byakti',
  'ব্যক্তিগত': 'byaktigoto',
  'ব্যথা': 'byatha',
  'ব্যস্ত': 'byasto',
  'ব্যাটারি': 'battery',
  'ব্যাখ্যা': 'byakkha',
  'ব্যাজ': 'badge',
  'ব্যাকআপ': 'backup',
  'ভাবনা': 'bhabna',
  'মন্তব্য': 'montobbo',
  'মুহূর্ত': 'muhurto',
  'ম্যানেজার': 'manager',
  'যাওয়া': 'jawa',
  'যাচ্ছে': 'jachche',
  'যাচ্ছেন': 'jachchen',
  'যথেষ্ট': 'jothesto',
  'রিসেট': 'reset',
  'লিংক': 'link',
  'ল্যাভেন্ডার': 'lavender',
  'শর্টকাট': 'shortcut',
  'স্বাগতম': 'shagotom',
  'স্বয়ংক্রিয়': 'shoyongkriyo',
  'স্ক্রিন': 'screen',
  'স্কুল': 'school',
  'স্ট্যাটাস': 'status',
  'স্টোর': 'store',
  'স্প্যাম': 'spam',
  'সাধারণ': 'shadharon',
  'সদস্য': 'shodossho',
  'সংখ্যা': 'shongkha',
  'সক্রিয়': 'shokriyo',
  'সবুজ': 'shobuj',
  'সবচেয়ে': 'shobcheye',
  'সবসময়': 'shobshomoy',
  'সেই': 'shei',
  'সেটি': 'sheti',
  'সুর': 'shur',
  'সেশন': 'session',
  'হৃদয়': 'hridoy',
  'হয়ে': 'hoye',
  'আসলে': 'ashole',
  'এখানেই': 'ekhanei',
  'ইতিমধ্যে': 'itimoddhe',
  'ইতিমধ্যেই': 'itimoddhei',
  'উদ্বিগ্ন': 'udbiggo',
  'খাচ্ছে': 'khachche',
  'গেছে': 'geche',
  'দেওয়া': 'dewa',
  'নেওয়া': 'newa',
  'খাওয়া': 'khawa',
  'হওয়া': 'howa',
  'চাওয়া': 'chawa',
  'বিপদ': 'bipod',
  'মেঝে': 'mejhe',
  'রাখে': 'rakhe',
  'পেছনে': 'pechhone',
  'সামনে': 'shamne',
  'ভেতরে': 'bhetore',
  'বাইরে': 'baire',
  'পাশে': 'pashe',
  'মাঝে': 'majhe',
  'রাতে': 'rate',
  'হাতে': 'hate',
  'আমাদের': 'amader',
  'তাদের': 'tader',
  'বিজ্ঞান': 'biggan',
  'ব্রাহ্মণ': 'brammon',
  'আহ্বান': 'ahoban',
  'পরিচালনা': 'porichalona',
  'গবেষণা': 'gobeshona',
  'বৃত্ত': 'britto',
  'এক্সপোর্ট': 'export',
  'অ্যাপটি': 'app-ti',
  'ট্যাপে': 'tap-e',
  'অ্যাকাউন্টে': 'account-e',
  'আস': 'ash',
  'সন্ধ্যা': 'sondhya',
  'আচ্ছা': 'achcha',
  'ব্যাংক': 'bank',
  'পাশ': 'pash',
  'মাঝ': 'majh',
  'উপর': 'upor',
  'ভেতর': 'bhetor',
  'মডারেটররা': 'moderator-ra',
  'ব্যবহারকারী': 'byaboharkari',
  'সত্য': 'shotto',
  'কর্তব্য': 'kortobbo',
  'গ্যাস': 'gas',
  'একজন': 'ekjon',
  'কপি': 'copy',
  'পোস্ট': 'post',
  'পোস্টটি': 'post-ti',
  'নম্বর': 'nombor',
  'রেটিং': 'rating',
  'এনক্রিপ্ট': 'encrypt',
  'এনক্রিপ্টেড': 'encrypted',
  'ডিভাইসের': 'device-er',
  'ভয়েস': 'voice',
  'রেকর্ড': 'record',
  'মুছুন': 'muchun',
  'দ্রুত': 'druto',
  'এআই': 'AI',
  'ব্রাউজার': 'browser',
  'যাচাইকৃত': 'jachai-krito',
  'ডাউনলোড': 'download',
  'লোকেশন': 'location',
  'রিপোর্ট': 'report',
  'টাইপ': 'type',
  'স্কোর': 'score',
  'অডিট': 'audit',
  'লাইভ': 'live',
  'মডারেশন': 'moderation',
  'সম্পন্ন': 'shomponno',
  'পাসফ্রেজ': 'passphrase',
  'এপিসোডের': 'episode-er',
  'প্যাকেট': 'packet',
  'রিভিউর': 'review-er',
  'সরাসরি': 'sorasori',
  'পুরনো': 'purono',
  'লগে': 'log-e',
  'মেসেজ': 'message',
  'উৎস': 'utso',
  'অফলাইনে': 'offline-e',
  'মুহূর্তে': 'muhurte',
  'অ্যাপে': 'app-e',
  'অ্যাপের': 'app-er',
  'সেটিংসে': 'settings-e',
  'অনলাইন': 'online',
  'অনলাইনে': 'online-e',
  'শব্দের': 'shobder',
  'মিনিটের': 'minute-er',
  'অ্যাকাউন্টের': 'account-er',
  'উদ্বেগ': 'udbeg',
  'হওয়ার': 'howar',
  'সহায়তা': 'shohayota',
  'সহায়ক': 'shohayok',
  'সর্বশেষ': 'shorboshesh',
  'অনুমতি': 'onumoti',
  'ইতিহাস': 'itihash',
  'সংকট': 'shongkot',
  'অধ্যায়': 'oddhyay',
  'আউট': 'out',
  'লম্বা': 'lomba',
  'সারাংশ': 'sarangsho',
  'অংশ': 'ongsho',
  'অন্তত': 'ontoto',
  'হোল্ড': 'hold',
  'কন্টাক্ট': 'contact',
  'ফাইল': 'file',
  'বদলাতে': 'bodlate',
  'অনুপ্রেরণামূলক': 'onupreronamulok',
  'সঙ্গী': 'shongi',
  'লক': 'lock',
  'অনুগ্রহ': 'onugroho',
  'লাইন': 'line',
  'ইনপুট': 'input',
  'এন্ট্রি': 'entry',
  'লোকাল': 'local',
  'লেবেল': 'label',
  'রুট': 'route',
  'ব্যাকআপের': 'backup-er',
  'প্রিভিউ': 'preview',
  'কনটেন্ট': 'content',
  'সাধারণত': 'shadharonoto',
  'স্বয়ংক্রিয়ভাবে': 'shoyongkriyobhabe',
  'বদলান': 'bodlan',
  'চ্যাটের': 'chat-er',
  'গেম': 'game',
  'লক্ষ্য': 'lokkho',
  'সংস্করণ': 'shongskoron',
  'কিউ': 'queue',
  'অটো': 'auto',
  'রেটিংটি': 'rating-ti',
  'আইটেম': 'item',
  'উদ্বেগজনক': 'udbegjonok',
  'এক্সপোজার': 'exposure',
  'রোল': 'role',
  'প্রম্পট': 'prompt',
  'রিকভারি': 'recovery',
  'দেওয়ার': 'dewar',
  'ভোট': 'vote',
  'বাংলাদেশের': 'Bangladesher',
  'রিফ্রেশ': 'refresh',
  'বদলানো': 'bodlano',
  'গোপনীয়তা': 'goponiyota',
  'নোটের': 'note-er',
  'নোটটি': 'note-ti',
  'কার্ডটি': 'card-ti',
  'কার্ডে': 'card-e',
  'আসা': 'asha',
  'প্রিন্ট': 'print',
  'রিভিউ': 'review',
  'ট্রান্সক্রিপ্ট': 'transcript',
  'স্টোরেজ': 'storage',
  'প্রোটোটাইপ': 'prototype',
  'অ্যাক্টর': 'actor',
  'অনুমোদিত': 'onumodito',
  'মেডিটেশন': 'meditation',
  'ক্যালেন্ডার': 'calendar',
  'সঙ্গীর': 'shongir',
  'পাবলিক': 'public',
  'মাইক': 'mic',
  'মাইক্রোফোন': 'microphone',
  'সম্প্রতি': 'shomproti',
  'এসেছেন': 'eshechen',
  'সবার': 'shobar',
  'সম্পর্কে': 'shomporke',
  'অসম্পূর্ণ': 'oshompurno',
  'দৃশ্য': 'drishsho',
  'ধড়ফড়': 'dhorphor',
  'শ্বাসকষ্টে': 'shashkoshte',
  'দরকার': 'dorkar',
};

const CONS: Record<string, string> = {
  'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng',
  'চ': 'ch', 'ছ': 'chh', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n',
  'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n',
  'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n',
  'প': 'p', 'ফ': 'ph', 'ব': 'b', 'ভ': 'bh', 'ম': 'm',
  'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh', 'স': 's', 'হ': 'h',
  'ড়': 'r', 'ঢ়': 'rh', 'য়': 'y', 'ৎ': 't',
};

const INDEP: Record<string, string> = {
  'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u',
  'ঋ': 'ri', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou',
};

const MATRA: Record<string, string> = {
  'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri',
  'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou',
};

const MARKS: Record<string, string> = { 'ং': 'ng', 'ঁ': 'n', 'ঃ': 'h' };
const VIRAMA = '্';

// Source strings mix precomposed and decomposed nukta letters (ড়/ঢ়/য়).
// Both the text and the lookup keys are normalised to NFC so they match.
const nfc = (value: string) => value.normalize('NFC');
const WORDS_NFC = new Map(
  Object.entries(WORDS).map(([key, value]) => [nfc(key), value]),
);


const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

/** True when a character is a Bengali letter/mark (not digit, danda or sign). */
function isBengaliLetter(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  if (code < 0x0980 || code > 0x09ff) return false;
  if (code >= 0x09e6 && code <= 0x09ef) return false; // Bengali digits
  if (code === 0x0964 || code === 0x0965) return false; // danda / double danda
  if (code >= 0x09f2 && code <= 0x09fb) return false; // currency / fraction signs
  return true;
}

/**
 * Common suffixes, longest first. Stripping them before the character
 * fallback keeps typed-Roman forms: প্যানিকের → panic+er (not pjaniker),
 * লাগলে → lag+le (not lagole), দেখতে → dekh+te, করছেন → kor+chen.
 * `stemInGlossary` suffixes (emphatic ই/ও, এই, এ) only strip when the
 * stem is a known word, so আমি/মনে/কিছুই-type words are never split.
 */
const SUFFIXES: ReadonlyArray<{
  bn: string;
  roman: string;
  stemInGlossary?: boolean;
}> = [
  { bn: 'ছিলেন', roman: 'chhilen' },
  { bn: 'ছিলাম', roman: 'chhilam' },
  { bn: 'ছিল', roman: 'chhilo' },
  { bn: 'গুলোর', roman: 'gulor' },
  { bn: 'গুলোতে', roman: 'gulote' },
  { bn: 'গুলিতে', roman: 'gulite' },
  { bn: 'গুলো', roman: 'gulo' },
  { bn: 'ছেন', roman: 'chen' },
  { bn: 'ছি', roman: 'chi' },
  { bn: 'ছে', roman: 'che' },
  { bn: 'লেন', roman: 'len' },
  { bn: 'লাম', roman: 'lam' },
  { bn: 'তেন', roman: 'ten' },
  { bn: 'তাম', roman: 'tam' },
  { bn: 'বেন', roman: 'ben' },
  { bn: 'দের', roman: 'der' },
  { bn: 'লে', roman: 'le' },
  { bn: 'তে', roman: 'te' },
  { bn: 'বে', roman: 'be' },
  { bn: 'ের', roman: 'er' },
  { bn: 'কে', roman: 'ke' },
  { bn: 'রা', roman: 'ra' },
  { bn: 'টি', roman: 'ti' },
  { bn: 'টা', roman: 'ta' },
  { bn: 'এই', roman: 'ei', stemInGlossary: true },
  { bn: 'ে', roman: 'e', stemInGlossary: true },
  { bn: 'ই', roman: 'i', stemInGlossary: true },
  { bn: 'ও', roman: 'o', stemInGlossary: true },
  { bn: 'য়', roman: 'y' },
];

/** Geminate form for য-ফলা without া: তথ্য tottho, মধ্যে moddhe, বাক্য bakko. */
function geminate(cons: string): string {
  const unaspirated: Record<string, string> = {
    kh: 'kkh', gh: 'ggh', chh: 'cchh', jh: 'jjh', th: 'tth', dh: 'ddh',
    ph: 'pph', bh: 'bbh', sh: 'ssh',
  };
  return unaspirated[cons] ?? cons + cons;
}

/** Transliterate one Bengali word (no whitespace inside). */
export function romanizeWord(raw: string): string {
  // Normalise decomposed nukta forms (য + ় → য়) so য়/ড়/ঢ় map correctly.
  const word = nfc(raw);
  const known = WORDS_NFC.get(word);
  if (known !== undefined) return known;
  for (const suffix of SUFFIXES) {
    if (!word.endsWith(suffix.bn) || word.length <= suffix.bn.length) continue;
    const stem = word.slice(0, -suffix.bn.length);
    if (stem.endsWith(VIRAMA)) continue; // যাচ্ছে/হচ্ছে stay whole (glossary)
    if (suffix.stemInGlossary && !WORDS_NFC.has(stem)) continue;
    // য় is only a suffix after া/ে/ো (জায়গায়, দেয়); প্রিয়/আত্মীয় keep য়.
    if (suffix.bn === 'য়' && !/[ােো]$/.test(stem) && !WORDS_NFC.has(stem)) continue;
    const stemRoman =
      [...stem].length === 1 && CONS[stem] !== undefined
        ? CONS[stem] + 'o'
        : romanizeWord(stem);
    return stemRoman + suffix.roman;
  }
  const chars = [...word];
  let out = '';
  let pending: string | null = null;
  let pendingFromVirama = false;
  let lastVowelWasMatra = false;
  let pendingPrevMatra = false;
  const flush = (implicit: boolean) => {
    if (pending !== null) {
      out += pending + (implicit ? 'o' : '');
      pending = null;
      pendingFromVirama = false;
    }
  };
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    // Word-initial অ্যা is the English "a" sound: অ্যাপ app, অ্যাডমিন admin.
    if (
      i === 0 && ch === 'অ' && chars[1] === VIRAMA &&
      chars[2] === 'য' && chars[3] === 'া'
    ) {
      out += 'a';
      i = 3;
      lastVowelWasMatra = true;
      continue;
    }
    if (ch === VIRAMA) {
      const next = chars[i + 1];
      if (pending !== null && next === 'য') {
        // য-ফলা: ব্যা bya / সন্ধ্যা sondhya with া; তথ্য tottho,
        // মধ্যে moddhe, ধন্যবাদ dhonnobad without it; র্য is rj (কার্য karjo).
        const after = chars[i + 2];
        if (['b', 'bh', 'm', 'sh'].includes(pending)) {
          // ব্য/ভ্য/ম্য/শ্য read as bya/bhya/mya/shya: ব্যবহার, অভ্যাস, শ্যাম.
          out += pending + 'ya';
          pending = null;
          lastVowelWasMatra = true;
          i += after === 'া' ? 2 : 1;
        } else if (pending === 'r') {
          pending = 'rj';
          pendingFromVirama = true;
          i += 1;
        } else if (after === 'া') {
          // বিদ্যা bidda, কল্যাণ kollan vs ধ্যান dhyan, সন্ধ্যা sondhya.
          const geminateSet = ['t', 'd', 'n', 'k', 's', 'th', 'j', 'l', 'ch'];
          out += geminateSet.includes(pending)
            ? geminate(pending) + 'a'
            : pending + 'ya';
          pending = null;
          lastVowelWasMatra = true;
          i += 2;
        } else if (after !== undefined && MATRA[after] !== undefined) {
          out += geminate(pending) + MATRA[after];
          pending = null;
          lastVowelWasMatra = true;
          i += 2;
        } else {
          out += geminate(pending) + 'o';
          pending = null;
          lastVowelWasMatra = false;
          i += 1;
        }
        continue;
      }
      if (pending !== null && next === 'ব') {
        // ব-ফলা: স্বাগতম shagotom, বিশ্ব bishsho, দ্বারা dara.
        if (pending === 's') pending = 'sh';
        else if (pending === 'sh') pending = 'shsh';
        // দ্‌ব and other C্‌ব keep the first consonant only.
        pendingFromVirama = true;
        i += 1;
        continue;
      }
      if (pending === 'k' && next === 'ষ') {
        // ক্ষ: ক্ষমা khoma word-initial, লক্ষণ lokkhon medial.
        pending = out === '' ? 'kh' : 'kkh';
        pendingFromVirama = true;
        i += 1;
        continue;
      }
      if (pending === 'j' && next === 'ঞ') {
        // জ্ঞ: জ্ঞান gyan word-initial, বিজ্ঞান biggan medial (glossary).
        pending = out === '' ? 'gy' : 'gg';
        pendingFromVirama = true;
        i += 1;
        continue;
      }
      if (pending === 'ch' && next === 'ছ') {
        pending = 'chch';
        pendingFromVirama = true;
        i += 1;
        continue;
      }
      if (pending === 'h' && (next === 'ম' || next === 'ন')) {
        pending = next === 'ম' ? 'mm' : 'nn';
        pendingFromVirama = true;
        i += 1;
        continue;
      }
      flush(false); // consonant joins the next: no vowel between them
      pendingFromVirama = true;
    } else if (CONS[ch] !== undefined) {
      if (pending !== null) {
        // Schwa deletion: চারপাশে charpashe, ব্যবহারকারী byaboharkari —
        // a medial inherent "o" drops between two explicit vowels.
        const nextMatra = chars[i + 1];
        const schwaDrops =
          pendingPrevMatra &&
          pending.length <= 2 &&
          nextMatra !== undefined &&
          MATRA[nextMatra] !== undefined;
        flush(!schwaDrops);
      }
      pending = CONS[ch];
      pendingPrevMatra = lastVowelWasMatra;
      lastVowelWasMatra = false;
    } else if (INDEP[ch] !== undefined) {
      flush(true);
      out += INDEP[ch];
      lastVowelWasMatra = false;
    } else if (MATRA[ch] !== undefined) {
      if (pending !== null) {
        out += pending + MATRA[ch];
        pending = null;
        pendingFromVirama = false;
      } else {
        out += MATRA[ch];
      }
      lastVowelWasMatra = true;
    } else if (MARKS[ch] !== undefined) {
      // Anusvara/chandrabindu/visarga keep the preceding inherent vowel.
      flush(true);
      out += MARKS[ch];
      lastVowelWasMatra = false;
    } else if (ch === '\u09BC') {
      // Nukta: ড→ড় (r), ঢ→ঢ় (rh), য→য় (y). NFC keeps these
      // composition-excluded letters decomposed, so the nukta arrives
      // as a separate combining mark after its base consonant.
      if (pending === 'd') pending = 'r';
      else if (pending === 'dh') pending = 'rh';
      else if (pending === 'j') pending = 'y';
    }
    // Any other combining mark is ignored; precomposed ড়/ঢ়/য় are
    // already handled by the CONS map.
  }
  if (pending !== null) {
    // A final consonant carries no inherent vowel (বড় bor), except the
    // second member of a conjunct (পূর্ণ purno, গল্প golpo, প্রশ্ন proshno)
    // and য় after ি (প্রিয় priyo, সক্রিয় shokriyo).
    const keepO =
      pendingFromVirama || (pending === 'y' && pendingPrevMatra);
    out += pending + (keepO ? 'o' : '');
  }
  return out;
}

/** Transliterate mixed text: Bengali runs are romanised, everything else kept. */
export function romanize(text: string): string {
  // Keep the helpline brand exactly as written rather than transliterating
  // its words ("kan pete roi") inside longer crisis sentences.
  text = text.replace(/[\u200c\u200d]/g, '');
  text = text.split('কান পেতে রই').join('Kaan Pete Roi');
  let out = '';
  let word = '';
  const flushWord = () => {
    if (word) {
      out += romanizeWord(word);
      word = '';
    }
  };
  for (const ch of text) {
    if (isBengaliLetter(ch)) {
      word += ch;
    } else {
      flushWord();
      const digitIndex = BN_DIGITS.indexOf(ch);
      if (digitIndex >= 0) out += String(digitIndex);
      else if (ch === '\u0964' || ch === '\u0965') out += '.';
      else out += ch;
    }
  }
  flushWord();
  return out;
}

const DICT_KEYS = new Set<StringKey>([
  "about.link", "app.reachOut", "auth.backToSignIn", "auth.createAccount",
  "auth.createSpace", "auth.email", "auth.forgot", "auth.google",
  "auth.guestHelp", "auth.hide", "auth.hidePassword", "auth.namePlaceholder",
  "auth.nameRequired", "auth.newHere", "auth.password", "auth.passwordHint",
  "auth.pleaseWait", "auth.reload", "auth.resetSent", "auth.resetTitle",
  "auth.sendReset", "auth.show", "auth.showPassword", "auth.signIn",
  "auth.somethingWrong", "auth.subtitle", "auth.tagline", "auth.verifyBody",
  "auth.verifyCheck", "auth.verifyDelete", "auth.verifyNotYet", "auth.verifyResend",
  "auth.verifySent", "auth.verifySignOut", "auth.verifyTitle", "auth.welcomeBack",
  "auth.yourName", "chat.autoRouteOffline", "chat.autoRouteSwitched", "chat.autoRouteSwitching",
  "chat.conversation", "chat.privacyNote", "chat.quickPrompts", "chat.retrySave",
  "chat.savingReply", "chat.supportPanel", "chat.unsavedBody", "chat.unsavedTitle",
  "dash.cardChatBody", "dash.cardChatTitle", "dash.cardCheckinBody", "dash.cardCheckinTitle",
  "dash.cardEpisodesBody", "dash.cardEpisodesTitle", "dash.cardFaithBodyOff", "dash.cardFaithBodyOn",
  "dash.cardFaithTitle", "dash.cardHospitalsBody", "dash.cardHospitalsTitle", "dash.cardLearnBody",
  "dash.cardLearnTitle", "dash.cardNotesBody", "dash.cardNotesTitle", "dash.cardPracticeBody",
  "dash.cardPracticeTitle", "dash.cardReachBody", "dash.cardReachTitle", "dash.cardSettingsBody",
  "dash.cardSettingsTitle", "dash.chooseMood", "dash.done", "dash.doneToday",
  "dash.goCheckin", "dash.goPractice", "dash.goodAfternoon", "dash.goodEvening",
  "dash.goodMorning", "dash.hiddenNotes", "dash.legendActive", "dash.legendCheckin",
  "dash.legendEpisodes", "dash.legendNone", "dash.loadingToday", "dash.logSleep",
  "dash.markDone", "dash.metricLogged", "dash.metricNotes", "dash.metricPractices",
  "dash.metricStreak", "dash.moodAnxious", "dash.moodCalm", "dash.moodGuest",
  "dash.moodLow", "dash.moodNoted", "dash.moodOkay", "dash.moodPrivate",
  "dash.moodScore", "dash.moodTense", "dash.moodTitle", "dash.motivational",
  "dash.next", "dash.nextCheckin", "dash.nextDoneBody", "dash.nextDoneTitle",
  "dash.nextMood", "dash.nextPractice", "dash.nextSleep", "dash.nextStep",
  "dash.notYet", "dash.ofSeven", "dash.pattern", "dash.practiceCount",
  "dash.progress", "dash.progressEmptyBody", "dash.progressEmptyTitle", "dash.progressSub",
  "dash.quoteAuto", "dash.quoteFaithLink", "dash.quoteIslamic", "dash.saving",
  "dash.showEncouragement", "dash.sleepNights", "dash.sleepValue", "dash.smallStep",
  "dash.smallStepNote", "dash.today", "dash.todayCheckin", "dash.todayMood",
  "dash.todayPractice", "dash.todaySleep", "dash.toolbox", "dash.toolboxAdd",
  "dash.toolboxDone", "dash.toolboxDown", "dash.toolboxEdit", "dash.toolboxEmpty",
  "dash.toolboxFull", "dash.toolboxPin", "dash.toolboxUnpin", "dash.toolboxUp",
  "dash.weekActive", "dash.weekCheckins", "dash.weekSleepAvg", "dash.welcomeBody",
  "dash.welcomeCta", "dash.welcomeGuestBody", "dash.welcomeTitle", "empty.episodesBody",
  "empty.episodesCta", "empty.episodesTitle", "empty.notesBody", "empty.notesCta",
  "empty.notesTitle", "episodes.checkinAlready", "episodes.fromCheckin", "episodes.linkedCheckin",
  "episodes.notCounted", "episodes.panicLogged", "episodes.todaySummary", "error.body",
  "error.call999", "error.calm", "error.calmBody", "error.calmTitle",
  "error.eyebrow", "error.reload", "error.title", "footer.builtWith",
  "footer.navLabel", "games.calmNow", "games.calmNowHint", "garden.intro",
  "garden.keyboardHint", "garden.listen", "garden.listening", "garden.listeningStopped",
  "garden.mute", "garden.muted", "garden.played", "garden.privacy",
  "garden.stone", "garden.stonesLabel", "garden.stopListening", "garden.tab",
  "garden.unmute", "garden.unmuted", "header.hospitalsShort", "header.language",
  "header.routineShort", "header.toDay", "header.toNight", "nav.calmPlan",
  "nav.calmSpace", "nav.chat", "nav.checkin", "nav.collapse",
  "nav.community", "nav.episodes", "nav.expand", "nav.faith",
  "nav.home", "nav.hospitals", "nav.learn", "nav.more",
  "nav.navigation", "nav.notes", "nav.practice", "nav.reachHint",
  "nav.reachRelative", "nav.reachSomeone", "nav.routine", "nav.settings",
  "nav.skipToMain", "offline.body", "offline.dismiss", "panic.atYourPace",
  "panic.back", "panic.breath", "panic.breatheIn", "panic.breatheOut",
  "panic.breathingGuide", "panic.breathingIntro", "panic.breaths", "panic.call999",
  "panic.callKaan", "panic.cancel", "panic.close", "panic.copingCard",
  "panic.doAgain", "panic.easyUnforced", "panic.edit", "panic.feelingPass",
  "panic.finish", "panic.gamesTitle", "panic.groundingTitle", "panic.guestNote",
  "panic.guided60", "panic.hereMoment", "panic.hold", "panic.holdWord",
  "panic.inWord", "panic.letItBe", "panic.letItBeBody", "panic.logEpisode",
  "panic.logNote", "panic.next", "panic.outWord", "panic.patternBox",
  "panic.patternCalm", "panic.patternCoherent", "panic.patternRelax", "panic.patternTriangle",
  "panic.promptFeel", "panic.promptHear", "panic.promptSee", "panic.promptSmell",
  "panic.promptTaste", "panic.reachOutBody", "panic.reachOutBodySignedIn", "panic.reachOutTitle",
  "panic.reachSomeone", "panic.rest", "panic.restWord", "panic.saveCoping",
  "panic.saving", "panic.startBreathing", "panic.stop", "panic.tabAll",
  "panic.tabBreathing", "panic.tabGames", "panic.tabGrounding", "panic.tapCircles",
  "panic.wellDone", "panic.writeCalm", "panic.youAreHere", "panic.youAreSafe",
  "reset.back", "reset.breathBody", "reset.breathCount", "reset.breathTitle",
  "reset.breatheIn", "reset.breatheOut", "reset.coldBody", "reset.coldOptional",
  "reset.coldTitle", "reset.doneBody", "reset.doneTitle", "reset.exit",
  "reset.feetBody", "reset.feetTitle", "reset.intro", "reset.next",
  "reset.pause", "reset.privacy", "reset.restart", "reset.resume",
  "reset.shouldersBody", "reset.shouldersTitle", "reset.skip", "reset.start",
  "reset.stepOf", "reset.tab", "shortcuts.close", "shortcuts.closeDialog",
  "shortcuts.intro", "shortcuts.moveFocus", "shortcuts.newLineChat", "shortcuts.openCheckIn",
  "shortcuts.openHelp", "shortcuts.sendChat", "shortcuts.soundGarden", "shortcuts.title",
  "sleep.caption", "sleep.date", "sleep.days", "sleep.daysChoice",
  "sleep.good", "sleep.great", "sleep.hours", "sleep.hoursError",
  "sleep.loading", "sleep.log", "sleep.moodThatDay", "sleep.noEntry",
  "sleep.noMood", "sleep.note", "sleep.noteMore", "sleep.noted",
  "sleep.okay", "sleep.poor", "sleep.quality", "sleep.saveError",
  "sleep.saving", "sleep.sideBySide", "sleep.sleep", "sleep.sub",
  "sleep.title", "sleep.update", "theme.day", "theme.lavender",
  "theme.legend", "theme.midnight", "theme.night", "theme.ocean",
  "theme.read", "theme.rose", "theme.sage", "title.about",
  "title.panic", "worry.float", "worry.floating", "worry.hideWords",
  "worry.hideWordsHint", "worry.inputLabel", "worry.intro", "worry.placeholder",
  "worry.preset1", "worry.preset2", "worry.preset3", "worry.preset4",
  "worry.presetsLabel", "worry.privacy", "worry.skyLabel", "worry.tab",
]);

function createRomanResolver(): RomanResolver {
  return {
    translateKey(key, bnText) {
      if (!DICT_KEYS.has(key)) return undefined; // out of scope → bn script
      if (!bnText) return undefined; // let translate fall back to English
      const override = TR_OVERRIDES[bnText];
      return override !== undefined ? override : romanize(bnText);
    },
    translateTr(_enText, bnText) {
      if (!bnText) return _enText;
      const override = TR_OVERRIDES[bnText];
      if (override !== undefined) return override;
      return romanize(bnText);
    },
  };
}

export { createRomanResolver };
