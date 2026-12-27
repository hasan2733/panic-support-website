/**
 * Minimal zero-dependency ISO/IEC 18004 Byte-mode QR SVG encoder (#387).
 *
 * Error correction Level L, versions 1–25 (up to 1,273 UTF-8 bytes).
 * Loaded lazily only inside the clinician share panel — 0 bytes in entry.
 * Returns `null` when the payload exceeds max capacity so the UI offers
 * copy-link + encrypted file download honestly instead of truncating.
 */

// [totalDataCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] for EC Level L (versions 1..25)
const VERSION_SPECS: readonly (readonly [number, number, number, number, number, number])[] = [
  [0, 0, 0, 0, 0, 0], // placeholder index 0
  [19, 7, 1, 19, 0, 0],
  [34, 10, 1, 34, 0, 0],
  [55, 15, 1, 55, 0, 0],
  [80, 20, 1, 80, 0, 0],
  [108, 26, 1, 108, 0, 0],
  [136, 18, 2, 68, 0, 0],
  [156, 20, 2, 78, 0, 0],
  [194, 24, 2, 97, 0, 0],
  [232, 30, 2, 116, 0, 0],
  [274, 18, 2, 68, 2, 69],
  [324, 20, 4, 81, 0, 0],
  [370, 24, 2, 92, 2, 93],
  [428, 26, 4, 107, 0, 0],
  [461, 30, 3, 115, 1, 116],
  [523, 22, 5, 87, 1, 88],
  [589, 24, 5, 98, 1, 99],
  [647, 28, 1, 107, 5, 108],
  [721, 30, 5, 120, 1, 121],
  [795, 28, 3, 113, 4, 114],
  [861, 28, 3, 107, 5, 108],
  [932, 28, 4, 116, 4, 117],
  [1006, 28, 2, 111, 7, 112],
  [1094, 30, 4, 121, 5, 122],
  [1174, 30, 6, 117, 4, 118],
  [1276, 26, 8, 106, 4, 107],
];

const ALIGNMENT_CENTERS: readonly (readonly number[])[] = [
  [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54],
  [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70],
  [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86],
  [6, 34, 62, 90], [6, 28, 50, 72, 94], [6, 26, 50, 74, 98],
  [6, 30, 54, 78, 102], [6, 28, 54, 80, 106], [6, 32, 58, 84, 110],
];

// GF(256) with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function rsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      if (poly[j] !== 0) next[j + 1] ^= GF_EXP[GF_LOG[poly[j]] + GF_LOG[factor]];
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGenerator(ecLen);
  const msg = new Uint8Array(data.length + ecLen);
  msg.set(data);
  for (let i = 0; i < data.length; i += 1) {
    const coef = msg[i];
    if (coef === 0) continue;
    const logCoef = GF_LOG[coef];
    for (let j = 0; j < gen.length; j += 1) {
      if (gen[j] !== 0) msg[i + j] ^= GF_EXP[GF_LOG[gen[j]] + logCoef];
    }
  }
  return msg.slice(data.length);
}

function pickVersion(byteLen: number): number {
  for (let v = 1; v < VERSION_SPECS.length; v += 1) {
    const countBits = v <= 9 ? 8 : 16;
    const capacityBits = VERSION_SPECS[v][0] * 8;
    const neededBits = 4 + countBits + byteLen * 8;
    if (neededBits <= capacityBits) return v;
  }
  return -1;
}

function buildCodewords(bytes: Uint8Array, version: number): Uint8Array {
  const [totalData, ecLen, g1Blocks, g1Data, g2Blocks, g2Data] = VERSION_SPECS[version];
  const bits: number[] = [];
  const push = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };
  push(0b0100, 4); // Byte mode
  push(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  const capBits = totalData * 8;
  const term = Math.min(4, capBits - bits.length);
  push(0, term);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(totalData);
  for (let i = 0; i < bits.length / 8; i += 1) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i * 8 + j];
    data[i] = byte;
  }
  let padToggle = true;
  for (let i = bits.length / 8; i < totalData; i += 1) {
    data[i] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }

  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < g1Blocks; i += 1) {
    const blk = data.slice(offset, offset + g1Data);
    offset += g1Data;
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecLen));
  }
  for (let i = 0; i < g2Blocks; i += 1) {
    const blk = data.slice(offset, offset + g2Data);
    offset += g2Data;
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecLen));
  }

  const out: number[] = [];
  const maxData = Math.max(g1Data, g2Data);
  for (let i = 0; i < maxData; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < ecLen; i += 1) {
    for (const ec of ecBlocks) out.push(ec[i]);
  }
  return new Uint8Array(out);
}

