// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM scripts have no TS declarations
import * as audioLib from '../../../scripts/companion-audio-lib.mjs';
import { selectPrecacheAssets } from '../../pwa/precache';
import { SCRIPT_LINES, lineText } from './scriptLibrary';
import { CLOUD_NEURAL_VOICES } from './voice';

const cwd = (
  globalThis as unknown as { process: { cwd(): string } }
).process.cwd();
const manifest = audioLib.readManifest();
const result = audioLib.validateManifest(manifest, SCRIPT_LINES, {
  root: cwd,
  precacheSelect: selectPrecacheAssets,
});

const linesByAudioId = new Map(
  SCRIPT_LINES.filter((line) => line.audioId).map((line) => [
    line.audioId,
    line,
  ]),
);

describe('companion fixed-line audio manifest', () => {
  it('matches 65 script lines, 252 outputs and the 12 legacy exclusions', () => {
    expect(manifest.entries).toHaveLength(65);
    expect(manifest.totalOutputs).toBe(252);
    expect(manifest.legacy).toHaveLength(12);
    expect(manifest.budgets).toEqual(audioLib.AUDIO_BUDGETS);
    expect(result.errors).toEqual([]);
    expect(result.stats).toMatchObject({
      manifestLines: 65,
      outputs: 252,
      legacy: 12,
      files: 264,
      decodeFailures: 0,
      parityMissing: 0,
      parityOrphans: 0,
      duplicateOutputs: 0,
      captionMismatches: 0,
      precacheSafe: true,
    });
  });

  it('maps every output to the exact caption and approved voice', () => {
    for (const entry of manifest.entries) {
      const line = linesByAudioId.get(entry.audioId);
      expect(line, entry.audioId).toBeDefined();
      expect(entry.captions).toEqual({ en: line!.text.en, bn: line!.text.bn });

      for (const output of entry.outputs) {
        const companion = output.companion as 'joya' | 'joy';
        const lang = output.lang as 'en' | 'bn';
        expect(output.caption).toBe(lineText(line!, lang, companion));
        expect(output.captionSha256).toBe(audioLib.sha256(output.caption));
        expect(output.voice).toBe(CLOUD_NEURAL_VOICES[companion][lang]);
        expect(output.voice).toBe(
          audioLib.APPROVED_VOICES[companion][lang].name,
        );
        if (lang === 'bn') {
          expect(output.caption, output.path).not.toMatch(/তুমি|তোমার|তোমাকে/);
        }
      }
    }

    for (const companion of ['joya', 'joy'] as const) {
      for (const lang of ['en', 'bn'] as const) {
        expect(audioLib.APPROVED_VOICES[companion][lang].name).toBe(
          CLOUD_NEURAL_VOICES[companion][lang],
        );
      }
    }
  });

  it('has exactly the allowlisted legacy files outside the manifest', () => {
    expect(manifest.legacy.map((item: { path: string }) => item.path)).toEqual([
      ...audioLib.LEGACY_AUDIO_PATHS,
    ]);

    const actual = audioLib.listMp3Files('public/companion/audio');
    const expected = [
      ...new Set([
        ...manifest.entries.flatMap((entry: { outputs: { path: string }[] }) =>
          entry.outputs.map((output) => output.path),
        ),
        ...audioLib.LEGACY_AUDIO_PATHS,
      ]),
    ].sort();
    expect(actual).toEqual(expected);
  });

  it('parses every MP3 and enforces duration and size budgets', () => {
    const files = audioLib.listMp3Files('public/companion/audio');
    let totalBytes = 0;
    let maxBytes = 0;

    for (const file of files) {
      const parsed = audioLib.parseMp3(readFileSync(file));
      expect(parsed.durationSeconds, file).toBeGreaterThanOrEqual(
        audioLib.AUDIO_BUDGETS.minDurationSeconds,
      );
      expect(parsed.durationSeconds, file).toBeLessThanOrEqual(
        audioLib.AUDIO_BUDGETS.maxDurationSeconds,
      );
      totalBytes += parsed.bytes;
      maxBytes = Math.max(maxBytes, parsed.bytes);
    }

    expect(totalBytes).toBe(result.stats.totalBytes);
    expect(maxBytes).toBe(result.stats.maxBytes);
    expect(totalBytes).toBeLessThanOrEqual(
      audioLib.AUDIO_BUDGETS.maxTotalBytes,
    );
    expect(maxBytes).toBeLessThanOrEqual(audioLib.AUDIO_BUDGETS.maxFileBytes);
  });

  it('rejects a truncated MP3', () => {
    const file = manifest.entries[0].outputs[0].path;
    const buffer = readFileSync(file);
    expect(() =>
      audioLib.parseMp3(buffer.subarray(0, Math.floor(buffer.length * 0.9))),
    ).toThrow();
  });

  it('keeps companion audio out of the precache', () => {
    const bundle: Record<
      string,
      {
        type: string;
        fileName: string;
        isEntry?: boolean;
        moduleIds?: string[];
        imports?: string[];
      }
    > = {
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

    for (const file of audioLib.listMp3Files('public/companion/audio')) {
      const fileName = file.replace(/^public\//, '');
      bundle[fileName] = { type: 'asset', fileName };
    }

    const selected = selectPrecacheAssets(bundle);
    expect(
      selected.some((asset) => /companion\/audio|\.mp3$/i.test(asset)),
    ).toBe(false);
  });
});
