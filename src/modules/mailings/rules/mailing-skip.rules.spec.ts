import { MailingSkipReason } from '@prisma/client';
import { frequencySince, mailingSkipReason, recentlyMessaged } from './mailing-skip.rules.js';

const ok = {
  optedOut: false,
  banned: false,
  futureBooking: false,
  recentlyMessaged: false,
  smsReady: true,
  bookingPage: true,
};

describe('mailingSkipReason', () => {
  it('lets a message go out when nothing stops it', () => {
    expect(mailingSkipReason(ok)).toBeNull();
  });

  it('names one reason for each check', () => {
    expect(mailingSkipReason({ ...ok, optedOut: true })).toBe(MailingSkipReason.OPTED_OUT);
    expect(mailingSkipReason({ ...ok, banned: true })).toBe(MailingSkipReason.BANNED);
    expect(mailingSkipReason({ ...ok, futureBooking: true })).toBe(
      MailingSkipReason.HAS_FUTURE_BOOKING,
    );
    expect(mailingSkipReason({ ...ok, recentlyMessaged: true })).toBe(
      MailingSkipReason.RECENTLY_MESSAGED,
    );
    expect(mailingSkipReason({ ...ok, smsReady: false })).toBe(MailingSkipReason.NO_SMS_SERVICE);
    expect(mailingSkipReason({ ...ok, bookingPage: false })).toBe(
      MailingSkipReason.NO_BOOKING_PAGE,
    );
  });

  it('puts the client refusal first, then brand limits, then the location', () => {
    const all = {
      optedOut: true,
      banned: true,
      futureBooking: true,
      recentlyMessaged: true,
      smsReady: false,
      bookingPage: false,
    };
    expect(mailingSkipReason(all)).toBe(MailingSkipReason.OPTED_OUT);
    expect(mailingSkipReason({ ...all, optedOut: false })).toBe(MailingSkipReason.BANNED);
    expect(mailingSkipReason({ ...all, optedOut: false, banned: false })).toBe(
      MailingSkipReason.HAS_FUTURE_BOOKING,
    );
    expect(
      mailingSkipReason({ ...all, optedOut: false, banned: false, futureBooking: false }),
    ).toBe(MailingSkipReason.RECENTLY_MESSAGED);
    expect(mailingSkipReason({ ...ok, smsReady: false, bookingPage: false })).toBe(
      MailingSkipReason.NO_SMS_SERVICE,
    );
  });
});

describe('frequency cap', () => {
  const sendAt = new Date('2026-12-13T08:00:00Z');

  it('starts N days before the new message', () => {
    expect(frequencySince(sendAt, 3)).toEqual(new Date('2026-12-10T08:00:00Z'));
  });

  it('lets a message exactly N days later go out', () => {
    expect(recentlyMessaged(new Date('2026-12-10T08:00:00Z'), sendAt, 3)).toBe(false);
  });

  it('stops a message less than N days later', () => {
    expect(recentlyMessaged(new Date('2026-12-10T08:00:01Z'), sendAt, 3)).toBe(true);
    expect(recentlyMessaged(new Date('2026-12-13T07:00:00Z'), sendAt, 1)).toBe(true);
  });

  it('counts a message queued for later as recent too', () => {
    expect(recentlyMessaged(new Date('2026-12-14T08:00:00Z'), sendAt, 3)).toBe(true);
  });

  it('counts from the moment the new message goes out, not from now', () => {
    // 23:00 in Minsk: the new message waits for 9:00; the last one went 2 days 20 hours ago.
    const last = new Date('2026-12-11T00:00:00Z');
    expect(recentlyMessaged(last, new Date('2026-12-13T20:00:00Z'), 3)).toBe(true);
    expect(recentlyMessaged(last, new Date('2026-12-14T06:00:00Z'), 3)).toBe(false);
  });

  it('lets the first message go out', () => {
    expect(recentlyMessaged(null, sendAt, 3)).toBe(false);
  });
});
