/**
 * Docs-drift CI gate (#504).
 *
 * Fails when the contributor docs disagree with the repository or with the
 * crisis facts:
 * - a relative Markdown link or `#anchor` does not resolve
 * - an `npm run <script>` named in docs is missing from package.json
 * - a backticked repo path in README/CONTRIBUTING does not exist
 * - 999 is not first, or Kaan Pete Roi is given a wrong number/hours or is
 *   called free / 24-7
 *
 * Dependency-free and offline: no network calls, external URLs are never
 * fetched. Intentional exceptions live in scripts/docs-allowlist.json, and
 * every entry needs a reason.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWLIST_PATH = resolve(ROOT, 'scripts/docs-allowlist.json');

const CRISIS_NUMBER = '09612-119911';
const CRISIS_HOURS = '3pm–3am';

export const RULES = new Set([
  'broken-link',
  'missing-anchor',
  'unknown-npm-script',
  'missing-path',
  'crisis-order',
  'crisis-number',
  'crisis-hours',
  'crisis-availability',
  'docs-index',
]);

/** Repo-relative paths of every doc this check reads, in a stable order. */
export function collectDocPaths(root = ROOT) {
  const paths = ['README.md', 'CONTRIBUTING.md'];
  const markdown = (dir) => {
    let entries;
    try {
      entries = readdirSync(resolve(root, dir), { withFileTypes: true });
    } catch {
      return [];
    }
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
      .map((entry) => `${dir}/${entry.name}`)
      .sort();
  };
  paths.push(...markdown('docs'), ...markdown('.github'), ...markdown('.github/ISSUE_TEMPLATE'));
  return paths;
}

function slugify(heading) {
  return heading
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

/** GitHub-style anchor ids for the headings outside fenced code. */
export function headingSlugs(markdown) {
  const slugs = [];
  const seen = new Map();
  let inFence = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const heading = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!heading) continue;
    const base = slugify(heading[1]);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    slugs.push(count === 0 ? base : `${base}-${count}`);
  }
  return slugs;
}

function eachLineOutsideFences(content, visit) {
  let inFence = false;
  content.split(/\r?\n/).forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (!inFence) visit(line, index + 1);
  });
}

const LINK = /!?\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
const LINK_DEFINITION = /^\s{0,3}\[[^\]]+\]:\s*(\S+)/;
const NPM_RUN = /\bnpm\s+run\s+([A-Za-z0-9:@._-]+)/g;
const INLINE_CODE = /`([^`\n]+)`/g;
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

function splitAnchor(target) {
  const hash = target.indexOf('#');
  if (hash === -1) return { path: target, anchor: '' };
  return { path: target.slice(0, hash), anchor: target.slice(hash + 1) };
}

function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function joinPath(fromFile, target) {
  const base = fromFile.includes('/') ? fromFile.slice(0, fromFile.lastIndexOf('/')) : '';
  const parts = `${base}/${target}`.split('/');
  const stack = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/');
}

function anchorsFor(file, ctx) {
  if (!file.endsWith('.md')) return null;
  const content = ctx.docs.get(file) ?? ctx.read?.(file) ?? null;
  if (content === null) return null;
  return new Set(headingSlugs(content));
}

function checkLinks(file, content, ctx, issues) {
  const report = (rule, line, message, expected) =>
    issues.push({ rule, file, line, message, expected });

  const visit = (target, line) => {
    if (SCHEME.test(target)) return;
    const { path: rawPath, anchor } = splitAnchor(target);
    const path = decode(rawPath);
    const anchorId = decode(anchor).toLowerCase();
    const targetFile = path === '' ? file : joinPath(file, path);

    if (path !== '' && !ctx.exists(targetFile.replace(/\/+$/, ''))) {
      report(
        'broken-link',
        line,
        `Link target \`${target}\` does not exist`,
        `create \`${targetFile}\` or correct the relative path`,
      );
      return;
    }
    if (!anchorId) return;
    const anchors = anchorsFor(targetFile, ctx);
    if (anchors && !anchors.has(anchorId)) {
      report(
        'missing-anchor',
        line,
        `Anchor \`#${anchor}\` not found in \`${targetFile}\``,
        `link to an existing heading in \`${targetFile}\` or add that heading`,
      );
    }
  };

  eachLineOutsideFences(content, (line, lineNumber) => {
    for (const match of line.matchAll(LINK)) {
      visit(match[1].replace(/^<|>$/g, ''), lineNumber);
    }
    const definition = LINK_DEFINITION.exec(line);
    if (definition) visit(definition[1].replace(/^<|>$/g, ''), lineNumber);
  });
}

function checkNpmScripts(file, content, ctx, issues) {
  content.split(/\r?\n/).forEach((line, index) => {
    for (const match of line.matchAll(NPM_RUN)) {
      const name = match[1];
      if (ctx.scripts.has(name)) continue;
      issues.push({
        rule: 'unknown-npm-script',
        file,
        line: index + 1,
        message: `\`npm run ${name}\` is not defined in package.json`,
        expected: `use an existing script or add "${name}" to package.json "scripts"`,
      });
    }
  });
}

