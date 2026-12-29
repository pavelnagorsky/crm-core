import { ClientChangeWay } from '../enums/client-change-way.enum.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import {
  assertClientCanManageBooking,
  canClientManageBooking,
  clientAccessExpiresAt,
  canClientBeLate,
  clientChangesUntil,
  clientChangeWay,
  statusAfterClientMove,
} from './booking-client.rules.js';

const endAt = new Date('2026-10-28T11:00:00Z');

describe('clientAccessExpiresAt', () => {
  it.each([
    BookingStatus.PENDING,
    BookingStatus.CONFIRMED,
    BookingStatus.CANCELLED,
    BookingStatus.NO_SHOW,
  ])('keeps %s bookings reachable for 3 days after the visit', (status) => {
    expect(clientAccessExpiresAt({ endAt, status })).toEqual(
      new Date('2026-10-31T11:00:00Z'),
    );
  });

  it('keeps completed bookings reachable for 14 days to leave a review', () => {
    expect(
      clientAccessExpiresAt({ endAt, status: BookingStatus.COMPLETED }),
    ).toEqual(new Date('2026-11-11T11:00:00Z'));
  });
});

describe('guest changes and the location deadline', () => {
  const startAt = new Date('2026-10-28T10:00:00Z');
  const upcoming = { status: BookingStatus.CONFIRMED, startAt };
  const policy = { clientChangesEnabled: true, clientChangeNoticeMinutes: 120 };
  const minute = 60_000;
  const deadline = new Date(startAt.getTime() - 120 * minute);

  it('closes changes the notice before the visit', () => {
    expect(clientChangesUntil(upcoming, policy, startAt)).toBeNull();
    expect(clientChangesUntil(upcoming, policy, deadline)).toEqual(deadline);
    expect(
      canClientManageBooking(
        upcoming,
        policy,
        new Date(deadline.getTime() - minute),
      ),
    ).toBe(true);
    expect(canClientManageBooking(upcoming, policy, deadline)).toBe(false);
  });

  it('keeps changes open until the visit starts with no notice', () => {
    const open = { ...policy, clientChangeNoticeMinutes: 0 };
    expect(
      canClientManageBooking(upcoming, open, new Date(startAt.getTime() - 1)),
    ).toBe(true);
    expect(canClientManageBooking(upcoming, open, startAt)).toBe(false);
  });

  it('lets a pending request change like a confirmed visit', () => {
    const pending = { status: BookingStatus.PENDING, startAt };
    expect(canClientManageBooking(pending, policy, new Date(0))).toBe(true);
  });

  it('has no deadline when the location turned guest changes off', () => {
    const off = { ...policy, clientChangesEnabled: false };
    expect(clientChangesUntil(upcoming, off, new Date(0))).toBeNull();
    expect(canClientManageBooking(upcoming, off, new Date(0))).toBe(false);
  });

  it('answers 409 for the deadline or the switch and 403 for a closed visit', () => {
    const code = (run: () => void) => {
      try {
        run();
      } catch (error) {
        return (error as AppException).errorCode;
      }
      return null;
    };
    expect(
      code(() => assertClientCanManageBooking(upcoming, policy, deadline)),
    ).toBe('BOOKING_CLIENT_CHANGE_DEADLINE_PASSED');
    expect(
      code(() =>
        assertClientCanManageBooking(
          upcoming,
          { ...policy, clientChangesEnabled: false },
          new Date(0),
        ),
      ),
    ).toBe('BOOKING_CLIENT_CHANGE_DEADLINE_PASSED');
    expect(
      code(() =>
        assertClientCanManageBooking(
          { status: BookingStatus.CANCELLED, startAt },
          policy,
          new Date(0),
        ),
      ),
    ).toBe('BOOKING_CLIENT_ACTION_UNAVAILABLE');
    expect(
      code(() => assertClientCanManageBooking(upcoming, policy, startAt)),
    ).toBe('BOOKING_CLIENT_ACTION_UNAVAILABLE');
    expect(
      code(() => assertClientCanManageBooking(upcoming, policy, new Date(0))),
    ).toBeNull();
  });
});

describe('statusAfterClientMove', () => {
  it('takes a confirmed visit back to a request when the location confirms by hand', () => {
    expect(
      statusAfterClientMove(
        { status: BookingStatus.CONFIRMED },
        { isBookingConfirmationRequired: true },
      ),
    ).toBe(BookingStatus.PENDING);
  });

  it('keeps the status otherwise', () => {
    expect(
      statusAfterClientMove(
        { status: BookingStatus.PENDING },
        { isBookingConfirmationRequired: true },
      ),
    ).toBeNull();
    expect(
      statusAfterClientMove(
        { status: BookingStatus.CONFIRMED },
        { isBookingConfirmationRequired: false },
      ),
    ).toBeNull();
  });
});

describe('what the client may do from the chat', () => {
  const startAt = new Date('2027-01-02T15:30:00Z');
  const visit = { status: BookingStatus.CONFIRMED, startAt };
  const policy = { clientChangesEnabled: true, clientChangeNoticeMinutes: 180 };
  const at = (minutes: number) =>
    new Date(startAt.getTime() + minutes * 60_000);

  it.each([
    [-181, visit, policy, ClientChangeWay.SELF],
    [-180, visit, policy, ClientChangeWay.ASK],
    [
      -600,
      visit,
      { ...policy, clientChangesEnabled: false },
      ClientChangeWay.ASK,
    ],
    [0, visit, policy, null],
    [-600, { ...visit, status: BookingStatus.CANCELLED }, policy, null],
  ])('%i minutes to the start', (minutes, booking, rules, way) => {
    expect(clientChangeWay(booking, rules, at(minutes))).toBe(way);
  });

  it.each([
    [-181, false],
    [-180, true],
    [30, true],
    [31, false],
  ])('is late %i minutes from the start: %s', (minutes, expected) => {
    expect(canClientBeLate(visit, at(minutes))).toBe(expected);
  });

  it('is not late for a visit that will not be', () => {
    const cancelled = { ...visit, status: BookingStatus.CANCELLED };
    expect(canClientBeLate(cancelled, at(-10))).toBe(false);
  });
});
