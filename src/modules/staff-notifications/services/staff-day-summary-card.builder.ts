import { Injectable, OnModuleInit } from '@nestjs/common';
import { TelegramCard } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { BookingSummaryRequestDto } from '../../bookings/dto/booking-summary-request.dto.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { DashboardPeriod } from '../../dashboard/enums/dashboard-period.enum.js';
import { AnalyticsOverviewFactory } from '../../dashboard/factories/analytics-overview.factory.js';
import { AnalyticsOverviewService } from '../../dashboard/services/analytics-overview.service.js';
import { LocationHoursService } from '../../location/hours/services/location-hours.service.js';
import { OccupancyReadService } from '../../occupancy/services/occupancy-read.service.js';
import { StaffScope } from '../../staff/enums/staff-scope.enum.js';
import { StaffScheduleService } from '../../staff/services/staff-schedule.service.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardBuilder } from '../../telegram/interfaces/telegram-card-builder.interface.js';
import { TelegramScreen } from '../../telegram/interfaces/telegram-screen.type.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { StaffDaySummaryCardPayload } from '../interfaces/staff-day-summary-card-payload.interface.js';
import { answersRequests } from '../rules/staff-principal.rules.js';
import { StaffCardAssistant } from './staff-card-assistant.service.js';
import { StaffDailyCardAccess } from './staff-daily-card-access.service.js';
import { StaffNotificationPlaceService } from './staff-notification-place.service.js';

type DaySummaryScreen = Extract<TelegramScreen, { kind: 'daySummary' }>;
type Tomorrow = DaySummaryScreen['data']['tomorrow'];

/** Visits that do not take place. */
const NOT_HAPPENING = new Set<BookingStatus>([
  BookingStatus.CANCELLED,
  BookingStatus.NO_SHOW,
]);

/**
 * «Итоги дня»: the numbers «Обзор» of the cabinet shows for the day and those the calendar shows for tomorrow, from the
 * same services.
 */
@Injectable()
export class StaffDaySummaryCardBuilder
  implements TelegramCardBuilder, OnModuleInit
{
  constructor(
    private readonly cards: TelegramCardsService,
    private readonly daily: StaffDailyCardAccess,
    private readonly assistant: StaffCardAssistant,
    private readonly places: StaffNotificationPlaceService,
    private readonly overview: AnalyticsOverviewService,
    private readonly overviewFactory: AnalyticsOverviewFactory,
    private readonly bookings: BookingsFacade,
    private readonly occupancy: OccupancyReadService,
    private readonly hours: LocationHoursService,
    private readonly schedule: StaffScheduleService,
  ) {}

  onModuleInit(): void {
    this.cards.registerBuilder(TelegramCardKind.DAY_SUMMARY, this);
  }

  async build(
    card: TelegramCard,
    userId: string,
    now: Date,
  ): Promise<DaySummaryScreen | null> {
    const { day } = card.payload as unknown as StaffDaySummaryCardPayload;
    const [location, principal] = await Promise.all([
      this.places.find(card),
      this.daily.principal(userId),
    ]);
    if (!location || !principal) return null;
    const { id, name } = location;
    const [wanted] = await this.daily.wanting([userId], id, 'daySummary');
    if (!wanted || !(await this.isOpen(id, day))) return null;
    const report = await this.overview.read(id, {
      period: DashboardPeriod.CUSTOM,
      from: day,
      to: day,
      compareWithPrevious: false,
    });
    const { kpis, bookings, currency } = this.overviewFactory.build(report);
    return {
      kind: 'daySummary',
      data: {
        day,
        brand: await this.places.brandName(card.brandId, principal),
        location: { id, name },
        revenue: MoneyUtils.formatCurrency(
          (kpis.revenue.value ?? 0).toFixed(2),
          currency,
        ),
        visits: kpis.visits.value ?? 0,
        newClients: report.current.cohort.summary.newVisits,
        cancelled: bookings.cancelled,
        tomorrow: await this.tomorrow(
          id,
          TimeUtils.addDaysStr(day, 1),
          answersRequests(principal, id),
          now,
        ),
        canInvite: await this.assistant.invites(
          principal,
          { brandId: card.brandId, locationId: id },
          now,
        ),
      },
    };
  }

  /** The tiles of the calendar for the day, requests only for who answers them; null: the location is closed. */
  private async tomorrow(
    locationId: string,
    day: string,
    answers: boolean,
    now: Date,
  ): Promise<Tomorrow> {
    if (!(await this.isOpen(locationId, day))) return null;
    const range: BookingSummaryRequestDto = {
      startDateFrom: day,
      startDateTo: day,
    };
    const [{ statusCounts }, load] = await Promise.all([
      this.bookings.daySummary(locationId, range),
      this.occupancy.calendarLoad(
        locationId,
        day,
        day,
        undefined,
        now,
        false,
        StaffScope.PERFORMERS,
      ),
    ]);
    const countOf = (matches: (status: BookingStatus) => boolean) =>
      statusCounts
        .filter(({ status }) => matches(status))
        .reduce((sum, { count }) => sum + count, 0);
    return {
      bookings: countOf((status) => !NOT_HAPPENING.has(status)),
      loadPercent: load.days[0].loadPercent,
      requests: answers
        ? countOf((status) => status === BookingStatus.PENDING)
        : 0,
    };
  }

  /** Not closed by special hours, and either the location has hours that day or somebody works. */
  private async isOpen(locationId: string, day: string): Promise<boolean> {
    const [date] = this.hours.byDate(
      await this.hours.read(locationId),
      day,
      day,
    );
    if (date.closed) return false;
    if (date.day) return true;
    const shifts = await this.schedule.effectiveShifts(locationId, day, day);
    return shifts.length > 0;
  }
}
