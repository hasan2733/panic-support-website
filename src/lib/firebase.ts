/**
 * Firebase initialization.
 *
 * The web config below is PUBLIC BY DESIGN — it ships inside the
 * client-side JavaScript of every Firebase web app. Real protection comes
 * from the Firestore security rules (see firestore.rules at the repo root),
 * which only let a signed-in user read/write their own data tree.
 *
 * Firestore lives in ./firestore.ts so the sign-in/guest first screen
 * does not download the Firestore SDK before it is needed (#123).
 *
 * Every value can be overridden with a VITE_FIREBASE_* environment variable
 * (see .env.example), e.g. to point the app at a different project.
 */
import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  ReCaptchaEnterpriseProvider,
  initializeAppCheck,
} from 'firebase/app-check';

const firebaseConfig = {
  apiKey:
    import.meta.env.VITE_FIREBASE_API_KEY ||
    'AIzaSyCjfwUoRgwz_VZVbkbCC_fOyafHWi4FEcI',
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    'anotherpanicattack.firebaseapp.com',
  projectId:
    import.meta.env.VITE_FIREBASE_PROJECT_ID || 'anotherpanicattack',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ||
    'anotherpanicattack.firebasestorage.app',
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '299227980351',
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID ||
    '1:299227980351:web:e7a28a58dc9929594f8e8a',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-JSZ352MQMR',
};

export const app = initializeApp(firebaseConfig);

/**
 * Firebase App Check (anti-bot) with reCAPTCHA Enterprise (Fraud
 * Defense). The site key below is PUBLIC BY DESIGN, like the rest of
 * the web config; it only identifies this app to reCAPTCHA. Auth and
 * Firestore requests carry an App Check token so scripted abuse can
 * be rejected server-side once enforcement is turned on in Firebase
 * Console (App Check > APIs). Enforcement is intentionally left off
 * until metrics look clean. Override with
 * VITE_FIREBASE_APPCHECK_SITE_KEY (public SITE key, never a secret).
 */
const appCheckSiteKey =
  (import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY as string | undefined) ||
  '6Ldv9kguAAAAAMV3-9jQNrEnhL2GMkA1ml_sNnFH';
if (appCheckSiteKey) {
  if (
    import.meta.env.VITE_APPCHECK_DEBUG === 'true' &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1')
  ) {
    // Opt-in only (VITE_APPCHECK_DEBUG=true, localhost): the SDK then
    // prints a debug token for Firebase Console registration. Default
    // off so test/dev/CI logs never contain a debug token.
    (self as unknown as Record<string, unknown>).FIREBASE_APPCHECK_DEBUG_TOKEN =
      true;
  }
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
    isTokenAutoRefreshEnabled: true,
  });
}

/** Firebase Authentication (email/password). */
export const auth = getAuth(app);

