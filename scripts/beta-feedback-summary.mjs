/**
 * Privacy-safe beta feedback aggregate (#560).
 *
 * Reads a beta feedback export and prints counts and medians only:
 * - strict allowlist: chat, journal, audio, avatar, faith, names and
 *   any other field are never read into the summary (values are never
 *   printed, counted per value, or grouped);
 * - retention: responses older than 90 days are excluded from all
 *   statistics and only their count is reported;
 * - small-sample suppression: any slice / breakdown with n < 5 is
 *   withheld, with complementary suppression when a single small cell
 *   could be recovered by subtraction;
 * - the P0 safety lane is reported separately and is never merged into
 *   general satisfaction numbers.
 *
 * Usage:
 *   node scripts/beta-feedback-summary.mjs feedback.json
 *   node scripts/beta-feedback-summary.mjs feedback.json --json
 *   node scripts/beta-feedback-summary.mjs feedback.json --today 2026-12-28
 *   node scripts/beta-feedback-summary.mjs feedback.jsonl --min-slice 5
 *
 * No dependencies, no network, no keys, no paid services.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const RETENTION_DAYS = 90;
export const MIN_SLICE = 5;
export const DAY_MS = 86_400_000;

/**
 * The only fields the summary may read. Everything else is ignored
 * without touching its value.
 */
export const ALLOWED_FIELDS = [
  'submitted_at',
  'rating',
  'helpful',
  'platform',
  'browser',
  'language',
  'companion',
  'guest',
  'safety_lane',
  'safety_code',
];

const ALLOWED = new Set(ALLOWED_FIELDS);
const SLICE_FIELDS = ['platform', 'browser', 'language', 'companion', 'guest'];

// Allowlisted fields are still untrusted input: a malformed export
// could put free text in "platform" or "safety_code". Normalise to
// known categories and map everything else to "other"/"unknown".
const CATEGORY_VALUES = {
  platform: new Set(['android', 'ios', 'desktop', 'other']),
  browser: new Set(['chrome', 'safari', 'firefox', 'edge', 'samsung', 'other']),
  language: new Set(['en', 'bn', 'other']),
  companion: new Set(['joya', 'joy', 'other']),
};
const SAFETY_CODES = new Set([
  'crisis-route',
  '999-missing',
  'helpline-wrong',
  'medical',
  'privacy',
  'other',
]);

function categoryValue(field, raw) {
  if (field === 'guest') {
    return raw === true ? 'guest' : raw === false ? 'signed-in' : 'unknown';
  }
  if (typeof raw !== 'string') return 'unknown';
  const value = raw.trim().toLowerCase();
  if (field === 'platform') {
    if (/android/.test(value)) return 'android';
    if (/ios|iphone|ipad/.test(value)) return 'ios';
    if (/desktop|laptop|windows|mac|linux/.test(value)) return 'desktop';
    return 'other';
  }
  if (field === 'browser') {
    if (/edge|edg\//.test(value)) return 'edge';
    if (/samsung/.test(value)) return 'samsung';
    if (/chrome|chromium|crios/.test(value)) return 'chrome';
    if (/safari/.test(value)) return 'safari';
    if (/firefox|fxios/.test(value)) return 'firefox';
    return 'other';
  }
  if (field === 'language') {
    if (value === 'en' || value.startsWith('en-')) return 'en';
    if (value === 'bn' || value.startsWith('bn-')) return 'bn';
    return 'other';
  }
  if (field === 'companion') {
    if (value === 'joya') return 'joya';
    if (value === 'joy') return 'joy';
    return 'other';
  }
  return CATEGORY_VALUES[field]?.has(value) ? value : 'other';
}

function safetyCodeValue(raw) {
  if (typeof raw !== 'string') return 'uncategorised';
  const value = raw.trim().toLowerCase();
  return SAFETY_CODES.has(value) ? value : 'other';
}

const round1 = (n) => Math.round(n * 10) / 10;

function parseDay(value) {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function isoDay(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Copy only allowlisted fields from an export record. Values of other
 * fields (chat, journal, audio, avatar, faith, transcript, PII) are
 * never read.
 */
export function redactRecord(record) {
  const safe = {};
  for (const field of ALLOWED_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(record, field)) {
      safe[field] = record[field];
    }
  }
  return safe;
}

export function parseFeedback(input) {
  if (Array.isArray(input)) return input;
  if (input && typeof input === 'object') {
    if (Array.isArray(input.responses)) return input.responses;
    if (Array.isArray(input.feedback)) return input.feedback;
    throw new Error('Feedback export must contain a responses array');
  }
  if (typeof input !== 'string') {
    throw new Error('Feedback export must be JSON or JSON Lines');
  }
  const text = input.trim();
  if (text === '') return [];
  try {
    return parseFeedback(JSON.parse(text));
  } catch {
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) return [];
    return lines.map((line, index) => {
      try {
        return JSON.parse(line);
      } catch {
        throw new Error(`Invalid JSON on feedback line ${index + 1}`);
      }
    });
  }
}

export function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return round1(
    sorted.length % 2 === 1
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2,
  );
}

