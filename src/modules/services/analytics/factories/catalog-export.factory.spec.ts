import { describe, expect, it } from 'vitest';
import { readExportTable } from '../../../../shared/export/testing/read-export-table.js';
import { MetricUnit } from '../../../dashboard/enums/metric-unit.enum.js';
import {
  EXPORT_PERIOD,
  EXPORT_PREVIOUS_PERIOD,
  exportKpi,
  exportRange,
} from '../../../dashboard/testing/analytics-export.fixtures.js';
import { AnalyticsProductsDto } from '../../../products/analytics/dto/analytics-products.dto.js';
import { AnalyticsServicesDto } from '../dto/analytics-services.dto.js';
import { CatalogExportFactory } from './catalog-export.factory.js';

function services(): AnalyticsServicesDto {
  return {
    period: EXPORT_PERIOD,
    previousPeriod: EXPORT_PREVIOUS_PERIOD,
    currency: 'BYN',
    tiles: {
      servicesRevenue: exportKpi(1000, MetricUnit.CURRENCY, 800, 25),
      servicesCount: exportKpi(30),
      avgPrice: exportKpi(33.33, MetricUnit.CURRENCY),
      productsQty: exportKpi(5),
      productsRevenue: exportKpi(100, MetricUnit.CURRENCY),
      productsSharePct: exportKpi(9.1, MetricUnit.PERCENT),
    },
    categories: [
      {
        categoryId: null,
        name: null,
        revenue: 1000,
        sharePct: 100,
        deltaPct: 25,
      },
    ],
    services: [
      {
        serviceId: 's1',
        title: 'Стрижка',
        categoryName: 'Волосы',
        count: 20,
        revenue: 600.1,
        avgPrice: 30,
        deltaPct: 10,
        discountedPct: 5,
      },
      {
        serviceId: 's2',
        title: 'Укладка',
        categoryName: null,
        count: 10,
        revenue: 399.9,
        avgPrice: 40,
        deltaPct: null,
        discountedPct: 0,
      },
    ],
    idle: { days: 60, services: [{ serviceId: 's3', title: 'Окрашивание' }] },
  };
}

function products(): AnalyticsProductsDto {
  return {
    period: EXPORT_PERIOD,
    currency: 'BYN',
    rows: [
      {
        productId: 'p1',
        name: 'Шампунь',
        qty: 5,
        revenue: 100,
        profit: null,
        stock: 2,
        lowStock: true,
      },
    ],
    totals: { qty: 5, revenue: 100, profit: null },
  };
}

const lines = (rows: string[][]) =>
  rows.map((row) => row.join('|').replace(/\|+$/, ''));

describe('CatalogExportFactory', () => {
  it('writes the services and then the products', async () => {
    const file = new CatalogExportFactory().build(
      services(),
      products(),
      exportRange(),
    );
    expect(file.filename).toBe(
      'analitika-uslugi-i-tovary-2026-11-01-2026-11-30.xlsx',
    );
    const text = lines(await readExportTable(file));
    expect(text).toContain('Выручка услуг, BYN|1000|800|25');
    expect(text).toContain('Без категории|1000|100|25');
    expect(text).toContain('Стрижка|Волосы|20|600.1|10|30|5');
    expect(text).toContain('Укладка|Без категории|10|399.9||40|0');
    expect(text).toContain('Итого||30|1000');
    expect(text).toContain('Без записей за 60 дн.');
    expect(text).toContain('Окрашивание');
    expect(text).toContain('Шампунь|5|100||2|Да');
    expect(text).toContain('Итого|5|100');
  });
});
