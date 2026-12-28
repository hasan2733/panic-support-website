// @ts-expect-error node builtins have no types in this project
import { existsSync, readFileSync, statSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bnLearningAudioSrc, bnMeditationAudioSrc, bnTechniqueAudioSrc, enMeditationAudioSrc } from './bnAudio';
import { MEDITATIONS } from './meditations';
import { BOOK_RECS, LEARNING_RESOURCES, bookToReaderDocument, resourceToReaderDocument } from './learning';
import { MEDITATIONS_BN } from './meditationsBn';
import { TECHNIQUES } from './techniques';

describe('pre-generated Bangla audio files', () => {
  it('every meditation paragraph has an MP3 on disk', () => {
    for (const [id, bn] of Object.entries(MEDITATIONS_BN)) {
      bn.transcript.forEach((_, idx) => {
        const file = join((globalThis as unknown as { process: { cwd(): string } }).process.cwd(), 'public', bnMeditationAudioSrc(id, idx));
        expect(existsSync(file), file).toBe(true);
        expect(statSync(file).size).toBeGreaterThan(1000);
        const head = atob(readFileSync(file, 'utf8').replace(/\s+/g, '').slice(0, 8));
        // MP3: ID3 tag or raw frame sync
        expect(head.startsWith('ID3') || (head.charCodeAt(0) === 0xff && (head.charCodeAt(1) & 0xe0) === 0xe0)).toBe(true);
      });
    }
  });
  it('every Bangla Learning paragraph (resources + books) has an MP3 on disk', () => {
    const docs = [
      ...LEARNING_RESOURCES.map(resourceToReaderDocument),
      ...BOOK_RECS.map(bookToReaderDocument),
    ];
    for (const doc of docs) {
      for (const sec of doc.sections) {
        if (!sec.paragraphsBn.length) continue;
        for (let idx = -1; idx < sec.paragraphsBn.length; idx += 1) {
          const file = join((globalThis as unknown as { process: { cwd(): string } }).process.cwd(), 'public', bnLearningAudioSrc(doc.id, sec.id, idx));
          expect(existsSync(file), file).toBe(true);
          expect(statSync(file).size).toBeGreaterThan(1000);
        }
      }
    }
  });
  it('every technique step has an MP3 on disk', () => {
    for (const t of TECHNIQUES) {
      t.stepsBn.forEach((_, idx) => {
        const file = join((globalThis as unknown as { process: { cwd(): string } }).process.cwd(), 'public', bnTechniqueAudioSrc(t.id, idx));
        expect(existsSync(file), file).toBe(true);
        expect(statSync(file).size).toBeGreaterThan(1000);
      });
    }
  });
  it('every English meditation paragraph has an MP3 on disk', () => {
    for (const m of MEDITATIONS) {
      m.transcript.forEach((_, idx) => {
        const file = join((globalThis as unknown as { process: { cwd(): string } }).process.cwd(), 'public', enMeditationAudioSrc(m.id, idx));
        expect(existsSync(file), file).toBe(true);
        expect(statSync(file).size).toBeGreaterThan(1000);
        const head = atob(readFileSync(file, 'utf8').replace(/\s+/g, '').slice(0, 8));
        expect(head.startsWith('ID3') || (head.charCodeAt(0) === 0xff && (head.charCodeAt(1) & 0xe0) === 0xe0)).toBe(true);
      });
    }
  });
  it('hosting CSP allows blob: media (player decodes .mp3.b64 into a blob URL)', () => {
    const cwd = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();
    const firebase = readFileSync(join(cwd, 'firebase.json'), 'utf8');
    const mediaSrc = firebase.match(/media-src[^;"]*/)?.[0] ?? '';
    expect(mediaSrc).toContain('blob:');
  });

});
