/**
 * Safety helpers for content that comes from external services
 * (Europe PMC articles, curated web-note sources, AI replies).
 *
 * External text is always rendered as React text, never as raw HTML.
 * These helpers additionally strip markup/control characters, cap
 * oversized payloads, and only allow plain https links (optionally
 * restricted to expected hosts) so hostile or malformed API data
 * cannot inject markup or unsafe URL schemes such as javascript:.
 */

/** Clean external text for display: strip tags/controls, cap length. */
export function cleanExternalText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  const clean = value
    .replace(/<[^>]*>/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

/**
 * Return a normalised https URL, or null when the value is not a safe
 * external link. Rejects javascript:/data:/http:, embedded credentials,
 * and (when allowedHosts is given) any other host.
 */
export function safeHttpsUrl(
  value: unknown,
  allowedHosts?: readonly string[],
): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (allowedHosts && !allowedHosts.includes(url.hostname)) return null;
  return url.toString();
}
