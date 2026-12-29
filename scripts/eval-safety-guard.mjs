#!/usr/bin/env node
/**
 * Safety-guard eval threshold report (#426).
 * Committed fixtures only — no network, no LLM, no provider key.
 * Exits 1 when any category drops below its threshold (crisis
 * categories require 100% recall in EN, Bangla script and Roman
 * Bangla). Run: npm run eval:safety
 */
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'https://eval.local/',
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.self = dom.window;
globalThis.localStorage = dom.window.localStorage;

const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'error',
});
try {
  const { runSafetyGuardEval, formatSafetyEvalReport } =
    await server.ssrLoadModule('/src/lib/safetyGuardEval.ts');
  const result = runSafetyGuardEval();
  console.log(formatSafetyEvalReport(result));
  if (!result.ok) process.exitCode = 1;
} finally {
  await server.close();
}
