/**
 * Per-chapter flowchart diagrams for Learning.
 *
 * Abid's requirement: a good diagram for every chapter, different in
 * each chapter — never the same generic diagram everywhere. Generic
 * shapes (flow boxes, steps, cycle, decision split, triangle) carry
 * THAT chapter's key words / key ideas, flowchart-style, so the reader
 * gets the idea before reading. Hand-written entries below cover every
 * resource/book chapter; any other section (overview, key points,
 * article abstract parts…) gets a diagram built from its own text —
 * its title plus the opening key phrase of each paragraph — so it is
 * still specific to that chapter, in both languages.
 */
import type { ReaderSection } from './learning';

export type DiagramShape = 'flow' | 'steps' | 'cycle' | 'split' | 'triangle';

export interface DiagramNode {
  en: string;
  bn: string;
}

export interface ChapterDiagram {
  shape: DiagramShape;
  titleEn: string;
  titleBn: string;
  captionEn: string;
  captionBn: string;
  nodes: DiagramNode[];
}

type Entry = [
  shape: DiagramShape,
  titleEn: string,
  titleBn: string,
  captionEn: string,
  captionBn: string,
  nodes: [en: string, bn: string][],
];

const toDiagram = ([shape, titleEn, titleBn, captionEn, captionBn, nodes]: Entry): ChapterDiagram => ({
  shape,
  titleEn,
  titleBn,
  captionEn,
  captionBn,
  nodes: nodes.map(([en, bn]) => ({ en, bn })),
});

