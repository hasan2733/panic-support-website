/**
 * What the offline guide can pick out of a message: the language, the theme, a
 * number, or a short answer such as "yes" or "I don't know". On-device only.
 */
import { foldBangla, foldRomanized, toWords } from './crisisDetection';
import type { GuideLang, Theme } from './offlineGuideScripts';

/**
 * A test for whole-word phrases in all three forms. A trailing `*` allows any
 * ending. Bangla spellings are folded, so one spelling of each is enough.
 */
function anyOf(en: string[], bn: string[], ro: string[]) {
  const build = (list: string[], fold = (s: string) => s) =>
    new RegExp(` (?:${fold(list.join('|')).replace(/\*/g, '[^ |]*')})(?= )`);
  const patterns = [build(en), build(bn, foldBangla), build(ro, foldRomanized)];
  return (text: string) => {
    const words = toWords(text);
    return [words, foldBangla(words), foldRomanized(words)].some((form, i) =>
      patterns[i].test(form),
    );
  };
}

// --------------------------------------------------------------- Language

/** Common romanized Bangla words that are not English words. */
const ROMANIZED = new Set(
  (
    'ami amar amake amr ame tumi tomar tomake apni apnar apnake amra amader tara tader ora oder ' +
    'kore korte korchi korsi kortesi kortese korche korse korbo korlam korlo korci korini koris koro korechi korar ' +
    'ache achi achen acho asi ase nai nei nah nahi chilo chilam silo keno kano kibhabe kivabe kothay kokhon kichu kisu kicchu kichui ' +
    'khub onek onk valo bhalo valobashi kharap lagche lagtese lagse lagchey lage lagtesi lagto hocche hoche hoitese hoy hoye hoyeche hoise hobe hoilo ' +
    'jani janina bujhi bujhte parchi parsi partesi pari parina parbo parini pare chai chachhi jabo jacche jacchi jaitese jete gelo gele eshe ashe ashche ' +
    'ekta ekjon ekhon ekhono ekdom ektu ekta emon erokom eita eta oita ota sheta seta keu kauke shudhu sudhu shob sob shobai sobai abar aro kintu karon jodi tahole ' +
    'thik haa hae hyan mon monta mone matha buk shash nishash nissash dom bondho bhoy voy chinta dushchinta kanna kosto koshto klanto eka jibon shorir shoril ghum ghumate ' +
    'morte morbo mormu moirmu mori more jabo bachte bachbo bachmu banchte iccha icche issa ichcha nijeke nijer shesh shes sesh din raat raate kal aj ajke ajker bhai apu abbu ammu baba lagbe dorkar theke jonno shathe sathe diye niye bole bolte bolo bolse porikkha chara kaj pani bondhu ' +
    'dibo dimu debo khabo khamu khaisi khaya felbo felsi falai porbo gelam gechi geche gese gesi moddhe golay moron beche ghumiye ghumaile hashte haste protidin ajkal'
  ).split(' '),
);
/** Short words that lean towards Bangla only when nothing says English. */
const ROMANIZED_WEAK = new Set('na ki ar je ha ji o e er ta to se'.split(' '));
const ENGLISH = new Set(
  (
    'i im ive the a an is are was were my me you your it its and but of in on for with have has had do does dont did not no can cant could will would ' +
    'should feel feeling feels felt what how why when this that there they he she we so just really very am be been about because if or at from up out ' +
    'want need know think help all everything nothing anyone someone today now again still too more hello please yes thanks thank'
  ).split(' '),
);
// "more" is both "more" and "মরে": the words around it decide.
const BOTH = new Set(['more']);

