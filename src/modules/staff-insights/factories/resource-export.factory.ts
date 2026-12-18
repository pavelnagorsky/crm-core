import { Injectable } from '@nestjs/common';
import { ReportBlock } from '../../../shared/export/interfaces/report-block.interface.js';
import { reportSheetFile } from '../../../shared/export/report-sheet.js';
import { XlsxFile } from '../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import {
  ANALYTICS_EXPORT_SHEET,
  analyticsExportFilename,
  periodBlock,
} from '../../dashboard/rules/analytics-export.js';
import { ResourceInsightsReport } from '../interfaces/resource-insights-report.interface.js';

/** The resources report as xlsx: the period, then the rows of the screen. */
@Injectable()
export class ResourceExportFactory {
  build(report: ResourceInsightsReport): XlsxFile {
    const { timezone } = report;
    return reportSheetFile(
      analyticsExportFilename('analitika-resursov', report.period, timezone),
      ANALYTICS_EXPORT_SHEET,
      [
        periodBlock(report.period, null, {
          timezone,
          compareWithPrevious: false,
        }),
        this.resources(report),
      ],
    );
  }

  private resources(report: ResourceInsightsReport): ReportBlock {
    return {
      title: 'Ресурсы',
      header: [
        'Ресурс',
        'Загрузка, %',
        'Занято, мин',
        'Открыто, мин',
        `Выручка, ${report.currency}`,
        'Визиты',
      ],
      rows: report.items.map((item) => [
        item.name,
        item.load,
        item.bookedMinutes,
        item.openMinutes,
        item.revenue.toNumber(),
        item.visits,
      ]),
    };
  }
}
