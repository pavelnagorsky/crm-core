import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { AnalyticsOverviewFactory } from '../../../../dashboard/factories/analytics-overview.factory.js';
import { AnalyticsOverviewData } from '../../../../dashboard/interfaces/analytics-overview-data.interface.js';
import { AnalyticsOverviewService } from '../../../../dashboard/services/analytics-overview.service.js';
import { ServicesReportService } from '../../../../services/analytics/services/services-report.service.js';
import { StaffReportService } from '../../../../staff-insights/services/staff-report.service.js';
import { moneyText } from '../../../format/money-text.js';
import { CabinetLinks } from '../../../services/cabinet-links.service.js';
import { ReportSection } from '../enums/report-section.enum.js';
import { ReportRequest } from '../interfaces/report-request.interface.js';
import { ReportSectionReader } from '../interfaces/report-section-reader.interface.js';
import { RevenueChange } from '../interfaces/revenue-change.interface.js';
import { dashboardRange, rangeLines } from '../report-range.js';
import {
  countLine,
  defined,
  moneyLine,
  percentLine,
  relativeChange,
  percentText,
  countText,
  countWord,
} from '../report-text.js';
import {
  changesLine,
  moneyDifference,
  revenueDrivers,
} from '../revenue-movers.js';

const LOST = [BookingStatus.CANCELLED, BookingStatus.NO_SHOW];

/** «Обзор» of the analytics screen: the five numbers, what moved the revenue, cancellations. */
@Injectable()
export class OverviewReportSection implements ReportSectionReader {
  readonly section = ReportSection.OVERVIEW;

  constructor(
    private readonly overview: AnalyticsOverviewService,
    private readonly factory: AnalyticsOverviewFactory,
    private readonly staffReport: StaffReportService,
    private readonly servicesReport: ServicesReportService,
    private readonly links: CabinetLinks,
  ) {}

  async read(request: ReportRequest): Promise<string[]> {
    const { location } = request;
    const dto = dashboardRange(request.period);
    const data = await this.overview.read(location.id, dto);
    const { kpis, bookings, currency } = this.factory.build(data);
    const { revenue, visits, avgCheck, occupancyPct, repeatVisitsPct } = kpis;
    const compared = data.range.compareWithPrevious;
    const movers = compared ? await this.movers(request, currency) : [];
    const lost = bookings.cancelled + bookings.noShow;
    const lostBefore = data.previous ? lostCount(data) : null;
    return [
      ...rangeLines(data.range, request),
      defined(
        moneyLine('Выручка', revenue.value, revenue.previous, currency),
        'Услуги, товары, сертификаты и абонементы',
      ),
      compared &&
        revenueDrivers(
          {
            visits: visits.value,
            avgCheck: avgCheck.value,
            revenue: revenue.value,
          },
          {
            visits: visits.previous ?? 0,
            avgCheck: avgCheck.previous ?? 0,
            revenue: revenue.previous ?? 0,
          },
          currency,
        ),
      ...movers,
      defined(
        countLine('Визиты', visits.value, visits.previous),
        'Завершённые записи',
      ),
      defined(
        moneyLine('Средний чек', avgCheck.value, avgCheck.previous, currency),
        'Выручка на один визит',
      ),
      defined(
        percentLine('Загрузка', occupancyPct.value, occupancyPct.previous),
        'Какую часть рабочего времени заняли записи',
      ),
      defined(
        percentLine(
          'Повторные визиты',
          repeatVisitsPct.value,
          repeatVisitsPct.previous,
        ),
        'Доля визитов тех, кто уже приходил',
      ),
      `${countLine('Отмены и неявки', lost, lostBefore)} Стоимость этих записей - ${moneyText(bookings.lostRevenue.toFixed(2), currency)}.`,
      bookings.upcoming > 0 &&
        `Ещё впереди: ${countWord(bookings.upcoming, 'запись', 'записи', 'записей')} этого периода.`,
      this.links.check(this.links.analytics(location.id)),
    ].filter((line): line is string => !!line);
  }

  /** One line of the location for «какой филиал сработал лучше». */
  async line(request: ReportRequest): Promise<string> {
    const { location } = request;
    const data = await this.overview.read(
      location.id,
      dashboardRange(request.period),
    );
    const { kpis, currency } = this.factory.build(data);
    const { revenue, visits, avgCheck, occupancyPct } = kpis;
    const change =
      revenue.previous === null
        ? ''
        : ` (было ${moneyText(revenue.previous.toFixed(2), currency)}, ${relativeChange(revenue.value, revenue.previous)})`;
    return `${location.name}: выручка ${moneyText(revenue.value.toFixed(2), currency)}${change}, визитов ${countText(visits.value)}, средний чек ${moneyText(avgCheck.value.toFixed(2), currency)}, загрузка ${percentText(occupancyPct.value)}. ${this.links.check(this.links.analytics(location.id))}`;
  }

  /** The biggest revenue changes by staff and by services, from the same reports as their tabs. */
  private async movers(
    request: ReportRequest,
    currency: string,
  ): Promise<string[]> {
    const dto = dashboardRange(request.period);
    const [staff, services] = await Promise.all([
      this.staffReport.read(request.location.id, dto),
      this.servicesReport.read(request.location.id, dto),
    ]);
    const staffChanges: RevenueChange[] = staff.performance.rows.map((row) => ({
      name: staff.names.get(row.staffId) ?? 'Сотрудник',
      difference: moneyDifference(
        row.current.revenue.toNumber(),
        row.previous?.revenue.toNumber() ?? 0,
      ),
    }));
    const before = new Map(
      (services.previous?.services ?? []).map((row) => [row.serviceId, row]),
    );
    const now = new Map(
      services.current.services.map((row) => [row.serviceId, row]),
    );
    const serviceChanges: RevenueChange[] = [
      ...new Set([...now.keys(), ...before.keys()]),
    ].map((id) => ({
      name: now.get(id)?.title ?? before.get(id)?.title ?? 'Услуга',
      difference: moneyDifference(
        now.get(id)?.revenue.toNumber() ?? 0,
        before.get(id)?.revenue.toNumber() ?? 0,
      ),
    }));
    return [
      changesLine(
        'Больше всего изменилась выручка сотрудников',
        staffChanges,
        currency,
      ),
      changesLine(
        'Больше всего изменилась выручка услуг',
        serviceChanges,
        currency,
      ),
    ].filter((line): line is string => !!line);
  }
}

/** Cancelled and no-show bookings of the previous period, from the same snapshot as the current ones. */
function lostCount(data: AnalyticsOverviewData): number {
  const snapshot = data.previous!.revenue.bookingSnapshot;
  return LOST.reduce(
    (sum, status) => sum + (snapshot.byStatus.get(status)?.count ?? 0),
    0,
  );
}
