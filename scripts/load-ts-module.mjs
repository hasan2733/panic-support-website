import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const cache = new Map();

/**
 * Load a type-only TS module (scriptLibrary/precache) from a plain Node
 * script without adding a runtime TS loader. The files imported here have
 * no runtime imports beyond types, so transpile + dynamic import is enough.
 */
export async function loadTsModule(file) {
  const key = path.resolve(file);
  if (cache.has(key)) return cache.get(key);

  const source = fs.readFileSync(key, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const temp = path.join(
    os.tmpdir(),
    `psw-ts-${process.pid}-${crypto.randomUUID()}.mjs`,
  );
  fs.writeFileSync(temp, output);
  try {
    const mod = await import(pathToFileURL(temp).href);
    cache.set(key, mod);
    return mod;
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

export async function loadScriptLines() {
  const mod = await loadTsModule(
    path.resolve('src/features/companion/scriptLibrary.ts'),
  );
  return mod.SCRIPT_LINES;
}

export async function loadPrecacheSelect() {
  const mod = await loadTsModule(path.resolve('src/pwa/precache.ts'));
  return mod.selectPrecacheAssets;
}
