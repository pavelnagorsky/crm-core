import { GroupSession, GroupSessionStatus } from '@prisma/client';

/** When the waitlist stops enrolling: from then on free seats are open to everyone. */
export function waitlistClosesAt(
  session: Pick<GroupSession, 'startAt'>,
  cutoffMinutes: number,
): Date {
  return new Date(session.startAt.getTime() - cutoffMinutes * 60_000);
}

/** Guests may join the waitlist and the system books them from it. */
export function isWaitlistOpen(
  session: Pick<GroupSession, 'startAt' | 'status'>,
  cutoffMinutes: number,
  now: Date,
): boolean {
  return (
    session.status === GroupSessionStatus.SCHEDULED &&
    session.startAt > now &&
    waitlistClosesAt(session, cutoffMinutes) >= now
  );
}
