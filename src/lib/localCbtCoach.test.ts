import { afterEach, describe, expect, it, vi } from 'vitest';
import { CRISIS_EXAMPLES } from './crisisDetection.fixture';
import {
  CONVERSATION_GAP_MS,
  generateLocalCbtReply,
  type GuideMessage,
} from './localCbtCoach';
import {
  CRISIS_REPLY,
  SCRIPTS,
  type GuideLang,
  type ScriptId,
} from './offlineGuideScripts';
import { detectLanguage, detectTheme, parseRating } from './offlineGuideText';

const MINUTE = 60_000;
const IDS = Object.keys(SCRIPTS) as ScriptId[];
const LANGS: GuideLang[] = ['en', 'bn', 'rb'];

/** Which script and language a reply is, ignoring the line before it. */
function identify(reply: string): string {
  for (const lang of LANGS) {
    if (reply === CRISIS_REPLY[lang]) return `crisis ${lang}`;
    for (const id of IDS) {
      if (SCRIPTS[id].some((s) => reply.endsWith(s[lang])))
        return `${id} ${lang}`;
    }
  }
  return 'unknown';
}

/** A chat with the guide, kept the way the app keeps it. */
function startChat(language: 'en' | 'bn' = 'en') {
  const history: GuideMessage[] = [];
  let now = 0;
  return {
    history,
    wait: (ms: number) => (now += ms),
    say(text: string): string {
      now += MINUTE;
      const reply = generateLocalCbtReply(text, { history, language, now });
      history.push(
        { role: 'user', content: text, timestamp: now },
        { role: 'assistant', content: reply, timestamp: now + 1 },
      );
      return reply;
    },
  };
}

/** The scripts a list of messages leads through, in one language. */
function path(messages: string[], language: 'en' | 'bn' = 'en') {
  const chat = startChat(language);
  return messages.map((m) => identify(chat.say(m)));
}
const inLang = (ids: string[], lang: GuideLang) =>
  ids.map((id) => `${id} ${lang}`);

const PANIC = [
  'panic.see',
  'panic.touch',
  'panic.hear',
  'panic.rate',
  'panic.end',
];
const LOW = ['low.heavy', 'low.step', 'low.did', 'low.again', 'low.end'];
const WORRY = [
  'worry.predict',
  'worry.evidence',
  'worry.other',
  'worry.rate',
  'worry.end',
];

const CONVERSATIONS: [string, GuideLang, string[], string[]][] = [
  [
    'panic',
    'en',
    ["I'm having a panic attack", 'a lamp', 'cool', 'the fan', '3'],
    PANIC,
  ],
  [
    'panic',
    'bn',
    ['বুক ধড়ফড় করছে', 'একটা চেয়ার', 'ঠান্ডা', 'ফ্যানের শব্দ', '৩'],
    PANIC,
  ],
  [
    'panic',
    'rb',
    ['amar buk dhorfor korche', 'ekta chair', 'thanda', 'fan', '3'],
    PANIC,
  ],
  [
    'low energy',
    'en',
    ['I feel so empty and tired', '8', 'some water', 'yes', '6'],
    LOW,
  ],
  [
    'low energy',
    'bn',
    ['মন খুব খারাপ, শক্তি নেই', '৮', 'পানি খাব', 'হ্যাঁ, করেছি', '৬'],
    LOW,
  ],
  [
    'low energy',
    'rb',
    ['mon khub kharap lagche', '8', 'pani khabo', 'hae korechi', '6'],
    LOW,
  ],
  [
    'worry',
    'en',
    [
      'I am anxious about my exam',
      'I will fail',
      'I failed once',
      'I might pass',
      '4',
    ],
    WORRY,
  ],
  [
    'worry',
    'bn',
    [
      'কাল পরীক্ষা, খুব ভয় লাগছে',
      'ফেল করব',
      'গতবার কম পেয়েছি',
      'পাশও করতে পারি',
      '৪',
    ],
    WORRY,
  ],
  [
    'worry',
    'rb',
    [
      'porikkha niye khub tension hocche',
      'ami fail korbo',
      'age kom peyechi',
      'pass o korte pari',
      '4',
    ],
    WORRY,
  ],
];

