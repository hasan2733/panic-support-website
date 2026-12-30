/**
 * Translation-coverage CI gate (#385).
 *
 * Parses `en` and `bn` dictionaries in `src/i18n/LanguageContext.tsx` using
 * TypeScript's AST parser (zero regex fragility, zero new dependencies) and
 * fails CI on:
 * - Missing `bn` key (unless explicitly listed in `missingBnAllowed`)
 * - Orphan `bn` key not defined in `en`
 * - Empty / whitespace-only values
 * - Placeholder mismatch (simple `{var}` and ICU `{var, plural|select, ...}`)
 * - Untranslated `bn` string identical to `en` (unless explicitly listed in
 *   `sameInBothAllowed` with a reason, e.g. brand names or technical acronyms)
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONTEXT_PATH = resolve(
  __dirname,
  '../src/i18n/LanguageContext.tsx',
);
const DEFAULT_ALLOWLIST_PATH = resolve(__dirname, 'i18n-allowlist.json');

/** Extract top-level `{var}` and ICU `{var, plural|select, ...}` names. */
export function extractPlaceholders(text) {
  const names = new Set();
  const walk = (s) => {
    let i = 0;
    while (i < s.length) {
      if (s[i] !== '{') {
        i += 1;
        continue;
      }
      let depth = 0;
      let close = -1;
      for (let j = i; j < s.length; j += 1) {
        if (s[j] === '{') depth += 1;
        else if (s[j] === '}') {
          depth -= 1;
          if (depth === 0) {
            close = j;
            break;
          }
        }
      }
      if (close < 0) break;
      const inner = s.slice(i + 1, close);
      const icu = inner.match(/^\s*([A-Za-z0-9_]+)\s*,\s*(?:plural|select)\s*,([\s\S]*)$/);
      if (icu) {
        names.add(icu[1]);
        // Recurse into each branch body for nested placeholders.
        const body = icu[2];
        let k = 0;
        while (k < body.length) {
          if (body[k] !== '{') {
            k += 1;
            continue;
          }
          let d = 0;
          let c = -1;
          for (let m = k; m < body.length; m += 1) {
            if (body[m] === '{') d += 1;
            else if (body[m] === '}') {
              d -= 1;
              if (d === 0) {
                c = m;
                break;
              }
            }
          }
          if (c < 0) break;
          walk(body.slice(k + 1, c));
          k = c + 1;
        }
      } else {
        const simple = inner.trim();
        if (/^[A-Za-z0-9_]+$/.test(simple)) names.add(simple);
      }
      i = close + 1;
    }
  };
  walk(text);
  return [...names].sort();
}

function readStringLiteralMap(objExpr) {
  const map = {};
  for (const prop of objExpr.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    let key;
    if (ts.isStringLiteral(prop.name) || ts.isNoSubstitutionTemplateLiteral(prop.name)) {
      key = prop.name.text;
    } else if (ts.isIdentifier(prop.name)) {
      key = prop.name.text;
    } else {
      continue;
    }
    if (
      ts.isStringLiteral(prop.initializer) ||
      ts.isNoSubstitutionTemplateLiteral(prop.initializer)
    ) {
      map[key] = prop.initializer.text;
    }
  }
  return map;
}

function unwrapObjectLiteral(expr) {
  let current = expr;
  while (
    current &&
    (ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isParenthesizedExpression(current))
  ) {
    current = current.expression;
  }
  return current && ts.isObjectLiteralExpression(current) ? current : null;
}

export function extractDictionaries(sourceText, fileName = 'LanguageContext.tsx') {
  const sf = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let en = null;
  let bn = null;
  ts.forEachChild(sf, (node) => {
    if (!ts.isVariableStatement(node)) return;
    for (const decl of node.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
      const obj = unwrapObjectLiteral(decl.initializer);
      if (!obj) continue;
      if (decl.name.text === 'en') en = readStringLiteralMap(obj);
      if (decl.name.text === 'bn') bn = readStringLiteralMap(obj);
    }
  });
  if (!en || !bn) {
    throw new Error('Could not find `en` and `bn` dictionary objects in LanguageContext.tsx');
  }
  return { en, bn };
}

function isPureSymbolOrPlaceholder(text) {
  const stripped = text.replace(/\{[^}]+\}/g, '').replace(/[\d\s.,:;!?·—–\-/()+%#…'"“”‘’]+/g, '');
  return stripped.length === 0;
}

/**
 * Extract the `DICT_KEYS` set literal from `bnLatn.ts`: the core-screen
 * dictionary keys that have a Roman Bangla rendering. Used to measure
 * Roman coverage without forcing every app string to be Roman.
 */
export function extractRomanKeys(sourceText, fileName = 'bnLatn.ts') {
  const sf = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const keys = new Set();
  ts.forEachChild(sf, (node) => {
    if (!ts.isVariableStatement(node)) return;
    for (const decl of node.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || decl.name.text !== 'DICT_KEYS') continue;
      let init = decl.initializer;
      if (init && ts.isNewExpression(init)) {
        const [arg] = init.arguments ?? [];
        if (arg && ts.isArrayLiteralExpression(arg)) {
          for (const el of arg.elements) {
            if (ts.isStringLiteral(el) || ts.isNoSubstitutionTemplateLiteral(el)) {
              keys.add(el.text);
            }
          }
        }
      }
    }
  });
  return keys;
}

