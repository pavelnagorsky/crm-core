import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { DashboardRangeDto } from '../dto/dashboard-range.dto.js';
import { DashboardPeriod } from '../enums/dashboard-period.enum.js';
import { SeriesGranularity } from '../enums/series-granularity.enum.js';
import { ResolvedBrandRange } from '../interfaces/resolved-brand-range.interface.js';
import { ResolvedRange } from '../interfaces/resolved-range.interface.js';
import { AnalyticsDataSinceService } from './analytics-data-since.service.js';

/**
 * The period of a report. History starts on the first day with data (`dataSince`): a period
 * that opens before it starts on that day, and a previous period that opens before it is not
 * compared, so a new salon sees no «-100 %» against the weeks before Klendo.
 */
@Injectable()
export class DashboardRangeService {
  constructor(
    private readonly locationService: LocationService,
    private readonly dataSince: AnalyticsDataSinceService,
  ) {}

  async resolve(
    locationId: string,
    dto: DashboardRangeDto,
  ): Promise<ResolvedRange> {
    const [locale, firstActivity] = await Promise.all([
      this.locationService.getLocale(locationId),
      this.dataSince.firstActivity([locationId]),
    ]);
    return this.resolveWithLocale(
      dto,
      locale.timezone,
      locale.currency,
      firstActivity,
    );
  }

  async resolveForBrand(
    brandId: string,
    dto: DashboardRangeDto,
    locationIds?: string[],
  ): Promise<ResolvedBrandRange> {
    const brandLocations = await this.locationService.listByBrand(brandId);
    if (locationIds !== undefined) {
      const availableIds = new Set(
        brandLocations.map((location) => location.id),
      );
      if (
        locationIds.length === 0 ||
        locationIds.some((id) => !availableIds.has(id))
      ) {
        throw new BadRequestException(
          'Select active locations belonging to this brand',
        );
      }
    }
    const selectedIds =
      locationIds === undefined ? undefined : new Set(locationIds);
    const locations = selectedIds
      ? brandLocations.filter((location) => selectedIds.has(location.id))
      : brandLocations;
    if (locations.length === 0) {
      throw new AppException(
        ErrorCode.ANALYTICS_BRAND_HAS_NO_LOCATIONS,
        HttpStatus.BAD_REQUEST,
      );
    }
    const currencies = new Set(locations.map((location) => location.currency));
    const timezones = new Set(locations.map((location) => location.timezone));
    const requestedTimezone =
      dto.timezone && TimeUtils.isValidIanaTimezone(dto.timezone)
        ? dto.timezone
        : undefined;
    if (currencies.size > 1 || (!requestedTimezone && timezones.size > 1)) {
      throw new AppException(
        ErrorCode.ANALYTICS_MIXED_LOCATION_LOCALES,
        HttpStatus.BAD_REQUEST,
      );
    }
    const selected = locations.map((location) => location.id);
    return {
      ...this.resolveWithLocale(
        dto,
        requestedTimezone ?? locations[0].timezone,
        locations[0].currency,
        await this.dataSince.firstActivity(selected),
      ),
      locationIds: selected,
    };
  }

  private resolveWithLocale(
    dto: DashboardRangeDto,
    defaultTimezone: string,
    currency: string,
    firstActivity: Date | null,
  ): ResolvedRange {
    const timezone =
      dto.timezone && TimeUtils.isValidIanaTimezone(dto.timezone)
        ? dto.timezone
        : defaultTimezone;

    const requested = this.resolvePeriodBounds(dto, timezone);
    const { previousFrom, previousTo } = this.previousPeriod(
      requested.from,
      requested.to,
    );
    const dataSince = firstActivity
      ? TimeUtils.zonedDateStart(
          TimeUtils.zonedDateStr(firstActivity, timezone),
          timezone,
        )
      : null;
    // A period that ends before the data keeps its bounds: it is simply empty.
    const from =
      dataSince && dataSince > requested.from && dataSince < requested.to
        ? dataSince
        : requested.from;
    const { to } = requested;
    const granularity =
      dto.groupBy ??
      (from === requested.from
        ? this.granularityFor(dto.period, from, to)
        : this.shortenedGranularity(dto.period, requested.from, from, to));
    const previousHasData = dataSince !== null && previousFrom >= dataSince;

    return {
      from,
      to,
      previousFrom,
      previousTo,
      granularity,
      timezone,
      currency,
      compareWithPrevious: (dto.compareWithPrevious ?? true) && previousHasData,
      dataSince,
      previousHasData,
    };
  }

  /** Buckets of a period cut to the data: by the days left, never finer than days. */
  private shortenedGranularity(
    period: DashboardPeriod,
    requestedFrom: Date,
    from: Date,
    to: Date,
  ): SeriesGranularity {
    const requested = this.granularityFor(period, requestedFrom, to);
    if (requested === SeriesGranularity.HOUR) return requested;
    const left = this.autoGranularity(from, to);
    return left === SeriesGranularity.HOUR ? SeriesGranularity.DAY : left;
  }

