/**
 * Faith Corner — an OPTIONAL, separate space for spiritual reflection.
 * General motivational notes and Islamic content remain clearly separated.
 * Time-by-time auto-updating cards rotate hourly with verified sources.
 */
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { useCollection } from '../hooks/useCollection';
import { useSiteContent } from '../hooks/useSiteContent';
import { AdminNoteCards } from './AdminNoteCards';
import { addItem, deleteItem } from '../lib/db';
import type { FaithNote } from '../types';
import {
  AYATUL_KURSI,
  DUA_YUNUS,
  DUA_YUNUS_AUDIO,
  DUAS,
  FAITH_INTRO,
  ISME_AZAM_QURAN_READINGS,
  ISME_AZAM_SUPPLICATIONS,
  QURAN_READINGS,
  VERSE,
} from '../data/faith';
import { MOTIVATIONAL_NOTES } from '../data/motivationalNotes';
import { MOTIVATIONAL_WEB_NOTES, SHEIKH_WEB_NOTES } from '../data/webNotes';
import {
  VERIFIED_QURAN_VERSES,
  fetchTimedQuranAyah,
  pickTimedItem,
  timeWindowLabel,
  type VerifiedQuranQuote,
} from '../lib/timedQuotes';
import WebNotes from './WebNotes';
import {
  Card,
  EmptyState,
  Field,
  LoadErrorNotice,
  PageHeader,
  PrimaryButton,
  SafetyNote,
  Screen,
  SectionTitle,
  confirmDialog,
  fmtDate,
} from './ui';
import { IconHands } from './icons';
import { useIslamicComfort } from '../context/IslamicComfortContext';
import DhikrCounter from './DhikrCounter';

function QuranCard({
  title,
  reference,
  arabic,
  english,
  sourceUrl,
  audioUrl,
  audioLabel,
  className = '',
}: {
  title: string;
  reference: string;
  arabic: string;
  english: string;
  sourceUrl: string;
  audioUrl: string;
  audioLabel: string;
  className?: string;
}) {
  return (
    <Card className={className}>
      <p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
        {reference}
      </p>
      <h3 className="mb-4 font-display text-lg font-medium text-mist-50">{title}</h3>
      <p
        dir="rtl"
        lang="ar"
        className="font-arabic mb-5 text-right text-[1.75rem] leading-[2.2] text-mist-50 sm:text-3xl"
      >
        {arabic}
      </p>
      <p className="mb-4 text-base leading-relaxed text-mist-300">{english}</p>
      <audio
        className="audio-player mb-3 w-full"
        controls
        preload="none"
        aria-label={audioLabel}
        src={audioUrl}
      >
        Your browser does not support audio playback.
      </audio>
      <p className="text-xs text-mist-500">
        Arabic recitation by Mishari Alafasy. English translation: Sahih International.{' '}
        <a
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-glow-300 underline decoration-glow-300/40 underline-offset-2 hover:decoration-glow-300"
        >
          View source
        </a>
      </p>
    </Card>
  );
}

