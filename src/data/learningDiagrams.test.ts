import { describe, expect, it } from 'vitest';
import { diagramForChapter, HAND_DIAGRAM_KEYS } from './learningDiagrams';
import { BOOK_CHAPTERS, RESOURCE_CHAPTERS } from './learningChapters';
import type { ReaderSection } from './learning';

const allChapters: [string, ReaderSection][] = [
  ...Object.entries(RESOURCE_CHAPTERS).flatMap(([doc, sections]) =>
    sections.map((s): [string, ReaderSection] => [doc, s]),
  ),
  ...Object.entries(BOOK_CHAPTERS).flatMap(([doc, sections]) =>
    sections.map((s): [string, ReaderSection] => [doc, s]),
  ),
];

describe('per-chapter Learning diagrams', () => {
  it('every resource/book chapter has a hand-written diagram', () => {
    for (const [doc, section] of allChapters) {
      expect(HAND_DIAGRAM_KEYS, `${doc}:${section.id}`).toContain(`${doc}:${section.id}`);
    }
  });

  it('no two chapters share the same diagram nodes', () => {
    const seen = new Map<string, string>();
    for (const [doc, section] of allChapters) {
      const diagram = diagramForChapter(doc, section);
      const signature = diagram.nodes.map((n) => n.en).join('|');
      expect(seen.has(signature), `${doc}:${section.id} duplicates ${seen.get(signature)}`).toBe(false);
      seen.set(signature, `${doc}:${section.id}`);
    }
  });

  it('uses varied shapes, not one shape everywhere', () => {
    const shapes = new Set(allChapters.map(([doc, s]) => diagramForChapter(doc, s).shape));
    expect(shapes.size).toBeGreaterThanOrEqual(4);
  });

  it('every node has EN and BN key-idea labels', () => {
    for (const [doc, section] of allChapters) {
      const diagram = diagramForChapter(doc, section);
      expect(diagram.nodes.length).toBeGreaterThanOrEqual(3);
      for (const node of diagram.nodes) {
        expect(node.en.trim().length).toBeGreaterThan(0);
        expect(node.bn.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('fallback diagram is built from the chapter own text', () => {
    const section: ReaderSection = {
      id: 'overview',
      titleEn: 'Overview',
      titleBn: 'সংক্ষেপ',
      paragraphsEn: ['Sleep shapes mood strongly. Rest matters.', 'Routines steady the day.'],
      paragraphsBn: ['ঘুম মেজাজকে জোরালোভাবে গড়ে। বিশ্রাম গুরুত্বপূর্ণ।', 'রুটিন দিনকে স্থির করে।'],
    };
    const diagram = diagramForChapter('some-doc', section);
    expect(diagram.nodes[0].en).toContain('Sleep shapes mood');
    expect(diagram.nodes[0].bn).toContain('ঘুম');
  });
});
