/**
 * Service-worker registration + update prompt (P0-2).
 *
 * Runs from main.tsx, outside every React provider, so the prompt is plain
 * DOM and its language comes from the stored choice rather than context.
 *
 * Flow: a new worker installs and *waits* (the generated SW never calls
 * skipWaiting on install, so old caches are not deleted under open pages).
 * If this page is already controlled by the previous worker, a calm
 * bilingual prompt appears; only when the user accepts do we post
 * SKIP_WAITING, and the page reloads once on `controllerchange`.
 * First install never prompts and never reloads: with no controller there
 * is nothing stale to replace, and the SW's clients.claim() on activate
 * simply starts controlling this page for next time.
 */

// Mirrors LANGUAGE_STORAGE_KEY in src/i18n/LanguageContext.tsx. Importing
// that module here would drag the auth/Firebase stack into this path and
// it is a provider module; keep the two keys in sync.
export const LANGUAGE_STORAGE_KEY = 'psw_language';

export type PromptLanguage = 'en' | 'bn';

export const UPDATE_PROMPT_COPY: Record<
  PromptLanguage,
  {
    title: string;
    body: string;
    refresh: string;
    later: string;
    updating: string;
  }
> = {
  en: {
    title: 'A calmer, newer version is ready',
    body: "Refresh when you're ready — nothing changes until you do.",
    refresh: 'Refresh now',
    later: 'Later',
    updating: 'Updating…',
  },
  bn: {
    title: 'নতুন সংস্করণ তৈরি আছে',
    body: 'আপনি প্রস্তুত হলে রিফ্রেশ করুন — তার আগে কিছুই বদলাবে না।',
    refresh: 'এখন রিফ্রেশ করুন',
    later: 'পরে',
    updating: 'আপডেট হচ্ছে…',
  },
};

/** Minimum gap between explicit update checks on returning to the app. */
export const UPDATE_CHECK_THROTTLE_MS = 5 * 60_000;

/** If activation somehow never reports back, reload anyway after this. */
const ACTIVATION_FALLBACK_MS = 5_000;

export interface RegisterServiceWorkerDeps {
  serviceWorker?: ServiceWorkerContainer;
  document?: Document;
  storage?: Pick<Storage, 'getItem'> | null;
  reload?: () => void;
  now?: () => number;
}

export interface ServiceWorkerHandle {
  registration: ServiceWorkerRegistration;
  dispose: () => void;
}

/** Longest idle wait after load before registration runs anyway (#514). */
export const SERVICE_WORKER_IDLE_TIMEOUT_MS = 2_000;

export interface ScheduleServiceWorkerDeps {
  /** Defaults to the global window; injectable for tests. */
  window?: Window;
  /** Defaults to the global document; injectable for tests. */
  document?: Document;
}

/**
 * Defers service-worker registration until after the page `load` event
 * and then an idle callback (#514), so the first-visit precache download
 * never competes with the entry chunk, fonts and first paint — the
 * moment a distressed user on slow mobile data needs the Calm space /
 * 999 path fastest. Registration is deferred, never skipped: it runs
 * exactly once on every production load, including when
 * `requestIdleCallback` is unsupported (a zero-delay timer after load)
 * and when `load` already fired before this was called. Once
 * registered, update-prompt behaviour is exactly
 * {@link registerServiceWorker}'s — this only changes when it starts.
 * Returns a cancel function (used by tests; the app never cancels).
 */
export function scheduleServiceWorkerRegistration(
  register: () => void,
  deps: ScheduleServiceWorkerDeps = {},
): () => void {
  const win = deps.window ?? window;
  const doc = deps.document ?? document;
  let cancelled = false;
  let started = false;
  let idleId: number | null = null;
  let timerId: number | null = null;

  const runOnce = () => {
    if (cancelled || started) return;
    started = true;
    register();
  };

  const scheduleIdle = () => {
    if (cancelled || started) return;
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(runOnce, {
        timeout: SERVICE_WORKER_IDLE_TIMEOUT_MS,
      });
    } else {
      // No idle callback (older Safari): still after load, on the next
      // timer tick, so precache never starts before the load event.
      timerId = win.setTimeout(runOnce, 0);
    }
  };

  const onLoad = () => scheduleIdle();

  if (doc.readyState === 'complete') {
    scheduleIdle();
  } else {
    win.addEventListener('load', onLoad, { once: true });
  }

  return () => {
    cancelled = true;
    win.removeEventListener('load', onLoad);
    if (idleId !== null && typeof win.cancelIdleCallback === 'function')
      win.cancelIdleCallback(idleId);
    if (timerId !== null) win.clearTimeout(timerId);
  };
}

