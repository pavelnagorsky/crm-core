import { Injectable } from '@nestjs/common';
import { ExportService } from '../../../shared/export/export.service.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { XlsxFile } from '../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { LocationService } from '../../location/services/location.service.js';
import { ResourceInsight } from '../interfaces/resource-insight.interface.js';
import { ResourceInsightsService } from './resource-insights.service.js';

type ResourceRow = {
  name: string;
  load: number;
  bookedMinutes: number;
  openMinutes: number;
  revenue: string;
  visits: number;
};

/** The resources of the period as one sheet «Ресурсы». */
@Injectable()
export class ResourceInsightsExportService {
  constructor(
    private readonly insights: ResourceInsightsService,
    private readonly locations: LocationService,
    private readonly exports: ExportService,
  ) {}

  async stream(locationId: string, from: string, to: string): Promise<XlsxFile> {
    const [items, { timezone, currency }] = await Promise.all([
      this.insights.get(locationId, from, to),
      this.locations.getLocale(locationId),
    ]);
    return this.exports.table<ResourceInsight, ResourceRow>({
      basename: `analitika-resursov-${from}-${to}`,
      sheet: 'Ресурсы',
      timezone,
      columns: [
        { header: 'Ресурс', key: 'name' },
        { header: 'Загрузка, %', key: 'load' },
        { header: 'Занято, мин', key: 'bookedMinutes' },
        { header: 'Открыто, мин', key: 'openMinutes' },
        { header: `Выручка, ${currency}`, key: 'revenue' },
        { header: 'Визиты', key: 'visits' },
      ],
      // The list is small and read at once: the next page is empty.
      page: (after) => Promise.resolve(after ? [] : items),
      mapRows: (page) =>
        page.map((item) => ({
          name: item.name,
          load: item.load,
          bookedMinutes: item.bookedMinutes,
          openMinutes: item.openMinutes,
          revenue: MoneyUtils.format(item.revenue),
          visits: item.visits,
        })),
    });
  }
}
