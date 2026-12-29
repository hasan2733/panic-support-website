import { afterEach, describe, expect, it, vi } from 'vitest';
import firebaseJson from '../../firebase.json';

const mocks = vi.hoisted(() => ({
  initializeApp: vi.fn(() => ({ name: 'test-app' })),
  getAuth: vi.fn(() => ({ name: 'test-auth' })),
  initializeAppCheck: vi.fn(),
  ReCaptchaEnterpriseProvider: vi.fn(function (
    this: unknown,
    siteKey: string,
  ) {
    return { siteKey };
  }),
}));

vi.mock('firebase/app', () => ({ initializeApp: mocks.initializeApp }));
vi.mock('firebase/auth', () => ({ getAuth: mocks.getAuth }));
vi.mock('firebase/app-check', () => ({
  initializeAppCheck: mocks.initializeAppCheck,
  ReCaptchaEnterpriseProvider: mocks.ReCaptchaEnterpriseProvider,
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  delete (self as unknown as Record<string, unknown>)
    .FIREBASE_APPCHECK_DEBUG_TOKEN;
});

describe('Firebase App Check', () => {
  it('initializes App Check before Auth with the configured site key', async () => {
    vi.stubEnv('VITE_FIREBASE_APPCHECK_SITE_KEY', 'test-site-key');
    vi.resetModules();

    await import('./firebase');

    expect(mocks.ReCaptchaEnterpriseProvider).toHaveBeenCalledWith('test-site-key');
    expect(mocks.initializeAppCheck).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'test-app' }),
      expect.objectContaining({
        provider: { siteKey: 'test-site-key' },
        isTokenAutoRefreshEnabled: true,
      }),
    );
    expect(mocks.initializeApp.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.initializeAppCheck.mock.invocationCallOrder[0],
    );
    expect(mocks.initializeAppCheck.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.getAuth.mock.invocationCallOrder[0],
    );
  });

  it('keeps the App Check endpoints allowed by the hosting CSP', () => {
    const config = firebaseJson as {
      hosting: {
        headers: Array<{
          source: string;
          headers: Array<{ key: string; value: string }>;
        }>;
      };
    };
    const globalHeaders = config.hosting.headers.find(
      (entry) => entry.source === '**',
    );
    const csp = globalHeaders?.headers.find(
      (header) => header.key === 'Content-Security-Policy',
    )?.value;
    expect(csp).toContain('https://recaptchaenterprise.googleapis.com');
    expect(csp).toContain('https://firebaseappcheck.googleapis.com');
  });
});
