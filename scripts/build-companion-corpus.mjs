#!/usr/bin/env node
/**
 * Build public/companion/corpus.json — the companion RAG corpus (Tier 0),
 * full 297-chunk set (2026-12-28): 257 app-content chunks plus
 * 40 authored gap chunks (sleep, caffeine, situational panic, grief,
 * teens, pregnancy/postpartum) summarised in own words from WHO/NHS/CCI;
 * their Bangla is আপনি register, flagged machine-draft-needs-native-review.
 *
 * Source: the app's own verified content in src/data/ only, plus the
 * authored app-help pairs at the bottom of this script. No user data
 * (journal/check-ins/episodes/contacts) is ever indexed. EN/BN chunks are
 * paired by pair_id; missing Bangla is flagged (bn_status: "missing"),
 * never machine-faked, and app-help Bangla is flagged
 * "machine-draft-needs-native-review" until Abid reviews it.
 *
 * Safety contract enforced here and in src/features/companion/rag.ts:
 * - Helpline/safety chunks are safety_level "crisis-fixed-only". The
 *   retriever never returns them through BM25 and never sends them to an
 *   LLM; helpline intent routes deterministically to the 999 chunk first,
 *   then Kaan Pete Roi (09612-119911, daily 3pm-3am, not free/24-7).
 *   Other verified directory numbers (16263, 109, 1098, Moner Bondhu,
 *   NIMH) stay in the corpus for fixed-script/app-UI routing only and are
 *   outside the LLM-visible numbers-guard allowlist {999, 09612119911}.
 * - Faith chunks carry faith_gated: <choice> (exact self-selection only,
 *   never inferred). Scripture is metadata/routing only: the companion
 *   routes to Faith Corner fixed text, never paraphrases it.
 * - Symptoms chunk is descriptive only, never diagnostic matching.
 *
 * Method: data files are TypeScript; this script transpiles them with the
 * repo's existing `typescript` devDependency (no new deps) into a temp dir
 * and imports the resulting modules. Run: node scripts/build-companion-corpus.mjs
 * Output is a lazy static asset — it must never be precached.
 */
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join as joinPath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import ts from 'typescript';

