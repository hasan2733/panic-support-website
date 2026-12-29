import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  registerServiceWorker,
  scheduleServiceWorkerRegistration,
  SERVICE_WORKER_IDLE_TIMEOUT_MS,
  UPDATE_CHECK_THROTTLE_MS,
  UPDATE_PROMPT_COPY,
  type ServiceWorkerHandle,
} from './registerServiceWorker';

class FakeWorker extends EventTarget {
  state: ServiceWorkerState = 'installing';
  postMessage = vi.fn();
}

class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  update = vi.fn(async () => {});
}

class FakeContainer extends EventTarget {
  controller: FakeWorker | null;
  register: ReturnType<typeof vi.fn>;
  constructor(
    private registration: FakeRegistration,
    controller: FakeWorker | null,
  ) {
    super();
    this.controller = controller;
    this.register = vi.fn(async () => this.registration);
  }
}

let handle: ServiceWorkerHandle | null = null;

async function setup({
  controlled = true,
  waiting = null as FakeWorker | null,
  language = null as string | null,
} = {}) {
  const registration = new FakeRegistration();
  registration.waiting = waiting;
  const container = new FakeContainer(
    registration,
    controlled ? new FakeWorker() : null,
  );
  const reload = vi.fn();
  let clock = 1_000_000;
  handle = await registerServiceWorker({
    serviceWorker: container as unknown as ServiceWorkerContainer,
    storage: { getItem: () => language },
    reload,
    now: () => clock,
  });
  return {
    registration,
    container,
    reload,
    advanceClock: (ms: number) => {
      clock += ms;
    },
    /** Simulate a deploy: new worker installs and reaches 'installed'. */
    installUpdate: () => {
      const worker = new FakeWorker();
      registration.installing = worker;
      registration.dispatchEvent(new Event('updatefound'));
      worker.state = 'installed';
      registration.waiting = worker;
      worker.dispatchEvent(new Event('statechange'));
      return worker;
    },
  };
}

const prompt = () => document.getElementById('psw-sw-update-prompt');
const buttonByText = (text: string) =>
  [
    ...document.querySelectorAll<HTMLButtonElement>(
      '#psw-sw-update-prompt button',
    ),
  ].find((b) => b.textContent === text);

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
  handle?.dispose();
  handle = null;
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  vi.useRealTimers();
});