  private resolvePeriodBounds(
    dto: DashboardRangeDto,
    timezone: string,
  ): { from: Date; to: Date } {
    if (dto.period === DashboardPeriod.CUSTOM) {
      if (!dto.from || !dto.to)
        throw new AppException(
          ErrorCode.DASHBOARD_CUSTOM_RANGE_REQUIRED,
          HttpStatus.BAD_REQUEST,
        );
      // Both dates are inclusive "YYYY-MM-DD" calendar days in the business timezone.
      // "from" is the start of that day, "to" is the start of the day AFTER the end day
      // so the half-open [from, to) window covers the end day in full.
      const from = TimeUtils.zonedDateStart(dto.from, timezone);
      const to = TimeUtils.zonedDateStart(
        TimeUtils.addDaysStr(dto.to, 1),
        timezone,
      );
      if (from >= to)
        throw new AppException(
          ErrorCode.DASHBOARD_CUSTOM_RANGE_INVALID,
          HttpStatus.BAD_REQUEST,
        );
      return { from, to };
    }

    const today = TimeUtils.toZonedParts(new Date(), timezone);
    const startOfToday = TimeUtils.zonedDayStart(
      today.year,
      today.month,
      today.day,
      timezone,
    );
    const startOfTomorrow = TimeUtils.addDaysInTz(startOfToday, 1, timezone);

    switch (dto.period) {
      case DashboardPeriod.TODAY:
        return { from: startOfToday, to: startOfTomorrow };
      case DashboardPeriod.YESTERDAY:
        return {
          from: TimeUtils.addDaysInTz(startOfToday, -1, timezone),
          to: startOfToday,
        };
      case DashboardPeriod.LAST_7D:
        return {
          from: TimeUtils.addDaysInTz(startOfToday, -6, timezone),
          to: startOfTomorrow,
        };
      case DashboardPeriod.LAST_30D:
        return {
          from: TimeUtils.addDaysInTz(startOfToday, -29, timezone),
          to: startOfTomorrow,
        };
      case DashboardPeriod.LAST_3M:
        return {
          from: this.rollingMonthsStart(startOfToday, 3, timezone),
          to: startOfTomorrow,
        };
      case DashboardPeriod.LAST_6M:
        return {
          from: this.rollingMonthsStart(startOfToday, 6, timezone),
          to: startOfTomorrow,
        };
      case DashboardPeriod.LAST_1Y:
        return {
          from: this.rollingMonthsStart(startOfToday, 12, timezone),
          to: startOfTomorrow,
        };
      case DashboardPeriod.MTD:
        return {
          from: TimeUtils.zonedDayStart(today.year, today.month, 1, timezone),
          to: startOfTomorrow,
        };
      case DashboardPeriod.YTD:
        return {
          from: TimeUtils.zonedDayStart(today.year, 1, 1, timezone),
          to: startOfTomorrow,
        };
      default:
        throw new AppException(
          ErrorCode.DASHBOARD_CUSTOM_RANGE_INVALID,
          HttpStatus.BAD_REQUEST,
        );
    }
  }

  // Rolling month windows stay inclusive of today, like LAST_7D/LAST_30D: the window opens
  // on the day after the same calendar date N months ago.
  private rollingMonthsStart(
    startOfToday: Date,
    months: number,
    timezone: string,
  ): Date {
    return TimeUtils.addDaysInTz(
      TimeUtils.addMonthsInTz(startOfToday, -months, timezone),
      1,
      timezone,
    );
  }

  // Rolling previous period of equal length. Note: for MTD/YTD this is not a calendar
  // month-over-month or year-over-year comparison — it's the immediately preceding window
  // of the same duration. Documented explicitly because it's a deliberate simplification.
  private previousPeriod(
    from: Date,
    to: Date,
  ): { previousFrom: Date; previousTo: Date } {
    const durationMs = to.getTime() - from.getTime();
    return {
      previousFrom: new Date(from.getTime() - durationMs),
      previousTo: from,
    };
  }

  // Year-to-date is a year view, so its series stay monthly even early in the year,
  // when the elapsed window would otherwise be daily or weekly.
  private granularityFor(
    period: DashboardPeriod,
    from: Date,
    to: Date,
  ): SeriesGranularity {
    if (period === DashboardPeriod.YTD) return SeriesGranularity.MONTH;
    return this.autoGranularity(from, to);
  }

  private autoGranularity(from: Date, to: Date): SeriesGranularity {
    const days = Math.round((to.getTime() - from.getTime()) / 86_400_000);
    if (days <= 2) return SeriesGranularity.HOUR;
    if (days <= 45) return SeriesGranularity.DAY;
    // Three calendar months span at most 92 days, so weekly buckets stop there and
    // anything longer than a quarter is grouped by month.
    if (days <= 92) return SeriesGranularity.WEEK;
    return SeriesGranularity.MONTH;
  }
}
