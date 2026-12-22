import { Injectable } from '@nestjs/common';
import {
  BOOKING_CHANNEL_LABELS,
  LEAD_TIME_LABELS,
} from '../../../../bookings/analytics/constants/analytics-export.constants.js';
import { AnalyticsBookingTileDto } from '../../../../bookings/analytics/dto/analytics-booking-tile.dto.js';
import { BookingsReportFactory } from '../../../../bookings/analytics/factories/bookings-report.factory.js';
import { BookingsReportService } from '../../../../bookings/analytics/services/bookings-report.service.js';
import { idTail } from '../../../format/id-tail.js';
import { CabinetLinks } from '../../../services/cabinet-links.service.js';
import { ReportSection } from '../enums/report-section.enum.js';
import { ReportRequest } from '../interfaces/report-request.interface.js';
import { ReportSectionReader } from '../interfaces/report-section-reader.interface.js';
import { dashboardRange, rangeLines } from '../report-range.js';
import {
  countLine,
  countText,
  countWord,
  daysText,
  defined,
  moneyLine,
  percentText,
} from '../report-text.js';

/** «Записи» of the analytics screen: statuses, money lost, who books and how far ahead, who misses visits. */
@Injectable()
export class BookingsReportSection implements ReportSectionReader {
  readonly section = ReportSection.BOOKINGS;

  constructor(
    private readonly report: BookingsReportService,
    private readonly factory: BookingsReportFactory,
    private readonly links: CabinetLinks,
  ) {}

  async read(request: ReportRequest): Promise<string[]> {
    const { location } = request;
    const data = await this.report.read(
      location.id,
      dashboardRange(request.period),
    );
    const report = this.factory.build(data);
    const { tiles, channels, leadTime, cancellations, currency } = report;
    const tile = (label: string, value: AnalyticsBookingTileDto) =>
      `${label}: ${countText(value.kpi.value)}, ${percentText(value.sharePct)} записей${value.kpi.previous === null ? '' : `, было ${countText(value.kpi.previous)}`}.`;
    const channelLine = channels.rows
      .filter((row) => row.count > 0)
      .map(
        (row) =>
          `${BOOKING_CHANNEL_LABELS[row.channel]} - ${countText(row.count)} (${percentText(row.sharePct)})`,
      );
    const leadLine = leadTime.buckets
      .filter((row) => row.count > 0)
      .map(
        (row) =>
          `${LEAD_TIME_LABELS[row.bucket].toLowerCase()} - ${percentText(row.sharePct)}`,
      );
    return [
      ...rangeLines(data.range, request),
      defined(
        countLine('Записи', tiles.total.value, tiles.total.previous),
        'Все записи на выбранные дни',
      ),
      defined(
        tile('Завершены', tiles.completed),
        'Клиент пришёл и визит закрыт',
      ),
      defined(tile('Отмены', tiles.cancelled), 'Отменённые записи'),
      defined(tile('Неявки', tiles.noShow), 'Клиент не пришёл'),
      defined(
        moneyLine(
          'Потери',
          tiles.lostRevenue.value,
          tiles.lostRevenue.previous,
          currency,
        ),
        'Цена отменённых записей и неявок',
      ),
      `Кто отменял: клиент - ${countText(cancellations.byClient)}, салон - ${countText(cancellations.bySalon)}. Позже чем за сутки до визита - ${countText(cancellations.lateCount)}.`,
      channelLine.length > 0 &&
        `Как записываются: ${channelLine.join(', ')}. Сами через страницу и виджет - ${percentText(channels.selfBookedPct)}.`,
      leadLine.length > 0 &&
        `За сколько дней записываются: в среднем за ${daysText(leadTime.avgDays)}; ${leadLine.join(', ')}.`,
      ...report.noShowClients.map(
        (client) =>
          `Не пришёл: ${client.name} - ${countWord(client.noShows, 'неявка', 'неявки', 'неявок')} из ${countWord(client.bookings, 'записи', 'записей', 'записей')} ${idTail({ client_id: client.clientId })}`,
      ),
      this.links.check(this.links.analytics(location.id, 'bookings')),
    ].filter((line): line is string => !!line);
  }
}
