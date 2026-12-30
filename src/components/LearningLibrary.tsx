/**
 * Learning Library — structured IN-PAGE views of trusted resources.
 * Summaries are our own words (never copied books); each resource links
 * to its official source. Notes, favorites and reading progress are
 * stored per user in Firestore.
 */
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import { addItem, deleteItem, updateItem } from '../lib/db';
import { preferredScrollBehavior } from '../lib/scroll';
import type { Favorite } from '../types';
import {
  BOOK_RECS,
  LEARNING_RESOURCES,
  GLOSSARY,
  bookToReaderDocument,
  resourceToReaderDocument,
  type BookRec,
  type LearningResource,
} from '../data/learning';
import ArticleReader from './ArticleReader';
import LearnOfflinePack from './LearnOfflinePack';
import {
  docProgressPercent,
  dueReviewCount,
  loadLearningProgress,
  subscribeLearningProgress,
  type LearningProgress,
} from '../lib/learningProgress';
import {
  Card,
  EmptyState,
  Field,
  GhostButton,
  LoadErrorNotice,
  PageHeader,
  PrimaryButton,
  SafetyNote,
  Screen,
  SectionTitle,
} from './ui';
import { IconBook, IconStar } from './icons';
import { AdminNoteCards } from './AdminNoteCards';
import { useSiteContent } from '../hooks/useSiteContent';
import LatestArticles from './LatestArticles';
import { useLanguage } from '../i18n/LanguageContext';
import { textMatchesQuery } from '../lib/localSearch';

