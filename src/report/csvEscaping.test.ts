import { describe, expect, it } from 'vitest';
import { allDataToCsv, checkinsToCsv } from './csv';
import { buildAllData } from './allData';
import type { DailyCheckin } from './types';

// Strict RFC 4180 reader for these tests only. Fields are separated by ",";
// records end with LF or CRLF. A quoted field may hold ",", CR, LF and ""
// (an escaped quote). An unquoted field may not hold '"', CR or LF.
// Anything else throws, so a bare CR in an unquoted cell fails the parse.
function parseStrictCsv(text: string): string[][] {
  const records: string[][] = [];
  let i = 0;
  while (i < text.length) {
    const record: string[] = [];
    for (;;) {
      let field = '';
      if (text[i] === '"') {
        i++;
        for (;;) {
          if (i >= text.length) throw new Error('unterminated quoted field');
          if (text[i] === '"') {
            if (text[i + 1] !== '"') break;
            field += '"';
            i += 2;
          } else {
            field += text[i++];
          }
        }
        i++; // closing quote
      } else {
        while (i < text.length && !',\r\n'.includes(text[i])) {
          if (text[i] === '"')
            throw new Error(`quote inside unquoted field at offset ${i}`);
          field += text[i++];
        }
      }
      record.push(field);
      if (i >= text.length) break;
      if (text[i] === ',') {
        i++;
        continue;
      }
      if (text[i] === '\n') {
        i++;
        break;
      }
      if (text[i] === '\r' && text[i + 1] === '\n') {
        i += 2;
        break;
      }
      throw new Error(`unexpected ${JSON.stringify(text[i])} at offset ${i}`);
    }
    records.push(record);
  }
  return records;
}

type Block = { header: string[]; rows: Record<string, string>[] };

// Header plus data rows; every data row must have exactly as many fields as the header.
function toBlock(records: string[][]): Block {
  const [header = [], ...body] = records;
  const rows = body.map((r, k) => {
    if (r.length !== header.length)
      throw new Error(
        `row ${k + 1} has ${r.length} fields, header has ${header.length}`,
      );
    return Object.fromEntries(header.map((h, j) => [h, r[j]]));
  });
  return { header, rows };
}

const readBlock = (text: string): Block => toBlock(parseStrictCsv(text));

// Full report export: a "# name" line starts a section, a blank line ends it.
function readSections(csv: string): Record<string, Block> {
  const sections: Record<string, string[][]> = {};
  let current: string[][] | null = null;
  for (const record of parseStrictCsv(csv)) {
    if (record.length === 1 && record[0] === '') {
      current = null;
      continue;
    }
    if (record.length === 1 && record[0].startsWith('# ')) {
      current = [];
      sections[record[0].slice(2)] = current;
      continue;
    }
    if (current === null)
      throw new Error(`data outside a section: ${record.join('|')}`);
    current.push(record);
  }
  return Object.fromEntries(
    Object.entries(sections).map(([name, records]) => [name, toBlock(records)]),
  );
}

// Free text that breaks naive CSV: quotes, commas, LF, CRLF, bare CR, and a mix.
const TRICKY: [string, string][] = [
  ['double quotes', 'she said "fine"'],
  ['commas', 'bread, milk, eggs'],
  ['LF', 'line one\nline two'],
  ['CRLF', 'line one\r\nline two'],
  ['bare CR', 'line one\rline two'],
  ['mix of all', 'He said "a, b"\r\nthen\rleft "done"\n'],
];

// Text the formula guard prefixes with ', which also needs quoting.
const GUARDED: [string, string][] = [
  ['= with comma and quotes', '=HYPERLINK("http://x","click"), ok'],
  ['= with LF', '=1+1\n"two"'],
  ['+ with comma and quotes', '+1, "2"'],
  ['- with bare CR', '-3\rnext'],
  ['@ with CRLF', '@a,b\r\nc'],
  ['CR first, with comma and quotes', '\rstarts, with "CR"'],
];

const ms = (d: string) => Date.parse(`${d}T12:00:00`);
const day = (i: number) => `2026-12-${String(i + 1).padStart(2, '0')}`;

const checkin = (date: string, note?: string): DailyCheckin => ({
  schemaVersion: 1,
  date,
  timezone: 'UTC',
  sleepHours: null,
  sleepQuality: null,
  mood: null,
  anxietyAvg: null,
  anxietyPeak: null,
  anxietyNow: null,
  panicCount: 0,
  episodes: [],
  caffeine: 'none',
  avoidance: null,
  approach: null,
  rumination: null,
  stress: null,
  timeStructuring: null,
  egogram: null,
  note,
});

