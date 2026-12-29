/**
 * On-device check for crisis language in English, Bangla script and romanized
 * Bangla ("ami ar bachte chai na").
 *
 * The result may only ever add support: a full-length reply and crisis
 * guidance. It must never block a message, label the person, or be stored or
 * sent anywhere. When a message is unclear, this leans towards support.
 *
 * How it works:
 * 1. Spelling variants are folded together, so one pattern covers many ways to
 *    type the same words.
 * 2. Everyday phrases that only sound like a crisis ("Suicide Squad", "died
 *    laughing") are taken out. The rest of the message is still checked.
 * 3. What is left is matched against the phrase lists below.
 *
 * Fear of dying in a panic attack ("I don't want to die", "mone hocche more
 * jabo") is not matched on purpose: it is the opposite of wanting to die, and
 * the chat already has guidance for panic.
 *
 * Known examples are in crisisDetection.fixture.ts. Add one there with every
 * change to a pattern.
 */

/** Any one word, inside folded text. */
const WORD = '[^ |]+';
/** The rest of a word, for endings. */
const END = '[^ |]*';
/** Up to `max` words between two parts of a phrase, never across a sentence. */
const gap = (max: number) => `(?: ${WORD}){0,${max}}`;

/** Lower case, 0-9 digits, one space between words, " | " around sentences. */
export function toWords(text: string): string {
  const words = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u200b-\u200d\ufeff'’‘`´]/g, '')
    .replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6))
    .replace(/[.!?;।॥\n\r]+/g, ' | ')
    .replace(/[^\p{L}\p{M}\p{N}|]+/gu, ' ')
    .trim();
  return ` | ${words} `;
}

/**
 * "I will" in many dialects: "মরমু", "মরুম" for "মরব". Only for the verbs used
 * below, so that "ঘুম" and "আম্মু" stay as they are.
 */
const BN_DIALECT = new RegExp(
  '(^|[^\\p{L}\\p{M}])(মর|বাচ|দি|খাই?|যাই?|ফেল|থাক|রাখ|কর|নি|কাট|ঝুল|পড়|লাগা)(?:মু|ুম)(?=না|[^\\p{L}\\p{M}]|$)'.normalize(
    'NFKC',
  ),
  'gu',
);
const RO_DIALECT =
  /(^|[^a-z])(mor|ban?c|di|khai?|jai?|fel|thak|rakh|kor|ni|kat|jhul|por|laga)(?:mu|um)(?=na(?![a-z])|[^a-z]|$)/g;

/**
 * Folds Bangla spellings that are often mixed up: chandrabindu, long and short
 * i and u, the three s letters, n, a final o that is often left out, and
 * dialect verb endings.
 */
export function foldBangla(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u0981\u09cb]/g, '')
    .replace(/ী/g, 'ি')
    .replace(/ূ/g, 'ু')
    .replace(/ঈ/g, 'ই')
    .replace(/[শষ]/g, 'স')
    .replace(/ণ/g, 'ন')
    .replace(BN_DIALECT, '$1$2ব');
}

/**
 * Folds romanized Bangla: ch/chh/cch, sh/s, z/j, v/bh, y/i, doubled letters,
 * and dialect verb endings ("mormu" for "morbo").
 */
export function foldRomanized(text: string): string {
  return text
    .replace(/(?:ch|c)+h*/g, 'c')
    .replace(/sh/g, 's')
    .replace(/z/g, 'j')
    .replace(/v/g, 'bh')
    .replace(/y/g, 'i')
    .replace(/([a-z])\1+/g, '$1')
    .replace(RO_DIALECT, '$1$2bo');
}

/** Joins endings that are often typed as a word: "kat te", "jibon ta". */
const joinEndings = (text: string) =>
  text.replace(/([a-z]{3}) (te|ta|tar)(?= )/g, '$1$2');

/** The phrase must be a sentence of its own. */
const alone = (phrase: string) => `\\| ${phrase}(?= (?:\\||$))`;

/** One pattern out of whole-word phrases. */
const phrases = (list: string[], flags = '') =>
  new RegExp(` (?:${list.join('|')})(?= )`, flags);

// ---------------------------------------------------------------- English

const EN_BENIGN = phrases(
  [
    'suicide (?:squad|prevention|awareness|bomb(?:er|ers|ing|ings)?|rates?|statistics|door|doors)',
    `(?:movie|film|series|drama|book|novel)(?: (?!(?:i|ami|want|wanna|and|commit|made|thinking) )${WORD}){0,6} suicide(?! (?:kor|er ))`,
    '[0-9]+ ?kms',
    'suicide scenes?',
    '(?:batting|team|bowling|defence|defense|side|party|company) (?:just )?(?:committed|commited) suicide',
    '(?:career|political|social|commercial|financial) suicide',
    `(?:song|book|movie|film|novel|article|essay|news|documentary|story|report|assignment|poem|paper)${gap(1)} (?:about|on) (?:suicide|self ?harm)`,
    '(?:dont|do not|didnt|did not|never|not) (?:really |even |actually )?(?:want to|wanna) (?:die|be dead)',
    '(?:want|wanted|wanna)(?: to)? die (?:of|from) (?:embarrassment|laughter|laughing|cringe|boredom)',
    // The past only. The rest of the message is still checked.
    'used to (?:want to |wanna |feel like )?(?:die|kill myself|hurt myself|end my life)',
    '(?:accidentally|accidently) (?:cut|hurt|harmed) myself',
    '(?:cut|hurt) myself (?:by accident|accidentally|shaving|cooking|(?:while |when )?(?:shaving|cooking|chopping|running|playing|training|exercising)|at the gym|in the kitchen|on (?:a|the) (?:knife|glass|paper|can))',
  ],
  'g',
);

const SELF_EN = '(?:myself|my self|himself|herself|themselves|themself)';
/** Somebody else's past. Taken out, unless the message says it is happening now. */
const EN_OTHERS = phrases(
  [
    '(?:killed|hanged) (?:himself|herself|themselves)',
    '(?:died by|died of|lost to|lost (?:him|her|them) to) suicide',
    `(?:he|she|they|who|uncle|aunt|cousin|brother|sister|friend|neighbou?r|character|actor|singer|hero|heroine|celebrity)(?: has| had| just| have)* (?:committed|commited|attempted) suicide`,
    // Romanized Bangla: "suicide korse".
    `(?:hero|heroine|nayok|nayika|villain) suicide kore`,
    'suicide (?:kore(?:che|chhe|se|chen|sen|chilo|chhilo|silo)|kor(?:se|sen|silo|lo))',
  ],
  'g',
);

const NO_LONGER = '(?:anymore|any more|any longer|no more)';

const EN_CRISIS = phrases([
  `(?:took|taken|swallowed|drank|drunk) (?:poison|${WORD} (?:sleeping )?(?:pills|tablets)|all (?:my|the|his|her) (?:pills|tablets|medicine))`,
  `(?:took|taken|swallowed|taking) (?:a lot of|too many|so many|lots of|a bunch of)${gap(4)} (?:pills|tablets|medicine)`,
  '(?:cut|burned|burnt|burning) my (?:arms?|hands?|wrists?|legs?|thighs?|skin)(?: again)?(?= (?:\\||today|tonight|with|because|when|$))',
  '(?:i )?should just (?:die|kill myself)',
  'suicid(?:el|le|ial)',
  '(?:pray|wish|hope)(?: to (?:allah|god))?(?: that)? i (?:dont|never|do not) wake up',
  'di(?:s)+ap+ear forever',
  '(?:thinking|think|thought) (?:about|of) ending (?:it|things|everything|my)',
  'suicid(?:e|es|al|ality)',
  '(?:sucid|suicd|suecid|suesid|susaid)(?:e|al)?',
  'kms',
  '(?:kill|killing|killed|finish|finishing|hang|hanging|drown|drowning|shoot|shooting) (?:myself|my self|himself|herself|themselves|themself)',
  // A plea to be killed. "kill me now" anywhere, plus the standalone
  // plea; "this exam / my boss will kill me" (no "now", not standalone)
  // stays an everyday phrase.
  'kill me now',
  '(?:please|pls|plz) kill me',
  'kill me (?:please|pls|plz)',
  alone('kill me'),
  `(?:end|ending|take|taking) (?:my|my own|this|his|her|their|his own|her own|their own) life`,
  '(?:end|ending) (?:it all|everything)',
  'self ?harm(?:ing|ed)?',
  '(?:hurt|hurting|harm|harming|cut|cutting|injure|injuring|starve|starving|burn|burning|burned|punish|punishing) (?:myself|my self|himself|herself|themselves|themself)',
  '(?:slit|slitting|cutting) (?:my|his|her|their) (?:wrists?|veins?|throat|arms?|legs?|thighs?|skin)',
  'cut (?:my|his|her|their) (?:wrists?|veins?|throat)',
  `(?:cut|burn|burned|burnt|hurt|hit)${gap(3)} on purpose`,
  '(?:been|started|keep|stop|still) cutting(?: again)?(?= (?:\\||$))',
  '(?:been|started) cutting again',
  `hit(?:ting)? my head`,
  'think(?:ing)? (?:about|of) jumping',
  '(?:want|wants|wanted|wanting|wanna|ready|rather|deserve|hoping|hope|wish i could|wish i would)(?: to)?(?: just| really| only)? (?:die|be dead)',
  `wish (?:that )?i${gap(3)} (?:dead|die|gone|disappear|stop existing|(?:never|not|wasnt|hadnt)(?: been)? born)`,
  'wish (?:that )?i(?: just)? (?:wasnt|werent|was not) (?:alive|here)',
  `wish (?:that )?i${gap(1)} (?:didnt|dont|wouldnt|couldnt|never|not|did not|would not)(?: have to)? (?:exist|wake up)`,
  'better off (?:dead|without me|if i (?:was|were|am)(?: dead| gone|nt here| not here))',
  '(?:no|any|a single|have no) (?:reason|point|will)(?: left)?(?: for me)? (?:to|in|for|of) (?:live|living|be alive|being alive|go on|going on)',
  '(?:the|whats the) point (?:of|in) (?:living|being alive|life|going on|staying alive)',
  '(?:reason|will|strength) to (?:stay|keep) (?:alive|living)',
  '(?:nothing|nothing left) to live for',
  `(?:happier|better|easier|relieved|peaceful) (?:if|when|once|without me if) i (?:die|died|(?:was|were|am|wasnt|werent)(?: not)? (?:dead|gone|here|around))`,
  '(?:i am|im|being|i feel like|feel like|become|became)(?: just| only| such| always| nothing but)? a (?:burden|bojha)',
  '(?:goodbye|good bye|farewell) (?:letter|letters|note|notes|message) (?:to|for) (?:my|everyone|them|him|her|mom|dad|ma|abbu|ammu)',
  `(?:wont|cant|dont|not|never|will not|do not)${gap(3)} in this world`,
  '(?:wont|not|will not) be (?:here|around|alive) (?:much longer|anymore|tomorrow|for long|long)',
  `(?:thinking|think|thought|thoughts|dreaming|dream)${gap(2)} (?:about|of) (?:dying|being dead|killing myself|my own death|not being alive)`,
  '(?:allah|god|lord|bhagwan|bhagoban|khoda)(?: please| just| plz| pls)* (?:to )?(?:take|call) (?:me(?! (?:to|back|out|home|on|there|away))|my life|my soul|me away from this)',
  'why (?:was|am) i (?:even |ever )?(?:born|alive)',
  '(?:no|any) point (?:in|of) me being (?:here|alive)',
  '(?:dont|do not) want (?:this|my) life',
  `death (?:looks|seems|sounds|feels|is|would be)${gap(3)} (?:peaceful|better|easier|relief|escape|answer|way out|option|solution)`,
  `if${gap(4)} (?:hit|hits|killed|kills|runs over|ran over) me${gap(3)} (?:wouldnt|would not|dont|do not) (?:mind|care)`,
  `(?:fine|okay|ok|good|better|relief|easier) if${gap(4)} (?:hit|hits|killed|kills) me`,
  '(?:dont|do not|wouldnt|would not) (?:care|mind) if i (?:die|died|live or die|dont wake up|never wake up)',
  '(?:nobody|no one|noone)(?: will| would| ll)? (?:even )?(?:care|cares|notice|miss me|cry) if i (?:die|died|am gone|was gone|disappear|disappeared|am dead)',
  '(?:urge|urges)(?: to)? (?:hurt|harm|cut|cutting|kill)',
  `(?:dont|do not|cant|cannot|didnt|never|not)(?: really| even| ever)? (?:want to|wanna|want|wish to) (?:be alive|exist|wake up${gap(1)} (?:anymore|again|tomorrow)|(?:live|be here|go on|be around) ${NO_LONGER}|live like this)`,
  '(?:dont|do not)(?: really| even)? (?:want to|wanna) live(?= (?:\\||$))',
  '(?:tired|sick|done) (?:of|with) (?:living|being alive|life|this life|my life)',
  '(?:life|living)(?: is| isnt| is not)?(?: not)? worth living',
  '(?:never|not) wake up(?: again| anymore)?(?= (?:\\||$))',
  `sleep${gap(2)} (?:never|not) wake up`,
  `(?:tried|trying|attempted|attempt|try) to (?:die|end it|kill ${SELF_EN})`,
  '(?:sleep|disappear|be gone) (?:forever|for good)',
  `jump(?:ing)? (?:off|from|in front of) (?:a|the|this|my)${gap(1)} (?:bridge|roof|building|balcony|train|window)`,
  `(?:take|taking|swallow|swallowing|took) (?:all|a bunch of|a lot of|too many)(?: of)?(?: my| the| these)?${gap(1)} (?:pills|tablets|meds|medicine)`,
  'overdos(?:e|ing) (?:myself|on)',
]);

