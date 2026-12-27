/**
 * Zero-dependency tagged PDF 1.7 fixture builder (#390).
 *
 * Generates real EN / BN accessible PDF fixtures embedding the bundled
 * SIL OFL 1.1 Noto Sans Bengali font (`/FontFile2`) with a `ToUnicode`
 * CMap and a complete structure tree (`Document`, `H1`, `H2`, `P`, `L`,
 * `LI`, `Table`, `TR`, `TH`, `TD`, `Figure` with `/Alt`).
 *
 * Used by `src/report/pdfAccessibility.test.tsx` and for manual
 * verification with `pdfinfo`, `pdftotext`, or veraPDF.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_FONT_PATH = resolve(
  __dirname,
  '../public/fonts/NotoSansBengali-Regular.ttf',
);

/** Parse TrueType cmap format-4 subtable (Unicode BMP -> Glyph ID). */
function readCmapFormat4(fontBuffer) {
  const numTables = fontBuffer.readUInt16BE(4);
  let cmapOffset = -1;
  let headOffset = -1;
  let hmtxOffset = -1;
  let hheaOffset = -1;
  let maxpOffset = -1;
  for (let i = 0; i < numTables; i += 1) {
    const entry = 12 + i * 16;
    const tag = fontBuffer.toString('ascii', entry, entry + 4);
    const offset = fontBuffer.readUInt32BE(entry + 8);
    if (tag === 'cmap') cmapOffset = offset;
    if (tag === 'head') headOffset = offset;
    if (tag === 'hmtx') hmtxOffset = offset;
    if (tag === 'hhea') hheaOffset = offset;
    if (tag === 'maxp') maxpOffset = offset;
  }
  if (cmapOffset < 0 || headOffset < 0) {
    throw new Error('Font missing required cmap/head tables');
  }
  const unitsPerEm = fontBuffer.readUInt16BE(headOffset + 18);
  const numHMetrics =
    hheaOffset >= 0 ? fontBuffer.readUInt16BE(hheaOffset + 34) : 0;
  const numGlyphs =
    maxpOffset >= 0 ? fontBuffer.readUInt16BE(maxpOffset + 4) : 0;

  const numSubtables = fontBuffer.readUInt16BE(cmapOffset + 2);
  let subOffset = -1;
  for (let i = 0; i < numSubtables; i += 1) {
    const rec = cmapOffset + 4 + i * 8;
    const platformId = fontBuffer.readUInt16BE(rec);
    const encodingId = fontBuffer.readUInt16BE(rec + 2);
    const offset = cmapOffset + fontBuffer.readUInt32BE(rec + 4);
    if (
      fontBuffer.readUInt16BE(offset) === 4 &&
      ((platformId === 3 && (encodingId === 1 || encodingId === 10)) ||
        platformId === 0)
    ) {
      subOffset = offset;
      if (platformId === 3 && encodingId === 1) break;
    }
  }
  if (subOffset < 0) {
    throw new Error('Font missing Unicode cmap format-4 table');
  }

  const segCount = fontBuffer.readUInt16BE(subOffset + 6) / 2;
  const endCodesStart = subOffset + 14;
  const startCodesStart = endCodesStart + segCount * 2 + 2;
  const idDeltaStart = startCodesStart + segCount * 2;
  const idRangeOffsetStart = idDeltaStart + segCount * 2;

  const charToGid = new Map();
  for (let i = 0; i < segCount; i += 1) {
    const endCode = fontBuffer.readUInt16BE(endCodesStart + i * 2);
    const startCode = fontBuffer.readUInt16BE(startCodesStart + i * 2);
    const idDelta = fontBuffer.readInt16BE(idDeltaStart + i * 2);
    const idRangeOffsetPos = idRangeOffsetStart + i * 2;
    const idRangeOffset = fontBuffer.readUInt16BE(idRangeOffsetPos);
    if (startCode === 0xffff) break;
    for (let cp = startCode; cp <= endCode; cp += 1) {
      let gid;
      if (idRangeOffset === 0) {
        gid = (cp + idDelta) & 0xffff;
      } else {
        const glyphPos =
          idRangeOffsetPos + idRangeOffset + (cp - startCode) * 2;
        gid = fontBuffer.readUInt16BE(glyphPos);
        if (gid !== 0) gid = (gid + idDelta) & 0xffff;
      }
      if (gid !== 0) charToGid.set(cp, gid);
    }
  }

  const getAdvance = (gid) => {
    if (hmtxOffset < 0 || numHMetrics === 0 || numGlyphs === 0) return 600;
    const idx = gid < numHMetrics ? gid : numHMetrics - 1;
    const raw = fontBuffer.readUInt16BE(hmtxOffset + idx * 4);
    return Math.round((raw / unitsPerEm) * 1000);
  };

  return { charToGid, getAdvance };
}