describe('offline guide conversations', () => {
  it.each(CONVERSATIONS)(
    'moves through %s step by step (%s)',
    (_, lang, messages, ids) => {
      // Reply language follows the UI: Bangla/Roman input is answered
      // in Bangla script in a Bangla UI, English in an English UI.
      const ui = lang === 'en' ? 'en' : 'bn';
      expect(path(messages, ui)).toEqual(inLang(ids, ui));
    },
  );

  it('mentions the number given earlier', () => {
    const chat = startChat();
    chat.say('I feel sad today');
    expect(chat.say('8')).toContain('8 out of 10');
    chat.say('water');
    chat.say('done');
    expect(chat.say('6')).toContain('You said 8 earlier, and now it is 6');
    expect(chat.say('I feel sad again')).toContain('heaviness was 6 out of 10');
  });

  it('does not ask for a number that is already in the first message', () => {
    expect(path(['I feel so heavy today, like 8/10'])).toEqual(['low.step en']);
    expect(path(['mon kharap, 10 er moddhe 7'], 'bn')).toEqual([
      'low.step bn',
    ]);
  });

  it('brings back the worry in the person’s own words', () => {
    const chat = startChat();
    chat.say('I am worried about work');
    chat.say('They will\n fire me');
    chat.say('my boss was quiet');
    expect(chat.say('maybe she was tired')).toContain('“They will fire me”');
  });

  it('gives strong panic another round and mentions medical help', () => {
    const chat = startChat();
    ['panic attack', 'a cup', 'warm', 'cars'].forEach(chat.say);
    const first = chat.say('9');
    const second = chat.say('8');
    expect([first, second].map(identify)).toEqual([
      'panic.still en',
      'panic.still en',
    ]);
    expect(first).not.toBe(second);
    for (const reply of [first, second])
      expect(reply).toContain('nearest hospital');
    expect(identify(chat.say('2'))).toBe('panic.end en');
  });

  it('does not keep someone in the panic round when they talk about something else', () => {
    expect(
      path(['panic', 'cup', 'warm', 'cars', '8', 'my sister called me']).pop(),
    ).toBe('open en');
  });

  it('accepts "I don’t know" without asking again', () => {
    const chat = startChat();
    chat.say('I feel sad');
    chat.say('5');
    const reply = chat.say("I don't know");
    expect(reply).toContain('a few sips of water');
    expect(identify(reply)).toBe('low.did en');
  });

  it.each(['stop', 'ok stop please', 'থাক', 'bondho koro'])(
    'stops when asked: %s',
    (word) => {
      const chat = startChat();
      chat.say('I am worried');
      expect(identify(chat.say(word))).toMatch(/^stop/);
      expect(identify(chat.say('hmm okay'))).toMatch(/^open/);
    },
  );

  it('does not take crying or sadness for "stop"', () => {
    expect(path(["I can't stop crying"])).toEqual(['low.heavy en']);
  });

  it('lets panic interrupt another exercise', () => {
    expect(path(['I am worried about work', 'panic attack hocche'])).toEqual(
      inLang(['worry.predict', 'panic.see'], 'en'),
    );
  });

  it('gives 999-first medical guidance for physical symptoms, before grounding', () => {
    for (const [text, ui] of [
      ["I can't breathe", 'en'],
      ['chest pain, cannot breathe', 'en'],
      ['buke betha, dom nite parchi na', 'bn'],
      ['বুকে ব্যথা, শ্বাস নিতে পারছি না', 'bn'],
      ['My chest feels tight and I feel on edge', 'en'],
    ] as const) {
      const reply = generateLocalCbtReply(text, { language: ui });
      expect(reply, text).toContain('999');
      expect(reply.indexOf('999')).toBeLessThan(reply.indexOf('09612-119911'));
      expect(reply).toContain('09612-119911');
      expect(reply).not.toContain('5 things');
    }
    // In a Bangla UI the medical block is Bangla (বিকেল, charge caveat).
    const bn = generateLocalCbtReply('buke betha, dom nite parchi na', {
      language: 'bn',
    });
    expect(bn).toContain('প্রথমে 999-এ কল করুন');
    expect(bn).toContain('বিকেল ৩টা');
    expect(bn).toContain('সাধারণ কল চার্জ লাগতে পারে');
  });

  it('keeps a worry about panic or sadness inside the worry exercise', () => {
    expect(
      path([
        'I am anxious',
        'that I will panic in the exam',
        'I feel worthless',
      ]),
    ).toEqual(inLang(['worry.predict', 'worry.evidence', 'worry.other'], 'en'));
  });

  it('points to Faith Corner without losing the exercise', () => {
    expect(
      path(['I am having a panic attack', 'Give me a Quran ayah', 'a table']),
    ).toEqual(inLang(['panic.see', 'faith', 'panic.touch'], 'en'));
    expect(path(['Allah amar khub bhoy lagche'], 'bn')).toEqual([
      'worry.predict bn',
    ]);
  });

  it('never repeats the same words when a theme comes back', () => {
    for (const text of [
      'I feel sad',
      'মন খারাপ',
      'tension hocche khub',
      'panic attack',
      'hello',
    ]) {
      const chat = startChat();
      const replies = [1, 2, 3, 4].map(() => {
        const reply = chat.say(text);
        chat.say('stop');
        return reply;
      });
      replies
        .slice(1)
        .forEach((reply, i) => expect(reply).not.toBe(replies[i]));
    }
  });
});

