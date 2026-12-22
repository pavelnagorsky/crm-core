/**
 * A resource indicator (RFC 8707) or the MCP address in one form: lowercase scheme and host, no fragment, no trailing
 * slash. Null when it is not an absolute http(s) address.
 */
export function normalizeResource(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.protocol}//${url.host}${path}${url.search}`;
}