export default function LearningLibrary() {
  const { tr } = useLanguage();
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const { items: favorites, error: favoritesError } = useCollection<Favorite>(uid, 'favorites');
  const { items: adminNotes } = useSiteContent(['learning', 'general']);

  const [openId, setOpenId] = useState<string | null>(null);
  const [openBookId, setOpenBookId] = useState<string | null>(null);
  const [learningProgress, setLearningProgress] = useState<LearningProgress>(() => loadLearningProgress());
  const [noteDraft, setNoteDraft] = useState('');
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [writeError, setWriteError] = useState('');
  const [progressDraft, setProgressDraft] = useState<number | null>(null);
  useEffect(
    () => subscribeLearningProgress(() => setLearningProgress(loadLearningProgress())),
    [],
  );

  const favByRef = useMemo(() => {
    const map = new Map<string, Favorite & { id: string }>();
    favorites.forEach((f) => map.set(`${f.kind}:${f.refId}`, f));
    return map;
  }, [favorites]);

  const resourceFav = (id: string) => favByRef.get(`resource:${id}`);
  const bookFav = (id: string) => favByRef.get(`book:${id}`);

  const runWrite = async (key: string, action: () => Promise<void>) => {
    if (pending.has(key)) return false;
    setPending((prev) => new Set(prev).add(key));
    setWriteError('');
    try {
      await action();
      return true;
    } catch {
      setWriteError(tr('That could not be saved. Please check your connection and try again.', 'সংরক্ষণ করা যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।'));
      return false;
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const toggleFavorite = async (kind: 'resource' | 'book', refId: string) => {
    if (!uid) return;
    const existing = favByRef.get(`${kind}:${refId}`);
    await runWrite(`favorite:${kind}:${refId}`, async () => {
      if (existing) await deleteItem(uid, 'favorites', existing.id);
      else await addItem(uid, 'favorites', { kind, refId, progress: 0 });
    });
  };

  const commitProgress = async (id: string, progress: number) => {
    if (!uid) return;
    const existing = favByRef.get(`resource:${id}`);
    if ((existing?.progress ?? 0) === progress) { setProgressDraft(null); return; }
    const ok = await runWrite(`progress:${id}`, async () => {
      if (existing) await updateItem(uid, 'favorites', existing.id, { progress });
      else await addItem(uid, 'favorites', { kind: 'resource', refId: id, progress });
    });
    if (ok) setProgressDraft(null);
  };

  const saveNote = async (kind: 'resource' | 'book', refId: string) => {
    if (!uid || !noteDraft.trim()) return;
    const existing = favByRef.get(`${kind}:${refId}`);
    const ok = await runWrite(`note:${kind}:${refId}`, async () => {
      if (existing) await updateItem(uid, 'favorites', existing.id, { note: noteDraft.trim() });
      else await addItem(uid, 'favorites', { kind, refId, note: noteDraft.trim(), progress: 0 });
    });
    if (ok) { setNoteDraft(''); setNoteFor(null); }
  };

  const openResource = (r: LearningResource) => {
    setOpenBookId(null);
    setOpenId(r.id);
    setNoteFor(null);
    setNoteDraft('');
    setProgressDraft(null);
    setWriteError('');
    window.scrollTo({ top: 0, behavior: preferredScrollBehavior() });
  };

  const openBook = (b: BookRec) => {
    setOpenId(null);
    setOpenBookId(b.id);
    setNoteFor(null);
    setNoteDraft('');
    setWriteError('');
    window.scrollTo({ top: 0, behavior: preferredScrollBehavior() });
  };

  const current = LEARNING_RESOURCES.find((r) => r.id === openId) ?? null;
  const currentBook = BOOK_RECS.find((b) => b.id === openBookId) ?? null;

  /* ---------- In-app reader (resource or book) ---------- */
  if (current || currentBook) {
    const doc = current
      ? resourceToReaderDocument(current)
      : bookToReaderDocument(currentBook as BookRec);
    const kind = current ? 'resource' : 'book';
    const refId = current ? current.id : (currentBook as BookRec).id;
    const fav = current ? resourceFav(current.id) : bookFav(refId);
    return (
      <Screen>
        <ArticleReader
          doc={doc}
          onBack={() => {
            setOpenId(null);
            setOpenBookId(null);
          }}
          footer={
            <>
              <LearnOfflinePack doc={doc} />
              {current && (
                <Card className="mb-6">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="font-semibold text-mist-100">
                      {tr('Progress in the full official material', 'পুরো মূল উপাদানে অগ্রগতি')}
                    </h3>
                    <span className="text-sm text-glow-300">{progressDraft ?? fav?.progress ?? 0}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label={tr('Progress in the full official material', 'পুরো মূল উপাদানে অগ্রগতি')}
                    aria-valuetext={`${progressDraft ?? fav?.progress ?? 0}%`}
                    min={0}
                    max={100}
                    step={10}
                    value={progressDraft ?? fav?.progress ?? 0}
                    disabled={pending.has(`progress:${current.id}`)}
                    onChange={(e) => setProgressDraft(Number(e.target.value))}
                    onPointerUp={(e) => commitProgress(current.id, Number(e.currentTarget.value))}
                    onBlur={(e) => commitProgress(current.id, Number(e.currentTarget.value))}
                  />
                </Card>
              )}
              <Card className="mb-6">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="font-semibold text-mist-100">{tr('My notes', 'আমার নোট')}</h3>
                  <button
                    disabled={pending.has(`favorite:${kind}:${refId}`)}
                    onClick={() => toggleFavorite(kind, refId)}
                    aria-pressed={Boolean(fav)}
                    className={`min-h-11 rounded-full border px-4 text-sm font-medium ${
                      fav
                        ? 'border-glow-400/50 bg-glow-500/15 text-glow-300'
                        : 'border-night-700/60 text-mist-300 hover:bg-night-850'
                    }`}
                  >
                    {fav ? tr('★ Saved', '★ সংরক্ষিত') : tr('☆ Save to favorites', '☆ পছন্দে সংরক্ষণ করুন')}
                  </button>
                </div>
                {fav?.note ? (
                  <p className="mb-3 whitespace-pre-line text-sm leading-relaxed text-mist-300 wrap-anywhere">
                    {fav.note}
                  </p>
                ) : (
                  <p className="mb-3 text-sm text-mist-600">
                    {tr('No notes yet. What stood out to you?', 'এখনও কোনো নোট নেই। কোন বিষয়টি আপনার মনে ধরেছে?')}
                  </p>
                )}
                {noteFor === refId ? (
                  <>
                    <Field label={tr('Add or replace your note', 'নোট যোগ করুন বা বদলান')}>
                      <textarea
                        rows={3}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder={tr('What will you try from this?', 'এখান থেকে কী চেষ্টা করবেন?')}
                      />
                    </Field>
                    <div className="flex gap-2">
                      <GhostButton onClick={() => setNoteFor(null)}>{tr('Cancel', 'বাতিল')}</GhostButton>
                      <PrimaryButton
                        disabled={pending.has(`note:${kind}:${refId}`)}
                        onClick={() => saveNote(kind, refId)}
                      >
                        {tr('Save note', 'নোট সংরক্ষণ করুন')}
                      </PrimaryButton>
                    </div>
                  </>
                ) : (
                  <button
                    className="min-h-11 text-sm text-glow-300"
                    onClick={() => {
                      setNoteFor(refId);
                      setNoteDraft(fav?.note ?? '');
                    }}
                  >
                    {fav?.note ? tr('Edit note', 'নোট সম্পাদনা করুন') : tr('Write a note', 'নোট লিখুন')}
                  </button>
                )}
              </Card>
              {writeError && (
                <p role="alert" className="mb-4 text-sm text-rosesoft-300">
                  {writeError}
                </p>
              )}
            </>
          }
        />
      </Screen>
    );
  }

  const query = search.trim().toLowerCase();
  // Roman Bangla + multi-word AND matching via the shared on-device
  // matcher (#484); English/Bengali-script substring behaviour kept.
  const visibleResources = query
    ? LEARNING_RESOURCES.filter((r) =>
        textMatchesQuery(
          [r.title, r.source, r.tagline, r.taglineBn, ...r.summary, ...r.summaryBn, ...r.keyPoints, ...r.keyPointsBn].join(' '),
          query,
        ),
      )
    : LEARNING_RESOURCES;
  const visibleBooks = query
    ? BOOK_RECS.filter((b) =>
        textMatchesQuery([b.title, b.author, b.why, b.whyBn].join(' '), query),
      )
    : BOOK_RECS;

  const visibleAdminNotes = query
    ? adminNotes.filter((n) =>
        textMatchesQuery(
          `${n.title} ${n.subtitle} ${n.body} ${n.reference}`,
          query,
        ),
      )
    : adminNotes;

  /* ---------- Library overview ---------- */
  return (
    <Screen>
      <PageHeader
        kicker={tr('Learn', 'শিখুন')}
        title={tr('Library', 'লাইব্রেরি')}
        sub={tr('Structured summaries that open right here. Full material lives at the official source.', 'সাজানো সংক্ষেপ, এখানেই খোলে। পুরো উপাদান মূল উৎসে আছে।')}
      />

      {dueReviewCount(learningProgress) > 0 && (
        <Card className="mb-5">
          <p className="text-sm leading-relaxed text-mist-300">
            {tr(
              `${dueReviewCount(learningProgress)} question(s) you missed before are ready for a gentle review. Open the resource or book below and look for the review button in its quiz card — no score, no hurry.`,
              `আগে ভুল হওয়া ${dueReviewCount(learningProgress)}টি প্রশ্ন শান্তভাবে আবার দেখার জন্য তৈরি। নিচের রিসোর্স বা বইটি খুলে কুইজ কার্ডে আবার দেখার বোতামটি খুঁজুন — কোনো স্কোর নেই, তাড়া নেই।`,
            )}
          </p>
        </Card>
      )}
      <LoadErrorNotice message={favoritesError} />
      {writeError && <p role="alert" className="mb-5 text-sm text-rosesoft-300">{writeError}</p>}
      <Field label={tr('Search the library', 'লাইব্রেরিতে খুঁজুন')}>
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr('Search resources and books…', 'রিসোর্স ও বই খুঁজুন…')} enterKeyHint="search" />
      </Field>
      <SectionTitle sub={tr('New panic and anxiety research, summarised with links to the original articles.', 'প্যানিক ও উদ্বেগ নিয়ে নতুন গবেষণা, মূল প্রবন্ধের লিংকসহ সংক্ষেপে।')}>
        {tr('Latest articles', 'সর্বশেষ প্রবন্ধ')}
      </SectionTitle>
      <LatestArticles />

      {visibleAdminNotes.length > 0 && (
        <div className="mb-10">
          <SectionTitle sub={tr('New learning summaries and guidance notes added for readers.', 'পাঠকদের জন্য যোগ করা নতুন শেখার সংক্ষেপ ও নির্দেশনা নোট।')}>
            {tr('Updated learning notes', 'হালনাগাদ শেখার নোট')}
          </SectionTitle>
          <AdminNoteCards items={visibleAdminNotes} badgeLabel={tr('Learning note', 'শেখার নোট')} />
        </div>
      )}

      <SectionTitle sub={tr('Trusted resources with summaries that open right here.', 'বিশ্বস্ত রিসোর্স, সংক্ষেপ এখানেই খোলে।')}>
        {tr('Curated library', 'বাছাই করা লাইব্রেরি')}
      </SectionTitle>
      <div className="space-y-3 mb-10">
        {visibleResources.length === 0 && (<Card><EmptyState icon={<IconBook className="w-5 h-5" />} title={tr('No matching resources', 'মিলে এমন রিসোর্স নেই')} body={tr('Try a different word, or clear the search to browse the full library.', 'অন্য শব্দ দিয়ে চেষ্টা করুন, বা পুরো লাইব্রেরি দেখতে খোঁজা মুছে ফেলুন।')} action={<GhostButton onClick={() => setSearch('')}>{tr('Clear search', 'খোঁজা মুছুন')}</GhostButton>} /></Card>)}
        {visibleResources.map((r) => {
          const fav = resourceFav(r.id);
          const sectionPercent = docProgressPercent(
            learningProgress,
            `resource:${r.id}`,
            resourceToReaderDocument(r).sections.map((section) => section.id),
          );
          const quiz = learningProgress.docs[`resource:${r.id}`]?.mcq;
          return (
            <button
              key={r.id}
              onClick={() => openResource(r)}
              className="w-full text-left"
            >
              <Card className="hover:border-glow-400/30">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-mist-100">{r.title}</h3>
                    <p className="text-[13px] font-medium text-mist-500 mt-0.5">{r.source}</p>
                    <p className="text-sm text-mist-400 mt-1.5 leading-relaxed">
                      {tr(r.tagline, r.taglineBn)}
                    </p>
                  </div>
                  {fav && <IconStar filled className="w-4 h-4 text-glow-300 shrink-0" />}
                </div>
                {(fav?.progress ?? 0) > 0 && (
                  <div className="mt-3">
                    <div className="h-1.5 rounded-full bg-night-600 overflow-hidden">
                      <div
                        className="h-full bg-glow-400 rounded-full"
                        style={{ width: `${fav?.progress ?? 0}%` }}
                      />
                    </div>
                    <p className="text-xs text-mist-500 mt-1">
                      {tr(
                        `${fav?.progress}% of the full official material`,
                        `পুরো মূল উপাদানের ${fav?.progress}%`,
                      )}
                    </p>
                  </div>
                )}
                {(sectionPercent > 0 || (quiz && quiz.rounds > 0)) && (
                  <p className="mt-2 text-xs font-medium text-mist-500">
                    {[
                      sectionPercent > 0
                        ? tr(`${sectionPercent}% of sections read here`, `এখানে ${sectionPercent}% অংশ পড়া হয়েছে`)
                        : '',
                      quiz && quiz.rounds > 0
                        ? tr(`quiz best ${quiz.bestScore}/${quiz.bestTotal}`, `কুইজে সেরা ${quiz.bestScore}/${quiz.bestTotal}`)
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                <p className="text-sm font-semibold text-glow-300 mt-3 underline decoration-glow-300/40 underline-offset-4">{tr('Read here →', 'এখানে পড়ুন →')}</p>
              </Card>
            </button>
          );
        })}
      </div>

      <SectionTitle sub={tr('Borrow from a library or buy second-hand — look for authorized editions.', 'লাইব্রেরি থেকে ধার নিন বা পুরনো কিনুন — অনুমোদিত সংস্করণ খুঁজুন।')}>
        {tr('Recommended books', 'সুপারিশ করা বই')}
      </SectionTitle>
      <div className="space-y-3">
        {visibleBooks.length === 0 && (
          <Card>
            <EmptyState icon={<IconBook className="w-5 h-5" />} title={query ? tr('No matching books', 'মিলে এমন বই নেই') : tr('No books yet', 'এখনও কোনো বই নেই')} body={query ? tr('Try a different word, or clear the search to see every recommendation.', 'অন্য শব্দ দিয়ে চেষ্টা করুন, বা সব সুপারিশ দেখতে খোঁজা মুছে ফেলুন।') : tr('Book recommendations will appear here when they are available.', 'বইয়ের সুপারিশ পাওয়া গেলে এখানে দেখা যাবে।')} action={query ? <GhostButton onClick={() => setSearch('')}>{tr('Clear search', 'খোঁজা মুছুন')}</GhostButton> : undefined} />
          </Card>
        )}
        {visibleBooks.map((b) => {
          const fav = bookFav(b.id);
          const quiz = learningProgress.docs[`book:${b.id}`]?.mcq;
          return (
            <Card key={b.id}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-mist-100">{b.title}</h3>
                  <p className="text-[13px] font-medium text-mist-500 mt-0.5">{b.author}</p>
                  <p className="text-sm text-mist-300 mt-2 leading-relaxed">
                    {tr(b.why, b.whyBn)}
                  </p>
                </div>
                <button
                  disabled={pending.has(`favorite:book:${b.id}`)}
                  onClick={() => toggleFavorite('book', b.id)}
                  aria-label={fav ? tr('Remove from favorites', 'পছন্দ থেকে সরান') : tr('Save to favorites', 'পছন্দে সংরক্ষণ করুন')}
                  aria-pressed={Boolean(fav)}
                  className={`inline-grid min-h-11 min-w-11 shrink-0 place-items-center ${
                    fav ? 'text-glow-300' : 'text-mist-600 hover:text-mist-300'
                  }`}
                >
                  <IconStar filled={!!fav} className="w-5 h-5" />
                </button>
              </div>
              {fav?.note && (
                <p className="text-sm text-mist-300 mt-2 p-3 rounded-2xl bg-night-900/60 border border-night-700/50 whitespace-pre-line wrap-anywhere">
                  {fav.note}
                </p>
              )}
              {noteFor === b.id ? (
                <div className="mt-3">
                  <Field label={tr('Your note', 'আপনার নোট')}>
                    <textarea
                      rows={2}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                    />
                  </Field>
                  <div className="flex gap-2">
                    <GhostButton onClick={() => setNoteFor(null)}>
                      {tr('Cancel', 'বাতিল')}
                    </GhostButton>
                    <PrimaryButton disabled={pending.has(`note:book:${b.id}`)} onClick={() => saveNote('book', b.id)}>
                      {tr('Save note', 'নোট সংরক্ষণ করুন')}
                    </PrimaryButton>
                  </div>
                </div>
              ) : (
                <div className="mt-1 flex flex-wrap items-center gap-x-5">
                  <button
                    className="inline-flex min-h-11 items-center text-sm font-medium text-glow-300"
                    onClick={() => openBook(b)}
                  >
                    {tr('Read here →', 'এখানে পড়ুন →')}
                  </button>
                  <button
                    className="inline-flex min-h-11 items-center text-xs text-glow-300"
                    onClick={() => {
                      setNoteFor(b.id);
                      setNoteDraft(fav?.note ?? '');
                    }}
                  >
                    {fav?.note ? tr('Edit note', 'নোট সম্পাদনা করুন') : tr('Add a note', 'নোট যোগ করুন')}
                  </button>
                  {quiz && quiz.rounds > 0 && (
                    <span className="text-xs font-medium text-mist-500">
                      {tr(`Quiz best ${quiz.bestScore}/${quiz.bestTotal}`, `কুইজে সেরা ${quiz.bestScore}/${quiz.bestTotal}`)}
                    </span>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      <SectionTitle sub={tr('Plain-language meanings for words used in these summaries.', 'এই সংক্ষেপগুলোতে ব্যবহৃত শব্দের সহজ ভাষায় অর্থ।')}>
        {tr('Glossary', 'শব্দকোষ')}
      </SectionTitle>
      <Card className="mb-6">
        <dl className="space-y-3">
          {GLOSSARY.map((g) => (
            <div key={g.term}>
              <dt className="text-sm font-semibold text-mist-100">{tr(g.term, g.termBn)}</dt>
              <dd className="text-sm text-mist-300 leading-relaxed">
                {tr(g.meaning, g.meaningBn)}{' '}
                <button type="button" className="text-glow-300 underline" onClick={() => {
                  const r = LEARNING_RESOURCES.find((x) => x.id === g.resourceId);
                  if (r) openResource(r);
                }}>
                  {tr('Read more', 'আরও পড়ুন')}
                </button>
              </dd>
            </div>
          ))}
        </dl>
      </Card>

      <SafetyNote />
    </Screen>
  );
}
