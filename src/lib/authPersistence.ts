/**
 * Sign-in persistence choice (blueprint F18, shared-device lifecycle).
 *
 * "Remember me" (default, unchanged behaviour) keeps the Firebase
 * session in local storage so it survives closing the browser.
 * Unchecking it — the shared-device choice — keeps the session in
 * session storage only, so closing the tab/browser signs the person
 * out. The choice is applied before every sign-in/sign-up attempt and
 * remembered on this device so the checkbox reflects the last choice.
 *
 * This never gates help: guest Panic Mode and helplines work with no
 * session at all, whichever persistence is chosen.
 */
export type AuthPersistenceChoice = 'local' | 'session';

export const AUTH_PERSISTENCE_KEY = 'psw_auth_persistence';

export function readAuthPersistenceChoice(): AuthPersistenceChoice {
  try {
    return localStorage.getItem(AUTH_PERSISTENCE_KEY) === 'session'
      ? 'session'
      : 'local';
  } catch {
    return 'local';
  }
}

export function writeAuthPersistenceChoice(
  choice: AuthPersistenceChoice,
): void {
  try {
    localStorage.setItem(AUTH_PERSISTENCE_KEY, choice);
  } catch {
    /* storage unavailable: Firebase default (local) applies */
  }
}

/** Remember-me checkbox state -> persistence choice. */
export function persistenceForRememberMe(
  rememberMe: boolean,
): AuthPersistenceChoice {
  return rememberMe ? 'local' : 'session';
}
