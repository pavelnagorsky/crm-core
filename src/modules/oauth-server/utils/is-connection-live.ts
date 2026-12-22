import { UserAccess } from '../../access/interfaces/user-access.interface.js';

/**
 * A connection works while it is not revoked, not past its end of life, its person exists and the person's sessions
 * were not revoked after it was made. `sessionsRevokedAt` is kept to the second, so the creation time is floored to
 * the second: a password reset in the same second as the connection still stops it.
 */
export function isConnectionLive(
  connection: {
    createdAt: Date;
    expiresAt: Date | null;
    revokedAt: Date | null;
  },
  access: UserAccess | null,
  now: Date,
): boolean {
  if (connection.revokedAt || !access) return false;
  if (connection.expiresAt && connection.expiresAt.getTime() <= now.getTime())
    return false;
  if (access.sessionsRevokedAt === null) return true;
  const createdSecond =
    Math.floor(connection.createdAt.getTime() / 1000) * 1000;
  return createdSecond > access.sessionsRevokedAt;
}