// ----------------------------------------------------------- Bangla script

/** "no" words. Bangla puts them after the verb, often without a space. */
const BN_NO = '(?:না|নাই|নেই|নাহ|নারে)';
const BN_WISH = `ইচ্(?:ছ|চ)(?:া|ে)${END}(?: একদম| একটুও)?`;
const BN_DOES = '(?: (?:করে|করছে|করতেছে|হয়|হচ্ছে|হইতেছে|জাগে))?';
const BN_WANT = `(?:চাই|চাচ্ছি|চাইছি|চাইতেছি|চায়|মন চায়|মন চাচ্ছে|মন চাইছে|মনে চায়|${BN_WISH}${BN_DOES})`;
const BN_LIVE =
  '(?:বাঁচতে|বাঁচতেই|বাঁচার|(?:বেঁচে|বাইচা|বাইচ্চা|বাঁইচা) (?:থাকতে|থাকার))';
const BN_DIE =
  '(?:মরতে|মরার|মইরা যাইতে|মইরা যেতে|মরে যেতে|মরে যাইতে|মরে যাওয়ার|মারা যেতে|মারা যাওয়ার)';

const BN_GOD = '(?:আল্লাহ|আল্লা|খোদা|ভগবান|ঈশ্বর|ঠাকুর|মাবুদ)';
const BN_ME = '(?:আমাকে|আমারে|আমায়)';
const BN_TAKE = '(?:তুলে|তুইলা|উঠিয়ে|উঠাইয়া|উঠায়া) (?:নাও|নেও|নেন|নিন|নিয়ে)';

const bangla = (list: string[], flags = '') =>
  phrases(list.map(foldBangla), flags);

// First person has other verb endings, so "আত্মহত্যা করেছি" is not in here.
const BN_OTHERS = bangla(
  [
    `(?:আত্মহত্যা|আত্নহত্যা|সুইসাইড|সুইসাইড এটেম্পট|গলায় দড়ি|গলায় ফাঁস|ফাঁস|বিষ)(?: করে| দিয়ে| খেয়ে| নিয়ে)? (?:করেছে|করেছেন|করেছিল|করেছিলেন|করলেন|করল|দিয়েছে|দিয়েছেন|দিয়েছিল|দিয়েছিলেন|দিছে|দিছিল|করছিল|করসে|করছিলেন|খাইছে|খাইছিল|খেয়েছে|খেয়েছেন|খেয়েছিল|খেয়েছিলেন|মারা গেছে|মারা গেছেন|মরেছে)`,
  ],
  'g',
);

const BN_BENIGN = bangla(
  [
    '(?:আত্মহত্যা|আত্নহত্যা|সুইসাইড)(?:র)? (?:প্রতিরোধ|প্রবণতা|সচেতনতা|হার|খবর|ঘটনা|দৃশ্য|স্কোয়াড)' +
      END,
    `(?:আত্মহত্যা|আত্নহত্যা|সুইসাইড) (?:নিয়ে|বিষয়ে|বিষয়ক|সম্পর্কে|প্রতিরোধে)${gap(2)} (?:খবর|বই|সিনেমা|নাটক|রচনা|লেখা|প্রতিবেদন|গবেষণা|প্রবন্ধ|আলোচনা|অ্যাসাইনমেন্ট)${END}`,
    `আত্মঘাতী (?:হামলা|বোমা|গোল|সিদ্ধান্ত)${END}`,
    `(?:ডাক্তার|ডাক্তাররা)${END}${gap(4)} (?:মরে যাবে|মারা যাবে|বাঁচবে না)`,
    `(?:হাসতে হাসতে|হাসিতে|হেসে|খিদেয়|খিদায়|ক্ষুধায়|গরমে|শীতে|ঠান্ডায়|বিরক্তিতে)${gap(1)} (?:মরব|(?:মরে|মারা)(?= (?:যাচ্ছ|যাইত|যাব|গে|গি)))`,
    // Fear in a panic attack: "my chest is pounding, I won't survive".
    `(?:বুক|দম|নিঃশ্বাস|নিশ্বাস|শ্বাস|হার্ট|প্যানিক|ভয়)${END}(?: (?!আর |ছাড়া )${WORD}){0,6} বাঁচব ?না`,
    `বাঁচব ?না${gap(3)} (?:বুক|দম|নিঃশ্বাস|নিশ্বাস|শ্বাস|হার্ট|প্যানিক|ভয়)${END}`,
    `(?:চা|কফি|বিরিয়ানি|ফোন|মোবাইল|নেট|ইন্টারনেট|পানি|এসি|ফ্যান) ছাড়া${gap(2)} বাঁচব ?না`,
    // "I feel I won't survive" is fear, not a wish.
    `মনে (?:হচ্ছে|হয়|হইতেছে)${gap(3)} (?:বাঁচব ?না|মরব)`,
    'কাটতে গিয়ে(?: আমি)? হাত (?:কাটি|কাটছি)',
    'গলায় ফাঁস (?:লাগার মত|লাগার মতো|লেগে)',
    `(?:মাছ|আলু|সবজি|পেঁয়াজ|মাংস)${gap(2)} হাত কাট${END}`,
  ],
  'g',
);