/**
 * Withhold groups with fewer than `minSlice` responses. When exactly
 * one group is small, also withhold the smallest reported group so its
 * count cannot be recovered by subtracting from the total.
 */
export function suppressGroups(entries, minSlice = MIN_SLICE) {
  const groups = entries.map(([value, rows]) => ({
    value,
    n: rows.length,
    _rows: rows,
  }));
  const small = groups.filter((group) => group.n < minSlice);
  const kept = groups.filter((group) => group.n >= minSlice);

  let complementary = 0;
  if (small.length === 1 && kept.length > 0) {
    kept.sort((a, b) => a.n - b.n || String(a.value).localeCompare(String(b.value)));
    kept.shift();
    complementary = 1;
  }

  kept.sort((a, b) => String(a.value).localeCompare(String(b.value)));
  return {
    groups: kept.map((group) => {
      const rated = group._rows
        .map((row) => row.rating)
        .filter((rating) => rating !== null);
      return {
        value: group.value,
        n: group.n,
        // A median from fewer than minSlice answers is itself a
        // small sample, even when the group is large enough.
        median_rating: rated.length >= minSlice ? median(rated) : null,
      };
    }),
    suppressed: small.length + complementary,
    complementary_suppressed: complementary > 0,
  };
}

function summarizeSlice(rows, field, minSlice) {
  const buckets = new Map();
  for (const row of rows) {
    const raw = row[field];
    const value =
      raw === undefined || raw === null || raw === ''
        ? 'unknown'
        : categoryValue(field, raw);
    if (!buckets.has(value)) buckets.set(value, []);
    buckets.get(value).push(row);
  }
  return suppressGroups([...buckets.entries()], minSlice);
}

function ratingSummary(rows, minSlice) {
  const rated = rows.filter((row) => row.rating !== null);
  if (rated.length < minSlice) {
    return { suppressed: true, n_rated: rated.length };
  }
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const row of rated) counts[row.rating] += 1;
  return {
    suppressed: false,
    n_rated: rated.length,
    median: median(rated.map((row) => row.rating)),
    counts,
  };
}

function helpfulSummary(rows, minSlice) {
  let yes = 0;
  let no = 0;
  let unknown = 0;
  for (const row of rows) {
    if (row.helpful === true) yes += 1;
    else if (row.helpful === false) no += 1;
    else unknown += 1;
  }
  const answered = yes + no;
  if (answered < minSlice) return { suppressed: true, answered };
  return { suppressed: false, answered, yes, no, unknown };
}

/**
 * @param {unknown} input parsed export (object, array, JSON or JSONL)
 * @param {{ today?: Date | string, retentionDays?: number, minSlice?: number }} options
 */