/** The language a message is written in, or null when it does not say ("7"). */
export function detectLanguage(text: string): GuideLang | null {
  if (/[\u0980-\u09ff]/.test(text.replace(/[০-৯]/g, ''))) {
    return 'bn';
  }
  const words = toWords(text)
    .split(/[ |]+/)
    .filter((w) => /[a-z]/.test(w));
  const count = (set: Set<string>) =>
    words.filter((w) => set.has(w) && !BOTH.has(w)).length;
  const bangla = count(ROMANIZED);
  const english = count(ENGLISH);
  if (bangla > 0 && bangla >= english) return 'rb';
  if (english > 0) return 'en';
  if (words.some((w) => ROMANIZED_WEAK.has(w))) return 'rb';
  return words.length >= 4 ? 'en' : null;
}

// ----------------------------------------------------------------- Themes

const THEMES: [Theme, (text: string) => boolean][] = [
  [
    'panic',
    anyOf(
      [
        'panic*',
        'heart(?! (?:is )?bro*)',
        'heartbeat',
        'racing',
        'pounding',
        'dizz*',
        'breath*',
        'chok*',
        'suffocat*',
        'chest',
        'faint*',
        'dying',
        '(?:losing|lose) control',
        'attack*',
        'trembling',
        '(?:get|getting)(?: any| enough)? air',
        'tightness',
        'shaking',
        '(?:going|go|gone) (?:crazy|insane|mad)',
        'pass(?:ing)? out',
        'palpitation*',
        'cant calm down',
        'tingling',
      ],
      [
        'প্যানিক*',
        'পেনিক*',
        '(?:বুক|হার্ট|হৃদপিণ্ড) (?:ধড়*|ধর*|কাঁপ*|চাপ*)',
        'বুকে চাপ*',
        'ধড়ফড়*',
        'দম (?:বন্ধ|আটক*|নিতে)',
        'শ্বাস*',
        'নিশ্বাস*',
        'নিঃশ্বাস*',
        'মাথা (?:ঘুর*|ঘোর*)',
        'হাত পা কাঁপ*',
        'কাঁপছি',
        'কাঁপতেছি',
        'অস্থির*',
        '(?:হাত|গলা) (?:কাঁপ*|শুকি*)',
        'বুকের (?:ভেতর|ভিতর|মধ্যে)',
        'হাত পা (?:ঠান্ডা|ঝিমঝিম|অবশ)*',
        'ঝিমঝিম*',
        'পাগল হয়ে (?:যাচ্ছি|যাব|যাবো)',
        'ঘাম* (?:হচ্ছে|দিচ্ছে|ছুটছে)',
        'বুক ভারী*',
        'মরে (?:যাব|যাচ্ছি|যাবো)',
      ],
      [
        'panic*',
        'penic*',
        '(?:buk|heart) (?:dhor*|dhuk*|kap*|chap*)',
        'buke chap*',
        'dhorfor*',
        'dhorphor*',
        'dom (?:bondho|bondo|atk*|nite)',
        'shash*',
        'shwas*',
        'nishash*',
        'nishshash*',
        'niswas*',
        'matha (?:ghur*|ghor*)',
        'hat pa kap*',
        'haat pa kap*',
        'kapchi',
        'kaptesi',
        'osthir*',
        'ha+t kap*',
        'gola shuk*',
        'buker (?:bhetor|bhitor|vitor|moddhe)',
        'ha+t pa (?:thanda|jhimjhim|obosh)*',
        'jhimjhim*',
        'jhim jhim',
        'pagol hoye (?:jacchi|jabo|jaitesi)',
        'buk (?:bhari|vari)*',
        'more (?:jabo|jacchi|jacci)',
      ],
    ),
  ],
  [
    'low',
    anyOf(
      [
        'depress*',
        'empty',
        'numb',
        'hopeless*',
        'exhaust*',
        'tired*',
        'heavy',
        'sad',
        'sadness',
        'cry',
        'crying',
        'cried',
        'worthless',
        '(?:no|low|zero) (?:energy|motivation)',
        'unmotivated',
        'bed',
        'useless',
        'dispression',
        'dispersion',
        'lonely',
        'loneliness',
        'nothing (?:i do )?matters',
        'boring',
        'alone',
        'pointless',
        'meaningless',
        'miserable',
        'drained',
        'no one (?:understands|cares|loves|likes)*',
        'nobody (?:understands|cares|loves|likes)*',
        '(?:dont|do not) (?:feel like|want to) (?:do|doing|get up|talk)*',
        'cant (?:get up|focus|do anything)',
        'down lately',
        'feeling (?:so |really |very )?(?:down|low)',
        'burnt? out',
        'heart (?:is )?bro*',
      ],
      [
        'মন (?:খুব |অনেক |ভীষণ |টা |একদম )?(?:খারাপ|ভারী|মরা)',
        'মনটা (?:খুব |অনেক |ভীষণ )?(?:খারাপ|ভারী)',
        'ক্লান্ত*',
        'একা',
        'একাকী*',
        'নিঃসঙ্গ',
        'কান্না*',
        'কাঁদ*',
        'কষ্ট*',
        'হতাশ*',
        'ডিপ্রেশ*',
        'ডিপ্রেসড',
        'শক্তি (?:নেই|নাই|পাচ্ছি|পাই|কম)',
        'ভারী',
        'খালি খালি',
        'শূন্য',
        'দুঃখ*',
        'বিষণ্ন*',
        'ভালো (?:লাগছে|লাগে|লাগতেছে|লাগতাছে|লাগতেসে) না',
        'অসহায়',
        'আগ্রহ (?:পাই|পাচ্ছি|নেই|নাই)*',
        'বোরিং',
        'মন(?:টা)? (?:ভালো|ভাল) (?:নেই|নাই|না)',
        'মন (?:বসে|বসছে|টিকছে|টিকে) না',
        '(?:করতে|উঠতে|খেতে|কথা বলতে) (?:ইচ্ছা|ইচ্ছে|মন|ভালো) (?:করে|করছে|হয়|চায়|লাগে|লাগছে) না',
        'কেউ (?:আমাকে |আমারে |আমার কথা |আমায় )?(?:বোঝে|বুঝে|বুঝল|ভালোবাসে|পছন্দ করে|শোনে) না',
        'কেউ (?:নেই|নাই)',
        'একলা*',
        'নিঃস্ব',
        'কিছুই ভালো*',
      ],
      [
        'mon (?:khub |onek |ta |ekdom |ta khub )?(?:kharap|bhari|mora)',
        'monta (?:khub |onek )?(?:kharap|bhari)',
        'klanto*',
        'eka',
        'ekaki*',
        'kanna*',
        'kadchi',
        'kadsi',
        'kadtesi',
        'kandtesi',
        'kadte',
        'koshto*',
        'kosto*',
        'hotash*',
        'depress*',
        'shokti (?:nai|nei|pacchi|pai|kom)',
        'energy (?:nai|nei|pacchi|pai|kom)',
        'bhari',
        'khali khali',
        'dukkho*',
        'dukho*',
        'bhalo (?:lagche|lage|lagtese|lagtache|lagse|lagteche) na',
        'oshohay',
        'agroho (?:pai|pacchi|nei|nai)*',
        'boring',
        'mon ?ta (?:bhalo|valo) (?:nei|nai|na)',
        'mon (?:bhalo|valo) (?:nei|nai|na)',
        'mon (?:boshe|bose|boshche|tike) na',
        '(?:korte|uthte|khete|bolte) (?:iccha|icche|issa|mon|bhalo) (?:kore|korche|korse|kortese|hoy|chay|lage) na',
        'keu (?:amake |amare |amar kotha )?(?:bujhe|bojhe|bujhlo|bhalobashe|bhalobase|pochondo kore|shone) na',
        'keu (?:nei|nai)',
        'ekla*',
        'kichui bhalo*',
      ],
    ),
  ],
  [
    'worry',
    anyOf(
      [
        'avoid*',
        'scared',
        'afraid',
        'fear*',
        'worr*',
        'what if',
        'anxious*',
        'anxiety',
        'nervous*',
        'overthink*',
        'stress*',
        'overwhelm*',
        'tension',
        'terrif*',
        'what will (?:people|they|everyone|others)',
        '(?:keep|cant stop|stop) thinking',
        'mind (?:wont|doesnt|cant|keeps|is racing)*',
        'uneasy',
        'pressure',
        'freaking out',
      ],
      [
        'চিন্তা*',
        'দুশ্চিন্তা*',
        'টেনশন*',
        'টেনসন*',
        'ভয়*',
        'উদ্বেগ*',
        'উদ্বিগ্ন*',
        'ঘাবড়*',
        'নার্ভাস*',
        'স্ট্রেস*',
        '(?:কী|কি) (?:হবে|হইবো|হইব)',
        '(?:কী|কি) (?:ভাববে|বলবে|মনে করবে)',
        '(?:কী|কি) (?:যে|জানি) (?:হবে|হয়)',
        'চাপে (?:আছি|থাকি)',
        '(?:অনেক|খুব|মানসিক|এত) চাপ',
        'দুর্ভাবনা*',
        'ঘুম (?:আসে|আসছে|হয়|হচ্ছে) না',
      ],
      [
        'chinta*',
        'cinta*',
        'dushchinta*',
        'duschinta*',
        'tension*',
        'tenson*',
        'bhoy*',
        'udbeg*',
        'ghabr*',
        'nervous*',
        'ki (?:hobe|hoibo|hbe)',
        'ki (?:bhabbe|vabbe|bolbe|mone korbe)',
        'ki (?:je|jani) (?:hobe|hoy|hoibo)',
        'cha+p ?e (?:achi|asi|thaki)',
        '(?:onek|khub|manoshik|eto) cha+p',
        'ghum (?:ashe|ase|ashche|hoy|hocche|ashtese) na',
      ],
    ),
  ],
];