const PATH_TOKEN = /^(?:\.\/)?(?:[A-Za-z0-9_.@-]+\/)+[A-Za-z0-9_.@-]*$/;
const HAS_EXTENSION = /\.[A-Za-z0-9]{1,8}$/;

function repoPathCandidate(token, ctx) {
  if (!PATH_TOKEN.test(token)) return null;
  const trimmed = token.replace(/\/+$/, '');
  if (!ctx.exists(trimmed.split('/')[0])) return null;
  if (token.endsWith('/') || HAS_EXTENSION.test(trimmed)) return trimmed;
  return null;
}

function checkBacktickedPaths(file, content, ctx, issues) {
  content.split(/\r?\n/).forEach((line, index) => {
    for (const match of line.matchAll(INLINE_CODE)) {
      const candidate = repoPathCandidate(match[1].trim(), ctx);
      if (!candidate || ctx.exists(candidate)) continue;
      issues.push({
        rule: 'missing-path',
        file,
        line: index + 1,
        message: `Referenced path \`${candidate}\` does not exist`,
        expected: `create \`${candidate}\` or correct the path`,
      });
    }
  });
}

function checkDocsIndex(docs, issues) {
  const index = docs.find((doc) => doc.path === 'docs/README.md');
  if (!index) return;
  const listed = new Set(
    [...index.content.matchAll(/\]\(([^)#]+\.md)(?:#[^)]+)?\)/g)].map(
      (match) => `docs/${match[1]}`,
    ),
  );
  for (const doc of docs) {
    if (!doc.path.startsWith('docs/') || doc.path === 'docs/README.md') continue;
    if (listed.has(doc.path)) continue;
    issues.push({
      rule: 'docs-index',
      file: 'docs/README.md',
      line: 1,
      message: `Guide \`${doc.path}\` is missing from the documentation index`,
      expected: `add a link to \`${doc.path}\` in docs/README.md`,
    });
  }
}

const KAAN = /kaan/gi;
const EMERGENCY = /\b999\b/g;
const NEGATION = /\b(?:not|never|no|nor|none|cannot|without)\b|n't\b|non-/i;
const HOURS = /(\d{1,2})\s*(am|pm)\s*[–—−-]+\s*(\d{1,2})\s*(am|pm)/gi;
const PHONE = /(?<![\w-])(?:\+?88[\s-]?)?(?:0[\d\s-]{6,}\d|1\d{4,})(?![\w-])/g;
const FREE = /\bfree\b/gi;
const AROUND_THE_CLOCK = /\b24\s*[/-]\s*7\b|\b24\s*(?:hours?|hrs?|h)\b/gi;
const NEGATION_WINDOW = 45;

function normalizeNumber(raw) {
  const digits = raw.replace(/\D/g, '');
  return digits.startsWith('88') && digits.length > 11 ? digits.slice(2) : digits;
}

/** Every "999" and "Kaan" mention on the line, in reading order. */
function mentions(line) {
  const found = [
    ...[...line.matchAll(EMERGENCY)].map((match) => ({ index: match.index, subject: '999' })),
    ...[...line.matchAll(KAAN)].map((match) => ({ index: match.index, subject: 'kaan' })),
  ];
  return found.sort((a, b) => a.index - b.index);
}

/** The helpline a fact belongs to: the nearest named before it, else the next. */
function subjectOf(list, index) {
  const before = list.filter((mention) => mention.index < index);
  if (before.length) return before[before.length - 1];
  return list.find((mention) => mention.index > index) ?? null;
}

/** Look back from the term, but stop at the previous clause or sentence. */
function isNegated(line, termIndex) {
  let from = Math.max(0, termIndex - NEGATION_WINDOW);
  for (const boundary of [';', '|']) {
    from = Math.max(from, line.lastIndexOf(boundary, termIndex - 1) + 1);
  }
  from = Math.max(from, line.lastIndexOf('. ', termIndex - 1) + 2);
  return NEGATION.test(line.slice(from, termIndex));
}

function checkCrisisFacts(file, content, issues) {
  content.split(/\r?\n/).forEach((line, index) => {
    const lineNumber = index + 1;
    const list = mentions(line);
    if (!list.some((mention) => mention.subject === 'kaan')) return;

    const first999 = list.find((mention) => mention.subject === '999');
    const firstKaan = list.find((mention) => mention.subject === 'kaan');
    if (first999 && first999.index > firstKaan.index) {
      issues.push({
        rule: 'crisis-order',
        file,
        line: lineNumber,
        message: 'Kaan Pete Roi is named before 999',
        expected: 'put 999 first for immediate danger, then Kaan Pete Roi',
      });
    }

    const facts = [
      { regex: PHONE, check: checkNumber },
      { regex: HOURS, check: checkHours },
      { regex: FREE, check: checkAvailability },
      { regex: AROUND_THE_CLOCK, check: checkAvailability },
    ];
    for (const fact of facts) {
      for (const match of line.matchAll(fact.regex)) {
        const mention = subjectOf(list, match.index);
        if (mention?.subject !== 'kaan') continue;
        const issue = fact.check(line, match);
        if (issue) issues.push({ ...issue, file, line: lineNumber });
      }
    }
  });
}

function checkNumber(line, match) {
  if (normalizeNumber(match[0]) === normalizeNumber(CRISIS_NUMBER)) return null;
  return {
    rule: 'crisis-number',
    message: `Kaan Pete Roi number is written as \`${match[0].trim()}\``,
    expected: `use ${CRISIS_NUMBER}`,
  };
}

function checkHours(line, match) {
  const written = match[0].replace(/\s+/g, '').toLowerCase().replace(/[–—−]/g, '-');
  if (written === '3pm-3am') return null;
  return {
    rule: 'crisis-hours',
    message: `Kaan Pete Roi hours are written as \`${match[0].trim()}\``,
    expected: `use daily ${CRISIS_HOURS}`,
  };
}

function checkAvailability(line, match) {
  if (isNegated(line, match.index)) return null;
  return {
    rule: 'crisis-availability',
    message: `Kaan Pete Roi described as "${match[0]}"`,
    expected:
      match[0].toLowerCase().includes('free')
        ? 'say a normal call charge may apply, never free'
        : `say daily ${CRISIS_HOURS}, never 24/7`,
  };
}

/** Validate the allowlist, mirroring scripts/i18n-allowlist.json's reason rule. */
export function validateAllowlist(allowlist) {
  const entries = Array.isArray(allowlist) ? allowlist : allowlist?.entries;
  if (!Array.isArray(entries)) {
    throw new Error('docs allowlist must be an object with an "entries" array');
  }
  for (const entry of entries) {
    for (const key of ['file', 'rule', 'match', 'reason']) {
      if (typeof entry?.[key] !== 'string' || !entry[key].trim()) {
        throw new Error(
          `docs allowlist entry needs a non-empty "${key}": ${JSON.stringify(entry)}`,
        );
      }
    }
    if (!RULES.has(entry.rule)) {
      throw new Error(`docs allowlist entry has unknown rule "${entry.rule}"`);
    }
  }
  return entries;
}

function isAllowed(issue, entries) {
  const text = `${issue.message} ${issue.text ?? ''}`;
  return entries.some(
    (entry) =>
      entry.rule === issue.rule &&
      entry.file === issue.file &&
      text.includes(entry.match),
  );
}

/**
 * @param docs array of `{ path, content }`; every in-scope doc, repo-relative
 * @param exists (repo-relative path) => whether the file or directory exists
 * @param read optional (repo-relative path) => content of a doc outside `docs`
 * @param scripts package.json script names
 * @param allowlist validated allowlist entries
 */
export function checkDocs({ docs, exists, read, scripts, allowlist = [] }) {
  const entries = validateAllowlist(allowlist);
  const ctx = {
    docs: new Map(docs.map((doc) => [doc.path, doc.content])),
    exists,
    read,
    scripts: new Set(scripts),
  };
  const issues = [];

  for (const doc of docs) {
    checkLinks(doc.path, doc.content, ctx, issues);
    checkNpmScripts(doc.path, doc.content, ctx, issues);
    checkCrisisFacts(doc.path, doc.content, issues);
    if (doc.path === 'README.md' || doc.path === 'CONTRIBUTING.md') {
      checkBacktickedPaths(doc.path, doc.content, ctx, issues);
    }
  }
  checkDocsIndex(docs, issues);

  const failures = [];
  let allowlisted = 0;
  for (const issue of issues) {
    const lineText = ctx.docs.get(issue.file)?.split(/\r?\n/)[issue.line - 1] ?? '';
    if (isAllowed({ ...issue, text: lineText }, entries)) {
      allowlisted += 1;
      continue;
    }
    failures.push(issue);
  }

  failures.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return { ok: failures.length === 0, filesChecked: docs.length, allowlisted, issues: failures };
}

export function formatDocsReport(result) {
  const lines = [];
  if (result.ok) {
    lines.push(
      `ok   docs drift: ${result.filesChecked} files, 0 issues, ${result.allowlisted} allowlisted`,
    );
    return lines.join('\n');
  }
  lines.push(
    `FAIL docs drift: ${result.issues.length} issue(s) in ${result.filesChecked} files`,
  );
  for (const issue of result.issues) {
    lines.push(`  ${issue.file}:${issue.line} [${issue.rule}] ${issue.message}`);
    lines.push(`      fix: ${issue.expected}`);
  }
  lines.push('  Every entry in scripts/docs-allowlist.json needs a reason.');
  return lines.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
  const paths = collectDocPaths();
  const docs = paths.map((path) => ({
    path,
    content: readFileSync(resolve(ROOT, path), 'utf8'),
  }));
  const result = checkDocs({
    docs,
    exists: (path) => existsSync(resolve(ROOT, path)),
    read: (path) => {
      try {
        return readFileSync(resolve(ROOT, path), 'utf8');
      } catch {
        return null;
      }
    },
    scripts: Object.keys(pkg.scripts ?? {}),
    allowlist: JSON.parse(readFileSync(ALLOWLIST_PATH, 'utf8')),
  });
  console.log(formatDocsReport(result));
  if (!result.ok) process.exitCode = 1;
}
