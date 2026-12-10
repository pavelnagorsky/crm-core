import { describe, expect, it } from 'vitest';
import { readExportTable } from '../../../../shared/export/testing/read-export-table.js';
import { MetricUnit } from '../../../dashboard/enums/metric-unit.enum.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import {
  EXPORT_PERIOD,
  EXPORT_PREVIOUS_PERIOD,
  exportKpi,
  exportRange,
} from '../../../dashboard/testing/analytics-export.fixtures.js';
import { AnalyticsClientsDto } from '../dto/analytics-clients.dto.js';
import { ClientsExportFactory } from './clients-export.factory.js';

function report(): AnalyticsClientsDto {
  return {
    period: EXPORT_PERIOD,
    previousPeriod: EXPORT_PREVIOUS_PERIOD,
    currency: 'BYN',
    granularity: SeriesGranularity.WEEK,
    tiles: {
      clients: exportKpi(30, MetricUnit.COUNT, 25, 20),
      newClients: exportKpi(10),
      returningClients: exportKpi(20),
      returnedPct: exportKpi(40, MetricUnit.PERCENT),
      avgIntervalDays: exportKpi(24.5, MetricUnit.DAYS),
    },
    series: [
      {
        from: '2026-11-01T21:00:00.000Z',
        to: '2026-11-08T21:00:00.000Z',
        newClients: 3,
        returningClients: 5,
        previousTotal: 7,
      },
    ],
    cohorts: [
      {
        month: '2026-10-31T21:00:00.000Z',
        newClients: 10,
        returned30Pct: 30,
        returned60Pct: null,
        returned90Pct: null,
      },
    ],
    topClients: [
      {
        clientId: 'c1',
        name: 'Анна',
        visits: 4,
        amount: 220,
        lastVisitAt: '2026-11-28T09:00:00.000Z',
        favouriteStaffName: null,
      },
    ],
  };
}

const lines = (rows: string[][]) =>
  rows.map((row) => row.join('|').replace(/\|+$/, ''));

describe('ClientsExportFactory', () => {
  it('writes the blocks of the clients tab', async () => {
    const file = new ClientsExportFactory().build(report(), exportRange());
    expect(file.filename).toBe('analitika-klienty-2026-11-01-2026-11-30.xlsx');
    const text = lines(await readExportTable(file));
    expect(text).toContain('Клиенты|30|25|20');
    expect(text).toContain('Между визитами, дн.|24.5');
    expect(text).toContain('2026-11-02 - 2026-11-08|3|5|7');
    expect(text).toContain('2026-11|10|30');
    expect(text).toContain('Анна|4|220||2026-11-28');
  });
});
