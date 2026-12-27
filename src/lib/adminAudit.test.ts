import { describe, expect, it } from 'vitest';
import {
  computeContentDiff,
  detectContentConflict,
  hashActorEmail,
  inferContentAction,
  nextVersionNumber,
  toSiteContentSnapshot,
  truncateDiffValue,
  versionReasonFromAction,
} from './adminAudit';

describe('adminAudit helpers (#382)', () => {
  it('hashes actor emails deterministically without storing raw email', async () => {
    const h1 = await hashActorEmail('  MOD@Example.com ');
    const h2 = await hashActorEmail('mod@example.com');
    expect(h1).toBe(h2);
    expect(h1).not.toContain('mod@example.com');
    expect(h1.length).toBeGreaterThanOrEqual(16);
    expect(await hashActorEmail('')).toBe('unknown');
  });

  it('truncates long diff values cleanly', () => {
    const long = 'a'.repeat(260);
    const out = truncateDiffValue(long);
    expect(out.length).toBe(200);
    expect(out.endsWith('…')).toBe(true);
  });

  it('computes field-level diffs and infers audit action accurately', () => {
    const before = toSiteContentSnapshot({
      section: 'practice',
      title: 'Calm breath',
      subtitle: 'Step 1',
      body: 'In 4 out 6',
      reference: '5 min',
      sourceUrl: '',
      published: false,
    });
    const published = { ...before, published: true };
    const edited = { ...published, body: 'In 4 out 8' };

    expect(inferContentAction(true, null, before)).toBe('content.create');
    expect(inferContentAction(false, before, published)).toBe('content.publish');
    expect(inferContentAction(false, published, before)).toBe('content.unpublish');
    expect(inferContentAction(false, published, edited)).toBe('content.update');
    expect(inferContentAction(false, edited, published, true)).toBe('content.rollback');

    expect(computeContentDiff(published, edited)).toEqual([
      { field: 'body', before: 'In 4 out 6', after: 'In 4 out 8' },
    ]);
    expect(versionReasonFromAction('content.rollback')).toBe('rollback');
    expect(versionReasonFromAction('content.publish')).toBe('publish');
  });

  it('detects changes past char 200 of a long body (full compare, truncated storage)', () => {
    const longBody = `${'x'.repeat(300)} original ending`;
    const before = toSiteContentSnapshot({
      section: 'practice',
      title: 'Long note',
      subtitle: '',
      body: longBody,
      reference: '',
      sourceUrl: '',
      published: true,
    });
    const after = { ...before, body: `${'x'.repeat(300)} edited ending` };

    const diff = computeContentDiff(before, after);
    expect(diff).toHaveLength(1);
    expect(diff[0].field).toBe('body');
    // Stored/displayed values stay truncated to the diff budget.
    expect(diff[0].before.length).toBeLessThanOrEqual(200);
    expect(diff[0].after.length).toBeLessThanOrEqual(200);
    // A tail-only edit is a content update, never a bare publish toggle.
    expect(
      inferContentAction(false, { ...before, published: false }, after),
    ).toBe('content.update');
  });

  it('advances version numbers monotonically and detects edit conflicts', () => {
    expect(nextVersionNumber([], undefined)).toBe(1);
    expect(nextVersionNumber([{ version: 1 }, { version: 4 }], 2)).toBe(5);
    expect(nextVersionNumber([], 3)).toBe(4);

    expect(detectContentConflict(100, undefined)).toBe(false);
    expect(detectContentConflict(100, 100)).toBe(false);
    expect(detectContentConflict(200, 100)).toBe(true);
    expect(detectContentConflict(undefined, 100)).toBe(true);
  });
});
