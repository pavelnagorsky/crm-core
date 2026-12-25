/**
 * A link works while its person exists and did not end the sessions (a password reset) after
 * connecting. `sessionsRevokedAt` is kept to the second, so the connection time is floored to the second: a reset in
 * the same second stops it too. A link that is not live counts as absent everywhere.
 */
export function isLinkLive(
  connectedAt: Date,
  person: { sessionsRevokedAt: number | null } | null,
): boolean {
  if (!person) return false;
  if (person.sessionsRevokedAt === null) return true;
  return (
    Math.floor(connectedAt.getTime() / 1000) * 1000 > person.sessionsRevokedAt
  );
}