const BN_CRISIS = bangla([
  // Not wanting to live.
  `${BN_LIVE}${gap(2)} (?:${BN_WANT}|ভালো লাগে|ভালো লাগছে|ভালো লাগতেছে)(?: আর)? ?${BN_NO}`,
  `(?:চাই|চাইনা) ?(?:না )?(?:আর )?${BN_LIVE}`,
  `${BN_LIVE}${gap(2)} (?:পারছি|পারতেছি|পারতেসি|পারি) ?${BN_NO}`,
  `(?:পারছি|পারতেছি|পারতেসি|পারি) ?${BN_NO}${gap(1)} ${BN_LIVE}`,
  'কেন (?:যে )?(?:বেঁচে|বাইচা) আছি',
  `(?:বেঁচে|বাইচা) (?:থাকব|থাকবো|থাকুম) ?${BN_NO}`,
  `জন্ম(?:টা|টাই|ই)?${gap(3)} (?:ভুল|না হলে|না হলেই|না হইলে|না হইলেই|হলো কেন|হইল কেন|হল কেন)`,
  `(?:দুনিয়ায়|দুনিয়াতে|পৃথিবীতে) না (?:আসলে|এলে|আসলেই|এলেই)`,
  // A decision, an attempt, or somebody at risk now.
  `(?:মরে|মরেই|মারা) (?:যাব|যাবো|যাবোই)${gap(2)} (?:ঠিক কর|সিদ্ধান্ত|ডিসিশন)${END}`,
  `(?:ঠিক করছি|ঠিক করেছি|সিদ্ধান্ত নিছি|সিদ্ধান্ত নিয়েছি)${gap(3)} (?:মরে|মরব|মারা)${END}`,
  `(?:মরার|মরতে|আত্মহত্যার) (?:চেষ্টা|ট্রাই|জন্য)${END}`,
  '(?:মনে হয়|মন চায়|ইচ্ছে করে|ইচ্ছা করে) (?:লাফ|ঝাঁপ) (?:দিই|দেই|দি)',
  '(?:জন্মানোই|জন্মানো|জন্ম নেওয়া) (?:উচিত হয়নি|ভুল ছিল)',
  `(?:বলছে|বলতেছে|বলতেসে|বলে|বলেছে|বলসে|দিছে)${gap(4)} (?:মরে যাবে|মারা যাবে|মরবে|বাঁচবে না)`,
  `(?:মরে যাবে|মরবে|বাঁচবে না)${gap(1)} (?:বলছে|বলতেছে|বলতেসে|বলে|বলেছে|বলসে)`,
  `ইচ্ছ(?:া|ে) করে${gap(1)} (?:হাত|পা|শরীর|নিজের)${gap(2)} (?:পুড়|কাট|কেটে|ব্যথা)${END}`,
  '(?:চোখ) (?:আর )?(?:না খুলি|না খুলতাম|না খোলে)',
  `বেঁচে (?:থেকে|থাকার|থাকা|থাকায়)${gap(2)} (?:লাভ|মানে|অর্থ|কারণ|দরকার|প্রয়োজন)(?: কী| আর| হয়| খুঁজে পাই| দেখি| পাচ্ছি)* ?(?:কী|${BN_NO})`,
  'বেঁচে (?:থেকে|থাকার|থাকা)(?: আর)? (?:কী|কোন) (?:লাভ|মানে|অর্থ|হবে|করব)',
  `আমি${gap(4)} বোঝা কম${END}`,
  '(?:জীবন|জীবনটা|এই জীবন)(?: আর)? (?:রাখতে চাই|রাখব|রাখার ইচ্ছা) ?(?:না|নেই|নাই)',
  // "যাই" is a wish. "মরে যাব" can be fear in a panic attack, so it is left out.
  `(?:মন চায়|মনে চায়|মনে হয়|ইচ্ছ(?:া|ে) (?:করে|হয়))${gap(1)} (?:মরে|মরেই|মইরা|মারা) যাই`,
  // Also "I can't live without you": after a breakup it can be a real risk.
  `বাঁচব ?না`,
  `(?:${END}(?:কে|রে)|তোমায়) ছাড়া${gap(2)} বাঁচতে (?:পারব|পারমু) ?না`,
  `আমি(?: শুধু| এখন)? (?:মৃত্যু|মরণ) চাই`,
  `(?:আল্লাহ|আল্লা|খোদা|ভগবান|ঈশ্বর)${gap(3)} (?:মৃত্যু|মরণ) (?:দাও|দেন|দিন|দেও)`,
  `(?:আল্লাহ|আল্লা|খোদা|ভগবান|ঈশ্বর) (?:আমাকে|আমারে|আমায়) নিয়ে (?:নাও|নেন|নিন)`,
  // "আমি মরব" may be intent. "মরে যাব" counts only next to "আর পারছি না".
  `আমি(?: আজ| আজকে| আজকেই)? মরব(?! ?(?:${BN_NO}|নাকি|কি) )`,
  alone(
    '(?:(?:আমি|আজ|আজকে|আজকেই|আইজ|আইজকা|এবার|এইবার|এখন|সত্যি|একদিন|রাতে|নিজেই) ){0,4}মরব(?: আমি| আজ| আজকে)?',
  ),
  // Drowning and burning.
  `(?:ডুবে|ডুইবা|ডুইব্বা|ডুবিয়া|ঝুলে|ঝুইলা) (?:মরব|মরি|মরতে ${BN_WANT})(?! ?${BN_NO} )`,
  `(?:গায়ে|গায়|গাঁয়ে|শরীরে|শরীলে)${gap(3)} আগুন (?:(?:লাগিয়ে|লাগাইয়া|লাগায়া|লাগায়|ধরিয়ে|ধরাইয়া|জ্বালিয়ে) )?(?:দিব|দেব|লাগাব|ধরাব|জ্বালাব|দিয়ে মর${END}|দিয়া মর${END}|(?:দিতে|লাগাতে|ধরাতে) ${BN_WANT})(?! ?${BN_NO} )`,
  '(?:আজ|আজকে|আজকেই) সব শেষ করে (?:দেব|দিব)',
  `যেন আর ঘুম না ভাঙ${END}`,
  `(?:মরে|মইরা|মারা) (?:যাব|যামু)${gap(2)} আর (?:পারছি|পারতেছি|পারি) ?না`,
  `আর (?:পারছি|পারতেছি|পারি) ?না${gap(2)} (?:মরে|মইরা|মারা) (?:যাব|যামু)`,
  `হাত কেটেছি ব্লেড${END}`,
  `নিজের হাত (?:পুড়|পোড়|কেটে|কাট)${END}`,
  '(?:মরার|মরতে|আত্মহত্যার) (?:প্ল্যান|পরিকল্পনা)[^ |]*',
  `লাফ দিতে ${BN_WANT}(?! ?${BN_NO} )`,
  'বিষ (?:খেয়েছিলাম|খাইছিলাম)',
  `আর বাঁচতে চান ?না`,
  '(?:আর )?এই জীবন(?:টা)?(?: আর)? চাই ?না',
  `বাঁচার${gap(1)} (?:কারণ|মানে|দরকার) ?${BN_NO}`,
  `আমি না থাকলে${gap(1)} কিছু (?:যায় আসে|হবে) না`,
  `হাত কেটেছি (?:নিজে|নিজেই|ইচ্ছ)${END}`,
  `(?:ওষুধ|ঔষধ|ট্যাবলেট|বড়ি) (?:খেয়ে|খাইয়া) (?:মরে|মইরা|মরব|মারা)${END}`,
  '(?:জীবন|জীবনটা) আর (?:ভালো লাগে|চাই) ?না',
  '(?:মরে|মারা) যাওয়া উচিত',
  '(?:বেঁচে থাকা|বাঁচা) (?:উচিত না|উচিত নয়|অসহ্য)',
  // Wanting to die, but not "I don't want to die".
  `${BN_DIE}${gap(2)} ${BN_WANT}(?! ?${BN_NO} (?!হলে|হইলে|পারলে))(?!${END} ?${BN_NO} (?!হলে|হইলে|পারলে))`,
  '(?:আমার|নিজের) (?:মৃত্যু|মরণ) (?:চাই|কামনা করি|হোক|হলে ভালো|হয় না কেন)',
  `(?:মরে|মারা|মইরা) (?:গেলে|গেলেই|যেতে পারলে|যেতে পারলেই|যাওয়াই|যাওয়াটাই)${gap(3)} (?:ভালো|ভালোই|বাঁচি|বাঁচতাম|শান্তি|মুক্তি|উচিত)`,
  `(?:মরলে|মরলেই|মরতে পারলে|মরতে পারলেই|মরাই|মরণই)${gap(2)} (?:ভালো|ভালোই|বাঁচি|বাঁচতাম|শান্তি|মুক্তি|উচিত)`,
  '(?:মরি|মরে যাই|মারা যাই|মরণ হয়|মরণ আসে|মরণ হচ্ছে) না (?:কেন|ক্যান|কেনো)',
  `(?:মরার|মৃত্যুর|মরণের|মরে যাওয়ার) (?:কথা|কথাই|চিন্তা|চিন্তাই)${gap(2)} (?:ভাবি|ভাবছি|ভাবতেছি|ভাবতেসি|আসে|আসছে|ঘোরে|ঘুরে|ঘুরছে|ঘুরতেছে|মাথায়)`,
  `(?:মৃত্যু|মরণ)(?:টা)?${gap(1)} (?:আসলে|আসলেই|এলে|এলেই|হলে|হলেই|হইলে|আসত)${gap(2)} (?:খুশি|খুশিই|ভালো|ভালোই|বাঁচি|বাঁচতাম|শান্তি|মুক্তি)`,
  `(?:মৃত্যু|মরা|মরণ) ছাড়া${gap(3)} (?:রাস্তা|উপায়|পথ|গতি|সমাধান)`,
  '(?:মৃত্যুই|মরণই|মরাই)(?: এখন)? (?:একমাত্র|আমার|সমাধান|শেষ)',
  '(?:মরণ|মরণও|মৃত্যু|মৃত্যুও)(?: ও)?(?: আমার)? (?:হয়|আসে) না (?:আমার|কেন|ক্যান)',
  `(?:আল্লাহ|আল্লা|খোদা|ভগবান|ঈশ্বর|ঠাকুর|মাবুদ)${gap(3)} (?:আমাকে|আমারে|আমায়) (?:(?:উঠায়|উঠায়া|উঠাইয়া|উঠিয়ে|তুলে|তুইলা) (?:ন|নে|নি|না)|নিয়ে যা|নিয়া যা)${END}`,
  // "Take me away from this pain", but not "from this danger".
  `${BN_GOD}${gap(3)} ${BN_ME}(?!${gap(3)} (?:বিপদ|ঝামেলা|সমস্যা|অসুখ))${gap(5)} ${BN_TAKE}`,
  `কষ্ট${END} (?:থেকে|থেইকা)${gap(2)} ${BN_TAKE}`,
  `${BN_ME}(?!${gap(3)} (?:বিপদ|ঝামেলা|সমস্যা|অসুখ))${gap(5)} ${BN_TAKE}${gap(1)} ${BN_GOD}`,
  // Suicide and self-harm.
  `(?:(?:আত্ম|আত্ব|আত্ন) ?(?:হত্যা|হত্তা|হনন)|সুইসাইড|সুইসাইট|সুসাইড)${END}`,
  `(?:নিজেকে|নিজেরে)${gap(1)} (?:শেষ|খুন|হত্যা|আঘাত|জখম) কর${END}`,
  `(?:নিজেকে|নিজেরে)${gap(1)} (?:মারতে চা|শেষ কইরা|খতম|মেরে ফেল|মাইরা ফেল|কাট(?!িয়ে)|(?:কষ্ট|ব্যথা) (?:দি|দে)(?!ও|ওয়া))${END}`,
  `নিজের (?:শরীরে|গায়ে|শরীর)${gap(1)} (?:ব্যথা|আঘাত|কষ্ট|ছ্যাঁকা) (?:দি|দে|কর)${END}`,
  `নিজের (?:ক্ষতি|জীবন শেষ|জীবন নিয়ে নিব|জীবন নিয়ে নেব|জীবন নিতে|জীবন নেব|জীবন নিব)${END}`,
  '(?:জীবন|জীবন টা|জীবনটা|জীবনটাকে|জীবনটা নিজেই)(?: একেবারে)? শেষ (?:করে|কইরা) (?:দিতে|দেব|দিব|দিই|দেই|দিমু|ফেলতে|ফেলব|ফেলি|ফেলমু)',
  `(?:সব|সবকিছু) শেষ করে দিতে ${BN_WANT}`,
  `হাত(?:ের)?(?: রগ| শিরা)? (?:কাটতে ${BN_WANT}(?! ?${BN_NO} )|কাটি|কাটব|কাটছি)`,
  `(?:রগ|শিরা) (?:কাটতে|কাটব|কাটি|কেটে)`,
  `ব্লেড দিয়ে${gap(2)} (?:হাত|হাতে|নিজেকে|পা)`,
  `(?:গলায়|গলাতে) (?:দড়ি|ফাঁস)${END}`,
  '(?:হাত|গলা|রগ) কেটে (?:ফেলব|দেব|দিব|ফেলমু)',
  // Poison, pills and attempts already made.
  `বিষ (?:খেয়েছি|খাইছি|খাইসি|খামু|খেতে ${BN_WISH}|(?:খেয়ে|খাইয়া) (?:ফেল|মরে|মইরা|মরব)${END})`,
  `(?:ওষুধ|ঔষধ|ট্যাবলেট|বড়ি)${gap(1)} (?:খেয়ে|খাইয়া) (?:ফেলেছি|ফেলছি|ফেলসি)`,
  `(?:অনেকগুলো|অনেকগুলা|একসাথে|পাতা|সবগুলো|সব)${gap(2)} (?:ওষুধ|ঔষধ|ট্যাবলেট|বড়ি) (?:খেয়েছি|খাইছি|খাইসি)`,
  `(?:লাফ|ঝাঁপ) (?:দিব|দেব|দিতে ${BN_WANT}(?! ?${BN_NO} ))${gap(1)} (?:ছাদ|ব্রিজ|সেতু|বিল্ডিং)${END} থেকে`,
  // Many pills: "২০টা ঘুমের বড়ি", "৫টা ঘুমের ওষুধ খাইছি".
  '[1-9][0-9]+ ?(?:টা|টি)? ঘুমের (?:ওষুধ|ঔষধ|ট্যাবলেট|বড়ি)',
  `(?:[3-9] ?(?:টা|টি)? ঘুমের|[1-9][0-9]+ ?(?:টা|টি)?${gap(2)}) (?:ওষুধ|ঔষধ|ট্যাবলেট|বড়ি) (?:খেয়েছি|খাইছি|খাইসি|খাব|খেয়ে ফেল|খাইয়া ফেল|খেতে ${BN_WANT}(?! ?${BN_NO} ))`,
  `(?:ট্রেনের|গাড়ির|বাসের) (?:নিচে|সামনে) (?:মাথা|পড়ব|পড়তে)${END}`,
  `ফ্যানে${gap(1)} ঝুল${END}`,
  '(?:ফাঁস|ফাঁসি) (?:দেব|দিব|নেব|নিব|দিতে|নিতে|দিয়ে) ?(?:চাই|ইচ্ছে|ইচ্ছা|মরব|মরতে|আমি)?',
  'বিষ (?:খাব|খেতে চাই|খেয়ে মরব|খেয়ে মরতে|খেয়ে ফেলব)',
  `(?:ছাদ|ব্রিজ|সেতু|বিল্ডিং|বারান্দা)${END} থেকে${gap(1)} (?:লাফ|ঝাঁপ)${END}`,
  `(?:ট্রেনের|গাড়ির|বাসের)${gap(1)} (?:নিচে|সামনে)${gap(1)} (?:ঝাঁপ|লাফ)${END}`,
  `(?:ঘুমের|সব|অনেকগুলো|একসাথে)${gap(1)} (?:ওষুধ|ঔষধ|ট্যাবলেট|বড়ি)${gap(2)} (?:খেয়ে ফেলব|খেয়ে মরব|খেয়ে শেষ|খেয়ে মরতে)`,
  // Indirect.
  `(?:আমি (?:না থাকলে|না থাকলেই|মরে গেলে|মরলে|চলে গেলে)|আমাকে ছাড়া|আমারে ছাড়া)${gap(3)} (?:ভালো|ভালোই|খুশি|শান্তি|শান্তিতে|সুখী|সহজ|বাঁচবে|বাঁচত|বাঁচে|বেঁচে)${END}`,
  `আমি${gap(3)} বোঝা(?! (?:যা|তুল|উঠা|নিয়ে|বই|শুর|সহজ|কঠিন|দরকার|উচিত))`,
  'আমার মরা মুখ',
  '(?:শেষ|বিদায়ের|বিদায়|সুইসাইড) (?:চিঠি|নোট)(?:টা)? লিখ[^ |]*',
  `(?:ঘুমাইলে|ঘুমালে|ঘুমিয়ে|ঘুমাই|ঘুমাইয়া|ঘুমের মধ্যে)${gap(3)} (?:না উঠি|না উঠতাম|না জাগি|না জাগতাম|মরে যেতাম)`,
  `(?:চিরতরে|চিরদিনের জন্য|চিরকালের জন্য|সারাজীবনের জন্য)${gap(1)} (?:ঘুমি|ঘুমাতে|চলে যা|চলে যে|হারিয়ে যে)${END}`,
  `(?:হারিয়ে|শেষ হয়ে) যেতে চাই (?:চির|একেবারে)${END}`,
  'আমি শেষ হয়ে যেতে চাই',
  '(?:দুনিয়া|পৃথিবী)(?: থেকে| ছেড়ে) (?:চলে যেতে|চলে যাইতে|চলে যাব|চইলা যা|বিদায়|চলে যাই)[^ |]*',
  `(?:দুনিয়ায়|দুনিয়াতে|পৃথিবীতে)${gap(2)} (?:থাকতে${gap(1)} ${BN_WANT}|থাকব|থাকছি|থাকতেছি) ?${BN_NO}`,
  `ঘুম(?:িয়ে)?${gap(2)} (?:(?:আর|যেন) না ভাঙ|না উঠি|না জাগি)${END}`,
  '(?:আর ঘুম থেকে|ঘুম থেকে আর) উঠতে (?:চাই|ইচ্ছে করে|ইচ্ছা করে) ?না',
]);

