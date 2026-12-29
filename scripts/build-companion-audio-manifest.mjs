#!/usr/bin/env node
import fs from 'node:fs';
import { MANIFEST_PATH, buildManifest } from './companion-audio-lib.mjs';
import { loadScriptLines } from './load-ts-module.mjs';

const write = process.argv.includes('--write');
const lines = await loadScriptLines();
const manifest = buildManifest(lines);
const json = `${JSON.stringify(manifest, null, 2)}\n`;

if (write) {
  fs.writeFileSync(MANIFEST_PATH, json);
  console.log(
    `wrote ${MANIFEST_PATH}: ${manifest.entries.length} lines, ${manifest.totalOutputs} outputs, ${manifest.legacy.length} legacy exclusions`,
  );
} else {
  const current = fs.existsSync(MANIFEST_PATH)
    ? fs.readFileSync(MANIFEST_PATH, 'utf8')
    : '';
  if (current === json) {
    console.log(`${MANIFEST_PATH} is up to date`);
  } else {
    console.error(
      `${MANIFEST_PATH} is out of date; run node scripts/build-companion-audio-manifest.mjs --write`,
    );
    process.exitCode = 1;
  }
}
