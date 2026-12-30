/**
 * Authentication state for the whole app.
 * Wraps Firebase Auth (email/password) and exposes friendly error messages.
 */
import {
  EmailAuthProvider,
  GithubAuthProvider,
  GoogleAuthProvider,
  browserLocalPersistence,
  browserSessionPersistence,
  setPersistence,
  deleteUser,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { auth } from '../lib/firebase';
import {
  persistenceForRememberMe,
  writeAuthPersistenceChoice,
} from '../lib/authPersistence';
import {
  activateDataScope,
  clearLocalData,
  localOnlyStoresPresent,
} from '../lib/dataStores';

export interface SignInOptions {
  /**
   * Remember-me choice: true (default) keeps the session on this
   * device (LOCAL persistence); false is the shared-device choice —
   * session-only persistence, signed out when the tab/browser closes.
   */
  rememberMe?: boolean;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  authError: string | null;
  signUp: (
    email: string,
    password: string,
    nickname: string,
    opts?: SignInOptions,
  ) => Promise<void>;
  signIn: (
    email: string,
    password: string,
    opts?: SignInOptions,
  ) => Promise<void>;
  signInWithGithub: (opts?: SignInOptions) => Promise<void>;
  signInWithGoogle: (opts?: SignInOptions) => Promise<void>;
  signInWithGithubRedirect: (opts?: SignInOptions) => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
  reloadUser: () => Promise<void>;
  logOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updateNickname: (nickname: string) => Promise<void>;
  /**
   * Delete the account. Identity is re-verified FIRST (password, or
   * the provider sign-in prompt); only then does `beforeDelete` run
   * (e.g. wiping stored data), and only after it succeeds is the
   * account itself deleted. A wrong password or cancelled prompt
   * therefore destroys nothing, and a failing `beforeDelete` leaves
   * the account alive.
   */
  deleteAccount: (
    password?: string,
    opts?: { beforeDelete?: () => Promise<void> },
  ) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Bilingual auth errors. AuthProvider wraps LanguageProvider and
 * LanguageContext imports useAuth, so importing useLanguage here would
 * be a cycle — read the stored choice ('psw_language', see
 * LanguageContext) directly at error time instead.
 */
function authTr(en: string, bn: string): string {
  try {
    return localStorage.getItem('psw_language') === 'bn' ? bn : en;
  } catch {
    return en;
  }
}

/** Turn a Firebase Auth error code into a calm, human-readable message. */
export function friendlyAuthError(code: string): string {
  switch (code) {
    case 'auth/invalid-email':
      return authTr(
        'That email address does not look right. Please check it and try again.',
        'এই ইমেইল ঠিকানাটি ঠিক মনে হচ্ছে না। যাচাই করে আবার চেষ্টা করুন।',
      );
    case 'auth/user-not-found':
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      // One generic message so the form does not reveal whether an
      // account exists for an email address.
      return authTr(
        'Those sign-in details did not work. Check your email and password, or reset your password.',
        'সাইন-ইনের তথ্য মেলেনি। ইমেইল ও পাসওয়ার্ড যাচাই করুন, অথবা পাসওয়ার্ড রিসেট করুন।',
      );
    case 'auth/email-already-in-use':
      return authTr(
        'An account with this email already exists. Try signing in instead.',
        'এই ইমেইলে ইতিমধ্যে একটি অ্যাকাউন্ট আছে। সাইন ইন করে দেখুন।',
      );
    case 'auth/weak-password':
      return authTr(
        'Please choose a password with at least 6 characters.',
        'কমপক্ষে 6 অক্ষরের একটি পাসওয়ার্ড বেছে নিন।',
      );
    case 'auth/network-request-failed':
      return authTr(
        'The app could not reach the login service. Check your connection and try again.',
        'লগইন সার্ভিসে পৌঁছানো যায়নি। সংযোগ যাচাই করে আবার চেষ্টা করুন।',
      );
    case 'auth/too-many-requests':
      return authTr(
        'Too many attempts. Please wait a little while and try again.',
        'অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।',
      );
    case 'auth/operation-not-allowed':
      return authTr(
        'That sign-in method is not enabled for this Firebase project yet. Enable it in Firebase Console → Authentication → Sign-in method.',
        'এই পদ্ধতিতে এখন সাইন ইন করা যাচ্ছে না। অন্য পদ্ধতিতে চেষ্টা করুন, অথবা কিছুক্ষণ পরে আবার চেষ্টা করুন।',
      );
    case 'auth/popup-blocked':
      return authTr(
        'Your browser blocked the sign-in popup window. Please allow popups for this site and try again.',
        'আপনার ব্রাউজার সাইন-ইনের পপআপ আটকে দিয়েছে। এই সাইটের জন্য পপআপ অনুমোদন করে আবার চেষ্টা করুন।',
      );
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return authTr(
        'Sign-in was closed before finishing. Click again to try once more.',
        'শেষ হওয়ার আগেই সাইন-ইন বন্ধ হয়ে গেছে। আবার চেষ্টা করতে ক্লিক করুন।',
      );
    case 'auth/account-exists-with-different-credential':
      return authTr(
        'An account with this email already exists with a different sign-in method. Try signing in the way you first created it.',
        'এই ইমেইলে অন্য পদ্ধতিতে তৈরি একটি অ্যাকাউন্ট আছে। প্রথমে যেভাবে তৈরি করেছিলেন, সেভাবে সাইন ইন করুন।',
      );
    case 'auth/unauthorized-domain':
      return authTr(
        'This domain is not authorized for OAuth popups in Firebase Console → Authentication → Settings → Authorized domains.',
        'এই পদ্ধতিতে এখন সাইন ইন করা যাচ্ছে না। অন্য পদ্ধতিতে চেষ্টা করুন, অথবা কিছুক্ষণ পরে আবার চেষ্টা করুন।',
      );
    case 'auth/internal-error':
      return authTr(
        'Sign-in failed inside Firebase Authentication (auth/internal-error). Check the provider settings in Firebase Console and try again.',
        'এই পদ্ধতিতে এখন সাইন ইন করা যাচ্ছে না। অন্য পদ্ধতিতে চেষ্টা করুন, অথবা কিছুক্ষণ পরে আবার চেষ্টা করুন।',
      );
    case 'auth/web-storage-unsupported':
      return authTr(
        'Browser storage/cookies are restricted for popup sign-in. Allow cookies for Firebase Auth and try again.',
        'পপআপ সাইন-ইনের জন্য ব্রাউজারের স্টোরেজ/কুকি সীমিত করা আছে। Firebase Auth-এর জন্য কুকি অনুমোদন করে আবার চেষ্টা করুন।',
      );
    case 'auth/credential-already-in-use':
    case 'auth/user-cancelled':
    case 'auth/missing-or-invalid-nonce':
    case 'auth/rejected-credential':
    case 'auth/invalid-oauth-provider':
    case 'auth/admin-restricted-operation':
      return authTr(
        `Authentication could not complete (${code}). Check Firebase Authentication provider settings or try redirect sign-in.`,
        'এই পদ্ধতিতে এখন সাইন ইন করা যাচ্ছে না। অন্য পদ্ধতিতে চেষ্টা করুন, অথবা কিছুক্ষণ পরে আবার চেষ্টা করুন।',
      );
    default:
      return code
        ? authTr(
            `Something went wrong signing you in (${code}). Please try again.`,
            `সাইন ইন করতে গিয়ে সমস্যা হয়েছে (${code})। আবার চেষ্টা করুন।`,
          )
        : authTr(
            'Something went wrong signing you in. Please try again.',
            'সাইন ইন করতে গিয়ে সমস্যা হয়েছে। আবার চেষ্টা করুন।',
          );
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [, setProfileVersion] = useState(0);

  useEffect(() => {
    let initialized = false;
    const timeout = window.setTimeout(() => {
      if (!initialized) {
        setAuthError(
          authTr(
            'Sign-in is taking longer than expected. Check your connection, then reload the app and try again.',
            'সাইন-ইনে স্বাভাবিকের চেয়ে বেশি সময় লাগছে। সংযোগ যাচাই করে অ্যাপ আবার লোড করে চেষ্টা করুন।',
          ),
        );
        setLoading(false);
      }
    }, 10_000);

    const unsub = onAuthStateChanged(
      auth,
      (u) => {
        initialized = true;
        window.clearTimeout(timeout);
        // Point scoped local data (prefs, drafts, API-key slot) at
        // this account before any screen for it mounts.
        activateDataScope(u?.uid ?? null);
        setUser(u);
        setAuthError(null);
        setLoading(false);
      },
      (error) => {
        initialized = true;
        window.clearTimeout(timeout);
        console.error('Firebase auth state initialization failed.', error);
        setAuthError(
          authTr(
            'Unable to check your sign-in status. Check your connection and reload the app.',
            'আপনার সাইন-ইনের অবস্থা যাচাই করা যায়নি। সংযোগ যাচাই করে অ্যাপ আবার লোড করুন।',
          ),
        );
        setLoading(false);
      },
    );

    void getRedirectResult(auth)
      .then((result) => {
        if (result?.user) {
          activateDataScope(result.user.uid);
          setUser(result.user);
          setProfileVersion((version) => version + 1);
        }
      })
      .catch((error: unknown) => {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code: unknown }).code)
            : '';
        setAuthError(friendlyAuthError(code));
      });

    return () => {
      window.clearTimeout(timeout);
      unsub();
    };
  }, []);

  const wrap = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e: unknown) {
      const code =
        typeof e === 'object' && e !== null && 'code' in e
          ? String((e as { code: unknown }).code)
          : '';
      // Plain errors thrown by our own code (e.g. "enter your
      // password") already carry a calm, user-facing message; only
      // Firebase errors (with a code) get translated.
      if (!code && e instanceof Error && e.message) throw e;
      // eslint-disable-next-line preserve-caught-error -- user-facing message intentionally replaces the raw Firebase error
      throw new Error(friendlyAuthError(code));
    }
  };

  /**
   * Re-authenticate the signed-in user. Throws (deleting nothing) on a
   * wrong password, a cancelled provider prompt, or a sign-in method
   * we cannot re-verify here.
   */
  const reauthenticateCurrentUser = async (password?: string) => {
    const current = auth.currentUser;
    if (!current)
      throw new Error(
        authTr('You are not signed in.', 'আপনি সাইন ইন করা নেই।'),
      );
    // Exact provider-id set (not substring matching).
    const providers = new Set(current.providerData.map((p) => p.providerId));
    if (providers.has('password')) {
      if (!current.email || !password) {
        throw new Error(
          authTr(
            'Enter your password to confirm account deletion.',
            'অ্যাকাউন্ট মুছে ফেলা নিশ্চিত করতে পাসওয়ার্ড লিখুন।',
          ),
        );
      }
      await reauthenticateWithCredential(
        current,
        EmailAuthProvider.credential(current.email, password),
      );
    } else if (providers.has('github.com')) {
      await reauthenticateWithPopup(current, new GithubAuthProvider());
    } else if (providers.has('google.com')) {
      await reauthenticateWithPopup(current, new GoogleAuthProvider());
    } else {
      throw new Error(
        authTr(
          'We could not verify it is you with this sign-in method. Sign out, sign in again, and retry straight away.',
          'এই সাইন-ইন পদ্ধতিতে আপনার পরিচয় যাচাই করা যায়নি। সাইন আউট করে আবার সাইন ইন করুন এবং সঙ্গে সঙ্গে আবার চেষ্টা করুন।',
        ),
      );
    }
  };

  /**
   * Apply the remember-me choice before a sign-in attempt. Defaults
   * to LOCAL (the previous silent Firebase default, now explicit);
   * SESSION is the shared-device choice. A persistence failure never
   * blocks sign-in itself — and never blocks guest Panic Mode, which
   * needs no session at all.
   */
  const applyPersistence = async (opts?: SignInOptions) => {
    const choice = persistenceForRememberMe(opts?.rememberMe !== false);
    writeAuthPersistenceChoice(choice);
    try {
      await setPersistence(
        auth,
        choice === 'session'
          ? browserSessionPersistence
          : browserLocalPersistence,
      );
    } catch {
      /* keep signing in with whatever persistence Firebase has */
    }
  };

  const value: AuthContextValue = {
    user,
    loading,
    authError,
    signUp: (email, password, nickname, opts) =>
      wrap(async () => {
        await applyPersistence(opts);
        const userCredential = await createUserWithEmailAndPassword(
          auth,
          email,
          password,
        );
        // Verify the email before the account can enter the app, so fake
        // or bot registrations cannot use synced data. Send this first
        // and independently, so a profile-update failure cannot skip it.
        // Best effort: the verification screen can resend if it fails.
        try {
          await sendEmailVerification(userCredential.user, {
            url: window.location.origin,
          });
        } catch {
          /* resend is available on the verification screen */
        }
        await updateProfile(userCredential.user, {
          displayName: nickname.trim(),
        });
        activateDataScope(auth.currentUser?.uid ?? null);
        setUser(auth.currentUser);
        setProfileVersion((version) => version + 1);
        return userCredential;
      }),
    signIn: (email, password, opts) =>
      wrap(async () => {
        await applyPersistence(opts);
        return signInWithEmailAndPassword(auth, email, password);
      }),
    signInWithGithub: (opts) =>
      wrap(async () => {
        await applyPersistence(opts);
        const provider = new GithubAuthProvider();
        provider.addScope('user:email');
        provider.setCustomParameters({ allow_signup: 'true' });
        const result = await signInWithPopup(auth, provider);
        activateDataScope(result.user.uid);
        setUser(result.user);
        setProfileVersion((version) => version + 1);
        return result;
      }),
    signInWithGoogle: (opts) =>
      wrap(async () => {
        await applyPersistence(opts);
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        // Redirect (like GitHub): popup flow fails with auth/internal-error
        // under the site CSP/COOP headers; getRedirectResult handles return.
        await signInWithRedirect(auth, provider);
      }),
    signInWithGithubRedirect: (opts) =>
      wrap(async () => {
        await applyPersistence(opts);
        const provider = new GithubAuthProvider();
        provider.addScope('user:email');
        provider.setCustomParameters({ allow_signup: 'true' });
        await signInWithRedirect(auth, provider);
      }),
    sendVerificationEmail: () =>
      wrap(async () => {
        if (auth.currentUser) {
          await sendEmailVerification(auth.currentUser, {
            url: window.location.origin,
          });
        }
      }),
    reloadUser: () =>
      wrap(async () => {
        if (auth.currentUser) {
          await auth.currentUser.reload();
          await auth.currentUser.getIdToken(true);
          setUser(auth.currentUser);
          setProfileVersion((version) => version + 1);
        }
      }),
    logOut: () =>
      wrap(async () => {
        const uid = auth.currentUser?.uid ?? null;
        // Device-only data (drama reflections, journal draft,
        // learning progress, toolbox, chat prefs) never syncs and
        // sign-out clears it: warn first instead of silently
        // destroying it. Cancelling keeps the user signed in.
        if (uid && localOnlyStoresPresent(uid).length > 0) {
          const { confirmDialog } = await import('../components/ui');
          const ok = await confirmDialog(
            authTr(
              'Some things live only on this device and do not sync — including drama reflections, a journal draft, learning progress, toolbox pins, faith and reminder choices, the on-device routine list, chat choices, and your companion choice, settings, microphone permission and day-journey progress. Signing out removes them from this device. A backup export keeps some of these, but your faith choice, companion and journey data are never included in backups and cannot be restored. Sign out anyway?',
              'কিছু জিনিস শুধু এই ডিভাইসেই আছে এবং সিঙ্ক হয় না: ড্রামা রিফ্লেকশন, জার্নালের খসড়া, শেখার অগ্রগতি, টুলবক্স পিন, বিশ্বাস ও রিমাইন্ডারের পছন্দ, ডিভাইসের রুটিন তালিকা ও চ্যাটের পছন্দ। সাইন আউট করলে এগুলো এই ডিভাইস থেকে মুছে যাবে। রাখতে চাইলে আগে সেটিংস থেকে ব্যাকআপ রপ্তানি করুন। তবুও সাইন আউট করবেন?',
            ),
            authTr('Sign out', 'সাইন আউট করুন'),
          );
          if (!ok) return;
        }
        await signOut(auth);
        // Clear this account's local data and memory caches so the
        // next person on a shared device sees none of it and nothing
        // resurrects. Encrypted, scoped check-ins + the pending-sync
        // queue are retained (registry policy) so unsynced entries
        // can finish syncing on the next sign-in instead of being
        // lost; they are invisible to other scopes.
        if (uid) {
          try {
            await clearLocalData(uid, { reason: 'logout' });
          } catch {
            /* sign-out already succeeded */
          }
        }
        activateDataScope(null);
        setUser(null);
        // #330: wipe the Firestore IndexedDB cache so the next person
        // on a shared device cannot read this account's documents.
        // Terminate is final for this page load, so reload into a
        // clean guest session with a fresh Firestore instance.
        if (uid) {
          try {
            const { clearFirestorePersistence } = await import(
              '../lib/firestore'
            );
            await clearFirestorePersistence();
          } catch {
            /* sign-out already succeeded */
          }
          window.location.reload();
        }
      }),
    resetPassword: (email) => wrap(() => sendPasswordResetEmail(auth, email)),
    deleteAccount: (password, opts) =>
      wrap(async () => {
        const current = auth.currentUser;
        if (!current)
          throw new Error(
            authTr('You are not signed in.', 'আপনি সাইন ইন করা নেই।'),
          );
        // 1. Re-authenticate first: Firebase requires a recent login
        // to delete, and nothing may be wiped before identity is
        // verified.
        await reauthenticateCurrentUser(password);
        // 2. Caller cleanup (stored-data wipe) while the account —
        // and its Firestore permissions — still exist.
        if (opts?.beforeDelete) await opts.beforeDelete();
        // 3. Delete the account itself.
        const uid = current.uid;
        await deleteUser(current);
        // Account gone: remove every local trace of it too.
        try {
          await clearLocalData(uid, { reason: 'wipe' });
        } catch {
          /* account deletion already succeeded */
        }
        activateDataScope(null);
        setUser(null);
        // #330: same cache wipe as sign-out (see logOut).
        try {
          const { clearFirestorePersistence } = await import(
            '../lib/firestore'
          );
          await clearFirestorePersistence();
        } catch {
          /* account deletion already succeeded */
        }
        window.location.reload();
      }),
    updateNickname: (nickname) =>
      wrap(async () => {
        if (user) {
          await updateProfile(user, { displayName: nickname.trim() });
          await user.reload();
          setAuthError(null);
          setUser(auth.currentUser);
          setProfileVersion((version) => version + 1);
        }
      }),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
