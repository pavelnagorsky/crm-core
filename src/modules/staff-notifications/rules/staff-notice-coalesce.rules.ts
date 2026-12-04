import { BookingStatus, StaffNotificationKind } from '@prisma/client';
import { BookingBefore } from '../../bookings/interfaces/booking-before.interface.js';
import { StaffNoticeBaseline } from '../interfaces/staff-notice-baseline.interface.js';
import { StaffNoticeBooking } from '../interfaces/staff-notice-booking.interface.js';
import { StaffNoticeOutcome } from '../interfaces/staff-notice-outcome.interface.js';
import { StaffNoticeSnapshot } from '../interfaces/staff-notice-snapshot.interface.js';
import { StaffNoticeState } from '../interfaces/staff-notice-state.interface.js';

/**
 * What one person hears about colleagues' changes of a booking, from the state before the first
 * change (`baseline`, null: the booking did not exist) and the state now (null: deleted).
 * Null: nothing that matters to them changed, the notification is dropped.
 */
export function coalescedOutcome(
  baseline: StaffNoticeState | null,
  current: StaffNoticeState | null,
  userId: string,
): StaffNoticeOutcome | null {
  const wasMine = isMine(baseline, userId);
  const nowMine = isMine(current, userId);
  if (!wasMine)
    return nowMine
      ? { kind: StaffNotificationKind.BOOKING_CREATED, previousStartAt: null }
      : null;
  if (!nowMine)
    return {
      kind:
        current?.live && !current.staffUserIds.includes(userId)
          ? StaffNotificationKind.BOOKING_UNASSIGNED
          : StaffNotificationKind.BOOKING_CANCELLED,
      previousStartAt: null,
    };
  const before = baseline!;
  const after = current!;
  const moved = before.startAt.getTime() !== after.startAt.getTime();
  if (
    !moved &&
    before.endAt.getTime() === after.endAt.getTime() &&
    sameSet(before.serviceIds, after.serviceIds)
  )
    return null;
  return {
    kind: StaffNotificationKind.BOOKING_CHANGED,
    previousStartAt: moved ? before.startAt : null,
  };
}

export function baselineState(
  baseline: StaffNoticeBaseline | null,
): StaffNoticeState | null {
  if (!baseline) return null;
  return {
    live: baseline.status !== BookingStatus.CANCELLED,
    startAt: new Date(baseline.startAt),
    endAt: new Date(baseline.endAt),
    staffUserIds: baseline.staffUserIds,
    serviceIds: baseline.serviceIds,
  };
}

export function bookingState(
  booking: StaffNoticeBooking | null,
): StaffNoticeState | null {
  if (!booking) return null;
  return {
    live: !booking.deleted && booking.status !== BookingStatus.CANCELLED,
    startAt: booking.startAt,
    endAt: booking.endAt,
    staffUserIds: [
      ...new Set(booking.items.flatMap((item) => item.staffUserId ?? [])),
    ],
    serviceIds: booking.items.map((item) => item.serviceId),
  };
}

/**
 * The booking as a colleague's change found it, from the event: `before` of the change, the
 * booking now with the old status for a status change, null for a new booking.
 */
export function changeSnapshot(
  data: { bookingId: string; before?: BookingBefore; from?: BookingStatus },
  booking: StaffNoticeBooking,
): StaffNoticeSnapshot | null {
  if (data.before)
    return {
      status: data.before.status,
      startAt: new Date(data.before.startAt),
      endAt: new Date(data.before.endAt),
      staffIds: data.before.staffIds,
      serviceIds: data.before.serviceIds,
    };
  if (data.from)
    return {
      status: data.from,
      startAt: booking.startAt,
      endAt: booking.endAt,
      staffIds: booking.items.map((item) => item.staffId),
      serviceIds: booking.items.map((item) => item.serviceId),
    };
  return null;
}

/**
 * The change touched nothing a master hears about: the time, the services, the masters and whether
 * the booking is live are as before (a price, a comment, a confirmed request).
 */
export function sameForStaff(
  before: StaffNoticeSnapshot,
  booking: StaffNoticeBooking,
): boolean {
  const wasLive = before.status !== BookingStatus.CANCELLED;
  const isLive = !booking.deleted && booking.status !== BookingStatus.CANCELLED;
  return (
    wasLive === isLive &&
    before.startAt.getTime() === booking.startAt.getTime() &&
    before.endAt.getTime() === booking.endAt.getTime() &&
    sameSet(
      [...new Set(before.staffIds)],
      [...new Set(booking.items.map((item) => item.staffId))],
    ) &&
    sameSet(
      before.serviceIds,
      booking.items.map((item) => item.serviceId),
    )
  );
}

function isMine(state: StaffNoticeState | null, userId: string): boolean {
  return !!state?.live && state.staffUserIds.includes(userId);
}

function sameSet(a: string[], b: string[]): boolean {
  const left = [...a].sort();
  const right = [...b].sort();
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}
