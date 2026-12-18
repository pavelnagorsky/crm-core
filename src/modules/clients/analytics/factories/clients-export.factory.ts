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
import { AnalyticsClientsDto } from '../dto/analytics-clients.dto.js';

/** The «Клиенты» tab as xlsx: the same blocks as the screen, top to bottom. */
@Injectable()
export class ClientsExportFactory {
  build(dto: AnalyticsClientsDto, range: ResolvedRange): XlsxFile {
    const { tiles } = dto;
    const zone = range.timezone;
    const compare = range.compareWithPrevious;
    const blocks: ReportBlock[] = [
      periodBlock(dto.period, dto.previousPeriod, range),
      kpiBlock(
        'Показатели',
        [
          ['Клиенты', tiles.clients],
          ['Пришли впервые', tiles.newClients],
          ['Пришли снова', tiles.returningClients],
          ...(tiles.returnedPct
            ? ([['Вернулись за 60 дней', tiles.returnedPct]] as const)
            : []),
          ['Между визитами', tiles.avgIntervalDays],
        ],
        range,
      ),
      {
        title: 'Пришли впервые и снова',
        header: [
          'Период',
          'Пришли впервые',
          'Пришли снова',
          ...(compare ? ['Всего в прошлом периоде'] : []),
        ],
        rows: dto.series.map((bucket) => [
          periodLabel(bucket, zone),
          bucket.newClients,
          bucket.returningClients,
          ...(compare ? [bucket.previousTotal] : []),
        ]),
      },
      {
        title: 'Вернулись после первого визита, %',
        header: [
          'Месяц первого визита',
          'Клиентов',
          'За 30 дней',
          'За 60 дней',
          'За 90 дней',
        ],
        rows: dto.cohorts.map((cohort) => [
          dayOf(cohort.month, zone).slice(0, 7),
          cohort.newClients,
          cohort.returned30Pct,
          cohort.returned60Pct,
          cohort.returned90Pct,
        ]),
      },
      {
        title: 'Лучшие клиенты',
        header: [
          'Клиент',
          'Визиты',
          `Сумма, ${dto.currency}`,
          'Сотрудник',
          'Последний визит',
        ],
        rows: dto.topClients.map((client) => [
          client.name || NAMELESS_CLIENT,
          client.visits,
          client.amount,
          client.favouriteStaffName,
          dayOf(client.lastVisitAt, zone),
        ]),
      },
    ];
    return reportSheetFile(
      analyticsExportFilename('analitika-klienty', dto.period, zone),
      ANALYTICS_EXPORT_SHEET,
      blocks,
    );
  }
}
