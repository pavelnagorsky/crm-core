/**
 * The tail of an answer line with what the next call needs: `[booking_id=... version=4]`. Empty values are skipped.
 */
export function idTail(
  values: Record<string, string | number | null | undefined>,
): string {
  const parts = Object.entries(values)
    .filter(
      ([, value]) => value !== null && value !== undefined && value !== '',
    )
    .map(([key, value]) => `${key}=${value}`);
  return parts.length ? `[${parts.join(' ')}]` : '';
}
