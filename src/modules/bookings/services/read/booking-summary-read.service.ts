import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { CALENDAR_VIEW_MAX_DAYS } from '../../../calendar/constants/slot-limits.constants.js';
import { OccupancyReadService } from '../../../occupancy/services/occupancy-read.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { BookingSearchFilterDto } from '../../dto/booking-search-filter.dto.js';
import { BookingSummaryRequestDto } from '../../dto/booking-summary-request.dto.js';
import { BookingStatus as BookingStatusDto } from '../../enums/booking-status.enum.js';
import { BookingSummary } from '../../interfaces/booking-summary.interface.js';
import {
  EXPECTED_REVENUE_BOOKING_STATUSES,
  expectedRevenue,
} from '../../rules/booking-expected-revenue.rules.js';
import { bookingSearchWhere } from '../../rules/booking-search-where.rules.js';

type SearchWhere = (
  filter: Partial<BookingSearchFilterDto>,
) => Prisma.BookingWhereInput;

/**
 * Totals of the bookings list for its current filters (R5): status counts without the status
 * filter, expected revenue, completed revenue, load of the date range, day totals and the next
 * day with bookings when the list is empty.
 */
@Injectable()
export class BookingSummaryReadService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly occupancy: OccupancyReadService,
  ) {}

  async summary(
    locationId: string,
    dto: BookingSummaryRequestDto,
    participantStaffId?: string,
  ): Promise<BookingSummary> {
    const { timezone } = await this.locations.getLocale(locationId);
    const { days, status, ...filters } = dto;
    const where: SearchWhere = (filter) =>
      bookingSearchWhere(locationId, filter, participantStaffId, timezone);
    const listWhere = where({ ...filters, status });

    const [count, statusRows, servicesTotal, completedTotal, loadPercent] =
      await Promise.all([
        this.db.booking.count({ where: listWhere }),
        this.db.booking.groupBy({
          by: ['status'],
          where: where(filters),
          _count: { _all: true },
        }),
        this.servicesTotal({
          AND: [
            listWhere,
            { status: { in: [...EXPECTED_REVENUE_BOOKING_STATUSES] } },
          ],
        }),
        this.servicesTotal({
          AND: [listWhere, { status: BookingStatus.COMPLETED }],
        }),
        this.loadPercent(locationId, dto, timezone, participantStaffId),
      ]);
    const [dayTotals, nextDay] = await Promise.all([
      this.summarizeDays(days ?? [], listWhere, timezone),
      count === 0 ? this.nextDay(dto, where, timezone) : null,
    ]);

    return {
      statusCounts: statusRows.map((row) => ({
        status: row.status as BookingStatusDto,
        count: row._count._all,
      })),
      count,
      servicesTotal,
      completedTotal,
      loadPercent,
      days: dayTotals,
      nextDay,
    };
  }

  /** Sum of `customPrice ?? chargedPrice` of the items of the matching visits. */
  private async servicesTotal(
    bookingWhere: Prisma.BookingWhereInput,
  ): Promise<Prisma.Decimal> {
    const itemWhere = {
      booking: { is: bookingWhere },
    } satisfies Prisma.BookingItemWhereInput;
    const [custom, regular] = await Promise.all([
      this.db.bookingItem.aggregate({
        where: { ...itemWhere, customPrice: { not: null } },
        _sum: { customPrice: true },
      }),
      this.db.bookingItem.aggregate({
        where: { ...itemWhere, customPrice: null },
        _sum: { chargedPrice: true },
      }),
    ]);
    return MoneyUtils.decimal(custom._sum.customPrice).plus(
      MoneyUtils.decimal(regular._sum.chargedPrice),
    );
  }

  private async summarizeDays(
    dates: readonly string[],
    listWhere: Prisma.BookingWhereInput,
    timezone: string,
  ): Promise<BookingSummary['days']> {
    const uniqueDates = [...new Set(dates)];
    if (uniqueDates.length === 0) return [];
    const bookings = await this.db.booking.findMany({
      where: {
        AND: [
          listWhere,
          {
            OR: uniqueDates.map((date) => ({
              startAt: TimeUtils.zonedDaysRange(date, date, timezone),
            })),
          },
        ],
      },
      select: {
        startAt: true,
        status: true,
        items: { select: { customPrice: true, chargedPrice: true } },
      },
    });
    return uniqueDates.map((date) => {
      const dayBookings = bookings.filter(
        (booking) => TimeUtils.zonedDateStr(booking.startAt, timezone) === date,
      );
      return {
        date,
        count: dayBookings.length,
        servicesTotal: expectedRevenue(dayBookings),
      };
    });
  }

  /**
   * The first local day after the end of the visit date range with bookings that match the
   * other filters. A range without an end has no "after".
   */
  private async nextDay(
    dto: BookingSummaryRequestDto,
    where: SearchWhere,
    timezone: string,
  ): Promise<BookingSummary['nextDay']> {
    const after = this.afterRange(dto, timezone);
    if (!after) return null;
    const otherFilters = where({
      ...dto,
      startFrom: undefined,
      startTo: undefined,
      startDateFrom: undefined,
      startDateTo: undefined,
    });
    const next = await this.db.booking.findFirst({
      where: { AND: [otherFilters, { startAt: after }] },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      select: { startAt: true },
    });
    if (!next) return null;
    const date = TimeUtils.zonedDateStr(next.startAt, timezone);
    const count = await this.db.booking.count({
      where: {
        AND: [
          otherFilters,
          { startAt: after },
          { startAt: TimeUtils.zonedDaysRange(date, date, timezone) },
        ],
      },
    });
    return { date, count };
  }

  private afterRange(
    dto: BookingSummaryRequestDto,
    timezone: string,
  ): Prisma.DateTimeFilter | null {
    if (dto.startDateTo)
      return {
        gte: TimeUtils.zonedDateStart(
          TimeUtils.addDaysStr(dto.startDateTo, 1),
          timezone,
        ),
      };
    if (dto.startTo) return { gt: new Date(dto.startTo) };
    return null;
  }

  /** Load of the visit date range from the shared occupancy calculation (R1). */
  private async loadPercent(
    locationId: string,
    dto: BookingSummaryRequestDto,
    timezone: string,
    participantStaffId?: string,
  ): Promise<number | null> {
    const from = dto.startDateFrom ?? this.datePart(dto.startFrom, timezone);
    const to = dto.startDateTo ?? this.datePart(dto.startTo, timezone);
    if (!from || !to || from > to) return null;
    if (TimeUtils.enumerateDates(from, to).length > CALENDAR_VIEW_MAX_DAYS)
      return null;
    const staffIds = participantStaffId
      ? [participantStaffId]
      : dto.staffIds?.length
        ? dto.staffIds
        : undefined;
    const { result } = await this.occupancy.calculateRange(
      locationId,
      from,
      to,
      staffIds,
    );
    return result.summary.capacityMinutes > 0 ? Math.round(result.summary.pct)
      : null;
  }

  private datePart(
    value: string | undefined,
    timezone: string,
  ): string | undefined {
    return value
      ? TimeUtils.zonedDateStr(new Date(value), timezone)
      : undefined;
  }
}
