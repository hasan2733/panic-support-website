/** Public About page route: /about or #/about, no login required. */
export function isAboutLocation(
  loc: Pick<Location, 'pathname' | 'hash'> = window.location,
): boolean {
  const path = loc.pathname.replace(/\/+$/, '').toLowerCase();
  const hash = loc.hash.replace(/\/+$/, '').toLowerCase();
  return path === '/about' || hash === '#/about';
}

// = default to this if ntg is passed
//name:string="friend"
//location is an interface
//Pick creates a new type from an existing type 
//expect holds the value we want to test, toBe actual answer
// describe -> group of tests 
//it one test