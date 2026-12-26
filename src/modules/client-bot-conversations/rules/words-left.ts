/** The clocks of the server and of the database. */
const MARGIN_MS = 2_000;

/**
 * From which words of the client the bot answers instead of a person. `texts` are the ones nobody has answered, the
 * oldest first. The first text of the wait counts even when the client has chosen the location of the question after it.
 * Null: there are none.
 */
export function leftSince(
  texts: readonly Date[],
  waitingSince: Date,
): Date | null {
  const from = waitingSince.getTime() - MARGIN_MS;
  return (
    texts.find((createdAt) => createdAt.getTime() >= from) ??
    texts.at(-1) ??
    null
  );
}