/** Key: `${docId}:${sectionId}`. */
const CHAPTER_DIAGRAMS: Record<string, Entry> = {
  // ---- CCI Panic ----
  'cci-panic:alarm-system': ['flow', 'The body alarm', 'শরীরের অ্যালার্ম',
    'The alarm can ring at full volume — loud and frightening, and it usually settles. Worrying symptoms still mean call 999 first.',
    'বিপদ ছাড়াও অ্যালার্ম বাজতে পারে — জোরালো ও ভয়ংকর, আর সাধারণত তা শান্ত হয়। উদ্বেগজনক লক্ষণ থাকলে আগে 999-এ কল করুন।',
    [['Alarm rings', 'অ্যালার্ম বাজে'], ['Heart races', 'হৃৎস্পন্দন বাড়ে'], ['Alarm can ring without danger', 'বিপদ ছাড়াও অ্যালার্ম বাজতে পারে'], ['Wave usually settles', 'ঢেউ সাধারণত শান্ত হয়']]],
  'cci-panic:panic-cycle': ['cycle', 'How the cycle turns', 'চক্র কীভাবে ঘোরে',
    'Each step feeds the next — and the cycle can slow at any step.',
    'প্রতিটি ধাপ পরেরটিকে বাড়ায় — আর যেকোনো ধাপে চক্র ধীর হতে পারে।',
    [['Sensation', 'অনুভূতি'], ['“Catastrophe!”', '“বিপর্যয়!”'], ['Fear rises', 'ভয় বাড়ে'], ['Body reacts more', 'শরীরের প্রতিক্রিয়া বাড়ে']]],
  'cci-panic:safety-behaviours': ['split', 'Relief now, fear later', 'এখন স্বস্তি, পরে ভয়',
    'Safety behaviours calm today but teach the brain the danger was real.',
    'নিরাপত্তা আচরণ আজ শান্ত করে, কিন্তু মস্তিষ্ককে শেখায় বিপদটা আসল ছিল।',
    [['Safety behaviour', 'নিরাপত্তা আচরণ'], ['Short relief', 'সাময়িক স্বস্তি'], ['Brain learns: danger!', 'মস্তিষ্ক শেখে: বিপদ!'], ['Drop slowly → new lesson', 'ধীরে ছাড়ুন → নতুন শিক্ষা']]],
  'cci-panic:facing-gradually': ['steps', 'Small steps up', 'ছোট ধাপে ওপরে',
    'Chosen, manageable steps — repeated until ordinary. Setbacks are part of it.',
    'বেছে নেওয়া, সামলানো যায় এমন ধাপ — সাধারণ না হওয়া পর্যন্ত অনুশীলন। পিছিয়ে পড়া এরই অংশ।',
    [['Pick a small step', 'ছোট ধাপ বাছুন'], ['Face it', 'মুখোমুখি হোন'], ['Repeat till ordinary', 'সাধারণ না হওয়া পর্যন্ত করুন'], ['Next step', 'পরের ধাপ']]],
  // ---- CCI Worry ----
  'cci-worry:worry-process': ['cycle', 'The worry process', 'দুশ্চিন্তার প্রক্রিয়া',
    'It is the process, not the topic: scan, demand certainty, rehearse “what if”.',
    'বিষয় নয়, প্রক্রিয়াটাই মূল: খোঁজা, নিশ্চয়তা চাওয়া, “যদি এমন হয়” মহড়া।',
    [['Scan for threat', 'বিপদ খোঁজা'], ['Demand certainty', 'নিশ্চয়তা দাবি'], ['“What if…” rehearsal', '“যদি এমন হয়…” মহড়া'], ['More scanning', 'আরও খোঁজা']]],
  'cci-worry:solvable-or-not': ['split', 'Solvable or hypothetical?', 'সমাধানযোগ্য, নাকি কল্পনা?',
    'One question sorts the worry: can I act on this now?',
    'একটি প্রশ্ন দুশ্চিন্তা আলাদা করে: এ নিয়ে এখন কাজ করা যায় কি?',
    [['Can I act now?', 'এখন কাজ করা যায়?'], ['Yes → small plan, first step', 'হ্যাঁ → ছোট পরিকল্পনা, প্রথম ধাপ'], ['No → let it rest', 'না → বিশ্রাম দিন']]],
  'cci-worry:attention-and-postponing': ['steps', 'Shift and postpone', 'মনোযোগ সরান, পিছিয়ে দিন',
    'Move attention outward; give worry a scheduled time instead of on demand.',
    'মনোযোগ বাইরে ফেরান; চাইলেই নয়, দুশ্চিন্তাকে নির্দিষ্ট সময় দিন।',
    [['Worry appears', 'দুশ্চিন্তা আসে'], ['Note it down', 'লিখে রাখুন'], ['Focus outward', 'বাইরে মনোযোগ'], ['Return at set time', 'নির্দিষ্ট সময়ে ফিরুন']]],
  'cci-worry:certainty-experiments': ['flow', 'Test the belief', 'বিশ্বাস পরীক্ষা করুন',
    'Worry less on purpose and watch what actually happens.',
    'ইচ্ছা করে কম দুশ্চিন্তা করে দেখুন আসলে কী হয়।',
    [['“Worry keeps me ready”', '“দুশ্চিন্তাই প্রস্তুত রাখে”'], ['Worry less, on purpose', 'ইচ্ছা করে কম দুশ্চিন্তা'], ['Still prepared', 'তবু প্রস্তুত'], ['Uncertainty gets easier', 'অনিশ্চয়তা সহজ হয়']]],
  // ---- CCI Health Anxiety ----
  'cci-health-anxiety:body-vigilance': ['flow', 'Attention is an amplifier', 'মনোযোগ অ্যামপ্লিফায়ার',
    'The closer you monitor the body, the louder normal sensations get.',
    'শরীর যত কাছ থেকে দেখবেন, স্বাভাবিক অনুভূতি তত জোরালো শোনাবে।',
    [['Scan the body', 'শরীরে নজর'], ['Normal sensation', 'স্বাভাবিক অনুভূতি'], ['Sounds louder', 'জোরালো শোনায়'], ['Look outward → quieter', 'বাইরে তাকান → শান্ত']]],
  'cci-health-anxiety:checking-reassurance': ['cycle', 'The checking cycle', 'পরীক্ষা করার চক্র',
    'Checking calms briefly, then doubt returns stronger.',
    'পরীক্ষা কিছুক্ষণ শান্ত করে, তারপর সন্দেহ আরও জোরে ফিরে আসে।',
    [['Doubt', 'সন্দেহ'], ['Check / search / ask', 'পরীক্ষা / খোঁজা / জিজ্ঞাসা'], ['Brief calm', 'সাময়িক শান্তি'], ['Doubt returns', 'সন্দেহ ফিরে আসে']]],
  'cci-health-anxiety:sensation-vs-meaning': ['split', 'Fact or interpretation?', 'তথ্য, নাকি ব্যাখ্যা?',
    'Name the sensation first, the meaning second — space appears between them.',
    'প্রথমে অনুভূতি, তারপর অর্থ বলুন — মাঝখানে জায়গা তৈরি হয়।',
    [['Sensation = fact', 'অনুভূতি = তথ্য'], ['Meaning = interpretation', 'অর্থ = ব্যাখ্যা'], ['Choose a calmer reading', 'শান্ত ব্যাখ্যা বাছুন']]],
  'cci-health-anxiety:tolerating-uncertainty': ['steps', 'Small doses of not-knowing', 'না-জানার ছোট মাত্রা',
    'Delay the search, leave the question open, watch anxiety fall on its own.',
    'খোঁজা পিছিয়ে দিন, প্রশ্ন খোলা রাখুন, দেখুন উদ্বেগ নিজেই নামে।',
    [['“Not 100% sure”', '“১০০% নিশ্চিত নই”'], ['Delay checking', 'পরীক্ষা পিছিয়ে দিন'], ['Anxiety rises…', 'উদ্বেগ ওঠে…'], ['…and falls alone', '…নিজেই নামে']]],
  // ---- WHO Stress ----
  'who-stress:grounding-skill': ['steps', 'Grounding 5-4-3-2-1', 'গ্রাউন্ডিং ৫-৪-৩-২-১',
    'Your senses anchor you in the present moment.',
    'ইন্দ্রিয়গুলো আপনাকে বর্তমান মুহূর্তে ধরে রাখে।',
    [['5 see', '৫ দেখুন'], ['4 touch', '৪ ছুঁন'], ['3 hear', '৩ শুনুন'], ['2 smell', '২ গন্ধ'], ['1 taste', '১ স্বাদ']]],
  'who-stress:unhooking': ['flow', 'Unhook from the thought', 'ভাবনা থেকে আলাদা হোন',
    'A thought is a passing mental event, not a command.',
    'ভাবনা ক্ষণস্থায়ী মানসিক ঘটনা, আদেশ নয়।',
    [['Thought hooks', 'ভাবনা আঁকড়ে ধরে'], ['“I notice this thought…”', '“আমি লক্ষ করছি এই ভাবনা…”'], ['Thought passes', 'ভাবনা কেটে যায়'], ['Back to now', 'বর্তমানে ফিরুন']]],
  'who-stress:make-room-kindness': ['flow', 'Make room, kindly', 'জায়গা দিন, সদয়ভাবে',
    'Fighting feelings makes them louder; room + kindness softens them.',
    'অনুভূতির সঙ্গে লড়াই করলে তা জোরালো হয়; জায়গা + সদয়তা নরম করে।',
    [['Painful feeling', 'কষ্টের অনুভূতি'], ['Stop fighting', 'লড়াই থামান'], ['Breathe around it', 'চারপাশে শ্বাস নিন'], ['Kind words to self', 'নিজেকে সদয় কথা']]],
  'who-stress:values-action': ['steps', 'One valued action', 'একটি মূল্যবোধের কাজ',
    'You do not have to feel calm first. One small action today is enough.',
    'আগে শান্ত হতে হবে না। আজ একটি ছোট কাজই যথেষ্ট।',
    [['My value', 'আমার মূল্যবোধ'], ['Small action today', 'আজ ছোট কাজ'], ['Anxiety can come too', 'উদ্বেগও আসতে পারে'], ['Direction, not destination', 'দিক, গন্তব্য নয়']]],
  // ---- NHS Panic ----
  'nhs-panic:adrenaline-surge': ['flow', 'The adrenaline surge', 'অ্যাড্রেনালিনের ঢেউ',
    'Fight-or-flight switches on hard — then peaks and passes.',
    'লড়াই-বা-পালানো জোরে চালু হয় — তারপর চরমে উঠে কেটে যায়।',
    [['Adrenaline surge', 'অ্যাড্রেনালিনের ঢেউ'], ['Heart pounds', 'বুক ধড়ফড়'], ['Peak', 'চরম মুহূর্ত'], ['Passes in minutes', 'কয়েক মিনিটে কেটে যায়']]],
  'nhs-panic:cycle-and-avoidance': ['cycle', 'Cycle + avoidance', 'চক্র + এড়ানো',
    'Avoidance: relief today, a smaller world tomorrow.',
    'এড়ানো: আজ স্বস্তি, কাল ছোট জগৎ।',
    [['Sensation', 'অনুভূতি'], ['“This is dangerous”', '“এটা বিপজ্জনক”'], ['Avoid the place', 'জায়গা এড়ানো'], ['World shrinks', 'জগৎ ছোট হয়']]],
  'nhs-panic:record-and-thoughts': ['steps', 'Record, then check', 'হিসাব রাখুন, যাচাই করুন',
    'Your own record shows patterns and progress memory hides.',
    'নিজের হিসাব ধাঁচ ও অগ্রগতি দেখায় যা স্মৃতি লুকিয়ে রাখে।',
    [['When / where', 'কখন / কোথায়'], ['What I feared', 'যা ভয় পেয়েছিলাম'], ['What happened', 'আসলে যা হলো'], ['Balanced thought', 'ভারসাম্যপূর্ণ ভাবনা']]],
  'nhs-panic:facing-and-help': ['steps', 'Face gradually, get help', 'ধীরে মুখোমুখি, সাহায্য নিন',
    'Chosen steps expand your world; asking for help is a step.',
    'বেছে নেওয়া ধাপ জগৎ বড় করে; সাহায্য চাওয়া একটি ধাপ।',
    [['Chosen small step', 'বেছে নেওয়া ছোট ধাপ'], ['Face it gently', 'আস্তে মুখোমুখি'], ['World expands', 'জগৎ বড় হয়'], ['Help if it shrinks', 'ছোট হলে সাহায্য নিন']]],
  // ---- Books ----
  'mastery-anxiety-panic:what-you-practise': ['steps', 'The structured program', 'সাজানো প্রোগ্রাম',
    'Understand, track, rework thoughts, face sensations and situations.',
    'বুঝুন, হিসাব রাখুন, ভাবনা সাজান, অনুভূতি ও পরিস্থিতির মুখোমুখি হোন।',
    [['Understand panic', 'প্যানিক বুঝুন'], ['Track it', 'হিসাব রাখুন'], ['Rework thoughts', 'ভাবনা নতুন করে সাজান'], ['Face step by step', 'ধাপে ধাপে মুখোমুখি']]],
  'mastery-anxiety-panic:how-to-read': ['flow', 'Read → practise → continue', 'পড়ুন → অনুশীলন → এগোন',
    'Exercises matter more than finishing chapters quickly.',
    'অধ্যায় দ্রুত শেষের চেয়ে অনুশীলন বেশি গুরুত্বপূর্ণ।',
    [['Read a little', 'অল্প পড়ুন'], ['Practise', 'অনুশীলন করুন'], ['Keep records private', 'হিসাব ব্যক্তিগত রাখুন'], ['Too hard? Smaller step', 'কঠিন? ছোট ধাপ']]],
  'overcoming-panic-agoraphobia:what-you-practise': ['flow', 'Places that feel unsafe', 'অনিরাপদ মনে হওয়া জায়গা',
    'Avoidance grows quietly around feared places — confidence can regrow.',
    'ভয়ের জায়গার চারপাশে এড়ানো নীরবে বাড়ে — আত্মবিশ্বাস আবার বাড়তে পারে।',
    [['Feared place', 'ভয়ের জায়গা'], ['Avoidance grows', 'এড়ানো বাড়ে'], ['Gradual CBT steps', 'ধীর CBT ধাপ'], ['Confidence returns', 'আত্মবিশ্বাস ফেরে']]],
  'overcoming-panic-agoraphobia:how-to-read': ['steps', 'Your own ladder', 'নিজের সিঁড়ি',
    'Easiest to harder, repeat each step until ordinary.',
    'সহজ থেকে কঠিন, প্রতিটি ধাপ সাধারণ না হওয়া পর্যন্ত করুন।',
    [['Most avoided place', 'সবচেয়ে এড়ানো জায়গা'], ['Build a ladder', 'সিঁড়ি বানান'], ['Repeat a step', 'ধাপ অনুশীলন করুন'], ['Climb when ordinary', 'সাধারণ হলে উঠুন']]],
  'panic-attacks-workbook:what-you-practise': ['triangle', 'Warm, plain-spoken coping', 'উষ্ণ, সহজ ভাষায় মোকাবিলা',
    'What panic is, why it convinces, skills at your own pace.',
    'প্যানিক কী, কেন বিশ্বাসযোগ্য, নিজের গতিতে দক্ষতা।',
    [['What panic is', 'প্যানিক কী'], ['Why it convinces', 'কেন বিশ্বাসযোগ্য'], ['Skills, your pace', 'দক্ষতা, আপনার গতি']]],
  'panic-attacks-workbook:how-to-read': ['flow', 'Short sittings, one skill', 'ছোট বসা, একটি দক্ষতা',
    'Notice which explanations calm you; return to them in hard weeks.',
    'কোন ব্যাখ্যা শান্ত করে লক্ষ করুন; কঠিন সপ্তাহে সেখানে ফিরুন।',
    [['Short sitting', 'ছোট বসা'], ['One skill', 'একটি দক্ষতা'], ['What calmed me?', 'কী শান্ত করল?'], ['Return in hard weeks', 'কঠিন সপ্তাহে ফিরুন']]],
  'mind-over-mood:what-you-practise': ['steps', 'The thought record', 'ভাবনার হিসাব',
    'Situation, automatic thought, evidence both ways, balanced alternative.',
    'পরিস্থিতি, হঠাৎ ভাবনা, দুই দিকের প্রমাণ, ভারসাম্যপূর্ণ বিকল্প।',
    [['Situation', 'পরিস্থিতি'], ['Automatic thought', 'হঠাৎ আসা ভাবনা'], ['Evidence for / against', 'পক্ষে / বিপক্ষে প্রমাণ'], ['Balanced alternative', 'ভারসাম্যপূর্ণ বিকল্প']]],
  'mind-over-mood:how-to-read': ['flow', 'Fair, not forced-positive', 'ন্যায্য, জোর করে ইতিবাচক নয়',
    'Early chapters build the habit; use real recent moments.',
    'শুরুর অধ্যায় অভ্যাস গড়ে; সাম্প্রতিক আসল মুহূর্ত ব্যবহার করুন।',
    [['Early chapters slowly', 'শুরুর অধ্যায় ধীরে'], ['Real moments', 'আসল মুহূর্ত'], ['Thought-record habit', 'ভাবনা-হিসাবের অভ্যাস'], ['Fair thought', 'ন্যায্য ভাবনা']]],
  'anxiety-phobia-workbook:what-you-practise': ['flow', 'Many tools, keep your fit', 'অনেক উপায়, মানানসই রাখুন',
    'Breathing, muscle relaxation, self-talk, lifestyle — wider than panic.',
    'শ্বাস, পেশি শিথিলকরণ, নিজের সঙ্গে কথা, জীবনযাপন — প্যানিকের চেয়ে বিস্তৃত।',
    [['Breathing', 'শ্বাস'], ['Muscle relaxation', 'পেশি শিথিলকরণ'], ['Self-talk', 'নিজের সঙ্গে কথা'], ['Lifestyle', 'জীবনযাপন']]],
  'anxiety-phobia-workbook:how-to-read': ['split', 'Reference shelf, not a race', 'তাকের বই, দৌড় নয়',
    'Dip into this week’s difficulty; two trusted tools beat twenty collected.',
    'এই সপ্তাহের কষ্টের অধ্যায়ে যান; বিশ্বস্ত দুটি উপায় বিশটির চেয়ে ভালো।',
    [['This week’s difficulty', 'এই সপ্তাহের কষ্ট'], ['Practise that chapter', 'সেই অধ্যায় অনুশীলন'], ['Note what helped', 'কী সাহায্য করল লিখুন'], ['Keep 2–3 tools', '২–৩টি উপায় রাখুন']]],
};

