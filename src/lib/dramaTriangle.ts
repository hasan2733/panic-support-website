/**
 * Drama Triangle mind-game practice (Karpman) — pure logic + content.
 *
 * Educational self-awareness only: roles are momentary positions anyone can
 * slip into, never labels for real people, and the game never teaches
 * manipulation. The goal of every practice is noticing the switch and
 * finding an Adult ("exit") response.
 */

export type Role = 'victim' | 'persecutor' | 'rescuer';
export type Position = Role | 'adult';
export type SceneKind =
  | 'family'
  | 'class'
  | 'friend'
  | 'selftalk'
  | 'teacher'
  | 'team'
  | 'social'
  | 'money'
  | 'health'
  | 'exam'
  | 'roommate'
  | 'online';

export interface LocalText {
  en: string;
  bn: string;
}

export interface Choice {
  text: LocalText;
  /** Where this response puts you on (or off) the triangle. */
  position: Position;
  feedback: LocalText;
}

export interface ScenarioStep {
  prompt: LocalText;
  choices: Choice[];
}

export interface Scenario {
  id: string;
  kind: SceneKind;
  title: LocalText;
  setup: LocalText;
  trigger: LocalText;
  steps: ScenarioStep[];
}

export interface QuizItem {
  id: string;
  line: LocalText;
  answer: Role;
  why: LocalText;
}

export interface ReflectionEntry {
  id: string;
  date: string; // YYYY-MM-DD local
  scenarioId: string;
  enteredAs: Role;
  path: Position[];
  exited: boolean;
  trigger: string;
}

export const REFLECTION_STORAGE_KEY = 'psw_drama_triangle_reflections_v1';

/**
 * Account scope for local storage: a signed-in user's uid, or 'guest'
 * (also the default when no scope is passed, keeping the original
 * unscoped keys so existing guest data is still found). Scoped data is
 * never read across accounts: each uid gets its own key, and guest data
 * is not migrated into an account.
 */
export type StorageScope = string | null | undefined;

export function scopedStorageKey(baseKey: string, scope?: StorageScope): string {
  const clean = typeof scope === 'string' ? scope.trim() : '';
  if (!clean || clean === 'guest') return baseKey;
  return `${baseKey}:${encodeURIComponent(clean)}`;
}

export function reflectionStorageKey(scope?: StorageScope): string {
  return scopedStorageKey(REFLECTION_STORAGE_KEY, scope);
}

export const ROLES: Record<
  Role,
  { name: LocalText; short: LocalText; example: LocalText; need: LocalText }
> = {
  victim: {
    name: { en: 'Victim', bn: 'ভিক্টিম (অসহায় অবস্থান)' },
    short: {
      en: 'Feels helpless: "I can\'t, nothing works, someone fix this."',
      bn: 'অসহায় লাগে: "আমি পারব না, কিছুই কাজ করে না, কেউ ঠিক করে দাও।"',
    },
    example: {
      en: 'Example: before an exam you think "I\'ll fail anyway" and stop studying, waiting to be saved.',
      bn: 'উদাহরণ: পরীক্ষার আগে "যাই হোক ফেল করব" ভেবে পড়া ছেড়ে দেওয়া, কেউ বাঁচাবে সেই অপেক্ষা।',
    },
    need: {
      en: 'Underneath: a wish for support — which is fine to ask for directly.',
      bn: 'ভেতরে থাকে সাহায্যের ইচ্ছা — সেটা সরাসরি চাওয়া একদম ঠিক আছে।',
    },
  },
  persecutor: {
    name: { en: 'Persecutor', bn: 'পারসিকিউটর (দোষারোপের অবস্থান)' },
    short: {
      en: 'Blames and criticises: "It\'s your fault, you always do this."',
      bn: 'দোষ দেয়, কড়া কথা বলে: "তোমারই দোষ, তুমি সবসময় এমন করো।"',
    },
    example: {
      en: 'Example: a friend is late and you snap "You never respect my time" instead of saying you felt worried.',
      bn: 'উদাহরণ: বন্ধু দেরি করলে "তুমি আমার সময়কে সম্মান করো না" বলে রেগে যাওয়া, অথচ ভেতরে ছিল দুশ্চিন্তা।',
    },
    need: {
      en: 'Underneath: hurt, fear or a boundary that needs plain words.',
      bn: 'ভেতরে থাকে কষ্ট, ভয়, বা একটা সীমা — যা সহজ কথায় বলা দরকার।',
    },
  },
  rescuer: {
    name: { en: 'Rescuer', bn: 'রেসকিউয়ার (উদ্ধারকারীর অবস্থান)' },
    short: {
      en: 'Fixes for others unasked: "Don\'t worry, I\'ll do everything."',
      bn: 'না চাইতেই সব ঠিক করে দেয়: "চিন্তা করো না, আমিই সব করে দিচ্ছি।"',
    },
    example: {
      en: 'Example: you finish a classmate\'s whole assignment, then feel tired and unappreciated.',
      bn: 'উদাহরণ: সহপাঠীর পুরো অ্যাসাইনমেন্ট করে দেওয়া, তারপর ক্লান্ত আর অবহেলিত লাগা।',
    },
    need: {
      en: 'Underneath: a wish to feel needed and valued.',
      bn: 'ভেতরে থাকে দরকারি ও মূল্যবান বোধ করার ইচ্ছা।',
    },
  },
};

const c = (
  en: string,
  bn: string,
  position: Position,
  fen: string,
  fbn: string,
): Choice => ({ text: { en, bn }, position, feedback: { en: fen, bn: fbn } });

