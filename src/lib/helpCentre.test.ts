import { describe, expect, it } from 'vitest';
import { HELP_SECTIONS, searchHelpEntries } from './helpCentre';

describe('help centre content', () => {
  it('searches both English and Bangla content without a network dependency', () => {
    expect(searchHelpEntries('offline').map(({ entry }) => entry.id)).toContain(
      'offline-calm',
    );
    expect(searchHelpEntries('অফলাইনে').map(({ entry }) => entry.id)).toContain(
      'offline-calm',
    );
    expect(searchHelpEntries('not-a-real-help-topic')).toHaveLength(0);
  });

  it('keeps crisis routing 999-first and exact about Kaan hours and charges', () => {
    const crisis = HELP_SECTIONS.flatMap((section) => section.entries).find(
      (entry) => entry.id === 'crisis-routing',
    );
    expect(crisis).toBeDefined();
    const text = crisis?.answer.join(' ') ?? '';
    expect(text).toMatch(/999 first|প্রথমে 999/);
    expect(text).toContain('09612-119911');
    expect(text).toMatch(/3pm–3am|৩টা–রাত ৩টা/);
    expect(text).toMatch(
      /not a 24\/7 or free service|২৪ ঘণ্টা বা ফ্রি পরিষেবা নয়/,
    );
    expect(text).toMatch(/normal call rate|স্বাভাবিক কল চার্জ/);
    expect(crisis?.answer[0]).toContain(
      'Shastho Batayon 16263 is not described here as a 24-hour or free service',
    );
    expect(crisis?.answer[1]).toContain(
      'স্বাস্থ্য বাতায়ন 16263-কে এখানে ২৪ ঘণ্টা বা ফ্রি পরিষেবা বলা হয় না',
    );
  });

  it('uses local and crisis-safe link targets', () => {
    const links = HELP_SECTIONS.flatMap((section) =>
      section.entries.flatMap((entry) => entry.links ?? []),
    );
    expect(links.map((link) => link.href)).toEqual(
      expect.arrayContaining([
        '/?panic=1',
        '/about',
        '/?community=1',
        'tel:999',
        'tel:09612119911',
      ]),
    );
  });
});
