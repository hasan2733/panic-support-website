/**
 * About-page contributors, auto-updated from the public GitHub API so new
 * contributors appear without a code edit. The bundled snapshot below is
 * the offline / rate-limited fallback (and the first paint); a successful
 * fetch replaces it with the live list, keeping known display names.
 */
export interface Contributor {
  login: string;
  name: string;
  avatarUrl: string;
  contributions?: number;
}

export const CONTRIBUTORS_API =
  'https://api.github.com/repos/hasan2733/panic-support-website/contributors?per_page=100';

const OWNER = 'hasan2733';

const avatarFor = (login: string) => `https://github.com/${login}.png?size=64`;

/**
 * Live avatars render in 24px chips (#513): request a 48px (2x) image
 * instead of GitHub's full-size default, preserving other query params.
 */
function sizedAvatarUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set('s', '48');
    return parsed.toString();
  } catch {
    return url;
  }
}

/** Snapshot of known contributors (display names the API does not give). */
export const FALLBACK_CONTRIBUTORS: Contributor[] = [
  ['Abid Hasan', 'hasan2733'],
  ['Bobo', 'lb1192176991-lab'],
  ['Aaditya1305', 'Aaditya1305'],
  ['Akanksha Gupta', 'AkankshaakGupta'],
  ['Ryuto-dev', 'Ryuto-dev'],
  ['Jennydou517', 'Jennydou517'],
  ['Mehal Srivastava', 'MeHalogen'],
  ['Mehmet Ali Kaner', 'mehmetalikaner'],
  ['Ojas Jogdand', 'OjasJogdand'],
  ['LittlePhantom20', 'Phantom6Paradise7'],
  ['RyZe', 'ryzetv7505'],
  ['atom2558', 'atom2558'],
  ['Alex Lanção', 'lancao2'],
  ['DeekshithMallesh', 'DeekshithMallesh'],
].map(([name, login]) => ({ name, login, avatarUrl: avatarFor(login) }));

const KNOWN_NAMES = new Map(
  FALLBACK_CONTRIBUTORS.map((c) => [c.login.toLowerCase(), c.name]),
);

function isBot(login: string, type: unknown): boolean {
  return (
    type === 'Bot' ||
    login.endsWith('[bot]') ||
    /^(dependabot|github-actions|renovate|codecov|allcontributors)/i.test(login)
  );
}

/** Filter bots, dedupe, sort by contributions (owner first). */
export function normalizeContributors(raw: unknown): Contributor[] {
  if (!Array.isArray(raw)) return [];
  const byLogin = new Map<string, Contributor>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const { login, type, avatar_url: avatarUrl, contributions } = entry as Record<
      string,
      unknown
    >;
    if (typeof login !== 'string' || !login || isBot(login, type)) continue;
    const key = login.toLowerCase();
    const count = typeof contributions === 'number' ? contributions : undefined;
    const existing = byLogin.get(key);
    if (existing && (existing.contributions ?? 0) >= (count ?? 0)) continue;
    byLogin.set(key, {
      login,
      name: KNOWN_NAMES.get(key) ?? login,
      avatarUrl:
        typeof avatarUrl === 'string' && avatarUrl.startsWith('https://')
          ? sizedAvatarUrl(avatarUrl)
          : avatarFor(login),
      contributions: count,
    });
  }
  return [...byLogin.values()].sort((a, b) => {
    if (a.login.toLowerCase() === OWNER) return -1;
    if (b.login.toLowerCase() === OWNER) return 1;
    return (b.contributions ?? 0) - (a.contributions ?? 0);
  });
}

/** Live list when reachable; bundled snapshot otherwise. Never throws. */
export async function fetchContributors(
  fetchFn: typeof fetch | undefined = typeof fetch === 'function' ? fetch : undefined,
): Promise<Contributor[]> {
  if (!fetchFn) return FALLBACK_CONTRIBUTORS;
  try {
    const res = await fetchFn(CONTRIBUTORS_API, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return FALLBACK_CONTRIBUTORS;
    const list = normalizeContributors(await res.json());
    return list.length ? list : FALLBACK_CONTRIBUTORS;
  } catch {
    return FALLBACK_CONTRIBUTORS;
  }
}