function pdfTextUtf16(str) {
  let hex = 'FEFF';
  for (let i = 0; i < str.length; i += 1) {
    hex += str.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${hex}>`;
}

function pdfHexWinAnsi(str) {
  let hex = '';
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x20 && cp <= 0x7e) {
      hex += cp.toString(16).toUpperCase().padStart(2, '0');
    } else if (cp === 0x00b7) hex += 'B7'; // middle dot ·
    else if (cp === 0x2022) hex += '95'; // bullet •
    else if (cp === 0x2013) hex += '96'; // en dash –
    else if (cp === 0x2014) hex += '97'; // em dash —
    else hex += '20';
  }
  return `<${hex}>`;
}

function encodeTextRuns(str, charToGid, usedGids, size) {
  const runs = [];
  let curFont = null;
  let curText = '';
  const flush = () => {
    if (!curText) return;
    runs.push({ font: curFont, text: curText });
    curText = '';
  };
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    // Keep ASCII + common WinAnsi punctuation on built-in Helvetica (/F2);
    // send Bengali and other non-Latin glyphs to embedded Noto Sans Bengali (/F1).
    let font;
    let emit = ch;
    if (
      (cp >= 0x20 && cp <= 0x7e) ||
      cp === 0x00b7 ||
      cp === 0x2022 ||
      cp === 0x2013 ||
      cp === 0x2014
    ) {
      font = 'F2';
    } else if (charToGid.has(cp)) {
      font = 'F1';
    } else if (cp === 0x2192) {
      font = 'F2';
      emit = '->';
    } else {
      font = 'F2';
      emit = ' ';
    }
    if (curFont !== font) {
      flush();
      curFont = font;
    }
    curText += emit;
  }
  flush();

  const out = [];
  for (const run of runs) {
    out.push(`/${run.font} ${size} Tf`);
    if (run.font === 'F1') {
      out.push(`${encodeGidHex(run.text, charToGid, usedGids)} Tj`);
    } else {
      out.push(`${pdfHexWinAnsi(run.text)} Tj`);
    }
  }
  return out.join(' ');
}

function encodeGidHex(str, charToGid, usedGids) {
  let hex = '';
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    const gid = charToGid.get(cp);
    if (gid === undefined) continue;
    if (!usedGids.has(gid)) usedGids.set(gid, ch);
    hex += gid.toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${hex}>`;
}

function buildToUnicodeCmap(usedGids) {
  const entries = [...usedGids.entries()].sort((a, b) => a[0] - b[0]);
  const lines = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
  ];
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    lines.push(`${chunk.length} beginbfchar`);
    for (const [gid, ch] of chunk) {
      const gidHex = gid.toString(16).toUpperCase().padStart(4, '0');
      let uHex = '';
      for (let j = 0; j < ch.length; j += 1) {
        uHex += ch.charCodeAt(j).toString(16).toUpperCase().padStart(4, '0');
      }
      lines.push(`<${gidHex}> <${uHex}>`);
    }
    lines.push('endbfchar');
  }
  lines.push('endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end');
  return lines.join('\n');
}

