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
  useCallback,
  useContext,
  useEffect,
  useRef,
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
import {
  buildRoleProfile,
  clearPendingRoleIntent,
  createRoleProfileIfAbsent,
  fetchRoleProfile,
  readPendingRoleIntent,
  updateRoleProfileFields,
  writePendingRoleIntent,
  type RoleProfile,
  type RoleProfileEditableFields,
  type RoleSignupChoice,
  type UserRole,
} from '../lib/roleProfile';

export type { RoleProfile, UserRole };

export interface SignInOptions {
  /**
   * Remember-me choice: true (default) keeps the session on this
   * device (LOCAL persistence); false is the shared-device choice —
   * session-only persistence, signed out when the tab/browser closes.
   */
  rememberMe?: boolean;
}

/**
 * Role picked on the sign-up form. Only meaningful when creating an
 * account: a doctor/psychologist choice creates a `pending`
 * roleProfiles document (never self-verified); omitting it means the
 * patient default. Passing it to an OAuth sign-in stores it as the
 * pending sign-up intent for the redirect/popup round-trip.
 */
export interface RoleSignupOptions {
  role?: UserRole;
  specialty?: string;
  qualification?: string;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  authError: string | null;
  /**
   * The signed-in account's role profile (`roleProfiles/{uid}`), or
   * null when signed out / not loaded yet. Existing accounts without
   * a document resolve to the patient default; a failed offline
   * read/write resolves to an in-memory profile so sign-in is never
   * blocked by it.
   */
  // Optional in the type so existing test doubles for useAuth stay
  // valid; AuthProvider always supplies all three.
  roleProfile?: RoleProfile | null;
  /** True while the role profile for the current user is loading. */
  roleLoading?: boolean;
  /**
   * Edit own displayName/specialty/qualification. Role and
   * verification status can never be changed through here.
   */
  updateRoleProfile?: (fields: RoleProfileEditableFields) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    nickname: string,
    opts?: SignInOptions & RoleSignupOptions,
  ) => Promise<void>;
  signIn: (
    email: string,
    password: string,
    opts?: SignInOptions,
  ) => Promise<void>;
  signInWithGithub: (opts?: SignInOptions & RoleSignupOptions) => Promise<void>;
  signInWithGoogle: (opts?: SignInOptions & RoleSignupOptions) => Promise<void>;
  signInWithGithubRedirect: (
    opts?: SignInOptions & RoleSignupOptions,
  ) => Promise<void>;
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
  const [roleProfile, setRoleProfile] = useState<RoleProfile | null>(null);
  const [roleLoading, setRoleLoading] = useState(false);
  // Uid whose role profile is currently wanted; late async results
  // for a previous account (sign-out / account switch) are dropped.
  const roleUidRef = useRef<string | null>(null);
  // One in-flight load/create per uid: the auth-state effect, signUp
  // and OAuth handlers all join the same promise instead of racing
  // to create the document.
  const roleEnsureRef = useRef(new Map<string, Promise<RoleProfile>>());

  /**
   * Load `roleProfiles/{uid}`, creating it when absent: from the
   * explicit sign-up choice, else the pending OAuth intent, else
   * the patient default (existing accounts). Never rejects and
   * never blocks sign-in: a failed read/write (offline, rules not
   * deployed yet) resolves to an in-memory profile, and the intent
   * is kept so the next sign-in retries the create.
   */
  const ensureRoleProfile = useCallback(
    (account: User, explicit?: RoleSignupChoice): Promise<RoleProfile> => {
      const uid = account.uid;
      const inFlight = roleEnsureRef.current.get(uid);
      if (inFlight) return inFlight;
      roleUidRef.current = uid;
      setRoleLoading(true);
      const fallbackChoice = (): RoleSignupChoice => {
        const choice = explicit ??
          readPendingRoleIntent() ?? { role: 'patient' as const };
        return {
          ...choice,
          displayName: choice.displayName?.trim()
            ? choice.displayName
            : (account.displayName ?? ''),
        };
      };
      let stored = false;
      const load = (async (): Promise<RoleProfile> => {
        try {
          const existing = await fetchRoleProfile(uid);
          if (existing) {
            stored = true;
            // A stored profile wins over any sign-up intent: signing
            // in again can never change an account's role.
            clearPendingRoleIntent();
            return existing;
          }
        } catch {
          /* unreadable right now: fall through to create/default */
        }
        const choice = fallbackChoice();
        try {
          const created = await createRoleProfileIfAbsent(uid, choice);
          stored = true;
          clearPendingRoleIntent();
          return created;
        } catch {
          return buildRoleProfile(uid, choice);
        }
      })();
      // A hung Firestore read must not leave the home screen
      // spinning: resolve with the in-memory profile after a wait,
      // while the real load still updates state if it lands later.
      const timed = Promise.race([
        load,
        new Promise<RoleProfile>((resolve) => {
          window.setTimeout(
            () => resolve(buildRoleProfile(uid, fallbackChoice())),
            8_000,
          );
        }),
      ]);
      roleEnsureRef.current.set(uid, timed);
      void load.then((profile) => {
        if (roleUidRef.current === uid) {
          setRoleProfile(profile);
          setRoleLoading(false);
        }
        // Only a stored profile is cached for the session; an
        // in-memory fallback may retry on the next explicit ensure.
        if (!stored) roleEnsureRef.current.delete(uid);
      });
      void timed.then((profile) => {
        if (roleUidRef.current === uid) {
          setRoleProfile((current) =>
            current?.uid === uid ? current : profile,
          );
          setRoleLoading(false);
        }
      });
      return timed;
    },
    [],
  );

  const clearRoleState = useCallback(() => {
    roleUidRef.current = null;
    roleEnsureRef.current.clear();
    clearPendingRoleIntent();
    setRoleProfile(null);
    setRoleLoading(false);
  }, []);

  // Resolve the role profile whenever the signed-in account changes.
  // Note the pending OAuth intent is deliberately NOT cleared on a
  // null auth state: after a redirect return, auth can report null
  // before the redirect result lands, and the chosen role must
  // survive that. Explicit sign-out/account deletion clear it.
  const userUid = user?.uid ?? null;
  useEffect(() => {
    if (!userUid) {
      roleUidRef.current = null;
      setRoleProfile(null);
      setRoleLoading(false);
      return;
    }
    if (auth.currentUser?.uid === userUid) {
      void ensureRoleProfile(auth.currentUser);
    }
  }, [userUid, ensureRoleProfile]);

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
          // Returning from Google/GitHub redirect: create the role
          // profile from the pending sign-up intent if this is a
          // new account (existing profile wins; never blocks).
          void ensureRoleProfile(result.user);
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
  }, [ensureRoleProfile]);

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

  /**
   * Record (sign-up mode) or clear (sign-in mode) the pending role
   * intent before an OAuth round-trip. Sign-in mode has no role
   * choice, so a stale intent from an abandoned sign-up must not
   * turn a plain sign-in into a professional account.
   */
  const prepareRoleIntent = (
    opts?: RoleSignupOptions,
    displayName = '',
  ): RoleSignupChoice | undefined => {
    if (!opts?.role) {
      clearPendingRoleIntent();
      return undefined;
    }
    const choice: RoleSignupChoice = {
      role: opts.role,
      displayName,
      specialty: opts.specialty ?? '',
      qualification: opts.qualification ?? '',
    };
    writePendingRoleIntent(choice);
    return choice;
  };

  const value: AuthContextValue = {
    user,
    loading,
    authError,
    roleProfile,
    roleLoading,
    updateRoleProfile: (fields) =>
      wrap(async () => {
        const current = auth.currentUser;
        if (!current || !roleProfile || roleProfile.uid !== current.uid) {
          throw new Error(
            authTr('You are not signed in.', 'আপনি সাইন ইন করা নেই।'),
          );
        }
        try {
          const patch = await updateRoleProfileFields(current.uid, fields);
          setRoleProfile((profile) =>
            profile?.uid === current.uid ? { ...profile, ...patch } : profile,
          );
        } catch (error) {
          // Profile only exists in memory (its create failed earlier,
          // e.g. offline): create the document now with the edited
          // fields. Only for pending/not_required — recreating a
          // verified/rejected profile would reset its status.
          if (
            roleProfile.verificationStatus !== 'pending' &&
            roleProfile.verificationStatus !== 'not_required'
          ) {
            throw error;
          }
          const created = await createRoleProfileIfAbsent(current.uid, {
            role: roleProfile.role,
            displayName: fields.displayName ?? roleProfile.displayName,
            specialty: fields.specialty ?? roleProfile.specialty,
            qualification: fields.qualification ?? roleProfile.qualification,
          });
          clearPendingRoleIntent();
          setRoleProfile(created);
        }
      }),
    signUp: (email, password, nickname, opts) =>
      wrap(async () => {
        await applyPersistence(opts);
        // Write the intent before account creation: the auth-state
        // effect fires as soon as the account exists and joins the
        // same ensure, so the document is created with this role.
        const choice = prepareRoleIntent(
          {
            role: opts?.role ?? 'patient',
            specialty: opts?.specialty,
            qualification: opts?.qualification,
          },
          nickname.trim(),
        );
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
        // Create roleProfiles/{uid} (pending for doctor/psychologist,
        // not_required for patient). Never blocks sign-up: a failed
        // write leaves an in-memory profile + kept intent to retry.
        await ensureRoleProfile(userCredential.user, choice);
        return userCredential;
      }),
    signIn: (email, password, opts) =>
      wrap(async () => {
        await applyPersistence(opts);
        // Sign-in has no role choice: drop any abandoned sign-up
        // intent so it cannot re-role an existing account.
        clearPendingRoleIntent();
        return signInWithEmailAndPassword(auth, email, password);
      }),
    signInWithGithub: (opts) =>
      wrap(async () => {
        await applyPersistence(opts);
        const choice = prepareRoleIntent(opts);
        const provider = new GithubAuthProvider();
        provider.addScope('user:email');
        provider.setCustomParameters({ allow_signup: 'true' });
        const result = await signInWithPopup(auth, provider);
        activateDataScope(result.user.uid);
        setUser(result.user);
        setProfileVersion((version) => version + 1);
        // New GitHub account + chosen role -> pending profile;
        // existing account keeps its stored role. Never blocks.
        await ensureRoleProfile(result.user, choice);
        return result;
      }),
    signInWithGoogle: (opts) =>
      wrap(async () => {
        await applyPersistence(opts);
        // Chosen sign-up role rides in sessionStorage across the
        // redirect; getRedirectResult/auth effect creates the
        // profile on return. Sign-in mode clears any stale intent.
        prepareRoleIntent(opts);
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        // Redirect (like GitHub): popup flow fails with auth/internal-error
        // under the site CSP/COOP headers; getRedirectResult handles return.
        await signInWithRedirect(auth, provider);
      }),
    signInWithGithubRedirect: (opts) =>
      wrap(async () => {
        await applyPersistence(opts);
        prepareRoleIntent(opts);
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
          // Email sign-up creates the role profile before the
          // address is verified, which Firestore rules may deny;
          // retry now that verification may have landed (a stored
          // profile returns from cache, never re-created).
          void ensureRoleProfile(auth.currentUser);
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
        clearRoleState();
        // #330: wipe the Firestore IndexedDB cache so the next person
        // on a shared device cannot read this account's documents.
        // Terminate is final for this page load, so reload into a
        // clean guest session with a fresh Firestore instance.
        if (uid) {
          try {
            const { clearFirestorePersistence } =
              await import('../lib/firestore');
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
        clearRoleState();
        // #330: same cache wipe as sign-out (see logOut).
        try {
          const { clearFirestorePersistence } =
            await import('../lib/firestore');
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
          // Keep the role profile's display name in step (best
          // effort: the auth profile above is the source of truth
          // for the nickname itself).
          setRoleProfile((profile) =>
            profile?.uid === user.uid
              ? { ...profile, displayName: nickname.trim() }
              : profile,
          );
          try {
            await updateRoleProfileFields(user.uid, {
              displayName: nickname.trim(),
            });
          } catch {
            /* role profile may not be stored yet; next ensure syncs */
          }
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