/** Words that say a feeling is absent: "I'm not anxious", "ভয় নেই". */
const ABSENT =
  /(?:not|no longer|no|never)(?: (?:a|any|so|very|really|even|feeling|that|too))* (?:sad|depressed|anxious|anxiety|worried|worry|scared|afraid|panicking|panicked|panic|nervous|tired|lonely|stressed|stress)(?= )|(?:প্যানিক|ভয়|চিন্তা|দুশ্চিন্তা|টেনশন|কষ্ট)(?: আর)? (?:নেই|নাই|লাগছে না|লাগে না|হচ্ছে না|করছে না|করছি না)(?= )|(?:panic|bhoy|voy|chinta|dushchinta|tension|koshto|kosto)(?: ar)? (?:nai|nei|lagche na|lage na|lagtese na|hocche na|korche na|korchi na)(?= )/g;

/** The theme a message is about, most urgent first. */
export function detectTheme(text: string): Theme | null {
  const rest = toWords(text)
    .normalize('NFC')
    .replace(new RegExp(ABSENT.source.normalize('NFC'), 'g'), ' | ');
  return THEMES.find(([, matches]) => matches(rest))?.[0] ?? null;
}

/** Said as happening right now, so it may interrupt another exercise. */
const NOW: Record<Theme, (text: string) => boolean> = {
  panic: anyOf(
    [
      '(?:cant|cannot|can not|hard to|struggling to) breathe',
      '(?:im|i am|am|having|have|getting) (?:a |an |another )?(?:panic attack|panicking|panicing)',
      '(?:my )?heart (?:is |keeps )?(?:racing|pounding|beating)',
      'chest (?:hurts|pain|is tight|feels tight)',
    ],
    [
      'দম (?:বন্ধ|আটক*)',
      '(?:শ্বাস|নিশ্বাস|নিঃশ্বাস) (?:নিতে )?(?:পার*|কষ্ট)',
      'ধড়ফড়*',
      'প্যানিক (?:অ্যাটাক |এটাক )?(?:হচ্ছে|হইতেছে|হইতাছে|আসছে|লাগছে|করছি)',
    ],
    [
      'dom (?:bondho|bondo|atk*)',
      '(?:shash|nishash|nishshash|shwas) (?:nite )?(?:par*|koshto|kosto)',
      'dhorfor*',
      'dhorphor*',
      'panic (?:attack |atack )?(?:hocche|hoche|hoitese|hosse|ashche|lagche|korchi)',
    ],
  ),
  low: anyOf(
    [
      '(?:i am|im|i feel|feeling)(?: so| very| really| just)* (?:sad|depressed|empty|numb|hopeless|worthless|lonely)',
    ],
    ['মন (?:খুব |অনেক )?খারাপ', '(?:একা|হতাশ|খালি খালি) (?:লাগ*)', 'ডিপ্রেশ*'],
    [
      'mon (?:khub |onek )?kharap',
      '(?:eka|hotash|khali khali) (?:lag*)',
      'depress*',
    ],
  ),
  worry: anyOf(
    [
      '(?:i am|im|i feel|feeling)(?: so| very| really| just)* (?:anxious|worried|scared|nervous|stressed)',
    ],
    ['(?:ভয়|টেনশন|চিন্তা|দুশ্চিন্তা) (?:লাগ*|হচ্ছে|হইতেছে|করছে|করতেছে)'],
    [
      '(?:bhoy|tension|chinta|dushchinta) (?:lag*|hocche|hoitese|hosse|korche|kortese)',
    ],
  ),
};
export const isHappeningNow = (theme: Theme, text: string) => NOW[theme](text);