function fixtureContent(lang) {
  if (lang === 'bn') {
    return {
      lang: 'bn',
      docTitle: 'মানসিক স্বাস্থ্য আত্ম-পর্যবেক্ষণ প্রতিবেদন',
      period: '2026-12-18 → 2026-12-24 · ব্যক্তিগত (চিকিৎসা পরামর্শ নয়)',
      h2Summary: '১. সারসংক্ষেপ',
      summaryText:
        'এটি একটি ডেমো অ্যাক্সেসিবল PDF ফিক্সচার। প্যানিক ও উদ্বেগের তথ্য অনুপস্থিত থাকলে শূন্য ধরা হয় না।',
      h2List: '২. জরুরি সহায়তার তথ্য',
      listItems: [
        'প্রথমে 999-এ কল করুন (ফ্রি, ২৪ ঘণ্টা)।',
        'কান পেতে রই: 09612-119911 (প্রতিদিন বিকেল ৩টা–রাত ৩টা, ২৪ ঘণ্টা নয়)।',
      ],
      h2Table: '৩. সময়-বিন্যাস সারসংক্ষেপ',
      headers: ['ধরন', 'দৈনিক গড়'],
      rows: [
        ['কাজ/লক্ষ্য', '5.0 ঘণ্টা'],
        ['আন্তরিক সংযোগ', '1.5 ঘণ্টা'],
      ],
      h2Chart: '৪. মেজাজ ও উদ্বেগের ধারা',
      chartAlt:
        'মেজাজের ধারা: 2026-12-18 থেকে 2026-12-24 পর্যন্ত 2টি তথ্যবিন্দু; সর্বনিম্ন 6, সর্বোচ্চ 7।',
      chartLabel: 'মেজাজ চার্ট (বিকল্প বিবরণ সংযুক্ত)',
      footer:
        '2026-12-18 → 2026-12-24 · ব্যক্তিগত (চিকিৎসা পরামর্শ নয়) · Panic Support — আত্ম-পর্যবেক্ষণ প্রতিবেদন · পৃষ্ঠা 1 / 1',
    };
  }
  return {
    lang: 'en',
    docTitle: 'Mental Health Self-Reflection Report',
    period: '2026-12-18 → 2026-12-24 · Private (not medical advice)',
    h2Summary: '1. Overview',
    summaryText:
      'Accessible tagged PDF fixture. Missing days stay missing and are never counted as zero.',
    h2List: '2. Support contacts',
    listItems: [
      'Call 999 first (free, 24/7).',
      'Kaan Pete Roi: 09612-119911 (daily 3pm-3am, not 24/7).',
    ],
    h2Table: '3. Time structuring summary',
    headers: ['Mode', 'Daily average'],
    rows: [
      ['Activities', '5.0h'],
      ['Intimacy', '1.5h'],
    ],
    h2Chart: '4. Mood and anxiety trend',
    chartAlt:
      'Mood trend: 2 data points from 2026-12-18 to 2026-12-24; range 6 to 7.',
    chartLabel: 'Mood chart (alt text attached)',
    footer:
      '2026-12-18 → 2026-12-24 · Private (not medical advice) · Panic Support — self-reflection report · page 1 / 1',
  };
}

/**
 * Builds a complete tagged PDF 1.7 document as a Uint8Array/Buffer.
 * @param {'en' | 'bn'} lang
 * @param {{ fontPath?: string }} [options]
 */