/** Opening key phrase of a paragraph: first clause, word-capped. */
function keyPhrase(text: string, maxWords = 6): string {
  const firstSentence = text.split(/(?<=[.!?।])\s/)[0] ?? text;
  const clause = firstSentence.split(/[:;—–,-]\s/)[0] ?? firstSentence;
  const words = clause.trim().split(/\s+/).filter(Boolean);
  const picked = words.slice(0, maxWords).join(' ');
  return words.length > maxWords ? `${picked}…` : picked.replace(/[.!?।]+$/, '');
}

const SHAPES: DiagramShape[] = ['flow', 'steps', 'cycle', 'split', 'triangle'];

function hashOf(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return hash;
}

/**
 * Diagram for one chapter: hand-written key ideas when we have them,
 * otherwise built from this chapter's own paragraphs (title + opening
 * key phrase of each paragraph, EN and BN separately), so no two
 * chapters show the same diagram.
 */
export function diagramForChapter(docId: string, section: ReaderSection): ChapterDiagram {
  // Reader doc ids are prefixed (`resource:cci-panic`, `book:mind-over-mood`).
  const bareDocId = docId.replace(/^(resource|book|article):/, '');
  const hand = CHAPTER_DIAGRAMS[`${bareDocId}:${section.id}`];
  if (hand) return toDiagram(hand);

  const enPhrases = section.paragraphsEn.slice(0, 4).map((p) => keyPhrase(p));
  const bnPhrases = section.paragraphsBn.slice(0, 4).map((p) => keyPhrase(p));
  const count = Math.max(enPhrases.length, bnPhrases.length, 1);
  const nodes: DiagramNode[] = Array.from({ length: count }, (_, i) => ({
    en: enPhrases[i] ?? section.titleEn,
    bn: bnPhrases[i] ?? section.titleBn,
  }));
  const shape = SHAPES[hashOf(`${docId}:${section.id}`) % SHAPES.length];
  return {
    shape: nodes.length === 3 ? 'triangle' : shape === 'triangle' ? 'flow' : shape,
    titleEn: `Key ideas: ${section.titleEn}`,
    titleBn: `মূল ধারণা: ${section.titleBn}`,
    captionEn: 'The key ideas of this chapter, in order — the full text follows below.',
    captionBn: 'এই অধ্যায়ের মূল ধারণাগুলো, পরপর — পুরো লেখা নিচে আছে।',
    nodes,
  };
}

export const HAND_DIAGRAM_KEYS = Object.keys(CHAPTER_DIAGRAMS);