/** How people answer "body, a thought, or no energy?". */
const CHOICES: [Theme, (text: string) => boolean][] = [
  [
    'panic',
    anyOf(['body', 'first'], ['শরীর*', 'প্রথম*'], ['shorir*', 'prothom*']),
  ],
  [
    'worry',
    anyOf(
      ['thoughts?', 'second'],
      ['ভাবনা*', 'দ্বিতীয়*'],
      ['bhabna*', 'dwitiyo*'],
    ),
  ],
  [
    'low',
    anyOf(
      ['energy', 'low', 'third', 'last one'],
      ['শক্তি*', 'তৃতীয়*'],
      ['shokti*', 'energy', 'tritiyo*'],
    ),
  ],
];
export const detectChoice = (text: string): Theme | null =>
  CHOICES.find(([, matches]) => matches(text))?.[0] ?? null;

// ------------------------------------------------------------ Faith Corner

/** Asks for scripture. */
export const asksForScripture = anyOf(
  [
    'quran*', 'koran', 'hadiths?', 'ayahs?', 'ayat', 'surahs?', 'verses?',
    'bible', 'gita', 'psalms?', 'hymns?', 'mantras?',
  ],
  [
    'কুরআন*', 'কোরআন*', 'কোরান*', 'হাদিস*', 'আয়াত*', 'সূরা*',
    'বাইবেল*', 'গীতা*', 'স্তোত্র*', 'মন্ত্র*',
  ],
  [
    'quran*', 'koran*', 'hadis*', 'ayat*', 'surah?',
    'bible', 'gita', 'mantra*', 'stotra*',
  ],
);
/** Mentions faith. People also say this while telling how they feel. */
export const mentionsFaith = anyOf(
  [
    'duas?', 'islamic', 'allah', 'prayers?', 'hindu*', 'christian*',
    'church', 'temple', 'mosque', 'puja', 'secular', 'agnostic',
  ],
  [
    'দোয়া*', 'আল্লাহ*', 'নামাজ*', 'ইসলাম*', 'হিন্দু*', 'খ্রিস্টান*',
    'খ্রিষ্টান*', 'গির্জা*', 'মন্দির*', 'মসজিদ*', 'পূজা*', 'প্রার্থনা*',
    'উপাসনা*', 'ধর্মনিরপেক্ষ*',
  ],
  [
    'doa*', 'dua*', 'allah*', 'namaz*', 'namaj*', 'hindu*', 'khristan*',
    'girja*', 'mondir*', 'mosjid*', 'puja*', 'prarthona*', 'upasona*',
  ],
);

