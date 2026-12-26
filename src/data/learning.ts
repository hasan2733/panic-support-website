/**
 * Learning library content.
 *
 * Summaries and key takeaways are written in our own words — we do NOT copy
 * full copyrighted books or workbooks. Each resource links to its official
 * source where the full material lives.
 */

export interface LearningResource {
  id: string;
  title: string;
  source: string;
  sourceUrl: string;
  tagline: string;
  summary: string[];
  /** Bangla (Bengali script) version of `summary`, in our own words (#129). */
  summaryBn: string[];
  keyPoints: string[];
  reflectionPrompt: string;
  sourceChecked: string;
}

export const LEARNING_RESOURCES: LearningResource[] = [
  {
    id: 'cci-panic',
    title: 'When Panic Attacks',
    source: 'Centre for Clinical Interventions (CCI), Western Australia',
    sourceUrl: 'https://www.cci.health.wa.gov.au/Resources/Looking-After-Yourself/Panic',
    tagline: 'A free CBT workbook: how panic develops and how to dismantle it.',
    summary: [
      'This free workbook explains panic as a misfiring of the body\u2019s alarm system: harmless physical sensations get interpreted as catastrophic threats ("I\u2019m dying", "I\u2019m losing control"), which spikes fear, which intensifies the sensations — the panic cycle.',
      'It walks you through identifying your own catastrophic interpretations, testing them against evidence, dropping "safety behaviours" (things you do to prevent the feared catastrophe, which secretly keep the fear alive), and gradually facing avoided situations.',
    ],
    summaryBn: [
      'এই বিনামূল্যের ওয়ার্কবুকটি প্যানিককে শরীরের অ্যালার্ম ব্যবস্থার ভুল সংকেত হিসেবে ব্যাখ্যা করে: ক্ষতিহীন শারীরিক অনুভূতিকে আমরা ভয়ংকর বিপদ ভেবে বসি (“আমি মারা যাচ্ছি”, “আমি নিয়ন্ত্রণ হারাচ্ছি”), তাতে ভয় বাড়ে, আর ভয় বাড়লে অনুভূতিগুলোও আরও তীব্র হয় — এটাই প্যানিক চক্র।',
      'এতে নিজের ভয়ংকর ব্যাখ্যাগুলো চেনা, প্রমাণ দিয়ে সেগুলো যাচাই করা, “নিরাপত্তা আচরণ” (ভয়ের ঘটনা ঠেকাতে করা কাজ, যা গোপনে ভয়টাকে বাঁচিয়ে রাখে) ছাড়া, আর ধীরে ধীরে এড়িয়ে চলা পরিস্থিতির মুখোমুখি হওয়ার ধাপগুলো দেখানো হয়েছে।',
    ],
    keyPoints: [
      'Panic is the alarm system firing without real danger — uncomfortable but not dangerous.',
      'Catastrophic misinterpretation of body sensations is the engine of the panic cycle.',
      'Safety behaviours (always carrying water, never being alone, distraction rituals) maintain panic long-term.',
      'Thought challenging: collect evidence for and against the feared outcome, then write a balanced alternative.',
      'Gradual exposure to avoided situations, done step by step, rebuilds confidence.',
      'Setbacks are part of recovery — have a maintenance plan for them.',
    ],
    reflectionPrompt: 'Which body sensation do you most often read as danger, and what is a calmer explanation for it?',
    sourceChecked: '2026-12-14',
  },
  {
    id: 'cci-worry',
    title: 'What? Me Worry?!',
    source: 'Centre for Clinical Interventions (CCI), Western Australia',
    sourceUrl: 'https://www.cci.health.wa.gov.au/Resources/Looking-After-Yourself/Worry-and-Rumination',
    tagline: 'A free workbook for persistent worry and intolerance of uncertainty.',
    summary: [
      'Many people with panic disorder also live with a background hum of worry — about health, the future, and "what if" scenarios. This workbook targets the worry process itself rather than each individual worry.',
      'It introduces attention training, the difference between productive problem-solving and unproductive rumination, and experiments for responding differently when the mind demands certainty.',
    ],
    summaryBn: [
      'প্যানিক ডিসঅর্ডারে ভোগা অনেকের জীবনেই পেছনে একটা দুশ্চিন্তার গুঞ্জন থাকে — স্বাস্থ্য, ভবিষ্যৎ আর “যদি এমন হয়” জাতীয় ভাবনা নিয়ে। এই ওয়ার্কবুকটি প্রতিটি দুশ্চিন্তা নয়, বরং দুশ্চিন্তা করার প্রক্রিয়াটাকেই লক্ষ্য করে।',
      'এতে মনোযোগের প্রশিক্ষণ, কাজের সমস্যা-সমাধান আর অকাজের বারবার ভাবার (রুমিনেশন) পার্থক্য, আর মন যখন নিশ্চয়তা দাবি করে তখন অন্যভাবে সাড়া দেওয়ার পরীক্ষাগুলো পরিচিত করানো হয়েছে।',
    ],
    keyPoints: [
      'Worry feels useful but mostly functions as avoidance of uncertainty.',
      'Separate solvable problems (make a plan) from unsolvable hypotheticals (let go).',
      'Attention training: deliberately shifting focus weakens worry\u2019s grip.',
      'Challenge positive beliefs about worry ("worrying keeps me prepared").',
      'Postpone worry to a scheduled "worry time" instead of engaging on demand.',
    ],
    reflectionPrompt: 'Is the worry on your mind today a solvable problem, or a hypothetical you could practise letting go?',
    sourceChecked: '2026-12-14',
  },
  {
    id: 'cci-health-anxiety',
    title: 'Health Anxiety',
    source: 'Centre for Clinical Interventions (CCI), Western Australia',
    sourceUrl: 'https://www.cci.health.wa.gov.au/Resources/Looking-After-Yourself/Health-Anxiety',
    tagline: 'For when body sensations trigger frightening health interpretations.',
    summary: [
      'Health anxiety and panic overlap heavily: a skipped heartbeat or dizzy spell gets read as evidence of serious illness, prompting checking, reassurance-seeking, and doctor visits that calm things briefly but reinforce the cycle.',
      'The workbook maps your own vicious cycle — triggers, misinterpretations, checking behaviours — and replaces them with tolerance of uncertainty and attention redirected outward.',
    ],
    summaryBn: [
      'স্বাস্থ্য-উদ্বেগ আর প্যানিক অনেকটাই মিলে যায়: হৃৎস্পন্দন একবার থেমে যাওয়া বা মাথা ঘোরাকে গুরুতর অসুখের প্রমাণ ভেবে বসা হয়, তারপর বারবার পরীক্ষা করা, আশ্বাস খোঁজা আর ডাক্তারের কাছে যাওয়া — যা কিছুক্ষণ শান্ত করলেও চক্রটাকে আরও শক্ত করে।',
      'ওয়ার্কবুকটি আপনার নিজের দুষ্টচক্রের মানচিত্র আঁকে — কোন ঘটনা থেকে শুরু, ভুল ব্যাখ্যা, পরীক্ষা করার আচরণ — আর সেগুলোর বদলে অনিশ্চয়তা সহ্য করা ও মনোযোগ বাইরের দিকে ফেরানোর অভ্যাস গড়ে।',
    ],
    keyPoints: [
      'Body vigilance (scanning for symptoms) manufactures the sensations it fears.',
      'Reassurance-seeking gives short relief and long-term maintenance of anxiety.',
      'Learn the difference between a sensation and its catastrophic meaning.',
      'Reduce checking gradually; track urges without automatically obeying them.',
      'Tolerating "I can\u2019t be 100% sure" is the core skill.',
    ],
    reflectionPrompt: 'What checking or reassurance habit could you gently delay by ten minutes today?',
    sourceChecked: '2026-12-14',
  },
  {
    id: 'who-stress',
    title: 'Doing What Matters in Times of Stress',
    source: 'World Health Organization (WHO)',
    sourceUrl: 'https://www.who.int/publications/i/item/9789240003927',
    tagline: 'An illustrated, practical guide to grounding and living by your values.',
    summary: [
      'This free 132-page illustrated guide from the WHO teaches five core skills: grounding yourself in the present, unhooking from difficult thoughts, making room for painful feelings instead of fighting them, treating yourself with kindness, and acting on your values even while discomfort is present.',
      'It is not panic-specific, which is its strength — it trains the general capacity to carry difficult inner experiences while living a meaningful life.',
    ],
    summaryBn: [
      'বিশ্ব স্বাস্থ্য সংস্থার (WHO) এই বিনামূল্যের ১৩২ পৃষ্ঠার ছবিসহ গাইডটি পাঁচটি মূল দক্ষতা শেখায়: বর্তমানে নিজেকে স্থির করা (গ্রাউন্ডিং), কঠিন ভাবনা থেকে নিজেকে আলাদা করা, কষ্টের অনুভূতির সঙ্গে লড়াই না করে জায়গা দেওয়া, নিজের প্রতি সদয় হওয়া, আর অস্বস্তি থাকলেও নিজের মূল্যবোধ অনুযায়ী কাজ করা।',
      'এটি শুধু প্যানিকের জন্য নয়, সেটাই এর শক্তি — এটি কঠিন ভেতরের অভিজ্ঞতা বয়ে নিয়েও অর্থপূর্ণ জীবন যাপনের সাধারণ সক্ষমতা গড়ে তোলে।',
    ],
    keyPoints: [
      'Grounding: slow down and connect with the present through your senses.',
      'Unhooking: notice difficult thoughts as passing mental events, not commands.',
      'Make room: allow painful feelings to be present without struggling against them.',
      'Self-kindness: respond to yourself as you would to a struggling friend.',
      'Values: choose small actions guided by what matters to you, even with anxiety present.',
    ],
    reflectionPrompt: 'What is one small action today that fits something you value, even if discomfort comes along?',
    sourceChecked: '2026-12-14',
  },
  {
    id: 'nhs-panic',
    title: 'Panic — Self-Help Guide',
    source: 'NHS (UK National Health Service)',
    sourceUrl: 'https://www.nhs.uk/mental-health/conditions/panic-disorder/',
    tagline: 'A clear explainer of the panic cycle plus CBT-based self-help steps.',
    summary: [
      'The NHS guide explains panic attacks plainly: why they happen, the role of adrenaline, and how thoughts and avoidance behaviours keep them going.',
      'It offers practical CBT-based methods — understanding the panic cycle, breathing and relaxation, challenging anxious thoughts, and facing feared situations gradually — plus guidance on when to seek professional help.',
    ],
    summaryBn: [
      'NHS-এর গাইডটি প্যানিক আক্রমণ সহজ ভাষায় ব্যাখ্যা করে: কেন এগুলো হয়, অ্যাড্রেনালিনের ভূমিকা কী, আর ভাবনা ও এড়িয়ে চলার আচরণ কীভাবে এগুলো চালিয়ে যায়।',
      'এতে CBT-ভিত্তিক ব্যবহারিক পদ্ধতি দেওয়া আছে — প্যানিক চক্র বোঝা, শ্বাস ও শিথিলকরণ, উদ্বেগের ভাবনাকে প্রশ্ন করা, আর ধীরে ধীরে ভয়ের পরিস্থিতির মুখোমুখি হওয়া — পাশাপাশি কখন পেশাদার সাহায্য নিতে হবে তার নির্দেশনাও আছে।',
    ],
    keyPoints: [
      'Panic attacks are adrenaline surges; they peak and pass, usually within minutes.',
      'Understanding the fight-or-flight response demystifies the symptoms.',
      'Avoidance shrinks your world; gradual facing expands it again.',
      'Keep a simple record of attacks to spot patterns and progress.',
      'Seek professional help if panic is frequent, or if avoidance is growing.',
    ],
    reflectionPrompt: 'Which avoided situation feels like a kind, small next step to face gradually?',
    sourceChecked: '2026-12-14',
  },
];