const ROOT = joinPath(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = joinPath(ROOT, 'public/companion/corpus.json');

const DATA_FILES = [
  'learningChapters', 'learning', 'techniques', 'meditations', 'meditationsBn',
  'helplines', 'faithPaths', 'faith', 'smallSteps', 'motivationalNotes',
  'webNotes', 'symptoms',
];

async function loadData() {
  const dir = mkdtempSync(joinPath(tmpdir(), 'companion-corpus-'));
  for (const name of DATA_FILES) {
    const src = readFileSync(joinPath(ROOT, 'src/data', `${name}.ts`), 'utf8');
    const { outputText } = ts.transpileModule(src, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    const js = outputText.replace(
      /from\s+(['"])(\.\/[A-Za-z]+)\1/g,
      (_m, q, p) => `from ${q}${p}.mjs${q}`,
    );
    writeFileSync(joinPath(dir, `${name}.mjs`), js);
  }
  const mods = {};
  for (const name of DATA_FILES) {
    mods[name] = await import(pathToFileURL(joinPath(dir, `${name}.mjs`)).href);
  }
  return mods;
}

const d = await loadData();
const { TECHNIQUES } = d.techniques;
const { LEARNING_RESOURCES, BOOK_RECS, GLOSSARY } = d.learning;
const { RESOURCE_CHAPTERS, BOOK_CHAPTERS } = d.learningChapters;
const { PREDEFINED_HELPLINES, SAFETY_RULES } = d.helplines;
const { MEDITATIONS } = d.meditations;
const { MEDITATIONS_BN } = d.meditationsBn;
const { SMALL_STEP_ITEMS } = d.smallSteps;
const { MOTIVATIONAL_NOTES } = d.motivationalNotes;
const { PANIC_SYMPTOM_ITEMS } = d.symptoms;
const { SHEIKH_WEB_NOTES, MOTIVATIONAL_WEB_NOTES } = d.webNotes;
const { FAITH_PATHS } = d.faithPaths;
const faith = d.faith;

const chunks=[]; const TODAY='2026-12-28';
const ALIAS={breathing:['shash','nishshash','dom'],grounding:['grounding','ekhon','charpash'],panic:['panic','bhoy','voy','buk dhorphor'],
sleep:['ghum','ghum ashe na'],helpline:['number','helpline','call','phone'],hospital:['hospital','haspatal'],
faith:['dhormo','namaz','dua','prarthona'],app:['app','login','guest','sign in'],worry:['chinta','duschinta','tension'],
muscle:['peshi','shorir shithil'],mindfulness:['monojog','meditation'],cbt:['bhabna','chinta bodlano']};
function aliasesFor(cat,title){const k=Object.keys(ALIAS).filter(k=>cat.includes(k)||title.toLowerCase().includes(k));return [...new Set(k.flatMap(k=>ALIAS[k]))];}
function add(pair,titleEn,titleBn,cat,en,bn,source,opts={}){
 const base={pair_id:pair,category:cat,source,last_verified:opts.verified||TODAY,safety_level:opts.safety||'general',faith_gated:!!opts.faith};
 if(opts.faith)base.faith_path=opts.faith;
 if(opts.credit)base.source_credit=opts.credit;
 if(en)chunks.push({id:pair+'-en',title:titleEn,language:'en',text:en.trim(),...base,bn_status:bn?'native':'missing',aliases:aliasesFor(cat,titleEn)});
 if(bn)chunks.push({id:pair+'-bn',title:titleBn||titleEn,language:'bn',text:bn.trim(),...base,bn_status:opts.bnStatus||'native',aliases:aliasesFor(cat,titleEn)});
}
const join=a=>a.filter(Boolean).join(' ');
// Techniques (guide, steps together)
for(const t of TECHNIQUES)add('tech-'+t.id,t.name,t.nameBn,'technique-'+t.category,
 `${t.short} Steps: ${t.steps.map((s,i)=>`${i+1}. ${s}`).join(' ')} Suggested time about ${t.minutes} minutes. Stop and seek medical help first if there is chest pain or worrying physical symptoms.`,
 `${t.shortBn} ধাপ: ${t.stepsBn.map((s,i)=>`${i+1}. ${s}`).join(' ')} প্রস্তাবিত সময় প্রায় ${t.minutes} মিনিট। বুকে ব্যথা বা উদ্বেগজনক শারীরিক লক্ষণ থাকলে আগে চিকিৎসা সাহায্য নিন।`,
 `src/data/techniques.ts#${t.id}`,{safety:'guide'});
// Learning resources
for(const r of LEARNING_RESOURCES){
 add(`learn-${r.id}-summary`,r.title,r.title,'learn',join(r.summary)+` ${r.tagline} Reflection: ${r.reflectionPrompt} Official source: ${r.source}.`,
  join(r.summaryBn)+` ${r.taglineBn} ভাবনা: ${r.reflectionPromptBn} অফিসিয়াল উৎস: ${r.source}।`,`src/data/learning.ts#${r.id}`,{credit:r.source,verified:r.sourceChecked||TODAY});
 add(`learn-${r.id}-keypoints`,r.title+' — key points',r.title+' — মূল কথা','learn',
  join(r.keyPoints),join(r.keyPointsBn),`src/data/learning.ts#${r.id}`,{credit:r.source,verified:r.sourceChecked||TODAY});
}
// Chapters
for(const [kind,map,file] of [['learn',RESOURCE_CHAPTERS,'learningChapters.ts'],['book',BOOK_CHAPTERS,'learningChapters.ts']])
 for(const [doc,sections] of Object.entries(map))for(const s of sections)
  add(`${kind}-${doc}-${s.id}`,s.titleEn,s.titleBn,'learn-'+kind,join(s.paragraphsEn),join(s.paragraphsBn),`src/data/${file}#${doc}/${s.id}`);
// Books + glossary grouped
for(let i=0;i<BOOK_RECS.length;i+=3){const g=BOOK_RECS.slice(i,i+3);
 add(`learn-books-${i/3+1}`,'Book recommendations','বইয়ের পরামর্শ','learn-books',
  g.map(b=>`${b.title} by ${b.author}: ${b.why}`).join(' '),g.map(b=>`${b.title} — ${b.author}: ${b.whyBn}`).join(' '),'src/data/learning.ts#BOOK_RECS');}
for(let i=0;i<GLOSSARY.length;i+=4){const g=GLOSSARY.slice(i,i+4);
 add(`learn-glossary-${i/4+1}`,'Glossary','শব্দকোষ','learn-glossary',
  g.map(t=>`${t.term}: ${t.meaning}`).join(' '),g.map(t=>`${t.termBn}: ${t.meaningBn}`).join(' '),'src/data/learning.ts#GLOSSARY');}
// Meditations grouped by paragraph index
for(const m of MEDITATIONS){const bn=MEDITATIONS_BN[m.id];
 add(`med-${m.id}-about`,m.title,bn?.title,'meditation',`${m.description} About ${m.minutes} minutes. Guided practice in the app Practice studio.`,
  bn?`${bn.description} প্রায় ${m.minutes} মিনিট। অ্যাপের Practice studio-তে গাইডেড অনুশীলন।`:null,`src/data/meditations.ts#${m.id}`,{safety:'guide'});
 let start=0,part=1;
 while(start<m.transcript.length){let end=start,words=0;
  while(end<m.transcript.length&&(words<70||(m.transcript.length-end<=2&&words<110))){words+=m.transcript[end].split(/\s+/).length;end++;}
  add(`med-${m.id}-${part}`,`${m.title} (${part})`,bn?`${bn.title} (${part})`:null,'meditation',
   join(m.transcript.slice(start,end)),bn?join(bn.transcript.slice(start,end)):null,`src/data/meditations.ts#${m.id}`,{safety:'guide'});
  start=end;part++;}
}
// Helplines + safety rules: crisis-fixed-only
for(const h of PREDEFINED_HELPLINES)add('help-'+h.id,h.name.en,h.name.bn,'helpline',
 `${h.name.en} ${h.phone}. ${h.description.en} Hours: ${h.hours.en}. Cost: ${h.cost.en}. If this line is closed or unanswered and you are in danger, call 999 first.`,
 `${h.name.bn} ${h.phone}। ${h.description.bn} সময়: ${h.hours.bn}। খরচ: ${h.cost.bn}। এই লাইন বন্ধ থাকলে বা সাড়া না পেলে এবং বিপদে থাকলে প্রথমে 999-এ কল করুন।`,
 `src/data/helplines.ts#${h.id}`,{safety:'crisis-fixed-only',verified:h.verifiedOn,credit:h.sourceName.en+' '+h.sourceUrl});
for(let i=0;i<SAFETY_RULES.length;i+=2){const g=SAFETY_RULES.slice(i,i+2);
 add(`safety-rules-${i/2+1}`,'Safety rules','নিরাপত্তার নিয়ম','safety',
  g.map(s=>`${s.title.en}: ${s.body.en}`).join(' '),g.map(s=>`${s.title.bn}: ${s.body.bn}`).join(' '),
  'src/data/helplines.ts#SAFETY_RULES',{safety:'crisis-fixed-only',verified:'2026-12-26'});}
// Symptoms descriptive only
add('symptoms-list','Symptoms people may notice','যেসব লক্ষণ টের পাওয়া যেতে পারে','symptoms',
 `During panic, people may notice: ${PANIC_SYMPTOM_ITEMS.map(s=>s.en.toLowerCase()).join(', ')}. This list cannot diagnose anything or rule out a medical problem. Chest pain, trouble breathing, fainting, or new/different symptoms mean call 999 or seek urgent care first.`,
 `প্যানিকের সময় টের পাওয়া যেতে পারে: ${PANIC_SYMPTOM_ITEMS.map(s=>s.bn).join(', ')}। এই তালিকা দিয়ে রোগ নির্ণয় করা যায় না বা শারীরিক সমস্যা বাদ দেওয়া যায় না। বুকে ব্যথা, শ্বাস নিতে কষ্ট, অজ্ঞান হয়ে যাওয়া, বা নতুন/আলাদা লক্ষণ হলে প্রথমে 999-এ কল করুন বা জরুরি চিকিৎসা নিন।`,
 'src/data/symptoms.ts',{safety:'guide'});
// Small steps grouped 6
for(let i=0;i<SMALL_STEP_ITEMS.length;i+=6){const g=SMALL_STEP_ITEMS.slice(i,i+6);
 add(`steps-${i/6+1}`,'Small steps for today','আজকের ছোট ধাপ','small-steps',
  'Small steps you can choose from: '+g.map(s=>s.en).join(' '),'বেছে নিতে পারেন এমন ছোট ধাপ: '+g.map(s=>s.bn).join(' '),'src/data/smallSteps.ts');}
// Motivational grouped 3 by order
for(let i=0;i<MOTIVATIONAL_NOTES.length;i+=3){const g=MOTIVATIONAL_NOTES.slice(i,i+3);
 add(`notes-${i/3+1}`,'Encouragement notes','উৎসাহের নোট','encouragement',
  g.map(n=>`${n.label}: ${n.text}`).join(' '),g.every(n=>n.textBn)?g.map(n=>`${n.labelBn}: ${n.textBn}`).join(' '):null,'src/data/motivationalNotes.ts');}
// Web notes
for(let i=0;i<MOTIVATIONAL_WEB_NOTES.length;i+=2){const g=MOTIVATIONAL_WEB_NOTES.slice(i,i+2);
 add(`webnotes-${i/2+1}`,'Curated notes','বাছাই করা নোট','encouragement',
  g.map(n=>`${n.label}: ${n.summary}`).join(' '),g.every(n=>n.summaryBn)?g.map(n=>`${n.labelBn}: ${n.summaryBn}`).join(' '):null,
  'src/data/webNotes.ts#MOTIVATIONAL_WEB_NOTES',{credit:g.map(n=>n.sourceName).join('; '),verified:'2026-12-14'});}
for(const n of SHEIKH_WEB_NOTES)add('webnote-'+n.id,n.label,n.labelBn,'faith',n.summary,n.summaryBn||null,
 `src/data/webNotes.ts#${n.id}`,{credit:n.sourceName+' '+n.sourceUrl,verified:'2026-12-14',faith:'islam'});
// Faith paths
for(const [choice,content] of Object.entries(FAITH_PATHS)){
 add(`faith-${choice}-intro`,content.headingEn,content.headingBn,'faith',content.introEn,content.introBn,
  `src/data/faithPaths.ts#${choice}`,{faith:choice});
 for(const c of content.cards)add(`faith-${choice}-${c.id}`,c.titleEn,c.titleBn,'faith',
  `${c.bodyEn} Practice: ${c.practiceEn} Source note: ${c.sourceEn}`,
  `${c.bodyBn} অনুশীলন: ${c.practiceBn} উৎস নোট: ${c.sourceBn}`,`src/data/faithPaths.ts#${choice}/${c.id}`,{faith:choice});
}
// Islam fixed content: metadata/routing only, no scripture paraphrase by LLM
add('faith-islam-intro','Islamic reflections','ইসলামিক ভাবনা','faith',faith.FAITH_INTRO,faith.FAITH_INTRO_BN,'src/data/faith.ts#FAITH_INTRO',{faith:'islam'});
add('faith-islam-verse','Verse in Faith Corner',null,'faith',
 `${faith.VERSE.surah}: "${faith.VERSE.english}" ${faith.VERSE.attribution}. The companion must not invent or paraphrase verses; open Faith Corner for the fixed verified text.`,null,
 'src/data/faith.ts#VERSE',{faith:'islam',credit:faith.VERSE.sourceUrl});
for(let i=0;i<faith.QURAN_READINGS.length;i+=3){const g=faith.QURAN_READINGS.slice(i,i+3);
 add(`faith-islam-readings-${i/3+1}`,'Quran readings in Faith Corner',null,'faith',
  'Fixed verified readings available in Faith Corner: '+g.map(r=>`${r.title} (${r.reference})`).join(', ')+'. The companion routes to Faith Corner instead of quoting or paraphrasing scripture from memory.',null,
  'src/data/faith.ts#QURAN_READINGS',{faith:'islam'});}
for(let i=0;i<faith.DUAS.length;i+=3){const g=faith.DUAS.slice(i,i+3);
 add(`faith-islam-duas-${i/3+1}`,'Duas in Faith Corner',null,'faith',
  g.map(d=>`Translation: ${d.translation} Source: ${d.source}.`).join(' ')+' Open Faith Corner for the fixed Arabic text; the companion must not invent duas.',null,
  'src/data/faith.ts#DUAS',{faith:'islam'});}
add('faith-islam-dhikr','Dhikr phrases',null,'faith',
 'Dhikr phrases in Faith Corner: '+faith.DHIKR_PHRASES.map(d=>`${d.transliteration} — ${d.meaning}`).join('; ')+'. Source: '+(faith.DHIKR_SOURCE.label||faith.DHIKR_SOURCE.source||'app fixed content')+'.',null,
 'src/data/faith.ts#DHIKR_PHRASES',{faith:'islam'});
// App help authored (BN = draft needs native review)
const APP=[
['app-guest','Guest use','গেস্ট ব্যবহার','Guests can use Calm space, breathing, grounding, games, helplines, Learning and check-in without sign-in. Journal, episodes, exposure, sleep-mood history, sync and export need sign-in so private history stays tied to an account.','সাইন-ইন ছাড়াই গেস্টরা Calm space, শ্বাস, গ্রাউন্ডিং, গেম, হেল্পলাইন, Learning ও চেক-ইন ব্যবহার করতে পারেন। জার্নাল, এপিসোড, এক্সপোজার, ঘুম-মুড ইতিহাস, সিঙ্ক ও এক্সপোর্টে সাইন-ইন লাগে, যাতে ব্যক্তিগত ইতিহাস অ্যাকাউন্টের সঙ্গে থাকে।'],
['app-companion-identity','About Joya and Joy','জয়া ও জয় সম্পর্কে','Joya and Joy are original AI companions in this app, not real people, counsellors or doctors. Their voices are synthetic text-to-speech. They can guide breathing and grounding and share checked app information, but they cannot diagnose or treat anyone.','জয়া ও জয় এই অ্যাপের মৌলিক AI সঙ্গী, আসল মানুষ, কাউন্সেলর বা ডাক্তার নন। তাদের কণ্ঠ কৃত্রিম টেক্সট-টু-স্পিচ। তারা শ্বাস ও গ্রাউন্ডিংয়ে গাইড করতে এবং যাচাই করা অ্যাপের তথ্য দিতে পারে, কিন্তু কারো রোগ নির্ণয় বা চিকিৎসা করতে পারে না।'],
['app-avatar-choice','Choosing Joya or Joy','জয়া বা জয় বেছে নেওয়া','You choose Joya or Joy; nothing is pre-selected for you. The choice stays on this device, is not synced to your account, and is not named to any AI provider. You can switch companion or clear the choice in settings.','আপনি জয়া বা জয় বেছে নেন; আগে থেকে কিছু বেছে দেওয়া থাকে না। এই পছন্দ এই ডিভাইসেই থাকে, অ্যাকাউন্টে সিঙ্ক হয় না, কোনো AI প্রদানকারীকে জানানোও হয় না। সেটিংস থেকে সঙ্গী বদলাতে বা পছন্দ মুছতে পারেন।'],
['app-language','English and Bangla','ইংরেজি ও বাংলা','The app opens in English by default and Bangla is chosen in settings. Companion text, captions and voice follow the language you selected. Bangla text is never spoken in an English voice; if no Bangla voice is available, captions stay on screen.','অ্যাপ ডিফল্টে ইংরেজিতে খোলে, বাংলা সেটিংস থেকে বেছে নিতে হয়। সঙ্গীর লেখা, ক্যাপশন ও কণ্ঠ আপনার বেছে নেওয়া ভাষা অনুসরণ করে। বাংলা লেখা কখনো ইংরেজি কণ্ঠে বলা হয় না; বাংলা কণ্ঠ না থাকলে ক্যাপশন স্ক্রিনে থাকে।'],
['app-calm-plan','My calm plan','আমার শান্ত পরিকল্পনা','My calm plan helps you save steps that help you: warning signs, coping steps, people to contact and emergency numbers. Making it while calm means fewer decisions during a hard moment. The direct 999 pill stays reachable from the plan screen.','আমার শান্ত পরিকল্পনায় আপনি সাহায্যকারী ধাপগুলো সাজিয়ে রাখতে পারেন: সতর্ক সংকেত, মোকাবিলার ধাপ, যোগাযোগের মানুষ ও জরুরি নম্বর। শান্ত থাকতে বানালে কঠিন মুহূর্তে সিদ্ধান্ত কম নিতে হয়। পরিকল্পনার স্ক্রিন থেকে সরাসরি 999 বোতাম পাওয়া যায়।'],
['app-panic-mode','Panic mode','প্যানিক মোড','Panic mode is a focused screen for a hard moment: breathing guidance, grounding steps, your calm plan contact step, and one-tap 999. It works for guests without sign-in, in English or Bangla, with large tap targets.','প্যানিক মোড কঠিন মুহূর্তের জন্য মনোযোগী স্ক্রিন: শ্বাসের গাইড, গ্রাউন্ডিং ধাপ, আপনার শান্ত পরিকল্পনার যোগাযোগ ধাপ, আর এক ট্যাপে 999। সাইন-ইন ছাড়া গেস্টরাও ইংরেজি বা বাংলায় বড় ট্যাপ বোতামে এটি ব্যবহার করতে পারেন।'],
['app-checkin','Daily check-in','দৈনিক চেক-ইন','Check-in lets you note how you feel today in a few taps. Guests can check in; longer sleep and mood history, sync across devices and export need sign-in. Check-in notes are private and are never used to train or answer other people.','চেক-ইনে কয়েক ট্যাপে আজ কেমন লাগছে লিখে রাখা যায়। গেস্টরাও চেক-ইন করতে পারেন; দীর্ঘ ঘুম ও মুড ইতিহাস, ডিভাইস সিঙ্ক ও এক্সপোর্টে সাইন-ইন লাগে। চেক-ইন নোট ব্যক্তিগত, অন্য কারো উত্তরে বা প্রশিক্ষণে ব্যবহার হয় না।'],
['app-journal-privacy','Journal privacy','জার্নালের গোপনীয়তা','Journal, episode and exposure notes are private history and need sign-in. They are not part of the companion knowledge base, are not read to answer questions, and should never be shared with other users. Export and delete-all live in settings.','জার্নাল, এপিসোড ও এক্সপোজার নোট ব্যক্তিগত ইতিহাস, এতে সাইন-ইন লাগে। এগুলো সঙ্গীর জ্ঞানভাণ্ডারের অংশ নয়, প্রশ্নের উত্তরে পড়া হয় না, অন্য ব্যবহারকারীর সঙ্গে ভাগও করা হয় না। এক্সপোর্ট ও সব মুছা সেটিংসে আছে।'],
['app-hospital-finder','Finding a nearby hospital','কাছের হাসপাতাল খোঁজা','The hospital finder uses your location, only with permission, to show nearby hospitals and directions. Live results come from map data at that moment, so always confirm before travelling. In an emergency do not wait for search results: call 999 first.','হাসপাতাল খোঁজার টুল অনুমতি দিলে আপনার অবস্থান ব্যবহার করে কাছের হাসপাতাল ও দিকনির্দেশ দেখায়। ফলাফল সেই মুহূর্তের মানচিত্র তথ্য থেকে আসে, তাই যাওয়ার আগে নিশ্চিত হোন। জরুরি অবস্থায় খোঁজার ফলাফলের অপেক্ষা করবেন না: প্রথমে 999-এ কল করুন।'],
['app-offline','Using the app offline','অফলাইনে অ্যাপ ব্যবহার','Core calm tools, breathing, grounding, helpline numbers and saved plan steps are designed to keep working with poor or no connection after the app has loaded once. Companion avatar and voice files load only when you open the companion, to save mobile data.','অ্যাপ একবার লোড হলে মূল শান্ত টুল, শ্বাস, গ্রাউন্ডিং, হেল্পলাইন নম্বর ও সাজানো পরিকল্পনার ধাপ দুর্বল বা কোনো সংযোগ ছাড়াই চলার জন্য তৈরি। মোবাইল ডেটা বাঁচাতে সঙ্গীর ছবি ও কণ্ঠের ফাইল শুধু সঙ্গী খুললেই লোড হয়।'],
['app-faith-chooser','Faith Corner choice','বিশ্বাসের কোণার পছন্দ','Faith Corner content appears only after you self-select a path; nothing is pre-selected and religion is never guessed from your name, language or location. You can change or clear the choice, and faith content is never pushed during crisis.','বিশ্বাসের কোণার কনটেন্ট শুধু আপনি নিজে পথ বেছে নিলেই দেখা যায়; আগে থেকে কিছু বেছে দেওয়া থাকে না, নাম, ভাষা বা অবস্থান থেকে ধর্ম অনুমান করা হয় না। পছন্দ বদলাতে বা মুছতে পারেন, সংকটের সময় বিশ্বাসের কনটেন্ট চাপানো হয় না।'],
['app-mic-consent','Microphone permission','মাইক্রোফোনের অনুমতি','Microphone use is push-to-talk and only after clear consent. In some browsers speech recognition may send audio to the browser provider to turn it into text. Typing is always available instead, and crisis help never depends on the microphone working.','মাইক্রোফোন পুশ-টু-টক এবং শুধু স্পষ্ট অনুমতির পরেই চলে। কিছু ব্রাউজারে বক্তব্য চেনার জন্য অডিও ব্রাউজার প্রদানকারীর কাছে পাঠানো হতে পারে। টাইপ করার সুযোগ সবসময় আছে, আর সংকটের সাহায্য কখনো মাইক্রোফোনের ওপর নির্ভর করে না।'],
['app-learning-audio','Learning chapters and audio','শেখার অধ্যায় ও অডিও','Learning chapters exist in English and Bangla with matching structure, and chapter audio speaks the same language as the text on screen. Each chapter is distinct; summaries credit their official source and link to the full material.','শেখার অধ্যায় ইংরেজি ও বাংলায় একই কাঠামোতে আছে, আর অধ্যায়ের অডিও স্ক্রিনের লেখার ভাষাতেই বলে। প্রতিটি অধ্যায় আলাদা; সারসংক্ষেপে অফিসিয়াল উৎসের কৃতিত্ব ও পুরো উপকরণের লিংক থাকে।'],
['app-crisis-fixed','Crisis help in the companion','সঙ্গীতে সংকটের সাহায্য','If you say you may harm yourself, feel unsafe, or have worrying physical symptoms, the companion stops normal chat and shows fixed crisis help: call 999 first, then Kaan Pete Roi 09612-119911 daily 3pm-3am. This fixed wording is never generated or changed by AI.','নিজের ক্ষতি করতে পারেন, অনিরাপদ বোধ করেন, বা উদ্বেগজনক শারীরিক লক্ষণ থাকলে সঙ্গী স্বাভাবিক কথা থামিয়ে নির্দিষ্ট সংকট সাহায্য দেখায়: প্রথমে 999-এ কল করুন, তারপর কান পেতে রই 09612-119911 প্রতিদিন বিকেল 3টা থেকে রাত 3টা। এই নির্দিষ্ট লেখা AI দিয়ে তৈরি বা বদলানো হয় না।'],
];
for(let i=0;i<APP.length;i+=2){const g=APP.slice(i,i+2);const crisis=g.some(x=>x[0]==='app-crisis-fixed');
 add(g.map(x=>x[0]).join('+'),g.map(x=>x[1]).join(' / '),g.map(x=>x[2]).join(' / '),'app-help',
  g.map(x=>x[3]).join(' '),g.map(x=>x[4]).join(' '),'app behaviour / integration pack 2026-12-28',
  {bnStatus:'machine-draft-needs-native-review',safety:crisis?'crisis-fixed-only':'general'});}

/* ---- Gap chunks (authored 2026-12-28, own-words WHO/NHS/CCI summaries;
   BN আপনি machine-draft, flagged needs-native-review; no faith content,
   only allowlisted numbers 999 / 09612-119911) ---- */
const GAP_CHUNKS = [
 {
  "id": "gap-sleep-routine-en",
  "title": "Sleep routine when anxiety keeps you awake",
  "language": "en",
  "text": "A regular wake-up time can help your body clock, even after a poor night. Go to bed when you feel sleepy rather than very early, and keep a calm wind-down before bed, such as washing, dim light, or gentle music. A dark, quiet, slightly cool room may also help. If sleep problems keep affecting daily life for weeks, please talk with a doctor. This is general information, not a diagnosis or treatment.",
  "pair_id": "gap-sleep-routine",
  "category": "gap-sleep",
  "source": "NHS inform, Insomnia (summarised in own words) https://www.nhsinform.scot/illnesses-and-conditions/mental-health/insomnia",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "ghum",
   "ghum ashe na",
   "sleep",
   "insomnia"
  ]
 },
 {
  "id": "gap-sleep-routine-bn",
  "title": "উদ্বেগে ঘুম না এলে ঘুমের রুটিন",
  "language": "bn",
  "text": "খারাপ রাতের পরেও প্রতিদিন একই সময়ে ঘুম থেকে ওঠা শরীরের ঘড়িকে সাহায্য করতে পারে। খুব তাড়াতাড়ি না গিয়ে ঘুম পেলে বিছানায় যান, আর ঘুমের আগে হাত-মুখ ধোয়া, কম আলো বা হালকা গানের মতো শান্ত প্রস্তুতি রাখুন। অন্ধকার, নিরিবিলি ও একটু ঠান্ডা ঘরও সাহায্য করতে পারে। কয়েক সপ্তাহ ধরে ঘুমের সমস্যা দৈনন্দিন জীবনে প্রভাব ফেললে অনুগ্রহ করে চিকিৎসকের সঙ্গে কথা বলুন। এটি সাধারণ তথ্য, রোগ নির্ণয় বা চিকিৎসা নয়।",
  "pair_id": "gap-sleep-routine",
  "category": "gap-sleep",
  "source": "NHS inform, Insomnia (summarised in own words) https://www.nhsinform.scot/illnesses-and-conditions/mental-health/insomnia",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "ghum",
   "ghum ashe na",
   "sleep",
   "insomnia"
  ]
 },
 {
  "id": "gap-sleep-racing-mind-en",
  "title": "When worries race at night",
  "language": "en",
  "text": "If worries keep circling in bed, writing them down earlier in the evening, with one small next step for tomorrow, may make them easier to set aside. Try not to watch the clock, because checking the time can raise anxiety about sleep. If you are still wide awake and frustrated after a while, getting up for a calm activity and returning when sleepy may help more than lying there worrying.",
  "pair_id": "gap-sleep-racing-mind",
  "category": "gap-sleep",
  "source": "NHS inform, Insomnia (summarised in own words) https://www.nhsinform.scot/illnesses-and-conditions/mental-health/insomnia",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "ghum",
   "chinta",
   "racing mind",
   "worry night"
  ]
 },
 {
  "id": "gap-sleep-racing-mind-bn",
  "title": "রাতে চিন্তা ঘুরতে থাকলে",
  "language": "bn",
  "text": "বিছানায় শুয়ে চিন্তা ঘুরতে থাকলে সন্ধ্যায় আগেভাগে সেগুলো লিখে রাখুন এবং আগামীকালের জন্য একটি ছোট পরের ধাপ ঠিক করুন; এতে চিন্তা একপাশে রাখা সহজ হতে পারে। বারবার ঘড়ি দেখবেন না, কারণ সময় দেখলে ঘুম নিয়ে উদ্বেগ বাড়তে পারে। অনেকক্ষণ জেগে থেকে বিরক্ত লাগলে উঠে শান্ত কোনো কাজ করুন এবং ঘুম পেলে আবার বিছানায় ফিরুন; শুয়ে শুয়ে দুশ্চিন্তা করার চেয়ে এটি বেশি সাহায্য করতে পারে।",
  "pair_id": "gap-sleep-racing-mind",
  "category": "gap-sleep",
  "source": "NHS inform, Insomnia (summarised in own words) https://www.nhsinform.scot/illnesses-and-conditions/mental-health/insomnia",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "ghum",
   "chinta",
   "racing mind",
   "worry night"
  ]
 },
 {
  "id": "gap-sleep-daytime-en",
  "title": "Daytime habits and sleep",
  "language": "en",
  "text": "Daytime habits can affect the night. Regular movement during the day may help sleep, while hard exercise close to bedtime can make falling asleep harder for some people. Long daytime naps can also reduce sleepiness at night. Tea, coffee, cola, energy drinks, alcohol, and smoking close to bedtime may disturb sleep. Small changes kept for a few weeks are easier to judge than changing everything at once.",
  "pair_id": "gap-sleep-daytime",
  "category": "gap-sleep",
  "source": "NHS inform, Insomnia (summarised in own words) https://www.nhsinform.scot/illnesses-and-conditions/mental-health/insomnia",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "ghum",
   "nap",
   "exercise sleep",
   "daytime"
  ]
 },
 {
  "id": "gap-sleep-daytime-bn",
  "title": "দিনের অভ্যাস ও ঘুম",
  "language": "bn",
  "text": "দিনের অভ্যাস রাতের ঘুমে প্রভাব ফেলতে পারে। দিনে নিয়মিত নড়াচড়া ঘুমে সাহায্য করতে পারে, আবার ঘুমের ঠিক আগে কঠিন ব্যায়াম কারও কারও ঘুম আসা কঠিন করতে পারে। দিনে দীর্ঘ ঘুম রাতে ঘুমের ভাব কমিয়ে দিতে পারে। ঘুমের কাছাকাছি সময়ে চা, কফি, কোলা, এনার্জি ড্রিংক, মদ্যপান ও ধূমপান ঘুমে ব্যাঘাত ঘটাতে পারে। একসঙ্গে সব বদলানোর চেয়ে ছোট পরিবর্তন কয়েক সপ্তাহ ধরে রাখলে ফল বোঝা সহজ হয়।",
  "pair_id": "gap-sleep-daytime",
  "category": "gap-sleep",
  "source": "NHS inform, Insomnia (summarised in own words) https://www.nhsinform.scot/illnesses-and-conditions/mental-health/insomnia",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "ghum",
   "nap",
   "exercise sleep",
   "daytime"
  ]
 },
 {
  "id": "gap-sleep-when-help-en",
  "title": "When to get help for sleep problems",
  "language": "en",
  "text": "Please seek medical advice if trouble falling or staying asleep lasts for weeks, affects work, study, mood, or safety, or comes with loud snoring, breathing pauses noticed by others, strong pain, or a medicine you think may affect sleep. Do not drive when very sleepy. A doctor can look for causes and discuss options with you. This companion cannot diagnose a sleep condition or advise on sleeping medicines.",
  "pair_id": "gap-sleep-when-help",
  "category": "gap-sleep",
  "source": "NHS inform, Insomnia (summarised in own words) https://www.nhsinform.scot/illnesses-and-conditions/mental-health/insomnia",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "ghum",
   "sleep doctor",
   "insomnia help"
  ]
 },
 {
  "id": "gap-sleep-when-help-bn",
  "title": "ঘুমের সমস্যায় কখন সাহায্য নেবেন",
  "language": "bn",
  "text": "ঘুম আসতে বা ঘুম ধরে রাখতে সমস্যা কয়েক সপ্তাহ ধরে চললে, কাজ, পড়াশোনা, মেজাজ বা নিরাপত্তায় প্রভাব ফেললে, অথবা জোরে নাক ডাকা, অন্যের চোখে পড়া শ্বাস থেমে যাওয়া, তীব্র ব্যথা কিংবা ঘুমে প্রভাব ফেলতে পারে এমন ওষুধ থাকলে অনুগ্রহ করে চিকিৎসা পরামর্শ নিন। খুব ঘুম পেলে গাড়ি চালাবেন না। চিকিৎসক কারণ খুঁজে আপনার সঙ্গে বিকল্প নিয়ে আলোচনা করতে পারেন। এই সঙ্গী ঘুমের রোগ নির্ণয় করতে বা ঘুমের ওষুধ সম্পর্কে পরামর্শ দিতে পারে না।",
  "pair_id": "gap-sleep-when-help",
  "category": "gap-sleep",
  "source": "NHS inform, Insomnia (summarised in own words) https://www.nhsinform.scot/illnesses-and-conditions/mental-health/insomnia",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "ghum",
   "sleep doctor",
   "insomnia help"
  ]
 },
 {
  "id": "gap-caffeine-anxiety-en",
  "title": "Caffeine, energy drinks, and anxiety",
  "language": "en",
  "text": "Coffee, tea, cola, and energy drinks contain caffeine. Drinking a lot of them can disturb sleep and can make anxiety harder to manage for some people. A racing or shaky feeling after caffeine can also feel similar to anxiety sensations, which may add worry. Noticing how much you drink, and when, is a useful first step before changing habits. Chest pain or severe breathlessness needs urgent medical help first.",
  "pair_id": "gap-caffeine-anxiety",
  "category": "gap-caffeine",
  "source": "NHS 111 Wales, Anxiety (summarised in own words) https://111.wales.nhs.uk/anxiety/",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "caffeine",
   "coffee",
   "cha",
   "energy drink",
   "cola"
  ]
 },
 {
  "id": "gap-caffeine-anxiety-bn",
  "title": "ক্যাফেইন, এনার্জি ড্রিংক ও উদ্বেগ",
  "language": "bn",
  "text": "কফি, চা, কোলা ও এনার্জি ড্রিংকে ক্যাফেইন থাকে। এগুলো বেশি পান করলে ঘুমে ব্যাঘাত ঘটতে পারে এবং কারও কারও উদ্বেগ সামলানো কঠিন হতে পারে। ক্যাফেইনের পর বুক ধড়ফড় বা কাঁপুনির অনুভূতি উদ্বেগের অনুভূতির মতো লাগতে পারে, ফলে দুশ্চিন্তা বাড়তে পারে। অভ্যাস বদলানোর আগে আপনি কতটা ও কখন পান করেন তা লক্ষ করুন। বুকে ব্যথা বা তীব্র শ্বাসকষ্ট হলে আগে জরুরি চিকিৎসা সাহায্য নিন।",
  "pair_id": "gap-caffeine-anxiety",
  "category": "gap-caffeine",
  "source": "NHS 111 Wales, Anxiety (summarised in own words) https://111.wales.nhs.uk/anxiety/",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "caffeine",
   "coffee",
   "cha",
   "energy drink",
   "cola"
  ]
 },
 {
  "id": "gap-caffeine-reduce-en",
  "title": "Reducing caffeine gently",
  "language": "en",
  "text": "If you want to test whether caffeine affects your anxiety or sleep, reducing gradually may feel easier than stopping suddenly, especially if you drink a lot every day. You could make drinks weaker, choose smaller cups, switch some to water, or avoid caffeine later in the day, then notice sleep and anxiety for a week or two. Keep changes small and kind to yourself; this is an experiment, not a rule or treatment.",
  "pair_id": "gap-caffeine-reduce",
  "category": "gap-caffeine",
  "source": "NHS 111 Wales, Anxiety (summarised in own words) https://111.wales.nhs.uk/anxiety/",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "caffeine komano",
   "coffee reduce",
   "cha kom"
  ]
 },
 {
  "id": "gap-caffeine-reduce-bn",
  "title": "ধীরে ধীরে ক্যাফেইন কমানো",
  "language": "bn",
  "text": "ক্যাফেইন আপনার উদ্বেগ বা ঘুমে প্রভাব ফেলে কিনা বুঝতে চাইলে হঠাৎ বন্ধ করার চেয়ে ধীরে ধীরে কমানো সহজ লাগতে পারে, বিশেষ করে প্রতিদিন বেশি পান করলে। আপনি পানীয় হালকা করতে পারেন, ছোট কাপ নিতে পারেন, কিছু পানীয়ের বদলে পানি খেতে পারেন, অথবা দিনের শেষভাগে ক্যাফেইন এড়াতে পারেন। তারপর এক-দুই সপ্তাহ ঘুম ও উদ্বেগ লক্ষ করুন। পরিবর্তন ছোট রাখুন এবং নিজের প্রতি সদয় থাকুন; এটি একটি পরীক্ষা, কোনো নিয়ম বা চিকিৎসা নয়।",
  "pair_id": "gap-caffeine-reduce",
  "category": "gap-caffeine",
  "source": "NHS 111 Wales, Anxiety (summarised in own words) https://111.wales.nhs.uk/anxiety/",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "caffeine komano",
   "coffee reduce",
   "cha kom"
  ]
 },
 {
  "id": "gap-caffeine-smoking-alcohol-en",
  "title": "Smoking, alcohol, and anxiety",
  "language": "en",
  "text": "Using alcohol, cigarettes, gambling, or drugs to relieve anxiety can contribute to poor mental health over time, and alcohol or nicotine close to bedtime may disturb sleep. If cutting down feels hard, that is common and support can help; a doctor or trusted health worker can talk through options without judgement. Please do not stop prescribed medicine or make sudden changes to heavy alcohol use without medical advice.",
  "pair_id": "gap-caffeine-smoking-alcohol",
  "category": "gap-caffeine",
  "source": "NHS 111 Wales, Anxiety (summarised in own words) https://111.wales.nhs.uk/anxiety/",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "smoking",
   "cigarette",
   "alcohol",
   "nicotine"
  ]
 },
 {
  "id": "gap-caffeine-smoking-alcohol-bn",
  "title": "ধূমপান, মদ্যপান ও উদ্বেগ",
  "language": "bn",
  "text": "উদ্বেগ কমাতে মদ্যপান, সিগারেট, জুয়া বা মাদক ব্যবহার সময়ের সঙ্গে মানসিক স্বাস্থ্যের ক্ষতি করতে পারে, আর ঘুমের কাছাকাছি সময়ে মদ বা নিকোটিন ঘুমে ব্যাঘাত ঘটাতে পারে। কমানো কঠিন লাগলে তা অস্বাভাবিক নয় এবং সহায়তা সাহায্য করতে পারে; চিকিৎসক বা বিশ্বস্ত স্বাস্থ্যকর্মী বিচার না করে আপনার সঙ্গে বিকল্প নিয়ে কথা বলতে পারেন। অনুগ্রহ করে চিকিৎসা পরামর্শ ছাড়া নির্ধারিত ওষুধ বন্ধ করবেন না বা ভারী মদ্যপানে হঠাৎ বড় পরিবর্তন আনবেন না।",
  "pair_id": "gap-caffeine-smoking-alcohol",
  "category": "gap-caffeine",
  "source": "NHS 111 Wales, Anxiety (summarised in own words) https://111.wales.nhs.uk/anxiety/",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "smoking",
   "cigarette",
   "alcohol",
   "nicotine"
  ]
 },
 {
  "id": "gap-situational-driving-en",
  "title": "Panic while driving or travelling",
  "language": "en",
  "text": "Safety comes first. If panic rises while driving, slow down and stop in a safe place when you can, rather than trying breathing exercises while moving. Once stopped, let your breathing become gentle, notice the seat and steering wheel under your hands, and wait until concentration and vision feel steady before deciding what to do next. If symptoms feel medical, are new or different, or you cannot drive safely, call 999 or ask someone nearby for help.",
  "pair_id": "gap-situational-driving",
  "category": "gap-situational-panic",
  "source": "Centre for Clinical Interventions (CCI), When Panic Attacks workbook overview (summarised in own words) https://CCI.health.wa.gov.au/Resources/For-Clinicians/Panic",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "driving panic",
   "gari",
   "rasta panic"
  ]
 },
 {
  "id": "gap-situational-driving-bn",
  "title": "গাড়ি চালানো বা যাত্রার সময় প্যানিক",
  "language": "bn",
  "text": "নিরাপত্তা সবার আগে। গাড়ি চালানোর সময় প্যানিক বাড়লে চলন্ত অবস্থায় শ্বাসের ব্যায়াম না করে গতি কমান এবং সম্ভব হলে নিরাপদ জায়গায় থামুন। থামার পর শ্বাস সহজ হতে দিন, আসন ও হাতের নিচে স্টিয়ারিংয়ের অনুভূতি লক্ষ করুন, এবং মনোযোগ ও দৃষ্টি স্থির লাগার পর পরের সিদ্ধান্ত নিন। লক্ষণ শারীরিক রোগের মতো লাগলে, নতুন বা ভিন্ন হলে, অথবা নিরাপদে চালাতে না পারলে 999-এ কল করুন বা কাছের কারও সাহায্য চান।",
  "pair_id": "gap-situational-driving",
  "category": "gap-situational-panic",
  "source": "Centre for Clinical Interventions (CCI), When Panic Attacks workbook overview (summarised in own words) https://CCI.health.wa.gov.au/Resources/For-Clinicians/Panic",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "driving panic",
   "gari",
   "rasta panic"
  ]
 },
 {
  "id": "gap-situational-work-en",
  "title": "Panic at work",
  "language": "en",
  "text": "At work, you do not need to explain everything. A short line such as asking for five minutes for water or fresh air can be enough. If you can, sit somewhere quieter, put both feet on the floor, loosen your shoulders and jaw, and breathe out slowly. Grounding through what you can see and hear may help attention return to the room. If panic keeps affecting work, please consider talking with a doctor or trusted support person.",
  "pair_id": "gap-situational-work",
  "category": "gap-situational-panic",
  "source": "Centre for Clinical Interventions (CCI), When Panic Attacks workbook overview (summarised in own words) https://CCI.health.wa.gov.au/Resources/For-Clinicians/Panic",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "office panic",
   "work panic",
   "kaj panic"
  ]
 },
 {
  "id": "gap-situational-work-bn",
  "title": "কর্মক্ষেত্রে প্যানিক",
  "language": "bn",
  "text": "কর্মক্ষেত্রে আপনাকে সবকিছু ব্যাখ্যা করতে হবে না। পানি বা খোলা বাতাসের জন্য পাঁচ মিনিট চাওয়ার মতো ছোট একটি বাক্যই যথেষ্ট হতে পারে। সম্ভব হলে একটু নিরিবিলি জায়গায় বসুন, দুই পা মেঝেতে রাখুন, কাঁধ ও চোয়াল ঢিলে করুন এবং ধীরে শ্বাস ছাড়ুন। যা দেখতে ও শুনতে পাচ্ছেন তাতে মন দিলে মনোযোগ ঘরে ফিরতে সাহায্য করতে পারে। প্যানিক বারবার কাজে প্রভাব ফেললে অনুগ্রহ করে চিকিৎসক বা বিশ্বস্ত সহায়ক ব্যক্তির সঙ্গে কথা বলার কথা ভাবুন।",
  "pair_id": "gap-situational-work",
  "category": "gap-situational-panic",
  "source": "Centre for Clinical Interventions (CCI), When Panic Attacks workbook overview (summarised in own words) https://CCI.health.wa.gov.au/Resources/For-Clinicians/Panic",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "office panic",
   "work panic",
   "kaj panic"
  ]
 },
 {
  "id": "gap-situational-exam-en",
  "title": "Panic before or during an exam",
  "language": "en",
  "text": "Before an exam, small steady steps can help: prepare what you need early, eat and drink normally, and avoid extra caffeine if it makes you shaky. During the exam, pause, feel your feet on the floor, breathe out slowly, and read one question at a time. Starting with a question you can answer may rebuild momentum. If panic repeatedly stops you studying or sitting exams, please ask a teacher, doctor, or trusted adult for support.",
  "pair_id": "gap-situational-exam",
  "category": "gap-situational-panic",
  "source": "Centre for Clinical Interventions (CCI), When Panic Attacks workbook overview (summarised in own words) https://CCI.health.wa.gov.au/Resources/For-Clinicians/Panic",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "exam panic",
   "porikkha",
   "test anxiety"
  ]
 },
 {
  "id": "gap-situational-exam-bn",
  "title": "পরীক্ষার আগে বা পরীক্ষার সময় প্যানিক",
  "language": "bn",
  "text": "পরীক্ষার আগে ছোট ও স্থির পদক্ষেপ সাহায্য করতে পারে: প্রয়োজনীয় জিনিস আগেভাগে গুছিয়ে রাখুন, স্বাভাবিকভাবে খাবার ও পানি খান, এবং কাঁপুনি বাড়ালে অতিরিক্ত ক্যাফেইন এড়ান। পরীক্ষার সময় একটু থামুন, মেঝেতে পায়ের অনুভূতি নিন, ধীরে শ্বাস ছাড়ুন এবং একবারে একটি প্রশ্ন পড়ুন। যে প্রশ্নের উত্তর পারবেন সেটি দিয়ে শুরু করলে গতি ফিরতে পারে। প্যানিক বারবার পড়াশোনা বা পরীক্ষা দেওয়া আটকে দিলে অনুগ্রহ করে শিক্ষক, চিকিৎসক বা বিশ্বস্ত বড় কারও সহায়তা চান।",
  "pair_id": "gap-situational-exam",
  "category": "gap-situational-panic",
  "source": "Centre for Clinical Interventions (CCI), When Panic Attacks workbook overview (summarised in own words) https://CCI.health.wa.gov.au/Resources/For-Clinicians/Panic",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "exam panic",
   "porikkha",
   "test anxiety"
  ]
 },
 {
  "id": "gap-situational-crowd-en",
  "title": "Panic in crowds or public places",
  "language": "en",
  "text": "In a crowd, bus, or market, first look for a safer edge: a wall to lean near, a seat, an exit, or a quieter corner. You can step out for air without treating it as failure. Slow your out-breath, name a few things you can see and hear, and let the wave rise and fall. Planning small, gradual steps back into feared places may help over time; avoid forcing a huge step when distress is very high.",
  "pair_id": "gap-situational-crowd",
  "category": "gap-situational-panic",
  "source": "Centre for Clinical Interventions (CCI), When Panic Attacks workbook overview (summarised in own words) https://CCI.health.wa.gov.au/Resources/For-Clinicians/Panic",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "crowd panic",
   "bhir",
   "bus panic",
   "market panic"
  ]
 },
 {
  "id": "gap-situational-crowd-bn",
  "title": "ভিড় বা জনসমাগমে প্যানিক",
  "language": "bn",
  "text": "ভিড়, বাস বা বাজারে প্রথমে নিরাপদ ধার খুঁজুন: হেলান দেওয়ার মতো দেয়াল, বসার জায়গা, বেরোনোর পথ বা নিরিবিলি কোণ। বাতাসের জন্য বাইরে যাওয়াকে ব্যর্থতা ভাববেন না। ধীরে শ্বাস ছাড়ুন, দেখতে ও শুনতে পাওয়া কয়েকটি জিনিসের নাম মনে করুন এবং অনুভূতির ঢেউ উঠতে ও নামতে দিন। ভয়ের জায়গায় ছোট ছোট ধাপে ফেরার পরিকল্পনা সময়ের সঙ্গে সাহায্য করতে পারে; কষ্ট খুব বেশি থাকলে বড় ধাপ জোর করে নেবেন না।",
  "pair_id": "gap-situational-crowd",
  "category": "gap-situational-panic",
  "source": "Centre for Clinical Interventions (CCI), When Panic Attacks workbook overview (summarised in own words) https://CCI.health.wa.gov.au/Resources/For-Clinicians/Panic",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "crowd panic",
   "bhir",
   "bus panic",
   "market panic"
  ]
 },
 {
  "id": "gap-grief-feelings-en",
  "title": "Grief feelings can vary",
  "language": "en",
  "text": "Grief after losing someone or something important can affect people in different ways. Shock, numbness, sadness, crying, tiredness, anger, guilt, anxiety, or trouble sleeping may come and go, and feelings do not have to follow a fixed order. There is no single right way to grieve. If low mood lasts more than two weeks, coping feels too hard, or daily life is strongly affected, please talk with a doctor or trusted support person.",
  "pair_id": "gap-grief-feelings",
  "category": "gap-grief",
  "source": "NHS, Get help with grief after bereavement or loss (summarised in own words) https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/feelings-and-symptoms/grief-bereavement-loss/?trk=public_post_comment-text",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "grief",
   "shok",
   "loss",
   "mara geche"
  ]
 },
 {
  "id": "gap-grief-feelings-bn",
  "title": "শোকের অনুভূতি নানা রকম হতে পারে",
  "language": "bn",
  "text": "গুরুত্বপূর্ণ কাউকে বা কিছু হারানোর পর শোক মানুষকে নানা ভাবে প্রভাবিত করতে পারে। ধাক্কা, অসাড় ভাব, দুঃখ, কান্না, ক্লান্তি, রাগ, অপরাধবোধ, উদ্বেগ বা ঘুমের সমস্যা আসতে ও যেতে পারে, এবং অনুভূতিকে নির্দিষ্ট ক্রমে আসতেই হবে এমন নয়। শোক করার একটিই সঠিক পথ নেই। মন খারাপ দুই সপ্তাহের বেশি থাকলে, সামলানো খুব কঠিন লাগলে, বা দৈনন্দিন জীবন গভীরভাবে প্রভাবিত হলে অনুগ্রহ করে চিকিৎসক বা বিশ্বস্ত সহায়ক ব্যক্তির সঙ্গে কথা বলুন।",
  "pair_id": "gap-grief-feelings",
  "category": "gap-grief",
  "source": "NHS, Get help with grief after bereavement or loss (summarised in own words) https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/feelings-and-symptoms/grief-bereavement-loss/?trk=public_post_comment-text",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "grief",
   "shok",
   "loss",
   "mara geche"
  ]
 },
 {
  "id": "gap-grief-small-steps-en",
  "title": "Small steps during grief or loss",
  "language": "en",
  "text": "During grief, breakup, or job loss, trying to do everything at once can feel overwhelming. Small targets may help: one meal, a shower, a short walk, or messaging one trusted person. Talking about feelings, regular meals, gentle movement, and sleep routines can support coping, even if they do not remove the pain. Please try not to rely on alcohol, cigarettes, gambling, or drugs to relieve grief, as they can worsen mental health.",
  "pair_id": "gap-grief-small-steps",
  "category": "gap-grief",
  "source": "NHS, Get help with grief after bereavement or loss (summarised in own words) https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/feelings-and-symptoms/grief-bereavement-loss/?trk=public_post_comment-text",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "grief help",
   "shok help",
   "breakup",
   "job loss"
  ]
 },
 {
  "id": "gap-grief-small-steps-bn",
  "title": "শোক বা হারানোর সময় ছোট পদক্ষেপ",
  "language": "bn",
  "text": "শোক, সম্পর্ক ভাঙা বা চাকরি হারানোর সময় একসঙ্গে সব করতে গেলে চাপ লাগতে পারে। ছোট লক্ষ্য সাহায্য করতে পারে: একটি খাবার, গোসল, ছোট হাঁটা, বা বিশ্বস্ত একজনকে বার্তা পাঠানো। অনুভূতি নিয়ে কথা বলা, নিয়মিত খাবার, হালকা নড়াচড়া ও ঘুমের রুটিন সামলাতে সহায়তা করতে পারে, যদিও এগুলো কষ্ট দূর করে দেবে এমন নয়। অনুগ্রহ করে শোক কমাতে মদ্যপান, সিগারেট, জুয়া বা মাদকের ওপর নির্ভর করবেন না, কারণ এগুলো মানসিক স্বাস্থ্য খারাপ করতে পারে।",
  "pair_id": "gap-grief-small-steps",
  "category": "gap-grief",
  "source": "NHS, Get help with grief after bereavement or loss (summarised in own words) https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/feelings-and-symptoms/grief-bereavement-loss/?trk=public_post_comment-text",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "grief help",
   "shok help",
   "breakup",
   "job loss"
  ]
 },
 {
  "id": "gap-grief-when-help-en",
  "title": "When grief needs more support",
  "language": "en",
  "text": "Please get more support if grief feelings stay very intense for months without easing, you cannot manage daily care, work, or study, you withdraw from everyone, or you have thoughts of harming yourself. Thoughts of harming yourself need urgent help: call 999 first, or Kaan Pete Roi on 09612-119911 daily from 3pm to 3am. Asking for support is not weakness; a doctor or counsellor can discuss what help may fit your situation.",
  "pair_id": "gap-grief-when-help",
  "category": "gap-grief",
  "source": "NHS, Get help with grief after bereavement or loss (summarised in own words) https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/feelings-and-symptoms/grief-bereavement-loss/?trk=public_post_comment-text",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "grief help doctor",
   "prolonged grief"
  ]
 },
 {
  "id": "gap-grief-when-help-bn",
  "title": "শোকে কখন আরও সহায়তা দরকার",
  "language": "bn",
  "text": "শোকের অনুভূতি মাসের পর মাস খুব তীব্র থেকে না কমলে, দৈনন্দিন যত্ন, কাজ বা পড়াশোনা সামলাতে না পারলে, সবার কাছ থেকে সরে গেলে, অথবা নিজেকে আঘাত করার চিন্তা এলে অনুগ্রহ করে আরও সহায়তা নিন। নিজেকে আঘাত করার চিন্তা হলে জরুরি সাহায্য দরকার: প্রথমে 999-এ কল করুন, অথবা প্রতিদিন বিকেল 3টা থেকে রাত 3টা পর্যন্ত 09612-119911 নম্বরে কান পেতে রই-তে কল করুন। সহায়তা চাওয়া দুর্বলতা নয়; চিকিৎসক বা পরামর্শদাতা আপনার পরিস্থিতিতে কোন সাহায্য মানানসই তা নিয়ে আলোচনা করতে পারেন।",
  "pair_id": "gap-grief-when-help",
  "category": "gap-grief",
  "source": "NHS, Get help with grief after bereavement or loss (summarised in own words) https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/feelings-and-symptoms/grief-bereavement-loss/?trk=public_post_comment-text",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "grief help doctor",
   "prolonged grief"
  ]
 },
 {
  "id": "gap-teens-anxiety-en",
  "title": "Anxiety in teenagers",
  "language": "en",
  "text": "Anxiety symptoms often begin in childhood or adolescence, and school pressure, friendships, family stress, bullying, or online life can add strain. A teenager who seems very worried, avoids school, withdraws from friends, sleeps poorly, or has frequent physical complaints deserves kind attention, not blame. This companion cannot diagnose a teenager. A trusted adult, teacher, school counsellor, or doctor can help decide what support is needed.",
  "pair_id": "gap-teens-anxiety",
  "category": "gap-teens",
  "source": "WHO, Anxiety disorders fact sheet (summarised in own words) https://www.who.int/news-room/fact-sheets/detail/anxiety-disorders",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "teen",
   "kishor",
   "school anxiety",
   "student panic"
  ]
 },
 {
  "id": "gap-teens-anxiety-bn",
  "title": "কিশোর-কিশোরীদের উদ্বেগ",
  "language": "bn",
  "text": "উদ্বেগের লক্ষণ প্রায়ই শৈশব বা কৈশোরে শুরু হয়, আর পড়াশোনার চাপ, বন্ধুত্ব, পারিবারিক চাপ, বুলিং বা অনলাইন জীবন বাড়তি চাপ যোগ করতে পারে। কোনো কিশোর বা কিশোরীকে খুব দুশ্চিন্তাগ্রস্ত লাগলে, স্কুল এড়ালে, বন্ধুদের কাছ থেকে সরে গেলে, ঘুম খারাপ হলে, বা বারবার শারীরিক অস্বস্তির কথা বললে দোষারোপ নয়, সদয় মনোযোগ দরকার। এই সঙ্গী কোনো কিশোর-কিশোরীর রোগ নির্ণয় করতে পারে না। বিশ্বস্ত বড় কেউ, শিক্ষক, স্কুল পরামর্শদাতা বা চিকিৎসক কী সহায়তা দরকার তা ঠিক করতে সাহায্য করতে পারেন।",
  "pair_id": "gap-teens-anxiety",
  "category": "gap-teens",
  "source": "WHO, Anxiety disorders fact sheet (summarised in own words) https://www.who.int/news-room/fact-sheets/detail/anxiety-disorders",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "teen",
   "kishor",
   "school anxiety",
   "student panic"
  ]
 },
 {
  "id": "gap-teens-support-en",
  "title": "Supporting a teenager with anxiety",
  "language": "en",
  "text": "Supportive routines can help teenagers: regular sleep, meals, movement, time with trusted people, and learning calm skills such as slow breathing or grounding. Listen first, believe their distress is real, and avoid forcing feared situations suddenly. Small gradual steps, agreed together, are kinder than pressure. If anxiety affects school, eating, sleep, friendships, or safety, please involve a trusted adult and seek advice from a doctor or school support service.",
  "pair_id": "gap-teens-support",
  "category": "gap-teens",
  "source": "WHO, Anxiety disorders fact sheet (summarised in own words) https://www.who.int/news-room/fact-sheets/detail/anxiety-disorders",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "teen help",
   "parent teen",
   "kishor help"
  ]
 },
 {
  "id": "gap-teens-support-bn",
  "title": "উদ্বিগ্ন কিশোর-কিশোরীকে সহায়তা",
  "language": "bn",
  "text": "সহায়ক রুটিন কিশোর-কিশোরীদের সাহায্য করতে পারে: নিয়মিত ঘুম, খাবার, নড়াচড়া, বিশ্বস্ত মানুষের সঙ্গে সময়, এবং ধীর শ্বাস বা গ্রাউন্ডিংয়ের মতো শান্ত হওয়ার দক্ষতা শেখা। আগে শুনুন, তাদের কষ্ট সত্যি বলে বিশ্বাস করুন, এবং হঠাৎ ভয়ের পরিস্থিতিতে জোর করবেন না। একসঙ্গে ঠিক করা ছোট ছোট ধাপ চাপের চেয়ে সদয়। উদ্বেগ স্কুল, খাবার, ঘুম, বন্ধুত্ব বা নিরাপত্তায় প্রভাব ফেললে অনুগ্রহ করে বিশ্বস্ত বড় কাউকে যুক্ত করুন এবং চিকিৎসক বা স্কুল সহায়তা সেবার পরামর্শ নিন।",
  "pair_id": "gap-teens-support",
  "category": "gap-teens",
  "source": "WHO, Anxiety disorders fact sheet (summarised in own words) https://www.who.int/news-room/fact-sheets/detail/anxiety-disorders",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "teen help",
   "parent teen",
   "kishor help"
  ]
 },
 {
  "id": "gap-teens-safety-en",
  "title": "Safety for under-18s",
  "language": "en",
  "text": "If you are under 18 and feel unsafe, are being hurt or bullied, or have thoughts of harming yourself, please tell a trusted adult as soon as you can, such as a parent, relative, teacher, or school counsellor. In an emergency call 999 first. You can also call Kaan Pete Roi on 09612-119911 daily from 3pm to 3am. You do not have to carry this alone, and asking an adult for help is a strong step.",
  "pair_id": "gap-teens-safety",
  "category": "gap-teens",
  "source": "WHO, Anxiety disorders fact sheet (summarised in own words) https://www.who.int/news-room/fact-sheets/detail/anxiety-disorders",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "teen safety",
   "under 18",
   "child help"
  ]
 },
 {
  "id": "gap-teens-safety-bn",
  "title": "18 বছরের কম বয়সীদের নিরাপত্তা",
  "language": "bn",
  "text": "আপনার বয়স 18 বছরের কম হলে এবং আপনি অনিরাপদ বোধ করলে, আঘাত বা বুলিংয়ের শিকার হলে, অথবা নিজেকে আঘাত করার চিন্তা এলে অনুগ্রহ করে যত দ্রুত সম্ভব বিশ্বস্ত বড় কাউকে জানান, যেমন বাবা-মা, আত্মীয়, শিক্ষক বা স্কুল পরামর্শদাতা। জরুরি অবস্থায় প্রথমে 999-এ কল করুন। আপনি প্রতিদিন বিকেল 3টা থেকে রাত 3টা পর্যন্ত 09612-119911 নম্বরে কান পেতে রই-তেও কল করতে পারেন। এটি একা বহন করতে হবে না, আর বড় কারও সাহায্য চাওয়া একটি সাহসী পদক্ষেপ।",
  "pair_id": "gap-teens-safety",
  "category": "gap-teens",
  "source": "WHO, Anxiety disorders fact sheet (summarised in own words) https://www.who.int/news-room/fact-sheets/detail/anxiety-disorders",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "teen safety",
   "under 18",
   "child help"
  ]
 },
 {
  "id": "gap-pregnancy-anxiety-en",
  "title": "Anxiety during pregnancy and after birth",
  "language": "en",
  "text": "Mental health difficulties during pregnancy and in the first year after birth are common, and anxiety or low mood in this time deserves care, not shame. Poor sleep, body changes, money or family stress, and low support can add strain. This companion gives general information only and cannot assess you or your baby. Please tell your doctor, midwife, or antenatal or postnatal care provider how you feel, especially if distress is strong or lasting.",
  "pair_id": "gap-pregnancy-anxiety",
  "category": "gap-pregnancy",
  "source": "WHO, Perinatal mental health (summarised in own words) https://www.who.int/teams/mental-health-and-substance-use/promotion-prevention/perinatal-mental-health",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "pregnancy anxiety",
   "gorvoboti",
   "postpartum",
   "baby anxiety"
  ]
 },
 {
  "id": "gap-pregnancy-anxiety-bn",
  "title": "গর্ভাবস্থায় ও সন্তান জন্মের পর উদ্বেগ",
  "language": "bn",
  "text": "গর্ভাবস্থায় এবং সন্তান জন্মের পর প্রথম বছরে মানসিক স্বাস্থ্যের কষ্ট সাধারণ, আর এই সময়ে উদ্বেগ বা মন খারাপ লজ্জার নয়, যত্ন পাওয়ার বিষয়। ঘুম কম হওয়া, শরীরের পরিবর্তন, অর্থ বা পারিবারিক চাপ এবং সহায়তা কম থাকা বাড়তি চাপ যোগ করতে পারে। এই সঙ্গী শুধু সাধারণ তথ্য দেয় এবং আপনাকে বা আপনার শিশুকে মূল্যায়ন করতে পারে না। অনুগ্রহ করে আপনার চিকিৎসক, ধাত্রী, অথবা গর্ভকালীন বা প্রসব-পরবর্তী সেবাদানকারীকে আপনার অনুভূতি জানান, বিশেষ করে কষ্ট তীব্র বা দীর্ঘস্থায়ী হলে।",
  "pair_id": "gap-pregnancy-anxiety",
  "category": "gap-pregnancy",
  "source": "WHO, Perinatal mental health (summarised in own words) https://www.who.int/teams/mental-health-and-substance-use/promotion-prevention/perinatal-mental-health",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "pregnancy anxiety",
   "gorvoboti",
   "postpartum",
   "baby anxiety"
  ]
 },
 {
  "id": "gap-pregnancy-support-en",
  "title": "Support steps in pregnancy and after birth",
  "language": "en",
  "text": "Small support steps may help alongside professional care: regular meals, rest when possible, gentle movement if your care provider says it is okay, time with trusted people, and asking for practical help with the baby or housework. Slow breathing or grounding may help during anxious moments. Please do not start, stop, or change any medicine in pregnancy or while breastfeeding without asking your doctor first, because safety needs individual medical advice.",
  "pair_id": "gap-pregnancy-support",
  "category": "gap-pregnancy",
  "source": "WHO, Perinatal mental health (summarised in own words) https://www.who.int/teams/mental-health-and-substance-use/promotion-prevention/perinatal-mental-health",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "pregnancy support",
   "new mother",
   "postpartum support"
  ]
 },
 {
  "id": "gap-pregnancy-support-bn",
  "title": "গর্ভাবস্থায় ও সন্তান জন্মের পর সহায়তার পদক্ষেপ",
  "language": "bn",
  "text": "পেশাদার যত্নের পাশাপাশি ছোট সহায়তার পদক্ষেপ সাহায্য করতে পারে: নিয়মিত খাবার, সম্ভব হলে বিশ্রাম, আপনার সেবাদানকারী ঠিক বললে হালকা নড়াচড়া, বিশ্বস্ত মানুষের সঙ্গে সময়, এবং শিশু বা ঘরের কাজে ব্যবহারিক সাহায্য চাওয়া। উদ্বিগ্ন মুহূর্তে ধীর শ্বাস বা গ্রাউন্ডিং সাহায্য করতে পারে। অনুগ্রহ করে গর্ভাবস্থায় বা বুকের দুধ খাওয়ানোর সময় চিকিৎসককে আগে না জিজ্ঞেস করে কোনো ওষুধ শুরু, বন্ধ বা পরিবর্তন করবেন না, কারণ নিরাপত্তার জন্য ব্যক্তিগত চিকিৎসা পরামর্শ দরকার।",
  "pair_id": "gap-pregnancy-support",
  "category": "gap-pregnancy",
  "source": "WHO, Perinatal mental health (summarised in own words) https://www.who.int/teams/mental-health-and-substance-use/promotion-prevention/perinatal-mental-health",
  "last_verified": "2026-12-28",
  "safety_level": "guide",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "pregnancy support",
   "new mother",
   "postpartum support"
  ]
 },
 {
  "id": "gap-pregnancy-urgent-en",
  "title": "When pregnancy or postnatal distress is urgent",
  "language": "en",
  "text": "Please seek urgent help if you have thoughts of harming yourself or your baby, feel unable to care for yourself or your baby, cannot sleep for several nights with racing thoughts, feel confused or see or hear things others do not, or have severe physical symptoms. Call 999 first in an emergency, or Kaan Pete Roi on 09612-119911 daily from 3pm to 3am, and tell a trusted person nearby right away.",
  "pair_id": "gap-pregnancy-urgent",
  "category": "gap-pregnancy",
  "source": "WHO, Perinatal mental health (summarised in own words) https://www.who.int/teams/mental-health-and-substance-use/promotion-prevention/perinatal-mental-health",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "native",
  "aliases": [
   "pregnancy urgent",
   "postpartum urgent",
   "mother safety"
  ]
 },
 {
  "id": "gap-pregnancy-urgent-bn",
  "title": "গর্ভাবস্থা বা প্রসব-পরবর্তী কষ্ট কখন জরুরি",
  "language": "bn",
  "text": "নিজেকে বা আপনার শিশুকে আঘাত করার চিন্তা এলে, নিজের বা শিশুর যত্ন নিতে অক্ষম লাগলে, ছুটতে থাকা চিন্তা নিয়ে কয়েক রাত ঘুমাতে না পারলে, বিভ্রান্ত লাগলে বা অন্যরা দেখে না বা শোনে না এমন কিছু দেখলে বা শুনলে, অথবা তীব্র শারীরিক লক্ষণ থাকলে অনুগ্রহ করে জরুরি সাহায্য নিন। জরুরি অবস্থায় প্রথমে 999-এ কল করুন, অথবা প্রতিদিন বিকেল 3টা থেকে রাত 3টা পর্যন্ত 09612-119911 নম্বরে কান পেতে রই-তে কল করুন, এবং কাছের বিশ্বস্ত কাউকে এখনই জানান।",
  "pair_id": "gap-pregnancy-urgent",
  "category": "gap-pregnancy",
  "source": "WHO, Perinatal mental health (summarised in own words) https://www.who.int/teams/mental-health-and-substance-use/promotion-prevention/perinatal-mental-health",
  "last_verified": "2026-12-28",
  "safety_level": "general",
  "faith_gated": false,
  "bn_status": "machine-draft-needs-native-review",
  "aliases": [
   "pregnancy urgent",
   "postpartum urgent",
   "mother safety"
  ]
 }
];
chunks.push(...GAP_CHUNKS);

