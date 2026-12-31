/**
 * Faith Corner — an OPTIONAL, separate space for reflection (#350).
 * A neutral chooser offers Islam, Hinduism, Christianity, and
 * secular/agnostic reflection side by side; nothing is pre-selected
 * or pushed, and only the path the user self-selects is shown.
 * General motivational notes remain clearly separated from all of it.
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
  FAITH_INTRO_BN,
  ISME_AZAM_QURAN_READINGS,
  ISME_AZAM_SUPPLICATIONS,
  QURAN_READINGS,
  VERSE,
} from '../data/faith';
import {
  MOTIVATIONAL_NOTES,
} from '../data/motivationalNotes';
import { MOTIVATIONAL_WEB_NOTES, SHEIKH_WEB_NOTES } from '../data/webNotes';
import {
  VERIFIED_QURAN_VERSES,
  fetchTimedQuranAyah,
  pickTimedItem,
  type VerifiedQuranQuote,
} from '../lib/timedQuotes';
import WebNotes from './WebNotes';
import {
  Card,
  CrisisTextBanner,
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
  NewTabHint,
} from './ui';
import { IconHands } from './icons';
import { useIslamicComfort } from '../context/IslamicComfortContext';
import { CrisisPillStrip } from './CrisisPills';
import DhikrCounter from './DhikrCounter';
import FaithChooser from './FaithChooser';
import FaithPathSection from './FaithPathSection';
import { recitationCreditForAudioUrl } from '../lib/recitationCredit';

const BN_TRANSLATION_NOTE =
  'বাংলা অনুবাদ এখনো যোগ করা হয়নি; নিচে ইংরেজি অনুবাদ দেওয়া আছে।';

const ASH_SHARH_AUDIO_URL =
  'https://download.quranicaudio.com/qdc/mishari_al_afasy/murattal/94.mp3';

/**
 * Host-derived recitation credit (#458): Quran Foundation + reciter for
 * Quran Foundation hosts, Islamic Network (AlQuran Cloud) + reciter for
 * cdn.islamic.network. Unknown hosts render nothing rather than a guessed
 * provider. Attribution only — not a licensing-clearance claim.
 */
function RecitationCreditLine({
  audioUrl,
  className = 'text-xs text-mist-500',
  suffixEn,
  suffixBn,
}: {
  audioUrl: string;
  className?: string;
  suffixEn?: string;
  suffixBn?: string;
}) {
  const { tr } = useLanguage();
  const credit = recitationCreditForAudioUrl(audioUrl);
  if (!credit) return null;
  return (
    <p className={className}>
      {tr(credit.en, credit.bn)}
      {suffixEn && suffixBn ? ` ${tr(suffixEn, suffixBn)}` : ''}
    </p>
  );
}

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
  const { tr, language } = useLanguage();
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
      {language === 'bn' && (
        <p className="mb-2 text-xs text-mist-500">{BN_TRANSLATION_NOTE}</p>
      )}
      <p className="mb-4 text-base leading-relaxed text-mist-300">{english}</p>
      <audio
        className="audio-player mb-3 w-full"
        controls
        preload="none"
        aria-label={audioLabel}
        src={audioUrl}
      >
        {tr(
          'Your browser does not support audio playback.',
          'আপনার ব্রাউজার অডিও চালানো সমর্থন করে না।',
        )}
      </audio>
      <RecitationCreditLine
        audioUrl={audioUrl}
        className="mb-1 text-xs text-mist-500"
        suffixEn="English translation: Sahih International."
        suffixBn="ইংরেজি অনুবাদ: সহিহ ইন্টারন্যাশনাল।"
      />
      <p className="text-xs text-mist-500">
        <a
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center font-medium text-glow-300 underline decoration-glow-300/40 underline-offset-2 hover:decoration-glow-300"
        >
          {tr('View source', 'সূত্র দেখুন')}
         <NewTabHint /></a>
      </p>
    </Card>
  );
}

