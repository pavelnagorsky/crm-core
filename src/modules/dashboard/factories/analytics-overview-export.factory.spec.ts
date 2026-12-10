import { describe, expect, it } from 'vitest';
import { readExportTable } from '../../../shared/export/testing/read-export-table.js';
import { AnalyticsOverviewDto } from '../dto/analytics-overview.dto.js';
import { MetricUnit } from '../enums/metric-unit.enum.js';
import { RevenueSaleType } from '../enums/revenue-sale-type.enum.js';
import { SeriesGranularity } from '../enums/series-granularity.enum.js';
import {
  EXPORT_PERIOD,
  EXPORT_PREVIOUS_PERIOD,
  exportKpi,
  exportRange,
} from '../testing/analytics-export.fixtures.js';
import { AnalyticsOverviewExportFactory } from './analytics-overview-export.factory.js';

function overview(): AnalyticsOverviewDto {
  return {
    period: EXPORT_PERIOD,
    previousPeriod: EXPORT_PREVIOUS_PERIOD,
    currency: 'BYN',
    granularity: SeriesGranularity.WEEK,
    kpis: {
      revenue: exportKpi(1250.5, MetricUnit.CURRENCY, 1000, 25.1),
      visits: exportKpi(40, MetricUnit.COUNT, 32, 25),
      avgCheck: exportKpi(31.26, MetricUnit.CURRENCY, 31.25, 0),
      occupancyPct: exportKpi(62.5, MetricUnit.PERCENT, 50, 25),
      repeatVisitsPct: exportKpi(45, MetricUnit.PERCENT, null, null),
    },
    bookings: {
      total: 50,
      completed: 40,
      upcoming: 4,
      cancelled: 4,
      noShow: 2,
      lostRevenue: 180,
    },
    revenueByKind: [
      { kind: RevenueSaleType.SERVICE, amount: 1100.5, sharePct: 88 },
      { kind: RevenueSaleType.PRODUCT, amount: 150, sharePct: 12 },
    ],
    occupancyHeatmap: {
      hours: [9, 10],
      rows: [
        {
          weekday: 1,
          closed: false,
          cells: [
            { hour: 9, pct: 50 },
            { hour: 10, pct: null },
          ],
        },
        { weekday: 7, closed: true, cells: [] },
      ],
    },
  };
}

describe('AnalyticsOverviewExportFactory', () => {
  const factory = new AnalyticsOverviewExportFactory();

  it('writes the blocks of the screen with the previous period', async () => {
    const file = factory.build(overview(), exportRange());
    expect(file.filename).toBe('analitika-obzor-2026-11-01-2026-11-30.xlsx');
    const rows = await readExportTable(file);
    const text = rows.map((row) => row.join('|').replace(/\|+$/, ''));
    expect(text.slice(0, 11)).toEqual([
      'Отчёт за период',
      'Период|2026-11-01 - 2026-11-30',
      'Сравнение с|2026-10-01 - 2026-10-31',
      '',
      'Показатели',
      'Показатель|Значение|Прошлый период|Изменение, %',
      'Выручка, BYN|1250.5|1000|25.1',
      'Визиты|40|32|25',
      'Средний чек, BYN|31.26|31.25|0',
      'Загрузка, %|62.5|50|25',
      'Повторные визиты, %|45',
    ]);
    expect(text).toContain('Потери от отмен и неявок, BYN|180');
    expect(text).toContain('Услуги|1100.5|88');
    expect(text).toContain('День|09:00|10:00');
    expect(text).toContain('Пн|50');
    expect(text).toContain('Вс|Выходной');
  });

  it('leaves the comparison out when it is off', async () => {
    const rows = await readExportTable(
      factory.build(overview(), exportRange(false)),
    );
    const text = rows.map((row) => row.join('|').replace(/\|+$/, ''));
    expect(text).not.toContain('Сравнение с|2026-10-01 - 2026-10-31');
    expect(text).toContain('Показатель|Значение');
    expect(text).toContain('Выручка, BYN|1250.5');
  });

  it('marks a block without rows', async () => {
    const dto = { ...overview(), revenueByKind: [] };
    const rows = await readExportTable(factory.build(dto, exportRange()));
    const text = rows.map((row) => row[0]);
    const title = text.indexOf('Выручка по видам');
    expect(text[title + 2]).toBe('Нет данных');
  });
});
