import { seatsAvailability } from './seats.rules.js';

describe('seatsAvailability', () => {
  const session = { seats: 12, taken: 9, waiting: 0, cutoffPassed: false };

  it('gives every free seat when nobody waits', () => {
    expect(seatsAvailability(session)).toEqual({
      free: 3,
      heldForWaitlist: 0,
      seatsLeft: 3,
    });
  });

  it('keeps free seats for the waitlist before the cutoff', () => {
    expect(seatsAvailability({ ...session, waiting: 2 }).seatsLeft).toBe(1);
    expect(seatsAvailability({ ...session, waiting: 5 })).toEqual({
      free: 3,
      heldForWaitlist: 3,
      seatsLeft: 0,
    });
  });

  it('opens the seats to everyone after the cutoff', () => {
    expect(
      seatsAvailability({ ...session, waiting: 5, cutoffPassed: true }),
    ).toEqual({ free: 3, heldForWaitlist: 0, seatsLeft: 3 });
  });

  it('has no negative seats in an overbooked session', () => {
    expect(seatsAvailability({ ...session, taken: 13, waiting: 1 })).toEqual({
      free: 0,
      heldForWaitlist: 0,
      seatsLeft: 0,
    });
  });
});
