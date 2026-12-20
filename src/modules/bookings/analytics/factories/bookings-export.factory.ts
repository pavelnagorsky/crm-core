import { Injectable } from '@nestjs/common';
import { ReportBlock } from '../../../../shared/export/interfaces/report-block.interface.js';
import { reportSheetFile } from '../../../../shared/export/report-sheet.js';
import { XlsxFile } from '../../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import {
  ANALYTICS_EXPORT_SHEET,
  analyticsExportFilename,
  dayOf,
  kpiBlock,
  NAMELESS_CLIENT,
  periodBlock,
  periodLabel,
} from '../../../dashboard/rules/analytics-export.js';
import {
  BOOKING_CHANNEL_LABELS,
  LEAD_TIME_LABELS,
} from '../constants/analytics-export.constants.js';
import { AnalyticsBookingsDto } from '../dto/analytics-bookings.dto.js';

/** The «Записи» tab as xlsx: the same blocks as the screen, top to bottom. */
@Injectable()
export class BookingsExportFactory {
  build(dto: AnalyticsBookingsDto, range: ResolvedRange): XlsxFile {
    const { tiles, channels, leadTime, cancellations } = dto;
    const zone = range.timezone;
    const blocks: ReportBlock[] = [
      periodBlock(dto.period, dto.previousPeriod, range),
      kpiBlock(
        'Показатели',
        [
          ['Записи', tiles.total],
          ['Завершены', tiles.completed.kpi],
          ['Отмены', tiles.cancelled.kpi],
          ['Неявки', tiles.noShow.kpi],
          ['Потери', tiles.lostRevenue],
        ],
        range,
      ),
      {
        title: 'Записи по дням',
        header: [
          'Период',
          'Завершены',
          'Впереди',
          'Отмены',
          'Неявки',
          ...(range.compareWithPrevious ? ['Всего в прошлом периоде'] : []),
        ],
        rows: dto.daily.map((day) => [
          periodLabel(day, zone),
          day.completed,
          day.upcoming,
          day.cancelled,
          day.noShow,
          ...(range.compareWithPrevious ? [day.previousTotal] : []),
        ]),
      },
      {
        title: 'Как записываются',
        header: ['Кто записал', 'Записей', 'Доля, %', 'Отмены, %'],
        rows: [
          ...channels.rows.map((row) => [
            BOOKING_CHANNEL_LABELS[row.channel],
            row.count,
            row.sharePct,
            row.cancelPct,
          ]),
          ['Записались сами, %', channels.selfBookedPct],
          ['Онлайн после 20:00 или в выходные, %', channels.onlineOffHoursPct],
        ],
      },
      {
        title: 'За сколько дней записываются',
        header: ['Когда записались', 'Записей', 'Доля, %', 'Отмены, %'],
        rows: [
          ...leadTime.buckets.map((row) => [
            LEAD_TIME_LABELS[row.bucket],
            row.count,
            row.sharePct,
            row.cancelPct,
          ]),
          ['В среднем, дн.', leadTime.avgDays],
        ],
      },
      {
        title: 'Отмены и неявки',
        header: ['Что случилось', 'Записей'],
        rows: [
          ['Отменил клиент', cancellations.byClient],
          ['Отменил сотрудник', cancellations.bySalon],
          ['Отменили меньше чем за сутки', cancellations.lateCount],
          ['Не пришли', cancellations.noShow],
        ],
      },
      {
        title: 'Чаще всего не приходят',
        header: ['Клиент', 'Неявки', 'Отмены', 'Записей', 'Последний визит'],
        rows: dto.noShowClients.map((client) => [
          client.name || NAMELESS_CLIENT,
          client.noShows,
          client.cancellations,
          client.bookings,
          dayOf(client.lastVisitAt, zone, 'Не был'),
        ]),
      },
    ];
    return reportSheetFile(
      analyticsExportFilename('analitika-zapisi', dto.period, zone),
      ANALYTICS_EXPORT_SHEET,
      blocks,
    );
  }
}
