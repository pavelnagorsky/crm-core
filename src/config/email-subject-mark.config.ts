import { isProductionDomain } from './production-domain.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/**
 * Subject mark of emails outside production, so a test email never passes for a real one:
 * `[stage] `, `[local] `. Only DOMAIN=https://klendo.by sends unmarked; anything else, a missing or
 * broken DOMAIN included, is marked.
 */
export function emailSubjectMark(domain = process.env.DOMAIN): string {
  let host: string;
  try {
    host = new URL(domain ?? '').hostname;
  } catch {
    return '[test] ';
  }
  if (isProductionDomain(domain)) return '';
  if (LOCAL_HOSTS.has(host)) return '[local] ';
  return `[${host.split('.')[0]}] `;
}