export interface BookRec {
  id: string;
  title: string;
  author: string;
  why: string;
}

export const BOOK_RECS: BookRec[] = [
  {
    id: 'mastery-anxiety-panic',
    title: 'Mastery of Your Anxiety and Panic',
    author: 'David H. Barlow & Michelle G. Craske',
    why: 'The structured, treatment-oriented workbook behind the most researched panic program — best if you want a rigorous, step-by-step clinical approach.',
  },
  {
    id: 'overcoming-panic-agoraphobia',
    title: 'Overcoming Panic and Agoraphobia',
    author: 'Vijaya Manicavasagar & Derrick Silove',
    why: 'Practical CBT strategies specifically for panic and the places or situations you have started to fear and avoid.',
  },
  {
    id: 'panic-attacks-workbook',
    title: 'The Panic Attacks Workbook',
    author: 'David Carbonell',
    why: 'A compassionate, plain-spoken guide to understanding panic and practicing coping skills at your own pace.',
  },
  {
    id: 'mind-over-mood',
    title: 'Mind Over Mood',
    author: 'Dennis Greenberger & Christine A. Padesky',
    why: 'The classic workbook for thought records and cognitive restructuring — pairs perfectly with this app\u2019s Notes.',
  },
  {
    id: 'anxiety-phobia-workbook',
    title: 'The Anxiety and Phobia Workbook',
    author: 'Edmund J. Bourne',
    why: 'A broad, encyclopedic collection of anxiety-management and relaxation exercises to explore beyond panic-specific tools.',
  },
];