// ---------------------------------------------------------- Short answers

export const saysNo = anyOf(
  [
    'no',
    'nope',
    'nah',
    'not',
    'cant',
    'cannot',
    'couldnt',
    'didnt',
    'havent',
    'alone',
    'nobody',
  ],
  ['না', 'নাহ', 'নেই', 'নাই', 'পারিনি', 'করিনি', 'পারি নাই', 'একা'],
  ['na', 'nah', 'nei', 'nai', 'parini', 'korini', 'parina', 'parlam na', 'eka'],
);
/** A clear yes. "Ok" is left out: it does not say that anything was done. */
export const saysYes = anyOf(
  [
    'yes',
    'yeah',
    'yep',
    'yup',
    'did',
    'done',
    'i will',
    'called',
    'texted',
    'messaged',
    'with me',
  ],
  [
    'হ্যাঁ',
    'হ্যা',
    'জি',
    'জ্বি',
    'আছে',
    'আছেন',
    '(?:করেছি|করছি|করলাম|করসি|পেরেছি|পারছি|পারব|পারবো|পারলাম)',
  ],
  [
    'ha',
    'haa',
    'hae',
    'hyan',
    'ji',
    'jee',
    'ache',
    'achen',
    '(?:korechi|korchi|korsi|korlam|perechi|parchi|parsi|parbo|parlam)',
  ],
);
export const isUnsure = anyOf(
  [
    'idk',
    'dunno',
    '(?:dont|do not) know',
    'not sure',
    'no idea',
    'nothing',
    'cant think',
    'skip',
    'none',
  ],
  ['জানি না', 'জানিনা', 'বুঝতে পার* না', 'বুঝি না', 'কিছু না', 'কিছুই না'],
  [
    'jani na',
    'janina',
    'bujhte par* na',
    'bujhi na',
    'kichu na',
    'kichui na',
    'kisu na',
  ],
);
export const saysBetter = (text: string): boolean =>
  BETTER(text) && !WORSE(text);
