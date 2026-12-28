/**
 * Minimal in-memory IndexedDB stand-in: jsdom has none, and the encrypted
 * check-in cache stores its non-extractable AES-GCM key there. Only the
 * surface checkinStorage uses is implemented (open/upgrade, get, put).
 */
export function installFakeIndexedDb() {
  const stores = new Map<string, Map<string, unknown>>();
  const makeRequest = <T>(produce: () => T) => {
    const request: Record<string, unknown> = { result: undefined, error: null };
    queueMicrotask(() => {
      try {
        request.result = produce();
        (request.onsuccess as (() => void) | undefined)?.();
      } catch (error) {
        request.error = error;
        (request.onerror as (() => void) | undefined)?.();
      }
    });
    return request;
  };
  const db = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string) => {
      stores.set(name, new Map());
      return {};
    },
    transaction: (storeName: string) => ({
      objectStore: () => ({
        get: (key: string) =>
          makeRequest(() => stores.get(storeName)?.get(key)),
        put: (value: unknown, key: string) =>
          makeRequest(() => {
            stores.get(storeName)?.set(key, value);
            return key;
          }),
      }),
    }),
    close: () => {},
  };
  let upgraded = false;
  const fake = {
    open: () => {
      const request: Record<string, unknown> = { result: db, error: null };
      queueMicrotask(() => {
        if (!upgraded) {
          upgraded = true;
          (request.onupgradeneeded as (() => void) | undefined)?.();
        }
        (request.onsuccess as (() => void) | undefined)?.();
      });
      return request;
    },
  };
  Object.defineProperty(globalThis, 'indexedDB', {
    value: fake,
    configurable: true,
  });
}
