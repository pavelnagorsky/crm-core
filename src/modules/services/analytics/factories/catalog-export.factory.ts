import { Injectable } from '@nestjs/common';
import { ReportBlock } from '../../../../shared/export/interfaces/report-block.interface.js';
import { reportSheetFile } from '../../../../shared/export/report-sheet.js';
import { XlsxFile } from '../../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import {
  ANALYTICS_EXPORT_SHEET,
  analyticsExportFilename,
  kpiBlock,
  periodBlock,
} from '../../../dashboard/rules/analytics-export.js';
import { AnalyticsProductsDto } from '../../../products/analytics/dto/analytics-products.dto.js';
import { AnalyticsServicesDto } from '../dto/analytics-services.dto.js';

const NO_CATEGORY = 'Без категории';

/** The «Услуги и товары» tab as xlsx: the services report, then the products. */
@Injectable()
export class CatalogExportFactory {
  build(
    services: AnalyticsServicesDto,
    products: AnalyticsProductsDto,
    range: ResolvedRange,
  ): XlsxFile {
    const { tiles, currency } = services;
    const compare = range.compareWithPrevious;
    const blocks: ReportBlock[] = [
      periodBlock(services.period, services.previousPeriod, range),
      kpiBlock(
        'Показатели',
        [
          ['Выручка услуг', tiles.servicesRevenue],
          ['Оказано услуг', tiles.servicesCount],
          ['Средняя цена', tiles.avgPrice],
          ['Продано товаров', tiles.productsQty],
          ['Выручка товаров', tiles.productsRevenue],
          ['Доля товаров', tiles.productsSharePct],
        ],
        range,
      ),
      {
        title: 'По категориям',
        header: [
          'Категория',
          `Выручка, ${currency}`,
          'Доля, %',
          ...(compare ? ['Изменение, %'] : []),
        ],
        rows: services.categories.map((category) => [
          category.name ?? NO_CATEGORY,
          category.revenue,
          category.sharePct,
          ...(compare ? [category.deltaPct] : []),
        ]),
      },
      this.services(services, compare),
      {
        title: `Без записей за ${services.idle.days} дн.`,
        header: ['Услуга'],
        rows: services.idle.services.map((service) => [service.title]),
      },
      this.products(products),
    ];
    return reportSheetFile(
      analyticsExportFilename(
        'analitika-uslugi-i-tovary',
        services.period,
        range.timezone,
      ),
      ANALYTICS_EXPORT_SHEET,
      blocks,
    );
  }

  private services(dto: AnalyticsServicesDto, compare: boolean): ReportBlock {
    const count = dto.services.reduce((sum, row) => sum + row.count, 0);
    const revenue = dto.services.reduce((sum, row) => sum + row.revenue, 0);
    return {
      title: 'Услуги',
      header: [
        'Услуга',
        'Категория',
        'Визиты',
        `Выручка, ${dto.currency}`,
        ...(compare ? ['Изменение выручки, %'] : []),
        `Средняя цена, ${dto.currency}`,
        'Со скидкой, %',
      ],
      rows:
        dto.services.length > 0
          ? [
              ...dto.services.map((row) => [
                row.title,
                row.categoryName ?? NO_CATEGORY,
                row.count,
                row.revenue,
                ...(compare ? [row.deltaPct] : []),
                row.avgPrice,
                row.discountedPct,
              ]),
              ['Итого', null, count, +revenue.toFixed(2)],
            ]
          : [],
    };
  }

  private products(dto: AnalyticsProductsDto): ReportBlock {
    return {
      title: 'Товары',
      header: [
        'Товар',
        'Продано',
        `Выручка, ${dto.currency}`,
        `Прибыль, ${dto.currency}`,
        'Остаток',
        'Мало на складе',
      ],
      rows:
        dto.rows.length > 0
          ? [
              ...dto.rows.map((row) => [
                row.name,
                row.qty,
                row.revenue,
                row.profit,
                row.stock,
                row.lowStock ? 'Да' : null,
              ]),
              ['Итого', dto.totals.qty, dto.totals.revenue, dto.totals.profit],
            ]
          : [],
    };
  }
}
