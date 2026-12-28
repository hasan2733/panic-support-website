import { describe, expect, it } from 'vitest';
import { FAITH_PATHS } from '../data/faithPaths';
import { generateLocalCbtReply } from './localCbtCoach';
import { FAITH_SCRIPTS, SCRIPTS } from './offlineGuideScripts';

const BENGALI = /[\u0980-\u09ff]/;

describe('offline guide faith replies (#350)', () => {
  it('with no choice, redirects to no tradition in EN/BN/Roman Bangla', () => {
    const en = generateLocalCbtReply('Give me a religious verse');
    expect(en).toContain('Faith Corner');
    expect(en).toContain('self-select Islam, Hinduism, Christianity');
    expect(en).not.toContain('verified Qur’an passages');
    expect(en).not.toContain('authentic duas');

    const bn = generateLocalCbtReply('আমাকে একটা ধর্মীয় আয়াত দিন', {
      language: 'bn',
    });
    expect(bn).toContain('ইসলাম, হিন্দুধর্ম, খ্রিস্টধর্ম');
    expect(bn).not.toContain('যাচাই করা আয়াত, তিলাওয়াত ও দোয়া');

    // Reply language follows the UI: Roman Bangla in a Bangla UI gets
    // Bangla script back, so the spoken voice matches.
    const rb = generateLocalCbtReply('amake ekta ayat dao', {
      language: 'bn',
    });
    expect(rb).toContain('ইসলাম, হিন্দুধর্ম, খ্রিস্টধর্ম');
    expect(rb).not.toContain('যাচাই করা আয়াত, তিলাওয়াত ও দোয়া');
  });

  it('respects the chosen path and only that path', () => {
    const islam = generateLocalCbtReply('Give me a dua', {
      faithChoice: 'islam',
    });
    expect(islam).toContain('verified Qur’an passages');

    const hindu = generateLocalCbtReply('I want a mantra', {
      faithChoice: 'hinduism',
    });
    expect(hindu).toContain('Hindu reflection cards');
    expect(hindu).not.toContain('Qur’an');
    expect(hindu).not.toContain('dua');

    const christian = generateLocalCbtReply('Give me a Bible verse', {
      faithChoice: 'christianity',
    });
    expect(christian).toContain('Christian reflection cards');
    expect(christian).not.toContain('Qur’an');
    expect(christian).not.toContain('dua');

    const secular = generateLocalCbtReply('Say a prayer for me', {
      faithChoice: 'secular',
    });
    expect(secular).toContain('secular/agnostic');
    expect(secular).toContain('will not redirect you to religious texts');
    expect(secular).not.toContain('Qur’an');
  });

  it('Bangla replies follow the chosen path too', () => {
    const hinduBn = generateLocalCbtReply('আমি মন্ত্র জপ করতে চাই', {
      faithChoice: 'hinduism',
      language: 'bn',
    });
    expect(hinduBn).toContain('হিন্দু ভাবনার');
    expect(hinduBn).not.toContain('আয়াত, তিলাওয়াত');

    const secularBn = generateLocalCbtReply('আমার জন্য প্রার্থনা করুন', {
      faithChoice: 'secular',
      language: 'bn',
    });
    expect(secularBn).toContain('ধর্মনিরপেক্ষ');
    expect(secularBn).not.toContain('দোয়ার জন্য');
  });

  it('a faith pointer does not interrupt an exercise under way', () => {
    const history = [
      { role: 'user' as const, content: 'I feel panic' },
      {
        role: 'assistant' as const,
        content: generateLocalCbtReply('I feel panic'),
      },
      { role: 'user' as const, content: 'Give me a Bible verse' },
      {
        role: 'assistant' as const,
        content: generateLocalCbtReply('Give me a Bible verse', {
          faithChoice: 'christianity',
        }),
      },
    ];
    const next = generateLocalCbtReply('a chair', { history });
    // Continues the panic grounding steps instead of restarting.
    expect(next).toContain('touch something close by');
  });

  it('every faith wording exists in EN, BN, and Roman Bangla', () => {
    const copies = [...SCRIPTS.faith, ...Object.values(FAITH_SCRIPTS).flat()];
    expect(copies.length).toBeGreaterThanOrEqual(6);
    for (const copy of copies) {
      expect(copy.en.length).toBeGreaterThan(20);
      expect(copy.bn).toMatch(BENGALI);
      expect(copy.rb.length).toBeGreaterThan(20);
      expect(copy.rb).not.toMatch(BENGALI);
    }
  });
});

describe('faith path content parity (#350)', () => {
  it('Hindu, Christian, and secular paths each have EN/BN cards', () => {
    for (const path of Object.values(FAITH_PATHS)) {
      expect(path.headingEn.length).toBeGreaterThan(0);
      expect(path.headingBn).toMatch(BENGALI);
      expect(path.introEn.length).toBeGreaterThan(20);
      expect(path.introBn).toMatch(BENGALI);
      expect(path.introEn).toContain('not as medical treatment');
      expect(path.cards.length).toBeGreaterThanOrEqual(4);
      for (const card of path.cards) {
        for (const field of [
          card.titleEn,
          card.bodyEn,
          card.practiceEn,
          card.sourceEn,
        ]) {
          expect(field.length).toBeGreaterThan(0);
        }
        for (const field of [
          card.titleBn,
          card.bodyBn,
          card.practiceBn,
          card.sourceBn,
        ]) {
          expect(field).toMatch(BENGALI);
        }
        // Summaries only: no quoted scripture in any card.
        expect(card.bodyEn).not.toContain('“');
        expect(card.practiceEn).not.toContain('“');
      }
    }
  });

  it('secular content carries no religious framing', () => {
    const text = JSON.stringify(FAITH_PATHS.secular).toLowerCase();
    for (const word of ['qur’an', 'bible', 'gita', 'dua', 'mantra', 'hymn']) {
      expect(text).not.toContain(word);
    }
  });
});