/** Plain-language glossary (our own words), linked to the closest resource. */
export interface GlossaryTerm { term: string; meaning: string; resourceId: string; }
export const GLOSSARY: GlossaryTerm[] = [
  { term: 'Panic cycle', meaning: 'A loop where a body sensation is read as danger, fear rises, sensations get stronger, and the danger reading feels more true.', resourceId: 'cci-panic' },
  { term: 'Grounding', meaning: 'Deliberately noticing the present through your senses to steady yourself when anxiety pulls you into feared futures.', resourceId: 'who-stress' },
  { term: 'Exposure', meaning: 'Facing a feared situation gradually, in small chosen steps, so your brain learns it can cope.', resourceId: 'nhs-panic' },
  { term: 'Safety behaviour', meaning: 'Something you do to prevent a feared catastrophe (always carrying water, never being alone) that quietly keeps the fear alive.', resourceId: 'cci-panic' },
  { term: 'Thought record', meaning: 'Writing down a situation, the automatic thought, evidence for and against it, and a balanced alternative.', resourceId: 'cci-panic' },
  { term: 'Rumination', meaning: 'Going over worries again and again without solving them, which keeps anxiety switched on.', resourceId: 'cci-worry' },
  { term: 'Catastrophic misinterpretation', meaning: 'Reading a harmless sensation (racing heart, dizziness) as a sign of disaster, which fuels panic.', resourceId: 'cci-health-anxiety' },
];

