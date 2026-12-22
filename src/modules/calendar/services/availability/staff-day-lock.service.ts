import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AdvisoryLock } from '../../../../shared/database/transactions/advisory-lock.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { SlotCheckItem } from '../../interfaces/slot-check-item.interface.js';

/**
 * The staff-day lock (CLAUDE.md, «Lock order», step 5): whoever takes time of a staff member,
 * a visit or a group session, holds the lock of that member and day before the re-check.
 */
@Injectable()
export class StaffDayLock {
  /**
   * One lock per staff member and every local day an item touches, always in the same order:
   * no deadlock between writes that share staff.
   */
  async lock(
    tx: Prisma.TransactionClient,
    items: readonly SlotCheckItem[],
    timezone: string,
  ): Promise<void> {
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
}
