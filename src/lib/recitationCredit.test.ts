// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recitationCreditForAudioUrl } from './recitationCredit';

describe('recitationCreditForAudioUrl (#458)', () => {
  it.each([
    'https://download.quranicaudio.com/qdc/mishari_al_afasy/murattal/94.mp3',
    'https://audio.qurancdn.com/Alafasy/mp3/002255.mp3',
  ])('credits Quran Foundation and the reciter for %s', (url) => {
    const credit = recitationCreditForAudioUrl(url);
    expect(credit?.provider).toBe('quran-foundation');
    expect(credit?.en).toContain('Mishari Alafasy');
    expect(credit?.en).toContain('Quran Foundation');
    expect(credit?.bn).toContain('মিশারি আলাফাসি');
    expect(credit?.bn).toContain('Quran Foundation');
  });

  it('credits Islamic Network separately, never Quran Foundation', () => {
    const credit = recitationCreditForAudioUrl(
      'https://cdn.islamic.network/quran/audio/128/ar.alafasy/6095.mp3',
    );
    expect(credit?.provider).toBe('islamic-network');
    expect(credit?.en).toContain('Mishari Alafasy');
    expect(credit?.en).toContain('Islamic Network (AlQuran Cloud)');
    expect(credit?.en).not.toContain('Quran Foundation');
    expect(credit?.bn).toContain('মিশারি আলাফাসি');
    expect(credit?.bn).toContain('Islamic Network (AlQuran Cloud)');
    expect(credit?.bn).not.toContain('Quran Foundation');
  });

  it.each([
    undefined,
    null,
    '',
    'not a url',
    'https://example.com/recitation.mp3',
    'https://download.quranicaudio.com.evil.example/94.mp3',
    'https://evil-download.quranicaudio.com/94.mp3',
    'https://cdn.islamic.network.evil.example/6095.mp3',
  ])('returns no guessed provider credit for %s', (url) => {
    expect(recitationCreditForAudioUrl(url)).toBeNull();
  });

  it('shows a host-derived credit at all five Faith Corner players', () => {
    const source = readFileSync(
      resolve('src/components/FaithCorner.tsx'),
      'utf8',
    );
    // QuranCard, timed spotlight, Ash-Sharh, Dua Yunus, Ism-e-Azam.
    expect(source.match(/<audio/g)).toHaveLength(5);
    expect(source.match(/<RecitationCreditLine/g)).toHaveLength(5);
    // No player keeps a hard-coded reciter-only credit.
    expect(source).not.toContain('Arabic recitation by Mishari Alafasy');
    expect(source).not.toContain('Arabic Qur’an recitation by Mishari');
  });
});
