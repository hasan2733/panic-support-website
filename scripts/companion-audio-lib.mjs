import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

export const AUDIO_ROOT = 'public/companion/audio';
export const MANIFEST_PATH = 'scripts/companion-audio.manifest.json';
export const COMPANION_IDS = Object.freeze(['joya', 'joy']);
export const LANGS = Object.freeze(['en', 'bn']);

/**
 * Approved clean-licence voices for the fixed-line pack. The names must
 * match CLOUD_NEURAL_VOICES in src/features/companion/voice.ts; the
 * manifest test enforces that.
 */
export const APPROVED_VOICES = Object.freeze({
  joya: {
    en: { name: 'en-US-AriaNeural', rate: '0%', pitch: '0Hz' },
    bn: { name: 'bn-BD-NabanitaNeural', rate: '0%', pitch: '0Hz' },
  },
  joy: {
    en: { name: 'en-US-AndrewNeural', rate: '0%', pitch: '0Hz' },
    bn: { name: 'bn-BD-PradeepNeural', rate: '0%', pitch: '0Hz' },
  },
});

const COMPANION_NAMES = Object.freeze({
  joya: { en: 'Joya', bn: 'জয়া' },
  joy: { en: 'Joy', bn: 'জয়' },
});

const LEGACY_KINDS = ['greeting', 'panic-guide', 'crisis'];

/**
 * The older top-level fixedAudio fallbacks still referenced by
 * CompanionPrototype/offlinePack. They are not part of the 252-line
 * manifest, so the pipeline lists them but never regenerates them.
 */
export const LEGACY_AUDIO_PATHS = Object.freeze(
  COMPANION_IDS.flatMap((companion) =>
    LANGS.flatMap((lang) =>
      LEGACY_KINDS.map(
        (kind) => `${AUDIO_ROOT}/${companion}-${lang}-${kind}.mp3`,
      ),
    ),
  ).sort(),
);

export const LEGACY_REASON =
  'Legacy fixedAudio fallback still referenced by CompanionPrototype/offlinePack; excluded from the 252-line manifest and not regenerated.';

export const AUDIO_BUDGETS = Object.freeze({
  maxTotalBytes: 16 * 1024 * 1024,
  maxFileBytes: 160 * 1024,
  minDurationSeconds: 0.2,
  maxDurationSeconds: 120,
});

const BITRATES_KBPS = {
  // MPEG-1 Layer III
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  // MPEG-2 / MPEG-2.5 Layer III
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};

const SAMPLE_RATES = {
  1: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  25: [11025, 12000, 8000],
};

export function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function outputAvailable(companion, lang, audioId) {
  if (audioId === 'switch_to_joya' && companion !== 'joya') return false;
  if (audioId === 'switch_to_joy' && companion !== 'joy') return false;
  if (audioId === 'switch_language_bn' && lang !== 'bn') return false;
  if (audioId === 'switch_language_en' && lang !== 'en') return false;
  return true;
}

export function resolveCaption(line, lang, companion) {
  return line.text[lang].replace('{name}', COMPANION_NAMES[companion][lang]);
}

export function expectedOutputs(line) {
  const outputs = [];
  for (const companion of COMPANION_IDS) {
    for (const lang of LANGS) {
      if (!outputAvailable(companion, lang, line.audioId)) continue;
      const voice = APPROVED_VOICES[companion][lang];
      const caption = resolveCaption(line, lang, companion);
      outputs.push({
        companion,
        lang,
        voice: voice.name,
        rate: voice.rate,
        pitch: voice.pitch,
        path: `${AUDIO_ROOT}/${companion}/${lang}/${line.audioId}.mp3`,
        caption,
        captionSha256: sha256(caption),
      });
    }
  }
  return outputs;
}

export function buildManifest(lines) {
  const entries = lines
    .filter((line) => line.audioId)
    .map((line) => ({
      audioId: line.audioId,
      lineId: line.id,
      category: line.category,
      captions: { en: line.text.en, bn: line.text.bn },
      outputs: expectedOutputs(line),
    }));

  return {
    schemaVersion: 1,
    source: 'src/features/companion/scriptLibrary.ts',
    generator: 'scripts/build-companion-audio-manifest.mjs',
    totalOutputs: entries.reduce((sum, entry) => sum + entry.outputs.length, 0),
    voices: APPROVED_VOICES,
    budgets: AUDIO_BUDGETS,
    entries,
    legacy: LEGACY_AUDIO_PATHS.map((legacyPath) => ({
      path: legacyPath,
      reason: LEGACY_REASON,
    })),
  };
}

