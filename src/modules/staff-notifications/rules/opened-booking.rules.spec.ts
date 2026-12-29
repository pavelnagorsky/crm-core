import { BookingStatus } from '@prisma/client';
import { cardBooking, cardBookingItem, NOW } from '../testing/card-booking.js';
import { openedBookingActions } from './opened-booking.rules.js';

const { PENDING, CONFIRMED, COMPLETED, NO_SHOW, CANCELLED } = BookingStatus;
const BEFORE = NOW;
const DURING = new Date('2026-12-05T11:10:00Z');

describe('openedBookingActions', () => {
  it.each([
    [PENDING, BEFORE, ['confirm', 'move', 'cancel']],
    // Its time passed and nobody answered.
    [PENDING, DURING, []],
    [CONFIRMED, BEFORE, ['move', 'cancel']],
    [CONFIRMED, DURING, ['noShow', 'move', 'cancel']],
    [COMPLETED, DURING, ['noShow']],
    [NO_SHOW, DURING, ['restore']],
    [CANCELLED, BEFORE, []],
  ])('%s at %s', (status, now, actions) => {
    expect(openedBookingActions(cardBooking({ status }), true, now)).toEqual(
      actions,
    );
  });

  it('a completed visit is left to those who may return it', () => {
    expect(
      openedBookingActions(cardBooking({ status: COMPLETED }), false, DURING),
    ).toEqual([]);
  });

  it.each([
    { groupSessionId: 'g' },
    { items: [cardBookingItem, { ...cardBookingItem, staffId: 's-2' }] },
  ])('a class and a visit of several masters are not moved', (overrides) => {
    expect(
      openedBookingActions(
        cardBooking({ status: CONFIRMED, ...overrides }),
        true,
        BEFORE,
      ),
    ).toEqual(['cancel']);
  });
});
