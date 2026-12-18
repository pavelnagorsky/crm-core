import { describe, expect, it } from 'vitest';
import { readExportTable } from '../../../shared/export/testing/read-export-table.js';
import { MetricUnit } from '../../dashboard/enums/metric-unit.enum.js';
import {
  EXPORT_PERIOD,
  EXPORT_PREVIOUS_PERIOD,
  exportKpi,
  exportRange,
} from '../../dashboard/testing/analytics-export.fixtures.js';
import { AnalyticsStaffDto } from '../dto/analytics-staff.dto.js';
import { StaffExportFactory } from './staff-export.factory.js';

function report(): AnalyticsStaffDto {
  return {
    period: EXPORT_PERIOD,
    previousPeriod: EXPORT_PREVIOUS_PERIOD,
    currency: 'BYN',
    tiles: {
      avgOccupancyPct: exportKpi(55, MetricUnit.PERCENT, 50, 10),
      repeatPct: exportKpi(60, MetricUnit.PERCENT),
      newClients: exportKpi(7),
      avgRating: 4.8,
      cancelNoShowPct: exportKpi(9, MetricUnit.PERCENT),
    },
    rows: [
      {
        staffId: 's1',
        name: 'Ольга',
        revenue: 900,
        revenueDeltaPct: 12.5,
        visits: 30,
        avgCheck: 30,
        occupancyPct: 70,
        newClients: 4,
        repeatPct: 65,
        cancelNoShowCount: 2,
        cancelNoShowPct: 6.3,
        rating: null,
      },
    ],
    totals: {
      revenue: 1000,
      revenueDeltaPct: 10,
      withoutStaffRevenue: 100,
      occupancyPct: 70,
      cancelNoShowPct: 6.3,
    },
    weeklyLoad: {
      weeks: [
        { from: '2026-11-01T21:00:00.000Z', to: '2026-11-08T21:00:00.000Z' },
      ],
      staff: [{ staffId: 's1', name: 'Ольга', values: [72] }],
      salonAvg: [72],
      previousSalonAvgPct: null,
    },
    revenueMix: [
      {
        staffId: 's1',
        name: 'Ольга',
        topServices: [
          { serviceId: 'x', title: 'Стрижка', sharePct: 80, amount: 720 },
        ],
        productsAmount: 80,
        newClientsPct: 13.3,
      },
    ],
  };
}

const lines = (rows: string[][]) =>
  rows.map((row) => row.join('|').replace(/\|+$/, ''));

describe('StaffExportFactory', () => {
  it('writes the masters, their load and their revenue mix', async () => {
    const file = new StaffExportFactory().build(report(), exportRange());
    expect(file.filename).toBe('analitika-mastera-2026-11-01-2026-11-30.xlsx');
    const text = lines(await readExportTable(file));
    expect(text).toContain('Загрузка, %|55|50|10');
    expect(text).toContain('Рейтинг|4.8');
    expect(text).toContain('Ольга|900|12.5|30|30|70|4|65|2|6.3');
    expect(text).toContain('Без сотрудника|100');
    expect(text).toContain('Итого|1000|10|||70||||6.3');
    expect(text).toContain('Сотрудник|2026-11-02 - 2026-11-08');
    expect(text).toContain('Салон|72');
    expect(text).toContain('Ольга|Стрижка|720|80');
    expect(text).toContain('Ольга|Товары|80');
    expect(text).toContain('Ольга|Пришли впервые, %||13.3');
  });

  it('drops the change of revenue when the comparison is off', async () => {
    const text = lines(
      await readExportTable(
        new StaffExportFactory().build(report(), exportRange(false)),
      ),
    );
    expect(text).toContain('Ольга|900|30|30|70|4|65|2|6.3');
    expect(text).toContain('Итого|1000|||70||||6.3');
  });
});