export default function FaithCorner({ onSignIn }: { onSignIn?: () => void } = {}) {
  const { user } = useAuth();
  const { tr, language } = useLanguage();
  // Faith content is hidden until the user self-selects a path
  // (#350); islamicOptedIn is true only for the Islam path.
  const { faithChoice, optedIn: islamicOptedIn } = useIslamicComfort();
  const uid = user?.uid ?? null;
  const { items, error: loadError } = useCollection<FaithNote>(uid, 'faithNotes');
  const { items: adminContent } = useSiteContent(['faith', 'motivational']);

  const adminFaithNotes = useMemo(
    () =>
      adminContent.filter(
        (item) =>
          item.section === 'faith' &&
          // Tagged items only for the chosen path; untagged legacy
          // faith items were shown under Islam, so keep that gate.
          (item.faithPath
            ? item.faithPath === faithChoice
            : faithChoice === 'islam'),
      ),
    [adminContent, faithChoice],
  );

  const motivationalPool = useMemo(
    () => [
      ...adminContent
        .filter(
          (item) =>
            item.section === 'motivational' &&
            (!item.faithPath || item.faithPath === faithChoice),
        )
        .map((item) => ({
          id: item.id,
          label: item.subtitle || item.title,
          labelBn: item.subtitleBn || item.titleBn || undefined,
          text: item.body,
          textBn: item.bodyBn || undefined,
          tone: 'gentle' as const,
        })),
      ...MOTIVATIONAL_NOTES,
    ],
    [adminContent, faithChoice],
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
  const windowHour = new Date(now).getHours();
  const windowLabel =
    windowHour < 12
      ? tr('Morning reflection', 'সকালের ভাবনা')
      : windowHour < 17
        ? tr('Afternoon reflection', 'দুপুরের ভাবনা')
        : windowHour < 21
          ? tr('Evening reflection', 'সন্ধ্যার ভাবনা')
          : tr('Night reflection', 'রাতের ভাবনা');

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
      setError(
        tr(
          "Couldn't save this entry. Your text is still here — please try again.",
          'এই লেখাটি সংরক্ষণ করা যায়নি। আপনার লেখা এখানেই আছে — আবার চেষ্টা করুন।',
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (
      !uid ||
      !(await confirmDialog(tr('Delete this entry?', 'এই লেখাটি মুছবেন?')))
    )
      return;
    setError(null);
    try {
      await deleteItem(uid, 'faithNotes', id);
    } catch {
      setError(
        tr(
          "Couldn't delete this entry. Please try again.",
          'এই লেখাটি মোছা যায়নি। আবার চেষ্টা করুন।',
        ),
      );
    }
  };

  const gratitude = newestFirst.filter((i) => i.kind === 'gratitude');
  const notes = newestFirst.filter((i) => i.kind === 'note');

  return (
    <Screen>
      <PageHeader
        spacingClass="mb-4 lg:mb-8"
        kicker={tr(
          'Optional · Auto-updates hourly',
          'ঐচ্ছিক · প্রতি ঘণ্টায় হালনাগাদ হয়',
        )}
        title={tr('Quotes & Faith corner', 'উক্তি ও বিশ্বাসের কোণ')}
        sub={
          faithChoice !== null
            ? tr(
                'Motivational reflections for anyone, plus the faith or reflection path you chose below.',
                'সবার জন্য অনুপ্রেরণামূলক ভাবনা, সঙ্গে নিচে আপনার বেছে নেওয়া ধর্ম বা ভাবনার পথ।',
              )
            : tr(
                'Motivational reflections for anyone. Faith or secular reflection content is available below only if you choose a path yourself.',
                'সবার জন্য অনুপ্রেরণামূলক ভাবনা। ধর্মীয় বা ধর্মনিরপেক্ষ ভাবনার বিষয়বস্তু নিচে আছে, শুধু আপনি নিজে পথ বাছলেই।',
              )
        }
      />
      <CrisisPillStrip className="mb-3 lg:hidden" />
      <LoadErrorNotice message={loadError} />

      <SectionTitle>
        {tr('Faith & reflection choice', 'ধর্ম ও ভাবনার পছন্দ')}
      </SectionTitle>
      <Card className="mb-5 p-3.5 sm:mb-8 sm:p-6">
        <FaithChooser />
      </Card>

      <p className="mb-5 text-sm leading-relaxed text-mist-500">
        {language === 'bn' ? FAITH_INTRO_BN : FAITH_INTRO}
      </p>

      {faithChoice === null && (
        <Card className="mb-8">
          <p className="text-sm leading-relaxed text-mist-300">
            {tr(
              'No faith or reflection path is shown, because you have not chosen one — and you never have to. The motivational notes below are for anyone, and the reflection notes at the bottom are yours either way.',
              'কোনো ধর্ম বা ভাবনার পথ দেখানো হচ্ছে না, কারণ আপনি কোনোটিই বাছেননি — বাছতেই হবে এমনও নয়। নিচের অনুপ্রেরণামূলক নোট সবার জন্য, আর শেষের ভাবনার নোট যেভাবেই হোক আপনারই।',
            )}
          </p>
        </Card>
      )}

      {faithChoice !== null && faithChoice !== 'islam' && (
        <FaithPathSection choice={faithChoice} />
      )}

      {adminFaithNotes.length > 0 && faithChoice !== 'islam' && (
        <div className="mb-8">
          <AdminNoteCards
            items={adminFaithNotes}
            badgeLabel={tr('Faith update', 'বিশ্বাস হালনাগাদ')}
          />
        </div>
      )}

      {/* Auto-updating Timed Spotlights (Motivational + Verified Qur'an side by side) */}
      <div className={`mb-8 grid gap-4 ${islamicOptedIn ? 'lg:grid-cols-2' : ''}`}>
        <Card className="flex flex-col border-glow-400/25 bg-glow-500/10">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
              {windowLabel} · {tr('Motivational', 'অনুপ্রেরণা')}
            </span>
            <button
              type="button"
              onClick={() => setMotiveOffset((o) => o + 1)}
              className="inline-flex min-h-11 items-center rounded-full border border-glow-400/35 px-3.5 text-xs font-medium text-glow-300 hover:bg-glow-500/15"
            >
              {tr('Next quote', 'পরের উক্তি')}
            </button>
          </div>
          <p className="mb-1 text-xs font-medium text-mist-500">
            {language === 'bn' && timedMotivation.labelBn
              ? timedMotivation.labelBn
              : timedMotivation.label}
          </p>
          <p className="font-display text-lg leading-relaxed text-mist-50">
            “
            {language === 'bn' && timedMotivation.textBn
              ? timedMotivation.textBn
              : timedMotivation.text}
            ”
          </p>
          {language === 'bn' && !timedMotivation.textBn && (
            <p className="mt-1 text-xs text-mist-500">
              বাংলা অনুবাদ এখনো যোগ করা হয়নি; ওপরে ইংরেজি দেওয়া আছে।
            </p>
          )}
          <p className="mt-auto pt-3 text-xs text-mist-600">
            {tr(
              'Auto-rotates hourly · non-religious support note',
              'প্রতি ঘণ্টায় নিজে বদলায় · ধর্মনিরপেক্ষ সহায়ক নোট',
            )}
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
              className="inline-flex min-h-11 items-center rounded-full border border-glow-400/35 px-3.5 text-xs font-medium text-glow-300 hover:bg-glow-500/15"
            >
              {tr('Next ayah', 'পরের আয়াত')}
            </button>
          </div>
          <p
            dir="rtl"
            lang="ar"
            className="font-arabic mb-3 text-right text-2xl leading-[2.1] text-mist-50"
          >
            {timedQuran.arabic}
          </p>
          {language === 'bn' && (
            <p className="mb-1 text-xs text-mist-500">{BN_TRANSLATION_NOTE}</p>
          )}
          <p className="mb-3 text-sm italic leading-relaxed text-mist-100">
            “{timedQuran.english}”
          </p>
          {timedQuran.audioUrl && (
            <>
              <audio
                className="audio-player mb-2 w-full"
                controls
                preload="none"
                aria-label={tr(
                  `Listen to ${timedQuran.reference}`,
                  `${timedQuran.reference} শুনুন`,
                )}
                src={timedQuran.audioUrl}
              />
              <RecitationCreditLine
                audioUrl={timedQuran.audioUrl}
                className="mb-2 text-xs text-mist-500"
              />
            </>
          )}
          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 text-xs text-mist-500">
            <span>
              {quranSource === 'live'
                ? tr('Synced via AlQuran Cloud', 'AlQuran Cloud থেকে সিঙ্ক করা')
                : tr('Verified offline collection', 'যাচাই করা অফলাইন সংগ্রহ')}{' '}
              · Sahih International
            </span>
            <a
              href={timedQuran.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center font-medium text-glow-300 underline"
            >
              {tr('Source ↗', 'সূত্র ↗')}
             <NewTabHint /></a>
          </div>
        </Card>
        )}
      </div>

      <SectionTitle
        sub={tr(
          'General supportive notes for anyone in a hard moment — separate from the faith and reflection content below.',
          'কঠিন মুহূর্তে সবার জন্য সাধারণ সহায়ক নোট — নিচের ধর্ম ও ভাবনার বিষয়বস্তু থেকে আলাদা।',
        )}
      >
        {tr('Motivational notes', 'অনুপ্রেরণামূলক নোট')}
      </SectionTitle>
      <div className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {motivationalPool.map((note) => (
          <Card key={note.id}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
              {language === 'bn' && note.labelBn ? note.labelBn : note.label}
            </p>
            <p className="text-base leading-relaxed text-mist-100">
              {language === 'bn' && note.textBn ? note.textBn : note.text}
            </p>
            {language === 'bn' && !note.textBn && (
              <p className="mt-1 text-xs text-mist-500">
                বাংলা অনুবাদ এখনো যোগ করা হয়নি; ওপরে ইংরেজি দেওয়া আছে।
              </p>
            )}
          </Card>
        ))}
      </div>

      <SectionTitle
        sub={tr(
          'Short summaries from motivational speakers, with links to the original web sources.',
          'অনুপ্রেরণাদায়ী বক্তাদের সংক্ষিপ্ত সারসংক্ষেপ, মূল ওয়েব সূত্রের লিংকসহ।',
        )}
      >
        {tr('Notes from motivational speakers', 'অনুপ্রেরণাদায়ী বক্তাদের নোট')}
      </SectionTitle>
      <WebNotes
        notes={MOTIVATIONAL_WEB_NOTES}
        ariaLabel={tr('motivational speaker notes', 'অনুপ্রেরণাদায়ী বক্তাদের নোট')}
      />

      {islamicOptedIn && (
        <>
          <SectionTitle
            sub={tr(
              'Verified Qur’an and dua content, shown because you chose the Islam path.',
              'যাচাই করা কুরআন ও দোয়ার বিষয়বস্তু, আপনি ইসলামের পথ বেছে নিয়েছেন বলেই দেখানো হচ্ছে।',
            )}
          >
            {tr('Islamic reflections', 'ইসলামিক ভাবনা')}
          </SectionTitle>

      <SectionTitle
        sub={tr(
          'Tap to count, one-handed, at your own pace. No streaks or scores.',
          'ট্যাপ করে গুনুন, এক হাতে, নিজের গতিতে। কোনো স্ট্রিক বা স্কোর নেই।',
        )}
      >
        {tr('Dhikr counter', 'জিকির কাউন্টার')}
      </SectionTitle>
      <DhikrCounter />

      {adminFaithNotes.length > 0 && (
        <div className="mb-8">
          <AdminNoteCards
            items={adminFaithNotes}
            badgeLabel={tr('Faith update', 'বিশ্বাস হালনাগাদ')}
          />
        </div>
      )}

      <SectionTitle
        sub={tr(
          'Short summaries from sheikhs and scholars, with links to the original web sources. For practicing Muslim users who choose to read them.',
          'শায়খ ও আলেমদের সংক্ষিপ্ত সারসংক্ষেপ, মূল ওয়েব সূত্রের লিংকসহ। যেসব অনুশীলনকারী মুসলিম ব্যবহারকারী পড়তে চান, তাদের জন্য।',
        )}
      >
        {tr('Notes from sheikhs', 'শায়খদের নোট')}
      </SectionTitle>
      <WebNotes
        notes={SHEIKH_WEB_NOTES}
        ariaLabel={tr('sheikh notes', 'শায়খদের নোট')}
      />

      {/* Fixed verified verse */}
      <Card className="mb-6 border-glow-400/25">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
          {VERSE.surah}
        </p>
        <p dir="rtl" lang="ar" className="font-arabic mb-4 text-right text-2xl leading-[2.1] text-mist-50 sm:text-3xl">
          {VERSE.arabic}
        </p>
        {language === 'bn' && (
          <p className="mb-1 text-xs text-mist-500">{BN_TRANSLATION_NOTE}</p>
        )}
        <p className="mb-4 text-base italic leading-relaxed text-mist-100">
          “{VERSE.english}”
        </p>
        <p className="mb-2 text-xs text-mist-500">{VERSE.attribution}</p>
        <audio
          className="audio-player mb-3 w-full"
          controls
          preload="none"
          aria-label={tr('Listen to Surah Ash-Sharh', 'সূরা আশ-শারহ শুনুন')}
          src={ASH_SHARH_AUDIO_URL}
        >
          {tr('Your browser does not support audio playback.', 'আপনার ব্রাউজার অডিও চালানো সমর্থন করে না.')}
        </audio>
        <RecitationCreditLine
          audioUrl={ASH_SHARH_AUDIO_URL}
          className="mb-1 text-xs text-mist-500"
        />
        <a
          href={VERSE.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center mt-1 inline-block text-sm font-medium text-glow-300 underline decoration-glow-300/40 underline-offset-2"
        >
          {VERSE.sourceLabel} ↗
         <NewTabHint /></a>
      </Card>

      <SectionTitle sub={tr('A verse of remembrance with its own recitation.', 'নিজস্ব তিলাওয়াতসহ স্মরণের একটি আয়াত।')}>
        {tr('Ayatul Kursi', 'আয়াতুল কুরসি')}
      </SectionTitle>
      <QuranCard {...AYATUL_KURSI} className="mb-8" />

      <SectionTitle sub={tr('Al-Ikhlas, Al-Falaq, and An-Nas.', 'আল-ইখলাস, আল-ফালাক ও আন-নাস।')}>
        {tr('The 3 Quls', '৩ কুল')}
      </SectionTitle>
      <div className="mb-8 grid gap-3 lg:grid-cols-2">
        {QURAN_READINGS.filter((reading) =>
          ['al-ikhlas', 'al-falaq', 'an-nas'].includes(reading.id),
        ).map((reading) => (
          <QuranCard key={reading.id} {...reading} />
        ))}
      </div>

      <SectionTitle sub={tr('Short Surahs for recitation and reflection.', 'তিলাওয়াত ও ভাবনার জন্য ছোট সূরা।')}>
        {tr('More Surahs', 'আরও সূরা')}
      </SectionTitle>
      <div className="mb-8 grid gap-3 lg:grid-cols-2">
        {QURAN_READINGS.filter((reading) =>
          ['al-fatiha', 'al-asr'].includes(reading.id),
        ).map((reading) => (
          <QuranCard key={reading.id} {...reading} />
        ))}
      </div>

      <SectionTitle
        sub={tr(
          'The supplication of Prophet Yunus (Jonah), from the Qur’an.',
          'কুরআন থেকে নবী ইউনুস (আ.)-এর দোয়া।',
        )}
      >
        {tr('Dua Yunus', 'দোয়া ইউনুস')}
      </SectionTitle>
      <Card className="mb-8">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-glow-300">
          {DUA_YUNUS.source}
        </p>
        <p dir="rtl" lang="ar" className="font-arabic mb-4 text-right text-2xl leading-[2.1] text-mist-50 sm:text-3xl">
          {DUA_YUNUS.arabic}
        </p>
        <p className="mb-2 text-sm italic text-mist-500">{DUA_YUNUS.transliteration}</p>
        {language === 'bn' && (
          <p className="mb-1 text-xs text-mist-500">{BN_TRANSLATION_NOTE}</p>
        )}
        <p className="mb-4 text-base leading-relaxed text-mist-300">
          “{DUA_YUNUS.translation}”
        </p>
        <audio
          className="audio-player mb-3 w-full"
          controls
          preload="none"
          aria-label={tr('Listen to the supplication of Prophet Yunus', 'নবী ইউনুস (আ.)-এর দোয়া শুনুন')}
          src={DUA_YUNUS_AUDIO}
        >
          {tr('Your browser does not support audio playback.', 'আপনার ব্রাউজার অডিও চালানো সমর্থন করে না.')}
        </audio>
        <RecitationCreditLine
          audioUrl={DUA_YUNUS_AUDIO}
          className="mb-1 text-xs text-mist-500"
          suffixEn="English translation: Sahih International."
          suffixBn="ইংরেজি অনুবাদ: সহিহ ইন্টারন্যাশনাল।"
        />
        <p className="text-xs text-mist-500">
          <a
            href="https://quran.com/21/87"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center font-medium text-glow-300 underline decoration-glow-300/40 underline-offset-2"
          >
            {tr('View source', 'সূত্র দেখুন')}
           <NewTabHint /></a>
        </p>
      </Card>

      <SectionTitle sub={tr('The supplications and Qur’anic passages you shared, with references.', 'আপনার শেয়ার করা দোয়া ও কুরআনের অংশ, সূত্রসহ।')}>
        {tr('Ism-e-Azam', 'ইসমে আজম')}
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
            {language === 'bn' && !dua.banglaMeaning && (
              <p className="mb-1 text-xs text-mist-500">{BN_TRANSLATION_NOTE}</p>
            )}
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
                  {tr('Your browser does not support audio playback.', 'আপনার ব্রাউজার অডিও চালানো সমর্থন করে না.')}
                </audio>
                <RecitationCreditLine
                  audioUrl={dua.audioUrl}
                  className="mb-2 text-xs text-mist-500"
                />
              </>
            ) : (
              <p className="mb-3 text-sm leading-relaxed text-mist-500">
                {tr(
                  'Trusted recitation audio has not been added for this hadith yet.',
                  'এই হাদিসের জন্য বিশ্বস্ত তিলাওয়াত অডিও এখনো যোগ করা হয়নি।',
                )}
              </p>
            )}
            <a
              href={dua.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center text-sm font-medium text-glow-300 underline decoration-glow-300/40 underline-offset-2"
            >
              {tr('Source and reference ↗', 'সূত্র ও রেফারেন্স ↗')}
             <NewTabHint /></a>
          </Card>
        ))}
      </div>

      <SectionTitle sub={tr('Other verses you mentioned in connection with these names.', 'এই নামগুলোর সঙ্গে সম্পর্কিত আপনার উল্লেখ করা অন্য আয়াত।')}>
        {tr('More Qur’anic passages', 'কুরআনের আরও অংশ')}
      </SectionTitle>
      <div className="mb-8 grid gap-3 lg:grid-cols-2">
        {ISME_AZAM_QURAN_READINGS.map((reading) => (
          <QuranCard key={reading.id} {...reading} />
        ))}
      </div>

      <SectionTitle sub={tr('For moments of distress, with sources.', 'কষ্টের মুহূর্তের জন্য, সূত্রসহ।')}>
        {tr('Other duas', 'অন্যান্য দোয়া')}
      </SectionTitle>
      <div className="mb-8 grid gap-3 lg:grid-cols-2">
        {DUAS.map((d) => (
          <Card key={d.id}>
            <p dir="rtl" lang="ar" className="font-arabic mb-3 text-right text-2xl leading-[2.1] text-mist-50">
              {d.arabic}
            </p>
            <p className="mb-2 text-sm italic text-mist-500">{d.transliteration}</p>
            {language === 'bn' && (
              <p className="mb-1 text-xs text-mist-500">{BN_TRANSLATION_NOTE}</p>
            )}
            <p className="mb-2 text-base leading-relaxed text-mist-300">{d.translation}</p>
            <p className="text-xs text-mist-500">{d.source}</p>
          </Card>
        ))}
      </div>

        </>
      )}

      {/* Gratitude + notes journal */}
      <SectionTitle sub={tr('Saved privately, only for you.', 'ব্যক্তিগতভাবে সংরক্ষিত, শুধু আপনার জন্য।')}>
        {tr('Reflection notes', 'ভাবনার নোট')}
      </SectionTitle>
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
                { id: 'gratitude', label: tr('Gratitude', 'কৃতজ্ঞতা') },
                { id: 'note', label: tr('Reflection', 'ভাবনা') },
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
            label={
              kind === 'gratitude'
                ? tr('What are you grateful for today?', 'আজ কিসের জন্য কৃতজ্ঞ?')
                : tr('Your reflection', 'আপনার ভাবনা')
            }
          >
            <textarea
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                kind === 'gratitude'
                  ? tr(
                      'e.g. A calm morning, a kind message…',
                      'যেমন: শান্ত সকাল, সদয় একটি বার্তা…',
                    )
                  : tr(
                      'e.g. What did I learn about patience today?',
                      'যেমন: আজ ধৈর্য সম্পর্কে কী শিখলাম?',
                    )
              }
            />
          </Field>
          <CrisisTextBanner text={text} />
          <PrimaryButton onClick={save} disabled={busy || !text.trim()}>
            {busy
              ? tr('Saving…', 'সংরক্ষণ হচ্ছে…')
              : tr('Save entry', 'লেখা সংরক্ষণ করুন')}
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
                title={tr('No entries yet', 'এখনো কোনো লেখা নেই')}
                body={tr(
                  'Gratitude and reflection, written in your own words, kept private.',
                  'নিজের ভাষায় লেখা কৃতজ্ঞতা ও ভাবনা, ব্যক্তিগতভাবে রাখা।',
                )}
              />
            </Card>
          ) : (
            <div className="space-y-3">
              {gratitude.length > 0 && (
                <>
                  <h3 className="text-sm font-semibold text-mist-300">
                    {tr('Gratitude', 'কৃতজ্ঞতা')}
                  </h3>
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
                        {tr('Delete', 'মুছুন')}
                      </button>
                    </Card>
                  ))}
                </>
              )}
              {notes.length > 0 && (
                <>
                  <h3 className="mt-2 text-sm font-semibold text-mist-300">{tr('Reflections', 'ভাবনা')}</h3>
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
                        {tr('Delete', 'মুছুন')}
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
