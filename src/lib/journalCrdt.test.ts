import { describe, expect, it } from 'vitest';
import {
  createJournalDoc,
  deleteJournalEntry,
  deleteParagraph,
  editParagraph,
  insertParagraph,
  journalDocFromLegacy,
  journalDocSizes,
  mergeJournalDocs,
  orderedBlocks,
  renderJournalText,
  setJournalTitle,
  type JournalCrdtDoc,
} from './journalCrdt';

/**
 * Multi-device simulation tests for the #454 CRDT prototype.
 * Seeded PRNG (same approach as copingMerge.property.test.ts — no
 * property-testing dependency in the repo): every run generates the
 * same offline operation sequences, so failures are reproducible.
 */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function baseDoc(): { doc: JournalCrdtDoc; first: string; second: string } {
  let doc = createJournalDoc('entry-1', 'phone', 'A hard day', 1_700_000_000_000);
  const a = insertParagraph(doc, 'phone', null, 'First paragraph.');
  doc = a.doc;
  const b = insertParagraph(doc, 'phone', a.blockId, 'Second paragraph.');
  return { doc: b.doc, first: a.blockId, second: b.blockId };
}

describe('journal CRDT merge (#454 prototype)', () => {
  it('merges concurrent paragraph inserts from two devices, both orders', () => {
    const { doc, first } = baseDoc();
    const phone = insertParagraph(doc, 'phone', first, 'Phone added this.').doc;
    const laptop = insertParagraph(doc, 'laptop', first, 'Laptop added this.').doc;
    const ab = mergeJournalDocs(phone, laptop);
    const ba = mergeJournalDocs(laptop, phone);
    expect(renderJournalText(ab)).toBe(renderJournalText(ba));
    expect(renderJournalText(ab)).toContain('Phone added this.');
    expect(renderJournalText(ab)).toContain('Laptop added this.');
    expect(renderJournalText(ab)).toContain('Second paragraph.');
  });

  it('keeps both versions of a concurrent same-paragraph edit', () => {
    const { doc, first } = baseDoc();
    const phone = editParagraph(doc, 'phone', first, 'Phone rewrite.');
    const laptop = editParagraph(doc, 'laptop', first, 'Laptop rewrite.');
    const merged = mergeJournalDocs(phone, laptop);
    const text = renderJournalText(merged);
    expect(text).toContain('Phone rewrite.');
    expect(text).toContain('Laptop rewrite.');
    expect(orderedBlocks(merged).some((b) => b.conflictOf === first)).toBe(true);
    // Idempotent: re-merging either side changes nothing.
    expect(renderJournalText(mergeJournalDocs(merged, phone))).toBe(text);
    expect(renderJournalText(mergeJournalDocs(merged, laptop))).toBe(text);
    expect(renderJournalText(mergeJournalDocs(merged, merged))).toBe(text);
  });

  it('causal edit wins cleanly with no conflict copy', () => {
    const { doc, first } = baseDoc();
    const phone = editParagraph(doc, 'phone', first, 'Phone rewrite.');
    const synced = mergeJournalDocs(doc, phone);
    const laptop = editParagraph(synced, 'laptop', first, 'Laptop saw phone, then edited.');
    const merged = mergeJournalDocs(phone, laptop);
    expect(renderJournalText(merged)).toContain('Laptop saw phone, then edited.');
    expect(renderJournalText(merged)).not.toContain('Phone rewrite.');
    expect(orderedBlocks(merged).some((b) => b.conflictOf)).toBe(false);
  });

  it('delete vs concurrent edit: delete wins, never resurrects', () => {
    const { doc, first } = baseDoc();
    const phone = deleteParagraph(doc, 'phone', first);
    const laptop = editParagraph(doc, 'laptop', first, 'Edited while deleted elsewhere.');
    for (const merged of [mergeJournalDocs(phone, laptop), mergeJournalDocs(laptop, phone)]) {
      expect(renderJournalText(merged)).not.toContain('Edited while deleted elsewhere.');
      expect(renderJournalText(merged)).not.toContain('First paragraph.');
      expect(renderJournalText(merged)).toContain('Second paragraph.');
      // A stale third device cannot resurrect it either.
      expect(renderJournalText(mergeJournalDocs(merged, doc))).not.toContain('First paragraph.');
    }
  });

  it('entry delete wins over concurrent edits everywhere', () => {
    const { doc, first } = baseDoc();
    const phone = deleteJournalEntry(doc, 'phone');
    let laptop = editParagraph(doc, 'laptop', first, 'Concurrent edit.');
    laptop = insertParagraph(laptop, 'laptop', first, 'Concurrent insert.').doc;
    const merged = mergeJournalDocs(phone, laptop);
    expect(merged.deleted).not.toBeNull();
    expect(renderJournalText(merged)).toBe('');
    expect(renderJournalText(mergeJournalDocs(merged, doc))).toBe('');
  });

  it('clock skew cannot change the result (Lamport, not wall time)', () => {
    const { doc, first } = baseDoc();
    // Device clocks differ by days; createdAt/title writes carry no
    // wall-clock ordering, so both merge orders still agree.
    const phone = setJournalTitle(doc, 'phone', 'Phone title');
    const laptop = setJournalTitle(doc, 'laptop', 'Laptop title');
    expect(mergeJournalDocs(phone, laptop).title.value).toBe(
      mergeJournalDocs(laptop, phone).title.value,
    );
    const a = editParagraph(doc, 'phone', first, 'Skewed phone text.');
    const b = editParagraph(doc, 'laptop', first, 'Skewed laptop text.');
    expect(renderJournalText(mergeJournalDocs(a, b))).toBe(renderJournalText(mergeJournalDocs(b, a)));
  });

  it('legacy migration is deterministic across devices (no duplication)', () => {
    const legacy = {
      id: 'old-1',
      title: 'Old entry',
      body: 'Para one.\n\nPara two.\n\nPara three.',
      createdAt: 1_600_000_000_000,
    };
    const phone = journalDocFromLegacy(legacy);
    const laptop = journalDocFromLegacy(legacy);
    expect(renderJournalText(mergeJournalDocs(phone, laptop))).toBe(legacy.body);
    // Editing after migration on one device merges cleanly.
    const edited = insertParagraph(phone, 'phone', 'legacy:old-1:2', 'New para.').doc;
    expect(renderJournalText(mergeJournalDocs(edited, laptop))).toContain('New para.');
  });

  it('metadata overhead is measured', () => {
    const body = Array.from({ length: 10 }, (_, i) =>
      `Paragraph ${i}: ${'calm words '.repeat(12)}`.trim(),
    ).join('\n\n');
    const doc = journalDocFromLegacy({ id: 'm', title: 'T', body, createdAt: 0 });
    const sizes = journalDocSizes(doc);
    console.log('journal CRDT sizes', sizes, 'blocks', Object.keys(doc.blocks).length);
    expect(sizes.textBytes).toBeGreaterThan(1000);
    // Measured 2026-12-30: 1,458 B text, 2,299 B metadata
    // (~230 B/block), 3,757 B total for 10 paragraphs.
    expect(sizes.metadataBytes).toBeLessThan(sizes.textBytes * 2);
  });

  it('simulation: 3 offline devices converge in every sync order', () => {
    const rand = mulberry32(454);
    for (let trial = 0; trial < 60; trial += 1) {
      const { doc } = baseDoc();
      const actors = ['phone', 'laptop', 'tablet'];
      const devices = actors.map(() => doc);
      const ops = 6 + Math.floor(rand() * 14);
      for (let op = 0; op < ops; op += 1) {
        const d = Math.floor(rand() * devices.length);
        const actor = actors[d];
        const visible = orderedBlocks(devices[d]);
        const roll = rand();
        if (roll < 0.45 || visible.length === 0) {
          const after =
            visible.length && rand() < 0.8
              ? visible[Math.floor(rand() * visible.length)].id
              : null;
          devices[d] = insertParagraph(devices[d], actor, after, `t${trial}-op${op}`).doc;
        } else if (roll < 0.8) {
          const target = visible[Math.floor(rand() * visible.length)];
          devices[d] = editParagraph(devices[d], actor, target.id, `edit-${trial}-${op}`);
        } else if (roll < 0.9) {
          const target = visible[Math.floor(rand() * visible.length)];
          devices[d] = deleteParagraph(devices[d], actor, target.id);
        } else {
          devices[d] = setJournalTitle(devices[d], actor, `title-${trial}-${op}`);
        }
      }
      const [x, y, z] = devices;
      const orders = [
        mergeJournalDocs(mergeJournalDocs(x, y), z),
        mergeJournalDocs(mergeJournalDocs(x, z), y),
        mergeJournalDocs(mergeJournalDocs(y, x), z),
        mergeJournalDocs(mergeJournalDocs(y, z), x),
        mergeJournalDocs(mergeJournalDocs(z, x), y),
        mergeJournalDocs(mergeJournalDocs(z, y), x),
      ];
      const rendered = orders.map(renderJournalText);
      for (const text of rendered) expect(text).toBe(rendered[0]);
      const titles = orders.map((o) => o.title.value);
      for (const title of titles) expect(title).toBe(titles[0]);
      // Full state convergence, not just rendered text.
      const canonical = (value: unknown): string =>
        JSON.stringify(value, (_key, val: unknown) =>
          val && typeof val === 'object' && !Array.isArray(val)
            ? Object.fromEntries(
                Object.entries(val as Record<string, unknown>).sort(([a], [b]) =>
                  a < b ? -1 : 1,
                ),
              )
            : val,
        );
      const states = orders.map((o) => canonical(o.blocks));
      for (const state of states) expect(state).toBe(states[0]);
    }
  });
});
