import { HttpStatus, Injectable } from '@nestjs/common';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { PaginatedResult } from '../../../../shared/interfaces/paginated-result.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffEarningsService } from '../../earnings/services/staff-earnings.service.js';
import { StaffPayrollResultRow } from '../interfaces/staff-payroll-result-row.interface.js';
import { StaffPayrollSummary } from '../interfaces/staff-payroll-summary.interface.js';
import { coveredByRanges } from '../utils/covered-by-ranges.js';
import { PayrollPeriodService } from './payroll-period.service.js';

/** What the staff card shows about pay: the month so far, the last payout, the periods. */
@Injectable()
export class StaffPayrollSummaryService {
  constructor(
    private readonly earnings: StaffEarningsService,
    private readonly periods: PayrollPeriodService,
    private readonly locations: LocationService,
  ) {}

  /** Earnings of [from, to] (location days, both included) and the last paid period. */
  async summary(
    locationId: string,
    staffId: string,
    from: string,
    to: string,
  ): Promise<StaffPayrollSummary> {
    if (to < from)
      throw new AppException(
        ErrorCode.PAYROLL_PERIOD_DATES_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    const fromDate = TimeUtils.dateOnly(from);
    const toDate = TimeUtils.dateOnly(to);
    const [days, ranges, lastPaid, { currency }] = await Promise.all([
      this.earnings.dayTotals(locationId, staffId, fromDate, toDate),
      this.periods.listCoveringRanges(locationId, fromDate, toDate),
      this.periods.lastPaidFor(locationId, staffId),
      this.locations.getLocale(locationId),
    ]);
    return {
      accrued: {
        total: days.reduce(
          (sum, day) => sum.plus(day.total),
          MoneyUtils.decimal(0),
        ),
        currency,
        count: days.reduce((sum, day) => sum + day.count, 0),
        outsidePeriodCount: days
          .filter((day) => !coveredByRanges(ranges, day.day))
          .reduce((sum, day) => sum + day.count, 0),
      },
      lastPaid,
    };
  }

  results(
    locationId: string,
    staffId: string,
    page: number,
    pageSize: number,
    direction: OrderDirection = OrderDirection.DESC,
  ): Promise<PaginatedResult<StaffPayrollResultRow>> {
    return this.periods.searchResultsForStaff(
      locationId,
      staffId,
      page,
      pageSize,
      direction,
    );
  }
}
