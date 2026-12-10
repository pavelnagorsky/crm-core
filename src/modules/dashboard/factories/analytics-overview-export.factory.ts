import { Injectable } from '@nestjs/common';
import { ReportBlock } from '../../../shared/export/interfaces/report-block.interface.js';
import { reportSheetFile } from '../../../shared/export/report-sheet.js';
import { XlsxFile } from '../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import {
  REVENUE_KIND_LABELS,
  WEEKDAY_LABELS,
} from '../constants/analytics-export.constants.js';
import { AnalyticsOverviewDto } from '../dto/analytics-overview.dto.js';
import { ResolvedRange } from '../interfaces/resolved-range.interface.js';
import {
  ANALYTICS_EXPORT_SHEET,
  analyticsExportFilename,
  kpiBlock,
  periodBlock,
} from '../rules/analytics-export.js';

/** The «Обзор» tab as xlsx: the same blocks as the screen, top to bottom. */
@Injectable()
export class AnalyticsOverviewExportFactory {
  build(dto: AnalyticsOverviewDto, range: ResolvedRange): XlsxFile {
    const { kpis, bookings } = dto;
    const blocks: ReportBlock[] = [
      periodBlock(dto.period, dto.previousPeriod, range),
      kpiBlock(
        'Показатели',
        [
          ['Выручка', kpis.revenue],
          ['Визиты', kpis.visits],
          ['Средний чек', kpis.avgCheck],
          ['Загрузка', kpis.occupancyPct],
          ['Повторные визиты', kpis.repeatVisitsPct],
        ],
        range,
      ),
      {
        title: 'Записи за период',
        header: ['Статус', 'Записей'],
        rows: [
          ['Всего', bookings.total],
          ['Завершена', bookings.completed],
          ['Впереди', bookings.upcoming],
          ['Отменена', bookings.cancelled],
          ['Неявка', bookings.noShow],
          [`Потери от отмен и неявок, ${dto.currency}`, bookings.lostRevenue],
        ],
      },
      {
        title: 'Выручка по видам',
        header: ['Вид', `Выручка, ${dto.currency}`, 'Доля, %'],
        rows: dto.revenueByKind.map((row) => [
          REVENUE_KIND_LABELS[row.kind],
          row.amount,
          row.sharePct,
        ]),
      },
      this.heatmap(dto),
    ];
    return reportSheetFile(
      analyticsExportFilename('analitika-obzor', dto.period, range.timezone),
      ANALYTICS_EXPORT_SHEET,
      blocks,
    );
  }

  /** Weekdays by hours, occupancy in percent; a day off says so. */
  private heatmap(dto: AnalyticsOverviewDto): ReportBlock {
    const { hours, rows } = dto.occupancyHeatmap;
    return {
      title: 'Загрузка по дням и часам, %',
      header: [
        'День',
        ...hours.map((hour) => `${String(hour).padStart(2, '0')}:00`),
      ],
      rows: rows.map((row) => [
        WEEKDAY_LABELS[row.weekday - 1],
        ...(row.closed
          ? ['Выходной']
          : hours.map(
              (hour) =>
                row.cells.find((cell) => cell.hour === hour)?.pct ?? null,
            )),
      ]),
    };
  }
}