export function storedPromptLanguage(
  storage?: Pick<Storage, 'getItem'> | null,
): PromptLanguage {
  try {
    const store =
      storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    return store?.getItem(LANGUAGE_STORAGE_KEY) === 'bn' ? 'bn' : 'en';
  } catch {
    return 'en';
  }
}

const PROMPT_ID = 'psw-sw-update-prompt';
const STYLE_ID = 'psw-sw-update-style';

// Inline <style> rather than Tailwind classes: this DOM is built outside
// React, and the prompt must render correctly even if utility scanning
// ever misses this file. Colours use the app's theme variables (day /
// night / read themes all redefine them), so it follows the chosen theme.
// z-index 45 sits above the tab bar (z-40) but below PanicMode and the
// emergency overlay (z-50/z-[60]): an update must never interrupt Calm
// space — the prompt is simply waiting underneath when it closes.
const PROMPT_CSS = `
.psw-sw-update{position:fixed;left:12px;right:12px;margin-inline:auto;max-width:560px;
bottom:calc(env(safe-area-inset-bottom,0px) + 96px);z-index:45;display:flex;
align-items:center;gap:12px;padding:14px 16px;border-radius:18px;
border:1px solid var(--color-glow-400,#3f7659);
background:var(--color-night-900,#18231c);color:var(--color-mist-100,#e1eae1);
box-shadow:0 12px 32px rgb(0 0 0/.28);font-size:14px;line-height:1.45}
@media(min-width:1024px){.psw-sw-update{bottom:24px}}
.psw-sw-update__text{flex:1;min-width:0}
.psw-sw-update__title{display:block;font-weight:650}
.psw-sw-update__body{display:block;color:var(--color-mist-300,#c0d0c3)}
.psw-sw-update__actions{display:flex;gap:8px;flex-shrink:0}
.psw-sw-update button{min-height:44px;padding:10px 16px;border-radius:999px;
font:inherit;font-weight:650;cursor:pointer}
.psw-sw-update button:focus-visible{outline:3px solid var(--color-glow-400,#3f7659);outline-offset:2px}
.psw-sw-update button:disabled{opacity:.65;cursor:wait}
.psw-sw-update__refresh{border:none;background:var(--color-glow-400,#3f7659);
color:var(--color-on-accent,#fff)}
.psw-sw-update__later{background:transparent;color:inherit;
border:1px solid var(--color-glow-400,#3f7659)}
@media(max-width:480px){.psw-sw-update{flex-direction:column;align-items:stretch}
.psw-sw-update__actions{justify-content:flex-end}}
/* #139: never cover the chat composer / panic bar. When the chat
   composer is on screen, anchor the prompt well above composer +
   panic bar + compact tab bar; while any text field is focused
   (keyboard open) hide it entirely — it returns on blur. */
body:has(textarea[aria-label="Chat message"],textarea[aria-label="চ্যাট বার্তা"]) .psw-sw-update{bottom:calc(env(safe-area-inset-bottom,0px) + 224px)}
body:has(textarea:focus,input:focus) .psw-sw-update{display:none}
`;