/* ------------------------------------------------------------------ */
/* In-app reader documents, chapter search and MCQ rounds              */
/*                                                                     */
/* Content limits (honest): we do NOT hold full book/workbook text.    */
/* A resource document is built only from the summary / key points /   */
/* reflection above; a book document only from its recommendation; an  */
/* article document only from the abstract Europe PMC returned. The    */
/* official/original link stays available as a secondary action.       */
/* MCQ questions are generated deterministically from that same text   */
/* (recognition of a real line vs. lines from other items), so no new  */
/* medical facts are invented.                                         */
/* ------------------------------------------------------------------ */

export type ReaderKind = 'resource' | 'book' | 'article';
export type ReaderLang = 'en' | 'bn';

export interface ReaderSection {
  id: string;
  titleEn: string;
  titleBn: string;
  paragraphsEn: string[];
  /** Empty when no curated Bangla text exists for this section. */
  paragraphsBn: string[];
}

export interface McqFixedQuestion {
  questionEn: string;
  questionBn: string;
  correct: string;
  distractors: string[];
}

export interface ReaderDocument {
  id: string;
  kind: ReaderKind;
  title: string;
  subtitle: string;
  sourceLabel: string;
  sourceUrl?: string;
  sourceChecked?: string;
  sections: ReaderSection[];
  /** Lines that really come from this document (MCQ correct answers). */
  mcqSourceEn: string[];
  mcqDistractorEn: string[];
  mcqSourceBn: string[];
  mcqDistractorBn: string[];
  mcqFixed: McqFixedQuestion[];
}

export function splitSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?।]+[.!?।]+["”’)]?|[^.!?।]+$/g) ?? [clean];
  return parts.map((p) => p.trim()).filter(Boolean);
}

