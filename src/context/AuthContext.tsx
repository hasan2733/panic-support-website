/**
 * Authentication state for the whole app.
 * Wraps Firebase Auth (email/password) and exposes friendly error messages.
 */
import {
  EmailAuthProvider,
  GithubAuthProvider,
  GoogleAuthProvider,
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
import { activateDataScope, clearLocalData } from '../lib/dataStores';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  authError: string | null;
  signUp: (email: string, password: string, nickname: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGithub: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithGithubRedirect: () => Promise<void>;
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

/** Turn a Firebase Auth error code into a calm, human-readable message. */
export function friendlyAuthError(code: string): string {
  switch (code) {
    case 'auth/invalid-email':
      return 'That email address does not look right. Please check it and try again.';
    case 'auth/user-not-found':
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      // One generic message so the form does not reveal whether an
      // account exists for an email address.
      return 'Those sign-in details did not work. Check your email and password, or reset your password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Please choose a password with at least 6 characters.';
    case 'auth/network-request-failed':
      return 'The app could not reach the login service. Check your connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a little while and try again.';
    case 'auth/operation-not-allowed':
      return 'That sign-in method is not enabled for this Firebase project yet. Enable it in Firebase Console → Authentication → Sign-in method.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup window. Please allow popups for this site and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in was closed before finishing. Click again to try once more.';
    case 'auth/account-exists-with-different-credential':
      return 'An account with this email already exists with a different sign-in method. Try signing in the way you first created it.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for OAuth popups in Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/internal-error':
      return 'Sign-in failed inside Firebase Authentication (auth/internal-error). Check the provider settings in Firebase Console and try again.';
    case 'auth/web-storage-unsupported':
      return 'Browser storage/cookies are restricted for popup sign-in. Allow cookies for Firebase Auth and try again.';
    case 'auth/credential-already-in-use':
    case 'auth/user-cancelled':
    case 'auth/missing-or-invalid-nonce':
    case 'auth/rejected-credential':
    case 'auth/invalid-oauth-provider':
    case 'auth/admin-restricted-operation':
      return `Authentication could not complete (${code}). Check Firebase Authentication provider settings or try redirect sign-in.`;
    default:
      return code
        ? `Something went wrong signing you in (${code}). Please try again.`
        : 'Something went wrong signing you in. Please try again.';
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
          'Sign-in is taking longer than expected. Check your connection, then reload the app and try again.',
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
          'Unable to check your sign-in status. Check your connection and reload the app.',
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
    if (!current) throw new Error('You are not signed in.');
    // Exact provider-id set (not substring matching).
    const providers = new Set(current.providerData.map((p) => p.providerId));
    if (providers.has('password')) {
      if (!current.email || !password) {
        throw new Error('Enter your password to confirm account deletion.');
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
        'We could not verify it is you with this sign-in method. Sign out, sign in again, and retry straight away.',
      );
    }
  };

  const value: AuthContextValue = {
    user,
    loading,
    authError,
    signUp: (email, password, nickname) =>
      wrap(async () => {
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
    signIn: (email, password) =>
      wrap(() => signInWithEmailAndPassword(auth, email, password)),
    signInWithGithub: () =>
      wrap(async () => {
        const provider = new GithubAuthProvider();
        provider.addScope('user:email');
        provider.setCustomParameters({ allow_signup: 'true' });
        const result = await signInWithPopup(auth, provider);
        activateDataScope(result.user.uid);
        setUser(result.user);
        setProfileVersion((version) => version + 1);
        return result;
      }),
    signInWithGoogle: () =>
      wrap(async () => {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        // Redirect (like GitHub): popup flow fails with auth/internal-error
        // under the site CSP/COOP headers; getRedirectResult handles return.
        await signInWithRedirect(auth, provider);
      }),
    signInWithGithubRedirect: () =>
      wrap(async () => {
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
      }),
    resetPassword: (email) => wrap(() => sendPasswordResetEmail(auth, email)),
    deleteAccount: (password, opts) =>
      wrap(async () => {
        const current = auth.currentUser;
        if (!current) throw new Error('You are not signed in.');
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