function formatBits(mask: number): number {
  const data = (0b01 << 3) | mask; // EC Level L = 01
  let d = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i -= 1) {
    if ((d >>> i) & 1) d ^= poly << (i - 10);
  }
  return ((data << 10) | d) ^ 0b101010000010010;
}

function versionBits(version: number): number {
  let d = version << 12;
  const poly = 0b1111100100101;
  for (let i = 17; i >= 12; i -= 1) {
    if ((d >>> i) & 1) d ^= poly << (i - 12);
  }
  return (version << 12) | d;
}

function makeBaseMatrix(version: number): { modules: boolean[][]; isFunc: boolean[][] } {
  const size = 21 + 4 * (version - 1);
  const modules = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const isFunc = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const setFunc = (r: number, c: number, val: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r][c] = val;
    isFunc[r][c] = true;
  };
  const placeFinder = (tr: number, tc: number) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark =
          inside &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setFunc(tr + r, tc + c, dark);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }
  setFunc(size - 8, 8, true); // dark module

  const centers = ALIGNMENT_CENTERS[version];
  for (const r of centers) {
    for (const c of centers) {
      if (isFunc[r][c]) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          setFunc(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }
    }
  }

  // Reserve format info cells
  for (let i = 0; i <= 8; i += 1) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, size - 1 - i, false);
    if (i < 7) setFunc(size - 1 - i, 8, false);
  }
  if (version >= 7) {
    const vb = versionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vb >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(b, a, bit);
      setFunc(a, b, bit);
    }
  }
  return { modules, isFunc };
}

function applyFormat(modules: boolean[][], mask: number): void {
  const size = modules.length;
  const bits = formatBits(mask);
  const bit = (i: number) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) modules[8][i] = bit(i);
  modules[8][7] = bit(6);
  modules[8][8] = bit(7);
  modules[7][8] = bit(8);
  for (let i = 9; i < 15; i += 1) modules[14 - i][8] = bit(i);

  for (let i = 0; i < 8; i += 1) modules[size - 1 - i][8] = bit(i);
  for (let i = 8; i < 15; i += 1) modules[8][size - 15 + i] = bit(i);
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

export interface QrMatrix {
  version: number;
  size: number;
  modules: boolean[][];
}

export function encodeQrMatrix(text: string): QrMatrix | null {
  const bytes = new TextEncoder().encode(text);
  const version = pickVersion(bytes.length);
  if (version < 1) return null;
  const codewords = buildCodewords(bytes, version);
  const { modules: base, isFunc } = makeBaseMatrix(version);
  const size = base.length;

  // Zig-zag bit placement with fixed mask 0 (simple, deterministic, fast).
  // Evaluate mask 0 and 1 for balanced contrast.
  const place = (mask: number): boolean[][] => {
    const m = base.map((row) => [...row]);
    let bitIdx = 0;
    let upward = true;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col -= 1;
      for (let step = 0; step < size; step += 1) {
        const r = upward ? size - 1 - step : step;
        for (let dc = 0; dc < 2; dc += 1) {
          const c = col - dc;
          if (isFunc[r][c]) continue;
          const byteIdx = bitIdx >>> 3;
          const raw =
            byteIdx < codewords.length
              ? ((codewords[byteIdx] >>> (7 - (bitIdx & 7))) & 1) === 1
              : false;
          bitIdx += 1;
          m[r][c] = raw !== maskBit(mask, r, c);
        }
      }
      upward = !upward;
    }
    applyFormat(m, mask);
    return m;
  };

  // Pick mask 0..7 minimizing balance + run penalty (quick score).
  let best = place(0);
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    const m = mask === 0 ? best : place(mask);
    let dark = 0;
    let penalty = 0;
    for (let r = 0; r < size; r += 1) {
      let runLen = 1;
      for (let c = 0; c < size; c += 1) {
        if (m[r][c]) dark += 1;
        if (c > 0 && m[r][c] === m[r][c - 1]) {
          runLen += 1;
          if (runLen === 5) penalty += 3;
          else if (runLen > 5) penalty += 1;
        } else {
          runLen = 1;
        }
      }
    }
    const ratioPenalty = Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
    const score = penalty + ratioPenalty;
    if (score < bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return { version, size, modules: best };
}

export function qrSvgPath(matrix: QrMatrix, quietZone = 4): {
  viewBox: string;
  d: string;
  size: number;
} {
  const total = matrix.size + quietZone * 2;
  const parts: string[] = [];
  for (let r = 0; r < matrix.size; r += 1) {
    for (let c = 0; c < matrix.size; c += 1) {
      if (matrix.modules[r][c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }
  return { viewBox: `0 0 ${total} ${total}`, d: parts.join(''), size: total };
}