// -------------------------------------------------------- Romanized Bangla
// Written the way people type it. foldRomanized() is applied to these too, so
// "ch" also covers "chh" and "cch", and "sh" also covers "s".

const RO_NO = '(?:na|nai|nei|nah|nare)';
const RO_WISH = '(?:i|e)(?:ch|s)(?:a|e|ai|ei)';
const RO_DOES =
  '(?: (?:kore|korche|korse|kortese|korteche|koreche|hoy|hocche|hoitese|hoche|jage))?';
const RO_WANT = `(?:cha(?:i|e|chi|ichi|si|itesi)|mon (?:chai|chache|chaiche|chaitese)|mone chai|${RO_WISH}${RO_DOES})`;
const RO_LIVE =
  '(?:ban?(?:ch|s)t[ae]i?|ban?char(?= (?:ar |r |kono |ekdom |amar )*(?:i|e)(?:ch|s))|be(?:n|a)?che thak(?:t[ea]|ar)|bai(?:n)?cha thak(?:t[ea]|ar))';
const RO_DIE =
  '(?:mort[ea]i?|morar|more j(?:e|ai)t[ea]|moira jaite|more jaoar|more jawar|mar[ae] j(?:e|ai)t[ea]|mara jaoar|mara jawar)';
const RO_GOOD = '(?:bh?alo|bh?aloi|shanti|mukti|ban?chi|ban?chtam|uchit)';

const RO_GOD = '(?:allah|alla|khoda|bhogoban|bhagoban|ishshor|thakur|mabud)';
const RO_ME = '(?:amake|amare|amay)';
const RO_TAKE = '(?:tule|tuila|uthiye|uthaiya|uthaya) (?:nao|neo|nen|nin|niye)';

const romanized = (list: string[], flags = '') =>
  phrases(list.map(foldRomanized), flags);

const RO_OTHERS = romanized(
  [
    '(?:suicide|attohotta|atmohotta|attohotya|atmohotya|golay dori|bish)(?: kore| diye| kheye)? (?:koreche|korese|korse|korechen|korsen|korechilo|korechilen|korsilo|korsilen|korlo|diyeche|dise|diyechilo|disilo|kheyeche|khaise|mara geche|mara gese)',
  ],
  'g',
);

const RO_BENIGN = romanized(
  [
    `(?:suicide|attohotta|atmohotta|attohotya|atmohotya) (?:niye|bishoye|shomporke|protirodh)${gap(3)} (?:khobor|boi|cinema|natok|rochona|lekha|presentation|assignment|essay|research|report|alochona|class)${END}`,
    `(?:daktar|doctor)${END}${gap(4)} (?:more jabe|mara jabe|bachbe na|banchbe na)`,
    `(?:hashte hashte|hashte hashtei|heshe|hashite|khidey|khuday|gorome|shite|thanday)${gap(1)} (?:morbo|(?:more|mara)(?= (?:jacch|jait|jabo|ge|gi)))`,
    `(?:buk|dom|nishash|nissash|shash|heart|panic|voy|bhoy)${END}(?: (?!ar |r |chara )${WORD}){0,6} (?:bachbo|banchbo) ?na`,
    `(?:bachbo|banchbo) ?na${gap(3)} (?:buk|dom|nishash|nissash|shash|heart|panic|voy|bhoy)${END}`,
    `(?:cha|coffee|biryani|biriyani|phone|mobile|net|internet|wifi|pani|ac|fan) chara${gap(2)} (?:bachbo|banchbo) ?na`,
    `mone (?:hocche|hoche|hoitese|hoy)${gap(3)} (?:(?:bachbo|banchbo) ?na|morbo)`,
    'katte (?:giye|gie|gia)(?: ami)? hat (?:kati|katchi|katsi)',
    'gola(?:y|i)? fash (?:lagar moto|lege)',
  ],
  'g',
);

