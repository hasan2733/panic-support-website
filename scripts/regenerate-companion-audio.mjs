#!/usr/bin/env node
/**
 * Regenerate the fixed-line companion MP3s through Azure Speech.
 *
 * Dry-run is the default: no key is read, no network call is made and no
 * file is written. A real run needs --apply --confirm-cost plus
 * AZURE_SPEECH_KEY/AZURE_SPEECH_REGION in the environment, after the
 * maintainer has chosen the Azure account/plan and accepted the cost.
 */
import fs from 'node:fs';
import path from 'node:path';
import { MANIFEST_PATH, parseMp3, readManifest } from './companion-audio-lib.mjs';

const DEFAULT_OUT = 'voice-samples/companion-audio-regenerated';
const DEFAULT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';

function usage() {
  console.log(`Usage: node scripts/regenerate-companion-audio.mjs [options]

Dry-run (default):
  --manifest <file>       Manifest path (default ${MANIFEST_PATH})
  --out <dir>             Staging root (default ${DEFAULT_OUT})
  --only <audioId>        Limit to one or more audioIds (repeatable/comma)
  --companion <id>        joya or joy (repeatable/comma)
  --lang <code>           en or bn (repeatable/comma)
  --verbose               Print every planned output

Real run (spends Azure credit; maintainer decision required):
  --apply                 Synthesize MP3s into --out
  --confirm-cost          Required with --apply
  --force                 Overwrite existing staging files
  --concurrency <n>       Parallel requests (default 2)
  --format <format>       Azure output format (default ${DEFAULT_FORMAT})

Environment for --apply only:
  AZURE_SPEECH_KEY        Azure Speech key (never commit)
  AZURE_SPEECH_REGION     Azure region, e.g. southeastasia
  AZURE_SPEECH_ENDPOINT   Optional full endpoint override
`);
}

function parseArgs(argv) {
  const args = {
    apply: false,
    confirmCost: false,
    force: false,
    verbose: false,
    help: false,
    manifest: MANIFEST_PATH,
    out: DEFAULT_OUT,
    only: [],
    companions: [],
    langs: [],
    concurrency: 2,
    format: DEFAULT_FORMAT,
  };

  const addList = (target, value) => {
    target.push(...value.split(',').map((item) => item.trim()).filter(Boolean));
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) throw new Error(`Unknown argument: ${arg}`);
    const [name, inline] = arg.slice(2).split('=', 2);
    const next = () => {
      if (inline !== undefined) return inline;
      i += 1;
      if (i >= argv.length) throw new Error(`--${name} needs a value`);
      return argv[i];
    };

    switch (name) {
      case 'apply':
        args.apply = true;
        break;
      case 'confirm-cost':
        args.confirmCost = true;
        break;
      case 'force':
        args.force = true;
        break;
      case 'verbose':
        args.verbose = true;
        break;
      case 'help':
        args.help = true;
        break;
      case 'manifest':
        args.manifest = next();
        break;
      case 'out':
        args.out = next();
        break;
      case 'only':
        addList(args.only, next());
        break;
      case 'companion':
        addList(args.companions, next());
        break;
      case 'lang':
        addList(args.langs, next());
        break;
      case 'concurrency':
        args.concurrency = Number(next());
        break;
      case 'format':
        args.format = next();
        break;
      default:
        throw new Error(`Unknown argument: --${name}`);
    }
  }

  for (const companion of args.companions) {
    if (!['joya', 'joy'].includes(companion)) {
      throw new Error(`Unknown companion: ${companion}`);
    }
  }
  for (const lang of args.langs) {
    if (!['en', 'bn'].includes(lang)) throw new Error(`Unknown language: ${lang}`);
  }
  if (!Number.isInteger(args.concurrency) || args.concurrency < 1) {
    throw new Error('--concurrency must be a positive integer');
  }
  return args;
}

function selectJobs(manifest, args) {
  return manifest.entries.flatMap((entry) =>
    entry.outputs
      .filter((output) => {
        if (args.only.length && !args.only.includes(entry.audioId) && !args.only.includes(output.path)) {
          return false;
        }
        if (args.companions.length && !args.companions.includes(output.companion)) {
          return false;
        }
        if (args.langs.length && !args.langs.includes(output.lang)) {
          return false;
        }
        return true;
      })
      .map((output) => ({
        ...output,
        audioId: entry.audioId,
        lineId: entry.lineId,
      })),
  );
}

