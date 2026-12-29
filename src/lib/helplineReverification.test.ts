// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PREDEFINED_HELPLINES } from '../data/helplines';
import {
  HELPLINE_STALE_AFTER_DAYS,
  nextHelplineReverificationDue,
} from './emergencyContacts';

interface CorpusChunk {
  id: string;
  category: string;
  source: string;
  last_verified: string;
}

const corpus = JSON.parse(
  readFileSync(
    join(
      (globalThis as unknown as { process: { cwd(): string } }).process.cwd(),
      'public/companion/corpus.json',
    ),
    'utf8',
  ),
) as CorpusChunk[];

describe('90-day helpline re-verification (#565)', () => {
  it('expires helpline provenance after 90 days, not 180', () => {
    expect(HELPLINE_STALE_AFTER_DAYS).toBe(90);
    expect(nextHelplineReverificationDue('2026-12-28')).toBe('2027-03-28');
    expect(nextHelplineReverificationDue('2026-12-26')).toBe('2027-03-26');
    expect(nextHelplineReverificationDue('not-a-date')).toBeNull();
  });

  it('has a due date and source for every predefined line', () => {
    for (const helpline of PREDEFINED_HELPLINES) {
      expect(helpline.sourceUrl, helpline.id).toMatch(/^https:\/\//);
      expect(
        nextHelplineReverificationDue(helpline.verifiedOn),
        helpline.id,
      ).not.toBeNull();
    }
  });

  it('covers every EN/BN helpline chunk in the shipped companion corpus', () => {
    const chunks = corpus.filter((c) => c.category === 'helpline');
    expect(chunks).toHaveLength(PREDEFINED_HELPLINES.length * 2);

    for (const helpline of PREDEFINED_HELPLINES) {
      for (const language of ['en', 'bn'] as const) {
        const id = `help-${helpline.id}-${language}`;
        const chunk = chunks.find((c) => c.id === id);
        expect(chunk, id).toBeDefined();
        expect(chunk?.source).toBe(`src/data/helplines.ts#${helpline.id}`);
        expect(chunk?.last_verified).toBe(helpline.verifiedOn);
      }
    }
  });
});
