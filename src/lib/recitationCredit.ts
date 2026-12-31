/**
 * Host-derived credit for streamed Qur'an recitation (#458).
 *
 * Quran Foundation's Developer Terms require crediting Quran Foundation
 * and the reciter for recordings streamed from its audio hosts
 * (`download.quranicaudio.com`, `audio.qurancdn.com`).
 * `cdn.islamic.network` is Islamic Network (AlQuran Cloud), a separate
 * provider, and must never be credited to Quran Foundation.
 *
 * Exact-hostname matching only: look-alike or unknown hosts return null
 * so the UI shows no provider credit rather than a guessed one. This is
 * attribution only — it does not claim licensing clearance for any audio
 * (see docs/AUDIO-LICENSING.md).
 */

export interface RecitationCredit {
  provider: 'quran-foundation' | 'islamic-network';
  en: string;
  bn: string;
}

const QURAN_FOUNDATION_HOSTS = new Set([
  'download.quranicaudio.com',
  'audio.qurancdn.com',
]);

const ISLAMIC_NETWORK_HOST = 'cdn.islamic.network';

export function recitationCreditForAudioUrl(
  audioUrl: string | null | undefined,
): RecitationCredit | null {
  if (!audioUrl) return null;
  let hostname: string;
  try {
    hostname = new URL(audioUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (QURAN_FOUNDATION_HOSTS.has(hostname)) {
    return {
      provider: 'quran-foundation',
      en: 'Recitation by Mishari Alafasy, provided by Quran Foundation.',
      bn: 'তিলাওয়াত: মিশারি আলাফাসি; অডিও সরবরাহ করেছে Quran Foundation।',
    };
  }
  if (hostname === ISLAMIC_NETWORK_HOST) {
    return {
      provider: 'islamic-network',
      en: 'Recitation by Mishari Alafasy, provided by Islamic Network (AlQuran Cloud).',
      bn: 'তিলাওয়াত: মিশারি আলাফাসি; অডিও সরবরাহ করেছে Islamic Network (AlQuran Cloud)।',
    };
  }
  return null;
}
