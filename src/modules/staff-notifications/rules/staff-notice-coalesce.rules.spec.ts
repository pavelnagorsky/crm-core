import { RESOURCE_TERM_FORMS } from '../../location/terms/constants/term-forms.constants.js';
import {
  BookingStatus,
  StaffNotificationKind,
  StaffKind,
} from '@prisma/client';
import { BookingBefore } from '../../bookings/interfaces/booking-before.interface.js';
import { StaffNoticeBooking } from '../interfaces/staff-notice-booking.interface.js';
import { StaffNoticeState } from '../interfaces/staff-notice-state.interface.js';
import {
  changeSnapshot,
  coalescedOutcome,
  sameForStaff,
} from './staff-notice-coalesce.rules.js';

const at = (time: string) => new Date(`2026-12-05T${time}:00Z`);

function state(overrides: Partial<StaffNoticeState> = {}): StaffNoticeState {
  return {
    live: true,
    startAt: at('10:00'),
    endAt: at('11:00'),
    staffUserIds: ['olga'],
    serviceIds: ['haircut'],
    ...overrides,
  };
}

describe('coalescedOutcome', () => {
  it('created and then moved: a new booking at the final time', () => {
    expect(
      coalescedOutcome(null, state({ startAt: at('11:00') }), 'olga'),
    ).toEqual({
      kind: StaffNotificationKind.BOOKING_CREATED,
      previousStartAt: null,
    });
  });

  it('created and then cancelled or deleted: nothing', () => {
    expect(coalescedOutcome(null, state({ live: false }), 'olga')).toBeNull();
    expect(coalescedOutcome(null, null, 'olga')).toBeNull();
  });

  it('moved twice: one change from the first time to the last', () => {
    expect(
      coalescedOutcome(
        state(),
        state({ startAt: at('12:00'), endAt: at('13:00') }),
        'olga',
      ),
    ).toEqual({
      kind: StaffNotificationKind.BOOKING_CHANGED,
      previousStartAt: at('10:00'),
    });
  });

  it('moved and moved back: nothing', () => {
    expect(coalescedOutcome(state(), state(), 'olga')).toBeNull();
  });

  it('a longer visit or other services is a change without a previous start', () => {
    expect(
      coalescedOutcome(state(), state({ endAt: at('12:00') }), 'olga'),
    ).toEqual({
      kind: StaffNotificationKind.BOOKING_CHANGED,
      previousStartAt: null,
    });
    expect(
      coalescedOutcome(
        state(),
        state({ serviceIds: ['haircut', 'styling'] }),
        'olga',
      ),
    ).toEqual({
      kind: StaffNotificationKind.BOOKING_CHANGED,
      previousStartAt: null,
    });
  });

  it('services in another order are the same services', () => {
    const before = state({ serviceIds: ['a', 'b'] });
    expect(
      coalescedOutcome(before, state({ serviceIds: ['b', 'a'] }), 'olga'),
    ).toBeNull();
  });

  it('cancelled or deleted: cancelled for the master', () => {
    const cancelled = {
      kind: StaffNotificationKind.BOOKING_CANCELLED,
      previousStartAt: null,
    };
    expect(coalescedOutcome(state(), state({ live: false }), 'olga')).toEqual(
      cancelled,
    );
    expect(coalescedOutcome(state(), null, 'olga')).toEqual(cancelled);
  });

  it('reassigned from Olga to Dmitry: taken off Olga, new for Dmitry', () => {
    const after = state({ staffUserIds: ['dmitry'] });
    expect(coalescedOutcome(state(), after, 'olga')).toEqual({
      kind: StaffNotificationKind.BOOKING_UNASSIGNED,
      previousStartAt: null,
    });
    expect(coalescedOutcome(state(), after, 'dmitry')).toEqual({
      kind: StaffNotificationKind.BOOKING_CREATED,
      previousStartAt: null,
    });
  });

  it('given to Dmitry and then reassigned to Olga: Dmitry hears nothing', () => {
    expect(coalescedOutcome(null, state(), 'dmitry')).toBeNull();
    expect(coalescedOutcome(null, state(), 'olga')).toEqual({
      kind: StaffNotificationKind.BOOKING_CREATED,
      previousStartAt: null,
    });
  });

  it('a cancelled booking restored is new again', () => {
    expect(coalescedOutcome(state({ live: false }), state(), 'olga')).toEqual({
      kind: StaffNotificationKind.BOOKING_CREATED,
      previousStartAt: null,
    });
  });
});

describe('changeSnapshot and sameForStaff', () => {
  const booking: StaffNoticeBooking = {
    id: 'b1',
    locationId: 'loc',
    status: BookingStatus.CONFIRMED,
    deleted: false,
    viaBot: false,
    startAt: at('10:00'),
    endAt: at('11:00'),
    clientFirstName: 'Анна',
    clientLastName: 'Козлова',
    resourceTerm: RESOURCE_TERM_FORMS.TABLE,
    items: [
      {
        staffId: 's-olga',
        staffName: 'Ольга',
        staffKind: StaffKind.PERSON,
        staffUserId: 'olga',
        serviceId: 'haircut',
        serviceTitle: 'Стрижка',
        stage: 0,
        people: 1,
        serviceDuration: 60,
        hourly: false,
      },
    ],
  };
  const before: BookingBefore = {
    status: BookingStatus.CONFIRMED,
    startAt: at('10:00').toISOString(),
    endAt: at('11:00').toISOString(),
    staffIds: ['s-olga'],
    serviceIds: ['haircut'],
    groupSessionId: null,
    partySize: 1,
  };

  it('a new booking has nothing before', () => {
    expect(changeSnapshot({ bookingId: 'b1' }, booking)).toBeNull();
  });

  it('a price or comment edit and a confirmed request change nothing for staff', () => {
    const snapshot = changeSnapshot({ bookingId: 'b1', before }, booking)!;
    expect(sameForStaff(snapshot, booking)).toBe(true);
    const pending = changeSnapshot(
      { bookingId: 'b1', before: { ...before, status: BookingStatus.PENDING } },
      booking,
    )!;
    expect(sameForStaff(pending, booking)).toBe(true);
  });

  it('a move, another master or a cancel is a change', () => {
    const moved = changeSnapshot(
      {
        bookingId: 'b1',
        before: { ...before, startAt: at('09:00').toISOString() },
      },
      booking,
    )!;
    expect(sameForStaff(moved, booking)).toBe(false);
    const reassigned = changeSnapshot(
      { bookingId: 'b1', before: { ...before, staffIds: ['s-dmitry'] } },
      booking,
    )!;
    expect(sameForStaff(reassigned, booking)).toBe(false);
    expect(
      sameForStaff(changeSnapshot({ bookingId: 'b1', before }, booking)!, {
        ...booking,
        status: BookingStatus.CANCELLED,
      }),
    ).toBe(false);
  });

  it('a status change takes the booking now with the old status', () => {
    const restored = changeSnapshot(
      { bookingId: 'b1', from: BookingStatus.CANCELLED },
      booking,
    );
    expect(restored).toEqual({
      status: BookingStatus.CANCELLED,
      startAt: booking.startAt,
      endAt: booking.endAt,
      staffIds: ['s-olga'],
      serviceIds: ['haircut'],
    });
    expect(sameForStaff(restored!, booking)).toBe(false);
    const noShow = changeSnapshot(
      { bookingId: 'b1', from: BookingStatus.CONFIRMED },
      { ...booking, status: BookingStatus.NO_SHOW },
    )!;
    expect(
      sameForStaff(noShow, { ...booking, status: BookingStatus.NO_SHOW }),
    ).toBe(true);
  });
});
