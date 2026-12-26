/**
 * Learning Library — structured IN-PAGE views of trusted resources.
 * Summaries are our own words (never copied books); each resource links
 * to its official source. Notes, favorites and reading progress are
 * stored per user in Firestore.
 */
import { useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCollection } from '../hooks/useCollection';
import { addItem, deleteItem, updateItem } from '../lib/db';
import type { Favorite } from '../types';
import {
  BOOK_RECS,
  LEARNING_RESOURCES,
  GLOSSARY,
  type LearningResource,
} from '../data/learning';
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

export default function LearningLibrary() {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const { items: favorites, error: favoritesError } = useCollection<Favorite>(uid, 'favorites');
  const { items: adminNotes } = useSiteContent(['learning', 'general']);

  const [openId, setOpenId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [writeError, setWriteError] = useState('');
  const [progressDraft, setProgressDraft] = useState<number | null>(null);
  // Summary language for curated resources (#129); remembered locally.
  const [summaryLang, setSummaryLang] = useState<'en' | 'bn'>(() => {
    try {
      return localStorage.getItem('psw_summary_lang') === 'bn' ? 'bn' : 'en';
    } catch {
      return 'en';
    }
  });
  const chooseSummaryLang = (lang: 'en' | 'bn') => {
    setSummaryLang(lang);
    try {
      localStorage.setItem('psw_summary_lang', lang);
    } catch {
      /* storage unavailable */
    }
  };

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
      setWriteError("That could not be saved. Please check your connection and try again.");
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
    setOpenId(r.id);
    setNoteFor(null);
    setNoteDraft('');
    setProgressDraft(null);
    setWriteError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const current = LEARNING_RESOURCES.find((r) => r.id === openId) ?? null;

  /* ---------- In-page resource reader ---------- */
  if (current) {
    const fav = resourceFav(current.id);
    return (
      <Screen>
        <button
          onClick={() => setOpenId(null)}
          className="text-sm text-glow-300 mb-5"
        >
          ← Back to library
        </button>
        <p className="text-[11px] uppercase tracking-[0.16em] text-mist-600 mb-2">{current.source}</p>
        <h1 className="font-display text-2xl sm:text-[1.85rem] leading-tight text-mist-50 mb-2">{current.title}</h1>
        <p className="text-mist-500 text-sm mb-6 italic leading-relaxed">{current.tagline}</p>

        <div className="flex items-center justify-between gap-3">
          <SectionTitle>Summary</SectionTitle>
          <div
            role="group"
            aria-label="Summary language"
            className="mb-3 flex rounded-full border border-night-700/60 p-0.5 text-xs font-medium"
          >
            <button
              type="button"
              aria-pressed={summaryLang === 'en'}
              onClick={() => chooseSummaryLang('en')}
              className={`min-h-9 rounded-full px-3 ${summaryLang === 'en' ? 'bg-glow-500/20 text-glow-300' : 'text-mist-400'}`}
            >
              English
            </button>
            <button
              type="button"
              lang="bn"
              aria-pressed={summaryLang === 'bn'}
              onClick={() => chooseSummaryLang('bn')}
              className={`font-bengali min-h-9 rounded-full px-3 ${summaryLang === 'bn' ? 'bg-glow-500/20 text-glow-300' : 'text-mist-400'}`}
            >
              বাংলা
            </button>
          </div>
        </div>
        <div className="space-y-3 mb-6">
          {(summaryLang === 'bn' ? current.summaryBn : current.summary).map(
            (p, i) => (
              <p
                key={i}
                lang={summaryLang === 'bn' ? 'bn' : undefined}
                className={`text-sm text-mist-300 leading-relaxed ${summaryLang === 'bn' ? 'font-bengali text-[15px]' : ''}`}
              >
                {p}
              </p>
            ),
          )}
        </div>

        <Card className="mb-6">
          <h3 className="font-semibold text-mist-100 mb-1.5">A moment to reflect</h3>
          <p className="text-sm text-mist-300 leading-relaxed">{current.reflectionPrompt}</p>
          <p className="mt-3 text-xs text-mist-600">
            Source link last checked {current.sourceChecked}.{' '}
            <a href={current.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-glow-300 underline">Official source</a>
          </p>
        </Card>

        <SectionTitle>Key takeaways</SectionTitle>
        <Card className="mb-6">
          <ul className="space-y-2.5">
            {current.keyPoints.map((k, i) => (
              <li key={i} className="flex gap-2.5 text-sm text-mist-300 leading-relaxed">
                <span className="text-glow-300 shrink-0">·</span>
                {k}
              </li>
            ))}
          </ul>
        </Card>

        <Card className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-semibold text-mist-100">Reading progress</h3>
            <span className="text-sm text-glow-300">{progressDraft ?? fav?.progress ?? 0}%</span>
          </div>
          <input
            type="range"
            aria-label="Reading progress"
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
          <div className="flex gap-2 mt-4">
            <button
              disabled={pending.has(`favorite:resource:${current.id}`)}
              onClick={() => toggleFavorite('resource', current.id)}
              className={`flex-1 rounded-2xl border text-sm font-medium py-2.5 ${
                fav
                  ? 'border-glow-400/50 bg-glow-500/15 text-glow-300'
                  : 'border-night-700/60 text-mist-300 hover:bg-night-850'
              }`}
            >
              {fav ? '★ Saved' : '☆ Save to favorites'}
            </button>
            <a
              href={current.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 rounded-2xl bg-night-700/80 text-mist-100 text-sm font-medium py-2.5 text-center hover:bg-night-600"
            >
              Official source ↗
            </a>
          </div>
        </Card>

        <Card>
          <h3 className="font-semibold text-mist-100 mb-2">My notes</h3>
          {fav?.note ? (
            <p className="text-sm text-mist-300 whitespace-pre-line wrap-anywhere mb-3 leading-relaxed">
              {fav.note}
            </p>
          ) : (
            <p className="text-sm text-mist-600 mb-3">
              No notes yet. What stood out to you?
            </p>
          )}
          {noteFor === current.id ? (
            <>
              <Field label="Add or replace your note">
                <textarea
                  rows={3}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="What will you try from this?"
                />
              </Field>
              <div className="flex gap-2">
                <GhostButton onClick={() => setNoteFor(null)}>Cancel</GhostButton>
                <PrimaryButton disabled={pending.has(`note:resource:${current.id}`)} onClick={() => saveNote('resource', current.id)}>
                  Save note
                </PrimaryButton>
              </div>
            </>
          ) : (
            <button
              className="text-sm text-glow-300"
              onClick={() => {
                setNoteFor(current.id);
                setNoteDraft(fav?.note ?? '');
              }}
            >
              {fav?.note ? 'Edit note' : 'Write a note'}
            </button>
          )}
        </Card>

        {writeError && <p role="alert" className="mt-4 text-sm text-rosesoft-300">{writeError}</p>}
        <SafetyNote />
      </Screen>
    );
  }

  const query = search.trim().toLowerCase();
  const visibleResources = query
    ? LEARNING_RESOURCES.filter((r) => [r.title, r.source, r.tagline, ...r.summary, ...r.summaryBn, ...r.keyPoints].join(' ').toLowerCase().includes(query))
    : LEARNING_RESOURCES;
  const visibleBooks = query
    ? BOOK_RECS.filter((b) => [b.title, b.author, b.why].join(' ').toLowerCase().includes(query))
    : BOOK_RECS;

  const visibleAdminNotes = query
    ? adminNotes.filter((n) =>
        `${n.title} ${n.subtitle} ${n.body} ${n.reference}`
          .toLowerCase()
          .includes(query),
      )
    : adminNotes;

  /* ---------- Library overview ---------- */
  return (
    <Screen>
      <PageHeader
        kicker="Learn"
        title="Library"
        sub="Structured summaries that open right here. Full material lives at the official source."
      />

      <LoadErrorNotice message={favoritesError} />
      {writeError && <p role="alert" className="mb-5 text-sm text-rosesoft-300">{writeError}</p>}
      <Field label="Search the library">
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search resources and books…" enterKeyHint="search" />
      </Field>
      <SectionTitle sub="New panic and anxiety research, summarised with links to the original articles.">
        Latest articles
      </SectionTitle>
      <LatestArticles />

      {visibleAdminNotes.length > 0 && (
        <div className="mb-10">
          <SectionTitle sub="New learning summaries and guidance notes added for readers.">
            Updated learning notes
          </SectionTitle>
          <AdminNoteCards items={visibleAdminNotes} badgeLabel="Learning note" />
        </div>
      )}

      <SectionTitle sub="Trusted resources with summaries that open right here.">
        Curated library
      </SectionTitle>
      <div className="space-y-3 mb-10">
        {visibleResources.length === 0 && (<Card><EmptyState icon={<IconBook className="w-5 h-5" />} title="No matching resources" body="Try a different word, or clear the search to browse the full library." action={<GhostButton onClick={() => setSearch('')}>Clear search</GhostButton>} /></Card>)}
        {visibleResources.map((r) => {
          const fav = resourceFav(r.id);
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
                    <p className="text-xs text-mist-600 mt-0.5">{r.source}</p>
                    <p className="text-sm text-mist-500 mt-1.5 italic">
                      {r.tagline}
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
                    <p className="text-[11px] text-mist-600 mt-1">
                      {fav?.progress}% read
                    </p>
                  </div>
                )}
                <p className="text-sm text-glow-300 mt-3">Read here →</p>
              </Card>
            </button>
          );
        })}
      </div>

      <SectionTitle sub="Borrow from a library or buy second-hand — look for authorized editions.">
        Recommended books
      </SectionTitle>
      <div className="space-y-3">
        {visibleBooks.length === 0 && (
          <Card>
            <EmptyState icon={<IconBook className="w-5 h-5" />} title={query ? 'No matching books' : 'No books yet'} body={query ? 'Try a different word, or clear the search to see every recommendation.' : 'Book recommendations will appear here when they are available.'} action={query ? <GhostButton onClick={() => setSearch('')}>Clear search</GhostButton> : undefined} />
          </Card>
        )}
        {visibleBooks.map((b) => {
          const fav = bookFav(b.id);
          return (
            <Card key={b.id}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-mist-100">{b.title}</h3>
                  <p className="text-xs text-mist-500 mt-0.5">{b.author}</p>
                  <p className="text-sm text-mist-300 mt-2 leading-relaxed">
                    {b.why}
                  </p>
                </div>
                <button
                  disabled={pending.has(`favorite:book:${b.id}`)}
                  onClick={() => toggleFavorite('book', b.id)}
                  aria-label={fav ? 'Remove from favorites' : 'Save to favorites'}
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
                  <Field label="Your note">
                    <textarea
                      rows={2}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                    />
                  </Field>
                  <div className="flex gap-2">
                    <GhostButton onClick={() => setNoteFor(null)}>
                      Cancel
                    </GhostButton>
                    <PrimaryButton disabled={pending.has(`note:book:${b.id}`)} onClick={() => saveNote('book', b.id)}>
                      Save note
                    </PrimaryButton>
                  </div>
                </div>
              ) : (
                <button
                  className="text-xs text-glow-300 mt-2"
                  onClick={() => {
                    setNoteFor(b.id);
                    setNoteDraft(fav?.note ?? '');
                  }}
                >
                  {fav?.note ? 'Edit note' : 'Add a note'}
                </button>
              )}
            </Card>
          );
        })}
      </div>

      <SectionTitle sub="Plain-language meanings for words used in these summaries.">
        Glossary
      </SectionTitle>
      <Card className="mb-6">
        <dl className="space-y-3">
          {GLOSSARY.map((g) => (
            <div key={g.term}>
              <dt className="text-sm font-semibold text-mist-100">{g.term}</dt>
              <dd className="text-sm text-mist-300 leading-relaxed">
                {g.meaning}{' '}
                <button type="button" className="text-glow-300 underline" onClick={() => {
                  const r = LEARNING_RESOURCES.find((x) => x.id === g.resourceId);
                  if (r) openResource(r);
                }}>
                  Read more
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
