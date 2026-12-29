#!/usr/bin/env node
import {
  AUDIO_BUDGETS,
  formatBytes,
  formatDuration,
  readManifest,
  validateManifest,
} from './companion-audio-lib.mjs';
import { loadPrecacheSelect, loadScriptLines } from './load-ts-module.mjs';

const manifest = readManifest();
const lines = await loadScriptLines();
const precacheSelect = await loadPrecacheSelect();
const result = validateManifest(manifest, lines, {
  root: process.cwd(),
  precacheSelect,
});
const { stats } = result;

console.log('Companion fixed-line audio validation');
console.log(
  `  manifest: ${stats.manifestLines} lines -> ${stats.outputs} outputs; ${stats.legacy} legacy files allowlisted`,
);
console.log(
  `  parity: ${stats.parityMissing} missing, ${stats.parityOrphans} orphan, ${stats.duplicateOutputs} duplicate`,
);
console.log(
  `  captions: ${stats.captionMismatches} mismatches (captions are the generation source)`,
);
console.log(
  `  audio: ${stats.files - stats.decodeFailures}/${stats.files} parsed; duration ${formatDuration(stats.minDuration)}-${formatDuration(stats.maxDuration)}`,
);
console.log(
  `  size: ${formatBytes(stats.totalBytes)} total (budget ${formatBytes(AUDIO_BUDGETS.maxTotalBytes)}); max ${formatBytes(stats.maxBytes)} (budget ${formatBytes(AUDIO_BUDGETS.maxFileBytes)})`,
);
console.log(
  `  precache: ${stats.precacheSafe === null ? 'not checked' : stats.precacheSafe ? 'companion audio excluded' : 'FAILED'}`,
);

for (const warning of result.warnings) {
  console.warn(`WARN: ${warning}`);
}
for (const error of result.errors) {
  console.error(`ERROR: ${error}`);
}

if (!result.ok) {
  console.error(`\n${result.errors.length} validation error(s)`);
  process.exitCode = 1;
} else {
  console.log('\nAll companion audio checks passed.');
}
