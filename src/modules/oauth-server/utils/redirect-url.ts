import { LOOPBACK_HOSTS } from '../constants/oauth.constants.js';

/** The program's redirect address with the answer parameters added to its own query. */
export function redirectWithParams(
  redirectUri: string,
  params: Record<string, string | null | undefined>,
): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params))
    if (value !== null && value !== undefined) url.searchParams.set(key, value);
  return url.toString();
}

/** The checked host shown next to the program name; programs on the person's own computer show `localhost`. */
export function redirectHost(redirectUri: string): string {
  const host = new URL(redirectUri).hostname.toLowerCase();
  return LOOPBACK_HOSTS.has(host) ? 'localhost' : host;
}

/**
 * A redirect address a program may register: https, or http to the loopback address of the person's own computer.
 * No fragment, no credentials.
 */
export function isAllowedRedirectUri(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
}
