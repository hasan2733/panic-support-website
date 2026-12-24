/** Public About page route: /about or #/about, no login required. */
export function isAboutLocation(
  loc: Pick<Location, 'pathname' | 'hash'> = window.location,
): boolean {
  const path = loc.pathname.replace(/\/+$/, '').toLowerCase();
  const hash = loc.hash.replace(/\/+$/, '').toLowerCase();
  return path === '/about' || hash === '#/about';
}
