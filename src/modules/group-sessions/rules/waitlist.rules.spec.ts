import { GroupSessionStatus } from '@prisma/client';
import { isWaitlistOpen, waitlistClosesAt } from './waitlist.rules.js';

const session: { startAt: Date; status: GroupSessionStatus } = {
  startAt: new Date('2026-12-17T16:00:00Z'),
  status: GroupSessionStatus.SCHEDULED,
};
const open = (now: string, cutoff = 120, status = session.status) =>
  isWaitlistOpen({ ...session, status }, cutoff, new Date(now));

describe('waitlist rules', () => {
  it('closes the cutoff before the session', () => {
    expect(waitlistClosesAt(session, 120)).toEqual(
      new Date('2026-12-17T14:00:00Z'),
    );
    expect(open('2026-12-17T14:00:00Z')).toBe(true);
    expect(open('2026-12-17T14:00:01Z')).toBe(false);
  });

  it('without a cutoff works until the session starts', () => {
    expect(open('2026-12-17T15:59:59Z', 0)).toBe(true);
    expect(open('2026-12-17T16:00:00Z', 0)).toBe(false);
  });

  it('is closed for a cancelled session', () => {
    expect(
      open('2026-12-01T00:00:00Z', 120, GroupSessionStatus.CANCELLED),
    ).toBe(false);
  });
});
