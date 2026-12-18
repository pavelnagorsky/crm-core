/**
 * `key:minutes` pairs of a query string (`a:120,b:60`), from one value or a repeated parameter:
 * one element parses as well as many. A malformed pair keeps what it has, so validation names it.
 */
export function parseKeyedMinutes<K extends string>(
  value: unknown,
  key: K,
): Record<K | 'minutes', unknown>[] | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const parts = (Array.isArray(value) ? value : [value])
    .flatMap((entry) =>
      typeof entry === 'string' ? entry.split(',') : [entry],
    )
    .filter((entry) => entry !== '');
  return parts.map((entry) => {
    if (typeof entry !== 'string')
      return { [key]: entry, minutes: undefined } as Record<
        K | 'minutes',
        unknown
      >;
    const [id, minutes] = entry.split(':');
    return {
      [key]: id.trim(),
      minutes:
        minutes === undefined || minutes.trim() === ''
          ? undefined
          : Number(minutes),
    } as Record<K | 'minutes', unknown>;
  });
}