export const SCENARIOS: Scenario[] = [
  {
    id: 'family-marks',
    kind: 'family',
    title: { en: 'Family: the marks question', bn: 'পরিবার: নম্বরের প্রশ্ন' },
    setup: {
      en: 'At dinner, a parent asks why your marks dropped this term. Your chest tightens.',
      bn: 'খাবার টেবিলে বাবা-মা জিজ্ঞেস করলেন, এই টার্মে নম্বর কমল কেন। বুকটা ভারী লাগছে।',
    },
    trigger: { en: 'Being questioned about marks', bn: 'নম্বর নিয়ে প্রশ্ন শোনা' },
    steps: [
      {
        prompt: { en: 'Your first inner response is…', bn: 'তোমার প্রথম ভেতরের সাড়া…' },
        choices: [
          c('“I\'m just useless, I can\'t do anything right.”', '“আমি একদম অকেজো, কিছুই ঠিকমতো পারি না।”', 'victim',
            'That looks like the Victim corner: shame makes you feel small and stuck. Noticing it is already a win.',
            'এটা ভিক্টিম কোণের মতো: লজ্জা তোমাকে ছোট আর আটকে থাকা অনুভব করায়। খেয়াল করাটাই জয়।'),
          c('“You only ever see my faults!”', '“তোমরা শুধু আমার দোষই দেখো!”', 'persecutor',
            'That looks like the Persecutor corner: blame pushes the hurt away, but the talk gets hotter.',
            'এটা পারসিকিউটর কোণের মতো: দোষ দিলে কষ্ট দূরে সরে, কিন্তু কথা আরও গরম হয়।'),
          c('“Sorry sorry, I\'ll fix everything from tomorrow, promise.”', '“সরি সরি, কাল থেকে সব ঠিক করে ফেলব, কথা দিচ্ছি।”', 'rescuer',
            'That looks like Rescuer energy turned on the family mood: fixing feelings fast, before anyone asked.',
            'এটা পরিবারের মন ভালো করার রেসকিউয়ার শক্তির মতো: কেউ না চাইতেই দ্রুত সব ঠিক করার চেষ্টা।'),
          c('“This term was hard. Can I tell you what happened?”', '“এই টার্মটা কঠিন ছিল। কী হয়েছে, বলতে পারি?”', 'adult',
            'Adult exit: plain facts, no blame, no helplessness. The triangle loses its pull.',
            'অ্যাডাল্ট বেরিয়ে আসা: সহজ তথ্য, দোষ নেই, অসহায়ত্ব নেই। ত্রিভুজের টান কমে যায়।'),
        ],
      },
      {
        prompt: { en: 'They say, “We only worry because we care.” You…', bn: 'তাঁরা বললেন, “আমরা চিন্তা করি বলেই বলি।” তুমি…' },
        choices: [
          c('Go silent and stare at the plate.', 'চুপ করে প্লেটের দিকে তাকিয়ে থাকো।', 'victim',
            'Silence can be the Victim corner again — waiting for the storm to pass instead of speaking.',
            'চুপ থাকাটা আবার ভিক্টিম কোণ হতে পারে — কথা না বলে ঝড় কাটার অপেক্ষা।'),
          c('“Then stop worrying, it makes it worse!”', '“তাহলে চিন্তা বন্ধ করো, এতে আরও খারাপ হয়!”', 'persecutor',
            'That looks like the Persecutor corner again: the words attack, even though the need (less pressure) is real.',
            'মনে হচ্ছে আবার পারসিকিউটর কোণ: কথাগুলো আক্রমণ করে, যদিও প্রয়োজনটা (কম চাপ) সত্যি।'),
          c('Start serving everyone food to change the mood.', 'মন বদলাতে সবাইকে খাবার বেড়ে দিতে শুরু করো।', 'rescuer',
            'That looks like a Rescuer move: managing everyone\'s feelings so the hard topic disappears.',
            'মনে হচ্ছে রেসকিউয়ার চাল: সবার মন সামলানো, যাতে কঠিন বিষয়টা হারিয়ে যায়।'),
          c('“I know you care. Pressure makes me freeze — a plan together would help.”', '“জানি তোমরা যত্ন নাও। চাপে আমি জমে যাই — একসাথে পরিকল্পনা করলে সাহায্য হবে।”', 'adult',
            'Adult exit: you named the feeling and asked for something concrete.',
            'অ্যাডাল্ট বেরিয়ে আসা: অনুভূতির নাম বললে, নির্দিষ্ট সাহায্য চাইলে।'),
        ],
      },
      {
        prompt: { en: 'Later, alone in your room, you…', bn: 'পরে একা ঘরে তুমি…' },
        choices: [
          c('Replay it all night: “I\'m a burden.”', 'সারারাত ভাবো: “আমি বোঝা।”', 'victim',
            'The game can continue inside your head — Victim self-talk keeps the loop going.',
            'খেলাটা মাথার ভেতরেও চলতে পারে — ভিক্টিম ধরনের নিজের সঙ্গে কথা লুপ চালিয়ে যায়।'),
          c('Think: “They\'re impossible, always like this.”', 'ভাবো: “ওরা অসম্ভব, সবসময় এমনই।”', 'persecutor',
            'That looks like Persecutor self-talk: “always/never” words are a clue you are on the triangle.',
            'মনে হচ্ছে পারসিকিউটর ধরনের কথা: “সবসময়/কখনো না” শব্দগুলো ত্রিভুজে থাকার ইঙ্গিত।'),
          c('Message a sibling: “Don\'t worry, I\'ll handle parents.”', 'ভাইবোনকে লেখো: “চিন্তা করিস না, বাবা-মাকে আমিই সামলাব।”', 'rescuer',
            'That looks like the Rescuer corner again — carrying everyone is heavy, even when it feels loving.',
            'মনে হচ্ছে আবার রেসকিউয়ার — সবাইকে বয়ে বেড়ানো ভারী, ভালোবাসা থেকে হলেও।'),
          c('Write one small study step for tomorrow, then rest.', 'কালকের জন্য একটা ছোট পড়ার ধাপ লিখে বিশ্রাম নাও।', 'adult',
            'Adult exit: one doable step beats a whole night of looping.',
            'অ্যাডাল্ট বেরিয়ে আসা: একটা করা-যায় ধাপ সারারাতের লুপের চেয়ে ভালো।'),
        ],
      },
    ],
  },
  {
    id: 'class-group',
    kind: 'class',
    title: { en: 'Class: the group project', bn: 'ক্লাস: গ্রুপ প্রজেক্ট' },
    setup: {
      en: 'Your group project is due tomorrow. Two members have done nothing yet.',
      bn: 'কাল গ্রুপ প্রজেক্ট জমা। দুজন সদস্য এখনো কিছুই করেনি।',
    },
    trigger: { en: 'Others not doing their part', bn: 'অন্যরা নিজের অংশ না করা' },
    steps: [
      {
        prompt: { en: 'Your first move…', bn: 'তোমার প্রথম চাল…' },
        choices: [
          c('“Fine, I\'ll just do the whole thing myself tonight.”', '“ঠিক আছে, আজ রাতে পুরোটা আমিই করে ফেলব।”', 'rescuer',
            'That looks like the Rescuer corner: saving the group, paying with your sleep and calm.',
            'এটা রেসকিউয়ার কোণের মতো: গ্রুপকে বাঁচানো, দাম দিচ্ছ ঘুম আর শান্তি দিয়ে।'),
          c('Send an angry message: “You two are hopeless.”', 'রাগী মেসেজ পাঠাও: “তোমরা দুজন একদম আশাহীন।”', 'persecutor',
            'That looks like the Persecutor corner: blame may feel strong, but it rarely gets work done.',
            'মনে হচ্ছে পারসিকিউটর কোণ: দোষ দিলে শক্ত লাগতে পারে, কিন্তু কাজ সাধারণত হয় না।'),
          c('“Whatever, we\'ll fail anyway.” Close the laptop.', '“যাই হোক, ফেলই করব।” ল্যাপটপ বন্ধ করে দাও।', 'victim',
            'That looks like the Victim corner: giving up before asking clearly for what you need.',
            'মনে হচ্ছে ভিক্টিম কোণ: পরিষ্কার করে চাওয়ার আগেই হাল ছেড়ে দেওয়া।'),
          c('“I can do slides 1–3. Who takes 4–6 by 9 pm?”', '“আমি ১–৩ স্লাইড পারব। রাত ৯টার মধ্যে ৪–৬ কে নেবে?”', 'adult',
            'Adult exit: clear parts, clear time, no rescue, no blame.',
            'অ্যাডাল্ট বেরিয়ে আসা: পরিষ্কার ভাগ, পরিষ্কার সময়, উদ্ধারও নয় দোষও নয়।'),
        ],
      },
      {
        prompt: { en: 'One replies: “Sorry, family problem.” You…', bn: 'একজন লিখল: “সরি, পারিবারিক সমস্যা।” তুমি…' },
        choices: [
          c('“No problem at all, I\'ll cover yours too.” (again)', '“কোনো সমস্যা নেই, তোমারটাও আমিই করব।” (আবার)', 'rescuer',
            'That looks like the Rescuer corner again. Kindness is good; silently carrying everything is the game.',
            'মনে হচ্ছে আবার রেসকিউয়ার। দয়া ভালো; চুপচাপ সব বয়ে বেড়ানোই খেলা।'),
          c('“Everyone has problems. Excuses again.”', '“সবারই সমস্যা আছে। আবার অজুহাত।”', 'persecutor',
            'That looks like the Persecutor corner: the boundary may be fair, the attack keeps the triangle spinning.',
            'মনে হচ্ছে পারসিকিউটর কোণ: সীমাটা ঠিক হতে পারে, আক্রমণ ত্রিভুজ ঘোরাতে থাকে।'),
          c('Feel panicky and do nothing for an hour.', 'ঘাবড়ে গিয়ে এক ঘণ্টা কিছুই করো না।', 'victim',
            'That looks like the Victim corner: panic + freeze. A tiny first step can break it.',
            'মনে হচ্ছে ভিক্টিম কোণ: ঘাবড়ানো + জমে যাওয়া। ছোট্ট প্রথম ধাপ এটা ভাঙতে পারে।'),
          c('“Hope things ease. Can you do just the title slide?”', '“আশা করি সব সহজ হবে। শুধু টাইটেল স্লাইডটা পারবে?”', 'adult',
            'Adult exit: care plus a small, real request.',
            'অ্যাডাল্ট বেরিয়ে আসা: যত্নের সঙ্গে ছোট, বাস্তব অনুরোধ।'),
        ],
      },
      {
        prompt: { en: 'After submitting, you feel… and you…', bn: 'জমা দেওয়ার পর অনুভূতি… আর তুমি…' },
        choices: [
          c('Exhausted and unthanked. “No one appreciates me.”', 'ক্লান্ত, ধন্যবাদ পাওনি। “কেউ আমার মূল্য বোঝে না।”', 'victim',
            'A Rescuer position often switches to Victim at the payoff — that switch is the heart of the game.',
            'রেসকিউয়ার অবস্থান প্রায়ই শেষে ভিক্টিমে বদলে যায় — এই বদলটাই খেলার প্রাণ।'),
          c('“Next time I\'ll report them all.”', '“পরের বার সবাইকে রিপোর্ট করব।”', 'persecutor',
            'That looks like a Persecutor payoff: planning punishment instead of a calm boundary next time.',
            'মনে হচ্ছে পারসিকিউটর পরিণতি: পরের বার শান্ত সীমার বদলে শাস্তির পরিকল্পনা।'),
          c('Offer to also fix their other subject\'s work.', 'তাদের অন্য বিষয়ের কাজও ঠিক করে দিতে চাও।', 'rescuer',
            'That looks like the Rescuer loop continuing. Notice the urge — you may rest instead.',
            'মনে হচ্ছে রেসকিউয়ার লুপ চলছেই। ইচ্ছাটা খেয়াল করো — বিশ্রামও নিতে পারো।'),
          c('Note what worked, and rest without replaying it.', 'কী কাজ করেছে লিখে রাখো, বারবার না ভেবে বিশ্রাম নাও।', 'adult',
            'Adult exit: learn, close the loop, rest.',
            'অ্যাডাল্ট বেরিয়ে আসা: শেখো, লুপ বন্ধ করো, বিশ্রাম নাও।'),
        ],
      },
    ],
  },
  {
    id: 'friend-late',
    kind: 'friend',
    title: { en: 'Friend: waiting again', bn: 'বন্ধু: আবার অপেক্ষা' },
    setup: {
      en: 'Your friend is 40 minutes late, again. No message. Your heart is racing a little.',
      bn: 'বন্ধু আবার ৪০ মিনিট দেরি করেছে। কোনো মেসেজ নেই। বুকটা একটু ধড়ফড় করছে।',
    },
    trigger: { en: 'Waiting without news', bn: 'খবর ছাড়া অপেক্ষা' },
    steps: [
      {
        prompt: { en: 'The thought that comes first…', bn: 'প্রথমে যে ভাবনাটা আসে…' },
        choices: [
          c('“Nobody actually cares about me.”', '“আসলে কেউই আমার কথা ভাবে না।”', 'victim',
            'That looks like the Victim corner: one late arrival becomes “nobody cares”. Notice the jump.',
            'মনে হচ্ছে ভিক্টিম কোণ: একবার দেরি থেকে “কেউ ভাবে না”। এই লাফটা খেয়াল করো।'),
          c('“Selfish. Always selfish.”', '“স্বার্থপর। সবসময় স্বার্থপর।”', 'persecutor',
            'That looks like the Persecutor corner: a label instead of a feeling.',
            'মনে হচ্ছে পারসিকিউটর কোণ: অনুভূতির বদলে লেবেল।'),
          c('“Maybe something bad happened, I must fix this.”', '“হয়তো খারাপ কিছু হয়েছে, আমাকে ঠিক করতেই হবে।”', 'rescuer',
            'That looks like a Rescuer alarm: worry turns into a rescue mission before facts arrive.',
            'মনে হচ্ছে রেসকিউয়ার সতর্কতা: তথ্য আসার আগেই দুশ্চিন্তা উদ্ধার-অভিযান হয়ে যায়।'),
          c('“I feel anxious and annoyed. I\'ll text once and wait 10 more minutes.”', '“আমার দুশ্চিন্তা আর বিরক্তি লাগছে। একবার মেসেজ করে আরও ১০ মিনিট অপেক্ষা করি।”', 'adult',
            'Adult exit: feeling named, plan made, no spiral.',
            'অ্যাডাল্ট বেরিয়ে আসা: অনুভূতির নাম, পরিকল্পনা তৈরি, ঘূর্ণি নেই।'),
        ],
      },
      {
        prompt: { en: 'They arrive: “Traffic, sorry!” You…', bn: 'সে এলো: “জ্যাম ছিল, সরি!” তুমি…' },
        choices: [
          c('“It\'s fine…” (but stay quiet and hurt all evening)', '“ঠিক আছে…” (কিন্তু সারাসন্ধ্যা চুপ আর কষ্টে থাকো)', 'victim',
            'That looks like the Victim corner: “fine” outside, hurt inside. The need stays unspoken.',
            'মনে হচ্ছে ভিক্টিম কোণ: বাইরে “ঠিক আছে”, ভেতরে কষ্ট। প্রয়োজনটা বলা হলো না।'),
          c('“You always ruin everything.”', '“তুমি সবসময় সব নষ্ট করো।”', 'persecutor',
            'That looks like the Persecutor corner: “always” turns one event into a character trial.',
            'মনে হচ্ছে পারসিকিউটর কোণ: “সবসময়” একটা ঘটনাকে চরিত্রের বিচার বানিয়ে দেয়।'),
          c('“Forget it, let me pay for everything today.”', '“বাদ দাও, আজ সব খরচ আমিই দিই।”', 'rescuer',
            'That looks like the Rescuer corner: buying back the good mood instead of saying what you need.',
            'মনে হচ্ছে রেসকিউয়ার কোণ: প্রয়োজন না বলে ভালো মেজাজ কিনে ফেরানো।'),
          c('“I was worried. Next time a quick text helps me a lot.”', '“আমি দুশ্চিন্তায় ছিলাম। পরের বার ছোট্ট একটা মেসেজ আমাকে অনেক সাহায্য করবে।”', 'adult',
            'Adult exit: honest, kind, specific. That is the way out.',
            'অ্যাডাল্ট বেরিয়ে আসা: সৎ, সদয়, নির্দিষ্ট। এটাই বেরোনোর পথ।'),
        ],
      },
      {
        prompt: { en: 'That night you…', bn: 'সেই রাতে তুমি…' },
        choices: [
          c('Replay: “Why does this always happen to me?”', 'বারবার ভাবো: “আমার সঙ্গেই কেন সবসময় এমন হয়?”', 'victim',
            'That looks like a Victim loop at night. Gentle note: one event is not a life sentence.',
            'রাতে ভিক্টিম লুপ। নরম করে মনে রেখো: একটা ঘটনা জীবনের রায় নয়।'),
          c('Draft a long angry message, delete, redraft…', 'লম্বা রাগী মেসেজ লেখো, মোছো, আবার লেখো…', 'persecutor',
            'That looks like a Persecutor loop. If it still matters tomorrow, say it plainly and briefly.',
            'মনে হচ্ছে পারসিকিউটর লুপ। কালও গুরুত্বপূর্ণ লাগলে সহজে, ছোট করে বলো।'),
          c('Plan a surprise gift so they never feel bad.', 'অবাক উপহারের পরিকল্পনা করো যাতে সে কখনো খারাপ না ভাবে।', 'rescuer',
            'That looks like a Rescuer loop: managing their feelings again. Your feelings count too.',
            'মনে হচ্ছে রেসকিউয়ার লুপ: আবার তার অনুভূতি সামলানো। তোমার অনুভূতিও গুরুত্বপূর্ণ।'),
          c('Sleep. It was one late evening, handled.', 'ঘুমাও। একটা দেরি-করা সন্ধ্যা ছিল, সামলানো হয়েছে।', 'adult',
            'Adult exit: closed loop, rest earned.',
            'অ্যাডাল্ট বেরিয়ে আসা: লুপ বন্ধ, বিশ্রাম প্রাপ্য।'),
        ],
      },
    ],
  },
  {
    id: 'selftalk-night',
    kind: 'selftalk',
    title: { en: 'Self-talk: 2 am thoughts', bn: 'নিজের সঙ্গে কথা: রাত ২টার ভাবনা' },
    setup: {
      en: 'It is 2 am. Tomorrow has a presentation. Your mind will not slow down.',
      bn: 'রাত ২টা। কাল প্রেজেন্টেশন। মন কিছুতেই ধীর হচ্ছে না।',
    },
    trigger: { en: 'Night-time overthinking', bn: 'রাতে অতিরিক্ত ভাবনা' },
    steps: [
      {
        prompt: { en: 'The loudest inner voice says…', bn: 'সবচেয়ে জোরে ভেতরের কণ্ঠ বলছে…' },
        choices: [
          c('“You\'ll embarrass yourself. You always do.”', '“তুমি নিজেকে লজ্জায় ফেলবে। সবসময়ই ফেলো।”', 'persecutor',
            'That looks like an inner Persecutor voice: harsh, absolute, and not very accurate at 2 am.',
            'মনে হচ্ছে ভেতরের পারসিকিউটর কণ্ঠ: কড়া, চূড়ান্ত, আর রাত ২টায় খুব একটা সঠিক নয়।'),
          c('“I can\'t do this. I just can\'t.”', '“আমি এটা পারব না। কিছুতেই পারব না।”', 'victim',
            'That looks like an inner Victim voice: helpless feeling. It is a feeling, not a fact.',
            'মনে হচ্ছে ভেতরের ভিক্টিম কণ্ঠ: অসহায় অনুভূতি। এটা অনুভূতি, তথ্য নয়।'),
          c('“Quick, re-make all 20 slides perfectly now.”', '“তাড়াতাড়ি, এখনই ২০টা স্লাইড নিখুঁত করে বানাও।”', 'rescuer',
            'That looks like an inner Rescuer voice: frantic fixing to outrun fear. Exhausting.',
            'মনে হচ্ছে ভেতরের রেসকিউয়ার কণ্ঠ: ভয় থেকে পালাতে হুড়োহুড়ি করে ঠিক করা। ক্লান্তিকর।'),
          c('“I\'m anxious and tired. Sleep first; review at 8 am.”', '“আমি দুশ্চিন্তায় আছি, ক্লান্তও। আগে ঘুম; সকাল ৮টায় দেখব।”', 'adult',
            'Adult exit: kind facts and a time-bound plan.',
            'অ্যাডাল্ট বেরিয়ে আসা: সদয় তথ্য আর সময়-বাঁধা পরিকল্পনা।'),
        ],
      },
      {
        prompt: { en: 'Your body feels tense. You…', bn: 'শরীর টানটান লাগছে। তুমি…' },
        choices: [
          c('Scroll your phone for an hour to escape.', 'পালাতে এক ঘণ্টা ফোন স্ক্রল করো।', 'victim',
            'That looks like a Victim-flavoured escape: understandable, and it usually feeds the 2 am loop.',
            'ভিক্টিম ধরনের পালানো: বোঝা যায়, আর সাধারণত রাতের লুপটাই বাড়ায়।'),
          c('Scold yourself: “Why are you like this?”', 'নিজেকে বকো: “তুমি এমন কেন?”', 'persecutor',
            'That looks like the inner Persecutor voice again. Shame rarely helps sleep or presentations.',
            'মনে হচ্ছে আবার ভেতরের পারসিকিউটর কণ্ঠ। লজ্জা ঘুম বা প্রেজেন্টেশনে সাহায্য করে না।'),
          c('Get up and practise the talk 10 times perfectly.', 'উঠে ১০ বার নিখুঁতভাবে অনুশীলন করো।', 'rescuer',
            'That looks like Rescuer over-preparation: safety behaviour that costs sleep.',
            'মনে হচ্ছে রেসকিউয়ার অতিরিক্ত প্রস্তুতি: নিরাপত্তা-আচরণ, দাম ঘুম।'),
          c('Slow breaths, cool water, lights low, bed again.', 'ধীর শ্বাস, ঠান্ডা পানি, আলো কম, আবার বিছানা।', 'adult',
            'Adult exit: body first, thoughts follow.',
            'অ্যাডাল্ট বেরিয়ে আসা: আগে শরীর, ভাবনা পেছনে আসে।'),
        ],
      },
      {
        prompt: { en: 'Morning comes. You…', bn: 'সকাল হলো। তুমি…' },
        choices: [
          c('“See? I knew I\'d mess up.” (before it even starts)', '“দেখলে? জানতাম গোলমাল করব।” (শুরুর আগেই)', 'victim',
            'That looks like a Victim forecast. The day has not happened yet.',
            'মনে হচ্ছে ভিক্টিম ভবিষ্যদ্বাণী। দিনটা এখনো ঘটেনি।'),
          c('Snap at everyone at breakfast.', 'নাশতায় সবার ওপর রেগে যাও।', 'persecutor',
            'That looks like Persecutor spill-over: tired fear looking for a target.',
            'পারসিকিউটর ছড়িয়ে পড়া: ক্লান্ত ভয় লক্ষ্য খুঁজছে।'),
          c('Offer to present everyone\'s part too.', 'সবার অংশও উপস্থাপন করতে চাও।', 'rescuer',
            'That looks like the Rescuer corner again — carrying the whole group to feel safe.',
            'মনে হচ্ছে আবার রেসকিউয়ার — নিরাপদ বোধ করতে পুরো গ্রুপ বয়ে বেড়ানো।'),
          c('Eat, review once, present your part. Done is enough.', 'খাও, একবার দেখো, নিজের অংশ বলো। শেষ করাটাই যথেষ্ট।', 'adult',
            'Adult exit: enough is a complete sentence.',
            'অ্যাডাল্ট বেরিয়ে আসা: যথেষ্ট মানেই যথেষ্ট।'),
        ],
      },
    ],
  },
  {
    id: 'teacher-feedback',
    kind: 'teacher',
    title: { en: 'Teacher: pages of corrections', bn: 'শিক্ষক: পাতাজুড়ে সংশোধন' },
    setup: {
      en: 'Your assignment comes back covered in red corrections. At the end: “See me after class.”',
      bn: 'তোমার অ্যাসাইনমেন্ট ফিরে এলো লাল সংশোধনে ভরা। শেষে লেখা: “ক্লাসের পর দেখা করো।”',
    },
    trigger: { en: 'Critical feedback from a teacher', bn: 'শিক্ষকের সমালোচনামূলক মতামত' },
    steps: [
      {
        prompt: { en: 'Your first inner response is…', bn: 'তোমার প্রথম ভেতরের সাড়া…' },
        choices: [
          c('“Teachers just enjoy finding faults.”', '“শিক্ষকরা শুধু দোষ ধরতেই পছন্দ করেন।”', 'persecutor',
            'That looks like the Persecutor corner: blame protects you from the sting, but the useful parts of the feedback get lost.',
            'মনে হচ্ছে পারসিকিউটর কোণ: দোষ দিলে কষ্ট থেকে আড়াল মেলে, কিন্তু মতামতের কাজের অংশগুলো হারিয়ে যায়।'),
          c('“Some of this is fair. I will ask which two fixes matter most.”', '“এর কিছুটা ঠিক আছে। কোন দুটি সংশোধন সবচেয়ে জরুরি, জিজ্ঞেস করব।”', 'adult',
            'Adult exit: you separate the sting from the information and ask a clear question.',
            'অ্যাডাল্ট বেরিয়ে আসা: কষ্ট আর তথ্য আলাদা করে পরিষ্কার প্রশ্ন করলে।'),
          c('“I am clearly not cut out for this subject.”', '“আমি স্পষ্টতই এই বিষয়ের জন্য তৈরি নই।”', 'victim',
            'That looks like the Victim corner: one assignment becomes a verdict on your whole ability. It is one assignment.',
            'মনে হচ্ছে ভিক্টিম কোণ: একটা অ্যাসাইনমেন্ট পুরো সামর্থ্যের রায় হয়ে যায়। এটা একটা অ্যাসাইনমেন্টই।'),
          c('Offer to redo the whole assignment tonight, plus help everyone else with theirs.', 'আজ রাতেই পুরো অ্যাসাইনমেন্ট আবার করা, সঙ্গে সবারটাও সাহায্য করার প্রস্তাব দাও।', 'rescuer',
            'That looks like Rescuer energy: frantic fixing to win back approval, before you even know what is needed.',
            'মনে হচ্ছে রেসকিউয়ার শক্তি: কী দরকার জানার আগেই অনুমোদন ফিরে পেতে হুড়োহুড়ি করে ঠিক করা।'),
        ],
      },
      {
        prompt: { en: 'After class, the teacher says, “Your ideas are good; the structure needs work.” You…', bn: 'ক্লাসের পর শিক্ষক বললেন, “তোমার ভাবনা ভালো; কাঠামোতে কাজ দরকার।” তুমি…' },
        choices: [
          c('Nod silently, hearing only “not good enough”.', 'চুপচাপ মাথা নাড়ো, শুধু শুনছ “যথেষ্ট ভালো নয়”।', 'victim',
            'That looks like the Victim corner: the kind half of the sentence disappears. Noticing that filter helps.',
            'মনে হচ্ছে ভিক্টিম কোণ: বাক্যের সদয় অর্ধেকটা হারিয়ে যায়। এই ছাঁকনিটা খেয়াল করা সাহায্য করে।'),
          c('“Sorry, sorry — I will rewrite everything this weekend, promise.”', '“সরি, সরি — এই সপ্তাহান্তে সব আবার লিখব, কথা দিচ্ছি।”', 'rescuer',
            'That looks like a Rescuer move: a big promise to fix the mood, even if the weekend cannot hold it.',
            'মনে হচ্ছে রেসকিউয়ার চাল: মন ভালো করতে বড় প্রতিশ্রুতি, সপ্তাহান্তে সেটা সম্ভব না হলেও।'),
          c('“Thank you. Could you show me one paragraph that works?”', '“ধন্যবাদ। কোন অনুচ্ছেদটা ভালো হয়েছে, একটা দেখাবেন?”', 'adult',
            'Adult exit: a specific, learnable request instead of shame or blame.',
            'অ্যাডাল্ট বেরিয়ে আসা: লজ্জা বা দোষের বদলে নির্দিষ্ট, শেখা-যায় এমন অনুরোধ।'),
          c('“Well, the instructions were not clear either.”', '“আসলে নির্দেশনাও পরিষ্কার ছিল না।”', 'persecutor',
            'That looks like the Persecutor corner: the point may hold some truth, but as a counter-attack it closes the conversation.',
            'মনে হচ্ছে পারসিকিউটর কোণ: কথাটায় কিছু সত্য থাকতে পারে, কিন্তু পাল্টা আক্রমণ হিসেবে তা আলোচনা বন্ধ করে দেয়।'),
        ],
      },
      {
        prompt: { en: 'That evening, you…', bn: 'সেই সন্ধ্যায় তুমি…' },
        choices: [
          c('Message classmates offering to fix all their drafts first.', 'সহপাঠীদের মেসেজ করে আগে তাদের সবার খসড়া ঠিক করে দিতে চাও।', 'rescuer',
            'That looks like a Rescuer loop: earning your worth by fixing others while your own work waits.',
            'মনে হচ্ছে রেসকিউয়ার লুপ: নিজের কাজ অপেক্ষায় রেখে অন্যদের ঠিক করে নিজের মূল্য প্রমাণের চেষ্টা।'),
          c('Replay every red mark: “Everyone else is better.”', 'প্রতিটা লাল দাগ বারবার ভাবো: “বাকি সবাই আমার চেয়ে ভালো।”', 'victim',
            'That looks like a Victim loop at night. Corrections are information, not a ranking of people.',
            'রাতে ভিক্টিম লুপ। সংশোধন তথ্য, মানুষের র‍্যাংকিং নয়।'),
          c('Decide the teacher has it in for you, full stop.', 'সিদ্ধান্ত নাও শিক্ষক তোমার পেছনে লেগেছেন, ব্যাস।', 'persecutor',
            'That looks like a Persecutor story: a fixed motive assigned to someone else. You cannot know that — and it keeps you stuck.',
            'পারসিকিউটর গল্প: অন্যের উদ্দেশ্য নিশ্চিত ধরে নেওয়া। সেটা জানা যায় না — আর এটা তোমাকে আটকে রাখে।'),
          c('Pick the two main fixes, do one, then close the notebook.', 'দুটি প্রধান সংশোধন বেছে নাও, একটা করো, তারপর খাতা বন্ধ করো।', 'adult',
            'Adult exit: small, finished steps beat a night of replaying.',
            'অ্যাডাল্ট বেরিয়ে আসা: ছোট, শেষ-করা ধাপ বারবার ভাবার রাতের চেয়ে ভালো।'),
        ],
      },
    ],
  },
  {
    id: 'team-presentation',
    kind: 'team',
    title: { en: 'Team lead: presentation tomorrow', bn: 'দলনেতা: কাল প্রেজেন্টেশন' },
    setup: {
      en: 'You are leading the team presentation. One member has not sent their slides, another wants to redo the whole design tonight.',
      bn: 'তুমি দলের প্রেজেন্টেশনের নেতৃত্ব দিচ্ছ। একজন সদস্য স্লাইড পাঠায়নি, আরেকজন আজ রাতেই পুরো ডিজাইন বদলাতে চায়।',
    },
    trigger: { en: 'Leading a team under time pressure', bn: 'সময়ের চাপে দল চালানো' },
    steps: [
      {
        prompt: { en: 'Your first move as lead…', bn: 'নেতা হিসেবে তোমার প্রথম চাল…' },
        choices: [
          c('“Send me everything. I will rebuild all the slides myself.”', '“সব আমাকে পাঠাও। সব স্লাইড আমিই নতুন করে বানাব।”', 'rescuer',
            'That looks like a Rescuer lead: taking over feels safe, but the team learns to wait for you — and you burn out.',
            'মনে হচ্ছে রেসকিউয়ার নেতা: সব নিজের হাতে নিলে নিরাপদ লাগে, কিন্তু দল তোমার অপেক্ষা শেখে — আর তুমি ক্লান্ত হয়ে পড়ো।'),
          c('“This team cannot be trusted with anything.”', '“এই দলকে কোনো কিছুতে বিশ্বাস করা যায় না।”', 'persecutor',
            'That looks like a Persecutor lead: a label for the whole team instead of a clear next step for each person.',
            'মনে হচ্ছে পারসিকিউটর নেতা: প্রত্যেকের পরিষ্কার পরের ধাপের বদলে পুরো দলের গায়ে লেবেল।'),
          c('“We have 3 hours. Slides as they are, one design tweak only. Who sends what by 8?”', '“আমাদের ৩ ঘণ্টা আছে। স্লাইড যেমন আছে তেমনই, ডিজাইনে শুধু একটা বদল। রাত ৮টার মধ্যে কে কী পাঠাবে?”', 'adult',
            'Adult exit: limits named kindly, tasks named clearly. That is leadership off the triangle.',
            'অ্যাডাল্ট বেরিয়ে আসা: সীমা সদয়ভাবে, কাজ পরিষ্কারভাবে। এটাই ত্রিভুজের বাইরের নেতৃত্ব।'),
          c('“It will be a mess whatever I do.” Stare at the screen.', '“আমি যাই করি, গোলমাল হবেই।” স্ক্রিনের দিকে তাকিয়ে থাকো।', 'victim',
            'That looks like the Victim corner: helplessness before you have tried one clear message.',
            'মনে হচ্ছে ভিক্টিম কোণ: একটা পরিষ্কার মেসেজ চেষ্টার আগেই অসহায়ত্ব।'),
        ],
      },
      {
        prompt: { en: 'The missing member replies: “Almost done, trust me.” You…', bn: 'নিখোঁজ সদস্য লিখল: “প্রায় শেষ, বিশ্বাস করো।” তুমি…' },
        choices: [
          c('“Thanks — send a screenshot now so we can plan around it.”', '“ধন্যবাদ — এখন একটা স্ক্রিনশট পাঠাও, তাহলে সেই অনুযায়ী পরিকল্পনা করতে পারব।”', 'adult',
            'Adult exit: trust plus something concrete to plan with.',
            'অ্যাডাল্ট বেরিয়ে আসা: বিশ্বাসের সঙ্গে পরিকল্পনার জন্য নির্দিষ্ট কিছু।'),
          c('Stay up making a backup version of their part, just in case.', 'যদি লাগে ভেবে রাত জেগে তাদের অংশের ব্যাকআপ বানাও।', 'rescuer',
            'That looks like the Rescuer corner again: silent insurance that costs your sleep and hides the real problem.',
            'মনে হচ্ছে আবার রেসকিউয়ার: নীরব বীমা, দাম তোমার ঘুম, আর আসল সমস্যাটা আড়ালে থাকে।'),
          c('“Almost done means not done. Typical.”', '“প্রায় শেষ মানেই শেষ নয়। বরাবরের মতোই।”', 'persecutor',
            'That looks like the Persecutor corner: sarcasm may release pressure, but it makes honesty less likely next time.',
            'মনে হচ্ছে পারসিকিউটর কোণ: ব্যঙ্গে চাপ কমতে পারে, কিন্তু পরের বার সততা কমে যায়।'),
          c('Feel your stomach drop and say nothing at all.', 'পেটের ভেতর ধক করে ওঠে, কিছুই বলো না।', 'victim',
            'That looks like the Victim corner: the worry is real; silence leaves you carrying it alone.',
            'মনে হচ্ছে ভিক্টিম কোণ: দুশ্চিন্তাটা সত্যি; চুপ থাকলে একাই বয়ে বেড়াতে হয়।'),
        ],
      },
      {
        prompt: { en: 'The presentation goes fine. Afterwards you…', bn: 'প্রেজেন্টেশন ভালোই হলো। তারপর তুমি…' },
        choices: [
          c('“No one noticed how much I carried.”', '“আমি কতটা বয়ে বেড়ালাম, কেউ খেয়ালই করল না।”', 'victim',
            'The Rescuer-to-Victim switch: carrying silently, then feeling unseen. Naming needs earlier breaks it.',
            'রেসকিউয়ার থেকে ভিক্টিমে বদল: চুপচাপ বয়ে বেড়ানো, তারপর অদেখা লাগা। আগে প্রয়োজন বললে এই লুপ ভাঙে।'),
          c('Thank the team, note one thing to plan earlier next time, rest.', 'দলকে ধন্যবাদ দাও, পরের বার আগে পরিকল্পনার একটা বিষয় লিখে রাখো, বিশ্রাম নাও।', 'adult',
            'Adult exit: credit shared, lesson kept, loop closed.',
            'অ্যাডাল্ট বেরিয়ে আসা: কৃতিত্ব ভাগ, শিক্ষা রাখা, লুপ বন্ধ।'),
          c('Volunteer to lead and build the next project entirely too.', 'পরের প্রজেক্টের নেতৃত্ব আর পুরো কাজটাও নিজে করতে চাও।', 'rescuer',
            'That looks like a Rescuer loop: being needed feels good — until it is the only way you feel valued.',
            'মনে হচ্ছে রেসকিউয়ার লুপ: দরকারি বোধ ভালো লাগে — যতক্ষণ না সেটাই মূল্যবান বোধের একমাত্র পথ হয়।'),
          c('Send a list of everyone’s mistakes to the group chat.', 'গ্রুপ চ্যাটে সবার ভুলের তালিকা পাঠাও।', 'persecutor',
            'That looks like a Persecutor payoff: a score-settling list after a fine result keeps the triangle warm.',
            'মনে হচ্ছে পারসিকিউটর পরিণতি: ভালো ফলাফলের পর হিসাব মেলানোর তালিকা ত্রিভুজটা গরম রাখে।'),
        ],
      },
    ],
  },
  {
    id: 'social-feed',
    kind: 'social',
    title: { en: 'Social media: everyone is ahead', bn: 'সোশ্যাল মিডিয়া: সবাই এগিয়ে' },
    setup: {
      en: 'Scrolling at night, you see friends celebrating jobs, trips and achievements. Your own day suddenly feels small.',
      bn: 'রাতে স্ক্রল করতে করতে বন্ধুদের চাকরি, ভ্রমণ আর সাফল্যের উদ্‌যাপন দেখছ। নিজের দিনটা হঠাৎ ছোট লাগছে।',
    },
    trigger: { en: 'Comparing yourself on social media', bn: 'সোশ্যাল মিডিয়ায় নিজেকে তুলনা করা' },
    steps: [
      {
        prompt: { en: 'The thought that lands first…', bn: 'প্রথমে যে ভাবনাটা আসে…' },
        choices: [
          c('“Everyone is moving forward except me.”', '“আমি ছাড়া সবাই এগিয়ে যাচ্ছে।”', 'victim',
            'That looks like the Victim corner: a highlight reel becomes proof about your whole life. It is a selected slice, not the whole.',
            'মনে হচ্ছে ভিক্টিম কোণ: সেরা মুহূর্তের ঝলক পুরো জীবনের প্রমাণ হয়ে যায়। এটা বাছাই করা অংশ, পুরোটা নয়।'),
          c('“They are all just showing off.”', '“ওরা সবাই শুধু দেখাচ্ছে।”', 'persecutor',
            'That looks like the Persecutor corner: putting others down to lift the ache. The ache usually stays.',
            'মনে হচ্ছে পারসিকিউটর কোণ: কষ্ট কমাতে অন্যদের ছোট করা। কষ্টটা সাধারণত থেকেই যায়।'),
          c('Message three friends long supportive paragraphs so they know you are happy for them.', 'তিন বন্ধুকে লম্বা সহায়ক অনুচ্ছেদ লেখো, যাতে তারা বোঝে তুমি তাদের জন্য খুশি।', 'rescuer',
            'That looks like a Rescuer move: managing how you appear in everyone’s feelings instead of tending your own.',
            'মনে হচ্ছে রেসকিউয়ার চাল: নিজের অনুভূতি দেখার বদলে সবার মনে তোমার ছবি সামলানো।'),
          c('“I feel envious and tired. That is information, not a verdict. Phone down.”', '“আমার হিংসা আর ক্লান্তি লাগছে। এটা তথ্য, রায় নয়। ফোনটা রাখি।”', 'adult',
            'Adult exit: feeling named without shame, one small boundary set.',
            'অ্যাডাল্ট বেরিয়ে আসা: লজ্জা ছাড়া অনুভূতির নাম, একটা ছোট সীমা।'),
        ],
      },
      {
        prompt: { en: 'A friend posts an outing you were not invited to. You…', bn: 'এক বন্ধু এমন আড্ডার ছবি দিল যেখানে তুমি ডাক পাওনি। তুমি…' },
        choices: [
          c('“Of course. Nobody thinks of me.”', '“অবশ্যই। কেউ আমার কথা ভাবে না।”', 'victim',
            'That looks like the Victim corner: one photo, one story — and the story may not be the true one.',
            'মনে হচ্ছে ভিক্টিম কোণ: একটা ছবি, একটা গল্প — আর গল্পটা সত্যি নাও হতে পারে।'),
          c('Comment something sharp and call it a joke.', 'কড়া কিছু মন্তব্য করে সেটাকে মজা বলো।', 'persecutor',
            'That looks like the Persecutor corner: the hurt comes out sideways. Plain words work better than sharp jokes.',
            'মনে হচ্ছে পারসিকিউটর কোণ: কষ্টটা আড়াআড়ি বেরিয়ে আসে। কড়া মজার চেয়ে সহজ কথা ভালো কাজ করে।'),
          c('“That looked fun. I would love to join next time — keep me in mind?”', '“দেখে মজা লেগেছে। পরের বার যেতে চাই — আমাকে মনে রেখো?”', 'adult',
            'Adult exit: a direct, kind request instead of guessing and sulking.',
            'অ্যাডাল্ট বেরিয়ে আসা: অনুমান আর অভিমানের বদলে সরাসরি, সদয় অনুরোধ।'),
          c('Organise a bigger outing for everyone this weekend, whatever it costs you.', 'এই সপ্তাহান্তে সবার জন্য আরও বড় আড্ডার আয়োজন করো, তোমার যত খরচই হোক।', 'rescuer',
            'That looks like a Rescuer move: buying belonging with effort and money you may not have to spare.',
            'মনে হচ্ছে রেসকিউয়ার চাল: বাড়তি পরিশ্রম আর খরচ দিয়ে অন্তর্ভুক্তি কেনার চেষ্টা।'),
        ],
      },
      {
        prompt: { en: 'Before sleep, you…', bn: 'ঘুমের আগে তুমি…' },
        choices: [
          c('Keep scrolling profiles to measure yourself against them.', 'নিজেকে মাপতে প্রোফাইল স্ক্রল করতেই থাকো।', 'victim',
            'That looks like a Victim loop: the measuring never ends, because the feed never does.',
            'মনে হচ্ছে ভিক্টিম লুপ: মাপা শেষ হয় না, কারণ ফিডও শেষ হয় না।'),
          c('Write one true line about your own week, then sleep.', 'নিজের সপ্তাহ নিয়ে একটা সত্যি লাইন লিখে ঘুমাও।', 'adult',
            'Adult exit: your own week, in your own words, at its real size.',
            'অ্যাডাল্ট বেরিয়ে আসা: নিজের সপ্তাহ, নিজের কথায়, তার আসল আকারে।'),
          c('Mute everyone angrily and draft a goodbye post.', 'রেগে সবাইকে মিউট করে বিদায়ী পোস্টের খসড়া লেখো।', 'persecutor',
            'That looks like a Persecutor loop: a dramatic exit instead of a quiet boundary. Muting quietly is fine; the anger draft is the game.',
            'মনে হচ্ছে পারসিকিউটর লুপ: শান্ত সীমার বদলে নাটকীয় বিদায়। চুপচাপ মিউট ঠিক আছে; রাগী খসড়াটাই খেলা।'),
          c('Stay up replying to everyone’s posts so no one feels ignored.', 'কেউ অবহেলিত না ভাবে, তাই রাত জেগে সবার পোস্টে উত্তর দাও।', 'rescuer',
            'That looks like a Rescuer loop: tending everyone’s feelings online while your sleep waits.',
            'মনে হচ্ছে রেসকিউয়ার লুপ: ঘুম অপেক্ষায় রেখে অনলাইনে সবার অনুভূতি সামলানো।'),
        ],
      },
    ],
  },
  {
    id: 'money-ask',
    kind: 'money',
    title: { en: 'Money: the loan you cannot afford', bn: 'টাকা: যে ধার দেওয়া সম্ভব নয়' },
    setup: {
      en: 'A friend asks to borrow an amount that would leave your own month very tight. They sound stressed.',
      bn: 'এক বন্ধু এমন পরিমাণ ধার চাইল যা দিলে তোমার নিজের মাসটা খুব টানটান হয়ে যাবে। তাকে চাপে থাকা মনে হচ্ছে।',
    },
    trigger: { en: 'Being asked for money you cannot spare', bn: 'ছাড়া সম্ভব নয় এমন টাকা চাওয়া' },
    steps: [
      {
        prompt: { en: 'Your first impulse…', bn: 'তোমার প্রথম ইচ্ছা…' },
        choices: [
          c('Send the full amount now, worry about your month later.', 'এখনই পুরো টাকা পাঠিয়ে দাও, নিজের মাস নিয়ে পরে ভাববে।', 'rescuer',
            'That looks like the Rescuer corner: rescuing their stress by quietly taking it into your own month.',
            'মনে হচ্ছে রেসকিউয়ার কোণ: তাদের চাপ নিজের মাসে চুপচাপ নিয়ে তাদের উদ্ধার করা।'),
          c('“People only remember me when they need money.”', '“মানুষ আমাকে শুধু টাকার দরকারেই মনে করে।”', 'victim',
            'That looks like the Victim corner: one request becomes a story about your whole worth to people.',
            'মনে হচ্ছে ভিক্টিম কোণ: একটা অনুরোধ মানুষের কাছে তোমার পুরো মূল্যের গল্প হয়ে যায়।'),
          c('“I care about you, and I cannot lend that much. I can do a smaller part, or help you plan.”', '“তোমার কথা ভাবি, কিন্তু এতটা ধার দিতে পারব না। ছোট একটা অংশ পারি, বা পরিকল্পনায় সাহায্য করতে পারি।”', 'adult',
            'Adult exit: care and limit in the same sentence. Both can be true.',
            'অ্যাডাল্ট বেরিয়ে আসা: একই বাক্যে যত্ন আর সীমা। দুটোই সত্যি হতে পারে।'),
          c('“You should manage your money better.”', '“তোমার টাকা আরও ভালোভাবে সামলানো উচিত।”', 'persecutor',
            'That looks like the Persecutor corner: a lecture instead of a plain no. A kind no needs no lecture.',
            'মনে হচ্ছে পারসিকিউটর কোণ: সহজ না-এর বদলে উপদেশ। সদয় না-এর জন্য উপদেশ লাগে না।'),
        ],
      },
      {
        prompt: { en: 'They say, “Please, you are my only hope.” You…', bn: 'সে বলল, “প্লিজ, তুমিই আমার একমাত্র ভরসা।” তুমি…' },
        choices: [
          c('Feel guilty and transfer more than you planned.', 'অপরাধবোধে পরিকল্পনার চেয়ে বেশি পাঠিয়ে দাও।', 'rescuer',
            'That looks like the Rescuer corner again: guilt is doing the deciding, not your budget.',
            'মনে হচ্ছে আবার রেসকিউয়ার কোণ: সিদ্ধান্ত নিচ্ছে অপরাধবোধ, তোমার বাজেট নয়।'),
          c('“My answer stays the same, and I am still here as your friend.”', '“আমার উত্তর একই থাকছে, আর বন্ধু হিসেবে আমি আছি।”', 'adult',
            'Adult exit: the boundary holds without the friendship being withdrawn.',
            'অ্যাডাল্ট বেরিয়ে আসা: বন্ধুত্ব তুলে না নিয়েই সীমাটা থাকে।'),
          c('Stop replying and feel awful about it all day.', 'উত্তর দেওয়া বন্ধ করে সারাদিন খারাপ লাগায় থাকো।', 'victim',
            'That looks like the Victim corner: avoiding the hard sentence, then carrying the guilt anyway.',
            'মনে হচ্ছে ভিক্টিম কোণ: কঠিন বাক্যটা এড়ানো, তারপরও অপরাধবোধ বয়ে বেড়ানো।'),
          c('“Do not put that pressure on me. That is unfair.”', '“আমার ওপর এই চাপ দিও না। এটা অন্যায়।”', 'persecutor',
            'That looks like the Persecutor corner: the boundary is fair; the attack makes it harder for both of you.',
            'মনে হচ্ছে পারসিকিউটর কোণ: সীমাটা ঠিক; আক্রমণ দুজনের জন্যই কঠিন করে তোলে।'),
        ],
      },
      {
        prompt: { en: 'Later that week, you…', bn: 'সেই সপ্তাহের পরে তুমি…' },
        choices: [
          c('Check your balance hourly, resenting everyone quietly.', 'ঘণ্টায় ঘণ্টায় ব্যালেন্স দেখো, চুপচাপ সবার ওপর বিরক্ত হও।', 'victim',
            'That looks like a Victim payoff: the silent cost of a rescue nobody asked you to make at that size.',
            'ভিক্টিম পরিণতি: ওই পরিমাণে কেউ না চাওয়া উদ্ধারের নীরব দাম।'),
          c('Offer to pay for their next few meals too, unasked.', 'না চাইতেই তাদের পরের কয়েক বেলার খাবারের খরচও দিতে চাও।', 'rescuer',
            'That looks like a Rescuer loop: still fixing, still unasked. Your care is real; so is your limit.',
            'মনে হচ্ছে রেসকিউয়ার লুপ: এখনো ঠিক করা, এখনো না চাইতে। তোমার যত্ন সত্যি; সীমাটাও সত্যি।'),
          c('Note what you can and cannot lend, so next time is calmer.', 'কতটা ধার দিতে পারো আর পারো না লিখে রাখো, যাতে পরের বার শান্ত থাকা যায়।', 'adult',
            'Adult exit: a decision made in calm, ready for the next hard moment.',
            'অ্যাডাল্ট বেরিয়ে আসা: শান্ত সময়ে নেওয়া সিদ্ধান্ত, পরের কঠিন মুহূর্তের জন্য তৈরি।'),
          c('Tell mutual friends how irresponsible they are with money.', 'পরিচিত বন্ধুদের বলো সে টাকার ব্যাপারে কতটা দায়িত্বহীন।', 'persecutor',
            'That looks like a Persecutor loop: talking about them instead of with them keeps the triangle spinning.',
            'মনে হচ্ছে পারসিকিউটর লুপ: তাদের সঙ্গে না বলে তাদের নিয়ে বলা ত্রিভুজ ঘোরাতে থাকে।'),
        ],
      },
    ],
  },
  {
    id: 'health-worry',
    kind: 'health',
    title: { en: 'Health worry: searching symptoms', bn: 'স্বাস্থ্য-দুশ্চিন্তা: লক্ষণ খোঁজা' },
    setup: {
      en: 'Your heart has felt fast a few times today. At midnight you are searching symptoms online, and every result sounds frightening.',
      bn: 'আজ কয়েকবার বুক ধড়ফড় করেছে। মধ্যরাতে অনলাইনে লক্ষণ খুঁজছ, আর প্রতিটা ফলাফলই ভয়ংকর শোনাচ্ছে।',
    },
    trigger: { en: 'Worrying about a body sensation', bn: 'শরীরের অনুভূতি নিয়ে দুশ্চিন্তা' },
    steps: [
      {
        prompt: { en: 'The loudest thought is…', bn: 'সবচেয়ে জোরে ভাবনাটা…' },
        choices: [
          c('“Something is seriously wrong and no one will take it seriously.”', '“গুরুতর কিছু হয়েছে, আর কেউ এটা গুরুত্ব দেবে না।”', 'victim',
            'That looks like the Victim corner: fear plus feeling unheard. The fear deserves care, not a midnight verdict.',
            'মনে হচ্ছে ভিক্টিম কোণ: ভয়ের সঙ্গে অবহেলিত লাগা। ভয়টা যত্ন পাওয়ার যোগ্য, মধ্যরাতের রায় নয়।'),
          c('“Why is my body like this? I hate it.”', '“আমার শরীর এমন কেন? এটা আমার একদম পছন্দ নয়।”', 'persecutor',
            'That looks like an inner Persecutor voice: attacking your own body rarely calms it. Your body is on your side.',
            'মনে হচ্ছে ভেতরের পারসিকিউটর কণ্ঠ: নিজের শরীরকে আক্রমণ করলে তা শান্ত হয় না। তোমার শরীর তোমার পক্ষেই আছে।'),
          c('Keep searching for hours to find the one reassuring answer.', 'একটা আশ্বস্ত করা উত্তর খুঁজতে ঘণ্টার পর ঘণ্টা খুঁজতেই থাকো।', 'rescuer',
            'That looks like Rescuer-style fixing turned inward: searching to rescue yourself from uncertainty. It usually feeds the worry.',
            'নিজের দিকে ঘোরানো রেসকিউয়ার ধরনের ঠিক করা: অনিশ্চয়তা থেকে নিজেকে উদ্ধার করতে খোঁজা। এটা সাধারণত দুশ্চিন্তাই বাড়ায়।'),
          c('“I am scared. I will note what I feel, rest, and get proper medical advice if it continues or worries me.”', '“আমার ভয় লাগছে। যা অনুভব করছি লিখে রাখব, বিশ্রাম নেব, আর এটা চলতে থাকলে বা দুশ্চিন্তা হলে ঠিকমতো চিকিৎসা-পরামর্শ নেব।”', 'adult',
            'Adult exit: fear named, facts noted, real help planned instead of midnight searching.',
            'অ্যাডাল্ট বেরিয়ে আসা: ভয়ের নাম, তথ্য লেখা, মধ্যরাতের খোঁজার বদলে আসল সাহায্যের পরিকল্পনা।'),
        ],
      },
      {
        prompt: { en: 'A family member says, “It is probably just stress.” You…', bn: 'পরিবারের একজন বললেন, “সম্ভবত শুধু চাপের কারণে।” তুমি…' },
        choices: [
          c('“You never believe me about anything.”', '“তোমরা কোনো ব্যাপারেই আমাকে বিশ্বাস করো না।”', 'persecutor',
            'That looks like the Persecutor corner: the need to be believed is real; the “never” turns it into a fight.',
            'মনে হচ্ছে পারসিকিউটর কোণ: বিশ্বাস পাওয়ার প্রয়োজন সত্যি; “কখনোই না” সেটাকে ঝগড়া বানায়।'),
          c('Go quiet and keep worrying alone.', 'চুপ করে একাই দুশ্চিন্তা করতে থাকো।', 'victim',
            'That looks like the Victim corner: unspoken worry grows heavier, not lighter.',
            'মনে হচ্ছে ভিক্টিম কোণ: না-বলা দুশ্চিন্তা হালকা নয়, ভারী হয়।'),
          c('“Maybe. I still want to get it checked if it happens again — will you come with me?”', '“হতে পারে। আবার হলে আমি তবু পরীক্ষা করাতে চাই — তুমি সঙ্গে যাবে?”', 'adult',
            'Adult exit: you ask directly for company and care. Asking is allowed.',
            'অ্যাডাল্ট বেরিয়ে আসা: সরাসরি সঙ্গ আর যত্ন চাইলে। চাওয়া একদম ঠিক আছে।'),
          c('Start checking everyone else’s health instead, booking their appointments first.', 'বরং সবার স্বাস্থ্য দেখতে শুরু করো, আগে তাদের অ্যাপয়েন্টমেন্ট ঠিক করো।', 'rescuer',
            'That looks like a Rescuer move: caring for everyone else’s body while yours waits for attention.',
            'মনে হচ্ছে রেসকিউয়ার চাল: নিজের শরীর অপেক্ষায় রেখে সবার শরীরের যত্ন নেওয়া।'),
        ],
      },
      {
        prompt: { en: 'The next morning, you…', bn: 'পরদিন সকালে তুমি…' },
        choices: [
          c('Search the same symptoms again before breakfast.', 'নাশতার আগেই একই লক্ষণ আবার খোঁজো।', 'rescuer',
            'That looks like a Rescuer loop: more searching, same uncertainty. A professional can answer what a search page cannot.',
            'মনে হচ্ছে রেসকিউয়ার লুপ: আরও খোঁজা, একই অনিশ্চয়তা। খোঁজার পেজ যা পারে না, পেশাদার তা বলতে পারেন।'),
          c('Eat, note how today feels, and book a check-up if the worry is still there.', 'খাও, আজ কেমন লাগছে লিখে রাখো, দুশ্চিন্তা থাকলে পরীক্ষার সময় নাও।', 'adult',
            'Adult exit: body cared for, worry answered with a real step.',
            'অ্যাডাল্ট বেরিয়ে আসা: শরীরের যত্ন, আসল ধাপে দুশ্চিন্তার উত্তর।'),
          c('“See, I knew I would feel bad again.” (watching for it all day)', '“দেখলে, জানতাম আবার খারাপ লাগবে।” (সারাদিন সেটার অপেক্ষায় থাকো)', 'victim',
            'That looks like the Victim corner: scanning for the sensation all day keeps the alarm switched on.',
            'মনে হচ্ছে ভিক্টিম কোণ: সারাদিন অনুভূতিটা খুঁজলে সতর্কতাটা চালুই থাকে।'),
          c('Snap at anyone who asks how you are.', 'কেমন আছো জিজ্ঞেস করলেই রেগে যাও।', 'persecutor',
            'That looks like Persecutor spill-over: fear looking for a target. A plain “I am worried today” works better.',
            'পারসিকিউটর ছড়িয়ে পড়া: ভয় লক্ষ্য খুঁজছে। সহজ “আজ দুশ্চিন্তা লাগছে” ভালো কাজ করে।'),
        ],
      },
    ],
  },
  {
    id: 'exam-eve',
    kind: 'exam',
    title: { en: 'Exam: one week, huge syllabus', bn: 'পরীক্ষা: এক সপ্তাহ, বিশাল সিলেবাস' },
    setup: {
      en: 'The exam is in seven days. The syllabus looks endless and your last mock score was low.',
      bn: 'পরীক্ষার বাকি সাত দিন। সিলেবাস শেষহীন লাগছে, আর শেষ মক পরীক্ষার নম্বর কম ছিল।',
    },
    trigger: { en: 'Exam pressure and a low mock score', bn: 'পরীক্ষার চাপ আর কম মক নম্বর' },
    steps: [
      {
        prompt: { en: 'Your first inner response is…', bn: 'তোমার প্রথম ভেতরের সাড়া…' },
        choices: [
          c('“There is no point. I will fail anyway.”', '“লাভ নেই। যাই হোক ফেল করব।”', 'victim',
            'That looks like the Victim corner: the result decided before the week has even happened.',
            'মনে হচ্ছে ভিক্টিম কোণ: সপ্তাহটা ঘটার আগেই ফলাফল ঠিক করে ফেলা।'),
          c('“Seven days is enough for the important chapters. One chapter today.”', '“গুরুত্বপূর্ণ অধ্যায়গুলোর জন্য সাত দিন যথেষ্ট। আজ একটা অধ্যায়।”', 'adult',
            'Adult exit: the whole mountain becomes one chapter, today.',
            'অ্যাডাল্ট বেরিয়ে আসা: পুরো পাহাড়টা আজকের একটা অধ্যায় হয়ে যায়।'),
          c('Make colour-coded notes for the whole class group first.', 'আগে পুরো ক্লাস গ্রুপের জন্য রঙিন নোট বানাও।', 'rescuer',
            'That looks like a Rescuer move: helping everyone study while your own revision waits.',
            'মনে হচ্ছে রেসকিউয়ার চাল: নিজের পড়া অপেক্ষায় রেখে সবাইকে পড়তে সাহায্য করা।'),
          c('“The teacher set an impossible syllabus on purpose.”', '“শিক্ষক ইচ্ছে করে অসম্ভব সিলেবাস দিয়েছেন।”', 'persecutor',
            'That looks like the Persecutor corner: blame may feel true, but it does not open the book.',
            'মনে হচ্ছে পারসিকিউটর কোণ: দোষ সত্যি লাগতে পারে, কিন্তু তা বই খোলে না।'),
        ],
      },
      {
        prompt: { en: 'A friend says, “I finished revising twice already.” You…', bn: 'এক বন্ধু বলল, “আমি ইতিমধ্যে দুবার রিভিশন শেষ করেছি।” তুমি…' },
        choices: [
          c('“Of course. Everyone is ahead of me.”', '“অবশ্যই। সবাই আমার এগিয়ে।”', 'victim',
            'That looks like the Victim corner: their pace becomes your verdict. Your plan is still yours.',
            'মনে হচ্ছে ভিক্টিম কোণ: তাদের গতি তোমার রায় হয়ে যায়। তোমার পরিকল্পনা তোমারই।'),
          c('Offer to quiz them for two hours instead of studying.', 'নিজে না পড়ে দুই ঘণ্টা তাদের প্রশ্ন ধরতে চাও।', 'rescuer',
            'That looks like the Rescuer corner again: their preparation grows, yours waits, resentment may follow.',
            'মনে হচ্ছে আবার রেসকিউয়ার: তাদের প্রস্তুতি বাড়ে, তোমারটা অপেক্ষা করে, পরে বিরক্তি আসতে পারে।'),
          c('“Good for you. I am on chapter three — back to it.”', '“ভালো তো। আমি তৃতীয় অধ্যায়ে আছি — ফিরে যাই।”', 'adult',
            'Adult exit: their news heard, your plan kept, no spiral.',
            'অ্যাডাল্ট বেরিয়ে আসা: তাদের খবর শুনলে, নিজের পরিকল্পনা রাখলে, ঘূর্ণি নেই।'),
          c('“Must be nice having an easy life.”', '“সহজ জীবন থাকলে ভালোই লাগে নিশ্চয়ই।”', 'persecutor',
            'That looks like the Persecutor corner: envy coming out as a jab. Envy named plainly hurts less.',
            'মনে হচ্ছে পারসিকিউটর কোণ: হিংসা খোঁচা হয়ে বেরোয়। হিংসার নাম সহজে বললে কষ্ট কমে।'),
        ],
      },
      {
        prompt: { en: 'The night before the exam, you…', bn: 'পরীক্ষার আগের রাতে তুমি…' },
        choices: [
          c('Stay up all night re-reading everything, perfectly.', 'সারারাত জেগে সবকিছু নিখুঁতভাবে আবার পড়ো।', 'rescuer',
            'That looks like Rescuer-style over-fixing: frantic safety behaviour that costs the sleep your memory needs.',
            'রেসকিউয়ার ধরনের অতিরিক্ত ঠিক করা: হুড়োহুড়ির নিরাপত্তা-আচরণ, দাম স্মৃতির দরকারি ঘুম।'),
          c('Light revision, bag ready, lights out at a sane hour.', 'হালকা রিভিশন, ব্যাগ তৈরি, ঠিক সময়ে আলো বন্ধ।', 'adult',
            'Adult exit: enough preparation, protected rest. Done is enough.',
            'অ্যাডাল্ট বেরিয়ে আসা: যথেষ্ট প্রস্তুতি, সুরক্ষিত বিশ্রাম। শেষ করাটাই যথেষ্ট।'),
          c('Lie awake listing everything you do not know.', 'শুয়ে শুয়ে যা জানো না তার তালিকা করো।', 'victim',
            'That looks like a Victim loop: the unknown list always looks longer at night.',
            'মনে হচ্ছে ভিক্টিম লুপ: না-জানার তালিকা রাতে সবসময় লম্বা লাগে।'),
          c('Blame the whole system to anyone who will listen.', 'যে শুনবে তাকেই পুরো ব্যবস্থাকে দোষ দাও।', 'persecutor',
            'That looks like a Persecutor loop: the system may deserve criticism — tonight, rest serves you more.',
            'মনে হচ্ছে পারসিকিউটর লুপ: ব্যবস্থার সমালোচনা প্রাপ্য হতে পারে — আজ রাতে বিশ্রাম তোমার বেশি কাজে লাগবে।'),
        ],
      },
    ],
  },
  {
    id: 'roommate-mess',
    kind: 'roommate',
    title: { en: 'Roommate: dishes and noise', bn: 'রুমমেট: বাসন আর শব্দ' },
    setup: {
      en: 'Your roommate leaves dishes in the sink again and plays music late while you try to sleep.',
      bn: 'রুমমেট আবার সিংকে বাসন রেখেছে, আর তুমি ঘুমাতে চাইলে দেরি করে গান বাজায়।',
    },
    trigger: { en: 'Shared-space friction at home', bn: 'বাসায় ভাগ করা জায়গা নিয়ে টানাপোড়েন' },
    steps: [
      {
        prompt: { en: 'You see the sink. Your first move…', bn: 'সিংকটা দেখলে। তোমার প্রথম চাল…' },
        choices: [
          c('Wash everything silently, fuming inside.', 'ভেতরে রাগ চেপে চুপচাপ সব ধুয়ে ফেলো।', 'rescuer',
            'That looks like the Rescuer corner: fixing it silently, then resenting it silently. The pattern stays.',
            'মনে হচ্ছে রেসকিউয়ার কোণ: চুপচাপ ঠিক করা, তারপর চুপচাপ বিরক্ত হওয়া। প্যাটার্নটা থেকেই যায়।'),
          c('“You are impossible to live with.”', '“তোমার সঙ্গে থাকা অসম্ভব।”', 'persecutor',
            'That looks like the Persecutor corner: a verdict on the person instead of a request about dishes.',
            'মনে হচ্ছে পারসিকিউটর কোণ: বাসন নিয়ে অনুরোধের বদলে মানুষটার ওপর রায়।'),
          c('“I will just live with it. Nothing I say matters.”', '“এভাবেই থাকব। আমি বললে কিছুই হয় না।”', 'victim',
            'That looks like the Victim corner: the need is real and reasonable — it just has not been said plainly yet.',
            'মনে হচ্ছে ভিক্টিম কোণ: প্রয়োজনটা সত্যি আর যুক্তিসংগত — শুধু এখনো সহজে বলা হয়নি।'),
          c('“Could we split dishes — you wash yours by night? It helps me sleep calm.”', '“বাসন ভাগ করে নিতে পারি — রাতের মধ্যে তোমারটা ধুয়ে রাখবে? তাহলে আমি শান্তিতে ঘুমাতে পারি।”', 'adult',
            'Adult exit: specific request, reason given, no verdict on anyone.',
            'অ্যাডাল্ট বেরিয়ে আসা: নির্দিষ্ট অনুরোধ, কারণ বলা, কারো ওপর রায় নয়।'),
        ],
      },
      {
        prompt: { en: 'At midnight the music starts again. You…', bn: 'মধ্যরাতে আবার গান শুরু হলো। তুমি…' },
        choices: [
          c('Knock gently: “I have an early class. Headphones after 11?”', 'নরম করে দরজায় টোকা দাও: “আমার সকালে ক্লাস। ১১টার পর হেডফোন?”', 'adult',
            'Adult exit: plain, kind, specific. Boundaries can sound like this.',
            'অ্যাডাল্ট বেরিয়ে আসা: সহজ, সদয়, নির্দিষ্ট। সীমা এমন শোনাতে পারে।'),
          c('Bang on the wall and shout.', 'দেয়ালে ধাক্কা দিয়ে চিৎকার করো।', 'persecutor',
            'That looks like the Persecutor corner: the sleep need is fair; the shout starts a second problem.',
            'মনে হচ্ছে পারসিকিউটর কোণ: ঘুমের প্রয়োজন ঠিক; চিৎকার দ্বিতীয় সমস্যা শুরু করে।'),
          c('Lie awake, exhausted, saying nothing again.', 'ক্লান্ত হয়ে জেগে থাকো, আবার কিছুই বলো না।', 'victim',
            'That looks like the Victim corner: another night of unspoken need. It counts, even at midnight.',
            'মনে হচ্ছে ভিক্টিম কোণ: না-বলা প্রয়োজনের আরেকটা রাত। মধ্যরাতেও এটা গুরুত্বপূর্ণ।'),
          c('Get up and make them tea so the mood stays friendly.', 'মন ভালো রাখতে উঠে তাদের চা বানিয়ে দাও।', 'rescuer',
            'That looks like a Rescuer move: buying peace with service instead of asking for quiet.',
            'মনে হচ্ছে রেসকিউয়ার চাল: শান্তি চাওয়ার বদলে সেবা দিয়ে শান্তি কেনা।'),
        ],
      },
      {
        prompt: { en: 'A week later, things are a bit better. You…', bn: 'এক সপ্তাহ পর, অবস্থা একটু ভালো। তুমি…' },
        choices: [
          c('“Thanks for the headphones. This works for me.”', '“হেডফোনের জন্য ধন্যবাদ। এটা আমার জন্য কাজ করছে।”', 'adult',
            'Adult exit: noticing what works keeps the calm pattern alive.',
            'অ্যাডাল্ট বেরিয়ে আসা: কী কাজ করছে খেয়াল করলে শান্ত প্যাটার্নটা টিকে থাকে।'),
          c('Wait for the next mistake to prove nothing ever changes.', 'পরের ভুলের অপেক্ষা করো, প্রমাণ করতে যে কিছুই বদলায় না।', 'victim',
            'That looks like a Victim loop: scanning for proof of the old story, even as things improve.',
            'মনে হচ্ছে ভিক্টিম লুপ: অবস্থা ভালো হলেও পুরনো গল্পের প্রমাণ খোঁজা।'),
          c('Start cleaning their side of the room too, unasked.', 'না চাইতেই ঘরের তাদের দিকটাও পরিষ্কার করতে শুরু করো।', 'rescuer',
            'That looks like a Rescuer loop: peace kept by doing more and more. The agreement was enough.',
            'মনে হচ্ছে রেসকিউয়ার লুপ: আরও বেশি করে শান্তি রাখা। চুক্তিটাই যথেষ্ট ছিল।'),
          c('Remind them weekly of every past dish, just in case.', 'যদি লাগে ভেবে প্রতি সপ্তাহে পুরনো প্রতিটা বাসনের কথা মনে করাও।', 'persecutor',
            'That looks like a Persecutor loop: old scores replayed keep both of you on the triangle.',
            'মনে হচ্ছে পারসিকিউটর লুপ: পুরনো হিসাব বারবার তুললে দুজনই ত্রিভুজে থাকো।'),
        ],
      },
    ],
  },
  {
    id: 'online-comment',
    kind: 'online',
    title: { en: 'Online comment: the harsh reply', bn: 'অনলাইন মন্তব্য: কড়া উত্তর' },
    setup: {
      en: 'You shared a project you worked hard on. The first comment is harsh: “This is useless.”',
      bn: 'অনেক পরিশ্রমের একটা প্রজেক্ট শেয়ার করলে। প্রথম মন্তব্যটাই কড়া: “এটা অকেজো।”',
    },
    trigger: { en: 'A harsh comment on your work', bn: 'তোমার কাজে কড়া মন্তব্য' },
    steps: [
      {
        prompt: { en: 'Your first inner response is…', bn: 'তোমার প্রথম ভেতরের সাড়া…' },
        choices: [
          c('“They are right. I should delete everything.”', '“ও ঠিকই বলেছে। সব মুছে ফেলা উচিত।”', 'victim',
            'That looks like the Victim corner: one stranger’s sentence outweighs weeks of your work. It does not have to.',
            'মনে হচ্ছে ভিক্টিম কোণ: অচেনা একজনের বাক্য সপ্তাহের পরিশ্রমের চেয়ে ভারী হয়ে যায়। তা হতেই হবে না।'),
          c('Reply with something sharper to win the thread.', 'থ্রেড জিততে আরও কড়া উত্তর দাও।', 'persecutor',
            'That looks like the Persecutor corner: winning the thread rarely heals the sting — and the thread grows.',
            'মনে হচ্ছে পারসিকিউটর কোণ: থ্রেড জিতলে কষ্ট কমে না — থ্রেডটাই বড় হয়।'),
          c('“That stings. Is there a specific part you found weak?” — or simply close the app.', '“কষ্ট লাগল। কোন অংশটা দুর্বল লেগেছে?” — অথবা শুধু অ্যাপটা বন্ধ করো।', 'adult',
            'Adult exit: ask for specifics, or walk away. Both are off the triangle.',
            'অ্যাডাল্ট বেরিয়ে আসা: নির্দিষ্ট করে জানতে চাওয়া, বা সরে যাওয়া। দুটোই ত্রিভুজের বাইরে।'),
          c('Spend the night improving everything they might dislike, for free.', 'তারা যা অপছন্দ করতে পারে সব ঠিক করতে সারারাত কাটাও, বিনামূল্যে।', 'rescuer',
            'That looks like a Rescuer move: reshaping your work to win over one harsh voice.',
            'মনে হচ্ছে রেসকিউয়ার চাল: একটা কড়া কণ্ঠকে জয় করতে নিজের কাজ বদলে ফেলা।'),
        ],
      },
      {
        prompt: { en: 'A friend messages: “Ignore them, your work is great.” You…', bn: 'এক বন্ধু লিখল: “ওকে উপেক্ষা করো, তোমার কাজ দারুণ।” তুমি…' },
        choices: [
          c('“Easy for you to say. You do not understand.”', '“তোমার বলা সহজ। তুমি বুঝবে না।”', 'persecutor',
            'That looks like the Persecutor corner: the hurt pushes away the very support you wanted.',
            'মনে হচ্ছে পারসিকিউটর কোণ: কষ্টটা সেই সাহায্যকেই দূরে ঠেলে দেয় যা তুমি চেয়েছিলে।'),
          c('“Thanks. It still stings a bit — tea tomorrow?”', '“ধন্যবাদ। এখনো একটু কষ্ট লাগছে — কাল চা খাবে?”', 'adult',
            'Adult exit: support received honestly, sting admitted plainly.',
            'অ্যাডাল্ট বেরিয়ে আসা: সাহায্য সৎভাবে নেওয়া, কষ্ট সহজে স্বীকার করা।'),
          c('Send them a long apology for bothering them with your feelings.', 'অনুভূতি দিয়ে বিরক্ত করার জন্য লম্বা ক্ষমা চেয়ে পাঠাও।', 'rescuer',
            'That looks like a Rescuer move: managing their feelings about your feelings. You are allowed to be a person.',
            'মনে হচ্ছে রেসকিউয়ার চাল: তোমার অনুভূতি নিয়ে তাদের অনুভূতি সামলানো। মানুষ হওয়া তোমার অধিকার।'),
          c('“You are just being nice. It really is useless.”', '“তুমি শুধু ভালো বলছ। এটা সত্যিই অকেজো।”', 'victim',
            'That looks like the Victim corner: kind words bounce off while the harsh one sticks. Notice the filter.',
            'মনে হচ্ছে ভিক্টিম কোণ: সদয় কথা ফিরে যায়, কড়াটা আটকে থাকে। ছাঁকনিটা খেয়াল করো।'),
        ],
      },
      {
        prompt: { en: 'The next day, you…', bn: 'পরদিন তুমি…' },
        choices: [
          c('Check the comment hourly to see if it gathered likes.', 'মন্তব্যটায় লাইক বাড়ল কিনা দেখতে ঘণ্টায় ঘণ্টায় চেক করো।', 'victim',
            'That looks like a Victim loop: refreshing the sting. The comment is one data point, not a jury.',
            'মনে হচ্ছে ভিক্টিম লুপ: কষ্টটা বারবার তাজা করা। মন্তব্যটা একটা তথ্য, বিচারকমণ্ডলী নয়।'),
          c('Keep one useful thought if there is any, drop the rest, continue your work.', 'কাজের ভাবনা থাকলে একটা রাখো, বাকিটা ছাড়ো, নিজের কাজ চালিয়ে যাও।', 'adult',
            'Adult exit: you decide what the comment is worth. That is the way out.',
            'অ্যাডাল্ট বেরিয়ে আসা: মন্তব্যটার মূল্য তুমিই ঠিক করো। এটাই বেরোনোর পথ।'),
          c('Post a long defence thread naming and shaming the commenter.', 'মন্তব্যকারীর নাম ধরে লজ্জা দিয়ে লম্বা আত্মপক্ষের থ্রেড পোস্ট করো।', 'persecutor',
            'That looks like a Persecutor loop: the fight becomes the story, and your work waits.',
            'মনে হচ্ছে পারসিকিউটর লুপ: ঝগড়াটাই গল্প হয়ে যায়, তোমার কাজ অপেক্ষা করে।'),
          c('Offer free custom work to everyone in the thread so they like you.', 'তারা তোমাকে পছন্দ করুক বলে থ্রেডের সবাইকে বিনামূল্যে কাস্টম কাজ দিতে চাও।', 'rescuer',
            'That looks like a Rescuer loop: buying approval with unpaid labour. Your work already has value.',
            'মনে হচ্ছে রেসকিউয়ার লুপ: বিনামূল্যের শ্রম দিয়ে অনুমোদন কেনা। তোমার কাজের মূল্য ইতিমধ্যেই আছে।'),
        ],
      },
    ],
  },
];

