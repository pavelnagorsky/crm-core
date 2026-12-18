import { Injectable } from '@nestjs/common';
import {
  ReportBlock,
  ReportCell,
} from '../../../shared/export/interfaces/report-block.interface.js';
import { reportSheetFile } from '../../../shared/export/report-sheet.js';
import { XlsxFile } from '../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { ResolvedRange } from '../../dashboard/interfaces/resolved-range.interface.js';
import {
  ANALYTICS_EXPORT_SHEET,
  analyticsExportFilename,
  kpiBlock,
  NAMELESS_CLIENT,
  periodBlock,
  periodLabel,
} from '../../dashboard/rules/analytics-export.js';
import { AnalyticsStaffDto } from '../dto/analytics-staff.dto.js';

/** The «Сотрудники» tab as xlsx: the same blocks as the screen, top to bottom. */
@Injectable()
export class StaffExportFactory {
  build(dto: AnalyticsStaffDto, range: ResolvedRange): XlsxFile {
    const { tiles } = dto;
    const indicators = kpiBlock(
      'Показатели',
      [
        ['Загрузка', tiles.avgOccupancyPct],
        ['Пришли снова', tiles.repeatPct],
        ['Пришли впервые', tiles.newClients],
        ['Отмены и неявки', tiles.cancelNoShowPct],
      ],
      range,
    );
    const blocks: ReportBlock[] = [
      periodBlock(dto.period, dto.previousPeriod, range),
      {
        ...indicators,
        rows: [...indicators.rows, ['Рейтинг', tiles.avgRating]],
      },
      this.staff(dto, range),
      this.weeklyLoad(dto, range),
      this.revenueMix(dto),
    ];
    return reportSheetFile(
      analyticsExportFilename('analitika-mastera', dto.period, range.timezone),
      ANALYTICS_EXPORT_SHEET,
      blocks,
    );
  }

  /** The table of masters, the revenue without a master and the total. */
  private staff(dto: AnalyticsStaffDto, range: ResolvedRange): ReportBlock {
    const compare = range.compareWithPrevious;
    const { totals } = dto;
    const empty = (count: number): ReportCell[] =>
      Array<ReportCell>(count).fill(null);
    return {
      title: 'Сотрудники',
      header: [
        'Сотрудник',
        `Выручка, ${dto.currency}`,
        ...(compare ? ['Изменение выручки, %'] : []),
        'Визиты',
        `Средний чек, ${dto.currency}`,
        'Загрузка, %',
        'Пришли впервые',
        'Пришли снова, %',
        'Отмены и неявки',
        'Отмены и неявки, %',
        'Рейтинг',
      ],
      rows:
        dto.rows.length > 0
          ? [
              ...dto.rows.map((row) => [
                row.name || NAMELESS_CLIENT,
                row.revenue,
                ...(compare ? [row.revenueDeltaPct] : []),
                row.visits,
                row.avgCheck,
                row.occupancyPct,
                row.newClients,
                row.repeatPct,
                row.cancelNoShowCount,
                row.cancelNoShowPct,
                row.rating,
              ]),
              ['Без сотрудника', totals.withoutStaffRevenue],
              [
                'Итого',
                totals.revenue,
                ...(compare ? [totals.revenueDeltaPct] : []),
                ...empty(2),
                totals.occupancyPct,
                ...empty(3),
                totals.cancelNoShowPct,
              ],
            ]
          : [],
    };
  }

  /** Occupancy of each master by week, and the salon average. */
  private weeklyLoad(
    dto: AnalyticsStaffDto,
    range: ResolvedRange,
  ): ReportBlock {
    const { weeks, staff, salonAvg } = dto.weeklyLoad;
    return {
      title: 'Загрузка по неделям, %',
      header: [
        'Сотрудник',
        ...weeks.map((week) => periodLabel(week, range.timezone)),
      ],
      rows:
        weeks.length > 0
          ? [
              ...staff.map((member) => [
                member.name || NAMELESS_CLIENT,
                ...member.values,
              ]),
              ['Салон', ...salonAvg],
            ]
          : [],
    };
  }

  /** What each master's revenue is made of. */
  private revenueMix(dto: AnalyticsStaffDto): ReportBlock {
    return {
      title: 'Что приносит выручку',
      header: ['Сотрудник', 'Что продали', `Сумма, ${dto.currency}`, 'Доля, %'],
      rows: dto.revenueMix.flatMap((member) => {
        const name = member.name || NAMELESS_CLIENT;
        return [
          ...member.topServices.map((service) => [
            name,
            service.title,
            service.amount,
            service.sharePct,
          ]),
          [name, 'Товары', member.productsAmount, null],
          [name, 'Пришли впервые, %', null, member.newClientsPct],
        ];
      }),
    };
  }
}
