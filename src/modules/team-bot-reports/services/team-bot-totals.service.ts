import { ForbiddenException, Injectable } from '@nestjs/common';
import { BookingStatus, Location } from '@prisma/client';
import { allLimited } from '../../../shared/async/all-limited.js';
import { mapLimit } from '../../../shared/async/map-limit.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { Read, Write } from '../../access/utils/permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ClientCohortAggregatesService } from '../../bookings/aggregates/services/client-cohort-aggregates.service.js';
import { SeriesGranularity } from '../../dashboard/enums/series-granularity.enum.js';
import { AnalyticsDataSinceService } from '../../dashboard/services/analytics-data-since.service.js';
import { AnalyticsRevenueService } from '../../dashboard/services/analytics-revenue.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { OccupancyReadService } from '../../occupancy/services/occupancy-read.service.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { TelegramCabinetLinks } from '../../telegram/services/telegram-cabinet-links.service.js';
import { TelegramChatAccess } from '../../telegram/services/telegram-chat-access.service.js';
import {
  LOCATIONS_AT_ONCE,
  READS_AT_ONCE,
} from '../constants/team-bot-reports.constants.js';
import { ReportPeriod } from '../enums/report-period.enum.js';
import { LocationTotals } from '../interfaces/location-totals.interface.js';
import { TotalsReport } from '../interfaces/totals-report.interface.js';
import { comparedRange, reportRange } from '../rules/report-ranges.js';
import { sumTotals } from '../rules/sum-totals.js';

/** «Итоги»: the numbers of «Аналитика» of the cabinet, from the same services. */
@Injectable()
export class TeamBotTotals {
  constructor(
    private readonly locations: LocationService,
    private readonly revenue: AnalyticsRevenueService,
    private readonly dataSince: AnalyticsDataSinceService,
    private readonly cohorts: ClientCohortAggregatesService,
    private readonly occupancy: OccupancyReadService,
    private readonly reviews: ReviewsFacade,
    private readonly pages: TelegramCabinetLinks,
    private readonly chat: TelegramChatAccess,
  ) {}

  async read(
    brandId: string,
    period: ReportPeriod,
    token: TokenPayloadDto,
    now = new Date(),
  ): Promise<TotalsReport> {
    await this.chat.assertOpen(token, brandId, now);
    const seen = (await this.locations.listByBrand(brandId)).filter(({ id }) =>
      hasPermission(token, Read(Claim.ANALYTICS_LOCATION), id),
    );
    if (!seen.length) throw new ForbiddenException();
    const [rows, reviews] = await Promise.all([
      mapLimit(seen, LOCATIONS_AT_ONCE, async (location) => ({
        id: location.id,
        name: location.name,
        ...(await this.totals(location, period, now)),
      })),
      this.waitingReviews(
        seen
          .map(({ id }) => id)
          .filter((id) => hasPermission(token, Write(Claim.REVIEW), id)),
      ),
    ]);
    const today = TimeUtils.zonedDateStr(now, seen[0].timezone);
    return {
      range: reportRange(period, today),
      total: sumTotals(rows),
      locations: rows,
      reviews,
    };
  }

  private async totals(
    { id: locationId, brandId, timezone, currency }: Location,
    period: ReportPeriod,
    now: Date,
  ): Promise<LocationTotals> {
    const range = reportRange(period, TimeUtils.zonedDateStr(now, timezone));
    const window = {
      from: TimeUtils.zonedDateStart(range.from, timezone),
      to: TimeUtils.zonedDateStart(TimeUtils.addDaysStr(range.to, 1), timezone),
    };
    const before = comparedRange(period, range, timezone, now);
    const slice = { granularity: SeriesGranularity.DAY, timezone };
    const [current, previous, firstDay, cohort, { result }] = await allLimited(
      [
        () => this.revenue.forRange({ locationId, ...window, ...slice }),
        () => this.revenue.forRange({ locationId, ...before, ...slice }),
        () => this.dataSince.firstDay(locationId),
        () =>
          this.cohorts.clientCohort({
            brandId,
            ...window,
            ...slice,
            locationIds: [locationId],
          }),
        () => this.occupancy.calculateRange(locationId, range.from, range.to),
      ],
      READS_AT_ONCE,
    );
    const countOf = (status: BookingStatus) =>
      current.bookingSnapshot.byStatus.get(status)?.count ?? 0;
    // History that begins inside the stretch before is not compared, like in «Аналитика».
    const isComparable =
      firstDay !== null &&
      TimeUtils.zonedDateStart(firstDay, timezone) <= before.from;
    return {
      currency,
      revenue: current.total,
      visits: current.visits,
      newClients: cohort.summary.newVisits,
      cancelled: countOf(BookingStatus.CANCELLED),
      noShow: countOf(BookingStatus.NO_SHOW),
      load: result.total,
      before: isComparable
        ? { revenue: previous.total, visits: previous.visits }
        : null,
    };
  }

  private async waitingReviews(
    locationIds: string[],
  ): Promise<TotalsReport['reviews']> {
    const rows = await mapLimit(
      locationIds,
      LOCATIONS_AT_ONCE,
      async (locationId) => ({
        locationId,
        count: (await this.reviews.unanswered(locationId)).count,
        url: this.pages.unansweredReviews(locationId),
      }),
    );
    return rows.filter(({ count }) => count > 0);
  }
}
