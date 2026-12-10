/**
 * Time-by-time auto-updating quotes and verified Islamic Qur'an reflections.
 *
 * - Updates automatically every hour slot (`Math.floor(now / 3_600_000)`) and
 *   labels the current time-of-day window.
 * - Islamic reflections only use verified Qur'an references — either from
 *   the curated offline list below or fetched from `api.alquran.cloud`
 *   (Quran Uthmani + Sahih International + Mishari Alafasy recitation) and
 *   validated strictly before rendering. Never invents or paraphrases scripture.
 */
import { cleanExternalText, safeHttpsUrl } from './externalContent';

export interface VerifiedQuranQuote {
  id: string;
  surahName: string;
  reference: string;
  arabic: string;
  english: string;
  sourceUrl: string;
  audioUrl?: string;
}

export const VERIFIED_QURAN_VERSES: VerifiedQuranQuote[] = [
  {
    id: '94:5',
    surahName: 'Surah Ash-Sharh',
    reference: 'Qur’an 94:5',
    arabic: 'فَإِنَّ مَعَ ٱلْعُسْرِ يُسْرًا',
    english: 'For indeed, with hardship [will be] ease.',
    sourceUrl: 'https://quran.com/94/5',
    audioUrl: 'https://cdn.islamic.network/quran/audio/128/ar.alafasy/6095.mp3',
  },
  {
    id: '94:6',
    surahName: 'Surah Ash-Sharh',
    reference: 'Qur’an 94:6',
    arabic: 'إِنَّ مَعَ ٱلْعُسْرِ يُسْرًا',
    english: 'Indeed, with hardship [will be] ease.',
    sourceUrl: 'https://quran.com/94/6',
    audioUrl: 'https://cdn.islamic.network/quran/audio/128/ar.alafasy/6096.mp3',
  },
  {
    id: '13:28',
    surahName: 'Surah Ar-Ra‘d',
    reference: 'Qur’an 13:28',
    arabic: 'أَلَا بِذِكْرِ ٱللَّهِ تَطْمَئِنُّ ٱلْقُلُوبُ',
    english: 'Unquestionably, by the remembrance of Allah hearts are assured.',
    sourceUrl: 'https://quran.com/13/28',
    audioUrl: 'https://cdn.islamic.network/quran/audio/128/ar.alafasy/1735.mp3',
  },
  {
    id: '2:286',
    surahName: 'Surah Al-Baqarah',
    reference: 'Qur’an 2:286',
    arabic: 'لَا يُكَلِّفُ ٱللَّهُ نَفْسًا إِلَّا وُسْعَهَا',
    english: 'Allah does not charge a soul except [with that within] its capacity.',
    sourceUrl: 'https://quran.com/2/286',
    audioUrl: 'https://cdn.islamic.network/quran/audio/128/ar.alafasy/293.mp3',
  },
  {
    id: '93:3',
    surahName: 'Surah Ad-Duha',
    reference: 'Qur’an 93:3',
    arabic: 'مَا وَدَّعَكَ رَبُّكَ وَمَا قَلَىٰ',
    english: 'Your Lord has not taken leave of you, [O Muhammad], nor has He detested [you].',
    sourceUrl: 'https://quran.com/93/3',
    audioUrl: 'https://cdn.islamic.network/quran/audio/128/ar.alafasy/6082.mp3',
  },
  {
    id: '93:5',
    surahName: 'Surah Ad-Duha',
    reference: 'Qur’an 93:5',
    arabic: 'وَلَسَوْفَ يُعْطِيكَ رَبُّكَ فَتَرْضَىٰ',
    english: 'And your Lord is going to give you, and you will be satisfied.',
    sourceUrl: 'https://quran.com/93/5',
    audioUrl: 'https://cdn.islamic.network/quran/audio/128/ar.alafasy/6084.mp3',
  },
  {
    id: '65:3',
    surahName: 'Surah At-Talaq',
    reference: 'Qur’an 65:3',
    arabic: 'وَمَن يَتَوَكَّلْ عَلَى ٱللَّهِ فَهُوَ حَسْبُهُۥٓ',
    english: 'And whoever relies upon Allah — then He is sufficient for him.',
    sourceUrl: 'https://quran.com/65/3',
    audioUrl: 'https://cdn.islamic.network/quran/audio/128/ar.alafasy/5220.mp3',
  },
  {
    id: '3:139',
    surahName: 'Surah Aal-e-Imran',
    reference: 'Qur’an 3:139',
    arabic: 'وَلَا تَهِنُوا۟ وَلَا تَحْزَنُوا۟ وَأَنتُمُ ٱلْأَعْلَوْنَ إِن كُنتُم مُّؤْمِنِينَ',
    english: 'So do not weaken and do not grieve, and you will be superior if you are [true] believers.',
    sourceUrl: 'https://quran.com/3/139',
    audioUrl: 'https://cdn.islamic.network/quran/audio/128/ar.alafasy/432.mp3',
  },
  {
    id: '2:153',
    surahName: 'Surah Al-Baqarah',
    reference: 'Qur’an 2:153',
    arabic: 'يَـٰٓأَيُّهَا ٱلَّذِينَ ءَامَنُوا۟ ٱسْتَعِينُوا۟ بِٱلصَّبْرِ وَٱلصَّلَوٰةِ ۚ إِنَّ ٱللَّهَ مَعَ ٱلصَّـٰبِرِينَ',
    english: 'O you who have believed, seek help through patience and prayer. Indeed, Allah is with the patient.',
    sourceUrl: 'https://quran.com/2/153',
    audioUrl: 'https://cdn.islamic.network/quran/audio/128/ar.alafasy/160.mp3',
  },
  {
    id: '21:87',
    surahName: 'Surah Al-Anbiya',
    reference: 'Qur’an 21:87',
    arabic: 'لَّآ إِلَـٰهَ إِلَّآ أَنتَ سُبْحَـٰنَكَ إِنِّى كُنتُ مِنَ ٱلظَّـٰلِمِينَ',
    english: 'There is no deity except You; exalted are You. Indeed, I have been of the wrongdoers.',
    sourceUrl: 'https://quran.com/21/87',
    audioUrl: 'https://cdn.islamic.network/quran/audio/128/ar.alafasy/2570.mp3',
  },
];

