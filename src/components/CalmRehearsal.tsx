/**
 * F14 — Calm Rehearsal Mode: practise the Panic Mode steps while calm.
 * Clearly labelled practice at every step. No fake emergency, no
 * contact is notified, nothing is logged as a real episode (practice
 * marker in lib/calmRehearsal, excluded from reports), exit anytime,
 * gentle completion with no score or streak.
 */
import { useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { readCalmRehearsals, recordCalmRehearsal } from '../lib/calmRehearsal';
import { Card, GhostButton, PrimaryButton } from './ui';

const STEPS = [
  {
    id: 'breathing',
    titleEn: 'Step 1 · Breathing',
    titleBn: 'ধাপ ১ · শ্বাস',
    bodyEn:
      'In Panic Mode you will see a breathing guide. Practise now: breathe in slowly for 4 counts, out for 6 — easy and unforced. If breathing exercises feel uncomfortable, you can skip them in the real moment too.',
    bodyBn:
      'প্যানিক মোডে আপনি একটি শ্বাসের গাইড দেখবেন। এখন অনুশীলন করুন: ৪ গুনে ধীরে শ্বাস নিন, ৬ গুনে ছাড়ুন — সহজভাবে, জোর ছাড়া। শ্বাসের অনুশীলন অস্বস্তিকর লাগলে আসল মুহূর্তেও এটি বাদ দিতে পারবেন।',
  },
  {
    id: 'grounding',
    titleEn: 'Step 2 · Grounding 5-4-3-2-1',
    titleBn: 'ধাপ ২ · গ্রাউন্ডিং ৫-৪-৩-২-১',
    bodyEn:
      'Next is grounding: name 5 things you can see, 4 you can feel, 3 you can hear, 2 you can smell, 1 you can taste. Try naming a few around you now.',
    bodyBn:
      'এরপর গ্রাউন্ডিং: দেখতে পান এমন ৫টি, অনুভব করতে পারেন ৪টি, শুনতে পান ৩টি, গন্ধ পান ২টি, স্বাদ পান ১টি জিনিসের নাম বলুন। এখন চারপাশের কয়েকটির নাম বলার চেষ্টা করুন।',
  },
  {
    id: 'reach',
    titleEn: 'Step 3 · Reach someone',
    titleBn: 'ধাপ ৩ · কারো কাছে পৌঁছানো',
    bodyEn:
      'Panic Mode also has one-tap call and message buttons for your trusted contacts. This is practice only — nobody is being contacted now.',
    bodyBn:
      'প্যানিক মোডে আপনার বিশ্বস্ত যোগাযোগদের জন্য এক-ট্যাপে কল ও মেসেজ বোতামও আছে। এটি শুধু অনুশীলন — এখন কাউকে যোগাযোগ করা হচ্ছে না।',
  },
  {
    id: 'help',
    titleEn: 'Step 4 · Urgent help',
    titleBn: 'ধাপ ৪ · জরুরি সাহায্য',
    bodyEn:
      'If you ever feel unsafe or have worrying physical symptoms, call 999. Kaan Pete Roi 09612-119911 listens daily 3pm–3am. These buttons are always in Panic Mode.',
    bodyBn:
      'কখনো অনিরাপদ বোধ করলে বা শারীরিক লক্ষণ নিয়ে দুশ্চিন্তা হলে 999 নম্বরে কল করুন। কান পেতে রই 09612-119911 প্রতিদিন বিকেল ৩টা–রাত ৩টা শোনে। এই বোতামগুলো প্যানিক মোডে সবসময় থাকে।',
  },
] as const;

export default function CalmRehearsal() {
  const { tr } = useLanguage();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [done, setDone] = useState(false);
  const [count, setCount] = useState(() => readCalmRehearsals().count);

  const exit = () => {
    setOpen(false);
    setStep(0);
    setDone(false);
  };

  const finish = () => {
    setCount(recordCalmRehearsal().count);
    setDone(true);
  };

  if (!open) {
    return (
      <Card className="mb-5">
        <h3 className="font-semibold text-mist-100">
          {tr(
            'Practise Panic Mode while calm',
            'শান্ত থাকতে প্যানিক মোড অনুশীলন করুন',
          )}
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-mist-300">
          {tr(
            'A short guided walkthrough of breathing, grounding, reaching someone and urgent help — so the steps feel familiar if you ever need them. Practice only: nobody is contacted and nothing is logged as a real episode.',
            'শ্বাস, গ্রাউন্ডিং, কারো কাছে পৌঁছানো ও জরুরি সাহায্যের একটি ছোট গাইডেড অনুশীলন — যাতে প্রয়োজনে ধাপগুলো পরিচিত লাগে। শুধু অনুশীলন: কাউকে যোগাযোগ করা হয় না এবং আসল এপিসোড হিসেবে কিছু লেখা হয় না।',
          )}
        </p>
        {count > 0 && (
          <p className="mt-1 text-xs text-mist-600">
            {tr(
              `You have practised ${count} ${count === 1 ? 'time' : 'times'} before.`,
              `আপনি আগে ${count} বার অনুশীলন করেছেন।`,
            )}
          </p>
        )}
        <div className="mt-3">
          <PrimaryButton onClick={() => setOpen(true)}>
            {tr('Start practice', 'অনুশীলন শুরু করুন')}
          </PrimaryButton>
        </div>
      </Card>
    );
  }

  const current = STEPS[step];
  return (
    <Card className="mb-5">
      <div
        role="status"
        className="mb-3 rounded-full border border-glow-400/40 bg-glow-500/10 px-3 py-1 text-center text-xs font-semibold text-glow-300"
      >
        {tr(
          'Practice mode — this is not an emergency',
          'অনুশীলন মোড — এটি জরুরি অবস্থা নয়',
        )}
      </div>
      {done ? (
        <>
          <h3 className="font-semibold text-mist-100">
            {tr('Practice complete', 'অনুশীলন শেষ')}
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-mist-300">
            {tr(
              'Well done for looking after yourself. There is no score — practising once in a while is enough, and Panic Mode will be there if you need it.',
              'নিজের যত্ন নেওয়ার জন্য ধন্যবাদ। এখানে কোনো স্কোর নেই — মাঝে মাঝে অনুশীলনই যথেষ্ট, আর প্রয়োজনে প্যানিক মোড পাশে থাকবে।',
            )}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <PrimaryButton onClick={exit}>{tr('Done', 'শেষ')}</PrimaryButton>
            <GhostButton
              onClick={() => {
                setStep(0);
                setDone(false);
              }}
            >
              {tr('Practise again', 'আবার অনুশীলন করুন')}
            </GhostButton>
          </div>
        </>
      ) : (
        <>
          <h3 className="font-semibold text-mist-100">
            {tr(current.titleEn, current.titleBn)}
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-mist-300">
            {tr(current.bodyEn, current.bodyBn)}
          </p>
          <p className="mt-2 text-xs text-mist-600">
            {tr(
              `Step ${step + 1} of ${STEPS.length}`,
              `ধাপ ${step + 1} / ${STEPS.length}`,
            )}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {step < STEPS.length - 1 ? (
              <PrimaryButton onClick={() => setStep(step + 1)}>
                {tr('Next step', 'পরের ধাপ')}
              </PrimaryButton>
            ) : (
              <PrimaryButton onClick={finish}>
                {tr('Finish practice', 'অনুশীলন শেষ করুন')}
              </PrimaryButton>
            )}
            {step > 0 && (
              <GhostButton onClick={() => setStep(step - 1)}>
                {tr('Back', 'পেছনে')}
              </GhostButton>
            )}
            <GhostButton onClick={exit}>
              {tr('Exit practice', 'অনুশীলন থেকে বের হন')}
            </GhostButton>
          </div>
        </>
      )}
    </Card>
  );
}