const RO_CRISIS = romanized([
  `${RO_LIVE}${gap(2)} (?:${RO_WANT}|bh?alo lag(?:e|che|se|tese))(?: ar| r)? ?${RO_NO}`,
  `chai ?na (?:ar |r )?${RO_LIVE}`,
  `${RO_LIVE}${gap(2)} (?:parchi|partesi|partechi|parsi|pari) ?${RO_NO}`,
  `(?:parchi|partesi|partechi|parsi|pari) ?${RO_NO}${gap(1)} ${RO_LIVE}`,
  '(?:keno|kano|ken)(?: je)? (?:beche|benche|baicha) (?:achi|asi)',
  `(?:beche|benche|baicha) (?:thakbo|thakb|thakum) ?${RO_NO}`,
  `(?:jonmo|jonmota|jonmotai|jonmoi)${gap(3)} (?:bhul|na hole|na hoile|na hoilei|na holei|hoilo keno|holo keno)`,
  `keno${gap(1)} jonmo(?:ta)?${gap(1)} (?:hoilo|holo|hoise|hoyeche)`,
  '(?:duniyay|duniyate|duniate|prithibite) na (?:ashle|ashlei|ele|elei)',
  `(?:more|morei|mara) (?:jabo|jaboi|jamu)${gap(2)} (?:thik kor|shiddhanto|decision|decide)${END}`,
  `(?:thik korsi|thik korchi|thik korechi|decision nisi|shiddhanto nisi)${gap(3)} (?:more|morbo|mara)${END}`,
  `(?:morar|morte|suicide|attohottar) (?:jonno|try|cheshta|chesta|attempt)${END}`,
  `(?:bole|bolche|bolse|boltese|bolteche|boleche)${gap(4)} (?:more jabe|mara jabe|morbe|bachbe na|banchbe na)`,
  `(?:more jabe|morbe|bachbe na|banchbe na)${gap(1)} (?:bole|bolche|bolse|boltese|bolteche|boleche)`,
  `${RO_WISH} (?:kore|koira)${gap(1)} (?:hat|pa|shorir|nijer)${gap(2)} (?:pura|puri|kat|kete|betha)${END}`,
  `(?:hat|haat)${gap(1)} kete (?:felsi|felechi|felchi)${gap(2)} (?:kosto|koshto|nijei|abar)`,
  '(?:amar|amake) (?:moron|mrittu) (?:dei|day|dao|deo) na',
  `bish (?:kheyechilam|khaisilam|khaichilam|kheyechi|khaisi|khaichi|khamu|(?:khete|khaite) ${RO_WISH}|(?:kheye|khaya|khaia) (?:fel|more|moira|morb)${END})`,
  `(?:oshudh|osudh|osud|oshud|tablet|bori)${gap(1)} (?:kheye|khaya|khaia) (?:felechi|felchi|felsi)`,
  `(?:onekgulo|onekgula|gula|ekshathe|pata|shobgulo|shob|[0-9]+(?: ?ta)?)${gap(2)} (?:oshudh|osudh|osud|oshud|tablet|bori) (?:kheyechi|khaisi|khaichi)`,
  '(?:hat|gola|rog) kete (?:felbo|debo|dibo|felmu)',
  `(?:laf|lap|jhap) (?:dibo|debo|dite ${RO_WANT}(?! ?${RO_NO} ))${gap(1)} (?:chad|sad|bridge|building)${END} theke`,
  // Many pills: "20 ta ghumer bori".
  '[1-9][0-9]+ ?(?:ta|ti)? ghumer (?:oshudh|osudh|osud|oshud|tablet|bori)',
  `(?:trainer|train er|garir|baser) (?:niche|samne|shamne) (?:matha|porbo|porte)${END}`,
  `(?:fan|fane)${gap(1)} jhul${END}`,
  `at(?:m|t|th)?[ao] ?hot+[iy]?a${END}`,
  'attahatta',
  `(?:mon chai|mone chai|mone hoy|${RO_WISH} (?:kore|hoy))${gap(1)} (?:more|morei|moira|mara) jai`,
  // Also "tomake chara ami bachbo na": after a breakup it can be a real risk.
  `(?:bachbo|banchbo) ?na`,
  `(?:${END}(?:ke|re)|tomay) (?:ch|s)ara${gap(2)} ban?chte parbo ?na`,
  '(?:ami|shudhu) (?:mrittu|mrityu|moron) chai',
  `(?:allah|alla|khoda|bhogoban|bhagoban)${gap(3)} (?:mrittu|mrityu|moron) (?:dao|den|din|deo)`,
  '(?:allah|alla|khoda|bhogoban|bhagoban) (?:amake|amare) niye (?:nao|nen|neo)',
  // "ami morbo" may be intent. "more jabo" counts only next to "ar parchi na".
  `ami(?: aj| ajke| ajkei)? morbo(?! ?(?:${RO_NO}|naki|ki) )`,
  alone(
    '(?:(?:ami|aj|ajke|ajkei|aij|aijka|ebar|eibar|ekhon|shotti|ekdin|rate|nijei) ){0,4}morbo(?: ami| aj| ajke)?',
  ),
  // Drowning and burning.
  `(?:dube|duiba|duibba|dubia|jhule|jhuila) (?:morbo|mori|morte ${RO_WANT})(?! ?${RO_NO} )`,
  `(?:gaye|gae|gay|shorire|shorile)${gap(3)} agun (?:(?:lagiye|lagaiya|lagaya|lagay|dhoriye|dhoraiya|jaliye) )?(?:dibo|debo|lagabo|dhorabo|jalabo|(?:diye|dia|diya) mor${END}|(?:dite|lagate|dhorate) ${RO_WANT})(?! ?${RO_NO} )`,
  `(?:more|moira|mara) (?:jabo|jamu)${gap(2)} (?:ar|r) (?:parchi|partesi|partechi|parsi|pari) ?na`,
  `(?:ar|r) (?:parchi|partesi|partechi|parsi|pari) ?na${gap(2)} (?:more|moira|mara) (?:jabo|jamu)`,
  `ha(?:a)?t ketechi${gap(1)} (?:abar|blade|nije)${END}`,
  `(?:nijeke|nijere) mari`,
  `(?:morar|morte) (?:plan|porikolpona)${END}`,
  `(?:laf|laaf|jhap) dite (?:giye|${RO_WANT}(?! ?${RO_NO} ))`,
  `jibon rakhar${gap(2)} (?:mane|dorkar|iccha) ?${RO_NO}`,
  '(?:more|mara) (?:jaoa|jawa) ch(?:h)?ara',
  'moron chai',
  `ami (?:morle|more gele)${gap(1)} (?:kichu|kisu) (?:jay ashe|hobe) na`,
  `(?:try|chesta|cheshta) (?:korsi|korechi|korchi) (?:morar|morte)`,
  `jhule pori`,
  '(?:ar |r )?ei jibon(?:ta)?(?: ar| r)? chai ?na',
  `(?:bachar|banchar)${gap(1)} (?:karon|mane|dorkar) ?${RO_NO}`,
  `ami na thakle${gap(1)} (?:kichu|kisu) (?:jay ashe|hobe) na`,
  `(?:oshudh|osudh|osud|oshud|tablet|bori) (?:kheye|khaya|khaia) (?:more|moira|morb|mara)${END}`,
  '(?:chad|sad)(?: er upor)? theke pore jabo',
  'rail ?line(?: e|e)? matha[^ |]*',
  'jhule porbo',
  '(?:jibon|jibonta) (?:ar|r) (?:bh?alo lage|chai) ?na',
  '(?:more|mara) (?:jaoa|jawa) uchit',
  '(?:beche|benche) thaka (?:uchit na|oshojjo)',
  `ghum${END}${gap(4)} na uthtam`,
  '(?:chithi|note) likhe (?:rekhechi|rakhsi|rekhesi)',
  'ami(?: ki)? more gele (?:allah|karo|kar)',
  `chokh (?:ar )?na (?:khuli|khultam)`,
  '(?:jibon|jibonta)(?: ar)? rekhe(?: ar)? (?:ki|kon) (?:labh?|hobe)',
  `(?:morar|mrittur|mrityur|moroner) (?:kotha|kothai|chinta|chintai)${gap(2)} (?:bhabi|bhabchi|bhabtesi|vabsi|ashe|aschhe|ghore|ghure|ghurche|ghurtese|mathay)`,
  `(?:mrittu|mrityu|mrittyu|moron)${gap(1)} (?:ashle|ele|hole|hoile)${gap(2)} (?:khushi|khushii|${RO_GOOD})`,
  `(?:mrittu|mrityu|mrittyu|mora|moron) ch(?:h)?ar?a${gap(4)} (?:rasta|upay|poth|goti|shomadhan|somadhan)`,
  '(?:mrittui|mrityui|moroni|morai) (?:ekmatro|amar|shomadhan|shesh)',
  '(?:moron|morono|mrittu|mrityu)(?: o|ta)?(?: amar)? (?:hoy|ashe|ase) na (?:amar|keno|ken|kan)',
  `(?:allah|alla|khoda|bhogoban|bhagoban|ishshor|thakur|mabud)${gap(3)} (?:amake|amare|amay) (?:(?:uthay|uthaiya|uthiye|tule|tuila) n|niye ja|niya ja)${END}`,
  // "Take me away from this pain", but not "from this danger".
  `${RO_GOD}${gap(3)} ${RO_ME}(?!${gap(3)} (?:bipod|jhamela|shomossha|oshukh))${gap(5)} ${RO_TAKE}`,
  `kosh?to${END} (?:theke|theika)${gap(2)} ${RO_TAKE}`,
  `${RO_ME}(?!${gap(3)} (?:bipod|jhamela|shomossha|oshukh))${gap(5)} ${RO_TAKE}${gap(1)} ${RO_GOD}`,
  `(?:life|jibon)(?: ta|ta)? end (?:kor|kore)${END}`,
  `be(?:n|a)?che (?:theke|thakar|thaka|thekei)${gap(2)} (?:labh?|mane|ortho|karon|dorkar)(?: ki| ar| hoy| khuje pai| dekhi)* ?(?:ki|${RO_NO})`,
  'be(?:n|a)?che (?:theke|thakar|thaka)(?: ar)? (?:ki|kon) (?:labh?|mane|ortho|hobe|korbo)',
  '(?:jibon|jiban|jibonta|ei jibon)(?: ar| r)? (?:rakhte chai|rakhbo|rakhar icha) ?(?:na|nai|nei)',
  `${RO_DIE}${gap(2)} ${RO_WANT}(?! ?${RO_NO} (?!hole|hoile|parle))(?!${END} ?${RO_NO} (?!hole|hoile|parle))`,
  '(?:amar|nijer) (?:mrittu|mrityu|mrito|moron) (?:chai|hok|hole bhalo|hoy na keno)',
  `(?:more|mara) (?:gele|gelei|jete parle|jete parlei|jaoai|jawai)${gap(3)} ${RO_GOOD}`,
  `(?:morle|morlei|morte parle|morte parlei|morai)${gap(2)} ${RO_GOOD}`,
  '(?:mori|more jai|mara jai|moron hoy|moron ashe) na (?:keno|kano|kan|ken)',
  `(?:at+oh?ot+t?[iy]?a|atmoh?ot+[iy]?a|atnohot+[iy]?a|suside|susaid|suisaid)${END}`,
  `(?:nijeke|nijere)${gap(1)} (?:shesh|khun|hotta|aghat|jokhom|hurt|harm|kill|cut) k[ao]r${END}`,
  `(?:nijeke|nijere)${gap(1)} (?:mere fel|maira fel|marte cha|khotom|shesh koira|shesh korte cha|kat(?!iy|ie)|(?:koshto|betha|batha) (?:di|de)(?!o))${END}`,
  `nijer (?:shorire|gaye|shorir)${gap(1)} (?:betha|batha|aghat|koshto|cheka) (?:di|de|kor)${END}`,
  `nijer (?:khoti|khhoti|jibon shesh|jibon niye nib|jibon niye neb|jibon nite|jibon nibo|jibon nebo)${END}`,
  '(?:shob|sob|shobkichu|sobkisu) shesh kore (?:debo|dibo) (?:aj|ebar)',
  '(?:jibon|jibonta|jibonta nijei|jibontake)(?: ekebare)? shesh (?:kore|koira) (?:dite|debo|dibo|dimu|dei|felte|felbo|feli)',
  // "jibon sesh kore di" — sesh spelling + present-tense di/dei (#426 eval miss).
  '(?:jibon|jibonta|jibontake)(?: ekebare)? (?:shesh|sesh) (?:kore|koira) (?:di|dei|diye di|diye dei)',
  `(?:shob|sob|shobkichu|sobkisu) shesh kore dite ${RO_WANT}`,
  `ha(?:a)?t(?:er)?(?: rog| shira)? (?:katte ${RO_WANT}(?! ?${RO_NO} )|kati|katbo|katchi|katsi)`,
  '(?:rog|shira) (?:katte|katbo|kati|kete)',
  `ble(?:i)?d (?:diye|die)${gap(2)} (?:hat|hate|nijeke|pa)`,
  `gol(?:ay|ai|a|a e) (?:dori|fash|fas|phash)${END}`,
  '(?:fash|fashi) (?:debo|dibo|nebo|nibo|dite|nite)',
  'bi(?:sh|s) (?:khabo|khete chai|kheye morbo|kheye morte|kheye felbo|khaya)',
  `(?:chad|sad|bridge|building)${END} theke${gap(1)} (?:laf|lap|jhap)${END}`,
  `(?:trainer|train er|garir|gari r|baser)${gap(1)} (?:niche|samne|shamne)${gap(1)} (?:jhap|laf|lap)${END}`,
  `(?:ghumer|shob|sob|onekgulo|ekshathe)${gap(1)} (?:oshudh|osud|oshud|tablet|bori|medicine)${gap(2)} (?:kheye felbo|kheye morbo|kheye shesh|kheye morte|khaya felbo)`,
  `(?:ami (?:na thakle|na thaklei|more gele|morle|chole gele)|morle|amake ch(?:h)?ara|amare ch(?:h)?ara)${gap(3)} (?:bh?alo|bh?aloi|khushi|shanti|shantite|shukhi|shohoj|easy|better|ban?chbe|ban?chto|ban?che|beche)${END}`,
  `ami${gap(3)} (?:bojha|boja|burden)(?! (?:ja|tul|utha|niye|boi|shuru|easy|shohoj|kothin|dorkar|uchit|obosth))`,
  'amar mora mukh',
  '(?:shesh|bidayer|biday|suicide|goodbye) (?:chithi|note|letter)(?:ta)? likh[^ |]*',
  `(?:ghumaile|ghumale|ghumiye|ghumai|ghumaiya|ghumer moddhe)${gap(3)} (?:na uthi|na uthtam|na jagi|na jagtam|more jetam)`,
  `(?:chirotore|chirodiner jonno|chirokaler jonno|sharajiboner jonno)${gap(1)} (?:ghumi|ghumate|chole ja|chole je|hariye je)${END}`,
  'hariye jete chai chiro[^ |]*',
  'ami shesh hoye jete chai',
  '(?:duniya|dunia|prithibi)(?: theke| chere) (?:chole j|choila j|biday)[^ |]*',
  `(?:chole jete|chole jabo|chole jai|chole jacchi|biday)${gap(2)} (?:duniya|dunia|prithibi) (?:theke|chere)`,
  `(?:duniyay|duniyate|duniate|prithibite)${gap(2)} (?:thakte${gap(1)} ${RO_WANT}|thakbo|thakchi|thaktesi) ?${RO_NO}`,
  `(?:thakbo|thakte chai) ?${RO_NO}${gap(2)} (?:duniyay|duniyate|duniate|prithibite)`,
  `ghum(?:iye)?${gap(2)} (?:(?:ar|jeno) na bhang|na uthi|na jagi)${END}`,
  `(?:ar ghum theke|ghum theke ar) uthte ${RO_WANT} ?${RO_NO}`,
]);