export function summarizeBetaFeedback(input, options = {}) {
  const rawToday =
    options.today instanceof Date
      ? options.today.toISOString()
      : (options.today ?? isoDay(new Date()));
  const today = parseDay(rawToday);
  if (!today) throw new Error('today must be a valid date');
  const retentionDays = options.retentionDays ?? RETENTION_DAYS;
  const minSlice = options.minSlice ?? MIN_SLICE;
  if (!(Number.isInteger(retentionDays) && retentionDays > 0)) {
    throw new Error('retentionDays must be a positive integer');
  }
  if (!(Number.isInteger(minSlice) && minSlice > 1)) {
    throw new Error('minSlice must be an integer greater than 1');
  }

  const cutoff = new Date(today.getTime() - retentionDays * DAY_MS);
  const rawRecords = parseFeedback(input);
  const stripped = new Set();
  let invalid = 0;
  let stale = 0;
  const general = [];
  const safety = [];

  for (const raw of rawRecords) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      invalid += 1;
      continue;
    }
    for (const key of Object.keys(raw)) {
      if (!ALLOWED.has(key)) stripped.add(key);
    }
    const record = redactRecord(raw);
    const submitted = parseDay(record.submitted_at);
    if (!submitted) {
      invalid += 1;
      continue;
    }
    if (submitted > new Date(today.getTime() + DAY_MS)) {
      invalid += 1;
      continue;
    }
    if (submitted < cutoff) {
      stale += 1;
      continue;
    }
    const lane =
      typeof record.safety_lane === 'string' &&
      record.safety_lane.trim().toUpperCase() === 'P0'
        ? 'P0'
        : null;
    const rating =
      Number.isInteger(record.rating) && record.rating >= 1 && record.rating <= 5
        ? record.rating
        : null;
    if (rating === null && lane !== 'P0') {
      invalid += 1;
      continue;
    }
    const row = { ...record, rating, submitted };
    if (lane === 'P0') safety.push(row);
    else general.push(row);
  }

  const p0Codes = new Map();
  for (const row of safety) {
    const code = safetyCodeValue(row.safety_code);
    if (!p0Codes.has(code)) p0Codes.set(code, []);
    p0Codes.get(code).push(row);
  }
  const p0Breakdown =
    safety.length >= minSlice
      ? suppressGroups([...p0Codes.entries()], minSlice)
      : {
          groups: [],
          suppressed: p0Codes.size,
          complementary_suppressed: false,
        };

  const generalSummary = {
    n: general.length,
    suppressed: general.length < minSlice,
    ratings: general.length < minSlice ? null : ratingSummary(general, minSlice),
    helpful: general.length < minSlice ? null : helpfulSummary(general, minSlice),
    slices: null,
  };
  if (general.length >= minSlice) {
    generalSummary.slices = {};
    for (const field of SLICE_FIELDS) {
      generalSummary.slices[field] = summarizeSlice(general, field, minSlice);
    }
  }

  return {
    generated_for: isoDay(today),
    retention: {
      days: retentionDays,
      cutoff: isoDay(cutoff),
      excluded_stale: stale,
    },
    privacy: {
      aggregate_only: true,
      free_text: false,
      min_slice: minSlice,
      stripped_field_count: stripped.size,
      invalid_records: invalid,
    },
    p0_safety: {
      lane: 'P0',
      flagged: safety.length > 0,
      count: safety.length,
      breakdown_suppressed: safety.length < minSlice,
      by_code: p0Breakdown.groups.map((group) => ({
        code: group.value,
        n: group.n,
      })),
      suppressed_code_slices: p0Breakdown.suppressed,
      complementary_suppressed: p0Breakdown.complementary_suppressed,
    },
    general: generalSummary,
  };
}