function splitParagraphs(text: string): string[] {
  const byBreak = text
    .split(/\n{2,}|\r\n\r\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const paragraphs: string[] = [];
  for (const block of byBreak) {
    if (block.length <= 700) {
      paragraphs.push(block);
      continue;
    }
    const sentences = splitSentences(block);
    for (let i = 0; i < sentences.length; i += 3) {
      paragraphs.push(sentences.slice(i, i + 3).join(' '));
    }
  }
  return paragraphs;
}

export function resourceToReaderDocument(r: LearningResource): ReaderDocument {
  const others = LEARNING_RESOURCES.filter((x) => x.id !== r.id);
  return {
    id: `resource:${r.id}`,
    kind: 'resource',
    title: r.title,
    subtitle: r.tagline,
    sourceLabel: r.source,
    sourceUrl: r.sourceUrl,
    sourceChecked: r.sourceChecked,
    sections: [
      {
        id: 'overview',
        titleEn: 'Overview',
        titleBn: 'সারসংক্ষেপ',
        paragraphsEn: r.summary,
        paragraphsBn: r.summaryBn,
      },
      {
        id: 'key-points',
        titleEn: 'Key takeaways',
        titleBn: 'মূল বিষয়গুলো',
        paragraphsEn: r.keyPoints,
        paragraphsBn: [],
      },
      {
        id: 'reflect',
        titleEn: 'A moment to reflect',
        titleBn: 'এক মুহূর্ত ভাবুন',
        paragraphsEn: [r.reflectionPrompt],
        paragraphsBn: [],
      },
    ],
    mcqSourceEn: r.keyPoints,
    mcqDistractorEn: others.flatMap((x) => x.keyPoints),
    mcqSourceBn: r.summaryBn.flatMap(splitSentences),
    mcqDistractorBn: others.flatMap((x) => x.summaryBn.flatMap(splitSentences)),
    mcqFixed: [],
  };
}

export function bookToReaderDocument(b: BookRec): ReaderDocument {
  const others = BOOK_RECS.filter((x) => x.id !== b.id);
  return {
    id: `book:${b.id}`,
    kind: 'book',
    title: b.title,
    subtitle: b.author,
    sourceLabel: b.author,
    sections: [
      {
        id: 'why',
        titleEn: 'Why we recommend it',
        titleBn: 'কেন এই বইটি সুপারিশ করছি',
        paragraphsEn: [b.why],
        paragraphsBn: [],
      },
      {
        id: 'getting-it',
        titleEn: 'Getting the book',
        titleBn: 'বইটি পাওয়া',
        paragraphsEn: [
          'We do not host this book in the app. Borrow it from a library or buy a second-hand copy, and look for an authorized edition.',
        ],
        paragraphsBn: [
          'এই বইটি অ্যাপে রাখা নেই। লাইব্রেরি থেকে ধার নিন বা পুরনো কপি কিনুন, আর অনুমোদিত সংস্করণ খুঁজুন।',
        ],
      },
    ],
    mcqSourceEn: [],
    mcqDistractorEn: [],
    mcqSourceBn: [],
    mcqDistractorBn: [],
    mcqFixed: [
      {
        questionEn: `Who wrote “${b.title}”?`,
        questionBn: `“${b.title}” বইটি কে লিখেছেন?`,
        correct: b.author,
        distractors: others.map((x) => x.author),
      },
      {
        questionEn: `Why is “${b.title}” recommended here?`,
        questionBn: `“${b.title}” বইটি এখানে কেন সুপারিশ করা হয়েছে?`,
        correct: b.why,
        distractors: others.map((x) => x.why),
      },
      {
        questionEn: `Which book did ${b.author} write?`,
        questionBn: `${b.author} কোন বইটি লিখেছেন?`,
        correct: b.title,
        distractors: others.map((x) => x.title),
      },
    ],
  };
}

export interface ArticleReaderInput {
  id: string;
  title: string;
  authors: string;
  journal: string;
  date: string;
  /** Full abstract as returned by Europe PMC, or null when unavailable. */
  abstract: string | null;
  summary: string | null;
  url: string;
  isPreprint: boolean;
}

export function articleToReaderDocument(
  a: ArticleReaderInput,
  otherAbstracts: readonly (string | null)[] = [],
): ReaderDocument {
  const abstractParagraphs = a.abstract ? splitParagraphs(a.abstract) : [];
  const detailLines = [
    a.authors ? `Authors: ${a.authors}` : '',
    a.journal ? `Journal: ${a.journal}` : '',
    a.date ? `Published: ${a.date}` : '',
    a.isPreprint ? 'Preprint — not yet peer reviewed.' : '',
  ].filter(Boolean);
  const usable = (s: string) => s.length >= 40 && s.length <= 260;
  const otherSentences = otherAbstracts
    .filter((x): x is string => Boolean(x))
    .flatMap(splitSentences)
    .filter(usable);
  return {
    id: `article:${a.id}`,
    kind: 'article',
    title: a.title,
    subtitle: [a.date, a.journal].filter(Boolean).join(' · '),
    sourceLabel: a.journal || 'Europe PMC / PubMed',
    sourceUrl: a.url,
    sections: [
      {
        id: 'abstract',
        titleEn: 'Abstract',
        titleBn: 'সারাংশ',
        paragraphsEn: abstractParagraphs.length
          ? abstractParagraphs
          : [
              'The abstract is unavailable for this article, so there is no article text to read in the app. Use the original article link below to read it at the source.',
            ],
        paragraphsBn: abstractParagraphs.length
          ? []
          : [
              'এই প্রবন্ধের সারাংশ পাওয়া যায়নি, তাই অ্যাপে পড়ার মতো প্রবন্ধের লেখা নেই। নিচের মূল প্রবন্ধের লিংক দিয়ে উৎসে পড়ুন।',
            ],
      },
      ...(detailLines.length
        ? [
            {
              id: 'details',
              titleEn: 'About this article',
              titleBn: 'এই প্রবন্ধ সম্পর্কে',
              paragraphsEn: detailLines,
              paragraphsBn: [],
            } satisfies ReaderSection,
          ]
        : []),
    ],
    mcqSourceEn: a.abstract ? splitSentences(a.abstract).filter(usable) : [],
    // Distractors are real lines from other loaded articles; when none are
    // loaded, curated key points are used and the question still only asks
    // which line is from this abstract.
    mcqDistractorEn: [
      ...otherSentences,
      ...LEARNING_RESOURCES.flatMap((x) => x.keyPoints),
    ],
    mcqSourceBn: [],
    mcqDistractorBn: [],
    mcqFixed: [],
  };
}

/** Plain text of a document in one language (EN fallback per section). */
export function readerPlainText(doc: ReaderDocument, lang: ReaderLang): string {
  return doc.sections
    .map((s) => {
      const title = lang === 'bn' ? s.titleBn : s.titleEn;
      const body =
        lang === 'bn' && s.paragraphsBn.length ? s.paragraphsBn : s.paragraphsEn;
      return [title, ...body].join('\n');
    })
    .join('\n\n');
}

export function readerHasBangla(doc: ReaderDocument): boolean {
  return doc.sections.some((s) => s.paragraphsBn.length > 0);
}

/* ------------------------- chapter search ------------------------- */

/** Lowercase + strip Latin accents; Bengali script is left intact. */
export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase();
}