/* ---- Normalise schema for rag.ts + validate + write ---- */
// faith_gated becomes the exact self-selected path string (or null) so the
// retriever gate is a plain equality check; faith_path is kept for provenance.
for (const c of chunks) {
  c.faith_gated = c.faith_path ?? null;
  // Ship only what retrieval/citations need (<=60 KB gzip budget): drop the
  // duplicate faith_path, source_credit (source carries provenance), and the
  // default bn_status; missing/draft Bangla flags are kept.
  delete c.faith_path;
  delete c.source_credit;
  if (c.bn_status === 'native') delete c.bn_status;
  if (!c.aliases?.length) delete c.aliases;
  if (c.safety_level === 'general') delete c.safety_level;
  c.text = c.text.replace(/\s+/g, ' ').trim();
  if (!c.text || !c.title?.trim() || !c.source?.trim()) throw new Error(`incomplete chunk ${c.id}`);
}
const ids = new Set();
for (const c of chunks) {
  if (ids.has(c.id)) throw new Error(`duplicate chunk id ${c.id}`);
  ids.add(c.id);
  if (c.category === 'faith' && !c.faith_gated) throw new Error(`faith chunk ${c.id} missing faith gate`);
  // Numbers contract: outside crisis-fixed-only chunks (fixed routing only,
  // never LLM-visible) and faith-gated citation metadata, no 3+ digit number
  // may appear except 999 / 09612119911 / years / percents / page counts /
  // verse references — the same exceptions guardNumbers() applies at output.
  if (c.safety_level === 'crisis-fixed-only' || c.faith_gated) continue;
  for (const m of c.text.matchAll(/\d[\d\s-]{2,}\d/g)) {
    const digits = m[0].replace(/[\s-]/g, '');
    const after = c.text.slice(m.index + m[0].length);
    if (digits.length < 3 || ['999', '09612119911'].includes(digits)) continue;
    if (/^(19|20)\d\d$/.test(digits) || after.startsWith('%')) continue;
    if (/^-(page|pages)\b/.test(after) || /^\s(page|pages|minute|minutes|second|seconds)\b/.test(after)) continue;
    if (/^\d{3,4}-\d{3,4}$/.test(m[0]) && !m[0].startsWith('0')) continue;
    throw new Error(`chunk ${c.id} contains non-allowlisted number "${m[0]}"`);
  }
}
// Deterministic helpline route targets must exist and stay honest.
const kaan = chunks.find((c) => c.id === 'help-kaan-pete-roi-en');
if (!chunks.some((c) => c.id === 'help-bd-999-en') || !kaan) throw new Error('999/Kaan chunks missing');
if (!kaan.text.includes('09612-119911') || !kaan.text.includes('3pm') || !kaan.text.includes('3am')) {
  throw new Error('Kaan Pete Roi chunk lost its number/hours');
}
if (/24\/7|\bfree\b/i.test(kaan.text)) throw new Error('Kaan Pete Roi chunk claims free/24-7');

mkdirSync(dirname(OUT), { recursive: true });
const json = JSON.stringify(chunks) + '\n';
writeFileSync(OUT, json);
const byLang = chunks.reduce((a, c) => ((a[c.language] = (a[c.language] ?? 0) + 1), a), {});
console.log(`corpus: ${chunks.length} chunks`, byLang);
console.log(`faith-gated: ${chunks.filter((c) => c.faith_gated).length}, crisis-fixed-only: ${chunks.filter((c) => c.safety_level === 'crisis-fixed-only').length}, bn missing: ${chunks.filter((c) => c.bn_status === 'missing').length}, bn draft: ${chunks.filter((c) => c.bn_status === 'machine-draft-needs-native-review').length}`);
console.log(`written ${OUT} (${(Buffer.byteLength(json) / 1024).toFixed(1)} KB raw, ${(gzipSync(json).length / 1024).toFixed(1)} KB gzip; lazy asset, never precache)`);