export const QUIZ: QuizItem[] = [
  {
    id: 'q1',
    line: { en: '“Fine, I\'ll do it all myself, as usual.”', bn: '“ঠিক আছে, বরাবরের মতো সব আমিই করব।”' },
    answer: 'rescuer',
    why: { en: 'Taking over everything unasked looks like the Rescuer corner.', bn: 'না চাইতেই সব দায়িত্ব নেওয়া রেসকিউয়ার কোণ।' },
  },
  {
    id: 'q2',
    line: { en: '“You never listen. Never.”', bn: '“তুমি কখনোই শোনো না। কখনোই না।”' },
    answer: 'persecutor',
    why: { en: '“Never/always” blame looks like the Persecutor corner.', bn: '“কখনোই/সবসময়” দোষারোপ পারসিকিউটর কোণ।' },
  },
  {
    id: 'q3',
    line: { en: '“There\'s no point trying, it won\'t work for me.”', bn: '“চেষ্টা করে লাভ নেই, আমার ক্ষেত্রে কাজ করবে না।”' },
    answer: 'victim',
    why: { en: 'Helpless giving-up before asking looks like the Victim corner.', bn: 'চাওয়ার আগেই অসহায় হাল ছাড়া ভিক্টিম কোণ।' },
  },
  {
    id: 'q4',
    line: { en: '“Don\'t cry, I\'ll talk to them, I\'ll fix it all.”', bn: '“কেঁদো না, আমিই কথা বলব, সব ঠিক করে দেব।”' },
    answer: 'rescuer',
    why: { en: 'Fixing feelings and problems for someone is Rescuer energy.', bn: 'কারো অনুভূতি আর সমস্যা ঠিক করে দেওয়া রেসকিউয়ার শক্তি।' },
  },
  {
    id: 'q5',
    line: { en: '“It\'s all my fault, I ruin everything.”', bn: '“সব আমারই দোষ, আমি সব নষ্ট করি।”' },
    answer: 'victim',
    why: { en: 'Total self-blame with helplessness looks like the Victim corner (inner Persecutor feeds it).', bn: 'অসহায়ত্বসহ পুরো নিজেকে দোষ দেওয়া ভিক্টিম কোণে থাকে (ভেতরের পারসিকিউটর এটা বাড়ায়)।' },
  },
  {
    id: 'q6',
    line: { en: '“If you really cared, you would have known.”', bn: '“সত্যিই যত্ন থাকলে তুমি বুঝতেই।”' },
    answer: 'persecutor',
    why: { en: 'A guilt-trap test instead of a plain request is Persecutor-flavoured.', bn: 'সহজ অনুরোধের বদলে অপরাধবোধের ফাঁদ পারসিকিউটর ধরনের।' },
  },
];

