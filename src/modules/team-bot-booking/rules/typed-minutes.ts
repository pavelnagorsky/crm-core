import regularExpressions from '../../../shared/regular-expressions.js';

/** «90», «90 мин», «2 часа», «1,5 ч», «1 ч 30 мин» in minutes; null: not a length. */
export function typedMinutes(text: string): number | null {
  const match = regularExpressions.typedLength.exec(text.trim().toLowerCase());
  if (!match) return null;
  const [, hours, withMinutes, minutes] = match;
  return hours
    ? Math.round(Number(hours.replace(',', '.')) * 60) +
        Number(withMinutes ?? 0)
    : Number(minutes);
}
