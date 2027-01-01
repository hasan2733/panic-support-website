import { isAdminLocation } from './admin';
import { isAboutLocation } from './aboutRoute';
import { roleFromHash, type UserRole } from './roleProfile';

/**
 * Installed-app shortcut / shared link (/?panic=1 or #panic): open Calm
 * space immediately, before auth resolves and with no sign-in or AI.
 */
export function wantsPanicDeepLink(
  loc: Pick<Location, 'search' | 'hash'> = window.location,
): boolean {
  try {
    return (
      new URLSearchParams(loc.search).get('panic') === '1' ||
      loc.hash === '#panic'
    );
  } catch {
    return false;
  }
}

export function isShareLocation(
  loc: Pick<Location, 'hash'> = window.location,
): boolean {
  try {
    return loc.hash.startsWith('#share=');
  } catch {
    return false;
  }
}

/**
 * Shared companion link (/?companion=1): guest-first entry, no
 * account/guest flag needed. No who/lang params: a shared link must
 * never choose a companion or language for the user.
 */
export function wantsCompanionDeepLink(
  loc: Pick<Location, 'search'> = window.location,
): boolean {
  try {
    return new URLSearchParams(loc.search).get('companion') === '1';
  } catch {
    return false;
  }
}

/**
 * Community prototype deep link (/?community=1): device-local demo,
 * lazy-loaded and excluded from the SW precache.
 */
export function wantsCommunityDeepLink(
  loc: Pick<Location, 'search'> = window.location,
): boolean {
  try {
    return new URLSearchParams(loc.search).get('community') === '1';
  } catch {
    return false;
  }
}

/**
 * Calm Skills Path deep link (/?skills=1): 14-day guided CBT-style
 * self-help journey, lazy-loaded and guest-accessible.
 */
export function wantsSkillsPathDeepLink(
  loc: Pick<Location, 'search'> = window.location,
): boolean {
  try {
    return new URLSearchParams(loc.search).get('skills') === '1';
  } catch {
    return false;
  }
}

/**
 * Role home deep link (#/patient, #/doctor, #/psychologist — same
 * hash convention as #/about). Signed-in users land on their own
 * role's home; a link naming another role redirects there instead.
 * Guests are unaffected (guest shell, no role).
 */
export function roleHomeFromLocation(
  loc: Pick<Location, 'hash'> = window.location,
): UserRole | null {
  try {
    return roleFromHash(loc.hash);
  } catch {
    return null;
  }
}

/** True when the URL is handled by one of the app's top-level routes. */
export function isKnownAppRoute(url: URL): boolean {
  const loc = { pathname: url.pathname, hash: url.hash, search: url.search };
  if (isAboutLocation(loc) || isAdminLocation(loc) || isShareLocation(loc)) {
    return true;
  }
  if (wantsPanicDeepLink(loc)) return true;
  if (wantsCompanionDeepLink(loc)) return true;
  if (wantsCommunityDeepLink(loc)) return true;
  if (wantsSkillsPathDeepLink(loc)) return true;
  if (roleHomeFromLocation(loc)) return true;
  return url.pathname === '/' && url.hash === '' && url.search === '';
}
