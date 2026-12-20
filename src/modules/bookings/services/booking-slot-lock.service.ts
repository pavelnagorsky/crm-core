import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { hasStaffOverlap } from '../../calendar/rules/has-staff-overlap.js';
import { CalendarFacade } from '../../calendar/calendar.facade.js';
import { BookingSlot } from '../interfaces/booking-slot.interface.js';

/** The re-check of visit slots under the staff-day locks (`StaffDayLock`, calendar). */
@Injectable()
export class BookingSlotLockService {
  private readonly logger = new Logger(BookingSlotLockService.name);

  constructor(private readonly calendar: CalendarFacade) {}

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
