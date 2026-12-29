/**
 * Eval-only Tier-1 cosine retrieval.
 *
 * It applies the same safety/eligibility gates as Tier-0: fixed-script
 * chunks are never returned, unreviewed machine-draft Bangla is
 * skipped, and faith-gated chunks require the exact self-selected path.
 * No production code imports this module.
 */
import type { RagChunk, RagHit } from '../../rag';
import {
  cosineSimilarity,
  embedTier1Text,
  type Tier1Embedding,
} from './tier1Embedding';
import type { Tier1Table } from './tier1Table';

/**
 * Primary threshold. The six-query calibration smoke set and the
 * 60-query eval both show that lower values admit unknown-topic queries,
 * so this is the point that keeps all nine unknown probes empty. The
 * report includes a sensitivity table because the recall cost is real.
 */
export const TIER1_MIN_SCORE = 0.55;
const LANGUAGE_BOOST = 0.03;

export interface Tier1Doc {
  chunk: RagChunk;
  vector: Float32Array;
}

export interface Tier1Index {
  docs: Tier1Doc[];
  indexMs: number;
}

export interface Tier1SearchOptions {
  language: 'en' | 'bn' | 'rb';
  faithChoice?: string | null;
  limit?: number;
  threshold?: number;
}

export function buildTier1Index(
  chunks: RagChunk[],
  table: Tier1Table,
): Tier1Index {
  const started = performance.now();
  const docs = chunks.map((chunk) => {
    const aliases = (chunk.aliases ?? []).join(' ');
    const documentText = [
      chunk.title,
      chunk.title,
      chunk.title,
      chunk.category.replace(/-/g, ' '),
      aliases,
      aliases,
      chunk.text,
    ].join(' ');
    return {
      chunk,
      vector: embedTier1Text(documentText, table).vector,
    };
  });
  return { docs, indexMs: performance.now() - started };
}

function eligible(
  chunk: RagChunk,
  faithChoice: string | null | undefined,
): boolean {
  if (chunk.safety_level === 'crisis-fixed-only') return false;
  if (chunk.bn_status === 'machine-draft-needs-native-review') return false;
  if (chunk.faith_gated && chunk.faith_gated !== (faithChoice ?? null)) {
    return false;
  }
  return true;
}

export function searchTier1(
  index: Tier1Index,
  query: string,
  opts: Tier1SearchOptions,
  table: Tier1Table,
): RagHit[] {
  const embedding: Tier1Embedding = embedTier1Text(query, table);
  if (!embedding.tokens.length) return [];
  const threshold = opts.threshold ?? TIER1_MIN_SCORE;
  const limit = opts.limit ?? 4;
  const corpusLanguage = opts.language === 'rb' ? 'bn' : opts.language;
  const hits: RagHit[] = [];

  for (const doc of index.docs) {
    if (!eligible(doc.chunk, opts.faithChoice)) continue;
    let score = cosineSimilarity(embedding.vector, doc.vector);
    if (doc.chunk.language === corpusLanguage) score += LANGUAGE_BOOST;
    if (score >= threshold) hits.push({ chunk: doc.chunk, score });
  }

  const seenPairs = new Set<string>();
  return hits
    .sort((a, b) => b.score - a.score)
    .filter((hit) => {
      const key = hit.chunk.pair_id ?? hit.chunk.id;
      if (seenPairs.has(key)) return false;
      seenPairs.add(key);
      return true;
    })
    .slice(0, limit);
}
