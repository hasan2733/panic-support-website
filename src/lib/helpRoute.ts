/** Public help-centre route: /help or #/help, with no login required. */
export function isHelpLocation(
  loc: Pick<Location, 'pathname' | 'hash'> = window.location,
): boolean {
  const path = loc.pathname.replace(/\/+$/, '').toLowerCase();
  const hash = loc.hash.replace(/\/+$/, '').toLowerCase();
  return path === '/help' || hash === '#/help';
}