/**
 * Roman coverage for core screens: of the core dictionary keys, how many
 * resolve to Roman text (they have a Bangla source the engine romanises).
 * Reported as a count + percent, never enforced at 100%.
 */
export function checkRomanCoverage(en, bn, romanKeys) {
  const coreKeys = [...romanKeys].filter((key) => key in en);
  const covered = coreKeys.filter(
    (key) => typeof bn[key] === 'string' && bn[key].trim().length > 0,
  );
  const total = Object.keys(en).length;
  const percent = coreKeys.length
    ? Math.round((covered.length / coreKeys.length) * 1000) / 10
    : 0;
  return {
    coreCount: coreKeys.length,
    covered: covered.length,
    percent,
    totalKeys: total,
    overallPercent: total ? Math.round((covered.length / total) * 1000) / 10 : 0,
  };
}

export function checkI18nParity(en, bn, allowlist = {}) {
  const missingBnAllowed = allowlist.missingBnAllowed ?? {};
  const sameInBothAllowed = allowlist.sameInBothAllowed ?? {};
  const issues = [];
  let allowlisted = 0;

  const enKeys = Object.keys(en);
  const bnKeys = Object.keys(bn);

  for (const key of enKeys) {
    const enVal = en[key];
    if (typeof enVal !== 'string' || !enVal.trim()) {
      issues.push({ kind: 'empty-en', key, message: `Empty English value for "${key}"` });
      continue;
    }
    if (!(key in bn)) {
      if (key in missingBnAllowed) {
        allowlisted += 1;
        continue;
      }
      issues.push({
        kind: 'missing-bn',
        key,
        message: `Missing Bangla translation for "${key}" (EN: ${JSON.stringify(enVal)})`,
      });
      continue;
    }
    const bnVal = bn[key];
    if (typeof bnVal !== 'string' || !bnVal.trim()) {
      issues.push({ kind: 'empty-bn', key, message: `Empty Bangla value for "${key}"` });
      continue;
    }
    const enVars = extractPlaceholders(enVal);
    const bnVars = extractPlaceholders(bnVal);
    if (enVars.join(',') !== bnVars.join(',')) {
      issues.push({
        kind: 'placeholder-mismatch',
        key,
        message: `Placeholder mismatch for "${key}": EN=[${enVars.join(', ')}] vs BN=[${bnVars.join(', ')}]`,
      });
    }
    if (bnVal === enVal && !isPureSymbolOrPlaceholder(enVal)) {
      if (key in sameInBothAllowed) {
        allowlisted += 1;
      } else {
        issues.push({
          kind: 'untranslated',
          key,
          message: `Untranslated Bangla string identical to EN for "${key}": ${JSON.stringify(enVal)}`,
        });
      }
    }
  }

  for (const key of bnKeys) {
    if (!(key in en)) {
      issues.push({
        kind: 'extra-bn',
        key,
        message: `Orphan Bangla key "${key}" does not exist in EN`,
      });
    }
  }

  return {
    ok: issues.length === 0,
    enCount: enKeys.length,
    bnCount: bnKeys.length,
    allowlisted,
    issues,
  };
}

export function formatI18nReport(result, roman) {
  const lines = [];
  if (result.ok) {
    lines.push(
      `ok   i18n parity: ${result.enCount} EN keys, ${result.bnCount} BN keys, ${result.allowlisted} allowlisted, 0 issues`,
    );
  } else {
    lines.push(
      `FAIL i18n parity: ${result.issues.length} issue(s) across ${result.enCount} EN / ${result.bnCount} BN keys`,
    );
    for (const issue of result.issues) {
      lines.push(`  [${issue.kind}] ${issue.message}`);
    }
  }
  if (roman) {
    lines.push(
      `info roman coverage: ${roman.covered}/${roman.coreCount} core-screen keys (${roman.percent}%), ${roman.covered}/${roman.totalKeys} all keys (${roman.overallPercent}%) — measured, not required to be 100%`,
    );
  }
  return lines.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const contextPath = process.argv[2] ? resolve(process.argv[2]) : DEFAULT_CONTEXT_PATH;
  const allowlistPath = process.argv[3] ? resolve(process.argv[3]) : DEFAULT_ALLOWLIST_PATH;
  const romanPath = resolve(__dirname, '../src/i18n/bnLatn.ts');
  const { en, bn } = extractDictionaries(readFileSync(contextPath, 'utf8'), contextPath);
  const allowlist = JSON.parse(readFileSync(allowlistPath, 'utf8'));
  const result = checkI18nParity(en, bn, allowlist);
  let roman = null;
  try {
    const romanKeys = extractRomanKeys(readFileSync(romanPath, 'utf8'), romanPath);
    roman = checkRomanCoverage(en, bn, romanKeys);
  } catch {
    // bnLatn.ts missing: skip the Roman coverage line, parity still gates.
  }
  console.log(formatI18nReport(result, roman));
  if (!result.ok) process.exitCode = 1;
}