export interface ReaderSearchMatch {
  sectionId: string;
  sectionTitleEn: string;
  sectionTitleBn: string;
  /** -1 when the match is in the section title. */
  paragraphIndex: number;
  lang: ReaderLang;
  snippet: string;
}

export function searchReaderDocument(
  doc: ReaderDocument,
  query: string,
): ReaderSearchMatch[] {
  const needle = normalizeForSearch(query.trim());
  if (needle.length < 2) return [];
  const matches: ReaderSearchMatch[] = [];
  const snippetOf = (text: string) => {
    const at = normalizeForSearch(text).indexOf(needle);
    if (at < 0) return text.slice(0, 140);
    const start = Math.max(0, at - 50);
    const end = Math.min(text.length, at + needle.length + 70);
    return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
  };
  for (const section of doc.sections) {
    const base = {
      sectionId: section.id,
      sectionTitleEn: section.titleEn,
      sectionTitleBn: section.titleBn,
    };
    if (
      normalizeForSearch(section.titleEn).includes(needle) ||
      normalizeForSearch(section.titleBn).includes(needle)
    ) {
      matches.push({
        ...base,
        paragraphIndex: -1,
        lang: normalizeForSearch(section.titleBn).includes(needle) ? 'bn' : 'en',
        snippet: `${section.titleEn} · ${section.titleBn}`,
      });
    }
    const scan = (paragraphs: string[], lang: ReaderLang) => {
      paragraphs.forEach((p, i) => {
        if (normalizeForSearch(p).includes(needle)) {
          matches.push({ ...base, paragraphIndex: i, lang, snippet: snippetOf(p) });
        }
      });
    };
    scan(section.paragraphsEn, 'en');
    scan(section.paragraphsBn, 'bn');
  }
  return matches;
}

export interface HighlightSegment {
  text: string;
  match: boolean;
}