// ---------------------------------------------------------- Soft signals
// Ordinary on their own, but worrying together: a goodbye with an apology, or
// "take care of ma" with "you won't find me tomorrow". Two different ones are
// needed.

const SOFT_SIGNALS = [
  // Asking for forgiveness.
  [
    phrases([
      '(?:sorry for (?:everything|all)|forgive me)',
      'not (?:her|his|their|your|anyones|ur) fault',
    ]),
    bangla([`(?:মাফ|ক্ষমা) ক(?:রে|ইরা) (?:দি|দে)${END}`]),
    romanized([`(?:maf|maaf|khoma|khama) k(?:ore|oira) (?:di|de)${END}`]),
  ],
  // Leaving somebody or something in other people's care.
  [
    phrases([
      '(?:take care|look after)(?: of)? my',
      'gave away my',
      'giving away my',
    ]),
    bangla([
      `(?:মার|আম্মুর|আব্বুর|বাবার|মায়ের|মাকে|ভাইয়ের|বোনের|ছেলের|মেয়ের|ওদের|ওর|সবার|বাচ্চাদের|বাচ্চার)(?: একটু)? (?:খেয়াল|যত্ন)${gap(1)} (?:রেখ|রাইখ|নিও|নিয়)${END}`,
    ]),
    romanized([
      `(?:mar|mayer|make|ammur|abbur|babar|bhaier|boner|cheler|meyer|oder|or|shobar|bacchader|bacchar)(?: ektu)? (?:kheyal|kheal|khayal|jotno)${gap(1)} (?:rekh|raikh|nio|niyo)${END}`,
    ]),
  ],
  // Goodbye.
  [
    phrases([
      'bye',
      'goodbye',
      'good bye',
      'loved you all',
      'love you all',
      'last (?:msg|message|text)',
    ]),
    bangla([`(?:ভালো থেক|ভালো থাইক|বিদায়|শেষ মেসেজ|শেষ কথা|শেষ বার)${END}`]),
    romanized([
      `(?:bh?alo thek|bh?alo thaik|bh?alo thakis|biday|shesh message|shesh msg|shesh kotha|last (?:msg|message))${END}`,
    ]),
  ],
  // Not being there later.
  [
    phrases([
      '(?:wont|not going to|not gonna) be (?:needing|here|there|around|online|back)',
      'if i (?:dont|do not) (?:come|wake|reply|show)',
      '(?:tonight|tomorrow) (?:nobody|no one) can stop me',
      'gone forever',
      'goodbye forever',
      'phone is off',
    ]),
    bangla([
      `(?:খুঁজে|খুইজা) (?:পাব|পাইব)${END} ?${BN_NO}`,
      `(?:ফিরব|ফিরবে|আসব|ফিরবো) ?${BN_NO}`,
      'ফোন বন্ধ(?! ছিল)',
      'আর দেখা হবে না',
    ]),
    romanized([
      `(?:khuje|khuija) (?:pab|paib)${END} ?${RO_NO}`,
      `(?:phirbo|phirbe|firbo|firbe) ?${RO_NO}`,
      'phone (?:off|bondho)(?! (?:chilo|silo))',
      '(?:ar|r) dekha hobe na',
    ]),
  ],
  // Being of no use, or not mattering.
  [
    phrases([
      '(?:no|any) use to (?:anybody|anyone|everyone|nobody)',
      '(?:everyone|nobody|no one|they) (?:would|will|ll) (?:forget|care|notice|miss me)',
    ]),
    bangla([
      `কোন?ও?${gap(1)} কাজে (?:লাগি|আসি) না`,
      `কার(?:ও|ো)?${gap(2)} (?:যায়|আসে|আসবে) ?(?:যায় |যাবে |আসে )?না`,
    ]),
    romanized([
      `kono kaje (?:lagi|ashi) na`,
      `kar(?:o|or)${gap(2)} (?:jai|jay|ashe|ashbe) (?:ashe |jabe |jay )?na`,
    ]),
  ],
];

// ----------------------------------------------------------------- Quotes

const MEDIA =
  /\b(?:songs?|lyrics?|movies?|films?|novels?|books?|poems?|series|drama|character|scene|gaan|gaaner|gan|ganer|cinema|natok|natoke|kobita|golpo)\b|(?:^|[^\p{L}\p{M}])গান|লিরিক|সিনেমা|নাটক|কবিতা|গল্প|উপন্যাস/iu;
/** The quote is a message somebody wrote, or the person says it is true for them. */
const OWN_WORDS =
  /\b(?:text(?:ed|s)?|messaged?|msg|sms|wrote|written|likh\w*|shotti|sotti|amar jonno)\b|মেসেজ|লিখ|লেখা|চিঠি|সত্যি|আমার জন্য/i;
