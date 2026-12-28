/**
 * Lightweight zero-dependency ICU MessageFormat subset (#385).
 *
 * Chosen over `@formatjs/intl-messageformat` (~10-15 kB gz) because the
 * entry bundle budget has ~1.1 kB headroom. Supports:
 * - Simple interpolation: `{name}` (kept verbatim for existing strings).
 * - `plural`: `{count, plural, =0 {none} one {# item} other {# items}}`
 *   using native `Intl.PluralRules` and `#` formatted with locale digits.
 * - `select`: `{role, select, admin {Owner} other {Member}}`
 * - Nested ICU expressions inside plural/select branches.
 */
import type { Language } from './LanguageContext';

export type MessageVars = Record<string, string | number>;

const localeTag = (lang: Language) => (lang === 'bn' ? 'bn-BD' : 'en-GB');

function findClose(src: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseOptions(body: string): Record<string, string> {
  const opts: Record<string, string> = {};
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i])) i += 1;
    if (i >= body.length) break;
    const keyStart = i;
    while (i < body.length && !/[\s{]/.test(body[i])) i += 1;
    const key = body.slice(keyStart, i);
    while (i < body.length && /\s/.test(body[i])) i += 1;
    if (body[i] !== '{') break;
    const close = findClose(body, i);
    if (close < 0) break;
    opts[key] = body.slice(i + 1, close);
    i = close + 1;
  }
  return opts;
}

function render(
  msg: string,
  vars: MessageVars,
  lang: Language,
  hash?: string,
): string {
  let out = '';
  let i = 0;
  while (i < msg.length) {
    const ch = msg[i];
    if (ch === '#' && hash !== undefined) {
      out += hash;
      i += 1;
      continue;
    }
    if (ch !== '{') {
      out += ch;
      i += 1;
      continue;
    }
    const close = findClose(msg, i);
    if (close < 0) {
      out += msg.slice(i);
      break;
    }
    const inner = msg.slice(i + 1, close);
    const m = inner.match(/^\s*([A-Za-z0-9_]+)\s*,\s*(plural|select)\s*,([\s\S]*)$/);
    if (!m) {
      const name = inner.trim();
      out += name in vars ? String(vars[name]) : `{${inner}}`;
    } else {
      const [, name, kind, rest] = m;
      const opts = parseOptions(rest);
      const rawVal = vars[name];
      if (kind === 'plural') {
        const n = typeof rawVal === 'number' ? rawVal : Number(rawVal);
        const exact = opts[`=${n}`];
        const cat = Number.isFinite(n)
          ? new Intl.PluralRules(localeTag(lang)).select(n)
          : 'other';
        const branch = exact ?? opts[cat] ?? opts.other ?? '';
        const formatted = Number.isFinite(n)
          ? new Intl.NumberFormat(localeTag(lang)).format(n)
          : String(rawVal ?? '');
        out += render(branch, vars, lang, formatted);
      } else {
        const key = String(rawVal ?? '');
        const branch = opts[key] ?? opts.other ?? '';
        out += render(branch, vars, lang, hash);
      }
    }
    i = close + 1;
  }
  return out;
}

export function formatMessage(
  template: string,
  vars: MessageVars | undefined,
  language: Language,
): string {
  if (!vars || !template.includes('{')) return template;
  return render(template, vars, language);
}
