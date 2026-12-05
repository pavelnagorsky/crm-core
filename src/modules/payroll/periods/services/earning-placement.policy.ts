import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { EarningPlacement } from '../../earnings/interfaces/earning-placement.interface.js';
import { CoveringPayrollPeriod } from '../interfaces/covering-payroll-period.interface.js';
import { LOCKED_PAYROLL_STATUSES } from '../utils/locked-period.js';

/**
 * The day a commission row goes on (docs/refactoring-plan.md, D2). A row of an open day stays on
 * it. A row of a closed day (APPROVED or PAID period) goes on the first open day not earlier than
 * the location day of the change, with the day it corrects: a closed period never changes. The
 * day of the change is the time of the event, so a retry places the row the same way.
 *
 * The periods are read FOR SHARE: approving a period (FOR UPDATE on its row) waits for the sync,
 * and the sync waits for the approval and then sees the period closed (B8).
 */
@Injectable()
export class EarningPlacementPolicy {
  async place(
    tx: Prisma.TransactionClient,
    locationId: string,
    timezone: string,
    originalOn: Date,
    changedAt: Date,
  ): Promise<EarningPlacement> {
    if (!(await this.closedOn(tx, locationId, originalOn)))
      return { earnedOn: originalOn, correctsEarnedOn: null };
    let day = TimeUtils.zonedDateStr(changedAt, timezone);
    for (;;) {
      const closed = await this.closedOn(tx, locationId, TimeUtils.dateOnly(day));
      if (!closed) break;
      day = TimeUtils.addDaysStr(TimeUtils.dateOnlyStr(closed.endDate), 1);
    }
    return { earnedOn: TimeUtils.dateOnly(day), correctsEarnedOn: originalOn };
  }

  /** The closed period covering the day, or null; every period covering it is held FOR SHARE. */
  private async closedOn(
    tx: Prisma.TransactionClient,
    locationId: string,
    day: Date,
  ): Promise<CoveringPayrollPeriod | null> {
    const date = TimeUtils.dateOnlyStr(day);
    const periods = await tx.$queryRaw<CoveringPayrollPeriod[]>`
      SELECT "status", "endDate" FROM "PayrollPeriod"
      WHERE "locationId" = ${locationId} AND "startDate" <= ${date}::date AND "endDate" >= ${date}::date
      FOR SHARE`;
    return (
      periods.find((period) => LOCKED_PAYROLL_STATUSES.includes(period.status)) ??
      null
    );
  }
}
