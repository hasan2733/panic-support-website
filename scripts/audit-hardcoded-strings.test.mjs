// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  formatAuditReport,
  isCodeLike,
  scanText,
} from './audit-hardcoded-strings.mjs';

describe('hard-coded string audit (#451)', () => {
  it('finds JSX text and literal attributes, ignores tr() strings', () => {
    const hits = scanText(
      'src/components/Example.tsx',
      [
        'export const A = () => <p>Hello there</p>;',
        'export const B = () => <p>{tr("Hello", "হ্যালো")}</p>;',
        'export const C = () => <input placeholder="Your name" aria-label={tr("Name", "নাম")} />;',
      ].join('\n'),
    );
    expect(hits).toEqual([
      { file: 'src/components/Example.tsx', line: 1, kind: 'jsx-text', text: 'Hello there' },
      { file: 'src/components/Example.tsx', line: 3, kind: 'placeholder', text: 'Your name' },
    ]);
  });

  it('ignores code tokens and honours the allowlist with reasons', () => {
    expect(isCodeLike('Promise')).toBe(true);
    expect(isCodeLike('items.length &&')).toBe(true);
    const hits = scanText(
      'src/components/Example.tsx',
      '<p>Panic Support</p>\n<input placeholder="name@example.com" />',
      [
        { file: 'src/components/Example.tsx', text: 'Panic Support', reason: 'Brand name' },
        { file: 'src/components/Example.tsx', text: 'name@example.com', reason: 'Example format' },
      ],
    );
    expect(hits).toEqual([]);
  });

  it('report is deterministic, grouped by file with counts', () => {
    const report = formatAuditReport(
      [
        { file: 'src/b.tsx', line: 2, kind: 'jsx-text', text: 'Beta' },
        { file: 'src/a.tsx', line: 5, kind: 'title', text: 'Alpha' },
        { file: 'src/a.tsx', line: 1, kind: 'jsx-text', text: 'First' },
      ],
      2,
    );
    expect(report).toContain('Total: 3 hard-coded string(s) in 2 file(s); 2 allowlist entries.');
    expect(report.indexOf('## src/a.tsx (2)')).toBeLessThan(report.indexOf('## src/b.tsx (1)'));
    expect(report.indexOf('src/a.tsx:1')).toBeLessThan(report.indexOf('src/a.tsx:5'));
  });
});