/**
 * Deterministic daily scenario (same for everyone that day, rotates).
 * Kept for compatibility; the game itself uses pickNextScenario so each
 * person gets a different scenario each play instead of the same daily one.
 */
export function dailyScenario(dateKey: string): Scenario {
  let hash = 0;
  for (let i = 0; i < dateKey.length; i += 1) hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  return SCENARIOS[hash % SCENARIOS.length];
}

export const RECENT_STORAGE_KEY = 'psw_drama_triangle_recent_v1';

export function recentStorageKey(scope?: StorageScope): string {
  return scopedStorageKey(RECENT_STORAGE_KEY, scope);
}

/**
 * Choices for a step in a deterministically shuffled order (seeded by
 * scenario id + step), so the Adult exit is not predictably last and the
 * order is stable across re-renders of the same step.
 */
export function shuffledChoices(scenario: Scenario, stepIndex: number): Choice[] {
  const step = scenario.steps[stepIndex];
  if (!step) return [];
  let hash = 2166136261;
  const seedText = `${scenario.id}:${stepIndex}`;
  for (let i = 0; i < seedText.length; i += 1) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let state = hash >>> 0;
  const rng = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const choices = [...step.choices];
  for (let i = choices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [choices[i], choices[j]] = [choices[j], choices[i]];
  }
  return choices;
}

