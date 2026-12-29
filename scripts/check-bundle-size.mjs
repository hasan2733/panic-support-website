/**
 * Compares the finished build in dist/ with bundle-budgets.json and fails
 * when a budget is exceeded. All sizes are gzip bytes. Run after a build:
 * npm run check:bundle
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

// db-*.js / index.esm-*.js are the Firestore SDK chunks (#374):
// they must stay lazy (signed-in screens only), never precached for
// guests. logo.png is the duplicated 512px logo; the shell ships
// icon-192.png instead and logo.png must not come back.
const NEVER_PRECACHED =
  /AIChat|EmergencyMap|companion|corpus\.json|\.(mp3|m4a|aac|ogg|opus|wav|webp|glb|vrm)(\.b64)?$|(^|\/)(audio|companion)\/|(^|\/)(db|index\.esm)-[^/]*\.js$|(^|\/)logo\.png$/i;

const kB = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;

/** The files the service worker stores for offline use, as paths inside dist/. */
export function precachedFiles(serviceWorker) {
  const list = serviceWorker.match(/^const PRECACHE = (\[.*\]);$/m);
  if (!list) throw new Error('No PRECACHE list found in dist/sw.js');
  return JSON.parse(list[1]).map((url) =>
    url === '/' ? 'index.html' : url.slice(1),
  );
}

/** The first script the page loads, as a path inside dist/. */
export function entryChunk(indexHtml) {
  const src = indexHtml.match(/<script[^>]*\ssrc="\/(assets\/[^"]+\.js)"/);
  if (!src) throw new Error('No entry script found in dist/index.html');
  return src[1];
}

/**
 * @param sizes gzip bytes per file in dist/
 * @returns the report, and whether every budget is kept
 */
export function checkBundle({ sizes, entry, precache }, budgets) {
  const bySize = (files) => [...files].sort((a, b) => sizes[b] - sizes[a]);
  const lazy = Object.keys(sizes).filter(
    (file) => /^assets\/.*\.js$/.test(file) && file !== entry,
  );
  const measured = {
    entry: [entry],
    panicMode: lazy.filter((file) => file.startsWith('assets/PanicMode-')),
    // AdaptivePanic (#435): precached lazy chunk, own budget + alert.
    adaptivePanic: lazy.filter((file) =>
      file.startsWith('assets/AdaptivePanic-'),
    ),
    largestLazyChunk: bySize(lazy).slice(0, 1),
    precache: bySize(precache),
    // Data-saver crisis route (#388): the standalone text-first page
    // plus its script are the whole transferred critical path.
    crisisRoute: ['crisis.html', 'crisis.js'].filter((f) => f in sizes),
    // Companion lazy chunk(s): only downloaded on explicit open.
    companionChunk: lazy.filter((file) => /assets\/[^/]*[Cc]ompanion[^/]*\.js$/.test(file)),
    // Companion JS+CSS gzip only (portraits excluded). True
    // incremental first paint incl. portraits measured 2026-12-29:
    // chooser 110.5-129.4 kB, panel+ambient 116.6-123.4 kB at 480w,
    // 139.4-141.8 kB at 720w. No weak-3G / TTFA claim anywhere.
    companionJsCss: Object.keys(sizes).filter((file) =>
      /assets\/[^/]*[Cc]ompanion[^/]*\.(js|css)$/.test(file),
    ),
  };

  const report = [];
  let ok = true;
  for (const [name, files] of Object.entries(measured)) {
    const { limitBytes, reason } = budgets[name] ?? {};
    if (!(limitBytes > 0) || !reason?.trim()) {
      throw new Error(
        `bundle-budgets.json: "${name}" needs a limitBytes and a reason`,
      );
    }
    if (files.length === 0) {
      ok = false;
      report.push(`FAIL ${name}: no such chunk in the build`);
      continue;
    }
    const total = files.reduce((sum, file) => sum + sizes[file], 0);
    const kept = total <= limitBytes;
    const difference = `${kB(Math.abs(total - limitBytes))} ${total > limitBytes ? 'over' : 'left'}`;
    report.push(
      `${kept ? 'ok  ' : 'FAIL'} ${name}: ${kB(total)} of ${kB(limitBytes)}, ${difference}`,
    );
    // Budget alert (#435): warn at >=90% before it becomes a failure,
    // so precache growth is visible in CI logs early. Warning only.
    if (kept && total >= limitBytes * 0.9 && ['adaptivePanic', 'precache', 'panicMode'].includes(name)) {
      report.push(
        `WARN ${name}: ${kB(total)} is at least 90% of its ${kB(limitBytes)} budget — precache growth alert`,
      );
    }
    if (!kept) {
      ok = false;
      report.push(
        `     Budget: ${reason}`,
        ...files.map((file) => `     ${file} ${kB(sizes[file])}`),
      );
    }
  }

  // AdaptivePanic must stay precached for offline Calm space (#435).
  if (
    measured.adaptivePanic.length > 0 &&
    !measured.adaptivePanic.every((file) => precache.includes(file))
  ) {
    ok = false;
    report.push(
      'FAIL adaptivePanic: chunk is not in the precache (offline Calm space needs it)',
    );
  }
  const unwanted = precache.filter((file) => NEVER_PRECACHED.test(file));
  if (unwanted.length > 0) {
    ok = false;
    report.push(
      `FAIL precache holds files that must not be stored offline: ${unwanted.join(', ')}`,
    );
  }
  if (!ok) {
    report.push(
      '',
      'Load the new code lazily, or raise the budget in this pull request (see CONTRIBUTING.md).',
    );
  }
  return { ok, report };
}

function main() {
  const read = (file) => readFileSync(join('dist', file));
  const entry = entryChunk(read('index.html').toString());
  const precache = precachedFiles(read('sw.js').toString());
  const chunks = readdirSync('dist/assets').map((file) => `assets/${file}`);
  const sizes = Object.fromEntries(
    [...new Set([...chunks, ...precache])].map((file) => [
      file,
      gzipSync(read(file)).length,
    ]),
  );
  const { ok, report } = checkBundle(
    { sizes, entry, precache },
    JSON.parse(readFileSync('bundle-budgets.json', 'utf8')),
  );
  console.log(report.join('\n'));
  if (!ok) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
