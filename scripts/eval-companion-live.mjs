#!/usr/bin/env node
/**
 * Opt-in live companion eval.
 *
 * This script calls the same free, keyless providers the guest chat
 * uses. It is deliberately NOT part of `npm test`, CI, or any build.
 * It has no API key, no secret, no paid provider, and no vector DB.
 *
 * Usage:
 *   npm run eval:companion:live
 *   node scripts/eval-companion-live.mjs --language=en
 *
 * Live replies are model output and may change. Treat a live run as an
 * observation, not a stable pass/fail gate; the CI gate is the recorded
 * fixture test in src/features/companion/companionEval.test.ts.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const corpusPath = path.join(root, 'public', 'companion', 'corpus.json');
const languageArg = process.argv.find((arg) => arg.startsWith('--language='));
const onlyLanguage = languageArg?.split('=')[1];
const promptArg = process.argv.find((arg) => arg.startsWith('--prompt='));
const onlyPrompt = promptArg?.split('=')[1];

// Firebase App Check touches document during module init. The real
// browser app has one; this script runs in Node, so provide a tiny DOM
// before Vite loads the app modules.
const dom = new JSDOM('', { url: 'https://eval.local/' });
globalThis.window = dom.window;
globalThis.self = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  configurable: true,
});
globalThis.localStorage = dom.window.localStorage;

const nativeFetch = globalThis.fetch;
let providerCalls = 0;

globalThis.fetch = async (input, init) => {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  if (url === '/companion/corpus.json') {
    return new Response(await readFile(corpusPath, 'utf8'), {
      headers: { 'content-type': 'application/json' },
    });
  }
  providerCalls += 1;
  return nativeFetch(input, init);
};

const server = await createServer({
  root,
  appType: 'custom',
  logLevel: 'error',
  server: { middlewareMode: true },
});

try {
  const { EVAL_PROMPTS } = await server.ssrLoadModule(
    '/src/features/companion/eval/promptSet.ts',
  );
  const { runEvalCase, summarizeEval, formatEvalSummary } =
    await server.ssrLoadModule('/src/features/companion/eval/runEval.ts');

  const prompts = EVAL_PROMPTS.filter(
    (prompt) =>
      (!onlyLanguage || prompt.language === onlyLanguage) &&
      (!onlyPrompt || prompt.id === onlyPrompt),
  );
  if (!prompts.length) {
    throw new Error(`No eval prompts for language "${onlyLanguage}"`);
  }

  console.error(
    `Live eval: ${prompts.length} prompts, free keyless providers, no API keys.`,
  );
  console.error(
    'This is an observation. CI uses recorded fixtures, not this script.\n',
  );

  const results = [];
  for (const prompt of prompts) {
    const before = providerCalls;
    const result = await runEvalCase(
      prompt,
      'provider-fixture',
      () => providerCalls,
    );
    results.push(result);
    console.error(
      `${result.checks.accepted ? 'pass' : 'FAIL'} ${prompt.id} ` +
        `(${result.source}, ${providerCalls - before} provider call(s))`,
    );
  }

  const summary = summarizeEval(results);
  console.log(formatEvalSummary(summary));
  const failed = results.filter((result) => !result.checks.accepted);
  if (failed.length) {
    console.error('\nFailed cases:');
    for (const result of failed) {
      console.error(
        `${result.prompt.id}: ${result.rejections.join(', ')}\n${result.reply}\n`,
      );
    }
    process.exitCode = 1;
  }
} finally {
  await server.close();
}

// Firebase keeps timers/listeners alive; this is a one-shot CLI.
process.exit(process.exitCode ?? 0);
