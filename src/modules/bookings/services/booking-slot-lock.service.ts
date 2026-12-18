import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AdvisoryLock } from '../../../shared/database/advisory-lock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { hasStaffOverlap } from '../../calendar/rules/has-staff-overlap.js';
import { CalendarFacade } from '../../calendar/calendar.facade.js';
import { BookingSlot } from '../interfaces/booking-slot.interface.js';

@Injectable()
export class BookingSlotLockService {
  private readonly logger = new Logger(BookingSlotLockService.name);

  constructor(private readonly calendar: CalendarFacade) {}

  async lockSlots(
    items: BookingSlot[],
    timezone: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    // One lock per staff member and every local day the line touches, always in the same
    // order: no deadlock between bookings.
    const days = [
      ...new Set(
        items.flatMap((item) =>
          TimeUtils.enumerateDates(
            TimeUtils.zonedDateStr(item.startAt, timezone),
            TimeUtils.zonedDateStr(
              new Date(
                Math.max(item.startAt.getTime(), item.endAt.getTime() - 1),
              ),
              timezone,
            ),
          ).map((date) => JSON.stringify([item.staffId, date])),
        ),
      ),
    ].sort();
    for (const day of days) {
      const [staffId, date] = JSON.parse(day) as [string, string];
      await AdvisoryLock.xact(tx, 'booking-slot', staffId, date);
    }
  }

  async assertSlotsAvailable(
    locationId: string,
    items: BookingSlot[],
    timezone: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (hasStaffOverlap(items)) {
      throw new AppException(
        ErrorCode.BOOKING_SLOT_UNAVAILABLE,
        HttpStatus.CONFLICT,
      );
    }
    // Read inside the transaction while holding the staff-day locks: a concurrent booking of
    // the same staff and day has committed its items or waits, so it cannot take the same time.
    const taken = await this.calendar.findUnavailableSlot(
      locationId,
      items,
      timezone,
      tx,
    );
    if (taken) {
      this.logger.warn(
        `slot unavailable: locationId=${locationId} staffId=${taken.staffId} startAt=${taken.startAt.toISOString()}`,
      );
      throw new AppException(
        ErrorCode.BOOKING_SLOT_UNAVAILABLE,
        HttpStatus.CONFLICT,
      );
    }
  }
}