describe('service worker update prompt', () => {
  it('first install: no prompt, and claiming the page does not reload', async () => {
    const { container, reload, installUpdate } = await setup({
      controlled: false,
    });
    installUpdate();
    expect(prompt()).toBeNull();
    // clients.claim() on first activate fires controllerchange.
    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).not.toHaveBeenCalled();
    expect(prompt()).toBeNull();
  });

  it('update while controlled: prompts in English, reloads once after accept', async () => {
    const { container, reload, installUpdate } = await setup();
    const worker = installUpdate();

    expect(prompt()?.textContent).toContain(UPDATE_PROMPT_COPY.en.title);
    expect(prompt()?.textContent).toContain(UPDATE_PROMPT_COPY.en.body);
    expect(reload).not.toHaveBeenCalled();

    buttonByText(UPDATE_PROMPT_COPY.en.refresh)?.click();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    // No reload until the new worker actually takes control.
    expect(reload).not.toHaveBeenCalled();

    container.dispatchEvent(new Event('controllerchange'));
    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('prompt follows the stored Bangla language choice', async () => {
    const { installUpdate } = await setup({ language: 'bn' });
    installUpdate();
    expect(prompt()?.textContent).toContain(UPDATE_PROMPT_COPY.bn.title);
    expect(buttonByText(UPDATE_PROMPT_COPY.bn.refresh)).toBeTruthy();
    expect(buttonByText(UPDATE_PROMPT_COPY.bn.later)).toBeTruthy();
  });

  it('a worker already waiting from an earlier session prompts on load', async () => {
    const waiting = new FakeWorker();
    waiting.state = 'installed';
    await setup({ waiting });
    expect(prompt()).not.toBeNull();
    buttonByText(UPDATE_PROMPT_COPY.en.refresh)?.click();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  it('"Later" dismisses for this session without activating the worker', async () => {
    const { reload, installUpdate } = await setup();
    const worker = installUpdate();
    buttonByText(UPDATE_PROMPT_COPY.en.later)?.click();
    expect(prompt()).toBeNull();
    expect(worker.postMessage).not.toHaveBeenCalled();
    // Returning to the app does not re-nag about the same worker…
    setVisibility('visible');
    expect(prompt()).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('another tab accepting the update reloads this controlled page', async () => {
    const { container, reload } = await setup();
    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('checks for updates on load and on return, throttled', async () => {
    const { registration, advanceClock } = await setup();
    expect(registration.update).toHaveBeenCalledTimes(1);

    setVisibility('hidden');
    advanceClock(UPDATE_CHECK_THROTTLE_MS + 1);
    expect(registration.update).toHaveBeenCalledTimes(1);

    setVisibility('visible');
    expect(registration.update).toHaveBeenCalledTimes(2);

    // Immediate re-focus does not hammer /sw.js.
    setVisibility('visible');
    expect(registration.update).toHaveBeenCalledTimes(2);
  });

  it('reloads via fallback if activation never reports back', async () => {
    const { reload, installUpdate } = await setup();
    installUpdate();
    vi.useFakeTimers();
    buttonByText(UPDATE_PROMPT_COPY.en.refresh)?.click();
    expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('registration failure is silent (progressive enhancement)', async () => {
    const registration = new FakeRegistration();
    const container = new FakeContainer(registration, null);
    container.register = vi.fn(async () => {
      throw new Error('no SW');
    });
    const result = await registerServiceWorker({
      serviceWorker: container as unknown as ServiceWorkerContainer,
      reload: vi.fn(),
    });
    expect(result).toBeNull();
    expect(prompt()).toBeNull();
  });
  it('anchors above the chat composer and hides while typing (#139)', async () => {
    const { installUpdate } = await setup();
    installUpdate();
    const css = document.getElementById('psw-sw-update-style')?.textContent ?? '';
    // Raised clear of composer + panic bar when chat is on screen…
    expect(css).toContain('textarea[aria-label="Chat message"]');
    expect(css).toContain('224px');
    // …and suppressed entirely while a text field is focused.
    expect(css).toContain('body:has(textarea:focus,input:focus)');
    expect(css).toContain('display:none');
    // Base position still respects the safe-area inset.
    expect(css).toContain('env(safe-area-inset-bottom,0px) + 96px');
  });
});

describe('scheduleServiceWorkerRegistration (#514)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function fakeEnv({ readyState = 'loading', idle = true } = {}) {
    const win = new EventTarget() as EventTarget & Record<string, unknown>;
    const idleCallbacks: Array<() => void> = [];
    if (idle) {
      win.requestIdleCallback = vi.fn(
        (cb: () => void, opts?: { timeout?: number }) => {
          expect(opts?.timeout).toBe(SERVICE_WORKER_IDLE_TIMEOUT_MS);
          idleCallbacks.push(cb);
          return idleCallbacks.length;
        },
      );
      win.cancelIdleCallback = vi.fn();
    }
    win.setTimeout = globalThis.setTimeout;
    win.clearTimeout = globalThis.clearTimeout;
    return {
      win: win as unknown as Window,
      doc: { readyState } as Document,
      fireLoad: () => win.dispatchEvent(new Event('load')),
      runIdle: () => idleCallbacks.splice(0).forEach((cb) => cb()),
      idleCount: () => idleCallbacks.length,
    };
  }

  it('registers only after load + idle, exactly once', () => {
    const env = fakeEnv();
    const register = vi.fn();
    scheduleServiceWorkerRegistration(register, {
      window: env.win,
      document: env.doc,
    });
    expect(register).not.toHaveBeenCalled();
    env.runIdle();
    expect(register).not.toHaveBeenCalled();

    env.fireLoad();
    expect(env.idleCount()).toBe(1);
    expect(register).not.toHaveBeenCalled();

    env.runIdle();
    expect(register).toHaveBeenCalledTimes(1);
    // A second load/idle cycle can never register twice.
    env.fireLoad();
    env.runIdle();
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('still registers when load already fired before scheduling', () => {
    const env = fakeEnv({ readyState: 'complete' });
    const register = vi.fn();
    scheduleServiceWorkerRegistration(register, {
      window: env.win,
      document: env.doc,
    });
    expect(register).not.toHaveBeenCalled();
    env.runIdle();
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('falls back to a timer after load when requestIdleCallback is absent', () => {
    vi.useFakeTimers();
    const env = fakeEnv({ idle: false });
    const register = vi.fn();
    scheduleServiceWorkerRegistration(register, {
      window: env.win,
      document: env.doc,
    });
    vi.runAllTimers();
    expect(register).not.toHaveBeenCalled();

    env.fireLoad();
    expect(register).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('cancel prevents registration', () => {
    const env = fakeEnv();
    const register = vi.fn();
    const cancel = scheduleServiceWorkerRegistration(register, {
      window: env.win,
      document: env.doc,
    });
    cancel();
    env.fireLoad();
    env.runIdle();
    expect(register).not.toHaveBeenCalled();
  });
});