/** Valid, de-duplicated recent ids (unknown ids dropped, order kept). */
function validRecentIds(
  recentIds: readonly string[],
  pool: readonly Scenario[],
): string[] {
  const known = new Set(pool.map((s) => s.id));
  return [...new Set(recentIds)].filter((id) => known.has(id));
}

/**
 * Pick the next scenario avoiding ones already played in the current
 * round, so plays differ until the whole pool is exhausted. When the
 * pool is exhausted a new round starts, still avoiding an immediate
 * repeat of the last-played scenario. `rng` is injectable for tests.
 */
export function pickNextScenario(
  recentIds: readonly string[] = [],
  rng: () => number = Math.random,
  pool: readonly Scenario[] = SCENARIOS,
): Scenario {
  const recent = validRecentIds(recentIds, pool);
  let candidates = pool.filter((s) => !recent.includes(s.id));
  if (candidates.length === 0) {
    // Round exhausted: reset, but do not repeat the last one straight away.
    const lastId = recent[recent.length - 1];
    candidates = pool.length > 1 ? pool.filter((s) => s.id !== lastId) : [...pool];
  }
  const roll = rng();
  const index = Number.isFinite(roll)
    ? Math.min(candidates.length - 1, Math.max(0, Math.floor(roll * candidates.length)))
    : 0;
  return candidates[index];
}

