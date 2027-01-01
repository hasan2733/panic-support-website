export type HelpCopy = readonly [english: string, bangla: string];

export type HelpLink = {
  label: HelpCopy;
  href: string;
};

export type HelpEntry = {
  id: string;
  question: HelpCopy;
  answer: HelpCopy;
  links?: readonly HelpLink[];
};

export type HelpSection = {
  id: string;
  title: HelpCopy;
  entries: readonly HelpEntry[];
};

export const HELP_SECTIONS: readonly HelpSection[] = [
  {
    id: 'getting-started',
    title: ['Getting started', 'শুরু করুন'],
    entries: [
      {
        id: 'guest-access',
        question: [
          'What can I do as a guest?',
          'অতিথি হিসেবে আমি কী করতে পারি?',
        ],
        answer: [
          'You can open Calm space, breathing, grounding, games, helplines, hospitals, learning and the offline guide without an account. Guest entries stay on this device. Sign in when you want account data to follow you across devices.',
          'অ্যাকাউন্ট ছাড়াই শান্ত জায়গা, শ্বাস, গ্রাউন্ডিং, গেম, হেল্পলাইন, হাসপাতাল, শেখা এবং অফলাইন গাইড ব্যবহার করতে পারেন। অতিথির লেখা এই ডিভাইসেই থাকে। ডেটা সব ডিভাইসে পেতে সাইন ইন করুন।',
        ],
        links: [
          { label: ['Open Calm space', 'শান্ত জায়গা খুলুন'], href: '/?panic=1' },
        ],
      },
      {
        id: 'signed-in-sync',
        question: ['What changes after I sign in?', 'সাইন ইন করলে কী বদলায়?'],
        answer: [
          'Verified account data can sync through the account-backed features. Device-only choices still remain on this device unless the feature says that it syncs. The app never treats a guest record as an account record automatically.',
          'যাচাই করা অ্যাকাউন্টের ডেটা অ্যাকাউন্ট-ভিত্তিক ফিচারে সিঙ্ক হতে পারে। ডিভাইস-ভিত্তিক পছন্দ এই ডিভাইসেই থাকে, ফিচারে সিঙ্ক হবে বলা না থাকলে। অতিথির রেকর্ডকে অ্যাপ নিজে থেকে অ্যাকাউন্টের রেকর্ড বানায় না।',
        ],
      },
    ],
  },
  {
    id: 'offline',
    title: ['Offline use', 'অফলাইনে ব্যবহার'],
    entries: [
      {
        id: 'offline-calm',
        question: ['What still works offline?', 'অফলাইনে কী কাজ করে?'],
        answer: [
          'After the app shell has loaded, Calm space, breathing, grounding, games and fixed helpline guidance are designed to keep working without a connection. Cloud AI, account sync and live community data may need the internet. Nothing on this help page makes a network request.',
          'অ্যাপের মূল কপি লোড হওয়ার পর শান্ত জায়গা, শ্বাস, গ্রাউন্ডিং, গেম এবং নির্দিষ্ট হেল্পলাইন নির্দেশনা সংযোগ ছাড়াই কাজ করার জন্য তৈরি। ক্লাউড AI, অ্যাকাউন্ট সিঙ্ক এবং লাইভ কমিউনিটির জন্য ইন্টারনেট লাগতে পারে। এই সাহায্য পেজ কোনো নেটওয়ার্ক অনুরোধ করে না।',
        ],
      },
      {
        id: 'offline-sync',
        question: ['When does sync catch up?', 'সিঙ্ক কখন আবার হবে?'],
        answer: [
          'Device changes wait locally when a feature supports offline work. Sync resumes after the connection returns. If a screen says that it needs a connection, use Calm space or the text-only crisis page instead of repeatedly retrying.',
          'অফলাইন কাজ সমর্থন করা ফিচারের পরিবর্তন আগে ডিভাইসে থাকে। সংযোগ ফিরলে সিঙ্ক আবার শুরু হয়। কোনো স্ক্রিন সংযোগ চাইলে বারবার চেষ্টা না করে শান্ত জায়গা বা শুধু-লেখার সংকট পেজ ব্যবহার করুন।',
        ],
        links: [
          {
            label: ['Text-only crisis help', 'শুধু-লেখার সংকট সাহায্য'],
            href: '/crisis.html',
          },
        ],
      },
    ],
  },
  {
    id: 'privacy',
    title: ['Privacy and data', 'গোপনীয়তা ও ডেটা'],
    entries: [
      {
        id: 'device-only',
        question: [
          'Which information stays on this device?',
          'কোন তথ্য এই ডিভাইসেই থাকে?',
        ],
        answer: [
          'Guest data and device-only preferences remain in this browser on this device. The app does not upload them just because you opened the help centre. Read the About page for the project-level privacy explanation before choosing what to save or share.',
          'অতিথির ডেটা এবং ডিভাইস-ভিত্তিক পছন্দ এই ব্রাউজারের এই ডিভাইসেই থাকে। সাহায্য কেন্দ্র খুলেছেন বলে অ্যাপ এগুলো আপলোড করে না। কী সংরক্ষণ বা শেয়ার করবেন ঠিক করার আগে প্রকল্পের গোপনীয়তা ব্যাখ্যার জন্য সম্পর্কে পেজ পড়ুন।',
        ],
        links: [
          {
            label: [
              'Read About and privacy details',
              'সম্পর্কে ও গোপনীয়তার তথ্য পড়ুন',
            ],
            href: '/about',
          },
        ],
      },
      {
        id: 'pin-and-export',
        question: [
          'Does a PIN replace account security?',
          'PIN কি অ্যাকাউন্টের নিরাপত্তার বদলি?',
        ],
        answer: [
          'A device PIN helps protect the app on this device. It is not a replacement for your account password, email verification, or your phone’s own lock. Before deleting data or an account, use the export controls in Settings if you need a copy.',
          'ডিভাইসের PIN এই ডিভাইসে অ্যাপ রক্ষা করতে সাহায্য করে। এটি অ্যাকাউন্টের পাসওয়ার্ড, ইমেইল যাচাই বা ফোনের নিজস্ব লকের বদলি নয়। ডেটা বা অ্যাকাউন্ট মুছার আগে কপি দরকার হলে সেটিংসের এক্সপোর্ট নিয়ন্ত্রণ ব্যবহার করুন।',
        ],
      },
    ],
  },
  {
    id: 'community',
    title: ['Community', 'কমিউনিটি'],
    entries: [
      {
        id: 'community-privacy',
        question: [
          'How does community posting differ from private notes?',
          'কমিউনিটি পোস্ট ব্যক্তিগত নোট থেকে কীভাবে আলাদা?',
        ],
        answer: [
          'Community posts and comments are shared with other community users and go through the app’s moderation rules. Private notes, journal entries and account records are separate. Do not post a name, address, phone number or anything you would not want another user to read.',
          'কমিউনিটি পোস্ট ও মন্তব্য অন্য কমিউনিটি ব্যবহারকারীরা দেখতে পারেন এবং অ্যাপের মডারেশন নিয়ম প্রযোজ্য হয়। ব্যক্তিগত নোট, জার্নাল ও অ্যাকাউন্ট রেকর্ড আলাদা। অন্য কেউ পড়ুক চান না এমন নাম, ঠিকানা, ফোন নম্বর বা তথ্য পোস্ট করবেন না।',
        ],
        links: [
          { label: ['Open Community', 'কমিউনিটি খুলুন'], href: '/?community=1' },
        ],
      },
    ],
  },
  {
    id: 'urgent-help',
    title: ['Urgent help', 'জরুরি সাহায্য'],
    entries: [
      {
        id: 'crisis-routing',
        question: [
          'What should I do in immediate danger?',
          'তাৎক্ষণিক বিপদে কী করব?',
        ],
        answer: [
          'Call 999 first in immediate danger. Kaan Pete Roi is 09612-119911, open daily 3pm–3am. It is not a 24/7 or free service, and your operator may charge its normal call rate. Shastho Batayon 16263 is not described here as a 24-hour or free service. Seek urgent medical care for worrying physical symptoms.',
          'তাৎক্ষণিক বিপদে প্রথমে 999-এ কল করুন। কান পেতে রই নম্বর 09612-119911, প্রতিদিন বিকেল ৩টা–রাত ৩টা খোলা। এটি ২৪ ঘণ্টা বা ফ্রি পরিষেবা নয়, অপারেটরের স্বাভাবিক কল চার্জ লাগতে পারে। স্বাস্থ্য বাতায়ন 16263-কে এখানে ২৪ ঘণ্টা বা ফ্রি পরিষেবা বলা হয় না। শারীরিক উপসর্গ নিয়ে উদ্বেগ থাকলে জরুরি চিকিৎসা নিন।',
        ],
        links: [
          { label: ['Call 999 first', 'প্রথমে 999-এ কল করুন'], href: 'tel:999' },
          {
            label: ['Call Kaan Pete Roi', 'কান পেতে রই-এ কল করুন'],
            href: 'tel:09612119911',
          },
        ],
      },
    ],
  },
] as const;

export type HelpSearchResult = {
  section: HelpSection;
  entry: HelpEntry;
};

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase();
}

export function searchHelpEntries(
  query: string,
  sections: readonly HelpSection[] = HELP_SECTIONS,
): HelpSearchResult[] {
  const needle = normalize(query);
  return sections.flatMap((section) =>
    section.entries
      .filter((entry) => {
        if (!needle) return true;
        const haystack = [
          section.title[0],
          section.title[1],
          entry.question[0],
          entry.question[1],
          entry.answer[0],
          entry.answer[1],
          ...(entry.links ?? []).flatMap((link) => [
            link.label[0],
            link.label[1],
            link.href,
          ]),
        ]
          .join(' ')
          .toLocaleLowerCase();
        return haystack.includes(needle);
      })
      .map((entry) => ({ section, entry })),
  );
}