export function readManifest(file = MANIFEST_PATH) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function listMp3Files(root = AUDIO_ROOT) {
  const base = path.resolve(root);
  if (!fs.existsSync(base)) return [];
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.mp3')) {
        files.push(
          path.relative(process.cwd(), full).split(path.sep).join('/'),
        );
      }
    }
  };
  walk(base);
  return files.sort();
}

function syncsafeInt(buffer, offset) {
  return (
    ((buffer[offset] & 0x7f) << 21) |
    ((buffer[offset + 1] & 0x7f) << 14) |
    ((buffer[offset + 2] & 0x7f) << 7) |
    (buffer[offset + 3] & 0x7f)
  );
}

/**
 * Structural MP3 verification without ffmpeg: every byte from the first
 * frame to the end must belong to a valid MPEG Layer III frame. This
 * catches truncation, junk and impossible headers, and derives duration
 * from frame count. It does not decode PCM.
 */
export function parseMp3(buffer) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
  let start = 0;
  let end = buffer.length;

  if (
    buffer.length >= 10 &&
    buffer.toString('latin1', 0, 3) === 'ID3'
  ) {
    const size = syncsafeInt(buffer, 6);
    const footer = (buffer[5] & 0x10) === 0x10 ? 10 : 0;
    start = 10 + size + footer;
  }
  if (
    buffer.length >= 128 &&
    buffer.toString('latin1', buffer.length - 128, buffer.length - 125) ===
      'TAG'
  ) {
    end -= 128;
  }
  if (start >= end) throw new Error('MP3 has no audio frames');

  let offset = start;
  let frames = 0;
  let samples = 0;
  let sampleRate = null;
  let channels = null;
  let version = null;
  let minBitrate = Infinity;
  let maxBitrate = 0;

  while (offset + 4 <= end) {
    if (buffer[offset] !== 0xff || (buffer[offset + 1] & 0xe0) !== 0xe0) {
      throw new Error(`MP3 lost frame sync at byte ${offset}`);
    }

    const b2 = buffer[offset + 1];
    const b3 = buffer[offset + 2];
    const b4 = buffer[offset + 3];
    const versionBits = (b2 >> 3) & 0x03;
    const layerBits = (b2 >> 1) & 0x03;

    if (versionBits === 1) {
      throw new Error(`MP3 reserved version at byte ${offset}`);
    }
    if (layerBits !== 1) {
      throw new Error(`MP3 is not Layer III at byte ${offset}`);
    }

    const mpegVersion = versionBits === 3 ? 1 : versionBits === 2 ? 2 : 25;
    const bitrateIndex = (b3 >> 4) & 0x0f;
    const sampleRateIndex = (b3 >> 2) & 0x03;
    const padding = (b3 >> 1) & 0x01;

    if (bitrateIndex === 0 || bitrateIndex === 0x0f) {
      throw new Error(`MP3 invalid bitrate at byte ${offset}`);
    }

    const bitrate =
      BITRATES_KBPS[mpegVersion === 1 ? 1 : 2][bitrateIndex];
    const rate = SAMPLE_RATES[mpegVersion][sampleRateIndex];
    if (!bitrate || !rate) {
      throw new Error(`MP3 invalid bitrate/sample rate at byte ${offset}`);
    }

    const frameLength =
      (mpegVersion === 1
        ? Math.floor((144 * bitrate * 1000) / rate)
        : Math.floor((72 * bitrate * 1000) / rate)) + padding;
    if (frameLength < 4 || offset + frameLength > end) {
      throw new Error(`MP3 truncated frame at byte ${offset}`);
    }

    frames += 1;
    samples += mpegVersion === 1 ? 1152 : 576;
    sampleRate = rate;
    version = mpegVersion;
    channels = ((b4 >> 6) & 0x03) === 3 ? 1 : 2;
    minBitrate = Math.min(minBitrate, bitrate);
    maxBitrate = Math.max(maxBitrate, bitrate);
    offset += frameLength;
  }

  if (offset !== end) {
    throw new Error(`MP3 has ${end - offset} trailing bytes`);
  }
  if (!frames || !sampleRate) throw new Error('MP3 has no audio frames');

  return {
    frames,
    durationSeconds: samples / sampleRate,
    sampleRate,
    channels,
    version,
    bitrateKbpsMin: minBitrate,
    bitrateKbpsMax: maxBitrate,
    bytes: buffer.length,
  };
}

function fail(errors, message) {
  errors.push(message);
}

