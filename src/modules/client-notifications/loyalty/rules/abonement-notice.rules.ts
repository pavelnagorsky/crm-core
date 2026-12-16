const VISITS = new Intl.PluralRules('ru-RU');

/** `1 визит`, `3 визита`, `5 визитов`: free visits in a notice to a client. */
export function abonementVisitsLabel(visits: number): string {
  const rule = VISITS.select(visits);
  const noun = rule === 'one' ? 'визит' : rule === 'few' ? 'визита' : 'визитов';
  return `${visits} ${noun}`;
}

/**
 * `klendo.by/b/salon` (or `klendo.by/b/salon/centr` in a network page) for an SMS (no scheme, phones
 * make it a link) or `https://klendo.by/b/salon` for an email; null without a page.
 */
export function bookingPageLink(
  base: string,
  prefix: string,
  pagePath: string | undefined,
): string | null {
  return pagePath ? `${base}${prefix}${pagePath}` : null;
}