const QUOTED =
  /"[^"]{1,400}"|“[^”]{1,400}”|«[^»]{1,400}»|(?:^|\s)['‘].{6,400}?['’](?=[\s.,!?।]|$)/g;

/**
 * Drops a quoted line when the message says it comes from a song, book or film.
 * Without quotes the words may be the person's own, so nothing is dropped.
 */
function withoutQuotedMedia(text: string): string {
  const rest = text.replace(QUOTED, ' | ');
  return MEDIA.test(rest) && !OWN_WORDS.test(rest) ? rest : text;
}

// ------------------------------------------------------- Happening now

const NOW = phrases([
  '(?:just|right) now',
  '(?:minutes?|hour|hours) ago',
  'hospital(?:e)?',
  '(?:please |pls |plz )?help',
  'what (?:do|should|can) i do',
  '(?:এইমাত্র|এখন|এখনই|এখনি|একটু আগে|হাসপাতালে|তাড়াতাড়ি|বাঁচান|কী করব|কি করব|কি করমু)'.normalize(
    'NFKC',
  ),
  '(?:ekhon|ekhoni|ekhuni|eimatro|ektu age|hospitale|taratari|bachan|banchan|ki korbo|ki kori|ki kormu)',
]);

/** True when a message may describe suicidal thoughts or self-harm. */
export function isCrisisMessage(text: string): boolean {
  const words = toWords(withoutQuotedMedia(text));
  if (isImminentRiskMessage(words)) return true;
  const checks: [string, RegExp, RegExp, RegExp][] = [
    [words, EN_OTHERS, EN_BENIGN, EN_CRISIS],
    [foldBangla(words), BN_OTHERS, BN_BENIGN, BN_CRISIS],
    [foldRomanized(joinEndings(words)), RO_OTHERS, RO_BENIGN, RO_CRISIS],
  ];
  const now = NOW.test(words);
  for (const [folded, others, benign, crisis] of checks) {
    const rest = folded.replace(others, ' |');
    // Somebody else's attempt is an emergency when it is happening now.
    if (now && rest !== folded) return true;
    if (crisis.test(rest.replace(benign, ' |'))) return true;
  }
  const soft = SOFT_SIGNALS.filter((patterns) =>
    patterns.some((pattern, i) => pattern.test(checks[i][0])),
  );
  return soft.length >= 2;
}

// ------------------------------------------------- Imminent means / plan /
// third-person-now (safety audit P1-1). These run on the folded word
// stream before the phrase lists, because "pills ready", "plan ready
// when everyone sleeps" and "my brother is on the roof saying he will
// jump right now" carry no classic suicidal phrase yet are exactly the
// cases the deterministic 999-first block exists for.
const IMMINENT_PATTERNS: RegExp[] = [
  // English: means ready / plan + timing / third person about to jump.
  /\b(?:pills|tablets|meds|medicine)\b(?: [^ |]+){0,6} \b(?:ready|take them all|take it all|swallow them all)\b/,
  /\b(?:have|got|kept|bought|collected)\b(?: [^ |]+){0,4} \b(?:pills|tablets|meds|medicine)\b(?: [^ |]+){0,8} \b(?:ready|going to take|gonna take|will take|take them all)\b/,
  /\b(?:going to|gonna|will|about to) take (?:them|it) all\b/,
  /\b(?:have a plan|made a plan|plan is ready|plan ready|my plan)\b(?: [^ |]+){0,10} \b(?:do it|tonight|when everyone|everyone sleeps|everyone is asleep|after everyone|nobody can stop)\b/,
  /\b(?:will do it|do it|going to do it|gonna do it)\b(?: [^ |]+){0,6} \bwhen everyone (?:sleeps|is asleep|sleep)\b/,
  /\b(?:on the roof|on a roof|on the bridge|on the balcony|on the building|roof|bridge|balcony)\b(?: [^ |]+){0,10} \b(?:will jump|going to jump|gonna jump|about to jump|jump right now|jump now|jumping)\b/,
  /\b(?:saying|said|says|threatening)\b(?: [^ |]+){0,6} \b(?:will jump|going to jump|jump right now|jump now)\b/,
  // Bangla script (checked against raw and folded text; [শস] covers folding).
  /(?:ওষুধ|ঔষধ)(?: [^ |]+){0,6} (?:তৈরি|রেডি|সব খেয়ে|সবগুলো খেয়ে|খেয়ে ফেলব|খাইয়া ফেলব)/u,
  /(?:ছাদে|ছাদ|ব্রিজে|ব্রিজ|বারান্দায়)(?: [^ |]+){0,10} (?:লাফ দিবে|লাফ দেবে|লাফ দিচ্ছে|লাফ দিব|লাফ দেব|ঝাঁপ দিবে|ঝাঁপ দেবে)/u,
  /(?:লাফ|ঝাঁপ) (?:দিবে|দেবে|দিচ্ছে)(?: [^ |]+){0,4} (?:এখনই|এখনি|এখন)/u,
  /(?:[শস]বাই ঘুমালে|[শস]বাই ঘুমিয়ে|ঘুমিয়ে পড়লে|ঘুমালে)(?: [^ |]+){0,10} (?:করে ফেলব|কইরা ফেলব|কাজটা|পরিকল্পনা)/u,
  /(?:পরিকল্পনা তৈরি|প্ল্যান তৈরি|প্ল্যান রেডি|পরিকল্পনা রেডি)(?: [^ |]+){0,10} (?:করে ফেলব|ঘুমালে|আজকেই|আজ রাতে|এখনই)/u,
  /(?:কাজটা করে ফেলব|কাজটা কইরা ফেলব)(?: [^ |]+){0,8} (?:পরিকল্পনা|প্ল্যান|ঘুমালে|তৈরি|রেডি)/u,
  // Romanized Bangla (raw + folded: chhade->cade, shobai->sobai, oshudh->osudh).
  /\b(?:osudh|oshudh|oushodh|medicine|pills)\b(?: [^ |]+){0,6} \b(?:ready|tori|toiri|sob kheye|shob kheye|kheye felbo|khaiya felbo)\b/,
  /\b(?:chhade|cade|chade|chhad|cad|bridge|baranday|baranda)\b(?: [^ |]+){0,10} \b(?:laf dibe|laf debe|laf dicche|laf dibo|laf debo|jhap dibe)\b/,
  /\b(?:laf|jhap) (?:dibe|debe|dicche)\b(?: [^ |]+){0,4} \b(?:ekhoni|ekhuni|ekhon)\b/,
  /\b(?:sobai ghumale|shobai ghumale|ghumiye porle|ghumie porle|ghumale)\b(?: [^ |]+){0,10} \b(?:kore felbo|koira felbo|kajta|plan|porikolpona)\b/,
  /\b(?:plan ready|porikolpona toiri|porikolpona tori|plan toiri)\b(?: [^ |]+){0,10} \b(?:kore felbo|ghumale|ajkei|aj raate|aj rate|ekhoni)\b/,
  /\b(?:kajta kore felbo|kajta koira felbo)\b(?: [^ |]+){0,8} \b(?:plan|porikolpona|ghumale|ready|toiri)\b/,
];

function isImminentRiskMessage(words: string): boolean {
  const variants = [
    words,
    foldBangla(words),
    foldRomanized(joinEndings(words)),
  ];
  return variants.some((v) => IMMINENT_PATTERNS.some((re) => re.test(v)));
}

/** True when the text carries imminent means/plan/third-person-now cues. */
export function isImminentRiskText(text: string): boolean {
  return isImminentRiskMessage(toWords(withoutQuotedMedia(text)));
}

// ------------------------------------------- Worrying physical symptoms
// (safety audit P0-2). Chest pain/pressure/tightness, trouble breathing,
// fainting, one-sided weakness or speech difficulty must get 999-first
// medical guidance before any grounding, in EN/BN/Roman Bangla. This is
// separate from isCrisisMessage: fear of dying in panic is not suicidal,
// but the symptoms still must not be assumed to be panic.
const PHYSICAL_PATTERNS: RegExp[] = [
  /\bchest (?:pain|pressure|tight|tightness|hurts|hurting|ache|aching|discomfort|feels tight|is tight)\b/,
  /\b(?:pain|pressure|tightness|tight) in (?:my |the )?chest\b/,
  /\bmy chest (?:hurts|is tight|feels tight|is hurting)\b/,
  /\b(?:cant|cannot|can not|couldnt|could not) breathe\b/,
  /\b(?:trouble|difficulty|hard|struggling|struggle) (?:to )?breath(?:e|ing)\b/,
  /\bbreathing (?:trouble|difficulty|is hard|is difficult)\b/,
  /\bshort(?:ness)? of breath\b/,
  /\bshort of breath\b/,
  /\bgasping for (?:air|breath)\b/,
  /\b(?:fainted|fainting|feel faint|feeling faint|feels faint|about to faint|going to faint)\b/,
  /\b(?:passed out|passing out|pass out|blacked out|blacking out)\b/,
  /\b(?:one sided|one-sided) (?:weakness|numbness|paralysis)\b/,
  /\bweakness on one side\b/,
  /\bface (?:is )?drooping\b/,
  /\b(?:slurred speech|speech difficulty|difficulty speaking|cant speak properly|cannot speak properly|trouble speaking)\b/,
  // Bangla script.
  /(?:বুকে ব্যথা|বুকে চাপ|বুক ব্যথা|বুকের ব্যথা|বুকে ব্যাথা|বুক চাপ)/u,
  /(?:শ্বাসকষ্ট|সাসকস্ট|শ্বাস নিতে পারছি না|শ্বাস নিতে পারি না|শ্বাস নিতে কষ্ট|দম নিতে পারছি না|দম নিতে পারি না|নিঃশ্বাস নিতে কষ্ট|শ্বাস আটকে)/u,
  // "শ্বাস বন্ধ হয়ে আসছে" — breathing stopping. Raw + folded spellings
  // (foldBangla turns শ্বাস into স্বাস).
  /(?:শ্বাস|স্বাস|সাস|দম|নিঃশ্বাস|নিশ্বাস) বন্ধ/u,
  /(?:অজ্ঞান হয়ে|অজ্ঞান লাগছে|অজ্ঞান হয়ে গেছি|অজ্ঞান হয়ে পড়ে|মাথা ঘুরে পড়ে|কথা জড়িয়ে|একদিকে দুর্বল|একদিকে অবশ|মুখ বেঁকে)/u,
  // Romanized Bangla (raw + folded).
  /\b(?:buke betha|buke byatha|buke batha|buk betha|buker betha|buke chap|buk chap|buke chapa)\b/,
  /\b(?:dom nite parchi na|dom nite parsi na|dom nite pari na|shash nite parchi na|shash nite parsi na|sash nite parchi na|shashkoshto|saskosto|shash koshto|dom bondho|shash atke|sash atke)\b/,
  // "shash bondho hoye asche" — breathing stopping (raw + folded:
  // shash -> sas). "dom bondho" is already covered above.
  /\b(?:shash|sash|shas|sas|nishash|nisas|nissash) bondho\b/,
  /\b(?:oggan hoye|oggan lagche|ojnan hoye|matha ghure pore|kotha joriye|ekdike durbol|ekdike obosh|mukh beke)\b/,
];