const QURAN_CACHE_KEY = 'psw_timed_quran_cache_v1';
const QURAN_AUDIO_HOSTS = ['cdn.islamic.network', 'audio.qurancdn.com', 'download.quranicaudio.com'] as const;

export function currentHourSlot(now = Date.now()): number {
  return Math.floor(now / 3_600_000);
}

export function timeWindowLabel(date = new Date()): string {
  const h = date.getHours();
  if (h < 12) return 'Morning reflection';
  if (h < 17) return 'Afternoon reflection';
  if (h < 21) return 'Evening reflection';
  return 'Night reflection';
}

export function pickTimedItem<T>(items: readonly T[], offset = 0, now = Date.now()): T {
  const slot = currentHourSlot(now);
  const idx = (((slot + offset) % items.length) + items.length) % items.length;
  return items[idx];
}

interface AlQuranEdition {
  text?: string;
  audio?: string;
  surah?: { number?: number; englishName?: string };
  numberInSurah?: number;
  edition?: { identifier?: string };
}

/**
 * Fetch the verified Qur'an ayah for the current hour slot (+ offset) from
 * `api.alquran.cloud` with 1-hour cache and verified offline fallback.
 */
export async function fetchTimedQuranAyah(
  offset = 0,
  signal?: AbortSignal,
): Promise<{ quote: VerifiedQuranQuote; source: 'live' | 'offline' }> {
  const fallback = pickTimedItem(VERIFIED_QURAN_VERSES, offset);
  const slot = currentHourSlot();

  try {
    const raw = localStorage.getItem(QURAN_CACHE_KEY);
    if (raw) {
      const cached = JSON.parse(raw) as {
        slot: number;
        id: string;
        quote: VerifiedQuranQuote;
      };
      if (
        cached &&
        cached.slot === slot &&
        cached.id === fallback.id &&
        cached.quote?.arabic &&
        cached.quote?.english
      ) {
        return { quote: cached.quote, source: 'live' };
      }
    }
  } catch {
    /* ignore cache error */
  }

  try {
    const [surah, ayah] = fallback.id.split(':');
    const url = `https://api.alquran.cloud/v1/ayah/${encodeURIComponent(surah)}:${encodeURIComponent(ayah)}/editions/quran-uthmani,en.sahih,ar.alafasy`;
    const res = await fetch(url, { signal });
    if (!res.ok) return { quote: fallback, source: 'offline' };
    const json = (await res.json()) as { data?: AlQuranEdition[] };
    const editions = Array.isArray(json?.data) ? json.data : [];
    const ar = editions.find((e) => e.edition?.identifier === 'quran-uthmani');
    const en = editions.find((e) => e.edition?.identifier === 'en.sahih');
    const audioEd = editions.find((e) => e.edition?.identifier === 'ar.alafasy');

    const arabic = cleanExternalText(ar?.text, 1200);
    const english = cleanExternalText(en?.text, 1200);
    const surahName = cleanExternalText(ar?.surah?.englishName, 80) || fallback.surahName;
    const surahNum = ar?.surah?.number;
    const ayahNum = ar?.numberInSurah;
    const audioUrl = safeHttpsUrl(audioEd?.audio, QURAN_AUDIO_HOSTS) ?? fallback.audioUrl;

    if (!arabic || !english) return { quote: fallback, source: 'offline' };

    const verified: VerifiedQuranQuote = {
      id: fallback.id,
      surahName: `Surah ${surahName}`,
      reference:
        surahNum && ayahNum ? `Qur’an ${surahNum}:${ayahNum}` : fallback.reference,
      arabic,
      english,
      sourceUrl: fallback.sourceUrl,
      audioUrl,
    };

    try {
      localStorage.setItem(
        QURAN_CACHE_KEY,
        JSON.stringify({ slot, id: fallback.id, quote: verified }),
      );
    } catch {
      /* cache best-effort */
    }
    return { quote: verified, source: 'live' };
  } catch {
    return { quote: fallback, source: 'offline' };
  }
}