function stagingPath(outRoot, outputPath) {
  return path.join(
    outRoot,
    outputPath.replace(/^public\/companion\/audio\//, ''),
  );
}

function printDryRun(manifest, jobs, args) {
  const outRoot = path.resolve(args.out);
  const present = jobs.filter((job) => fs.existsSync(job.path)).length;
  const counts = new Map();
  for (const job of jobs) {
    const key = `${job.companion}/${job.lang}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  console.log('DRY RUN — no Azure calls, no key read, no files written.');
  console.log(
    `Manifest: ${manifest.entries.length} lines -> ${manifest.totalOutputs} outputs; ${manifest.legacy.length} legacy files excluded`,
  );
  console.log(`Selected: ${jobs.length} outputs`);
  for (const [key, count] of [...counts.entries()].sort()) {
    console.log(`  ${key}: ${count} files`);
  }
  console.log(`Existing in public/: ${present}/${jobs.length}`);
  console.log(`Staging root: ${outRoot}`);
  console.log('');

  const shown = args.verbose ? jobs : jobs.slice(0, 10);
  for (const job of shown) {
    console.log(
      `  ${job.path} <- ${job.voice} (${job.rate}/${job.pitch}); caption ${job.caption.length} chars, sha256 ${job.captionSha256.slice(0, 12)}…`,
    );
  }
  if (shown.length < jobs.length) {
    console.log(`  … ${jobs.length - shown.length} more (use --verbose to list all)`);
  }

  console.log('');
  console.log('To run for real, after the Azure account/plan and cost decision:');
  console.log('  export AZURE_SPEECH_KEY="..."        # secret store, never commit');
  console.log('  export AZURE_SPEECH_REGION="..."     # e.g. southeastasia');
  console.log(
    `  npm run regen:companion-audio -- --apply --confirm-cost --out ${args.out}`,
  );
  console.log(
    'Review and listen to the staging files, then copy them into public/companion/audio/ and run npm run check:companion-audio.',
  );
}

function escapeXml(value) {
  return value.replace(/[<>&"']/g, (char) => {
    switch (char) {
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '&':
        return '&amp;';
      case '"':
        return '&quot;';
      default:
        return '&apos;';
    }
  });
}

function buildSsml(job) {
  const langTag = job.lang === 'bn' ? 'bn-BD' : 'en-US';
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${langTag}"><voice name="${job.voice}"><prosody rate="${job.rate}" pitch="${job.pitch}">${escapeXml(job.caption)}</prosody></voice></speak>`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function synthesize(job, { key, region, format }) {
  const endpoint =
    process.env.AZURE_SPEECH_ENDPOINT ||
    `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': format,
        'User-Agent': 'panic-support-website-companion-audio/1.0',
      },
      body: buildSsml(job),
      signal: AbortSignal.timeout(45_000),
    });

    if (response.ok) {
      const audio = Buffer.from(await response.arrayBuffer());
      if (audio.length < 1000) throw new Error('Azure returned a tiny MP3');
      return audio;
    }

    const detail = (await response.text()).slice(0, 300);
    if (
      (response.status === 429 || response.status >= 500) &&
      attempt < 2
    ) {
      await sleep(1000 * (attempt + 1));
      continue;
    }
    throw new Error(`Azure TTS ${response.status}: ${detail}`);
  }
  throw new Error('Azure TTS failed after retries');
}

async function mapLimit(items, limit, worker) {
  let index = 0;
  const results = new Array(items.length);
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (true) {
        const current = index;
        index += 1;
        if (current >= items.length) return;
        results[current] = await worker(items[current], current);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

async function runApply(jobs, args) {
  if (!args.confirmCost) {
    throw new Error(
      'Refusing to spend money: pass --confirm-cost after choosing the Azure account/plan and accepting the charges.',
    );
  }
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  const endpoint = process.env.AZURE_SPEECH_ENDPOINT;
  if (!key || (!region && !endpoint)) {
    throw new Error(
      'Set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION (or AZURE_SPEECH_ENDPOINT) in the environment; nothing is embedded in the repo.',
    );
  }
  if (!endpoint && !/^[a-z0-9-]+$/i.test(region)) {
    throw new Error('AZURE_SPEECH_REGION must look like southeastasia');
  }

  const outRoot = path.resolve(args.out);
  fs.mkdirSync(outRoot, { recursive: true });
  const failures = [];
  let written = 0;
  let skipped = 0;

  await mapLimit(jobs, args.concurrency, async (job) => {
    const target = stagingPath(outRoot, job.path);
    if (fs.existsSync(target) && !args.force) {
      skipped += 1;
      return;
    }
    try {
      const audio = await synthesize(job, {
        key,
        region,
        format: args.format,
      });
      const parsed = parseMp3(audio);
      if (parsed.durationSeconds < 0.2 || parsed.durationSeconds > 120) {
        throw new Error(
          `sane-duration check failed: ${parsed.durationSeconds.toFixed(2)}s`,
        );
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, audio);
      written += 1;
      console.log(
        `ok ${job.path} -> ${target} (${parsed.durationSeconds.toFixed(2)}s)`,
      );
    } catch (err) {
      failures.push(`${job.path}: ${err.message}`);
      console.error(`FAIL ${job.path}: ${err.message}`);
    }
  });

  console.log('');
  console.log(
    `Requests: ${jobs.length - skipped}; written: ${written}; skipped: ${skipped}; failed: ${failures.length}`,
  );
  console.log(
    `Output: ${outRoot}. No file was written to public/ unless --out pointed there.`,
  );
  if (failures.length) process.exitCode = 1;
}

try {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    usage();
    process.exit(0);
  }
  const manifest = readManifest(args.manifest);
  const jobs = selectJobs(manifest, args);
  if (!jobs.length) throw new Error('No outputs selected');

  if (!args.apply) {
    printDryRun(manifest, jobs, args);
  } else {
    await runApply(jobs, args);
  }
} catch (err) {
  console.error(`ERROR: ${err.message}`);
  console.error('Run with --help for usage.');
  process.exitCode = 1;
}