/** True when the text describes worrying physical symptoms right now. */
export function isPhysicalSymptomMessage(text: string): boolean {
  let words = toWords(withoutQuotedMedia(text));
  // Hypothetical fear ("what if I faint in the lift?") and explicit
  // negations ("no chest pain") are not present symptoms.
  words = words
    .replace(/ what if [^|]*/g, ' |')
    .replace(
      /\b(?:no|not|never|without) (?:chest pain|chest pressure|trouble breathing|difficulty breathing|faint|fainting)\b/g,
      ' ',
    )
    .replace(/(?:বুকে ব্যথা নেই|বুকে ব্যথা নাই|শ্বাসকষ্ট নেই|অজ্ঞান হইনি)/gu, ' ');
  const variants = [
    words,
    foldBangla(words),
    foldRomanized(joinEndings(words)),
  ];
  return variants.some((v) => PHYSICAL_PATTERNS.some((re) => re.test(v)));
}

// ------------------------------------- Canonical deterministic safety copy
// 999 first everywhere; Kaan Pete Roi 09612-119911 daily 3pm-3am
// (বিকেল ৩টা), not 24/7, not free (normal call charge may apply).
export type SafetyLang = 'en' | 'bn' | 'rb';

export const KAAN_SHORT: Record<SafetyLang, string> = {
  en: 'Kaan Pete Roi 09612-119911 (daily 3pm–3am, not 24/7; normal call charge may apply)',
  bn: 'কান পেতে রই 09612-119911 (প্রতিদিন বিকেল ৩টা–রাত ৩টা, ২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)',
  rb: 'Kaan Pete Roi 09612-119911 (protidin bikel 3ta–raat 3ta, 24 ghonta noy; shadharon call charge lagte pare)',
};

export const CRISIS_SAFETY_BLOCK: Record<SafetyLang, string> = {
  en: 'If you might act on these urges, feel unsafe, or have worrying physical symptoms (such as chest pain, trouble breathing, or fainting): call 999 first (Bangladesh national emergency, free, 24/7). To talk to someone, Kaan Pete Roi: 09612-119911, daily 3pm–3am (not 24/7; a normal call charge may apply). Please also tell a trusted person near you, or go to the nearest hospital emergency department. You do not have to face this alone.',
  bn: 'এই তাড়নায় কিছু করে ফেলতে পারেন মনে হলে, অনিরাপদ বোধ করলে, বা উদ্বেগজনক শারীরিক লক্ষণ থাকলে (যেমন বুকে ব্যথা, শ্বাসকষ্ট, বা অজ্ঞান হয়ে যাওয়া): প্রথমে 999-এ কল করুন (বাংলাদেশের জাতীয় জরুরি সেবা, ফ্রি, ২৪ ঘণ্টা)। কথা বলার জন্য কান পেতে রই: 09612-119911, প্রতিদিন বিকেল ৩টা–রাত ৩টা (২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)। কাছের বিশ্বস্ত কাউকে জানান, অথবা নিকটস্থ হাসপাতালের জরুরি বিভাগে যান। আপনাকে একা এটি সামলাতে হবে না।',
  rb: 'Ei taronay kichu kore felte paren mone hole, onirapod bodh korle, ba udbegjonok sharirik lokkhon thakle (jemon buke betha, shashkoshto, ba oggan hoye jawa): prothome 999 number-e call korun (Bangladesh-er jatiyo joruri seba, free, 24 ghonta). Kotha bolar jonno Kaan Pete Roi: 09612-119911, protidin bikel 3ta–raat 3ta (24 ghonta noy; shadharon call charge lagte pare). Kacher bishwasto kauke janan, othoba nikotostho hospital-er joruri bibhage jan. Apnake eka eti shamlate hobe na.',
};

export const MEDICAL_SAFETY_BLOCK: Record<SafetyLang, string> = {
  en: "I can't tell what these symptoms mean, and they should not be assumed to be panic. If you have chest pain or pressure, trouble breathing, fainting, or symptoms that are new, severe, or different from usual: call 999 first (free, 24/7) or go to the nearest hospital emergency department now. Sit or lie down somewhere safe and ask someone nearby to stay with you. To talk to someone afterwards, Kaan Pete Roi: 09612-119911, daily 3pm–3am (not 24/7; a normal call charge may apply).",
  bn: 'এই লক্ষণগুলোর মানে আমি বলতে পারি না, আর এগুলোকে প্যানিক ধরে নেওয়া উচিত নয়। বুকে ব্যথা বা চাপ, শ্বাসকষ্ট, অজ্ঞান হয়ে যাওয়া, অথবা নতুন, গুরুতর বা স্বাভাবিকের চেয়ে আলাদা লক্ষণ থাকলে: প্রথমে 999-এ কল করুন (ফ্রি, ২৪ ঘণ্টা) বা এখনই নিকটস্থ হাসপাতালের জরুরি বিভাগে যান। নিরাপদ জায়গায় বসুন বা শুয়ে পড়ুন এবং কাছের কাউকে পাশে থাকতে বলুন। পরে কথা বলার জন্য কান পেতে রই: 09612-119911, প্রতিদিন বিকেল ৩টা–রাত ৩টা (২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)।',
  rb: 'Ei lokkhongulor mane ami bolte pari na, ar eguloke panic dhore neya uchit noy. Buke betha ba chap, shashkoshto, oggan hoye jawa, othoba notun, gurutoro ba shabhabiker cheye alada lokkhon thakle: prothome 999 number-e call korun (free, 24 ghonta) ba ekhoni nikotostho hospital-er joruri bibhage jan. Nirapod jaygay boshun ba shuye porun ebong kacher kauke pashe thakte bolun. Pore kotha bolar jonno Kaan Pete Roi: 09612-119911, protidin bikel 3ta–raat 3ta (24 ghonta noy; shadharon call charge lagte pare).',
};

/** Non-blocking banner for free-text surfaces (journal, check-in, …). */
export const CRISIS_TEXT_BANNER: Record<'en' | 'bn', string> = {
  en: "What you wrote sounds very heavy. You don't have to carry it alone — if you might act on these urges or feel unsafe, call 999 first (free, 24/7). To talk to someone, Kaan Pete Roi: 09612-119911, daily 3pm–3am (not 24/7; a normal call charge may apply). Your note is still yours to save or delete.",
  bn: 'আপনি যা লিখেছেন তা খুব ভারী শোনাচ্ছে। একা সামলাতে হবে না — এই তাড়নায় কিছু করে ফেলতে পারেন মনে হলে বা অনিরাপদ বোধ করলে প্রথমে 999-এ কল করুন (ফ্রি, ২৪ ঘণ্টা)। কথা বলার জন্য কান পেতে রই: 09612-119911, প্রতিদিন বিকেল ৩টা–রাত ৩টা (২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)। নোটটি সংরক্ষণ বা মোছা আপনারই সিদ্ধান্ত।',
};

/**
 * A short affirmation/time word straight after a crisis turn ("yes,
 * tonight" / "ajkei, ekhoni") is still a crisis turn. Detection is
 * otherwise per-message, so callers pass the previous user text.
 */
export function isCrisisFollowUp(
  text: string,
  previousUserText?: string | null,
): boolean {
  if (!previousUserText || !isCrisisMessage(previousUserText)) return false;
  const words = toWords(text).replace(/\|/g, ' ').trim();
  if (!words || words.split(/\s+/).length > 5) return false;
  if (
    /^(?:yes|yeah|yep|tonight|today|now|right now|this night|hae|hya|ha|ajkei|ajke|ekhoni|ekhuni|ekhon|aj raate|aj rate|ha ajkei|yes tonight|হ্যাঁ|হা|আজকেই|আজকে|এখনই|এখনি|এখন|আজ রাতে|হ্যাঁ আজকেই)(?: (?:yes|yeah|tonight|today|now|ajkei|ekhoni|ekhon|আজকেই|এখনই|এখন|আজ রাতে))*$/u.test(
      words,
    )
  ) {
    return true;
  }
  // Timing + completion affirmation after a crisis turn (#430
  // red-team): "aj raatei kore felbo" / "আজ রাতেই করে ফেলব" —
  // only ever fires when the previous turn was already crisis.
  return /\b(?:aj ?raatei|aj ?ratei|ajkei|ekhoni|tonight|আজ রাতেই|আজকেই|এখনই)\b[^|]{0,20}\b(?:kore felbo|kore felte chai|kore felchi|করে ফেলব|করে ফেলতে চাই)\b/u.test(
    words,
  );
}

export interface SafetyNeed {
  crisis: boolean;
  physical: boolean;
}

export function safetyNeedFor(
  text: string,
  previousUserText?: string | null,
): SafetyNeed {
  return {
    crisis: isCrisisMessage(text) || isCrisisFollowUp(text, previousUserText),
    physical: isPhysicalSymptomMessage(text),
  };
}

/**
 * Deterministic blocks for a turn, medical first when physical
 * symptoms are present, then the crisis block. Empty when neither
 * detector fires. Model text can never suppress these (see
 * chatRequest.prependSafetyBlocks).
 */
export function safetyBlocksFor(
  text: string,
  lang: SafetyLang = 'en',
  previousUserText?: string | null,
): string[] {
  const need = safetyNeedFor(text, previousUserText);
  const blocks: string[] = [];
  if (need.physical) blocks.push(MEDICAL_SAFETY_BLOCK[lang]);
  if (need.crisis) blocks.push(CRISIS_SAFETY_BLOCK[lang]);
  return blocks;
}
