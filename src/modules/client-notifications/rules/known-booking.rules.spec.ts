import { BookingChannel } from '@prisma/client';
import { awaitsClientCreation } from './known-booking.rules.js';

describe('awaitsClientCreation', () => {
  const unknown = { knownVersion: null };

  it('waits for what an online guest saw', () => {
    expect(
      awaitsClientCreation(
        { channel: BookingChannel.PUBLIC_PAGE, fromWaitlist: false },
        unknown,
      ),
    ).toBe(true);
  });

  it('does not wait for a booking from the waitlist: the guest did not see it', () => {
    expect(
      awaitsClientCreation(
        { channel: BookingChannel.PUBLIC_PAGE, fromWaitlist: true },
        unknown,
      ),
    ).toBe(false);
  });

  it('does not wait for a cabinet booking or a known one', () => {
    expect(
      awaitsClientCreation(
        { channel: BookingChannel.MANUAL, fromWaitlist: false },
        unknown,
      ),
    ).toBe(false);
    expect(
      awaitsClientCreation(
        { channel: BookingChannel.WIDGET, fromWaitlist: false },
        { knownVersion: 1 },
      ),
    ).toBe(false);
  });
});