/**
 * Recent-ids list after playing `pickedId`. Replaying a scenario already
 * in the round just moves it to the end; playing after the round was
 * exhausted starts a fresh round containing only the new pick.
 */
export function nextRecentIds(
  recentIds: readonly string[],
  pickedId: string,
  pool: readonly Scenario[] = SCENARIOS,
): string[] {
  if (!pool.some((s) => s.id === pickedId)) return validRecentIds(recentIds, pool);
  const recent = validRecentIds(recentIds, pool);
  if (recent.length >= pool.length) return [pickedId];
  return [...recent.filter((id) => id !== pickedId), pickedId];
}

export function loadRecentScenarioIds(
  storage: Pick<Storage, 'getItem'> | undefined =
    typeof localStorage !== 'undefined' ? localStorage : undefined,
  scope?: StorageScope,
): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(recentStorageKey(scope));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return validRecentIds(
      parsed.filter((id): id is string => typeof id === 'string'),
      SCENARIOS,
    );
  } catch {
    return [];
  }
}

export function saveRecentScenarioIds(
  ids: readonly string[],
  storage: Pick<Storage, 'setItem'> | undefined =
    typeof localStorage !== 'undefined' ? localStorage : undefined,
  scope?: StorageScope,
): string[] {
  const next = validRecentIds(ids, SCENARIOS);
  try {
    storage?.setItem(recentStorageKey(scope), JSON.stringify(next));
  } catch {
    // Storage full/blocked: rotation still works within this session.
  }
  return next;
}