export async function registerServiceWorker(
  deps: RegisterServiceWorkerDeps = {},
): Promise<ServiceWorkerHandle | null> {
  const container =
    deps.serviceWorker ??
    (typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined);
  if (!container) return null;
  const doc = deps.document ?? document;
  const reload = deps.reload ?? (() => window.location.reload());
  const now = deps.now ?? (() => Date.now());

  // Was this page already controlled when it loaded? Distinguishes a real
  // update (reload) from first-install clients.claim() (never reload).
  let controlledOnce = Boolean(container.controller);
  let updateAccepted = false;
  let reloading = false;
  let registration: ServiceWorkerRegistration | null = null;
  let promptEl: HTMLElement | null = null;
  let promptWorker: ServiceWorker | null = null;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let lastUpdateCheck = 0;
  const dismissed = new WeakSet<ServiceWorker>();
  const installingCleanups: Array<() => void> = [];

  const reloadOnce = () => {
    if (reloading) return;
    reloading = true;
    if (fallbackTimer) clearTimeout(fallbackTimer);
    reload();
  };

  const removePrompt = () => {
    promptEl?.remove();
    promptEl = null;
    promptWorker = null;
  };

  const showPrompt = (worker: ServiceWorker) => {
    if (dismissed.has(worker) || updateAccepted) return;
    if (promptEl && promptWorker === worker && doc.contains(promptEl)) return;
    removePrompt();

    const copy = UPDATE_PROMPT_COPY[storedPromptLanguage(deps.storage)];

    if (!doc.getElementById(STYLE_ID)) {
      const style = doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = PROMPT_CSS;
      doc.head.append(style);
    }

    const el = doc.createElement('section');
    el.id = PROMPT_ID;
    el.className = 'psw-sw-update';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');

    const text = doc.createElement('div');
    text.className = 'psw-sw-update__text';
    const title = doc.createElement('span');
    title.className = 'psw-sw-update__title';
    title.textContent = copy.title;
    const body = doc.createElement('span');
    body.className = 'psw-sw-update__body';
    body.textContent = copy.body;
    text.append(title, body);

    const actions = doc.createElement('div');
    actions.className = 'psw-sw-update__actions';

    const later = doc.createElement('button');
    later.type = 'button';
    later.className = 'psw-sw-update__later';
    later.textContent = copy.later;
    later.addEventListener('click', () => {
      // Not now: stay on the current version for this session. The worker
      // keeps waiting, so the prompt returns on a later visit instead of
      // trapping the app on the stale shell forever.
      dismissed.add(worker);
      removePrompt();
    });

    const refresh = doc.createElement('button');
    refresh.type = 'button';
    refresh.className = 'psw-sw-update__refresh';
    refresh.textContent = copy.refresh;
    refresh.addEventListener('click', () => {
      if (updateAccepted) return;
      updateAccepted = true;
      refresh.disabled = true;
      later.disabled = true;
      refresh.textContent = copy.updating;
      worker.postMessage({ type: 'SKIP_WAITING' });
      // controllerchange is the normal path; this only covers a worker
      // that never activates, so "Updating…" can never hang forever.
      fallbackTimer = setTimeout(reloadOnce, ACTIVATION_FALLBACK_MS);
    });

    actions.append(later, refresh);
    el.append(text, actions);
    doc.body.append(el);
    promptEl = el;
    promptWorker = worker;
  };

  const maybePromptWaiting = () => {
    // A worker already waiting (installed in an earlier session, or while
    // this page was still uncontrolled) prompts as soon as this page is
    // controlled by the previous version.
    if (registration?.waiting && container.controller) {
      showPrompt(registration.waiting);
    }
  };

  const onControllerChange = () => {
    if (!controlledOnce && !updateAccepted) {
      // First install claiming this page: take control silently, and
      // remember it so a *later* update (possibly accepted in another
      // tab, which deletes this page's old caches) does reload us.
      controlledOnce = true;
      maybePromptWaiting();
      return;
    }
    reloadOnce();
  };

  const onUpdateFound = () => {
    const installing = registration?.installing;
    if (!installing) return;
    const onStateChange = () => {
      // 'installed' + an existing controller = an update is waiting.
      // 'installed' with no controller = first install: stay silent.
      if (installing.state === 'installed' && container.controller) {
        showPrompt(registration?.waiting ?? installing);
      }
    };
    installing.addEventListener('statechange', onStateChange);
    installingCleanups.push(() =>
      installing.removeEventListener('statechange', onStateChange),
    );
  };

  const checkForUpdate = () => {
    if (!registration) return;
    const at = now();
    if (at - lastUpdateCheck < UPDATE_CHECK_THROTTLE_MS) return;
    lastUpdateCheck = at;
    registration.update().catch(() => {});
  };

  const onVisibilityChange = () => {
    if (doc.visibilityState !== 'visible') return;
    // Long-lived installed-PWA windows notice deploys when the user comes
    // back to the app, without polling while it sits in the background.
    maybePromptWaiting();
    checkForUpdate();
  };

  container.addEventListener('controllerchange', onControllerChange);
  doc.addEventListener('visibilitychange', onVisibilityChange);

  try {
    registration = await container.register('/sw.js');
  } catch {
    container.removeEventListener('controllerchange', onControllerChange);
    doc.removeEventListener('visibilitychange', onVisibilityChange);
    return null;
  }

  registration.addEventListener('updatefound', onUpdateFound);
  maybePromptWaiting();
  // register() may reuse a registration without a fresh update check
  // (browsers throttle soft updates); ask explicitly once per load.
  checkForUpdate();

  return {
    registration,
    dispose: () => {
      container.removeEventListener('controllerchange', onControllerChange);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
      registration?.removeEventListener('updatefound', onUpdateFound);
      installingCleanups.forEach((fn) => fn());
      if (fallbackTimer) clearTimeout(fallbackTimer);
      removePrompt();
      doc.getElementById(STYLE_ID)?.remove();
    },
  };
}
