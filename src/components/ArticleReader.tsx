/**
 * ArticleReader — in-app reader for learning documents (curated
 * resources, recommended books, latest research articles).
 *
 * The document text comes only from data the app already holds (see
 * data/learning.ts for the honest content limits); the official /
 * original link is a secondary action. AI summary and translation go
 * through lib/learningAi (streamed, fast keyless models first, honest
 * status while it works): when every free model is unreachable or the
 * device is offline, the reader says so plainly and falls back to a
 * labelled extract of the text itself — it never presents an offline
 * extract as an AI result.
 *
 * Colour note: only shades defined for every theme in index.css are
 * used here. `text-mist-200` is NOT one of them — Tailwind's default
 * mist-200 is a pale shade that no theme overrides, which made the
 * contents links and quiz options washed-out light text on light
 * cards. Use mist-100 for primary text, mist-300 for body text.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  estimateSectionTime,
  generateMcqRound,
  generateReviewQuestion,
  highlightSegments,
  readerHasBangla,
  readerPlainText,
  searchReaderDocument,
  type McqQuestion,
  type ReaderDocument,
  type ReaderLang,
} from '../data/learning';
import {
  docProgressPercent,
  dueReviewItems,
  learningProgressPending,
  loadLearningProgress,
  loadLearningProgressAsync,
  markSectionRead,
  recordMcqResult,
  updateReviewDeck,
  saveLearningProgress,
  setLastSection,
  stepFontScale,
  subscribeLearningProgress,
  type LearningProgress,
} from '../lib/learningProgress';
import { runLearningAi, type LearningAiKind } from '../lib/learningAi';
import { useFeatureFlags } from '../context/FeatureFlagsContext';
import { preferredScrollBehavior } from '../lib/scroll';
import { useLanguage } from '../i18n/LanguageContext';
import { toBengaliDigits } from '../i18n/digits';
import {
  Card,
  GhostButton,
  PrimaryButton,
  SafetyNote,
  SectionTitle,
  NewTabHint,
} from './ui';
import { IconCheck, IconClose, IconSpark } from './icons';
import LearningAudio, { type LearningAudioHandle } from './LearningAudio';
import LearningDiagram from './LearningDiagram';

type AiKind = LearningAiKind;

export default function ArticleReader({
  doc,
  onBack,
  footer,
}: {
  doc: ReaderDocument;
  onBack: () => void;
  footer?: ReactNode;
}) {
  const { tr, language, setLanguage } = useLanguage();
  const featureFlags = useFeatureFlags();
  // One language model (Abid 2026-12-27): the article follows the app
  // language. The reader toggle below switches the whole app language,
  // so header and article can never disagree. The old separate
  // psw_summary_lang preference is ignored (registry still clears it).
  const readerLang: ReaderLang = language;
  const setReaderLang = (lang: ReaderLang) => setLanguage(lang);
  const [progress, setProgress] = useState<LearningProgress>(() =>
    loadLearningProgress(),
  );
  // One chapter at a time; reopening resumes the last chapter read.
  const [chapterIndex, setChapterIndex] = useState(() => {
    const last = loadLearningProgress().docs[doc.id]?.lastSectionId;
    const found = doc.sections.findIndex((s) => s.id === last);
    return found >= 0 ? found : 0;
  });
  const [resumed] = useState(() => chapterIndex > 0);
  const [query, setQuery] = useState('');
  const [flashKey, setFlashKey] = useState('');
  const sectionRefs = useRef(new Map<string, HTMLElement>());
  const paragraphRefs = useRef(new Map<string, HTMLElement>());
  const audioRef = useRef<LearningAudioHandle>(null);
  const [audioKey, setAudioKey] = useState<string | null>(null);

  const [aiBusy, setAiBusy] = useState<AiKind | null>(null);
  const [aiStatus, setAiStatus] = useState('');
  const [aiPartial, setAiPartial] = useState('');
  const [lastAiKind, setLastAiKind] = useState<AiKind | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const [aiResult, setAiResult] = useState<{
    title: string;
    /** Honest provenance chip: a real AI reply, or not AI at all. */
    badge: string;
    isAi: boolean;
    text: string;
    note: string;
  } | null>(null);
  const [aiError, setAiError] = useState('');

  const [mcqRound, setMcqRound] = useState(0);
  const [questions, setQuestions] = useState<McqQuestion[] | null>(null);
  const [qIndex, setQIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  /** Chosen option per question this round, for end-of-round review (#480). Component state only — never persisted. */
  const [answers, setAnswers] = useState<number[]>([]);
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);
  /** 'review' = gentle missed-question deck round (#483), not scored into rounds/best. */
  const [mcqMode, setMcqMode] = useState<'quiz' | 'review'>('quiz');
  const recordedRef = useRef(false);

  useEffect(
    () => subscribeLearningProgress(() => setProgress(loadLearningProgress())),
    [],
  );
  // A new document starts clean; its MCQ round continues from past plays.
  useEffect(() => {
    setQuery('');
    aiAbortRef.current?.abort();
    setAiResult(null);
    setAiError('');
    setAiStatus('');
    setAiPartial('');
    setLastAiKind(null);
    setQuestions(null);
    setFinished(false);
    setMcqRound(loadLearningProgress().docs[doc.id]?.mcq.rounds ?? 0);
    const last = loadLearningProgress().docs[doc.id]?.lastSectionId;
    const found = doc.sections.findIndex((s) => s.id === last);
    setChapterIndex(found >= 0 ? found : 0);
  }, [doc.id, doc.sections]);

  const updateProgress = (fn: (p: LearningProgress) => LearningProgress) => {
    // Encrypted at rest (#512): never save over a still-decrypting
    // read (it looks empty) — wait for the real progress, then
    // apply the same update to it.
    if (learningProgressPending()) {
      void loadLearningProgressAsync().then((real) => {
        const next = fn(real);
        saveLearningProgress(next);
        setProgress(next);
      });
      return;
    }
    const next = fn(loadLearningProgress());
    saveLearningProgress(next);
    setProgress(next);
  };

  const docProgress = progress.docs[doc.id];
  const readIds = useMemo(
    () => new Set(docProgress?.readSectionIds ?? []),
    [docProgress],
  );
  const percent = docProgressPercent(
    progress,
    doc.id,
    doc.sections.map((s) => s.id),
  );
  const safeChapterIndex = Math.min(
    Math.max(chapterIndex, 0),
    Math.max(doc.sections.length - 1, 0),
  );
  const currentSection = doc.sections[safeChapterIndex];
  const matches = useMemo(
    () => searchReaderDocument(doc, query).filter((m) => m.lang === readerLang),
    [doc, query, readerLang],
  );
  const banglaMissingSomewhere =
    readerLang === 'bn' &&
    doc.sections.some((s) => s.paragraphsBn.length === 0);

  const goToChapter = (index: number) => {
    const next = Math.min(Math.max(index, 0), doc.sections.length - 1);
    setChapterIndex(next);
    const section = doc.sections[next];
    if (section) {
      updateProgress((p) => setLastSection(p, doc.id, section.id));
      window.setTimeout(
        () =>
          sectionRefs.current
            .get(section.id)
            ?.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'start' }),
        60,
      );
    }
  };

  const jumpTo = (
    sectionId: string,
    paragraphIndex = -1,
    lang: ReaderLang = readerLang,
  ) => {
    const index = doc.sections.findIndex((s) => s.id === sectionId);
    if (index >= 0 && index !== safeChapterIndex) setChapterIndex(index);
    const key = `${sectionId}:${lang}:${paragraphIndex}`;
    window.setTimeout(
      () => {
        const target =
          paragraphIndex >= 0
            ? (paragraphRefs.current.get(key) ??
              sectionRefs.current.get(sectionId))
            : sectionRefs.current.get(sectionId);
        target?.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'start' });
      },
      index !== safeChapterIndex ? 80 : 0,
    );
    setFlashKey(key);
    window.setTimeout(() => setFlashKey(''), 1600);
  };

  /* ------------------------------ AI ------------------------------ */

  const offlineExtract = (section = doc.sections[0]): string => {
    const first = section;
    const body =
      readerLang === 'bn' && first.paragraphsBn.length
        ? first.paragraphsBn
        : first.paragraphsEn;
    return body.slice(0, 2).join('\n\n');
  };

  const runAi = async (kind: AiKind, chapter?: (typeof doc.sections)[number]) => {
    if (aiBusy) return;
    // F25 kill switch: learning AI off -> honest unavailable, article
    // itself and offline reading are unaffected.
    if (!featureFlags.learningAi) {
      setAiError(
        tr(
          'AI help for articles is temporarily unavailable. The article itself still works fully offline.',
          'প্রবন্ধের জন্য AI সাহায্য সাময়িকভাবে পাওয়া যাচ্ছে না। প্রবন্ধটি নিজে অফলাইনেই পুরোপুরি কাজ করবে।',
        ),
      );
      return;
    }
    setAiError('');
    setAiResult(null);
    setAiPartial('');
    setLastAiKind(kind);
    // Translate INTO the language being read (Abid 2026-12-27): a Bangla
    // reader with English sections gets Bangla, not more English.
    const targetLang: ReaderLang = readerLang;
    const sourceLang: ReaderLang = readerLang === 'bn' ? 'en' : 'bn';
    const outputLang: ReaderLang = kind === 'summary' ? readerLang : targetLang;

    const showOffline = (reason: 'unavailable' | 'deadline') => {
      const offlineMessage =
        reason === 'deadline'
          ? tr(
              'The free AI models took too long this time, so nothing was generated. You can try again — a different model may answer faster.',
              'ফ্রি AI মডেলগুলো এবার অনেক সময় নিয়েছে, তাই কিছু তৈরি করা হয়নি। আবার চেষ্টা করতে পারেন — অন্য মডেল হয়তো দ্রুত উত্তর দেবে।',
            )
          : tr(
              'AI is unavailable right now (you may be offline, or the free models have hit their limit). Nothing was generated.',
              'AI এখন পাওয়া যাচ্ছে না (আপনি অফলাইনে থাকতে পারেন, বা ফ্রি মডেলগুলো সীমায় পৌঁছেছে)। কিছু তৈরি করা হয়নি।',
            );
      if (kind === 'summary') {
        setAiResult({
          title: tr('Opening of the text', 'লেখাটির শুরু'),
          badge: tr('Offline extract — not AI', 'অফলাইন অংশ — AI নয়'),
          isAi: false,
          text: offlineExtract(chapter),
          note: `${offlineMessage} ${tr(
            'Showing the opening of the text itself instead.',
            'এর বদলে লেখাটির শুরুর অংশ দেখানো হচ্ছে।',
          )}`,
        });
      } else if (targetLang === 'en' || readerHasBangla(doc)) {
        // Curated text already in the app is the honest offline fallback.
        setAiResult({
          title:
            targetLang === 'bn'
              ? tr('Bangla version in the app', 'অ্যাপে থাকা বাংলা সংস্করণ')
              : tr('English version in the app', 'অ্যাপে থাকা ইংরেজি সংস্করণ'),
          badge:
            targetLang === 'bn'
              ? tr('Curated text — not AI', 'বাছাই করা লেখা — AI নয়')
              : tr('Original text — not AI', 'মূল লেখা — AI নয়'),
          isAi: false,
          text: readerPlainText(doc, targetLang),
          note: `${offlineMessage} ${tr(
            'Showing the text already in the app instead; sections without a Bangla version stay in English.',
            'এর বদলে অ্যাপে থাকা লেখাই দেখানো হচ্ছে; যে অংশের বাংলা নেই সেগুলো ইংরেজিতেই থাকবে।',
          )}`,
        });
      } else {
        setAiError(
          `${offlineMessage} ${tr(
            'Translation needs a connection — please try again when you are online.',
            'অনুবাদের জন্য সংযোগ দরকার — অনলাইনে এলে আবার চেষ্টা করুন।',
          )}`,
        );
      }
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showOffline('unavailable');
      return;
    }

    const controller = new AbortController();
    aiAbortRef.current = controller;
    setAiBusy(kind);
    setAiStatus(
      tr(
        'Asking a free AI model… this can take up to a couple of minutes.',
        'ফ্রি AI মডেলকে জিজ্ঞেস করা হচ্ছে… এতে দুই মিনিট পর্যন্ত লাগতে পারে।',
      ),
    );
    try {
      const result = await runLearningAi({
        kind,
        outputLang,
        sourceText: chapter
          ? `${readerLang === 'bn' ? chapter.titleBn : chapter.titleEn}\n\n${(readerLang === 'bn' && chapter.paragraphsBn.length
              ? chapter.paragraphsBn
              : chapter.paragraphsEn
            ).join('\n\n')}`
          : readerPlainText(doc, kind === 'translate' ? sourceLang : readerLang),
        signal: controller.signal,
        onStatus: (status) => {
          if (status.phase === 'switching') {
            setAiStatus(
              tr(
                `That model did not answer — trying ${status.model.label} instead…`,
                `সেই মডেল উত্তর দেয়নি — এর বদলে ${status.model.label} দিয়ে চেষ্টা করা হচ্ছে…`,
              ),
            );
          } else if (status.phase === 'writing') {
            setAiStatus(
              tr(
                `${status.model.label} is writing…`,
                `${status.model.label} লিখছে…`,
              ),
            );
          } else {
            setAiStatus(
              tr(
                `Asking ${status.model.label}…`,
                `${status.model.label}-কে জিজ্ঞেস করা হচ্ছে…`,
              ),
            );
          }
        },
        onPartial: (text) => setAiPartial(text),
      });
      if (result.stopped === 'cancelled') {
        setAiError(
          tr(
            'Cancelled — nothing was generated.',
            'বাতিল করা হয়েছে — কিছু তৈরি করা হয়নি।',
          ),
        );
        return;
      }
      if (result.usedOffline || !result.text) {
        showOffline(result.stopped === 'deadline' ? 'deadline' : 'unavailable');
        return;
      }
      const truncatedNote = result.truncatedInput
        ? kind === 'summary'
          ? tr(
              ' Only the first part of this long text was summarised.',
              ' এই লম্বা লেখাটির শুধু প্রথম অংশের সংক্ষেপ করা হয়েছে।',
            )
          : tr(
              ' Only the first part of this long text was translated.',
              ' এই লম্বা লেখাটির শুধু প্রথম অংশ অনুবাদ করা হয়েছে।',
            )
        : '';
      setAiResult({
        title:
          kind === 'summary'
            ? chapter
              ? tr('AI summary of this chapter', 'এই অধ্যায়ের AI সংক্ষেপ')
              : tr('AI summary', 'AI সংক্ষেপ')
            : targetLang === 'bn'
              ? tr('AI translation to Bangla', 'বাংলায় AI অনুবাদ')
              : tr('AI translation to English', 'ইংরেজিতে AI অনুবাদ'),
        badge: tr(
          `AI · ${result.model.label}`,
          `AI · ${result.model.label}`,
        ),
        isAi: true,
        text: result.text,
        note:
          tr(
            `Generated by a free AI model (${result.model.label}) from the text above only. It can make mistakes — check it against the original, and do not treat it as medical advice.`,
            `ওপরের লেখা থেকেই ফ্রি AI মডেল (${result.model.label}) তৈরি করেছে। ভুল থাকতে পারে — মূল লেখার সঙ্গে মিলিয়ে দেখুন, আর এটিকে চিকিৎসা পরামর্শ ভাববেন না।`,
          ) + truncatedNote,
      });
    } catch {
      showOffline('unavailable');
    } finally {
      if (aiAbortRef.current === controller) aiAbortRef.current = null;
      setAiBusy(null);
      setAiStatus('');
      setAiPartial('');
    }
  };

  /* ------------------------------ MCQ ------------------------------ */

  const startMcq = (round: number) => {
    const roundQuestions = generateMcqRound(doc, { lang: readerLang, round });
    setMcqMode('quiz');
    setMcqRound(round);
    setQuestions(roundQuestions);
    setQIndex(0);
    setSelected(null);
    setAnswers([]);
    setScore(0);
    setFinished(false);
    recordedRef.current = false;
  };

  const startReview = () => {
    const due = dueReviewItems(loadLearningProgress(), doc.id);
    const reviewQuestions = due
      .map((item) => generateReviewQuestion(doc, item.sourceKey, item.lang))
      .filter((q): q is McqQuestion => q !== null)
      .slice(0, 5);
    if (reviewQuestions.length === 0) return;
    setMcqMode('review');
    setQuestions(reviewQuestions);
    setQIndex(0);
    setSelected(null);
    setAnswers([]);
    setScore(0);
    setFinished(false);
    recordedRef.current = false;
  };

  const answer = (optionIndex: number) => {
    if (!questions || selected !== null) return;
    setSelected(optionIndex);
    setAnswers((prev) => [...prev, optionIndex]);
    if (optionIndex === questions[qIndex].correctIndex) setScore((s) => s + 1);
  };

  const nextQuestion = () => {
    if (!questions) return;
    if (qIndex + 1 < questions.length) {
      setQIndex(qIndex + 1);
      setSelected(null);
      return;
    }
    if (!recordedRef.current) {
      recordedRef.current = true;
      const outcomes = questions.map((q, i) => ({
        sourceKey: q.sourceKey,
        lang: q.lang,
        correct: answers[i] === q.correctIndex,
      }));
      updateProgress((p) => {
        const withDeck = updateReviewDeck(p, doc.id, outcomes);
        // Review rounds retire/reschedule deck items only; they never
        // inflate rounds/best-score stats.
        return mcqMode === 'review'
          ? withDeck
          : recordMcqResult(withDeck, doc.id, score, questions.length);
      });
    }
    setFinished(true);
  };

  const mcqInEnglishNote =
    readerLang === 'bn' && doc.mcqSourceBn.length === 0 && doc.kind !== 'book';

  /* ----------------------------- render ----------------------------- */

  const renderParagraph = (
    sectionId: string,
    paragraph: string,
    index: number,
    lang: ReaderLang,
  ) => {
    const key = `${sectionId}:${lang}:${index}`;
    return (
      <p
        key={key}
        ref={(el) => {
          if (el) paragraphRefs.current.set(key, el);
          else paragraphRefs.current.delete(key);
        }}
        lang={lang === 'bn' ? 'bn' : undefined}
        title={tr('Tap to listen from here', 'এখান থেকে শুনতে ট্যাপ করুন')}
        onClick={() => audioRef.current?.startAt(sectionId, index)}
        className={`scroll-mt-24 max-w-[68ch] cursor-pointer rounded-xl px-2 py-1 -mx-2 text-mist-100 transition-colors ${
          lang === 'bn' ? 'font-bengali' : ''
        } ${flashKey === key || audioKey === key ? 'bg-glow-500/25 ring-1 ring-glow-400/60' : ''}`}
        style={{ fontSize: `${16 * progress.fontScale}px`, lineHeight: 1.8 }}
      >
        {highlightSegments(paragraph, query).map((segment, i) =>
          segment.match ? (
            <mark
              key={i}
              className="rounded bg-glow-500/40 px-0.5 font-semibold text-mist-50 underline decoration-glow-400 decoration-2 underline-offset-2"
            >
              {segment.text}
            </mark>
          ) : (
            <span key={i}>{segment.text}</span>
          ),
        )}
      </p>
    );
  };

  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="mb-5 min-h-11 text-sm font-semibold text-glow-300 underline decoration-glow-300/40 underline-offset-4"
      >
        {tr('← Back', '← ফিরে যান')}
      </button>
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-mist-500">
        {doc.sourceLabel}
      </p>
      <h1 className="mb-2 font-display text-2xl leading-tight text-mist-50 sm:text-[1.85rem]">
        {doc.title}
      </h1>
      {doc.subtitle && (
        <p
          lang={readerLang === 'bn' && doc.subtitleBn ? 'bn' : undefined}
          className={`mb-4 text-[15px] leading-relaxed text-mist-400 ${
            readerLang === 'bn' && doc.subtitleBn ? 'font-bengali' : ''
          }`}
        >
          {readerLang === 'bn' && doc.subtitleBn ? doc.subtitleBn : doc.subtitle}
        </p>
      )}
      <p className="mb-6 max-w-[68ch] text-sm leading-relaxed text-mist-500">
        {doc.kind === 'article'
          ? tr(
              'You are reading the abstract inside the app. The full article lives at the original source.',
              'আপনি অ্যাপের ভেতরে সারাংশটি পড়ছেন। পুরো প্রবন্ধটি মূল উৎসে আছে।',
            )
          : doc.kind === 'book'
            ? tr(
                'About this book, inside the app. The book itself is not hosted here.',
                'এই বই সম্পর্কে, অ্যাপের ভেতরে। বইটি নিজে এখানে রাখা নেই।',
              )
            : tr(
                'Our summary, inside the app. The full material lives at the official source.',
                'আমাদের সংক্ষেপ, অ্যাপের ভেতরে। পুরো উপাদান মূল উৎসে আছে।',
              )}
        {doc.sourceChecked &&
          tr(
            ` Source link last checked ${doc.sourceChecked}.`,
            ` উৎসের লিংক শেষবার যাচাই করা হয়েছে ${doc.sourceChecked}।`,
          )}
      </p>

      {/* Reading progress */}
      <Card className="mb-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 className="font-semibold text-mist-100">
            {tr('Reading progress', 'পড়ার অগ্রগতি')}
          </h2>
          <span className="text-sm font-semibold text-glow-300">
            {tr(
              `Chapter ${safeChapterIndex + 1} of ${doc.sections.length} · ${percent}% read`,
              `অধ্যায় ${safeChapterIndex + 1} / ${doc.sections.length} · ${percent}% পড়া হয়েছে`,
            )}
          </span>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-night-700"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={tr('Reading progress', 'পড়ার অগ্রগতি')}
        >
          <div
            className="h-full rounded-full bg-glow-400"
            style={{ width: `${percent}%` }}
          />
        </div>
        {docProgress && docProgress.mcq.rounds > 0 && (
          <p className="mt-2 text-xs text-mist-500">
            {tr(
              `Quiz best: ${docProgress.mcq.bestScore}/${docProgress.mcq.bestTotal} · played ${docProgress.mcq.rounds} time(s)`,
              `কুইজে সেরা: ${docProgress.mcq.bestScore}/${docProgress.mcq.bestTotal} · ${docProgress.mcq.rounds} বার খেলা হয়েছে`,
            )}
          </p>
        )}
      </Card>

      {/* Controls: search, language, font size */}
      <div className="mb-6 space-y-3">
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-mist-100">
            {tr('Search in this text', 'এই লেখায় খুঁজুন')}
          </span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr('Search a word or chapter…', 'শব্দ বা অধ্যায় খুঁজুন…')}
            enterKeyHint="search"
          />
        </label>
        {query.trim().length >= 2 && (
          <div aria-live="polite">
            <p className="mb-2 text-sm font-medium text-mist-300">
              {matches.length === 0
                ? tr(
                    'No matches in this text.',
                    'এই লেখায় কোনো মিল পাওয়া যায়নি।',
                  )
                : tr(
                    `${matches.length} match(es) — tap one to jump to it.`,
                    `${matches.length}টি মিল — সেখানে যেতে একটিতে ট্যাপ করুন।`,
                  )}
            </p>
            <div className="space-y-2">
              {matches.slice(0, 20).map((match, i) => (
                <button
                  key={`${match.sectionId}-${match.lang}-${match.paragraphIndex}-${i}`}
                  type="button"
                  onClick={() => {
                    if (match.lang !== readerLang) setReaderLang(match.lang);
                    window.setTimeout(
                      () =>
                        jumpTo(
                          match.sectionId,
                          match.paragraphIndex,
                          match.lang,
                        ),
                      match.lang !== readerLang ? 60 : 0,
                    );
                  }}
                  className="block w-full rounded-2xl border border-night-600/60 bg-night-900/40 px-4 py-3 text-left hover:border-glow-400/60 hover:bg-night-850"
                >
                  <span className="block text-xs font-semibold text-glow-300">
                    {readerLang === 'bn'
                      ? match.sectionTitleBn
                      : match.sectionTitleEn}
                  </span>
                  <span
                    className={`mt-1 block text-sm leading-relaxed text-mist-100 ${
                      match.lang === 'bn' ? 'font-bengali' : ''
                    }`}
                  >
                    {highlightSegments(match.snippet, query).map(
                      (segment, j) =>
                        segment.match ? (
                          <mark
                            key={j}
                            className="rounded bg-glow-500/40 px-0.5 font-semibold text-mist-50 underline decoration-glow-400 decoration-2 underline-offset-2"
                          >
                            {segment.text}
                          </mark>
                        ) : (
                          <span key={j}>{segment.text}</span>
                        ),
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label={tr('Language — app and article', 'ভাষা — অ্যাপ ও প্রবন্ধ')}
            className="flex rounded-full border border-night-600/60 p-0.5 text-[13px] font-medium"
          >
            <button
              type="button"
              aria-pressed={readerLang === 'en'}
              onClick={() => setReaderLang('en')}
              className={`min-h-11 rounded-full px-3.5 ${readerLang === 'en' ? 'bg-glow-500/30 font-semibold text-glow-300 ring-1 ring-glow-400/50' : 'text-mist-300 hover:text-mist-100'}`}
            >
              English
            </button>
            <button
              type="button"
              lang="bn"
              aria-pressed={readerLang === 'bn'}
              onClick={() => setReaderLang('bn')}
              className={`font-bengali min-h-11 rounded-full px-3.5 ${readerLang === 'bn' ? 'bg-glow-500/30 font-semibold text-glow-300 ring-1 ring-glow-400/50' : 'text-mist-300 hover:text-mist-100'}`}
            >
              বাংলা
            </button>
          </div>
          <div
            role="group"
            aria-label={tr('Text size', 'লেখার আকার')}
            className="flex items-center rounded-full border border-night-600/60 p-0.5 text-sm font-medium"
          >
            <button
              type="button"
              aria-label={tr('Smaller text', 'লেখা ছোট করুন')}
              onClick={() => updateProgress((p) => stepFontScale(p, -1))}
              className="min-h-11 min-w-11 rounded-full font-semibold text-mist-100 hover:bg-night-850"
            >
              A−
            </button>
            <span className="px-1 text-xs font-medium text-mist-300" aria-live="polite">
              {Math.round(progress.fontScale * 100)}%
            </span>
            <button
              type="button"
              aria-label={tr('Larger text', 'লেখা বড় করুন')}
              onClick={() => updateProgress((p) => stepFontScale(p, 1))}
              className="min-h-11 min-w-11 rounded-full font-semibold text-mist-100 hover:bg-night-850"
            >
              A+
            </button>
          </div>
        </div>
        <p className="text-[13px] leading-relaxed text-mist-500">
          {tr(
            'One language for the whole app and this article — changing it here changes everywhere.',
            'পুরো অ্যাপ আর এই প্রবন্ধের জন্য একটাই ভাষা — এখানে বদলালে সব জায়গায় বদলে যাবে।',
          )}
        </p>
        {banglaMissingSomewhere && (
          <p className="text-[13px] leading-relaxed text-mist-500">
            {tr(
              'Some sections have no Bangla version yet, so they stay in English. You can try AI translation below.',
              'কিছু অংশের বাংলা সংস্করণ এখনও নেই, তাই সেগুলো ইংরেজিতেই আছে। নিচে AI অনুবাদ চেষ্টা করতে পারেন।',
            )}
          </p>
        )}
      </div>

      <LearningAudio
        ref={audioRef}
        doc={doc}
        readerLang={readerLang}
        onCurrentChange={(key) => {
          setAudioKey(key);
          // Keep the visible chapter in step with the audio queue.
          if (key) {
            const sectionId = key.split(':')[0];
            const index = doc.sections.findIndex((s) => s.id === sectionId);
            if (index >= 0 && index !== safeChapterIndex) {
              setChapterIndex(index);
              updateProgress((p) => setLastSection(p, doc.id, sectionId));
            }
          }
        }}
      />

      {/* Chapters */}
      <SectionTitle
        sub={tr(
          'Read one chapter at a time. Tap a chapter to open it — where you stop is remembered.',
          'একবারে একটি অধ্যায় পড়ুন। খুলতে অধ্যায়ে ট্যাপ করুন — যেখানে থামবেন তা মনে থাকবে।',
        )}
      >
        {tr('Chapters', 'অধ্যায়সমূহ')}
      </SectionTitle>
      {resumed && (
        <p className="mb-3 text-sm font-medium text-mist-300" aria-live="polite">
          {tr(
            `Welcome back — reopened at chapter ${safeChapterIndex + 1}.`,
            `আবার স্বাগতম — অধ্যায় ${toBengaliDigits(safeChapterIndex + 1)} থেকে খোলা হয়েছে।`,
          )}
        </p>
      )}
      <Card className="mb-8">
        <ol className="space-y-1">
          {doc.sections.map((section, i) => (
            <li
              key={section.id}
              className="border-b border-night-700/50 last:border-b-0"
            >
              <button
                type="button"
                aria-current={i === safeChapterIndex ? 'true' : undefined}
                onClick={() => goToChapter(i)}
                className="flex min-h-12 w-full flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl px-2 py-2 text-left text-[15px] font-medium text-mist-100 underline decoration-glow-400/0 decoration-2 underline-offset-4 hover:bg-night-850 hover:text-glow-300 hover:decoration-glow-400/60"
              >
                <span className="min-w-6 shrink-0 font-semibold text-glow-300">{readerLang === 'bn' ? toBengaliDigits(i + 1) : i + 1}.</span>
                <span className="sr-only">
                  {tr(`Chapter ${i + 1}: `, `অধ্যায় ${toBengaliDigits(i + 1)}: `)}
                </span>
                <span
                  className={`min-w-0 flex-1 basis-[9rem] break-words ${readerLang === 'bn' ? 'font-bengali' : ''}`}
                >
                  {readerLang === 'bn' ? section.titleBn : section.titleEn}
                </span>
                {(() => {
                  const est = estimateSectionTime(section, readerLang);
                  return est.words > 0 ? (
                    <span className="shrink-0 text-xs font-normal text-mist-400">
                      {tr(
                        `about ${est.readMinutes} min read · ${est.listenMinutes} min listen`,
                        `প্রায় ${est.readMinutes} মিনিট পড়া · ${est.listenMinutes} মিনিট শোনা`,
                      )}
                    </span>
                  ) : null;
                })()}
                {(i === safeChapterIndex || readIds.has(section.id)) && (
                  <span className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
                    {i === safeChapterIndex && (
                      <span className="rounded-full bg-glow-500/20 px-2.5 py-0.5 text-xs font-semibold text-glow-300 ring-1 ring-glow-400/50">
                        {tr('Now reading', 'এখন পড়ছেন')}
                      </span>
                    )}
                    {readIds.has(section.id) && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-glow-300">
                        <IconCheck className="h-4 w-4" />
                        {tr('Read', 'পড়া হয়েছে')}
                      </span>
                    )}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ol>
      </Card>

      {/* Current chapter */}
      {currentSection && [currentSection].map((section) => {
        const useBn = readerLang === 'bn' && section.paragraphsBn.length > 0;
        const paragraphs = useBn ? section.paragraphsBn : section.paragraphsEn;
        const isRead = readIds.has(section.id);
        return (
          <section
            key={section.id}
            ref={(el) => {
              if (el) sectionRefs.current.set(section.id, el);
              else sectionRefs.current.delete(section.id);
            }}
            className="mb-8 scroll-mt-24"
            aria-label={readerLang === 'bn' ? section.titleBn : section.titleEn}
          >
            <p className="border-t-2 border-glow-400/30 pt-5 text-xs font-semibold uppercase tracking-[0.16em] text-glow-300">
              {tr(
                `Chapter ${safeChapterIndex + 1} of ${doc.sections.length}`,
                `অধ্যায় ${toBengaliDigits(safeChapterIndex + 1)} / ${toBengaliDigits(doc.sections.length)}`,
              )}
            </p>
            <h2
              className={`mb-3 mt-1 font-display text-xl font-semibold leading-snug text-mist-50 ${
                readerLang === 'bn' ? 'font-bengali' : ''
              }`}
            >
              {readerLang === 'bn' ? section.titleBn : section.titleEn}
            </h2>
            <LearningDiagram docId={doc.id} section={section} lang={readerLang} />
            <div className="space-y-3">
              {paragraphs.map((paragraph, i) =>
                renderParagraph(section.id, paragraph, i, useBn ? 'bn' : 'en'),
              )}
            </div>
            <div className="mt-4 rounded-2xl border border-glow-400/40 bg-glow-500/10 px-4 py-3">
              <p className="mb-2 text-sm font-medium leading-relaxed text-mist-100">
                {tr(
                  'Did not understand this chapter? Get a short AI summary of just this chapter.',
                  'এই অধ্যায়টি বুঝতে পারেননি? শুধু এই অধ্যায়ের ছোট AI সংক্ষেপ নিন।',
                )}
              </p>
              <GhostButton
                disabled={aiBusy !== null}
                onClick={() => void runAi('summary', section)}
              >
                <span className="inline-flex items-center justify-center gap-2">
                  <IconSpark className="h-4 w-4" />
                  {aiBusy === 'summary'
                    ? tr('Summarising…', 'সংক্ষেপ করা হচ্ছে…')
                    : tr(
                        'AI summary of this chapter',
                        'এই অধ্যায়ের AI সংক্ষেপ',
                      )}
                </span>
              </GhostButton>
            </div>
            {(() => {
              const chapterPlaying = audioKey?.startsWith(`${section.id}:`);
              return (
                <>
                  <button
                    type="button"
                    aria-pressed={Boolean(chapterPlaying)}
                    onClick={() =>
                      chapterPlaying
                        ? audioRef.current?.stop()
                        : audioRef.current?.startAt(section.id, -1)
                    }
                    className={`mt-3 mr-2 inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium ${
                      chapterPlaying
                        ? 'border-glow-400/60 bg-glow-500/20 text-glow-300'
                        : 'border-night-600/70 text-mist-100 hover:border-glow-400/60 hover:bg-night-850'
                    }`}
                  >
                    {chapterPlaying
                      ? `■ ${tr('Stop listening', 'শোনা বন্ধ করুন')}`
                      : `▶ ${tr('Listen to this chapter', 'এই অধ্যায়টি শুনুন')}`}
                  </button>
                  {chapterPlaying && (
                    <span role="status" className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-glow-300">
                      {tr('Playing this chapter…', 'এই অধ্যায়টি চলছে…')}
                    </span>
                  )}
                </>
              );
            })()}
            <button
              type="button"
              aria-pressed={isRead}
              onClick={() =>
                updateProgress((p) =>
                  markSectionRead(p, doc.id, section.id, !isRead),
                )
              }
              className={`mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium ${
                isRead
                  ? 'border-glow-400/60 bg-glow-500/20 text-glow-300'
                  : 'border-night-600/70 text-mist-100 hover:border-glow-400/60 hover:bg-night-850'
              }`}
            >
              {isRead && <IconCheck className="h-4 w-4" />}
              {isRead
                ? tr('Read — tap to undo', 'পড়া হয়েছে — ফেরাতে ট্যাপ করুন')
                : tr('Mark chapter as read', 'অধ্যায়টি পড়া হয়েছে বলে চিহ্নিত করুন')}
            </button>
            <nav
              aria-label={tr('Chapter navigation', 'অধ্যায় নেভিগেশন')}
              className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
            >
              <span
                className="order-first text-center text-sm font-semibold text-mist-300 sm:order-none sm:shrink-0 sm:whitespace-nowrap"
                aria-live="polite"
              >
                {safeChapterIndex + 1} / {doc.sections.length}
              </span>
              <div className="grid grid-cols-2 items-stretch gap-2 sm:contents">
                <GhostButton
                  disabled={safeChapterIndex === 0}
                  onClick={() => goToChapter(safeChapterIndex - 1)}
                  className="flex min-h-12 items-center justify-center px-3 py-2 text-center text-[13px] leading-snug sm:order-first sm:w-auto sm:px-4 sm:text-sm"
                >
                  {tr('← Previous chapter', '← আগের অধ্যায়')}
                </GhostButton>
                <PrimaryButton
                  disabled={safeChapterIndex >= doc.sections.length - 1}
                  onClick={() => goToChapter(safeChapterIndex + 1)}
                  className="flex min-h-12 items-center justify-center px-3 py-2 text-center text-[13px] leading-snug sm:order-last sm:w-auto sm:px-5 sm:text-sm"
                >
                  {tr('Next chapter →', 'পরের অধ্যায় →')}
                </PrimaryButton>
              </div>
            </nav>
          </section>
        );
      })}

      {doc.sourceUrl && (
        <p className="mb-8 text-sm">
          <a
            href={doc.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center font-semibold text-glow-300 underline decoration-glow-300/50 decoration-2 underline-offset-4 hover:decoration-glow-300"
          >
            {doc.kind === 'article'
              ? tr('Read the original article ↗', 'মূল প্রবন্ধটি পড়ুন ↗')
              : tr('Open the official source ↗', 'মূল উৎসটি খুলুন ↗')}
           <NewTabHint /></a>
        </p>
      )}

      {/* AI summary / translate */}
      <SectionTitle
        sub={tr(
          'Free AI models (no key needed) summarise or translate the text above — only that text is sent to the free provider. If a model does not answer, the next one is tried; if none answer, you get a clearly labelled extract instead, never a fake AI reply.',
          'ফ্রি AI মডেল (কোনো কী লাগে না) ওপরের লেখাটির সংক্ষেপ বা অনুবাদ করে — শুধু সেই লেখাটিই ফ্রি সেবাদাতার কাছে পাঠানো হয়। কোনো মডেল উত্তর না দিলে পরেরটি চেষ্টা করা হয়; কেউই উত্তর না দিলে স্পষ্টভাবে চিহ্নিত অংশ পাবেন, কখনোই ভুয়া AI উত্তর নয়।',
        )}
      >
        {tr('AI help', 'AI সাহায্য')}
      </SectionTitle>
      <Card className="mb-8">
        <div className="flex flex-col gap-2 sm:flex-row">
          <PrimaryButton
            disabled={aiBusy !== null}
            onClick={() => void runAi('summary')}
          >
            <span className="inline-flex items-center justify-center gap-2">
              <IconSpark className="h-4 w-4" />
              {aiBusy === 'summary'
                ? tr('Summarising…', 'সংক্ষেপ করা হচ্ছে…')
                : tr('AI summary of this text', 'এই লেখার AI সংক্ষেপ')}
            </span>
          </PrimaryButton>
          <GhostButton
            disabled={aiBusy !== null}
            onClick={() => void runAi('translate')}
          >
            {aiBusy === 'translate'
              ? tr('Translating…', 'অনুবাদ করা হচ্ছে…')
              : readerLang === 'bn'
                ? tr('AI translate to Bangla', 'AI দিয়ে বাংলায় অনুবাদ')
                : tr('AI translate to English', 'AI দিয়ে ইংরেজিতে অনুবাদ')}
          </GhostButton>
        </div>
        {aiBusy && (
          <div aria-live="polite" className="mt-4">
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-glow-400"
              />
              <p className="text-sm font-medium leading-relaxed text-mist-100">
                {aiStatus}
              </p>
              <button
                type="button"
                onClick={() => aiAbortRef.current?.abort()}
                className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-night-600/70 px-3 text-sm font-medium text-mist-100 hover:bg-night-850"
              >
                <IconClose className="h-4 w-4" />
                {tr('Cancel', 'বাতিল')}
              </button>
            </div>
            {aiPartial && (
              <p className="mt-3 whitespace-pre-line rounded-2xl border border-glow-400/40 bg-glow-500/10 px-4 py-3 text-[15px] leading-relaxed text-mist-100">
                {aiPartial}
              </p>
            )}
          </div>
        )}
        {aiError && (
          <div
            role="alert"
            className="mt-4 rounded-2xl border border-rosesoft-300/50 bg-rosesoft-300/10 px-4 py-3"
          >
            <p className="text-sm font-medium leading-relaxed text-mist-100">
              {aiError}
            </p>
            {lastAiKind && !aiBusy && (
              <button
                type="button"
                onClick={() => void runAi(lastAiKind)}
                className="mt-2 inline-flex min-h-11 items-center font-semibold text-glow-300 underline decoration-glow-300/50 decoration-2 underline-offset-4"
              >
                {tr('Try again', 'আবার চেষ্টা করুন')}
              </button>
            )}
          </div>
        )}
        {aiResult && (
          <div
            className={`mt-5 rounded-2xl border-l-4 px-4 py-3 ${
              aiResult.isAi
                ? 'border-glow-400 bg-glow-500/10'
                : 'border-night-600 bg-night-900/50'
            }`}
            aria-live="polite"
          >
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h3 className="font-semibold text-mist-50">{aiResult.title}</h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  aiResult.isAi
                    ? 'bg-glow-500/25 text-glow-300 ring-1 ring-glow-400/50'
                    : 'bg-night-700/60 text-mist-300 ring-1 ring-night-600/60'
                }`}
              >
                {aiResult.badge}
              </span>
            </div>
            <div className="space-y-3">
              {aiResult.text.split(/\n{2,}/).map((paragraph, i) => (
                <p
                  key={i}
                  className="whitespace-pre-line text-[15px] leading-relaxed text-mist-100"
                >
                  {paragraph}
                </p>
              ))}
            </div>
            <p className="mt-3 text-[13px] leading-relaxed text-mist-500">
              {aiResult.note}
            </p>
            {!aiResult.isAi && lastAiKind && !aiBusy && (
              <button
                type="button"
                onClick={() => void runAi(lastAiKind)}
                className="mt-1 inline-flex min-h-11 items-center font-semibold text-glow-300 underline decoration-glow-300/50 decoration-2 underline-offset-4"
              >
                {tr('Try AI again', 'আবার AI চেষ্টা করুন')}
              </button>
            )}
          </div>
        )}
      </Card>

      {/* MCQ */}
      <SectionTitle
        sub={tr(
          'A few questions made only from the text above — nothing new is invented.',
          'ওপরের লেখা থেকেই তৈরি কয়েকটি প্রশ্ন — নতুন কিছু বানানো হয়নি।',
        )}
      >
        {tr('Quick quiz', 'ছোট কুইজ')}
      </SectionTitle>
      <Card className="mb-8">
        {!questions && (
          <>
            {docProgress && docProgress.mcq.rounds > 0 && (
              <p className="mb-3 text-sm font-medium text-mist-300">
                {tr(
                  `Last score ${docProgress.mcq.lastScore}/${docProgress.mcq.lastTotal} · best ${docProgress.mcq.bestScore}/${docProgress.mcq.bestTotal}`,
                  `শেষ স্কোর ${docProgress.mcq.lastScore}/${docProgress.mcq.lastTotal} · সেরা ${docProgress.mcq.bestScore}/${docProgress.mcq.bestTotal}`,
                )}
              </p>
            )}
            {dueReviewItems(progress, doc.id).length > 0 && (
              <div className="mb-3">
                <p className="mb-2 text-sm leading-relaxed text-mist-300">
                  {tr(
                    'Some questions from before are ready for a gentle second look — no score, no hurry.',
                    'আগের কিছু প্রশ্ন আবার শান্তভাবে দেখার জন্য তৈরি — কোনো স্কোর নেই, তাড়া নেই।',
                  )}
                </p>
                <GhostButton onClick={startReview}>
                  {tr(
                    `Review ${dueReviewItems(progress, doc.id).length} question(s) you missed`,
                    `ভুল হওয়া ${dueReviewItems(progress, doc.id).length}টি প্রশ্ন আবার দেখুন`,
                  )}
                </GhostButton>
              </div>
            )}
            <PrimaryButton onClick={() => startMcq(mcqRound)}>
              {tr('Start quiz', 'কুইজ শুরু করুন')}
            </PrimaryButton>
          </>
        )}
        {questions && questions.length === 0 && (
          <p className="text-sm leading-relaxed text-mist-300">
            {tr(
              'There is not enough text here to make fair questions yet.',
              'ন্যায্য প্রশ্ন বানানোর মতো যথেষ্ট লেখা এখানে এখনও নেই।',
            )}
          </p>
        )}
        {questions && questions.length > 0 && !finished && (
          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="text-[13px] font-semibold text-mist-300">
                {tr(
                  `Question ${qIndex + 1} of ${questions.length}`,
                  `প্রশ্ন ${toBengaliDigits(qIndex + 1)} / ${toBengaliDigits(questions.length)}`,
                )}
              </p>
              <p className="text-[13px] font-semibold text-glow-300">
                {tr(`Score ${score}`, `স্কোর ${score}`)}
              </p>
            </div>
            <div
              className="mb-4 h-2 overflow-hidden rounded-full bg-night-700"
              role="progressbar"
              aria-valuenow={qIndex + 1}
              aria-valuemin={1}
              aria-valuemax={questions.length}
              aria-label={tr('Quiz progress', 'কুইজের অগ্রগতি')}
            >
              <div
                className="h-full rounded-full bg-glow-400"
                style={{
                  width: `${((qIndex + 1) / questions.length) * 100}%`,
                }}
              />
            </div>
            {mcqInEnglishNote && (
              <p className="mb-2 text-[13px] text-mist-500">
                {tr(
                  'The options are lines from the original English text.',
                  'বিকল্পগুলো মূল ইংরেজি লেখা থেকে নেওয়া বাক্য।',
                )}
              </p>
            )}
            <p className="mb-4 text-[17px] font-semibold leading-relaxed text-mist-50">
              {questions[qIndex].question}
            </p>
            <div className="space-y-2.5">
              {questions[qIndex].options.map((option, i) => {
                const isCorrect = i === questions[qIndex].correctIndex;
                const isSelected = selected === i;
                const answered = selected !== null;
                return (
                  <button
                    key={i}
                    type="button"
                    disabled={answered}
                    aria-pressed={isSelected}
                    onClick={() => answer(i)}
                    className={`flex min-h-12 w-full items-start gap-3 rounded-2xl border-2 px-4 py-3 text-left text-[15px] leading-relaxed ${
                      !answered
                        ? 'border-night-600/70 font-medium text-mist-100 hover:border-glow-400/70 hover:bg-night-850'
                        : isCorrect
                          ? 'border-glow-400 bg-glow-500/20 font-semibold text-mist-50'
                          : isSelected
                            ? 'border-rosesoft-300 bg-rosesoft-300/15 font-medium text-mist-50'
                            : 'border-night-700/60 text-mist-500'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 inline-grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${
                        answered && isCorrect
                          ? 'bg-glow-400 text-on-accent'
                          : answered && isSelected
                            ? 'bg-rosesoft-300 text-on-accent'
                            : 'bg-night-700/70 text-mist-100'
                      }`}
                    >
                      {answered && isCorrect
                        ? '✓'
                        : answered && isSelected
                          ? '✗'
                          : 'ABCD'[i]}
                    </span>
                    <span className="flex-1">
                      {option}
                      {answered && isCorrect && (
                        <span className="mt-1 block text-[13px] font-semibold text-glow-300">
                          {isSelected
                            ? tr('✓ Your answer — correct', '✓ আপনার উত্তর — ঠিক')
                            : tr('✓ Correct answer', '✓ সঠিক উত্তর')}
                        </span>
                      )}
                      {answered && isSelected && !isCorrect && (
                        <span className="mt-1 block text-[13px] font-semibold text-rosesoft-300">
                          {tr('✗ Your answer', '✗ আপনার উত্তর')}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            {selected !== null && (
              <div
                aria-live="polite"
                className={`mt-4 rounded-2xl border-l-4 px-4 py-3 ${
                  selected === questions[qIndex].correctIndex
                    ? 'border-glow-400 bg-glow-500/10'
                    : 'border-rosesoft-300 bg-rosesoft-300/10'
                }`}
              >
                <p className="text-[15px] font-semibold text-mist-50">
                  {selected === questions[qIndex].correctIndex
                    ? tr('✓ Correct. Well done.', '✓ ঠিক হয়েছে। খুব ভালো।')
                    : tr(
                        '✗ Not quite — the ✓ line above is the one from the text.',
                        '✗ ঠিক হয়নি — ওপরের ✓ চিহ্নিত বাক্যটিই লেখা থেকে নেওয়া।',
                      )}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-mist-300">
                  <span className="font-semibold text-mist-100">
                    {tr('From the text: ', 'লেখা থেকে: ')}
                  </span>
                  {questions[qIndex].explanation}
                </p>
                <div className="mt-4">
                  <PrimaryButton onClick={nextQuestion}>
                    {qIndex + 1 < questions.length
                      ? tr('Next question →', 'পরের প্রশ্ন →')
                      : tr('See score', 'স্কোর দেখুন')}
                  </PrimaryButton>
                </div>
              </div>
            )}
          </div>
        )}
        {questions && finished && (
          <div aria-live="polite">
            <p className="mb-1 font-display text-xl text-mist-50">
              {mcqMode === 'review'
                ? tr(
                    'Review done — nicely revisited.',
                    'আবার দেখা শেষ — সুন্দর করে ফিরে দেখলেন।',
                  )
                : tr(
                    `You scored ${score} of ${questions.length}`,
                    `আপনার স্কোর ${score} / ${questions.length}`,
                  )}
            </p>
            {mcqMode === 'quiz' && score < questions.length && (
              <p className="mb-2 text-sm leading-relaxed text-mist-300">
                {tr(
                  'Questions that were not yet right will quietly come back tomorrow for a gentle review. Nothing to chase today.',
                  'যে প্রশ্নগুলো এখনও ঠিক হয়নি, সেগুলো আগামীকাল শান্তভাবে আবার দেখার জন্য ফিরে আসবে। আজ তাড়া করার কিছু নেই।',
                )}
              </p>
            )}
            <p className="mb-4 text-[15px] leading-relaxed text-mist-300">
              {score === questions.length
                ? tr(
                    'Every answer came straight from the text — nicely read.',
                    'সব উত্তরই সরাসরি লেখা থেকে — সুন্দর পড়া হয়েছে।',
                  )
                : tr(
                    'Re-read the sections above and try another round whenever you like.',
                    'ওপরের অংশগুলো আবার পড়ে ইচ্ছে হলেই আরেক রাউন্ড চেষ্টা করুন।',
                  )}
            </p>
            <h3 className="mb-2 mt-4 text-[15px] font-semibold text-mist-50">
              {tr('Review your answers', 'আপনার উত্তরগুলো দেখুন')}
            </h3>
            <ol className="mb-4 space-y-3">
              {questions.map((q, i) => {
                const chosen = answers[i];
                const correct = chosen === q.correctIndex;
                return (
                  <li
                    key={q.id}
                    className="rounded-2xl border border-night-700/60 bg-night-900/40 p-3.5"
                  >
                    <p className="text-[15px] font-medium text-mist-50">
                      {tr(`Question ${i + 1}: `, `প্রশ্ন ${toBengaliDigits(i + 1)}: `)}
                      {q.question}
                    </p>
                    <p className="mt-1.5 text-sm leading-relaxed text-mist-300">
                      <span className="font-semibold text-mist-100">
                        {correct
                          ? tr('✓ Correct — your answer: ', '✓ ঠিক — আপনার উত্তর: ')
                          : tr('✗ Missed — your answer: ', '✗ ভুল — আপনার উত্তর: ')}
                      </span>
                      {chosen !== undefined ? q.options[chosen] : '—'}
                    </p>
                    {!correct && (
                      <p className="mt-1 text-sm leading-relaxed text-mist-300">
                        <span className="font-semibold text-mist-100">
                          {tr('Correct answer: ', 'সঠিক উত্তর: ')}
                        </span>
                        {q.options[q.correctIndex]}
                      </p>
                    )}
                    <p className="mt-1 text-sm leading-relaxed text-mist-300">
                      <span className="font-semibold text-mist-100">
                        {tr('From the text: ', 'লেখা থেকে: ')}
                      </span>
                      {q.explanation}
                    </p>
                  </li>
                );
              })}
            </ol>
            <div className="flex flex-col gap-2 sm:flex-row">
              {mcqMode === 'quiz' && (
                <PrimaryButton onClick={() => startMcq(mcqRound + 1)}>
                  {tr('Play another round', 'আরেক রাউন্ড খেলুন')}
                </PrimaryButton>
              )}
              <GhostButton
                onClick={() => {
                  setQuestions(null);
                  setMcqRound((r) => r + 1);
                }}
              >
                {tr('Done', 'শেষ')}
              </GhostButton>
            </div>
          </div>
        )}
      </Card>

      {footer}
      <SafetyNote />
    </div>
  );
}
