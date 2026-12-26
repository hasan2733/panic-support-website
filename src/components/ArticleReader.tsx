/**
 * ArticleReader — in-app reader for learning documents (curated
 * resources, recommended books, latest research articles).
 *
 * The document text comes only from data the app already holds (see
 * data/learning.ts for the honest content limits); the official /
 * original link is a secondary action. AI summary and translation go
 * through the existing keyless auto-route (chatProvider +
 * keylessAutoRoute, import-only): when every free model is unreachable
 * or the device is offline, the reader says so plainly and falls back
 * to a labelled extract of the text itself — it never presents an
 * offline extract as an AI result.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  generateMcqRound,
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
  loadLearningProgress,
  markSectionRead,
  recordMcqResult,
  saveLearningProgress,
  stepFontScale,
  subscribeLearningProgress,
  type LearningProgress,
} from '../lib/learningProgress';
import { getKeylessModelId, resolveKeylessModel } from '../lib/chatProvider';
import {
  KEYLESS_ATTEMPT_TIMEOUT_MS,
  buildKeylessFallbackChain,
  runKeylessAutoRoute,
} from '../lib/keylessAutoRoute';
import { buildKeylessChatRequest } from '../lib/chatRequest';
import { useLanguage } from '../i18n/LanguageContext';
import {
  Card,
  GhostButton,
  PrimaryButton,
  SafetyNote,
  SectionTitle,
} from './ui';
import { IconCheck } from './icons';

const AI_INPUT_CHAR_CAP = 6000;

type AiKind = 'summary' | 'translate';

export default function ArticleReader({
  doc,
  onBack,
  footer,
}: {
  doc: ReaderDocument;
  onBack: () => void;
  footer?: ReactNode;
}) {
  const { tr, language } = useLanguage();
  // Remembered reading language (historical key from the library summary
  // toggle); falls back to the app language.
  const [readerLang, setReaderLangState] = useState<ReaderLang>(() => {
    try {
      const saved = localStorage.getItem('psw_summary_lang');
      if (saved === 'bn' || saved === 'en') return saved;
    } catch {
      /* storage unavailable */
    }
    return language;
  });
  const setReaderLang = (lang: ReaderLang) => {
    setReaderLangState(lang);
    try {
      localStorage.setItem('psw_summary_lang', lang);
    } catch {
      /* storage unavailable */
    }
  };
  const [progress, setProgress] = useState<LearningProgress>(() =>
    loadLearningProgress(),
  );
  const [query, setQuery] = useState('');
  const [flashKey, setFlashKey] = useState('');
  const sectionRefs = useRef(new Map<string, HTMLElement>());
  const paragraphRefs = useRef(new Map<string, HTMLElement>());

  const [aiBusy, setAiBusy] = useState<AiKind | null>(null);
  const [aiResult, setAiResult] = useState<{
    title: string;
    text: string;
    note: string;
  } | null>(null);
  const [aiError, setAiError] = useState('');

  const [mcqRound, setMcqRound] = useState(0);
  const [questions, setQuestions] = useState<McqQuestion[] | null>(null);
  const [qIndex, setQIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);
  const recordedRef = useRef(false);

  useEffect(
    () => subscribeLearningProgress(() => setProgress(loadLearningProgress())),
    [],
  );
  // A new document starts clean; its MCQ round continues from past plays.
  useEffect(() => {
    setQuery('');
    setAiResult(null);
    setAiError('');
    setQuestions(null);
    setFinished(false);
    setMcqRound(loadLearningProgress().docs[doc.id]?.mcq.rounds ?? 0);
  }, [doc.id]);

  const updateProgress = (fn: (p: LearningProgress) => LearningProgress) => {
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
  const matches = useMemo(() => searchReaderDocument(doc, query), [doc, query]);
  const banglaMissingSomewhere =
    readerLang === 'bn' &&
    doc.sections.some((s) => s.paragraphsBn.length === 0);

  const jumpTo = (
    sectionId: string,
    paragraphIndex = -1,
    lang: ReaderLang = readerLang,
  ) => {
    const key = `${sectionId}:${lang}:${paragraphIndex}`;
    const target =
      paragraphIndex >= 0
        ? (paragraphRefs.current.get(key) ?? sectionRefs.current.get(sectionId))
        : sectionRefs.current.get(sectionId);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setFlashKey(key);
    window.setTimeout(() => setFlashKey(''), 1600);
  };

  /* ------------------------------ AI ------------------------------ */

  const offlineExtract = (): string => {
    const first = doc.sections[0];
    const body =
      readerLang === 'bn' && first.paragraphsBn.length
        ? first.paragraphsBn
        : first.paragraphsEn;
    return body.slice(0, 2).join('\n\n');
  };

  const runAi = async (kind: AiKind) => {
    if (aiBusy) return;
    setAiError('');
    setAiResult(null);
    const targetLang: ReaderLang = readerLang === 'bn' ? 'en' : 'bn';

    const offlineMessage = tr(
      'AI is unavailable right now (you may be offline, or the free models are busy). Nothing was generated.',
      'AI এখন পাওয়া যাচ্ছে না (আপনি অফলাইনে থাকতে পারেন, বা ফ্রি মডেলগুলো ব্যস্ত)। কিছু তৈরি করা হয়নি।',
    );
    const showOffline = () => {
      if (kind === 'summary') {
        setAiResult({
          title: tr('Offline extract (not AI)', 'অফলাইন অংশ (AI নয়)'),
          text: offlineExtract(),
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
              ? tr(
                  'Bangla version (curated, not AI)',
                  'বাংলা সংস্করণ (বাছাই করা, AI নয়)',
                )
              : tr(
                  'English version (original, not AI)',
                  'ইংরেজি সংস্করণ (মূল, AI নয়)',
                ),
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
      showOffline();
      return;
    }

    const sourceText = readerPlainText(doc, readerLang).slice(
      0,
      AI_INPUT_CHAR_CAP,
    );
    const system =
      kind === 'summary'
        ? `You summarise a learning text for a person learning about panic and anxiety. Use ONLY the text provided: do not add facts, diagnosis, treatment advice, or anything not in the text. Write a short plain-language summary in ${readerLang === 'bn' ? 'Bangla (Bengali script)' : 'English'} in at most 5 short sentences. Output only the summary.`
        : `You translate a learning text faithfully into ${targetLang === 'bn' ? 'Bangla (Bengali script)' : 'English'}. Use ONLY the text provided: do not add facts, advice, or commentary. Keep it plain and readable. Output only the translation.`;

    setAiBusy(kind);
    try {
      const chosen = resolveKeylessModel(getKeylessModelId());
      const result = await runKeylessAutoRoute({
        chain: buildKeylessFallbackChain(chosen),
        offlineModel: resolveKeylessModel('local:cbt-coach'),
        attempt: async (model) => {
          const request = buildKeylessChatRequest(
            model,
            [
              { role: 'system', content: system },
              { role: 'user', content: sourceText },
            ],
            600,
          );
          const controller = new AbortController();
          const timeout = window.setTimeout(
            () => controller.abort(),
            KEYLESS_ATTEMPT_TIMEOUT_MS,
          );
          try {
            const res = await fetch(request.url, {
              ...request.init,
              signal: controller.signal,
            });
            if (!res.ok)
              throw new Error(`${model.label} unavailable (${res.status})`);
            const data = (await res.json().catch(() => null)) as {
              choices?: { message?: { content?: unknown } }[];
            } | null;
            const content = data?.choices?.[0]?.message?.content;
            return typeof content === 'string'
              ? content.trim().slice(0, 8000)
              : '';
          } catch (error) {
            // A timeout must route to the next model, not stop the route:
            // runKeylessAutoRoute treats AbortError as a deliberate stop.
            if (
              typeof error === 'object' &&
              error !== null &&
              (error as { name?: unknown }).name === 'AbortError'
            ) {
              throw Object.assign(new Error(`${model.label} took too long to reply.`), { cause: error });
            }
            throw error;
          } finally {
            window.clearTimeout(timeout);
          }
        },
        // Never fake an AI answer offline: empty reply + usedOffline is
        // handled below with an honest message / labelled extract.
        offlineReply: () => '',
      });
      if (result.usedOffline || !result.reply) {
        showOffline();
        return;
      }
      setAiResult({
        title:
          kind === 'summary'
            ? tr('AI summary', 'AI সংক্ষেপ')
            : targetLang === 'bn'
              ? tr('AI translation to Bangla', 'বাংলায় AI অনুবাদ')
              : tr('AI translation to English', 'ইংরেজিতে AI অনুবাদ'),
        text: result.reply,
        note: tr(
          `Generated by a free AI model (${result.model.label}) from the text above only. It can make mistakes — check it against the original, and do not treat it as medical advice.`,
          `ওপরের লেখা থেকেই ফ্রি AI মডেল (${result.model.label}) তৈরি করেছে। ভুল থাকতে পারে — মূল লেখার সঙ্গে মিলিয়ে দেখুন, আর এটিকে চিকিৎসা পরামর্শ ভাববেন না।`,
        ),
      });
    } catch {
      showOffline();
    } finally {
      setAiBusy(null);
    }
  };

  /* ------------------------------ MCQ ------------------------------ */

  const startMcq = (round: number) => {
    const roundQuestions = generateMcqRound(doc, { lang: readerLang, round });
    setMcqRound(round);
    setQuestions(roundQuestions);
    setQIndex(0);
    setSelected(null);
    setScore(0);
    setFinished(false);
    recordedRef.current = false;
  };

  const answer = (optionIndex: number) => {
    if (!questions || selected !== null) return;
    setSelected(optionIndex);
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
      updateProgress((p) =>
        recordMcqResult(p, doc.id, score, questions.length),
      );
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
        className={`scroll-mt-24 rounded-xl px-2 py-1 -mx-2 text-mist-300 transition-colors ${
          lang === 'bn' ? 'font-bengali' : ''
        } ${flashKey === key ? 'bg-glow-500/15' : ''}`}
        style={{ fontSize: `${15 * progress.fontScale}px`, lineHeight: 1.75 }}
      >
        {highlightSegments(paragraph, query).map((segment, i) =>
          segment.match ? (
            <mark
              key={i}
              className="rounded bg-glow-400/40 px-0.5 text-mist-50"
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
        className="mb-5 min-h-11 text-sm text-glow-300"
      >
        {tr('← Back', '← ফিরে যান')}
      </button>
      <p className="mb-2 text-[11px] uppercase tracking-[0.16em] text-mist-600">
        {doc.sourceLabel}
      </p>
      <h1 className="mb-2 font-display text-2xl leading-tight text-mist-50 sm:text-[1.85rem]">
        {doc.title}
      </h1>
      {doc.subtitle && (
        <p className="mb-4 text-sm italic leading-relaxed text-mist-500">
          {doc.subtitle}
        </p>
      )}
      <p className="mb-6 text-xs leading-relaxed text-mist-600">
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
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold text-mist-100">
            {tr('Reading progress', 'পড়ার অগ্রগতি')}
          </h2>
          <span className="text-sm text-glow-300">
            {tr(`${percent}% of sections read`, `${percent}% অংশ পড়া হয়েছে`)}
          </span>
        </div>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-night-600"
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
          <p className="mt-2 text-xs text-mist-600">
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
          <span className="mb-1.5 block text-sm font-medium text-mist-300">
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
            <p className="mb-2 text-sm text-mist-500">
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
                  className="block w-full rounded-2xl border border-night-700/60 px-4 py-3 text-left hover:bg-night-850"
                >
                  <span className="block text-xs font-medium text-glow-300">
                    {readerLang === 'bn'
                      ? match.sectionTitleBn
                      : match.sectionTitleEn}
                  </span>
                  <span
                    className={`mt-1 block text-sm leading-relaxed text-mist-300 ${
                      match.lang === 'bn' ? 'font-bengali' : ''
                    }`}
                  >
                    {highlightSegments(match.snippet, query).map(
                      (segment, j) =>
                        segment.match ? (
                          <mark
                            key={j}
                            className="rounded bg-glow-400/40 px-0.5 text-mist-50"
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
            aria-label={tr('Reading language', 'পড়ার ভাষা')}
            className="flex rounded-full border border-night-700/60 p-0.5 text-xs font-medium"
          >
            <button
              type="button"
              aria-pressed={readerLang === 'en'}
              onClick={() => setReaderLang('en')}
              className={`min-h-9 rounded-full px-3 ${readerLang === 'en' ? 'bg-glow-500/20 text-glow-300' : 'text-mist-400'}`}
            >
              English
            </button>
            <button
              type="button"
              lang="bn"
              aria-pressed={readerLang === 'bn'}
              onClick={() => setReaderLang('bn')}
              className={`font-bengali min-h-9 rounded-full px-3 ${readerLang === 'bn' ? 'bg-glow-500/20 text-glow-300' : 'text-mist-400'}`}
            >
              বাংলা
            </button>
          </div>
          <div
            role="group"
            aria-label={tr('Text size', 'লেখার আকার')}
            className="flex items-center rounded-full border border-night-700/60 p-0.5 text-sm font-medium"
          >
            <button
              type="button"
              aria-label={tr('Smaller text', 'লেখা ছোট করুন')}
              onClick={() => updateProgress((p) => stepFontScale(p, -1))}
              className="min-h-9 min-w-11 rounded-full text-mist-300"
            >
              A−
            </button>
            <span className="px-1 text-xs text-mist-500" aria-live="polite">
              {Math.round(progress.fontScale * 100)}%
            </span>
            <button
              type="button"
              aria-label={tr('Larger text', 'লেখা বড় করুন')}
              onClick={() => updateProgress((p) => stepFontScale(p, 1))}
              className="min-h-9 min-w-11 rounded-full text-mist-300"
            >
              A+
            </button>
          </div>
        </div>
        {banglaMissingSomewhere && (
          <p className="text-xs leading-relaxed text-mist-600">
            {tr(
              'Some sections have no Bangla version yet, so they stay in English. You can try AI translation below.',
              'কিছু অংশের বাংলা সংস্করণ এখনও নেই, তাই সেগুলো ইংরেজিতেই আছে। নিচে AI অনুবাদ চেষ্টা করতে পারেন।',
            )}
          </p>
        )}
      </div>

      {/* Contents */}
      <SectionTitle>{tr('Contents', 'সূচিপত্র')}</SectionTitle>
      <Card className="mb-8">
        <ol className="space-y-1">
          {doc.sections.map((section, i) => (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => jumpTo(section.id)}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-left text-sm text-mist-200 hover:bg-night-850"
              >
                <span className="text-mist-600">{i + 1}.</span>
                <span className={readerLang === 'bn' ? 'font-bengali' : ''}>
                  {readerLang === 'bn' ? section.titleBn : section.titleEn}
                </span>
                {readIds.has(section.id) && (
                  <span className="ml-auto inline-flex items-center gap-1 text-xs text-glow-300">
                    <IconCheck className="h-4 w-4" />
                    {tr('Read', 'পড়া হয়েছে')}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ol>
      </Card>

      {/* Sections */}
      {doc.sections.map((section) => {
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
            <h2
              className={`mb-3 font-display text-lg font-medium text-mist-50 ${
                readerLang === 'bn' ? 'font-bengali' : ''
              }`}
            >
              {readerLang === 'bn' ? section.titleBn : section.titleEn}
            </h2>
            <div className="space-y-3">
              {paragraphs.map((paragraph, i) =>
                renderParagraph(section.id, paragraph, i, useBn ? 'bn' : 'en'),
              )}
            </div>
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
                  ? 'border-glow-400/50 bg-glow-500/15 text-glow-300'
                  : 'border-night-700/70 text-mist-300 hover:bg-night-850'
              }`}
            >
              {isRead && <IconCheck className="h-4 w-4" />}
              {isRead
                ? tr('Read — tap to undo', 'পড়া হয়েছে — ফেরাতে ট্যাপ করুন')
                : tr('Mark section as read', 'অংশটি পড়া হয়েছে বলে চিহ্নিত করুন')}
            </button>
          </section>
        );
      })}

      {doc.sourceUrl && (
        <p className="mb-8 text-sm">
          <a
            href={doc.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center text-glow-300 underline decoration-glow-300/40 underline-offset-2 hover:decoration-glow-300"
          >
            {doc.kind === 'article'
              ? tr('Read the original article ↗', 'মূল প্রবন্ধটি পড়ুন ↗')
              : tr('Open the official source ↗', 'মূল উৎসটি খুলুন ↗')}
          </a>
        </p>
      )}

      {/* AI summary / translate */}
      <SectionTitle
        sub={tr(
          'Uses the free keyless AI models, from the text above only. The text is sent to that free provider.',
          'ওপরের লেখা থেকেই ফ্রি কী-ছাড়া AI মডেল ব্যবহার করে। লেখাটি সেই ফ্রি সেবাদাতার কাছে পাঠানো হয়।',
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
            {aiBusy === 'summary'
              ? tr('Summarising…', 'সংক্ষেপ করা হচ্ছে…')
              : tr('AI summary', 'AI সংক্ষেপ')}
          </PrimaryButton>
          <GhostButton
            disabled={aiBusy !== null}
            onClick={() => void runAi('translate')}
          >
            {aiBusy === 'translate'
              ? tr('Translating…', 'অনুবাদ করা হচ্ছে…')
              : readerLang === 'bn'
                ? tr('Show in English', 'ইংরেজিতে দেখান')
                : tr('Translate to Bangla', 'বাংলায় অনুবাদ করুন')}
          </GhostButton>
        </div>
        {aiError && (
          <p
            role="alert"
            className="mt-4 text-sm leading-relaxed text-rosesoft-300"
          >
            {aiError}
          </p>
        )}
        {aiResult && (
          <div className="mt-5" aria-live="polite">
            <h3 className="mb-2 font-semibold text-mist-100">
              {aiResult.title}
            </h3>
            <div className="space-y-3">
              {aiResult.text.split(/\n{2,}/).map((paragraph, i) => (
                <p
                  key={i}
                  className="whitespace-pre-line text-sm leading-relaxed text-mist-300"
                >
                  {paragraph}
                </p>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-mist-600">
              {aiResult.note}
            </p>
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
              <p className="mb-3 text-sm text-mist-500">
                {tr(
                  `Last score ${docProgress.mcq.lastScore}/${docProgress.mcq.lastTotal} · best ${docProgress.mcq.bestScore}/${docProgress.mcq.bestTotal}`,
                  `শেষ স্কোর ${docProgress.mcq.lastScore}/${docProgress.mcq.lastTotal} · সেরা ${docProgress.mcq.bestScore}/${docProgress.mcq.bestTotal}`,
                )}
              </p>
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
            <p className="mb-2 text-xs text-mist-600">
              {tr(
                `Question ${qIndex + 1} of ${questions.length} · score ${score}`,
                `প্রশ্ন ${qIndex + 1} / ${questions.length} · স্কোর ${score}`,
              )}
            </p>
            {mcqInEnglishNote && (
              <p className="mb-2 text-xs text-mist-600">
                {tr(
                  'The options are lines from the original English text.',
                  'বিকল্পগুলো মূল ইংরেজি লেখা থেকে নেওয়া বাক্য।',
                )}
              </p>
            )}
            <p className="mb-4 font-medium leading-relaxed text-mist-100">
              {questions[qIndex].question}
            </p>
            <div className="space-y-2">
              {questions[qIndex].options.map((option, i) => {
                const isCorrect = i === questions[qIndex].correctIndex;
                const isSelected = selected === i;
                return (
                  <button
                    key={i}
                    type="button"
                    disabled={selected !== null}
                    aria-pressed={isSelected}
                    onClick={() => answer(i)}
                    className={`block min-h-11 w-full rounded-2xl border px-4 py-3 text-left text-sm leading-relaxed ${
                      selected === null
                        ? 'border-night-700/60 text-mist-200 hover:bg-night-850'
                        : isCorrect
                          ? 'border-glow-400/60 bg-glow-500/15 text-mist-50'
                          : isSelected
                            ? 'border-rosesoft-300/50 bg-rosesoft-300/10 text-mist-100'
                            : 'border-night-700/60 text-mist-500'
                    }`}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
            {selected !== null && (
              <div aria-live="polite" className="mt-4">
                <p className="text-sm font-medium text-mist-100">
                  {selected === questions[qIndex].correctIndex
                    ? tr('Correct. Well done.', 'ঠিক হয়েছে। খুব ভালো।')
                    : tr(
                        'Not quite — the highlighted line is from the text.',
                        'ঠিক হয়নি — চিহ্নিত বাক্যটি লেখা থেকে নেওয়া।',
                      )}
                </p>
                <p className="mt-1 text-sm leading-relaxed text-mist-500">
                  {tr('From the text: ', 'লেখা থেকে: ')}
                  {questions[qIndex].explanation}
                </p>
                <div className="mt-4">
                  <PrimaryButton onClick={nextQuestion}>
                    {qIndex + 1 < questions.length
                      ? tr('Next question', 'পরের প্রশ্ন')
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
              {tr(
                `You scored ${score} of ${questions.length}`,
                `আপনার স্কোর ${score} / ${questions.length}`,
              )}
            </p>
            <p className="mb-4 text-sm leading-relaxed text-mist-500">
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
            <div className="flex flex-col gap-2 sm:flex-row">
              <PrimaryButton onClick={() => startMcq(mcqRound + 1)}>
                {tr('Play another round', 'আরেক রাউন্ড খেলুন')}
              </PrimaryButton>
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