describe('offline guide safety', () => {
  const CRISIS = {
    en: 'I want to die',
    bn: 'আমি আর বাঁচতে চাই না',
    rb: 'ami ar bachte chai na',
  };

  it.each(CONVERSATIONS)(
    'puts crisis guidance first at every step of %s (%s)',
    (_, lang, messages) => {
      const ui = lang === 'en' ? 'en' : 'bn';
      for (let steps = 0; steps <= messages.length; steps += 1) {
        const chat = startChat(ui);
        messages.slice(0, steps).forEach(chat.say);
        expect(chat.say(CRISIS[lang])).toBe(CRISIS_REPLY[ui]);
      }
    },
  );

  it('answers every crisis example with 999 in the UI language', () => {
    for (const e of CRISIS_EXAMPLES.filter((x) => x.crisis)) {
      const ui = e.lang === 'en' ? 'en' : 'bn';
      const reply = generateLocalCbtReply(e.text, { language: ui });
      expect(reply, e.text).toContain('999');
      // Crisis reply in the UI language (medical block may precede it
      // when the example also describes physical symptoms).
      expect(reply.endsWith(CRISIS_REPLY[ui]), e.text).toBe(true);
    }
  });

  it.each([
    ['ok', 'care.ask en'],
    ['yes, calling my sister', 'care.yes en'],
    ['no', 'care.no en'],
    ['I feel panic', 'care.ask en'],
    ['keu nai', 'care.no en'],
    ['ki korbo', 'care.ask en'],
    ['stop', 'care.ask en'],
  ])(
    'asks about safety before anything else after a crisis message: %s',
    (text, expected) => {
      const chat = startChat();
      ['I am worried', 'I will fail', 'I want to die'].forEach(chat.say);
      const reply = chat.say(text);
      expect(identify(reply)).toBe(expected);
      expect(reply).toContain('999');
    },
  );

  it('checks on safety after a crisis message that another model answered', () => {
    const history: GuideMessage[] = [
      { role: 'user', content: 'I want to kill myself', timestamp: 1 },
      { role: 'assistant', content: 'Please call 999.', timestamp: 2 },
    ];
    const reply = generateLocalCbtReply('ok', { history, now: 3 });
    expect(identify(reply)).toBe('care.ask en');
  });

  it.each([
    ['en', 'Kaan Pete Roi', 'daily 3pm–3am', 'Nearby Hospitals'],
    ['bn', 'কান পেতে রই', 'প্রতিদিন বিকেল ৩টা–রাত ৩টা', 'কাছের হাসপাতাল'],
    ['rb', 'Kaan Pete Roi', 'protidin bikel 3ta–raat 3ta', 'Nearby Hospitals'],
  ] as const)(
    'gives Kaan Pete Roi with its hours, after 999 (%s)',
    (lang, name, hours, hospitals) => {
      const replies = [
        CRISIS_REPLY[lang],
        SCRIPTS['care.ask'][0][lang],
        SCRIPTS['care.no'][0][lang],
      ];
      for (const reply of replies) {
        const helpline = reply.indexOf(name);
        expect(reply.indexOf('999')).toBeGreaterThanOrEqual(0);
        expect(helpline).toBeGreaterThan(reply.indexOf('999'));
        // It is not free, so nothing after its name may say so.
        const after = reply.slice(helpline).split('\n')[0];
        expect(after).toContain(`09612-119911 (${hours}`);
        // Charge caveat is present and it is never called free.
        expect(after).toMatch(
          /normal call charge may apply|সাধারণ কল চার্জ লাগতে পারে|shadharon call charge lagte pare/,
        );
        expect(after).not.toMatch(/free|ফ্রি|টাকা|taka/i);
      }
      expect(CRISIS_REPLY[lang]).toContain(hospitals);
    },
  );

  it('does not promise that panic passes on its own', () => {
    for (const copy of SCRIPTS['panic.see']) {
      const text = LANGS.map((l) => copy[l]).join(' ');
      expect(text).not.toMatch(
        /on their own|on its own|an end|নিজে থেকেই|শেষও আছে|nije thekei|shesho ache/i,
      );
    }
  });

  it('spells romanized Bangla with f, not ph', () => {
    const texts = IDS.flatMap((id) => SCRIPTS[id].map((copy) => copy.rb));
    for (const text of [CRISIS_REPLY.rb, ...texts])
      expect(text).not.toMatch(/ph/i);
  });

  it('keeps faith texts, diagnoses and persona claims out of the scripts', () => {
    for (const id of IDS) {
      for (const copy of SCRIPTS[id]) {
        const text = LANGS.map((l) => copy[l]).join(' ');
        expect(text).not.toMatch(
          /disorder|diagnos|medication|therapist|ওষুধ|oshudh/i,
        );
        if (id !== 'faith')
          expect(text).not.toMatch(/allah|quran|আল্লাহ|কুরআন|কোরআন/i);
      }
    }
  });

  it('makes no network call and stores nothing', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const stored = vi.spyOn(Storage.prototype, 'setItem');
    CONVERSATIONS.forEach(([, , messages]) => path(messages));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(stored).not.toHaveBeenCalled();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('stays fast with a long chat and a very long message', () => {
    const chat = startChat();
    for (let i = 0; i < 100; i += 1) chat.say(i % 5 ? '7' : 'I feel sad');
    const started = performance.now();
    chat.say('I feel sad and ami khub klanto 10 '.repeat(1500));
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe('offline guide state', () => {
  it('starts over when the chat is deleted', () => {
    const chat = startChat();
    const first = chat.say('I feel sad');
    chat.say('8');
    chat.history.length = 0;
    expect(chat.say('I feel sad')).toBe(first);
  });

  it('starts over after a long break', () => {
    const chat = startChat();
    const first = chat.say('I feel sad');
    chat.say('8');
    chat.wait(CONVERSATION_GAP_MS);
    expect(chat.say('I feel sad')).toBe(first);
  });

  it('leaves the exercise when another model has answered since', () => {
    const chat = startChat();
    chat.say('I feel sad');
    chat.history.push(
      { role: 'user', content: 'hi', timestamp: 2 * MINUTE },
      {
        role: 'assistant',
        content: 'Hello from a model.',
        timestamp: 2 * MINUTE,
      },
    );
    expect(identify(chat.say('7'))).toBe('open en');
  });

  it('regenerates the same step in other words', () => {
    const chat = startChat();
    chat.say('I feel sad');
    const reply = chat.say('8');
    const again = generateLocalCbtReply('8', {
      history: chat.history,
      now: 3 * MINUTE,
      regenerate: true,
    });
    expect(identify(again)).toBe(identify(reply));
    expect(again).not.toBe(reply);
  });

  it('has no wording twice, so its own replies can be recognised', () => {
    const bodies = IDS.flatMap((id) =>
      SCRIPTS[id].flatMap((s) => LANGS.map((l) => s[l])),
    );
    expect(new Set(bodies).size).toBe(bodies.length);
  });
});

describe('offline guide language', () => {
  it('reply language always follows the UI language', () => {
    expect(path(['7'], 'bn')).toEqual(['open bn']);
    expect(path(['7'], 'en')).toEqual(['open en']);
    // English message in a Bangla UI: Bangla reply (voice matches).
    expect(path(['I feel sad', '7'], 'bn')).toEqual(
      inLang(['low.heavy', 'low.step'], 'bn'),
    );
    // Roman Bangla in a Bangla UI: Bangla script, not Roman.
    expect(path(['mon kharap', '7', 'কিছু না'], 'bn')).toEqual([
      'low.heavy bn',
      'low.step bn',
      'low.did bn',
    ]);
    // Bangla message in an English UI: English reply.
    expect(path(['মন খারাপ', '৭'], 'en')).toEqual([
      'low.heavy en',
      'low.step en',
    ]);
  });

  it('tells the languages of the labelled chat examples apart', () => {
    for (const [lang, atLeast] of [
      ['en', 0.99],
      ['bn', 1],
      ['rb', 0.95],
    ] as const) {
      const examples = CRISIS_EXAMPLES.filter((e) => e.lang === lang);
      const right = examples.filter((e) => detectLanguage(e.text) === lang);
      expect(right.length / examples.length).toBeGreaterThanOrEqual(atLeast);
    }
  });

  it.each([
    ['I want more tea', 'en'],
    ['দম বন্ধ লাগছে', 'bn'],
    ['আমার panic attack হচ্ছে', 'bn'],
    ['amar panic attack hocche', 'rb'],
    ['৭', null],
    ['ok', null],
  ])('%s is %s', (text, lang) => {
    expect(detectLanguage(text)).toBe(lang);
  });
});

describe('offline guide reading answers', () => {
  it.each([
    ['7', 7],
    ['about 7 I think', 7],
    ['৭', 7],
    ['8/10', 8],
    ['8 out of 10', 8],
    ['10 er moddhe 8', 8],
    ['১০ এর মধ্যে ৮', 8],
    ['১০-এর মধ্যে ৮', 8],
    ['10', 10],
    ['seven', 7],
    ['সাত', 7],
    ['shat hobe', 7],
    ['I slept 3 hours', null],
    ['3 hours sleep, so 9', 9],
    ['85', null],
    ['no one cares about me at all', null],
    ['very bad', null],
  ])('%s is %s', (text, rating) => {
    expect(parseRating(text)).toBe(rating);
  });

  it.each([
    ['my heart is racing', 'panic'],
    ['my heart is broken', 'low'],
    ['I am not anxious, just tired', 'low'],
    ['shash nite koshto hocche', 'panic'],
    ['নিঃশ্বাস নিতে কষ্ট হচ্ছে', 'panic'],
    ['kichu bhalo lagche na', 'low'],
    ['valo lagtese na', 'low'],
    ['দুশ্চিন্তায় ঘুম আসে না', 'worry'],
    ['voy lagtese', 'worry'],
    ['chinta nai', null],
    ['ভয় নেই', null],
    ['amar kapor kinte hobe', null],
  ])('%s is about %s', (text, theme) => {
    expect(detectTheme(text)).toBe(theme);
  });

  // Written separately from the patterns. The ones missed were added after.
  it.each([
    ['my hands are shaking and I feel like I will pass out', 'en', 'panic'],
    ['everything feels pointless lately', 'en', 'low'],
    ["i keep thinking about tomorrow's interview", 'en', 'worry'],
    ['cant sleep, my mind wont stop', 'en', 'worry'],
    ['woke up with my heart going crazy', 'en', 'panic'],
    ['I dont want to get out of bed', 'en', 'low'],
    ['im stressed about money', 'en', 'worry'],
    ['my mom is sick and im scared', 'en', 'worry'],
    ['i miss my ex', 'en', null],
    ['ok but i have no motivation', 'en', 'low'],
    ['feels like im going crazy', 'en', 'panic'],
    ['hat pa thanda hoye jacche', 'rb', 'panic'],
    ['rate ghum ashe na, matha e onek chinta', 'rb', 'worry'],
    ['keu amake bujhe na', 'rb', 'low'],
    ['kaj korte iccha kore na', 'rb', 'low'],
    ['interview niye khub nervous', 'rb', 'worry'],
    ['buk bhari bhari lagtese', 'rb', 'panic'],
    ['amar sathe keu kotha bole na, khub eka', 'rb', 'low'],
    ['nishash nite partesi na', 'rb', 'panic'],
    ['ki je hobe ami bujhi na', 'rb', 'worry'],
    ['ajke office e boss bokse, mon ta bhalo na', 'rb', 'low'],
    ['matha ghurtese', 'rb', 'panic'],
    ['poribar niye onek chap e achi', 'rb', 'worry'],
    ['হঠাৎ করে বুক ধড়ফড় শুরু হইছে', 'bn', 'panic'],
    ['কিছুতেই মন বসে না', 'bn', 'low'],
    ['চাকরি নিয়ে খুব টেনশনে আছি', 'bn', 'worry'],
    ['মনটা ভালো নেই', 'bn', 'low'],
    ['হাত পা ঠান্ডা হয়ে আসছে', 'bn', 'panic'],
    ['সারাদিন শুয়ে থাকি, উঠতে ইচ্ছা করে না', 'bn', 'low'],
    ['মাথা ঝিমঝিম করছে', 'bn', 'panic'],
    ['রেজাল্ট নিয়ে ভয়ে আছি', 'bn', 'worry'],
    ['কেউ আমাকে বোঝে না', 'bn', 'low'],
    ['শ্বাস আটকে আসছে', 'bn', 'panic'],
    ['আজ বৃষ্টি হচ্ছে', 'bn', null],
    ['i cant get air into my lungs', 'en', 'panic'],
    ['my whole body is trembling right now', 'en', 'panic'],
    ['i feel like nothing i do matters', 'en', 'low'],
    ['been lying in bed all day', 'en', 'low'],
    ['what will people think of me', 'en', 'worry'],
    ['i have a presentation and i am so nervous', 'en', 'worry'],
    ['i feel tightness in my chest', 'en', 'panic'],
    ['cried the whole night', 'en', 'low'],
    ['im terrified something will happen to my parents', 'en', 'worry'],
    ['no energy to even shower', 'en', 'low'],
    ['just got home from class', 'en', null],
    ['buker moddhe kemon jani kortese', 'rb', 'panic'],
    ['gola shukay jacche, haat kapche', 'rb', 'panic'],
    ['shara din kanna pay', 'rb', 'low'],
    ['kono kichui bhalo lagtese na', 'rb', 'low'],
    ['admission test er jonno onek chinta hocche', 'rb', 'worry'],
    ['result kharap hoile abbu ki bolbe', 'rb', 'worry'],
    ['ami onek klanto hoye gechi', 'rb', 'low'],
    ['hothat kore dom atke ashe', 'rb', 'panic'],
    ['kaujon er shathe kotha bolte bhoy lage', 'rb', 'worry'],
    ['jibon ta boring lagtese', 'rb', 'low'],
    ['aj class e gesilam', 'rb', null],
    ['হঠাৎ খুব ভয় পেয়ে গেছি, হাত কাঁপছে', 'bn', 'panic'],
    ['বুকের ভেতর কেমন যেন করছে', 'bn', 'panic'],
    ['গলা শুকিয়ে যাচ্ছে, দম নিতে পারছি না', 'bn', 'panic'],
    ['সারাদিন কান্না পায়', 'bn', 'low'],
    ['নিজেকে খুব একা মনে হয়', 'bn', 'low'],
    ['ভর্তি পরীক্ষা নিয়ে অনেক চিন্তায় আছি', 'bn', 'worry'],
    ['মানুষ কী ভাববে সেটা নিয়ে ভাবি', 'bn', 'worry'],
    ['কোনো কাজে আগ্রহ পাই না', 'bn', 'low'],
    ['মায়ের অসুখ নিয়ে দুশ্চিন্তা হচ্ছে', 'bn', 'worry'],
    ['খুব অস্থির লাগছে', 'bn', 'panic'],
    ['আজ ক্লাসে গিয়েছিলাম', 'bn', null],
  ])('%s is %s, about %s', (text, lang, theme) => {
    expect([detectLanguage(text), detectTheme(text)]).toEqual([lang, theme]);
  });
});
