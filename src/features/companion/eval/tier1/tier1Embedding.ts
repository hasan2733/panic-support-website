/**
 * Query/document encoder for the eval-only static table.
 *
 * BGE-M3's 18 MB tokenizer is not shipped. This runs the same Unigram
 * Viterbi segmentation over the pruned vocabulary, using the token
 * log-probabilities stored next to the table. Metaspace's word-boundary
 * form (`▁word`) and the bare form are both tried; the higher-scoring
 * path wins. Tokens outside the pruned table are unknown, never guessed
 * from a single character.
 */
import { normalizeText } from '../../rag';
import type { Tier1Table } from './tier1Table';

const STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'how',
  'what',
  'why',
  'when',
  'can',
  'could',
  'should',
  'would',
  'does',
  'did',
  'are',
  'was',
  'were',
  'have',
  'has',
  'you',
  'your',
  'this',
  'that',
  'from',
  'about',
  'into',
  'just',
  'very',
  'much',
  'some',
  'any',
  'all',
  'not',
  'but',
  'will',
  'during',
  'please',
  'tell',
  'give',
  'show',
  'other',
  'try',
  // Roman Bangla function words
  'ami',
  'amar',
  'amake',
  'apni',
  'apnar',
  'tumi',
  'tomar',
  'ki',
  'keno',
  'kivabe',
  'kemon',
  'hocche',
  'hoche',
  'hoy',
  'hobe',
  'ache',
  'ase',
  'na',
  'nai',
  'te',
  'ta',
  'ti',
  'ekta',
  'ekhon',
  'khub',
  'onek',
  'lagche',
  'korbo',
  'kori',
  'korte',
  'chai',
  'dao',
  'diye',
  'kore',
  'hoye',
  'theke',
  'jonno',
  // Bangla script function words
  'আমি',
  'আমার',
  'আমাকে',
  'কি',
  'কী',
  'কেন',
  'কীভাবে',
  'কেমন',
  'হচ্ছে',
  'হয়',
  'হবে',
  'আছে',
  'না',
  'নেই',
  'একটা',
  'এখন',
  'খুব',
  'অনেক',
  'করবো',
  'করতে',
  'চাই',
  'দিন',
  'এবং',
  'বা',
  'থেকে',
  'জন্য',
]);

export interface Tier1Tokenization {
  tokens: string[];
  unknown: string[];
}

function viterbiSegment(
  candidate: string,
  table: Tier1Table,
): { tokens: string[]; score: number } | null {
  const n = candidate.length;
  const best = new Float64Array(n + 1);
  best.fill(-Infinity);
  best[0] = 0;
  const backStart = new Int32Array(n + 1);
  const backToken: string[] = new Array(n + 1);

  for (let end = 1; end <= n; end += 1) {
    const minStart = Math.max(0, end - table.maxTokenLength);
    for (let start = minStart; start < end; start += 1) {
      if (best[start] === -Infinity) continue;
      const piece = candidate.slice(start, end);
      const row = table.tokenToRow.get(piece);
      if (row === undefined) continue;
      const score = best[start] + table.scoreByRow[row];
      if (score > best[end]) {
        best[end] = score;
        backStart[end] = start;
        backToken[end] = piece;
      }
    }
  }

  if (best[n] === -Infinity) return null;
  const tokens: string[] = [];
  let position = n;
  while (position > 0) {
    tokens.push(backToken[position]);
    position = backStart[position];
  }
  return { tokens: tokens.reverse(), score: best[n] };
}

function segmentWord(
  word: string,
  table: Tier1Table,
): { tokens: string[]; unknown: string[] } {
  const bengali = /[\u0980-\u09ff]/.test(word);
  const candidates = bengali ? [word, `▁${word}`] : [`▁${word}`, word];
  let chosen: { tokens: string[]; score: number } | null = null;

  for (const candidate of candidates) {
    const path = viterbiSegment(candidate, table);
    if (path && (!chosen || path.score > chosen.score)) chosen = path;
  }

  return chosen
    ? { tokens: chosen.tokens, unknown: [] }
    : { tokens: [], unknown: [word] };
}

export function tokenizeTier1(
  text: string,
  table: Tier1Table,
): Tier1Tokenization {
  const normalized = normalizeText(text);
  const tokens: string[] = [];
  const unknown: string[] = [];
  for (const raw of normalized.split(/[\s-]+/)) {
    if (!raw || STOPWORDS.has(raw)) continue;
    const segmented = segmentWord(raw, table);
    tokens.push(...segmented.tokens);
    unknown.push(...segmented.unknown);
  }
  return { tokens, unknown };
}

function normaliseVector(vector: Float32Array): Float32Array {
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm);
  if (!norm) return vector;
  for (let i = 0; i < vector.length; i += 1) vector[i] /= norm;
  return vector;
}

export interface Tier1Embedding {
  vector: Float32Array;
  tokens: string[];
  unknown: string[];
}

export function embedTier1Text(
  text: string,
  table: Tier1Table,
): Tier1Embedding {
  const { tokens, unknown } = tokenizeTier1(text, table);
  const vector = new Float32Array(table.dim);
  let count = 0;
  for (const token of tokens) {
    const row = table.tokenToRow.get(token);
    if (row === undefined) continue;
    const offset = row * table.dim;
    for (let i = 0; i < table.dim; i += 1) {
      vector[i] += table.data[offset + i] / table.scale;
    }
    count += 1;
  }
  if (count) {
    for (let i = 0; i < vector.length; i += 1) vector[i] /= count;
  }
  return { vector: normaliseVector(vector), tokens, unknown };
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}