const BETTER = anyOf(
  [
    '(?:feel|feeling|im|i am|am|its|is|getting|bit|little|much) (?:a bit |a little |much |so much )?(?:better|calmer|lighter|okay now|ok now|fine now)',
    'calmed down',
    '(?:its|it is|panic is|has) (?:gone|passed|over)',
  ],
  [
    '(?:একটু |অনেক |এখন )(?:ভালো|ভাল|হালকা|শান্ত|কম)(?: লাগছে| লাগতেছে| আছি|)',
    '(?:ভালো|ভাল|হালকা|শান্ত) লাগছে',
    'কমেছে',
    'কমছে',
    'কমে গেছে',
  ],
  [
    '(?:ektu |onek |ekhon )(?:bhalo|halka|shanto|kom)(?: lagche| lagtese| achi|)',
    '(?:bhalo|halka|shanto) (?:lagche|lagtese|lagse)',
    'komeche',
    'komche',
    'komse',
    'kome geche',
    'kome gese',
  ],
);
const WORSE = anyOf(
  ['not', 'never', 'isnt', 'worse', 'dont', 'if', 'want to'],
  ['না', 'নাই', 'নেই', 'যদি'],
  ['na', 'nai', 'nei', 'jodi'],
);

export const wordCount = (text: string) =>
  toWords(text).split(/[ |]+/).filter(Boolean).length;
const short =
  (max: number, matches: (text: string) => boolean) => (text: string) =>
    wordCount(text) <= max && matches(text);

