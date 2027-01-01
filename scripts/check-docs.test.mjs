// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  checkDocs,
  collectDocPaths,
  formatDocsReport,
  headingSlugs,
  validateAllowlist,
} from './check-docs.mjs';

const scripts = ['test', 'build', 'check:bundle'];
const repoFiles = new Set([
  'README.md',
  'CONTRIBUTING.md',
  'docs',
  'docs/guide.md',
  'src',
  'src/app.ts',
  'scripts',
  'scripts/check-docs.mjs',
]);

const run = (docs, options = {}) =>
  checkDocs({
    docs,
    exists: (path) => repoFiles.has(path),
    scripts,
    allowlist: options.allowlist ?? [],
    read: options.read,
  });

const rules = (result) => result.issues.map((issue) => issue.rule);

describe('docs drift check', () => {
  it('passes a clean README', () => {
    const result = run([
      {
        path: 'README.md',
        content: [
          '# Panic Support',
          '',
          'Read the [guide](docs/guide.md#install) and `src/app.ts`.',
          'Run `npm run check:bundle` before a pull request.',
          '',
          'Call **999** first in immediate danger, then Kaan Pete Roi',
          '09612-119911 (daily 3pm–3am; a normal call charge may apply).',
          '',
        ].join('\n'),
      },
      { path: 'docs/guide.md', content: '# Install\n' },
    ]);
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
    expect(formatDocsReport(result)).toContain('ok   docs drift');
  });

  it('fails a broken relative link and names the file, line and fix', () => {
    const result = run([
      { path: 'README.md', content: '# Docs\n\nSee [setup](docs/missing.md).\n' },
    ]);
    expect(result.ok).toBe(false);
    expect(result.issues[0]).toMatchObject({
      rule: 'broken-link',
      file: 'README.md',
      line: 3,
    });
    const report = formatDocsReport(result);
    expect(report).toContain('README.md:3 [broken-link]');
    expect(report).toContain('fix: create `docs/missing.md`');
  });

  it('fails a missing anchor in the same file and in another doc', () => {
    const sameFile = run([{ path: 'README.md', content: '[top](#nope)\n' }]);
    expect(rules(sameFile)).toEqual(['missing-anchor']);
    expect(formatDocsReport(sameFile)).toContain('Anchor `#nope` not found');

    const otherFile = run([
      { path: 'README.md', content: '[install](docs/guide.md#installation)\n' },
      { path: 'docs/guide.md', content: '# Install\n\n## Setup\n' },
    ]);
    expect(rules(otherFile)).toEqual(['missing-anchor']);
    expect(formatDocsReport(otherFile)).toContain('docs/guide.md');

    const fixed = run([
      { path: 'README.md', content: '[install](docs/guide.md#setup)\n' },
      { path: 'docs/guide.md', content: '# Install\n\n## Setup\n' },
    ]);
    expect(fixed.ok).toBe(true);
  });

  it('fails an npm script that package.json does not define', () => {
    const result = run([
      { path: 'CONTRIBUTING.md', content: 'Run `npm run check:docs` locally.\n' },
    ]);
    expect(rules(result)).toEqual(['unknown-npm-script']);
    expect(formatDocsReport(result)).toContain('`npm run check:docs` is not defined');

    expect(
      run([{ path: 'CONTRIBUTING.md', content: 'Run `npm run build` then `npm test`.\n' }])
        .ok,
    ).toBe(true);
  });

  it('fails a backticked repo path that does not exist', () => {
    const result = run([
      { path: 'README.md', content: 'The rules live in `src/rules.ts`.\n' },
    ]);
    expect(rules(result)).toEqual(['missing-path']);
    expect(formatDocsReport(result)).toContain('`src/rules.ts` does not exist');

    expect(run([{ path: 'README.md', content: 'See `src/app.ts` and `docs/`.\n' }]).ok).toBe(
      true,
    );
  });

  it('does not treat branch names, routes or template paths as repo paths', () => {
    const result = run([
      {
        path: 'CONTRIBUTING.md',
        content: [
          'Branch from `main` (e.g., `docs/contributing-guide`).',
          'Open `/?panic=1` and `users/{uid}/dailyCheckins/{date}`.',
        ].join('\n'),
      },
    ]);
    expect(result.issues).toEqual([]);
  });

  it('does not fetch or check external links', () => {
    const result = run([
      {
        path: 'README.md',
        content: '[source](https://example.com/not-there) and <https://example.com>\n',
      },
    ]);
    expect(result.ok).toBe(true);
  });

  it.each([
    ['wrong hours', 'Kaan Pete Roi 09612-119911 (daily 10am–6pm).', 'crisis-hours'],
    ['described as 24/7', 'Kaan Pete Roi 09612-119911 is open 24/7.', 'crisis-availability'],
    ['described as free', 'Kaan Pete Roi 09612-119911 is a free call.', 'crisis-availability'],
    ['wrong number', 'Kaan Pete Roi 01712345678, daily 3pm–3am.', 'crisis-number'],
    ['999 not first', 'Kaan Pete Roi 09612-119911, then 999.', 'crisis-order'],
  ])('fails Kaan Pete Roi %s', (_label, line, rule) => {
    const result = run([{ path: 'docs/guide.md', content: `${line}\n` }]);
    expect(rules(result)).toContain(rule);
    expect(formatDocsReport(result)).toContain(`[${rule}]`);
  });

  it('accepts the correct crisis facts, including negated free / 24-7', () => {
    const result = run([
      {
        path: 'docs/guide.md',
        content: [
          'Call **999** first in immediate danger (free, 24/7).',
          'Kaan Pete Roi 09612-119911, daily 3pm–3am, not 24/7, never free;',
          'a normal operator call charge may apply.',
        ].join('\n'),
      },
    ]);
    expect(result.issues).toEqual([]);
  });

  it('allows an intentional exception only with a reason', () => {
    const docs = [
      {
        path: 'docs/guide.md',
        content: '- a reply that calls Kaan free or 24/7.\n',
      },
    ];
    expect(run(docs).ok).toBe(false);

    const allowlist = [
      {
        file: 'docs/guide.md',
        rule: 'crisis-availability',
        match: 'a reply that calls Kaan free or 24/7',
        reason: 'Negative control: the scorer rejects this reply.',
      },
    ];
    const allowed = run(docs, { allowlist });
    expect(allowed.ok).toBe(true);
    expect(allowed.allowlisted).toBe(2);

    expect(() =>
      validateAllowlist([{ file: 'docs/guide.md', rule: 'crisis-availability', match: 'x' }]),
    ).toThrow(/reason/);
    expect(() =>
      validateAllowlist([{ file: 'docs/guide.md', rule: 'not-a-rule', match: 'x', reason: 'y' }]),
    ).toThrow(/unknown rule/);
  });

  it('ignores links inside fenced code blocks', () => {
    const result = run([
      { path: 'README.md', content: '```md\n[example](docs/nowhere.md)\n```\n' },
    ]);
    expect(result.ok).toBe(true);
  });

  it('builds GitHub-style heading anchors', () => {
    expect(headingSlugs('# Setup\n\n## Run `npm test`\n\n### Setup\n')).toEqual([
      'setup',
      'run-npm-test',
      'setup-1',
    ]);
  });

  it('reads the real docs in scope', () => {
    const paths = collectDocPaths();
    expect(paths).toContain('README.md');
    expect(paths).toContain('CONTRIBUTING.md');
    expect(paths).toContain('docs/AUDIO-LICENSING.md');
    expect(paths.every((path) => path.endsWith('.md'))).toBe(true);
  });

  it('fails when a guide is missing from the documentation index', () => {
    const result = run([
      { path: 'docs/README.md', content: '- [Guide](guide.md)\n' },
      { path: 'docs/guide.md', content: '# Guide\n' },
      { path: 'docs/missing.md', content: '# Missing\n' },
    ]);
    expect(result.ok).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        rule: 'docs-index',
        message: 'Guide `docs/missing.md` is missing from the documentation index',
      }),
    );
  });
});
