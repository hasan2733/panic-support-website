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
 * - Inline `tr(en, bn)` strings: natural full-string overrides win first
 *   (crisis/safety copy stays exact), then a word glossary, then a
 *   deterministic syllable transliterator for anything left.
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
  'চলুন': 'cholon',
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
  'সম্পাদনা': 'sompaddona',
  'বিশ্বস্ত': 'bishwasto',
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
  'ট্যাবে': 'tabe',
  'ট্র্যাকার': 'tracker',
  'হাসপাতাল': 'haspatal',
  'নেভিগেশন': 'navigation',
  'জাতীয়': 'jatiyo',
  'সেবা': 'seba',
  'বিষয়বস্তুতে': 'bishoybostute',
  'বিষয়বস্তু': 'bishoybostu',
  'পরবর্তী': 'poroborti',
  'সম্পদ': 'sompod',
  'লাগছে': 'lagche',
  'ফ্রি': 'free',
  'কল': 'call',
  'চার্জ': 'charge',
  'পাসওয়ার্ড': 'password',
  'শ্বাসকষ্ট': 'shashkosto',
  'করছি': 'korchi',
  'দিনটা': 'dinta',
  'লাগবে': 'lagbe',
  'ভাবনার': 'bhabnar',
  'জার্নাল': 'journal',
  'জার্নালের': 'journaler',
  'আরামদায়ক': 'aramdajok',
  'অস্বস্তি': 'oswasti',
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

/** Transliterate one Bengali word (no whitespace inside). */
export function romanizeWord(raw: string): string {
  // Normalise decomposed nukta forms (য + ় → য়) so য়/ড়/ঢ় map correctly.
  const word = nfc(raw);
  const known = WORDS_NFC.get(word);
  if (known !== undefined) return known;
  let out = '';
  let pending: string | null = null;
  const flush = (implicit: boolean) => {
    if (pending !== null) {
      out += pending + (implicit ? 'o' : '');
      pending = null;
    }
  };
  for (const ch of word) {
    if (CONS[ch] !== undefined) {
      flush(true);
      pending = CONS[ch];
    } else if (INDEP[ch] !== undefined) {
      flush(true);
      out += INDEP[ch];
    } else if (MATRA[ch] !== undefined) {
      if (pending !== null) {
        out += pending + MATRA[ch];
        pending = null;
      } else {
        out += MATRA[ch];
      }
    } else if (MARKS[ch] !== undefined) {
      // Anusvara/chandrabindu/visarga keep the preceding inherent vowel.
      flush(true);
      out += MARKS[ch];
    } else if (ch === '\u09BC') {
      // Nukta: ড→ড় (r), ঢ→ঢ় (rh), য→য় (y). NFC keeps these
      // composition-excluded letters decomposed, so the nukta arrives
      // as a separate combining mark after its base consonant.
      if (pending === 'd') pending = 'r';
      else if (pending === 'dh') pending = 'rh';
      else if (pending === 'j') pending = 'y';
    } else if (ch === VIRAMA) {
      flush(false); // consonant joins the next: no vowel between them
    } else if (ch === '\u0982' || ch === '\u0981') {
      flush(true);
    }
    // Nukta and any other combining mark are ignored; precomposed
    // ড়/ঢ়/য় are already handled by the CONS map.
  }
  flush(false); // a final consonant carries no inherent vowel
  return out;
}

/** Transliterate mixed text: Bengali runs are romanised, everything else kept. */
export function romanize(text: string): string {
  // Keep the helpline brand exactly as written rather than transliterating
  // its words ("kan pete roi") inside longer crisis sentences.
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
