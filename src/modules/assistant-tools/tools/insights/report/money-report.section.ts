import { Injectable } from '@nestjs/common';
import { Location, Prisma } from '@prisma/client';
import { TimeUtils } from '../../../../../shared/time/time.utils.js';
import { FinanceSummaryRequestDto } from '../../../../dashboard/dto/finance-summary-request.dto.js';
import { SeriesGranularity } from '../../../../dashboard/enums/series-granularity.enum.js';
import { AnalyticsRevenueService } from '../../../../dashboard/services/analytics-revenue.service.js';
import { FinanceSummaryService } from '../../../../dashboard/services/finance-summary.service.js';
import { PaymentTrackingMode } from '../../../../location/enums/payment-tracking-mode.enum.js';
import { LocationService } from '../../../../location/services/location.service.js';
import {
  calendarDayText,
  periodText,
} from '../../../../../shared/time/date-text.js';
import { moneyText } from '../../../format/money-text.js';
import { CabinetLinks } from '../../../services/cabinet-links.service.js';
import { ReportSection } from '../enums/report-section.enum.js';
import { ReportRequest } from '../interfaces/report-request.interface.js';
import { ReportSectionReader } from '../interfaces/report-section-reader.interface.js';
import { unfinishedText } from '../report-range.js';
import { countWord } from '../report-text.js';
import { validateDto } from '../../../../../shared/validation/validate-dto.js';

/**
 * «Деньги по способам оплаты»: cash and card of «Касса» against the analytics revenue. Payment marks are optional, so
 * the rest of the revenue is «Способ не указан», never a debt. With tracking off only the revenue; a period that
 * started before tracking counts the methods from its first day and names it.
 */
@Injectable()
export class MoneyReportSection implements ReportSectionReader {
  readonly section = ReportSection.MONEY;

  constructor(
    private readonly locations: LocationService,
    private readonly revenue: AnalyticsRevenueService,
    private readonly finance: FinanceSummaryService,
    private readonly links: CabinetLinks,
  ) {}

  async read(request: ReportRequest): Promise<string[]> {
    const { location, period, ctx } = request;
    const tz = location.timezone;
    const [tracking, total] = await Promise.all([
      this.locations.getPaymentTracking(location.id),
      this.revenueOf(location, period.from, period.toExclusive),
    ]);
    const money = (value: Prisma.Decimal) =>
      moneyText(value, location.currency);
    const head = [
      `${location.name}, ${periodText(period.from, period.toExclusive, tz, ctx.now)}.`,
      unfinishedText(request),
      `Выручка: ${money(total)}. Услуги, товары, сертификаты и абонементы.`,
    ];
    const link = this.links.check(this.links.calendar(location.id));
    if (tracking.mode === PaymentTrackingMode.DISABLED)
      return lines([
        ...head,
        'Оплата по способам не отмечается: отметки оплаты выключены в настройках филиала.',
        link,
      ]);

    const since = TimeUtils.zonedDateStr(tracking.since, tz);
    const from = since > period.from ? since : period.from;
    const sinceText = calendarDayText(since, tz, ctx.now);
    if (from >= period.toExclusive)
      return lines([
        ...head,
        `Отметки оплаты ведутся с ${sinceText}: в этом периоде их ещё не было.`,
        link,
      ]);

    const to = TimeUtils.addDaysStr(period.toExclusive, -1);
    const [summary, tracked] = await Promise.all([
      this.finance.summary(
        location.id,
        validateDto(FinanceSummaryRequestDto, { from, to }),
      ),
      from === period.from
        ? Promise.resolve(total)
        : this.revenueOf(location, from, period.toExclusive),
    ]);
    const { cash, card, refundCash, refundCard } = summary.money;
    const unspecified = tracked.minus(summary.money.total);
    const refunds = [
      refundCash.greaterThan(0) && `наличными ${money(refundCash)}`,
      refundCard.greaterThan(0) && `картой ${money(refundCard)}`,
    ].filter(Boolean);
    const { notSpecified } = summary;
    return lines([
      ...head,
      from > period.from &&
        `Отметки оплаты ведутся с ${sinceText}: способы считаем с этого дня. Выручка с ${sinceText} - ${money(tracked)}.`,
      `Наличные: ${money(cash)}.`,
      `Карта: ${money(card)}.`,
      'Наличные и карта - поступления по дню оплаты.',
      refunds.length > 0 && `Возвраты уже вычтены: ${refunds.join(', ')}.`,
      unspecified.greaterThan(0)
        ? `Способ не указан: ${money(unspecified)}. Выручка минус отмеченные оплаты: отмечать способ необязательно.`
        : 'Способ не указан: нет, вся выручка отмечена.',
      notSpecified.count > 0 &&
        `Оплата не отмечена у ${countWord(notSpecified.count, 'визита или продажи', 'визитов или продаж', 'визитов или продаж')} на ${money(notSpecified.amount)}.`,
      link,
    ]);
  }

  /** The analytics revenue of whole location days, as the overview counts it. */
  private async revenueOf(
    location: Location,
    from: string,
    toExclusive: string,
  ): Promise<Prisma.Decimal> {
    const result = await this.revenue.forRange({
      locationId: location.id,
      from: TimeUtils.zonedDateStart(from, location.timezone),
      to: TimeUtils.zonedDateStart(toExclusive, location.timezone),
      granularity: SeriesGranularity.DAY,
      timezone: location.timezone,
    });
    return result.total;
  }
}

function lines(items: (string | null | false | undefined)[]): string[] {
  return items.filter((line): line is string => !!line);
}
