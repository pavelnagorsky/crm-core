import { BookingStatus, EarningChangeReason, Prisma, StaffEarningType } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { BOOKING_ITEM_LINE_PREFIX } from '../../payroll/constants/payroll-sync.constants.js';
import { CommissionSourceLine } from '../../payroll/earnings/interfaces/commission-source-line.interface.js';

/** Why a correction of a visit line is written, by the state of the visit now. */
export function visitChangeReason(
  booking: Pick<BookingWithItems, 'status' | 'deletedAt'>,
): EarningChangeReason {
  if (booking.deletedAt) return EarningChangeReason.VISIT_DELETED;
  if (booking.status === BookingStatus.CANCELLED)
    return EarningChangeReason.VISIT_CANCELLED;
  if (booking.status === BookingStatus.COMPLETED)
    return EarningChangeReason.VISIT_EDITED;
  return EarningChangeReason.VISIT_REOPENED;
}

/**
 * The service lines of a visit as they are now: a completed visit that is not deleted earns its
 * masters a commission on the visit day; any other visit earns nothing. `bonusParts`: the share
 * of each item in the bonus part of the payment, by booking item id.
 */
export function visitCommissionLines(
  booking: BookingWithItems,
  timezone: string,
  orderId: string | null,
  bonusParts: ReadonlyMap<string, Prisma.Decimal> = new Map(),
): CommissionSourceLine[] {
  const active =
    booking.status === BookingStatus.COMPLETED && !booking.deletedAt;
  const originalOn = TimeUtils.dateOnly(
    TimeUtils.zonedDateStr(booking.startAt, timezone),
  );
  const correctionReason = visitChangeReason(booking);
  return booking.items.map((item) => ({
    lineKey: `${BOOKING_ITEM_LINE_PREFIX}${item.id}`,
    type: StaffEarningType.SERVICE_COMMISSION,
    staffId: item.staffId,
    active,
    originalOn,
    correctionReason,
    description: item.serviceTitle,
    refs: { bookingId: booking.id, bookingItemId: item.id, orderId },
    serviceId: item.serviceId,
    customPrice: item.customPrice,
    chargedPrice: item.chargedPrice,
    listPrice: item.listPrice,
    abonementVisitPrice: item.abonementVisitPrice,
    bonusPart: bonusParts.get(item.id),
  }));
}
