import { BookingStatus } from '../enums/booking-status.enum.js';
import {
  canClientConfirmBooking,
  clientAccessExpiresAt,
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

describe('canClientConfirmBooking', () => {
  const startAt = new Date('2026-10-28T10:00:00Z');
  const now = new Date('2026-10-28T09:59:00Z');
  const pending = { status: BookingStatus.PENDING, startAt, deletedAt: null };

  it('allows a pending visit that has not started', () => {
    expect(canClientConfirmBooking(pending, now)).toBe(true);
  });

  it.each([
    BookingStatus.CONFIRMED,
    BookingStatus.CANCELLED,
    BookingStatus.COMPLETED,
    BookingStatus.NO_SHOW,
  ])('refuses %s', (status) => {
    expect(canClientConfirmBooking({ ...pending, status }, now)).toBe(false);
  });

  it('refuses once the visit starts', () => {
    expect(canClientConfirmBooking(pending, startAt)).toBe(false);
  });

  it('refuses a deleted booking', () => {
    expect(canClientConfirmBooking({ ...pending, deletedAt: now }, now)).toBe(
      false,
    );
  });
});