function checkCaption(errors, stats, entry, line, output, expected) {
  if (
    typeof output.caption !== 'string' ||
    !APPROVED_VOICES[output.companion]?.[output.lang]
  ) {
    fail(errors, `${entry.audioId}: malformed output entry`);
    return;
  }
  if (output.caption !== expected.caption) {
    stats.captionMismatches += 1;
    fail(
      errors,
      `${entry.audioId}: ${output.companion}/${output.lang} caption does not match the script line`,
    );
  }
  if (output.captionSha256 !== sha256(output.caption)) {
    stats.captionMismatches += 1;
    fail(
      errors,
      `${entry.audioId}: ${output.companion}/${output.lang} caption hash is stale`,
    );
  }
  if (output.voice !== APPROVED_VOICES[output.companion][output.lang].name) {
    fail(
      errors,
      `${entry.audioId}: ${output.companion}/${output.lang} uses ${output.voice}, expected ${APPROVED_VOICES[output.companion][output.lang].name}`,
    );
  }
  if (
    output.rate !== APPROVED_VOICES[output.companion][output.lang].rate ||
    output.pitch !== APPROVED_VOICES[output.companion][output.lang].pitch
  ) {
    fail(
      errors,
      `${entry.audioId}: ${output.companion}/${output.lang} has unexpected rate/pitch`,
    );
  }
  if (line && output.caption !== resolveCaption(line, output.lang, output.companion)) {
    stats.captionMismatches += 1;
    fail(
      errors,
      `${entry.audioId}: ${output.companion}/${output.lang} caption differs from lineText`,
    );
  }
}

