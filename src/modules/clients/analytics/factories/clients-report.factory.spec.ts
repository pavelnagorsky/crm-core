import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { MetricUnit } from '../../../dashboard/enums/metric-unit.enum.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import { AnalyticsKpiFactory } from '../../../dashboard/factories/analytics-kpi.factory.js';
import { DashboardBucketFactory } from '../../../dashboard/factories/dashboard-bucket.factory.js';
import { ClientsPeriodData, ClientsReportData } from '../interfaces/clients-report-data.interface.js';
import { ClientsReportFactory } from './clients-report.factory.js';

const day = (n: number) => new Date(Date.UTC(2026, 10, n));
const money = (v: string) => MoneyUtils.decimal(v);

function period(from: number, scale: number): ClientsPeriodData {
  return {
    cohort: {
      summary: {
        newVisits: 2 * scale,
        returningVisits: 3 * scale,
        activeClients: 5 * scale,
        revenue: money('0'),
      },
      series: [
        { bucket: day(from), newVisits: scale, returningVisits: scale, activeClients: 2 * scale, revenue: money('0') },
        { bucket: day(from + 1), newVisits: scale, returningVisits: 2 * scale, activeClients: 3 * scale, revenue: money('0') },
      ],
    },
    intervals: { summary: { avgDays: 20 * scale, visits: 3 }, series: [{ bucket: day(from), avgDays: 20 * scale, visits: 3 }] },
  };
}

function data(compare: boolean): ClientsReportData {
  return {
    range: {
      from: day(10),
      to: day(12),
      previousFrom: day(8),
      previousTo: day(10),
      granularity: SeriesGranularity.DAY,
      timezone: 'UTC',
      currency: 'BYN',
      compareWithPrevious: compare,
      dataSince: new Date('2020-01-01T00:00:00.000Z'),
      previousHasData: true,
    },
    now: new Date(Date.UTC(2026, 11, 15)),
    current: period(10, 2),
    previous: compare ? period(8, 1) : undefined,
    returned: { eligible: 8, returned: 2 },
    cohorts: [{ month: new Date(Date.UTC(2026, 9, 1)), newClients: 4, returned30: 1, returned60: 2, returned90: 3 }],
    cohortMonths: [new Date(Date.UTC(2026, 9, 1)), new Date(Date.UTC(2026, 10, 1))],
    topClients: [
      {
        clientId: 'c1',
        firstName: 'Анна',
        lastName: 'Иванова',
        visits: 3,
        amount: money('150.5'),
        lastVisitAt: day(11),
        favouriteStaffName: 'Ольга',
      },
    ],
  };
}

describe('ClientsReportFactory', () => {
  const buckets = new DashboardBucketFactory();
  const factory = new ClientsReportFactory(buckets, new AnalyticsKpiFactory(buckets));

  it('counts new and returning clients with the previous period', () => {
    const { tiles } = factory.build(data(true));
    expect(tiles.newClients).toMatchObject({ value: 4, previous: 2, deltaPct: 100 });
    expect(tiles.returningClients.value).toBe(6);
    expect(tiles.clients.points.map((p) => p.value)).toEqual([4, 6]);
  });

  it('counts the returned share over the previous period\'s new clients, without a comparison', () => {
    const { tiles } = factory.build(data(true));
    expect(tiles.returnedPct).toMatchObject({ value: 25, previous: null, deltaPct: null, points: [] });
    expect(tiles.returnedPct?.unit).toBe(MetricUnit.PERCENT);
  });

  it('has no returned share while no new client has had the 60 days', () => {
    const report = data(true);
    const { tiles } = factory.build({ ...report, returned: { eligible: 0, returned: 0 } });
    expect(tiles.returnedPct).toBeNull();
  });

  it('shows a longer interval between visits as worse', () => {
    const { tiles } = factory.build(data(true));
    expect(tiles.avgIntervalDays).toMatchObject({ unit: MetricUnit.DAYS, value: 40, higherIsBetter: false });
  });

  it('matches the previous total of each bucket by index', () => {
    const { series } = factory.build(data(true));
    expect(series.map((s) => [s.newClients, s.returningClients, s.previousTotal])).toEqual([
      [2, 2, 2],
      [2, 4, 3],
    ]);
  });

  it('leaves the previous values out when the comparison is off', () => {
    const report = factory.build(data(false));
    expect(report.tiles.clients.previous).toBeNull();
    expect(report.series.every((s) => s.previousTotal === null)).toBe(true);
  });

  it('shapes cohorts and top clients', () => {
    const report = factory.build(data(true));
    expect(report.cohorts).toHaveLength(2);
    expect(report.cohorts[0]).toMatchObject({ newClients: 4, returned30Pct: 25, returned60Pct: null, returned90Pct: null });
    expect(report.cohorts[1]).toMatchObject({ newClients: 0, returned30Pct: null });
    expect(report.topClients[0]).toEqual({
      clientId: 'c1',
      name: 'Анна Иванова',
      visits: 3,
      amount: 150.5,
      lastVisitAt: day(11).toISOString(),
      favouriteStaffName: 'Ольга',
    });
  });
});