/** Splits `text` into plain/highlighted segments for `query`. */
export function highlightSegments(text: string, query: string): HighlightSegment[] {
  const needle = normalizeForSearch(query.trim());
  if (needle.length < 2) return [{ text, match: false }];
  // Map each normalized character back to its original index so accent
  // stripping cannot shift highlight positions.
  let normalized = '';
  const indexMap: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const piece = normalizeForSearch(text[i]);
    for (const ch of piece) {
      normalized += ch;
      indexMap.push(i);
    }
  }
  const segments: HighlightSegment[] = [];
  let cursor = 0; // original index
  let from = 0; // normalized index
  for (;;) {
    const at = normalized.indexOf(needle, from);
    if (at < 0) break;
    const start = indexMap[at];
    const endNorm = at + needle.length - 1;
    const end = (indexMap[endNorm] ?? start) + 1;
    if (start > cursor) segments.push({ text: text.slice(cursor, start), match: false });
    segments.push({ text: text.slice(start, end), match: true });
    cursor = end;
    from = at + needle.length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false });
  return segments.length ? segments : [{ text, match: false }];
}

/* ------------------------------ MCQ ------------------------------ */

export interface McqQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  /** The real source line behind the correct answer. */
  explanation: string;
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededShuffle<T>(items: readonly T[], seedText: string): T[] {
  let state = hashSeed(seedText) || 1;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const sameLine = (a: string, b: string) =>
  normalizeForSearch(a.trim()) === normalizeForSearch(b.trim());

function buildQuestion(
  id: string,
  question: string,
  correct: string,
  distractors: readonly string[],
  seedText: string,
): McqQuestion | null {
  const unique: string[] = [];
  for (const d of seededShuffle(distractors, `${seedText}:distractors`)) {
    if (sameLine(d, correct) || unique.some((u) => sameLine(u, d))) continue;
    unique.push(d);
    if (unique.length === 3) break;
  }
  if (unique.length < 2) return null;
  const options = seededShuffle([correct, ...unique], `${seedText}:options`);
  return {
    id,
    question,
    options,
    correctIndex: options.indexOf(correct),
    explanation: correct,
  };
}

/**
 * One small MCQ round, deterministic for (document, language, round):
 * the same round always shows the same questions in the same order, and
 * "play again" (round + 1) rotates to other lines from the same text.
 */
export function generateMcqRound(
  doc: ReaderDocument,
  options: { lang: ReaderLang; round?: number; count?: number },
): McqQuestion[] {
  const round = Math.max(0, Math.floor(options.round ?? 0));
  const count = Math.min(5, Math.max(1, Math.floor(options.count ?? 4)));
  const lang = options.lang;
  const questions: McqQuestion[] = [];

  for (const [i, fixed] of doc.mcqFixed.entries()) {
    const q = buildQuestion(
      `${doc.id}:fixed:${i}`,
      lang === 'bn' ? fixed.questionBn : fixed.questionEn,
      fixed.correct,
      fixed.distractors,
      `${doc.id}:${lang}:${round}:fixed:${i}`,
    );
    if (q) questions.push(q);
  }

  const source = lang === 'bn' && doc.mcqSourceBn.length ? doc.mcqSourceBn : doc.mcqSourceEn;
  const distractors =
    lang === 'bn' && doc.mcqSourceBn.length ? doc.mcqDistractorBn : doc.mcqDistractorEn;
  const questionText =
    doc.kind === 'article'
      ? lang === 'bn'
        ? 'নিচের কোন বাক্যটি এই প্রবন্ধের সারাংশ থেকে নেওয়া?'
        : "Which statement is from this article's abstract?"
      : lang === 'bn' && doc.mcqSourceBn.length
        ? `নিচের কোনটি “${doc.title}”-এর সংক্ষেপের অংশ?`
        : `Which of these is a key takeaway from “${doc.title}”?`;

  const rotated = seededShuffle(source, `${doc.id}:${lang}:${round}:source`);
  for (const [i, correct] of rotated.entries()) {
    if (questions.length >= count) break;
    const q = buildQuestion(
      `${doc.id}:${lang}:${round}:${i}`,
      questionText,
      correct,
      distractors,
      `${doc.id}:${lang}:${round}:${i}`,
    );
    if (q) questions.push(q);
  }
  return questions.slice(0, count);
}
