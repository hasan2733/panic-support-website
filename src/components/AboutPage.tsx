/**
 * Public About page, one scroll, product-launch style.
 * Reachable without login at /about (guest), linked from the login
 * footer and Settings. Story is the maintainer's own, shortened;
 * exact dates and medical numbers are intentionally omitted.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { LogoMark, NewTabHint } from './ui';
import AppFooter from './AppFooter';
import { APP_VERSION } from '../lib/appVersion';
import {
  FALLBACK_CONTRIBUTORS,
  fetchContributors,
  type Contributor,
} from '../lib/contributors';

/** Lightweight scroll reveal; global CSS honours prefers-reduced-motion. */
function Reveal({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      el.classList.add('is-visible');
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('is-visible');
            io.unobserve(e.target);
          }
        }
      },
      { threshold: 0.12 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="about-reveal" style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

const copy = {
  en: {
    back: 'Back to the app',
    heroKicker: 'Panic Support, My Recovery Space',
    heroTitle: 'Built by someone who knows the 3 a.m. fear.',
    heroBody:
      'A calm, private companion for panic attacks, made from lived experience, open source, and free for anyone who needs it.',
    storyTitle: 'The evening it began',
    story: [
      'It started one ordinary evening at home, over a plate of beef and khichuri. A sudden pain in the chest. Probably gastric, probably acidity. That is what everyone said, and what I wanted to believe.',
      'Then the pain paused… and my heart began to pound so hard that the people around me could almost hear it. My nerves felt tightened, pulled, shortened. It is a feeling I still cannot fully explain. I sat on the stairs of our home, and when I walked to the vehicle, gravity itself felt switched off. I was walking, but it felt like flying. I was certain I was going to die.',
      'At the hospital, the ECG and checks came back normal, but my blood pressure was dangerously high. After about forty-five minutes, everything slowly calmed, and I was released. That was the beginning.',
      'Since then, it has come back many times: on buses, in crowds and markets, while travelling, while going out alone. The same thought every time. I am going to die, something terrible is about to happen. My family spent a lot on doctors. Treatment is still ongoing. Some seasons are better, some are worse.',
      'So I built the thing I needed in those moments: a place to track each attack, to feel less alone, to keep my brain busy with small games, to write down what I was thinking and feeling, and to see how long recovery actually takes. That place became this app.',
    ],
    whyTitle: 'Why I built this',
    why: 'Because in the middle of a panic attack, you do not need a lecture. You need one calm screen, one breathing rhythm, one reminder that panic waves usually peak and ease, and proof, from your own history, that you have come through them before.',
    featuresTitle: 'What is inside',
    features: [
      ['Panic Mode', 'One tap to grounding, breathing, and reassurance, even as a guest, no account needed.'],
      ['Offline Calm space', 'After your first visit, Calm space (breathing, grounding, games, helplines and contacts saved on this device) keeps working offline — no sign-in or AI needed. Syncing waits until you are back online, and reopening the app returns you to Calm space if you left it open.'], 
      ['Breathing & grounding', 'Guided rhythms and 5-4-3-2-1 exercises to ride out the wave.'],
      ['Thought records', 'CBT-style notes: what you thought, felt, and did, and what actually happened.'],
      ['Episode tracking', 'Log attacks and recovery time, and watch your own pattern change.'],
      ['Calm games', 'Small games to keep a racing brain gently busy.'],
      ['Bangla & English', 'The whole core experience in both languages.'],
      ['Faith corner', 'Optional Islam, Hindu, Christian, or secular reflection — only the path you choose yourself, nothing pre-selected.'],
      ['Private by design', 'PIN lock and verified accounts. When you sign in, your name, email, provider and join date go to a member directory only the app owner can see — never moderators, never your private entries. Synced data is rule-protected and encrypted in transit/at rest by Firebase, but not end-to-end encrypted: the project owner with Firebase console access could technically access it, and does not.'],
    ],
    missionTitle: 'Our mission',
    mission: 'Nobody should face a panic attack feeling completely alone.',
    visionTitle: 'Our vision',
    vision:
      'Calm, private, free support in Bangla and English, on any phone, at any hour, without shame.',
    futureTitle: 'Where it is going',
    future:
      'Shaped by the community: a sleep wind-down routine, mood and episode charts, gentle reminders, more guided audio, and more languages. Ideas and votes live in our pinned GitHub discussion. Come tell us what you need.',
    contributorsTitle: 'Built together',
    contributorsBody:
      'Open source, improved by kind people around the world. Thank you to every contributor:',
    contributorsMore: (n: number) => `+${n} more`,
    contributorsLess: 'Show less',
    aboutTitle: 'About the maker',
    about:
      'I am Abid Hasan, a computer science student from Bangladesh, learning in public and building in the open. This app is my recovery space, and now, I hope, a little bit yours too.',
    accessibilityTitle: 'Accessibility statement',
    accessibilityBody:
      'We support text-size changes, reduced motion, keyboard navigation, and core screen-reader journeys in English and Bangla. Crisis access is available without signing in: call 999 first.',
    accessibilityLimits:
      'Known limits include incomplete real-device screen-reader coverage, browser differences, and parts of the companion still being in beta. This is not a claim of full WCAG conformance.',
    accessibilityReviewed: 'Last reviewed 2027-01-01.',
    accessibilityReport:
      'If something blocks you, open a GitHub issue and describe the barrier without sharing journal, contact, or other personal data.',
    accessibilityDetails: 'Read the contributor accessibility checks',
    supportTitle: 'Contribute and support us',
    supportBody:
      'This app is free and open source, and it grows with kind people. Pick a small good first issue, star the repo so others can find it, join the discussion about what comes next, or simply share it with someone who might need a calmer night. Every bit of support helps it reach the next person.',
    supportCode: 'Contribute code',
    supportStar: 'Star on GitHub',
    supportDiscuss: 'Join the discussion',
    supportShare: 'Share the app',
    cta: 'Open your calm space',
    disclaimer:
      'Panic Support is a self-help companion, not medical advice and not a substitute for professional care. If you feel unsafe or have chest pain, call 999 first (free, 24/7) or seek urgent medical help. Kaan Pete Roi 09612-119911 is open daily 3pm–3am (not 24/7; a normal call charge may apply).',
  },
  bn: {
    back: 'অ্যাপে ফিরে যান',
    heroKicker: 'Panic Support, আমার রিকভারি স্পেস',
    heroTitle: 'যে নিজে রাত ৩টার ভয় চেনে, তারই বানানো।',
    heroBody:
      'প্যানিক অ্যাটাকের জন্য শান্ত, প্রাইভেট সঙ্গী, নিজের অভিজ্ঞতা থেকে বানানো, ওপেন সোর্স, আর যার দরকার তার জন্য ফ্রি।',
    storyTitle: 'যে সন্ধ্যায় শুরু হয়েছিল',
    story: [
      'শুরুটা ছিল বাড়িতে এক সাধারণ সন্ধ্যায়, গরুর মাংস আর খিচুড়ির প্লেট সামনে নিয়ে। হঠাৎ বুকে ব্যথা। নিশ্চয়ই গ্যাস্ট্রিক, নিশ্চয়ই অ্যাসিডিটি। সবাই তাই বলল, আমিও তাই বিশ্বাস করতে চাইলাম।',
      'তারপর ব্যথাটা থামল… আর আমার হৃদপিণ্ড এত জোরে ধড়ফড় করতে লাগল যে আশেপাশের মানুষ প্রায় শব্দটা শুনতে পাচ্ছিল। স্নায়ুগুলো টানটান, যেন কেউ টেনে ধরেছে। সেই অনুভূতি আজও ঠিক বোঝাতে পারি না। বাড়ির সিঁড়িতে বসে ছিলাম, আর গাড়ির দিকে হাঁটার সময় মনে হচ্ছিল মাধ্যাকর্ষণই বন্ধ হয়ে গেছে। হাঁটছি, অথচ মনে হচ্ছে উড়ছি। নিশ্চিত ছিলাম, আমি মারা যাচ্ছি।',
      'হাসপাতালে ইসিজি আর পরীক্ষা সব স্বাভাবিক এলো, কিন্তু রক্তচাপ ছিল বিপজ্জনক রকম বেশি। প্রায় পঁয়তাল্লিশ মিনিট পর সব ধীরে ধীরে শান্ত হলো, আমাকে ছেড়ে দেওয়া হলো। সেটাই ছিল শুরু।',
      'এরপর এটা বহুবার ফিরে এসেছে: বাসে, ভিড়ে আর বাজারে, ভ্রমণে, একা বাইরে বের হলে। প্রতিবার একই চিন্তা। আমি মারা যাব, ভয়ংকর কিছু ঘটতে যাচ্ছে। পরিবার ডাক্তারের পেছনে অনেক খরচ করেছে। চিকিৎসা এখনও চলছে। কখনো ভালো, কখনো খারাপ।',
      'তাই আমি বানালাম সেই জিনিসটা, যা ওই মুহূর্তগুলোতে আমার দরকার ছিল: প্রতিটা অ্যাটাক ট্র্যাক করার জায়গা, একা না লাগার অনুভূতি, ছোট গেমে মস্তিষ্ক ব্যস্ত রাখা, কী ভাবছিলাম আর কী অনুভব করছিলাম তা লিখে রাখা, আর সুস্থ হতে আসলে কতক্ষণ লাগে তা দেখা। সেই জায়গাটাই এই অ্যাপ।',
    ],
    whyTitle: 'কেন বানালাম',
    why: 'কারণ প্যানিক অ্যাটাকের মাঝখানে লেকচার দরকার হয় না। দরকার একটা শান্ত স্ক্রিন, একটা শ্বাসের ছন্দ, একটা মনে করিয়ে দেওয়া যে প্যানিকের ঢেউ সাধারণত চূড়ায় উঠে কমে, আর নিজের ইতিহাস থেকে প্রমাণ, আগেও আপনি এগুলো পেরিয়ে এসেছেন।',
    featuresTitle: 'ভেতরে যা আছে',
    features: [
      ['Panic Mode', 'এক ট্যাপে গ্রাউন্ডিং, শ্বাস আর আশ্বাস, গেস্ট হিসেবেও, অ্যাকাউন্ট ছাড়াই।'],
      ['অফলাইন শান্ত জায়গা', 'প্রথমবার দেখার পর শান্ত জায়গা (শ্বাস, গ্রাউন্ডিং, গেম, হেল্পলাইন আর এই ডিভাইসে সংরক্ষিত যোগাযোগ) অফলাইনেও কাজ করে — সাইন ইন বা AI লাগে না। সিঙ্ক অনলাইনে ফেরা পর্যন্ত অপেক্ষা করে, আর শান্ত জায়গা খোলা রেখে গেলে অ্যাপ আবার খুললে সেখানেই ফিরিয়ে নেয়।'],
      ['শ্বাস ও গ্রাউন্ডিং', 'ঢেউটা পার হওয়ার জন্য গাইডেড ছন্দ আর 5-4-3-2-1 অনুশীলন।'],
      ['চিন্তার রেকর্ড', 'CBT ধাঁচের নোট: কী ভেবেছিলেন, অনুভব করেছিলেন, করেছিলেন, আর আসলে কী ঘটেছিল।'],
      ['এপিসোড ট্র্যাকিং', 'অ্যাটাক আর সুস্থ হওয়ার সময় লিখুন, নিজের প্যাটার্ন বদলাতে দেখুন।'],
      ['শান্ত গেম', 'দৌড়ানো মস্তিষ্ককে আলতো ব্যস্ত রাখার ছোট গেম।'],
      ['বাংলা ও ইংরেজি', 'পুরো মূল অভিজ্ঞতা দুই ভাষাতেই।'],
      ['বিশ্বাসের কোণ', 'ঐচ্ছিক ইসলাম, হিন্দু, খ্রিস্টীয় বা ধর্মনিরপেক্ষ ভাবনা — শুধু আপনার নিজের বেছে নেওয়া পথ, কিছুই আগে থেকে বেছে দেওয়া নয়।'],
      ['ডিজাইনেই প্রাইভেট', 'PIN লক ও যাচাই করা অ্যাকাউন্ট। সাইন ইন করলে আপনার নাম, ইমেইল, প্রোভাইডার ও যোগ দেওয়ার তারিখ একটি মেম্বার ডিরেক্টরিতে যায়, যা শুধু অ্যাপের মালিক দেখতে পারেন — মডারেটররা কখনো নয়, আপনার প্রাইভেট লেখা কখনোই নয়। সিঙ্ক করা ডেটা Firebase-এর নিয়মে সুরক্ষিত ও যাতায়াত/সংরক্ষণে এনক্রিপ্টেড, কিন্তু এন্ড-টু-এন্ড এনক্রিপ্টেড নয়: Firebase কনসোলে প্রবেশাধিকার থাকা প্রজেক্ট মালিক কারিগরিভাবে এটি দেখতে পারতেন, কিন্তু দেখেন না।'],
    ],
    missionTitle: 'আমাদের মিশন',
    mission: 'কেউ যেন সম্পূর্ণ একা অনুভব করে প্যানিক অ্যাটাকের মুখোমুখি না হয়।',
    visionTitle: 'আমাদের ভিশন',
    vision:
      'বাংলা ও ইংরেজিতে শান্ত, প্রাইভেট, ফ্রি সাপোর্ট, যেকোনো ফোনে, যেকোনো সময়, লজ্জা ছাড়া।',
    futureTitle: 'যেদিকে যাচ্ছে',
    future:
      'কমিউনিটির মতামতে গড়া: ঘুমের উইন্ড-ডাউন রুটিন, মুড আর এপিসোড চার্ট, আলতো রিমাইন্ডার, আরও গাইডেড অডিও, আরও ভাষা। আইডিয়া আর ভোট আমাদের পিন করা GitHub আলোচনায়। এসে বলুন আপনার কী দরকার।',
    contributorsTitle: 'একসাথে বানানো',
    contributorsBody:
      'ওপেন সোর্স, সারা বিশ্বের সদয় মানুষের হাতে উন্নত। প্রতিটি কন্ট্রিবিউটরকে ধন্যবাদ:',
    contributorsMore: (n: number) => `আরও ${n} জন`,
    contributorsLess: 'কম দেখান',
    aboutTitle: 'নির্মাতা সম্পর্কে',
    about:
      'আমি আবিদ হাসান, বাংলাদেশের একজন কম্পিউটার সায়েন্স শিক্ষার্থী, প্রকাশ্যে শিখছি আর খোলামেলাভাবে বানাচ্ছি। এই অ্যাপ আমার রিকভারি স্পেস, এখন আশা করি, একটুখানি আপনারও।',
    accessibilityTitle: 'অ্যাক্সেসিবিলিটি বিবৃতি',
    accessibilityBody:
      'আমরা বাংলা ও ইংরেজিতে টেক্সট বড় করা, কম মোশন, কীবোর্ড নেভিগেশন এবং মূল স্ক্রিন-রিডার ব্যবহারের পথ সমর্থন করি। সাইন ইন ছাড়াই জরুরি সহায়তা পাওয়া যায়: প্রথমে 999-এ কল করুন।',
    accessibilityLimits:
      'পরিচিত সীমার মধ্যে আছে বাস্তব ডিভাইসে অসম্পূর্ণ স্ক্রিন-রিডার কভারেজ, ব্রাউজারের পার্থক্য এবং এখনও বিটা থাকা কম্প্যানিয়নের কিছু অংশ। এটি পূর্ণ WCAG কনফরম্যান্সের দাবি নয়।',
    accessibilityReviewed: 'শেষ পর্যালোচনা ২০২৭-০১-০১।',
    accessibilityReport:
      'কোনো বাধা পেলে GitHub issue খুলুন এবং জার্নাল, যোগাযোগ বা অন্য ব্যক্তিগত তথ্য ছাড়া সমস্যাটি লিখুন।',
    accessibilityDetails: 'কন্ট্রিবিউটর অ্যাক্সেসিবিলিটি চেক পড়ুন',
    supportTitle: 'কন্ট্রিবিউট করুন, পাশে থাকুন',
    supportBody:
      'এই অ্যাপ ফ্রি আর ওপেন সোর্স, আর এটি বড় হয় সদয় মানুষের হাতে। ছোট একটা গুড ফার্স্ট ইস্যু নিন, রিপোতে স্টার দিন যাতে অন্যরা খুঁজে পায়, পরের আপডেট নিয়ে আলোচনায় যোগ দিন, অথবা শুধু শেয়ার করুন এমন কারো কাছে যার শান্ত একটা রাত দরকার। আপনার প্রতিটি সাপোর্ট এটিকে পরের মানুষের কাছে পৌঁছে দেয়।',
    supportCode: 'কোড কন্ট্রিবিউট করুন',
    supportStar: 'GitHub এ স্টার দিন',
    supportDiscuss: 'আলোচনায় যোগ দিন',
    supportShare: 'অ্যাপটি শেয়ার করুন',
    cta: 'আপনার শান্ত জায়গা খুলুন',
    disclaimer:
      'Panic Support একটি সেলফ-হেল্প সঙ্গী, চিকিৎসা পরামর্শ নয় এবং পেশাদার চিকিৎসার বিকল্প নয়। অনিরাপদ বোধ করলে বা বুকে ব্যথা হলে প্রথমে 999-এ কল করুন (ফ্রি, ২৪ ঘণ্টা) বা জরুরি চিকিৎসা নিন। কান পেতে রই 09612-119911 প্রতিদিন বিকেল ৩টা–রাত ৩টা খোলা (২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)।',
  },
} as const;


/** Compact contributor chip; initial-letter fallback if the avatar fails. */
function ContributorChip({ person }: { person: Contributor }) {
  const { tr } = useLanguage();
  const [avatarFailed, setAvatarFailed] = useState(false);
  return (
    <a
      href={`https://github.com/${person.login}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={tr(
        `${person.name} (@${person.login}) on GitHub (opens in a new tab)`,
        `${person.name} (@${person.login}) GitHub-এ (নতুন ট্যাবে খুলবে)`,
      )}
      className="border-night-700/70 bg-night-900/75 hover:border-glow-400/40 flex min-h-11 items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3 transition"
    >
      {avatarFailed ? (
        <span
          aria-hidden="true"
          className="bg-glow-500/15 text-glow-300 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold"
        >
          {person.name.charAt(0).toUpperCase()}
        </span>
      ) : (
        <img
          src={person.avatarUrl}
          alt=""
          aria-hidden="true"
          loading="lazy"
          width={24}
          height={24}
          onError={() => setAvatarFailed(true)}
          className="h-6 w-6 shrink-0 rounded-full object-cover"
        />
      )}
      <span className="text-mist-50 text-sm font-medium">{person.name}</span>
      {typeof person.contributions === 'number' && (
        <span className="text-mist-500 text-xs">{person.contributions}</span>
      )}
    </a>
  );
}

const CONTRIBUTOR_CAP = 12;

export default function AboutPage({ onExit }: { onExit: () => void }) {
  const { language, tr } = useLanguage();
  const c = copy[language === 'bn' ? 'bn' : 'en'];
  // Bundled snapshot first; live GitHub list replaces it when reachable,
  // so new contributors appear automatically with no code edit.
  const [contributors, setContributors] = useState<Contributor[]>(FALLBACK_CONTRIBUTORS);
  const [showAllContributors, setShowAllContributors] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void fetchContributors().then((list) => {
      if (!cancelled) setContributors(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const visibleContributors = showAllContributors
    ? contributors
    : contributors.slice(0, CONTRIBUTOR_CAP);
  const hiddenContributors = contributors.length - visibleContributors.length;
  return (
    <main className="mx-auto max-w-3xl px-4 pb-10 pt-6 sm:px-6 lg:max-w-4xl xl:max-w-5xl 2xl:max-w-6xl">
      <button
        type="button"
        onClick={onExit}
        className="text-glow-300 mb-10 inline-flex items-center gap-2 text-sm font-medium"
      >
        ← {c.back}
      </button>

      <section className="relative overflow-hidden py-16 text-center sm:py-24">
        <div aria-hidden="true" className="about-orb" />
        <Reveal>
          <div className="mb-6 flex justify-center">
            <LogoMark size="xl" />
          </div>
          <p className="text-glow-300 text-xs font-semibold uppercase tracking-[0.2em]">
            {c.heroKicker}
          </p>
          <h1 className="font-display text-mist-50 mx-auto mt-5 max-w-2xl text-5xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
            {c.heroTitle}
          </h1>
          <p className="text-mist-300 mx-auto mt-6 max-w-xl text-base leading-relaxed sm:text-lg">
            {c.heroBody}
          </p>
          <p aria-hidden="true" className="text-mist-500 mt-12 animate-bounce text-xl">↓</p>
        </Reveal>
      </section>

      <section className="py-14">
        <Reveal>
          <h2 className="font-display text-mist-50 text-3xl font-semibold">{c.storyTitle}</h2>
        </Reveal>
        <div className="border-night-700/70 relative mt-8 space-y-2 border-l pl-6 sm:pl-10">
          {c.story.map((para, i) => (
            <Reveal key={i} delay={i * 60}>
              <div className="relative py-3">
                <span
                  aria-hidden="true"
                  className="bg-glow-400 absolute -left-[31px] top-5 h-2.5 w-2.5 rounded-full sm:-left-[47px]"
                />
                <p className="text-mist-300 max-w-[68ch] text-base leading-loose sm:text-lg">{para}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="py-14">
        <Reveal>
          <div className="border-glow-400/30 bg-glow-500/10 rounded-[2rem] border p-7 sm:p-10">
            <h2 className="font-display text-mist-50 text-2xl font-semibold">{c.whyTitle}</h2>
            <p className="font-display text-mist-100 mt-4 text-xl font-medium leading-relaxed sm:text-2xl">{c.why}</p>
          </div>
        </Reveal>
      </section>

      <section className="py-14">
        <Reveal>
          <h2 className="font-display text-mist-50 text-3xl font-semibold">{c.featuresTitle}</h2>
        </Reveal>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {c.features.map(([title, body], i) => (
            <Reveal key={title} delay={(i % 2) * 80}>
              <div className="border-night-700/70 bg-night-900/75 hover:border-glow-400/40 h-full rounded-3xl border p-6 transition duration-300 hover:-translate-y-1">
                <p aria-hidden="true" className="text-glow-300 font-display text-sm font-semibold">0{i + 1}</p>
                <h3 className="text-mist-50 mt-2 text-lg font-semibold">{title}</h3>
                <p className="text-mist-300 mt-1.5 text-sm leading-relaxed">{body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="grid gap-3 py-10 sm:grid-cols-2">
        <Reveal>
          <div className="h-full rounded-3xl border border-night-700/70 bg-night-900/75 p-6">
            <h2 className="text-glow-300 text-xs font-semibold uppercase tracking-[0.18em]">
              {c.missionTitle}
            </h2>
            <p className="font-display text-mist-50 mt-3 text-xl font-medium leading-snug">
              {c.mission}
            </p>
          </div>
        </Reveal>
        <Reveal delay={80}>
          <div className="h-full rounded-3xl border border-night-700/70 bg-night-900/75 p-6">
            <h2 className="text-glow-300 text-xs font-semibold uppercase tracking-[0.18em]">
              {c.visionTitle}
            </h2>
            <p className="font-display text-mist-50 mt-3 text-xl font-medium leading-snug">
              {c.vision}
            </p>
          </div>
        </Reveal>
      </section>

      <section className="py-14">
        <Reveal>
          <h2 className="font-display text-mist-50 text-3xl font-semibold">{c.futureTitle}</h2>
          <p className="text-mist-300 mt-4 leading-loose">{c.future}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1">
            <a
              href="https://github.com/hasan2733/panic-support-website/issues/177"
              target="_blank"
              rel="noopener noreferrer"
              className="text-glow-300 inline-flex min-h-11 items-center font-medium underline underline-offset-4"
            >
              {tr('GitHub discussion #177 →', 'GitHub আলোচনা #177 →')}
             <NewTabHint /></a>
            <a
              href="/?community=1"
              className="text-glow-300 inline-flex min-h-11 items-center font-medium underline underline-offset-4"
            >
              {tr('Community prototype (local demo) →', 'কমিউনিটি প্রোটোটাইপ (লোকাল ডেমো) →')}
            </a>
          </div>
        </Reveal>
      </section>

      <section className="py-14">
        <Reveal>
          <h2 className="font-display text-mist-50 text-3xl font-semibold">
            {c.contributorsTitle}
          </h2>
          <p className="text-mist-300 mt-3 leading-relaxed">{c.contributorsBody}</p>
        </Reveal>
        <ul className="mt-5 flex flex-wrap gap-2">
          {visibleContributors.map((person) => (
            <li key={person.login}>
              <ContributorChip person={person} />
            </li>
          ))}
          {hiddenContributors > 0 && (
            <li>
              <button
                type="button"
                onClick={() => setShowAllContributors(true)}
                className="border-glow-400/40 text-glow-300 hover:border-glow-400/70 flex min-h-11 items-center rounded-full border px-3 py-1.5 text-sm font-medium transition"
              >
                {c.contributorsMore(hiddenContributors)}
              </button>
            </li>
          )}
          {showAllContributors && contributors.length > CONTRIBUTOR_CAP && (
            <li>
              <button
                type="button"
                onClick={() => setShowAllContributors(false)}
                className="border-night-700/70 text-mist-300 hover:border-glow-400/40 flex min-h-11 items-center rounded-full border px-3 py-1.5 text-sm font-medium transition"
              >
                {c.contributorsLess}
              </button>
            </li>
          )}
        </ul>
      </section>

      <section className="py-14">
        <Reveal>
          <h2 className="font-display text-mist-50 text-3xl font-semibold">{c.aboutTitle}</h2>
          <p className="text-mist-300 mt-4 leading-loose">{c.about}</p>
          <p className="text-mist-500 mt-3 text-sm">{tr(`Version ${APP_VERSION}`, `ভার্সন ${APP_VERSION}`)}</p>
        </Reveal>
      </section>

      <section className="py-14" aria-labelledby="accessibility-title">
        <Reveal>
          <h2 id="accessibility-title" className="font-display text-mist-50 text-3xl font-semibold">
            {c.accessibilityTitle}
          </h2>
          <p className="text-mist-300 mt-4 leading-loose">{c.accessibilityBody}</p>
          <p className="text-mist-300 mt-3 leading-loose">{c.accessibilityLimits}</p>
          <p className="text-mist-500 mt-3 text-sm">{c.accessibilityReviewed}</p>
          <p className="text-mist-300 mt-3 leading-loose">{c.accessibilityReport}</p>
          <a
            className="text-glow-300 mt-3 inline-flex min-h-11 items-center font-medium underline underline-offset-4"
            href="https://github.com/hasan2733/panic-support-website/blob/main/docs/ACCESSIBILITY_CI.md"
            target="_blank"
            rel="noopener noreferrer"
          >
            {c.accessibilityDetails}
            <NewTabHint />
          </a>
        </Reveal>
      </section>

      <section className="py-14">
        <Reveal>
          <div className="border-night-700/70 bg-night-900/75 rounded-[2rem] border p-7 text-center sm:p-10">
            <h2 className="font-display text-mist-50 text-3xl font-semibold">{c.supportTitle}</h2>
            <p className="text-mist-300 mx-auto mt-4 max-w-xl leading-loose">{c.supportBody}</p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <a
                href="https://github.com/hasan2733/panic-support-website/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22"
                target="_blank"
                rel="noopener noreferrer"
                className="bg-glow-400 hover:bg-glow-300 text-on-accent inline-flex min-h-11 items-center rounded-full px-6 py-3 font-semibold transition"
              >
                {c.supportCode}
               <NewTabHint /></a>
              <a
                href="https://github.com/hasan2733/panic-support-website"
                target="_blank"
                rel="noopener noreferrer"
                className="border-glow-400/40 text-glow-300 hover:bg-glow-400/10 rounded-full border px-6 py-3 font-semibold transition"
              >
                ⭐ {c.supportStar}
               <NewTabHint /></a>
              <a
                href="https://github.com/hasan2733/panic-support-website/issues/177"
                target="_blank"
                rel="noopener noreferrer"
                className="border-glow-400/40 text-glow-300 hover:bg-glow-400/10 rounded-full border px-6 py-3 font-semibold transition"
              >
                {c.supportDiscuss}
               <NewTabHint /></a>
              <a
                href="https://anotherpanicattack.web.app"
                target="_blank"
                rel="noopener noreferrer"
                className="border-glow-400/40 text-glow-300 hover:bg-glow-400/10 rounded-full border px-6 py-3 font-semibold transition"
              >
                {c.supportShare}
               <NewTabHint /></a>
            </div>
          </div>
        </Reveal>
      </section>

      <section className="py-12 text-center">
        <Reveal>
          <button
            type="button"
            onClick={onExit}
            className="bg-glow-400 hover:bg-glow-300 text-on-accent rounded-full px-8 py-3.5 font-semibold transition"
          >
            {c.cta}
          </button>
          <p className="text-mist-500 mx-auto mt-8 max-w-xl text-xs leading-relaxed">
            {c.disclaimer}
          </p>
        </Reveal>
      </section>

      <AppFooter className="!pb-10" />
    </main>
  );
}
