import regularExpressions from '../../../shared/regular-expressions.js';

/** «Анна К.»: the first name and the initial of the last name, for notifications and day lists. */
export function shortClientName(
  firstName: string | null,
  lastName: string | null,
): string | null {
  const first = firstName?.trim() ?? '';
  const initial = Array.from(lastName?.trim() ?? '')[0];
  const name = [first, initial ? `${initial.toUpperCase()}.` : '']
    .filter(Boolean)
    .join(' ');
  return name || null;
}

/** «Анна К.» from a full name as one string («Анна Козлова»); null for an empty one. */
export function shortFullName(name: string | null): string | null {
  const [first, ...rest] = (name ?? '')
    .trim()
    .split(regularExpressions.whitespace);
  return shortClientName(first || null, rest.join(' ') || null);
}