export const saysThanks = short(
  6,
  anyOf(
    [
      'thanks',
      'thank you',
      'thank u',
      'thx',
      'ty',
      'bye',
      'goodnight',
      'good night',
    ],
    ['ধন্যবাদ', 'থ্যাংকস', 'থ্যাংক ইউ', 'বিদায়', 'শুভ রাত্রি'],
    ['dhonnobad', 'donnobad', 'dhonnobaad', 'bidai', 'shubho ratri'],
  ),
);
const LETS = '\\| (?:ok |okay |please |pls |lets |can we |no )?';
export const saysStop = short(
  6,
  anyOf(
    [
      `${LETS}(?:stop|quit|enough|not now|leave it|cancel|(?:i will |ill |i want to )?rest)(?: it| this| here| now| please| for now| for today){0,3}(?= \\|| $)`,
    ],
    [
      '\\| (?:আর না|থাক|বিশ্রাম নেব|বিশ্রাম নিব|থামেন|থামুন|থামো|থামি|বাদ দেন|বাদ দাও|বাদ দিন|বন্ধ (?:করেন|করুন|করো)|এখন (?:না|থাক)|পরে (?:করব|করবো))(?: এখন| প্লিজ| ভাই)?(?= \\|| $)',
    ],
    [
      '\\| (?:ar na|thak|bishram nebo|bishram nibo|thamen|thamun|thamo|thami|bad den|bad dao|bad din|bondho (?:koren|korun|koro)|ekhon (?:na|thak)|pore korbo)(?: ekhon| please| bhai)?(?= \\|| $)',
    ],
  ),
);

// ---------------------------------------------------------------- Numbers

const NUMBER_WORDS = [
  'zero|শূন্য|shunno|shunyo',
  'one|এক|ek',
  'two|দুই|dui',
  'three|তিন|tin',
  'four|চার|char',
  'five|পাঁচ|পাচ|pach|panch',
  'six|ছয়|choy|chhoy|soy',
  'seven|সাত|shat|sat|saat',
  'eight|আট|aat|at',
  'nine|নয়|noy|noi',
  'ten|দশ|dosh|dos',
].map((words) => new Set(words.normalize('NFC').split('|')));

const TOP = '10 ?[-–]? ?(?:er|r|এর|এ|e)? ?(?:moddhe|modde|majhe|মধ্যে|মাঝে|এ|e)';
/** "10-er moddhe 8", "১০ এর মধ্যে ৮". */
const OUT_OF_TEN_FIRST = new RegExp(`${TOP} (\\d+(?:\\.\\d+)?)`);
/** "8/10", "8 out of 10". */
const OUT_OF_TEN_LAST = /(\d+(?:\.\d+)?) ?(?:\/|out of|of) ?10(?!\d)/;
const PLAIN =
  /(?:^|[^\d.:/])(\d+(?:\.\d+)?)(?![\d:%/]| ?(?:h|hr|hrs|hours?|min|mins|minutes?|sec|seconds?|days?|weeks?|months?|years?|times|am|pm|ghonta|din|bar|bochor|mash|ঘণ্টা|ঘন্টা|মিনিট|দিন|বার|বছর|মাস)(?![\p{L}\p{M}]))/gu;

/**
 * The 0-10 number in an answer. With `outOfTen`, only a number that is clearly
 * on that scale counts, for messages that were not answering the question.
 */
export function parseRating(text: string, outOfTen = false): number | null {
  const plain = text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
  const onScale = OUT_OF_TEN_LAST.exec(plain) ?? OUT_OF_TEN_FIRST.exec(plain);
  const valid = (n: number) => (n >= 0 && n <= 10 ? Math.round(n) : null);
  if (onScale) return valid(Number(onScale[1]));
  if (outOfTen) return null;
  for (const match of plain.matchAll(PLAIN)) {
    const n = valid(Number(match[1]));
    if (n !== null) return n;
  }
  const words = plain.split(/[^\p{L}\p{M}]+/u).filter(Boolean);
  if (words.length > 4) return null;
  const n = NUMBER_WORDS.findIndex((set) => words.some((w) => set.has(w)));
  return n < 0 ? null : n;
}
