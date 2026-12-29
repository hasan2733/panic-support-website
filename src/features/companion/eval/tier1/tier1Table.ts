/**
 * Eval-only Tier-1 static token table.
 *
 * Nothing in the companion imports this module. The table is not in
 * `public/`, is never precached, and is only read by the evaluation
 * harness/tests after an explicit opt-in simulation.
 *
 * Format: `tier1-table.bin` is row-major int8, `dim` values per row,
 * L2-normalised before quantisation at `scale` (127). `tier1-vocab.json`
 * has the matching token strings in row order.
 */

export interface Tier1Table {
  dim: number;
  scale: number;
  tokens: string[];
  tokenToRow: Map<string, number>;
  scoreByRow: Float32Array;
  data: Int8Array;
  maxTokenLength: number;
  binBytes: number;
  vocabBytes: number;
  totalBytes: number;
  parseMs: number;
  source: {
    model: string;
    url: string;
    license: string;
  };
}

interface Tier1Metadata {
  format: string;
  dim: number;
  scale: number;
  rows: number;
  tokens: string[];
  scores: number[];
  source: {
    model: string;
    url: string;
    license: string;
  };
}

export function parseTier1Table(
  tableBytes: Uint8Array,
  vocabJson: string,
): Tier1Table {
  const started = performance.now();
  const meta = JSON.parse(vocabJson) as Tier1Metadata;
  if (meta.format !== 'tier1-static-int8-v1') {
    throw new Error(`unsupported Tier-1 table format: ${meta.format}`);
  }
  if (!Number.isInteger(meta.dim) || meta.dim <= 0) {
    throw new Error('invalid Tier-1 dimension');
  }
  if (meta.tokens.length !== meta.rows) {
    throw new Error('Tier-1 token count does not match row count');
  }
  if (tableBytes.byteLength !== meta.rows * meta.dim) {
    throw new Error('Tier-1 binary size does not match rows × dim');
  }

  const tokenToRow = new Map<string, number>();
  let maxTokenLength = 1;
  meta.tokens.forEach((token, index) => {
    tokenToRow.set(token, index);
    maxTokenLength = Math.max(maxTokenLength, token.length);
  });
  if (!Array.isArray(meta.scores) || meta.scores.length !== meta.rows) {
    throw new Error('Tier-1 score count does not match row count');
  }
  const scoreByRow = new Float32Array(meta.rows);
  meta.scores.forEach((score, index) => {
    scoreByRow[index] = score / 1000;
  });

  return {
    dim: meta.dim,
    scale: meta.scale,
    tokens: meta.tokens,
    tokenToRow,
    scoreByRow,
    data: new Int8Array(
      tableBytes.buffer,
      tableBytes.byteOffset,
      tableBytes.byteLength,
    ),
    maxTokenLength,
    binBytes: tableBytes.byteLength,
    vocabBytes: new TextEncoder().encode(vocabJson).byteLength,
    totalBytes:
      tableBytes.byteLength + new TextEncoder().encode(vocabJson).byteLength,
    parseMs: performance.now() - started,
    source: meta.source,
  };
}