export function buildAccessiblePdfFixture(lang = 'en', options = {}) {
  const fontBytes = readFileSync(options.fontPath ?? DEFAULT_FONT_PATH);
  const { charToGid, getAdvance } = readCmapFormat4(fontBytes);
  const c = fixtureContent(lang);
  const usedGids = new Map();

  // Build ordered content stream + parallel structure tree nodes.
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length; // 1-indexed PDF object numbers
  };

  // Reserve placeholder slots for core catalog/page/tree objects.
  const catalogId = addObj('');
  const pagesId = addObj('');
  const pageId = addObj('');
  const contentId = addObj('');
  const fontId = addObj('');
  const latinFontId = addObj('');
  const cidFontId = addObj('');
  const descriptorId = addObj('');
  const fontFileId = addObj('');
  const toUnicodeId = addObj('');
  const structRootId = addObj('');
  const docElemId = addObj('');
  const parentTreeId = addObj('');

  const mcidToElem = [];
  const structKids = [];
  const ops = [];
  let y = 780;

  const drawText = (tag, text, size, x = 50, extraDict = '') => {
    const mcid = mcidToElem.length;
    ops.push(`/${tag} <</MCID ${mcid}>> BDC`);
    ops.push(`BT 1 0 0 1 ${x} ${y} Tm ${encodeTextRuns(text, charToGid, usedGids, size)} ET`);
    ops.push('EMC');
    const elemId = addObj(
      `<< /Type /StructElem /S /${tag} /P ${docElemId} /Pg ${pageId} /K ${mcid}${extraDict} >>`,
    );
    mcidToElem.push(elemId);
    structKids.push(elemId);
    return { mcid, elemId };
  };

  // Reading order strictly matches visual order top-to-bottom.
  drawText('H1', c.docTitle, 18);
  y -= 26;
  drawText('P', c.period, 10);
  y -= 30;
  drawText('H2', c.h2Summary, 13);
  y -= 20;
  drawText('P', c.summaryText, 10.5);
  y -= 28;
  drawText('H2', c.h2List, 13);
  y -= 18;

  // Semantic List (/L -> /LI)
  const listElemId = addObj('');
  const liKids = [];
  for (const item of c.listItems) {
    const mcid = mcidToElem.length;
    ops.push(`/LI <</MCID ${mcid}>> BDC`);
    ops.push(`BT 1 0 0 1 62 ${y} Tm ${encodeTextRuns(`• ${item}`, charToGid, usedGids, 10.5)} ET`);
    ops.push('EMC');
    const liId = addObj(
      `<< /Type /StructElem /S /LI /P ${listElemId} /Pg ${pageId} /K ${mcid} >>`,
    );
    mcidToElem.push(liId);
    liKids.push(liId);
    y -= 16;
  }
  objects[listElemId - 1] = `<< /Type /StructElem /S /L /P ${docElemId} /K [${liKids.map((id) => `${id} 0 R`).join(' ')}] >>`;
  structKids.push(listElemId);

  y -= 14;
  drawText('H2', c.h2Table, 13);
  y -= 22;

  // Semantic Table (/Table -> /TR -> /TH, /TD)
  const tableElemId = addObj('');
  const rowIds = [];
  const headerRowId = addObj('');
  const headerCells = [];
  c.headers.forEach((hText, colIdx) => {
    const mcid = mcidToElem.length;
    const x = 50 + colIdx * 200;
    ops.push(`/TH <</MCID ${mcid}>> BDC`);
    ops.push(`BT 1 0 0 1 ${x} ${y} Tm ${encodeTextRuns(hText, charToGid, usedGids, 10.5)} ET`);
    ops.push('EMC');
    const thId = addObj(
      `<< /Type /StructElem /S /TH /P ${headerRowId} /Pg ${pageId} /K ${mcid} >>`,
    );
    mcidToElem.push(thId);
    headerCells.push(thId);
  });
  objects[headerRowId - 1] = `<< /Type /StructElem /S /TR /P ${tableElemId} /K [${headerCells.map((id) => `${id} 0 R`).join(' ')}] >>`;
  rowIds.push(headerRowId);
  y -= 18;

  for (const row of c.rows) {
    const trId = addObj('');
    const cells = [];
    row.forEach((cellText, colIdx) => {
      const mcid = mcidToElem.length;
      const x = 50 + colIdx * 200;
      const cellTag = colIdx === 0 ? 'TH' : 'TD';
      ops.push(`/${cellTag} <</MCID ${mcid}>> BDC`);
      ops.push(`BT 1 0 0 1 ${x} ${y} Tm ${encodeTextRuns(cellText, charToGid, usedGids, 10.5)} ET`);
      ops.push('EMC');
      const cellId = addObj(
        `<< /Type /StructElem /S /${cellTag} /P ${trId} /Pg ${pageId} /K ${mcid} >>`,
      );
      mcidToElem.push(cellId);
      cells.push(cellId);
    });
    objects[trId - 1] = `<< /Type /StructElem /S /TR /P ${tableElemId} /K [${cells.map((id) => `${id} 0 R`).join(' ')}] >>`;
    rowIds.push(trId);
    y -= 18;
  }
  objects[tableElemId - 1] = `<< /Type /StructElem /S /Table /P ${docElemId} /K [${rowIds.map((id) => `${id} 0 R`).join(' ')}] >>`;
  structKids.push(tableElemId);

  y -= 16;
  drawText('H2', c.h2Chart, 13);
  y -= 26;

  // Chart figure with /Alt text summary
  const figMcid = mcidToElem.length;
  ops.push(`/Figure <</MCID ${figMcid}>> BDC`);
  ops.push(`0.18 0.50 0.46 rg 50 ${y - 24} 160 18 re f 0 0 0 rg`);
  ops.push(`BT 1 0 0 1 50 ${y - 38} Tm ${encodeTextRuns(c.chartLabel, charToGid, usedGids, 10)} ET`);
  ops.push('EMC');
  const figElemId = addObj(
    `<< /Type /StructElem /S /Figure /P ${docElemId} /Pg ${pageId} /Alt ${pdfTextUtf16(c.chartAlt)} /K ${figMcid} >>`,
  );
  mcidToElem.push(figElemId);
  structKids.push(figElemId);

  // Footer with date range, privacy note, and page number
  const footMcid = mcidToElem.length;
  ops.push(`/Artifact <</Type /Pagination /Subtype /Footer /MCID ${footMcid}>> BDC`);
  ops.push(`BT 1 0 0 1 50 32 Tm ${encodeTextRuns(c.footer, charToGid, usedGids, 8.5)} ET`);
  ops.push('EMC');
  const footElemId = addObj(
    `<< /Type /StructElem /S /P /P ${docElemId} /Pg ${pageId} /K ${footMcid} >>`,
  );
  mcidToElem.push(footElemId);
  structKids.push(footElemId);

  // Font streams (subset widths + full OFL-1.1 Noto Sans Bengali TTF)
  const wEntries = [...usedGids.keys()]
    .sort((a, b) => a - b)
    .map((gid) => `${gid} [${getAdvance(gid)}]`)
    .join(' ');
  const compressedFont = deflateSync(fontBytes);
  const compressedContent = deflateSync(Buffer.from(ops.join('\n'), 'utf8'));
  const toUnicodeCmap = deflateSync(Buffer.from(buildToUnicodeCmap(usedGids), 'utf8'));

  objects[fontFileId - 1] = {
    dict: `<< /Length ${compressedFont.length} /Length1 ${fontBytes.length} /Filter /FlateDecode >>`,
    stream: compressedFont,
  };
  objects[descriptorId - 1] =
    `<< /Type /FontDescriptor /FontName /NotoSansBengali /Flags 32 /FontBBox [-620 -350 1300 950] /ItalicAngle 0 /Ascent 880 /Descent -220 /CapHeight 700 /StemV 80 /FontFile2 ${fontFileId} 0 R >>`;
  objects[cidFontId - 1] =
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /NotoSansBengali /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptorId} 0 R /CIDToGIDMap /Identity /DW 600 /W [${wEntries}] >>`;
  objects[toUnicodeId - 1] = {
    dict: `<< /Length ${toUnicodeCmap.length} /Filter /FlateDecode >>`,
    stream: toUnicodeCmap,
  };
  objects[fontId - 1] =
    `<< /Type /Font /Subtype /Type0 /BaseFont /NotoSansBengali /Encoding /Identity-H /DescendantFonts [${cidFontId} 0 R] /ToUnicode ${toUnicodeId} 0 R >>`;
  objects[latinFontId - 1] =
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`;
  objects[contentId - 1] = {
    dict: `<< /Length ${compressedContent.length} /Filter /FlateDecode >>`,
    stream: compressedContent,
  };
  objects[pageId - 1] =
    `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /StructParents 0 /Resources << /Font << /F1 ${fontId} 0 R /F2 ${latinFontId} 0 R >> >> /Contents ${contentId} 0 R >>`;
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageId} 0 R] /Count 1 >>`;
  objects[parentTreeId - 1] =
    `<< /Nums [0 [${mcidToElem.map((id) => `${id} 0 R`).join(' ')}]] >>`;
  objects[docElemId - 1] =
    `<< /Type /StructElem /S /Document /Lang (${c.lang}) /P ${structRootId} 0 R /K [${structKids.map((id) => `${id} 0 R`).join(' ')}] >>`;
  objects[structRootId - 1] =
    `<< /Type /StructTreeRoot /K [${docElemId} 0 R] /ParentTree ${parentTreeId} 0 R /ParentTreeNextKey 1 >>`;
  objects[catalogId - 1] =
    `<< /Type /Catalog /Pages ${pagesId} 0 R /Lang (${c.lang}) /MarkInfo << /Marked true >> /ViewerPreferences << /DisplayDocTitle true >> /StructTreeRoot ${structRootId} 0 R >>`;

  const infoId = addObj(
    `<< /Title ${pdfTextUtf16(c.docTitle)} /Author (Panic Support) /Subject ${pdfTextUtf16(c.period)} /Producer (Panic Support accessible fixture builder) >>`,
  );

  // Serialize binary PDF with accurate xref table.
  const parts = [Buffer.from('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n', 'binary')];
  let offset = parts[0].length;
  const xref = [0];

  for (let i = 0; i < objects.length; i += 1) {
    xref.push(offset);
    const obj = objects[i];
    const header = Buffer.from(`${i + 1} 0 obj\n`, 'utf8');
    parts.push(header);
    offset += header.length;
    if (typeof obj === 'string') {
      const body = Buffer.from(`${obj}\nendobj\n`, 'utf8');
      parts.push(body);
      offset += body.length;
    } else {
      const d = Buffer.from(`${obj.dict}\nstream\n`, 'utf8');
      const end = Buffer.from('\nendstream\nendobj\n', 'utf8');
      parts.push(d, obj.stream, end);
      offset += d.length + obj.stream.length + end.length;
    }
  }

  const xrefOffset = offset;
  const xrefLines = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...xref.slice(1).map((pos) => `${String(pos).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>`,
    'startxref',
    String(xrefOffset),
    '%%EOF\n',
  ];
  parts.push(Buffer.from(xrefLines.join('\n'), 'utf8'));
  return Buffer.concat(parts);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const outDir = process.argv[2] ?? '/tmp';
  for (const lang of ['en', 'bn']) {
    const out = resolve(outDir, `report-fixture-${lang}.pdf`);
    writeFileSync(out, buildAccessiblePdfFixture(lang));
    console.log(`Wrote ${out}`);
  }
}