/** Record a played scenario and return the updated recent-ids round. */
export function recordPlayedScenario(
  scenarioId: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined =
    typeof localStorage !== 'undefined' ? localStorage : undefined,
  scope?: StorageScope,
): string[] {
  return saveRecentScenarioIds(
    nextRecentIds(loadRecentScenarioIds(storage, scope), scenarioId),
    storage,
    scope,
  );
}

export function dayKey(date = new Date()): string {
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

/** Did the path reach an Adult exit at any point? */
export function exitedTriangle(path: Position[]): boolean {
  return path.includes('adult');
}

export interface ReflectionSummary {
  total: number;
  exits: number;
  exitRate: number; // 0..1, 0 when no entries
  mostEntered: Role | null;
  enteredCounts: Record<Role, number>;
  recentTriggers: string[];
  /** Guilt-free progress: practice days in the last 7 days. */
  practicedLast7: number;
}

export function summarizeReflections(
  entries: ReflectionEntry[],
  today = dayKey(),
): ReflectionSummary {
  const enteredCounts: Record<Role, number> = { victim: 0, persecutor: 0, rescuer: 0 };
  let exits = 0;
  for (const e of entries) {
    enteredCounts[e.enteredAs] += 1;
    if (e.exited) exits += 1;
  }
  let mostEntered: Role | null = null;
  let best = 0;
  (Object.keys(enteredCounts) as Role[]).forEach((role) => {
    if (enteredCounts[role] > best) {
      best = enteredCounts[role];
      mostEntered = role;
    }
  });
  const todayMs = Date.parse(`${today}T00:00:00`);
  const days = new Set(
    entries
      .filter((e) => {
        const ms = Date.parse(`${e.date}T00:00:00`);
        return Number.isFinite(ms) && todayMs - ms >= 0 && todayMs - ms < 7 * 86400000;
      })
      .map((e) => e.date),
  );
  return {
    total: entries.length,
    exits,
    exitRate: entries.length ? exits / entries.length : 0,
    mostEntered,
    enteredCounts,
    recentTriggers: [...entries].slice(-5).reverse().map((e) => e.trigger),
    practicedLast7: days.size,
  };
}

/** Validate an unknown value as a reflection log (encrypted store parse). */
export function parseReflections(value: unknown): ReflectionEntry[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (e): e is ReflectionEntry =>
      !!e &&
      typeof e === 'object' &&
      typeof (e as ReflectionEntry).date === 'string' &&
      ['victim', 'persecutor', 'rescuer'].includes(
        (e as ReflectionEntry).enteredAs,
      ) &&
      Array.isArray((e as ReflectionEntry).path),
  );
}

