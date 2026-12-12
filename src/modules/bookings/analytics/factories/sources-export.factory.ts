import { Injectable } from '@nestjs/common';
import { ReportBlock } from '../../../../shared/export/interfaces/report-block.interface.js';
import { reportSheetFile } from '../../../../shared/export/report-sheet.js';
import { labelOf } from '../../../../shared/i18n/label-of.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { XlsxFile } from '../../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import {
  ANALYTICS_EXPORT_SHEET,
  analyticsExportFilename,
  kpiBlock,
  periodBlock,
} from '../../../dashboard/rules/analytics-export.js';
import { FUNNEL_STEP_LABELS } from '../constants/analytics-export.constants.js';
import { AnalyticsSourceRowDto } from '../dto/analytics-source-row.dto.js';
import { AnalyticsSourcesDto } from '../dto/analytics-sources.dto.js';

/** The «Источники» tab as xlsx: the same blocks as the screen, top to bottom. */
@Injectable()
export class SourcesExportFactory {
  constructor(private readonly locale: LocaleService) {}

  build(dto: AnalyticsSourcesDto, range: ResolvedRange): XlsxFile {
    const { tiles } = dto;
    const compare = range.compareWithPrevious;
    const sourceLabels = this.locale.get().trafficSource;
    const sourceRow = (label: string, row: AnalyticsSourceRowDto) => [
      label,
      row.views,
      row.bookings,
      row.conversionPct,
      row.came,
      row.newClients,
      row.revenue,
    ];
    const blocks: ReportBlock[] = [
      periodBlock(dto.period, dto.previousPeriod, range),
      kpiBlock(
        'Показатели',
        [
          ['Просмотры', tiles.views],
          ['Онлайн-записи', tiles.onlineBookings.kpi],
          ['Пришли', tiles.came.kpi],
          ['Записались впервые', tiles.newClients.kpi],
          ['Выручка онлайн', tiles.onlineRevenue.kpi],
        ],
        range,
      ),
      {
        title: 'Путь к записи',
        header: [
          'Шаг',
          'Человек',
          'От открывших страницу, %',
          ...(compare ? ['Прошлый период'] : []),
        ],
        rows: dto.funnel.map((step) => [
          FUNNEL_STEP_LABELS[step.step],
          step.count,
          step.pctOfFirst,
          ...(compare ? [step.previous] : []),
        ]),
      },
      {
        title: 'Источники',
        header: [
          'Источник',
          'Просмотры',
          'Записи',
          'Из просмотров в запись, %',
          'Пришли',
          'Записались впервые',
          `Выручка, ${dto.currency}`,
        ],
        rows:
          dto.sources.length > 0
            ? [
                ...dto.sources.map((row) =>
                  sourceRow(labelOf(sourceLabels, row.source ?? 'NONE'), row),
                ),
                sourceRow('Итого', dto.totals),
              ]
            : [],
      },
      {
        title: 'Ссылка с меткой',
        header: [],
        rows: [['Записей без метки', dto.untaggedBookings]],
      },
    ];
    return reportSheetFile(
      analyticsExportFilename(
        'analitika-istochniki',
        dto.period,
        range.timezone,
      ),
      ANALYTICS_EXPORT_SHEET,
      blocks,
    );
  }
}
