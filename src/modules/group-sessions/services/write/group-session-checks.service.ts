import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { StaffTimeItem } from '../../../calendar/interfaces/staff-time-item.interface.js';
import { StaffDayLock } from '../../../calendar/services/availability/staff-day-lock.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';

type Tx = Prisma.TransactionClient;

/** What must hold for the staff member of a session, checked in the write transaction. */
@Injectable()
export class GroupSessionChecks {
  constructor(
    private readonly calendar: CalendarFacade,
    private readonly staffDays: StaffDayLock,
    private readonly staff: StaffService,
  ) {}

  async assertPerforms(
    tx: Tx,
    locationId: string,
    serviceId: string,
    staffId: string,
  ): Promise<void> {
    const [found] = await this.staff.resolveStaffForService(
      locationId,
      serviceId,
      staffId,
      tx,
    );
    if (!found)
      throw new AppException(ErrorCode.GROUP_SESSION_STAFF_NO_SERVICE);
  }

  /**
   * Takes the staff-day locks of the sessions and checks that nothing else holds their time.
   * 409 GROUP_SESSION_STAFF_BUSY with every busy date, so the person sees them all at once.
   */
  async holdStaffTime(
    tx: Tx,
    locationId: string,
    items: readonly StaffTimeItem[],
    timezone: string,
  ): Promise<void> {
    await this.staffDays.lock(tx, items, timezone);
    const conflicts = await this.calendar.staffTimeConflicts(
      locationId,
      items,
      timezone,
      { tx },
    );
    if (conflicts.length > 0)
      throw new AppException(
        ErrorCode.GROUP_SESSION_STAFF_BUSY,
        HttpStatus.CONFLICT,
        {
          conflicts: conflicts.map(({ item, reason, label }) => ({
            date: TimeUtils.zonedDateStr(item.startAt, timezone),
            startAt: item.startAt.toISOString(),
            reason,
            label,
          })),
        },
      );
  }
}