export default function FaithCorner({ onSignIn }: { onSignIn?: () => void } = {}) {
  const { user } = useAuth();
  const { tr } = useLanguage();
  // Islamic content is hidden unless the user explicitly opts in (#125).
  const { optedIn: islamicOptedIn, setOptedIn: setIslamicOptedIn } =
    useIslamicComfort();
  const uid = user?.uid ?? null;
  const { items, error: loadError } = useCollection<FaithNote>(uid, 'faithNotes');
  const { items: adminContent } = useSiteContent(['faith', 'motivational']);

  const adminFaithNotes = useMemo(
    () => adminContent.filter((item) => item.section === 'faith'),
    [adminContent],
  );

  const motivationalPool = useMemo(
    () => [
      ...adminContent
        .filter((item) => item.section === 'motivational')
        .map((item) => ({
          id: item.id,
          label: item.subtitle || item.title,
          text: item.body,
          tone: 'gentle' as const,
        })),
      ...MOTIVATIONAL_NOTES,
    ],
    [adminContent],
  );

  const newestFirst = [...items].sort(
    (a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id),
  );

  // Time-by-time auto-updating motivational & verified Islamic quotes
  const [now, setNow] = useState(() => Date.now());
  const [motiveOffset, setMotiveOffset] = useState(0);
  const [quranOffset, setQuranOffset] = useState(0);
  const [timedQuran, setTimedQuran] = useState<VerifiedQuranQuote>(() =>
    pickTimedItem(VERIFIED_QURAN_VERSES),
  );
  const [quranSource, setQuranSource] = useState<'live' | 'offline'>('offline');

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!islamicOptedIn) return;
    const controller = new AbortController();
    void fetchTimedQuranAyah(quranOffset, controller.signal).then(({ quote, source }) => {
      setTimedQuran(quote);
      setQuranSource(source);
    });
    return () => controller.abort();
  }, [islamicOptedIn, quranOffset, now]);

  const timedMotivation = pickTimedItem(motivationalPool, motiveOffset, now);
  const windowLabel = timeWindowLabel(new Date(now));

  const [text, setText] = useState('');
  const [kind, setKind] = useState<'gratitude' | 'note'>('gratitude');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!uid || !text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await addItem(uid, 'faithNotes', { kind, text: text.trim() });
      setText('');
    } catch {
      setError("Couldn't save this entry. Your text is still here — please try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!uid || !(await confirmDialog('Delete this entry?'))) return;
    setError(null);
    try {
      await deleteItem(uid, 'faithNotes', id);
    } catch {
      setError("Couldn't delete this entry. Please try again.");
    }
  };

  const gratitude = newestFirst.filter((i) => i.kind === 'gratitude');
  const notes = newestFirst.filter((i) => i.kind === 'note');

  return (
    <Screen>
      <PageHeader
        kicker="Optional · Auto-updates hourly"
        title="Quotes & Faith corner"
        sub={
          islamicOptedIn
            ? 'Motivational reflections for anyone, plus optional verified Islamic reflections.'
            : 'Motivational reflections for anyone. Islamic comfort content is available if you choose to turn it on below.'
        }
      />
      <LoadErrorNotice message={loadError} />
      <p className="mb-6 text-sm leading-relaxed text-mist-500">{FAITH_INTRO}</p>

      {/* Auto-updating Timed Spotlights (Motivational + Verified Qur'an side by side) */}
      <div className={`mb-8 grid gap-4 ${islamicOptedIn ? 'lg:grid-cols-2' : ''}`}>
        <Card className="flex flex-col border-glow-400/25 bg-glow-500/10">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
              {windowLabel} · Motivational
            </span>
            <button
              type="button"
              onClick={() => setMotiveOffset((o) => o + 1)}
              className="rounded-full border border-glow-400/35 px-3 py-1 text-xs font-medium text-glow-300 hover:bg-glow-500/15"
            >
              Next quote
            </button>
          </div>
          <p className="mb-1 text-xs font-medium text-mist-500">{timedMotivation.label}</p>
          <p className="font-display text-lg leading-relaxed text-mist-50">
            “{timedMotivation.text}”
          </p>
          <p className="mt-auto pt-3 text-[11px] text-mist-600">
            Auto-rotates hourly · non-religious support note
          </p>
        </Card>

        {islamicOptedIn && (
        <Card className="flex flex-col border-glow-400/25">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
              {windowLabel} · {timedQuran.reference}
            </span>
            <button
              type="button"
              onClick={() => setQuranOffset((o) => o + 1)}
              className="rounded-full border border-glow-400/35 px-3 py-1 text-xs font-medium text-glow-300 hover:bg-glow-500/15"
            >
              Next ayah
            </button>
          </div>
          <p
            dir="rtl"
            lang="ar"
            className="font-arabic mb-3 text-right text-2xl leading-[2.1] text-mist-50"
          >
            {timedQuran.arabic}
          </p>
          <p className="mb-3 text-sm italic leading-relaxed text-mist-100">
            “{timedQuran.english}”
          </p>
          {timedQuran.audioUrl && (
            <audio
              className="audio-player mb-2 w-full"
              controls
              preload="none"
              aria-label={`Listen to ${timedQuran.reference}`}
              src={timedQuran.audioUrl}
            />
          )}
          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 text-[11px] text-mist-500">
            <span>
              {quranSource === 'live' ? 'Synced via AlQuran Cloud' : 'Verified offline collection'} · Sahih International
            </span>
            <a
              href={timedQuran.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-glow-300 underline"
            >
              Source ↗
            </a>
          </div>
        </Card>
        )}
      </div>

      <SectionTitle sub="General supportive notes for anyone in a hard moment — separate from the Islamic content below.">
        Motivational notes
      </SectionTitle>
      <div className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {motivationalPool.map((note) => (
          <Card key={note.id}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
              {note.label}
            </p>
            <p className="text-base leading-relaxed text-mist-100">{note.text}</p>
          </Card>
        ))}
      </div>

      <SectionTitle sub="Short summaries from motivational speakers, with links to the original web sources.">
        Notes from motivational speakers
      </SectionTitle>
      <WebNotes notes={MOTIVATIONAL_WEB_NOTES} ariaLabel="motivational speaker notes" />

      <SectionTitle sub="Optional Qur’an and dua content for practicing Muslims who choose to see it.">
        Islamic reflections
      </SectionTitle>

      {!islamicOptedIn ? (
        <Card className="mb-8">
          <p className="mb-3 text-sm leading-relaxed text-mist-300">
            Islamic comfort content — verified Qur’an verses, duas, and notes
            from sheikhs — is hidden by default and kept separate from the
            general motivational notes above. If you are a practicing Muslim
            and would like to see it, you can turn it on. It is offered as a
            faith practice, not as medical treatment, and your choice stays
            only on this device.
          </p>
          <button
            type="button"
            onClick={() => setIslamicOptedIn(true)}
            className="inline-flex min-h-11 items-center rounded-full border border-glow-400/40 bg-glow-500/15 px-4 py-2 text-sm font-semibold text-glow-300 hover:bg-glow-500/25"
          >
            Show Islamic comfort content
          </button>
        </Card>
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs leading-relaxed text-mist-500">
              Shown because you turned it on. You can hide it again at any
              time; nothing about this choice leaves this device.
            </p>
            <button
              type="button"
              onClick={() => setIslamicOptedIn(false)}
              className="inline-flex min-h-10 items-center rounded-full border border-night-700 px-3 py-1.5 text-xs font-medium text-mist-300 hover:text-mist-50"
            >
              Hide Islamic comfort content
            </button>
          </div>

      <SectionTitle sub="Tap to count, one-handed, at your own pace. No streaks or scores.">
        Dhikr counter
      </SectionTitle>
      <DhikrCounter />

      {adminFaithNotes.length > 0 && (
        <div className="mb-8">
          <AdminNoteCards items={adminFaithNotes} badgeLabel="Faith update" />
        </div>
      )}

      <SectionTitle sub="Short summaries from sheikhs and scholars, with links to the original web sources. For practicing Muslim users who choose to read them.">
        Notes from sheikhs
      </SectionTitle>
      <WebNotes notes={SHEIKH_WEB_NOTES} ariaLabel="sheikh notes" />

      {/* Fixed verified verse */}
      <Card className="mb-6 border-glow-400/25">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
          {VERSE.surah}
        </p>
        <p dir="rtl" lang="ar" className="font-arabic mb-4 text-right text-2xl leading-[2.1] text-mist-50 sm:text-3xl">
          {VERSE.arabic}
        </p>
        <p className="mb-4 text-base italic leading-relaxed text-mist-100">
          “{VERSE.english}”
        </p>
        <p className="mb-2 text-xs text-mist-500">{VERSE.attribution}</p>
        <audio
          className="audio-player mb-3 w-full"
          controls
          preload="none"
          aria-label="Listen to Surah Ash-Sharh"
          src="https://download.quranicaudio.com/qdc/mishari_al_afasy/murattal/94.mp3"
        >
          Your browser does not support audio playback.
        </audio>
        <a
          href={VERSE.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-block text-sm font-medium text-glow-300 underline decoration-glow-300/40 underline-offset-2"
        >
          {VERSE.sourceLabel} ↗
        </a>
      </Card>

      <SectionTitle sub="A verse of remembrance with its own recitation.">
        Ayatul Kursi
      </SectionTitle>
      <QuranCard {...AYATUL_KURSI} className="mb-8" />

      <SectionTitle sub="Al-Ikhlas, Al-Falaq, and An-Nas.">
        The 3 Quls
      </SectionTitle>
      <div className="mb-8 grid gap-3 lg:grid-cols-2">
        {QURAN_READINGS.filter((reading) =>
          ['al-ikhlas', 'al-falaq', 'an-nas'].includes(reading.id),
        ).map((reading) => (
          <QuranCard key={reading.id} {...reading} />
        ))}
      </div>

      <SectionTitle sub="Short Surahs for recitation and reflection.">
        More Surahs
      </SectionTitle>
      <div className="mb-8 grid gap-3 lg:grid-cols-2">
        {QURAN_READINGS.filter((reading) =>
          ['al-fatiha', 'al-asr'].includes(reading.id),
        ).map((reading) => (
          <QuranCard key={reading.id} {...reading} />
        ))}
      </div>

      <SectionTitle sub="The supplication of Prophet Yunus (Jonah), from the Qur’an.">
        Dua Yunus
      </SectionTitle>
      <Card className="mb-8">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
          {DUA_YUNUS.source}
        </p>
        <p dir="rtl" lang="ar" className="font-arabic mb-4 text-right text-2xl leading-[2.1] text-mist-50 sm:text-3xl">
          {DUA_YUNUS.arabic}
        </p>
        <p className="mb-2 text-sm italic text-mist-500">{DUA_YUNUS.transliteration}</p>
        <p className="mb-4 text-base leading-relaxed text-mist-300">
          “{DUA_YUNUS.translation}”
        </p>
        <audio
          className="audio-player mb-3 w-full"
          controls
          preload="none"
          aria-label="Listen to the supplication of Prophet Yunus"
          src={DUA_YUNUS_AUDIO}
        >
          Your browser does not support audio playback.
        </audio>
        <p className="text-xs text-mist-500">
          Arabic recitation by Mishari Alafasy. English translation: Sahih International.{' '}
          <a
            href="https://quran.com/21/87"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-glow-300 underline decoration-glow-300/40 underline-offset-2"
          >
            View source
          </a>
        </p>
      </Card>

      <SectionTitle sub="The supplications and Qur’anic passages you shared, with references.">
        Ism-e-Azam
      </SectionTitle>
      <div className="mb-8 grid gap-3 lg:grid-cols-2">
        {ISME_AZAM_SUPPLICATIONS.map((dua) => (
          <Card key={dua.id}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
              {dua.reference}
            </p>
            <h3 className="mb-4 font-display text-lg font-medium text-mist-50">
              {dua.title}
            </h3>
            <p
              dir="rtl"
              lang="ar"
              className="font-arabic mb-4 text-right text-2xl leading-[2.1] text-mist-50 sm:text-3xl"
            >
              {dua.arabic}
            </p>
            <p className="mb-4 text-base leading-relaxed text-mist-300">
              “{dua.english}”
            </p>
            {dua.banglaPronunciation && (
              <p lang="bn" className="font-bengali mb-2 text-base leading-relaxed text-mist-300">
                <span className="font-semibold text-mist-100">উচ্চারণ: </span>
                {dua.banglaPronunciation}
              </p>
            )}
            {dua.banglaMeaning && (
              <p lang="bn" className="font-bengali mb-4 text-base leading-relaxed text-mist-300">
                <span className="font-semibold text-mist-100">অর্থ: </span>
                {dua.banglaMeaning}
              </p>
            )}
            {dua.audioUrl ? (
              <>
                <audio
                  className="audio-player mb-3 w-full"
                  controls
                  preload="none"
                  aria-label={dua.audioLabel ?? `Listen to ${dua.title}`}
                  src={dua.audioUrl}
                >
                  Your browser does not support audio playback.
                </audio>
                <p className="mb-2 text-xs text-mist-500">
                  Arabic Qur’an recitation by Mishari Alafasy.
                </p>
              </>
            ) : (
              <p className="mb-3 text-sm leading-relaxed text-mist-500">
                Trusted recitation audio has not been added for this hadith yet.
              </p>
            )}
            <a
              href={dua.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-medium text-glow-300 underline decoration-glow-300/40 underline-offset-2"
            >
              Source and reference ↗
            </a>
          </Card>
        ))}
      </div>

      <SectionTitle sub="Other verses you mentioned in connection with these names.">
        More Qur’anic passages
      </SectionTitle>
      <div className="mb-8 grid gap-3 lg:grid-cols-2">
        {ISME_AZAM_QURAN_READINGS.map((reading) => (
          <QuranCard key={reading.id} {...reading} />
        ))}
      </div>

      <SectionTitle sub="For moments of distress, with sources.">
        Other duas
      </SectionTitle>
      <div className="mb-8 grid gap-3 lg:grid-cols-2">
        {DUAS.map((d) => (
          <Card key={d.id}>
            <p dir="rtl" lang="ar" className="font-arabic mb-3 text-right text-2xl leading-[2.1] text-mist-50">
              {d.arabic}
            </p>
            <p className="mb-2 text-sm italic text-mist-500">{d.transliteration}</p>
            <p className="mb-2 text-base leading-relaxed text-mist-300">{d.translation}</p>
            <p className="text-xs text-mist-500">{d.source}</p>
          </Card>
        ))}
      </div>

        </>
      )}

      {/* Gratitude + notes journal */}
      <SectionTitle sub="Saved privately, only for you.">Reflection notes</SectionTitle>
      <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        {!uid ? (
          <Card className="h-fit border-glow-400/25 bg-glow-500/10">
            <p className="text-sm leading-relaxed text-mist-100">
              {tr(
                'Reading here works as a guest. Saving gratitude and reflection notes needs an account, so they stay private and follow you across devices.',
                'এখানে পড়া অতিথি হিসেবেই করা যায়। কৃতজ্ঞতা ও ভাবনার নোট সংরক্ষণ করতে অ্যাকাউন্ট লাগবে, যাতে তা ব্যক্তিগত থাকে এবং সব ডিভাইসে পাওয়া যায়।',
              )}
            </p>
            {onSignIn && (
              <button
                type="button"
                onClick={onSignIn}
                className="mt-3 inline-flex min-h-11 items-center rounded-full border border-glow-400/40 bg-glow-400/15 px-4 text-sm font-semibold text-glow-300 hover:bg-glow-400/25"
              >
                {tr('Sign in', 'সাইন ইন করুন')}
              </button>
            )}
          </Card>
        ) : (
        <Card className="h-fit">
          <div className="mb-3 flex gap-2">
            {(
              [
                { id: 'gratitude', label: 'Gratitude' },
                { id: 'note', label: 'Reflection' },
              ] as const
            ).map((k) => (
              <button
                key={k.id}
                onClick={() => setKind(k.id)}
                aria-pressed={kind === k.id}
                className={`flex-1 rounded-2xl border py-2.5 text-sm font-medium ${
                  kind === k.id
                    ? 'border-glow-400/50 bg-glow-500/15 text-glow-300'
                    : 'border-night-700/60 text-mist-500'
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>
          <Field
            label={kind === 'gratitude' ? 'What are you grateful for today?' : 'Your reflection'}
          >
            <textarea
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                kind === 'gratitude'
                  ? 'e.g. A calm morning, a kind message…'
                  : 'e.g. What did I learn about patience today?'
              }
            />
          </Field>
          <PrimaryButton onClick={save} disabled={busy || !text.trim()}>
            {busy ? 'Saving…' : 'Save entry'}
          </PrimaryButton>
          {error && (
            <p role="alert" className="mt-3 text-xs text-rosesoft-300">
              {error}
            </p>
          )}
        </Card>
        )}

        <div>
          {items.length === 0 ? (
            <Card>
              <EmptyState
                icon={<IconHands className="h-5 w-5" />}
                title="No entries yet"
                body="Gratitude and reflection, written in your own words, kept private."
              />
            </Card>
          ) : (
            <div className="space-y-3">
              {gratitude.length > 0 && (
                <>
                  <h3 className="text-sm font-semibold text-mist-300">Gratitude</h3>
                  {gratitude.map((g) => (
                    <Card key={g.id}>
                      <p className="mb-1 text-xs text-mist-600">{fmtDate(g.createdAt)}</p>
                      <p className="whitespace-pre-line text-sm text-mist-100 wrap-anywhere">
                        {g.text}
                      </p>
                      <button
                        onClick={() => remove(g.id)}
                        className="mt-2 inline-flex min-h-11 items-center px-2 text-xs text-rosesoft-300/80"
                      >
                        Delete
                      </button>
                    </Card>
                  ))}
                </>
              )}
              {notes.length > 0 && (
                <>
                  <h3 className="mt-2 text-sm font-semibold text-mist-300">Reflections</h3>
                  {notes.map((n) => (
                    <Card key={n.id}>
                      <p className="mb-1 text-xs text-mist-600">{fmtDate(n.createdAt)}</p>
                      <p className="whitespace-pre-line text-sm text-mist-100 wrap-anywhere">
                        {n.text}
                      </p>
                      <button
                        onClick={() => remove(n.id)}
                        className="mt-2 inline-flex min-h-11 items-center px-2 text-xs text-rosesoft-300/80"
                      >
                        Delete
                      </button>
                    </Card>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <SafetyNote />
    </Screen>
  );
}
