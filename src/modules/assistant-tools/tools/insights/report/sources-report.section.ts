import { Injectable } from '@nestjs/common';
import { SourcesReportFactory } from '../../../../bookings/analytics/factories/sources-report.factory.js';
import { SourcesReportService } from '../../../../bookings/analytics/services/sources-report.service.js';
import { LocaleService } from '../../../../../shared/i18n/locale.service.js';
import { moneyText } from '../../../format/money-text.js';
import { CabinetLinks } from '../../../services/cabinet-links.service.js';
import { ReportSection } from '../enums/report-section.enum.js';
import { ReportRequest } from '../interfaces/report-request.interface.js';
import { ReportSectionReader } from '../interfaces/report-section-reader.interface.js';
import { dashboardRange, rangeLines } from '../report-range.js';
import {
  countLine,
  countText,
  countWord,
  defined,
  moneyLine,
  percentText,
} from '../report-text.js';

/** «Источники» of the analytics screen: views, online bookings and visits, one line per traffic source. */
@Injectable()
export class SourcesReportSection implements ReportSectionReader {
  readonly section = ReportSection.SOURCES;

  constructor(
    private readonly report: SourcesReportService,
    private readonly factory: SourcesReportFactory,
    private readonly locale: LocaleService,
    private readonly links: CabinetLinks,
  ) {}

  async read(request: ReportRequest): Promise<string[]> {
    const { location } = request;
    const data = await this.report.read(
      location.id,
      dashboardRange(request.period),
    );
    const { tiles, sources, untaggedBookings, currency } =
      this.factory.build(data);
    const labels = this.locale.get().trafficSource;
    const money = (value: number) => moneyText(value.toFixed(2), currency);
    return [
      ...rangeLines(data.range, request),
      defined(
        countLine('Просмотры', tiles.views.value, tiles.views.previous),
        'Открытия страниц записи и виджета',
      ),
      defined(
        countLine(
          'Онлайн-записи',
          tiles.onlineBookings.kpi.value,
          tiles.onlineBookings.kpi.previous,
        ),
        'Записи через страницу, виджет и бота в Telegram',
      ),
      defined(
        countLine('Пришли', tiles.came.kpi.value, tiles.came.kpi.previous),
        'Онлайн-записи с завершённым визитом',
      ),
      defined(
        countLine(
          'Записались впервые',
          tiles.newClients.kpi.value,
          tiles.newClients.kpi.previous,
        ),
        'Онлайн-записи тех, кто записался к вам в первый раз',
      ),
      defined(
        moneyLine(
          'Выручка онлайн',
          tiles.onlineRevenue.kpi.value,
          tiles.onlineRevenue.kpi.previous,
          currency,
        ),
        'Завершённые онлайн-записи',
      ),
      sources.length === 0 && 'Записей с источником в этом периоде нет.',
      ...sources.map((row) => {
        const name = row.source
          ? (labels[row.source] ?? row.source)
          : 'Без источника';
        const facts = [
          row.views !== null && `просмотров ${countText(row.views)}`,
          `записей ${countText(row.bookings)}`,
          row.conversionPct !== null &&
            `из просмотров в запись ${percentText(row.conversionPct)}`,
          `пришли ${countText(row.came)}`,
          `выручка ${money(row.revenue)}`,
          `новых клиентов ${countText(row.newClients)}`,
        ].filter(Boolean);
        return `${name}: ${facts.join(', ')}.`;
      }),
      untaggedBookings > 0 &&
        `Без метки источника: ${countWord(untaggedBookings, 'запись', 'записи', 'записей')} - прямой заход или источник не указан.`,
      this.links.check(this.links.analytics(location.id, 'sources')),
    ].filter((line): line is string => !!line);
  }
}
