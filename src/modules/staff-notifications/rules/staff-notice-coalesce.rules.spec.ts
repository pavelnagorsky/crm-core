import { StaffNotificationEvent } from '@prisma/client';
import { StaffNoticeState } from '../interfaces/staff-notice-state.interface.js';
import { coalescedOutcome } from './staff-notice-coalesce.rules.js';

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
      event: StaffNotificationEvent.BOOKING_CREATED,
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
      event: StaffNotificationEvent.BOOKING_CHANGED,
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
      event: StaffNotificationEvent.BOOKING_CHANGED,
      previousStartAt: null,
    });
    expect(
      coalescedOutcome(
        state(),
        state({ serviceIds: ['haircut', 'styling'] }),
        'olga',
      ),
    ).toEqual({
      event: StaffNotificationEvent.BOOKING_CHANGED,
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
      event: StaffNotificationEvent.BOOKING_CANCELLED,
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
      event: StaffNotificationEvent.BOOKING_UNASSIGNED,
      previousStartAt: null,
    });
    expect(coalescedOutcome(state(), after, 'dmitry')).toEqual({
      event: StaffNotificationEvent.BOOKING_CREATED,
      previousStartAt: null,
    });
  });

  it('given to Dmitry and then reassigned to Olga: Dmitry hears nothing', () => {
    expect(coalescedOutcome(null, state(), 'dmitry')).toBeNull();
    expect(coalescedOutcome(null, state(), 'olga')).toEqual({
      event: StaffNotificationEvent.BOOKING_CREATED,
      previousStartAt: null,
    });
  });

  it('a cancelled booking restored is new again', () => {
    expect(coalescedOutcome(state({ live: false }), state(), 'olga')).toEqual({
      event: StaffNotificationEvent.BOOKING_CREATED,
      previousStartAt: null,
    });
  });
});