export function formatMarkdown(summary) {
  const lines = [
    '# Beta feedback aggregate (privacy-safe)',
    '',
    `Generated for ${summary.generated_for} · retention ${summary.retention.days} days (cutoff ${summary.retention.cutoff}) · minimum slice ${summary.privacy.min_slice}`,
    '',
    'Aggregate counts and medians only. No chat, journal, audio, avatar, faith, name or other free-text field is read.',
    '',
  ];
  if (summary.p0_safety.flagged) {
    lines.push(
      `## P0 SAFETY LANE · ${summary.p0_safety.count} report${summary.p0_safety.count === 1 ? '' : 's'} flagged for human follow-up`,
      '',
    );
    if (summary.p0_safety.breakdown_suppressed) {
      lines.push(
        'Code breakdown withheld: fewer than 5 P0 reports (small-sample suppression).',
        '',
      );
    } else {
      lines.push(
        `Codes: ${summary.p0_safety.by_code.map((group) => `${group.code} n=${group.n}`).join(' · ')}`,
      );
      if (summary.p0_safety.suppressed_code_slices > 0) {
        lines.push(
          `Withheld code slices: ${summary.p0_safety.suppressed_code_slices}${summary.p0_safety.complementary_suppressed ? ' (one complementary)' : ''}`,
        );
      }
      lines.push('');
    }
    lines.push('P0 reports are excluded from the general satisfaction numbers below.', '');
  } else {
    lines.push('## P0 SAFETY LANE · none flagged', '');
  }

  const general = summary.general;
  if (general.suppressed) {
    lines.push(
      `## General feedback · ${general.n} response${general.n === 1 ? '' : 's'} · suppressed (fewer than ${summary.privacy.min_slice})`,
      '',
      'All general statistics are withheld because the sample is smaller than the minimum slice.',
      '',
    );
  } else {
    lines.push(`## General feedback · ${general.n} responses`, '');
    if (general.ratings?.suppressed) {
      lines.push(
        `Median rating: withheld (only ${general.ratings.n_rated} rated).`,
      );
    } else if (general.ratings) {
      lines.push(
        `Median rating: ${general.ratings.median} (n=${general.ratings.n_rated})`,
        `Ratings: ${Object.entries(general.ratings.counts)
          .map(([score, count]) => `${score}★ ${count}`)
          .join(' · ')}`,
      );
    }
    if (general.helpful?.suppressed) {
      lines.push(
        `Helpful answers: withheld (only ${general.helpful.answered} answered).`,
      );
    } else if (general.helpful) {
      lines.push(
        `Helpful: yes ${general.helpful.yes} · no ${general.helpful.no} · no answer ${general.helpful.unknown}`,
      );
    }
    lines.push('', 'Slices (groups with fewer than the minimum are withheld):', '');
    for (const [field, slice] of Object.entries(general.slices ?? {})) {
      const shown = slice.groups.length
        ? slice.groups
            .map(
              (group) =>
                `${group.value} n=${group.n} median=${group.median_rating ?? 'n/a'}`,
            )
            .join(' · ')
        : 'all withheld';
      lines.push(
        `- ${field}: ${shown}${slice.suppressed ? ` (withheld ${slice.suppressed}${slice.complementary_suppressed ? ', one complementary' : ''})` : ''}`,
      );
    }
    lines.push('');
  }

  lines.push(
    '## Privacy notes',
    '',
    `- Retention: ${summary.retention.excluded_stale} response${summary.retention.excluded_stale === 1 ? '' : 's'} older than ${summary.retention.days} days excluded.`,
    `- Fields not on the allowlist were ignored without reading their values: ${summary.privacy.stripped_field_count} distinct field name${summary.privacy.stripped_field_count === 1 ? '' : 's'}.`,
    `- Invalid records skipped: ${summary.privacy.invalid_records}.`,
    '- No free text, chat, journal, audio, avatar or faith data is present in this summary.',
    '',
  );
  return lines.join('\n');
}

function parseArgs(argv) {
  const options = { json: false, today: undefined, minSlice: undefined, input: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--today') options.today = argv[(i += 1)];
    else if (arg === '--min-slice') options.minSlice = Number(argv[(i += 1)]);
    else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`);
    else if (options.input) throw new Error('Only one feedback file may be read');
    else options.input = arg;
  }
  return options;
}

export function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (!options.input) {
    throw new Error(
      'Usage: node scripts/beta-feedback-summary.mjs <feedback.json|jsonl> [--json] [--today YYYY-MM-DD] [--min-slice N]',
    );
  }
  const summary = summarizeBetaFeedback(readFileSync(options.input, 'utf8'), {
    today: options.today,
    minSlice: options.minSlice,
  });
  console.log(options.json ? JSON.stringify(summary, null, 2) : formatMarkdown(summary));
  return summary;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    console.error(`beta-feedback-summary: ${error.message}`);
    process.exitCode = 1;
  }
}