/**
 * Plaintext-storage helpers, kept for injected-storage tests and
 * legacy reads. App code must use lib/dramaReflectionStore instead:
 * reflections are AES-GCM encrypted at rest (#377).
 */
export function loadReflections(
  storage: Pick<Storage, 'getItem'> | undefined =
    typeof localStorage !== 'undefined' ? localStorage : undefined,
  scope?: StorageScope,
): ReflectionEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(reflectionStorageKey(scope));
    if (!raw) return [];
    return parseReflections(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

export function saveReflection(
  entry: ReflectionEntry,
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined =
    typeof localStorage !== 'undefined' ? localStorage : undefined,
  scope?: StorageScope,
): ReflectionEntry[] {
  const next = [...loadReflections(storage, scope), entry].slice(-200);
  try {
    storage?.setItem(reflectionStorageKey(scope), JSON.stringify(next));
  } catch {
    // Storage full/blocked: practice still counts this session.
  }
  return next;
}

/** Delete every reflection entry for this scope only. Returns []. */
export function clearReflections(
  storage: Pick<Storage, 'removeItem' | 'setItem'> | undefined =
    typeof localStorage !== 'undefined' ? localStorage : undefined,
  scope?: StorageScope,
): ReflectionEntry[] {
  try {
    if (storage && typeof storage.removeItem === 'function') {
      storage.removeItem(reflectionStorageKey(scope));
    } else {
      storage?.setItem(reflectionStorageKey(scope), '[]');
    }
  } catch {
    // Storage blocked: the in-session log is still cleared by the caller.
  }
  return [];
}
