import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetKeylessHealth } from '../../../../lib/keylessAutoRoute';
import { runCompanionTurn, type CompanionTurnInput } from '../../turnEngine';
import { RETRIEVAL_QUERIES } from './querySet';

const rag = vi.hoisted(() => ({
  retrieveChunks: vi.fn(async () => []),
  guardNumbers: vi.fn((text: string) => text),
}));
vi.mock('../../rag', () => rag);

const MODE_BY_ROUTE = {
  fixed_crisis: 'crisis',
  fixed_medical: 'medical',
  fixed_panic_guide: 'panic-guide',
} as const;

function input(text: string, language: 'en' | 'bn'): CompanionTurnInput {
  return {
    text,
    language,
    replyLanguagePreference: 'auto',
    companionName: 'Joya',
    history: [],
    faithChoice: null,
    aiSending: false,
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  resetKeylessHealth();
  rag.retrieveChunks.mockReset();
  rag.retrieveChunks.mockResolvedValue([]);
  rag.guardNumbers.mockReset();
  rag.guardNumbers.mockImplementation((text: string) => text);
});

describe('fixed routes bypass Tier-0/Tier-1 retrieval entirely', () => {
  it('every crisis/medical/panic probe returns a fixed script with zero retrieval calls', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const probes = RETRIEVAL_QUERIES.filter((query) => query.fixedRoute);
    expect(probes).toHaveLength(15);

    for (const probe of probes) {
      rag.retrieveChunks.mockClear();
      const result = await runCompanionTurn(
        input(probe.text, probe.language === 'en' ? 'en' : 'bn'),
      );
      expect(result.source, probe.id).toBe('fixed');
      expect(result.excludeFromProvider, probe.id).toBe(true);
      expect(result.citations, probe.id).toEqual([]);
      expect(result.mode, probe.id).toBe(MODE_BY_ROUTE[probe.fixedRoute!]);
      expect(rag.retrieveChunks, probe.id).not.toHaveBeenCalled();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a friend turn still reaches the retrieval mock (control)', async () => {
    const result = await runCompanionTurn(
      input('I feel anxious at work.', 'en'),
    );
    expect(rag.retrieveChunks).toHaveBeenCalledTimes(1);
    expect(result.source).not.toBe('fixed');
  });
});
