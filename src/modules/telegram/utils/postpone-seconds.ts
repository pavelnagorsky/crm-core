/** Longest pause Telegram may ask for before the next attempt. */
const MAX_POSTPONE_SECONDS = 60 * 60;

/** The pause before a job runs again: whole seconds, at least one. */
export function postponeSeconds(seconds: number): number {
  return Math.min(Math.max(Math.ceil(seconds), 1), MAX_POSTPONE_SECONDS);
}