export function validateManifest(
  manifest,
  lines,
  { root = process.cwd(), precacheSelect = null } = {},
) {
  const errors = [];
  const warnings = [];
  const stats = {
    manifestLines: 0,
    outputs: 0,
    legacy: 0,
    files: 0,
    decodeFailures: 0,
    parityMissing: 0,
    parityOrphans: 0,
    duplicateOutputs: 0,
    captionMismatches: 0,
    totalBytes: 0,
    maxBytes: 0,
    minDuration: Infinity,
    maxDuration: 0,
    precacheSafe: null,
  };

  if (manifest.schemaVersion !== 1) {
    fail(errors, `manifest schemaVersion is ${manifest.schemaVersion}, expected 1`);
  }
  if (!isDeepStrictEqual(manifest.voices, APPROVED_VOICES)) {
    fail(errors, 'manifest voices do not match APPROVED_VOICES');
  }
  if (!isDeepStrictEqual(manifest.budgets, AUDIO_BUDGETS)) {
    fail(errors, 'manifest budgets do not match AUDIO_BUDGETS');
  }

  const audioLines = lines.filter((line) => line.audioId);
  const lineByAudioId = new Map();
  for (const line of audioLines) {
    if (lineByAudioId.has(line.audioId)) {
      fail(errors, `duplicate script audioId: ${line.audioId}`);
    }
    lineByAudioId.set(line.audioId, line);
  }

  const entries = Array.isArray(manifest.entries) ? manifest.entries : [];
  const seenAudioIds = new Set();
  const outputPaths = new Set();
  const manifestEntriesByAudioId = new Map();
  stats.manifestLines = entries.length;

  for (const entry of entries) {
    if (!entry || typeof entry.audioId !== 'string') {
      fail(errors, 'manifest entry without an audioId');
      continue;
    }
    if (manifestEntriesByAudioId.has(entry.audioId)) {
      fail(errors, `duplicate manifest entry: ${entry.audioId}`);
    }
    manifestEntriesByAudioId.set(entry.audioId, entry);

    const line = lineByAudioId.get(entry.audioId);
    if (!line) {
      stats.parityOrphans += 1;
      fail(errors, `manifest entry ${entry.audioId} has no script line`);
      continue;
    }
    seenAudioIds.add(entry.audioId);

    if (entry.lineId !== line.id) {
      fail(errors, `${entry.audioId}: lineId is ${entry.lineId}, expected ${line.id}`);
    }
    if (entry.category !== line.category) {
      fail(errors, `${entry.audioId}: category is ${entry.category}, expected ${line.category}`);
    }
    if (
      entry.captions?.en !== line.text.en ||
      entry.captions?.bn !== line.text.bn
    ) {
      fail(errors, `${entry.audioId}: template captions differ from scriptLibrary`);
    }

    const expected = expectedOutputs(line);
    const outputs = Array.isArray(entry.outputs) ? entry.outputs : [];
    if (outputs.length !== expected.length) {
      fail(
        errors,
        `${entry.audioId}: has ${outputs.length} outputs, expected ${expected.length}`,
      );
    }

    const expectedByKey = new Map(
      expected.map((output) => [`${output.companion}/${output.lang}`, output]),
    );
    for (const output of outputs) {
      const key = `${output.companion}/${output.lang}`;
      const match = expectedByKey.get(key);
      if (!match) {
        fail(errors, `${entry.audioId}: unexpected output ${key}`);
        continue;
      }
      if (output.path !== match.path) {
        fail(errors, `${entry.audioId}: ${key} path is ${output.path}, expected ${match.path}`);
      }
      checkCaption(errors, stats, entry, line, output, match);
      if (outputPaths.has(output.path)) {
        stats.duplicateOutputs += 1;
        fail(errors, `duplicate output path: ${output.path}`);
      }
      outputPaths.add(output.path);
      stats.outputs += 1;
    }
  }

  for (const line of audioLines) {
    if (!seenAudioIds.has(line.audioId)) {
      stats.parityMissing += 1;
      fail(errors, `script line ${line.audioId} is missing from the manifest`);
    }
  }

  if (manifest.totalOutputs !== stats.outputs) {
    fail(
      errors,
      `manifest totalOutputs is ${manifest.totalOutputs}, counted ${stats.outputs}`,
    );
  }

  const legacyPaths = Array.isArray(manifest.legacy)
    ? manifest.legacy.map((item) => item.path).sort()
    : [];
  stats.legacy = legacyPaths.length;
  if (!isDeepStrictEqual(legacyPaths, [...LEGACY_AUDIO_PATHS])) {
    fail(errors, 'manifest legacy allowlist differs from LEGACY_AUDIO_PATHS');
  }

  const actualFiles = listMp3Files(path.join(root, AUDIO_ROOT));
  stats.files = actualFiles.length;
  const actualSet = new Set(actualFiles);
  const expectedFiles = new Set([...outputPaths, ...legacyPaths]);

  for (const expectedFile of expectedFiles) {
    if (!actualSet.has(expectedFile)) {
      fail(errors, `missing MP3: ${expectedFile}`);
    }
  }
  for (const actualFile of actualFiles) {
    if (!expectedFiles.has(actualFile)) {
      fail(errors, `orphan MP3: ${actualFile}`);
    }
  }

  for (const file of actualFiles) {
    const full = path.join(root, file);
    let size = 0;
    try {
      size = fs.statSync(full).size;
    } catch (err) {
      fail(errors, `${file}: ${err.message}`);
      continue;
    }
    stats.totalBytes += size;
    stats.maxBytes = Math.max(stats.maxBytes, size);
    if (size === 0) {
      fail(errors, `${file}: empty file`);
      continue;
    }
    try {
      const parsed = parseMp3(fs.readFileSync(full));
      if (parsed.durationSeconds < AUDIO_BUDGETS.minDurationSeconds) {
        fail(errors, `${file}: duration ${parsed.durationSeconds.toFixed(2)}s is too short`);
      }
      if (parsed.durationSeconds > AUDIO_BUDGETS.maxDurationSeconds) {
        fail(errors, `${file}: duration ${parsed.durationSeconds.toFixed(2)}s is too long`);
      }
      stats.minDuration = Math.min(stats.minDuration, parsed.durationSeconds);
      stats.maxDuration = Math.max(stats.maxDuration, parsed.durationSeconds);
    } catch (err) {
      stats.decodeFailures += 1;
      fail(errors, `${file}: ${err.message}`);
    }
  }

  if (stats.totalBytes > AUDIO_BUDGETS.maxTotalBytes) {
    fail(
      errors,
      `total audio is ${stats.totalBytes} bytes, budget ${AUDIO_BUDGETS.maxTotalBytes}`,
    );
  }
  if (stats.maxBytes > AUDIO_BUDGETS.maxFileBytes) {
    fail(
      errors,
      `largest file is ${stats.maxBytes} bytes, budget ${AUDIO_BUDGETS.maxFileBytes}`,
    );
  }

  if (precacheSelect) {
    const bundle = {
      'assets/index-test.js': {
        type: 'chunk',
        fileName: 'assets/index-test.js',
        isEntry: true,
        moduleIds: ['/src/App.tsx'],
        imports: [],
      },
      'assets/PanicMode-test.js': {
        type: 'chunk',
        fileName: 'assets/PanicMode-test.js',
        moduleIds: ['/src/components/PanicMode.tsx'],
        imports: [],
      },
    };
    for (const file of actualFiles) {
      const fileName = file.replace(/^public\//, '');
      bundle[fileName] = { type: 'asset', fileName };
    }
    const selected = precacheSelect(bundle);
    const unsafe = selected.filter(
      (asset) => /companion\/audio|\.mp3$/i.test(asset),
    );
    stats.precacheSafe = unsafe.length === 0;
    if (unsafe.length) {
      fail(errors, `precache contains companion audio: ${unsafe.join(', ')}`);
    }
  }

  if (stats.legacy > 0) {
    warnings.push(
      `${stats.legacy} legacy top-level MP3s are allowlisted and excluded from caption parity.`,
    );
  }
  if (stats.minDuration === Infinity) stats.minDuration = 0;

  return { ok: errors.length === 0, errors, warnings, stats };
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export function formatDuration(seconds) {
  return `${seconds.toFixed(2)}s`;
}
