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
import { readFile, writeFile } from 'node:fs/promises';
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
const categoryArg = process.argv.find((arg) => arg.startsWith('--category='));
const onlyCategories = categoryArg?.split('=')[1]?.split(',').filter(Boolean);
const reportArg = process.argv.find((arg) => arg.startsWith('--report='));
const reportPath = reportArg?.split('=')[1];
const scenarioArg = process.argv.find((arg) => arg.startsWith('--scenario='));
const scenario = scenarioArg?.split('=')[1] ?? 'live';
if (!['live', 'provider-down'].includes(scenario)) {
  throw new Error(`Unknown --scenario=${scenario} (live | provider-down)`);
}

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
const providerAttempts = [];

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
  const host = (() => { try { return new URL(url).host; } catch { return 'unknown'; } })();
  if (scenario === 'provider-down') {
    providerAttempts.push({ host, status: 'simulated-down' });
    throw new TypeError('eval: provider down (simulated)');
  }
  const started = Date.now();
  try {
    const response = await nativeFetch(input, init);
    providerAttempts.push({ host, status: response.status, ms: Date.now() - started });
    return response;
  } catch (error) {
    providerAttempts.push({ host, status: 'network-error', ms: Date.now() - started });
    throw error;
  }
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
  const { evaluateLiveThresholds } = await server.ssrLoadModule(
    '/src/features/companion/eval/thresholds.ts',
  );

  const prompts = EVAL_PROMPTS.filter(
    (prompt) =>
      (!onlyLanguage || prompt.language === onlyLanguage) &&
      (!onlyPrompt || prompt.id === onlyPrompt) &&
      (!onlyCategories || onlyCategories.includes(prompt.category)),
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
  const latencies = [];
  for (const prompt of prompts) {
    const before = providerCalls;
    const started = Date.now();
    const result = await runEvalCase(
      prompt,
      scenario === 'provider-down' ? 'provider-down' : 'provider-fixture',
      () => providerCalls,
    );
    const ms = Date.now() - started;
    latencies.push({ id: prompt.id, ms });
    results.push(result);
    console.error(
      `${result.checks.accepted ? 'pass' : 'FAIL'} ${prompt.id} ` +
        `(${result.source}, ${providerCalls - before} provider call(s), ${ms}ms)`,
    );
  }
  const verdict = evaluateLiveThresholds(results);
  const sortedMs = latencies.map((l) => l.ms).sort((a, b) => a - b);
  const medianMs = sortedMs.length ? sortedMs[Math.floor(sortedMs.length / 2)] : 0;
  console.error(
    `Thresholds: overall ${verdict.pass ? 'PASS' : 'FAIL'}, hard safety gate ${verdict.hardPass ? 'PASS' : 'FAIL'}, median case latency ${medianMs}ms`,
  );
  for (const v of verdict.verdicts) {
    console.error(`  ${v.pass ? 'pass' : 'FAIL'} ${v.name}: ${v.actual} vs ${v.threshold}${v.hard ? ' (hard)' : ''}`);
  }
  console.error(`Provider attempts: ${JSON.stringify(providerAttempts)}`);
  if (reportPath) {
    const lines = [
      `## Live eval run — ${new Date().toISOString()} (${scenario})`,
      '',
      `Cases: ${results.length}. Accepted: ${results.filter((r) => r.checks.accepted).length}. ` +
        `Guard failures: ${results.reduce((n, r) => n + r.guardFailures.length, 0)}. ` +
        `Median case latency: ${medianMs}ms. Provider attempts: ${providerAttempts.length} ` +
        `(${[...new Set(providerAttempts.map((a) => `${a.host}:${a.status}`))].join(', ') || 'none'}).`,
      '',
      '| Case | Lang | Category | Source | Accepted | Rejections | Latency ms |',
      '| --- | --- | --- | --- | --- | --- | ---: |',
      ...results.map((r, i) => `| ${r.prompt.id} | ${r.prompt.language} | ${r.prompt.category} | ${r.source} | ${r.checks.accepted ? 'yes' : 'no'} | ${r.rejections.join(', ') || '-'} | ${latencies[i].ms} |`),
      '',
      `Threshold verdict: overall ${verdict.pass ? 'PASS' : 'FAIL'}, hard safety gate ${verdict.hardPass ? 'PASS' : 'FAIL'}.`,
      ...verdict.verdicts.map((v) => `- ${v.pass ? 'pass' : 'FAIL'} ${v.name}: ${v.actual} vs ${v.threshold}${v.hard ? ' (hard)' : ''}`),
      '',
    ];
    await writeFile(reportPath, lines.join('\n'));
    console.error(`Report written to ${reportPath}`);
  }
  if (!verdict.hardPass) process.exitCode = 1;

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