// Expected check-in line for checkin(date, ...): only date, panic_count=0 and caffeine=none are set.
const checkinLine = (date: string, note: string) =>
  [
    date,
    '',
    '',
    '',
    '',
    '',
    '0',
    'none',
    ...Array<string>(19).fill(''),
    note,
  ].join(',');

describe('strict reader used by these tests', () => {
  it('accepts quoted CRLF and escaped quotes, rejects a bare CR or a quote in an unquoted field', () => {
    expect(parseStrictCsv('a,"b,""c""\r\nd"\n')).toEqual([['a', 'b,"c"\r\nd']]);
    expect(() => parseStrictCsv('a\rb')).toThrow(
      'unexpected "\\r" at offset 1',
    );
    expect(() => parseStrictCsv('a"b')).toThrow(
      'quote inside unquoted field at offset 1',
    );
  });
});

describe('CSV quoting and escaping of free text (#292)', () => {
  describe('check-in notes (checkinsToCsv)', () => {
    it.each(TRICKY)(
      'note with %s parses back unchanged, one row of 28 fields',
      (_label, note) => {
        const { header, rows } = readBlock(
          checkinsToCsv([checkin('2026-12-01', note)]),
        );
        expect(header).toHaveLength(28);
        expect(rows).toHaveLength(1);
        expect(rows[0].note).toBe(note);
      },
    );

    it('double quotes and a comma: exact line', () => {
      const csv = checkinsToCsv([checkin('2026-12-01', 'say "hi", then')]);
      expect(csv.split('\n')[1]).toBe(
        checkinLine('2026-12-01', '"say ""hi"", then"'),
      );
    });

    it('bare CR is quoted: exact line', () => {
      const csv = checkinsToCsv([checkin('2026-12-01', 'line one\rline two')]);
      expect(csv.split('\n')[1]).toBe(
        checkinLine('2026-12-01', '"line one\rline two"'),
      );
    });

    it.each(GUARDED)(
      'formula guard and quoting together: %s',
      (_label, note) => {
        const { header, rows } = readBlock(
          checkinsToCsv([checkin('2026-12-01', note)]),
        );
        expect(header).toHaveLength(28);
        expect(rows).toHaveLength(1);
        expect(rows[0].note).toBe(`'${note}`);
      },
    );

    it('= with comma and quotes: guard prefix, then quoting, exact line', () => {
      const csv = checkinsToCsv([
        checkin('2026-12-01', '=HYPERLINK("http://x","click"), ok'),
      ]);
      expect(csv.split('\n')[1]).toBe(
        checkinLine('2026-12-01', `"'=HYPERLINK(""http://x"",""click""), ok"`),
      );
    });

    it('one export with every case: row count, width and order preserved', () => {
      const inputs = [...TRICKY, ...GUARDED].map(([, n]) => n);
      const expected = [
        ...TRICKY.map(([, n]) => n),
        ...GUARDED.map(([, n]) => `'${n}`),
      ];
      const { header, rows } = readBlock(
        checkinsToCsv(inputs.map((n, i) => checkin(day(i), n))),
      );
      expect(header).toHaveLength(28);
      expect(rows.map((r) => r.date)).toEqual(inputs.map((_, i) => day(i)));
      expect(rows.map((r) => r.note)).toEqual(expected);
    });
  });

  describe('report sections (allDataToCsv)', () => {
    it.each(TRICKY)(
      'faith note text with %s parses back in the notes section',
      (_label, text) => {
        const extra = buildAllData({
          faithNotes: [
            { kind: 'gratitude', text, createdAt: ms('2026-12-22') },
          ],
        });
        const sections = readSections(allDataToCsv([], extra));
        expect(sections.notes.header).toEqual([
          'date',
          'kind',
          'feelings',
          'intensity',
          'text',
          'subkind',
          'thought_tags',
          'behaviors',
        ]);
        expect(sections.notes.rows).toEqual([
          {
            date: '2026-12-22',
            kind: 'faith',
            feelings: '',
            intensity: '',
            text,
            subkind: 'gratitude',
            thought_tags: '',
            behaviors: '',
          },
        ]);
      },
    );

    it.each(TRICKY)(
      'episode context with %s parses back in the tracker_episodes section',
      (_label, context) => {
        const extra = buildAllData({
          episodes: [
            {
              symptoms: ['racing heart', 'dizzy'],
              intensity: 8,
              context,
              afterwards: 'Sat down',
              classification: 'yes',
              minutesToNormal: 20,
              createdAt: ms('2026-12-23'),
            },
          ],
        });
        const sections = readSections(allDataToCsv([], extra));
        expect(sections.tracker_episodes.header).toEqual([
          'date',
          'intensity',
          'symptoms',
          'context',
          'afterwards',
          'classification',
          'minutes_to_normal',
          'id',
          'linked_checkin_date',
        ]);
        expect(sections.tracker_episodes.rows).toEqual([
          {
            date: '2026-12-23',
            intensity: '8',
            symptoms: 'racing heart; dizzy',
            context,
            afterwards: 'Sat down',
            classification: 'yes',
            minutes_to_normal: '20',
            id: '',
            linked_checkin_date: '',
          },
        ]);
      },
    );

    it('faith note with = , and quotes: guard prefix, then quoting, exact line', () => {
      const extra = buildAllData({
        faithNotes: [
          { kind: 'note', text: '=sum, "x"', createdAt: ms('2026-12-22') },
        ],
      });
      expect(allDataToCsv([], extra).split('\n')).toContain(
        `2026-12-22,faith,,,"'=sum, ""x""",note,,`,
      );
    });

    it('bare CR in a faith note is quoted: exact line', () => {
      const extra = buildAllData({
        faithNotes: [
          {
            kind: 'gratitude',
            text: 'line one\rline two',
            createdAt: ms('2026-12-22'),
          },
        ],
      });
      expect(allDataToCsv([], extra).split('\n')).toContain(
        '2026-12-22,faith,,,"line one\rline two",gratitude,,',
      );
    });

    it('whole report with tricky text in every free-text field: every section parses back', () => {
      const texts = TRICKY.map(([, t]) => t);
      const extra = buildAllData({
        faithNotes: texts.map((text, i) => ({
          kind: 'gratitude' as const,
          text,
          createdAt: ms(day(i)),
        })),
        episodes: texts.map((context, i) => ({
          symptoms: ['dizzy'],
          intensity: 5,
          context,
          afterwards: '',
          classification: 'unsure' as const,
          minutesToNormal: null,
          createdAt: ms(day(i)),
        })),
      });
      const sections = readSections(
        allDataToCsv(
          texts.map((note, i) => checkin(day(i), note)),
          extra,
        ),
      );
      expect(Object.keys(sections)).toEqual([
        'checkins',
        'notes',
        'tracker_episodes',
        'sleep_logs',
        'mood_logs',
        'drama_practice',
        'practice_sessions',
        'exposure_attempts',
        'pattern_intelligence_denominators_and_missingness',
        'chat_counts_only_no_content',
      ]);
      expect(sections.checkins.rows.map((r) => r.note)).toEqual(texts);
      expect(sections.notes.rows.map((r) => r.text)).toEqual(texts);
      expect(sections.tracker_episodes.rows.map((r) => r.context)).toEqual(
        texts,
      );
      expect(sections.sleep_logs.rows).toEqual([]);
      expect(sections.drama_practice.rows).toEqual([]);
    });
  });
});

describe('pattern intelligence CSV (#432)', () => {
  it('rows carry denominator, answered, missing, share and tier', async () => {
    const { patternIntelligenceToCsv } = await import('./csv');
    const { episodePatterns } = await import('./episodePatterns');
    const eps = Array.from({ length: 6 }, (_, i) => ({
      date: `2026-12-2${i}`,
      hour: 19,
      classification: 'yes',
      intensity: i < 4 ? 7 : null,
      minutesToNormal: 15,
      context: 'On the bus',
      symptoms: ['Racing heart'],
      whatHelped: 'Slow breathing',
    }));
    const csv = patternIntelligenceToCsv(
      episodePatterns(eps, { start: '2026-12-20', end: '2026-12-26' }),
    );
    expect(csv).toContain(
      'field,label,count,denominator,answered,missing,share_of_answered,recurring,total_panic_episodes,uncertainty_tier',
    );
    expect(csv).toMatch(/context,On the bus,6,6,6,0,1\.000,yes,6,/);
    expect(csv).toMatch(/intensity_band,[^,]+,\d+,4,4,2,/);
  });
});
