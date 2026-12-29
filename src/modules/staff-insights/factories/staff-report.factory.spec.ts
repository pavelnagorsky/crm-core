import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { AnalyticsKpiFactory } from '../../dashboard/factories/analytics-kpi.factory.js';
import { DashboardBucketFactory } from '../../dashboard/factories/dashboard-bucket.factory.js';
import { SeriesGranularity } from '../../dashboard/enums/series-granularity.enum.js';
import { StaffReportData } from '../interfaces/staff-report-data.interface.js';
import { StaffReportFactory } from './staff-report.factory.js';

const metrics = (
  revenue: number,
  visits: number,
  clients: number,
  repeat: number,
) => ({
  revenue: new Prisma.Decimal(revenue),
  visits,
  clients,
  repeatClients: repeat,
  repeatClientsPercent: clients ? Math.round((repeat / clients) * 100) : 0,
});

const load = (capacityMinutes: number, bookedMinutes: number) => ({
  capacityMinutes,
  bookedMinutes,
  pct: capacityMinutes ? (bookedMinutes / capacityMinutes) * 100 : 0,
  closed: false,
});

describe('StaffReportFactory', () => {
  const buckets = {
    periodDto: () => ({ from: 'a', to: 'b' }),
    previousPeriodDto: () => ({ from: 'a', to: 'b' }),
  } as unknown as DashboardBucketFactory;
  const factory = new StaffReportFactory(
    buckets,
    new AnalyticsKpiFactory(buckets),
  );

  const data = {
    range: {
      currency: 'BYN',
      granularity: SeriesGranularity.DAY,
      timezone: 'UTC',
      compareWithPrevious: false,
    },
    performance: {
      currency: 'BYN',
      withoutStaffRevenue: new Prisma.Decimal(50),
      rows: [
        { staffId: 'a', current: metrics(300, 3, 3, 1), previous: null },
        { staffId: 'b', current: metrics(100, 1, 1, 0), previous: null },
      ],
    },
    current: {
      newClients: new Map([['a', 2]]),
      handled: [
        {
          staffId: 'a',
          staffName: 'A',
          count: 4,
          revenue: new Prisma.Decimal(0),
        },
      ],
      lost: [
        {
          staffId: 'a',
          staffName: 'A',
          count: 1,
          revenue: new Prisma.Decimal(0),
        },
      ],
      occupancy: {
        summary: load(1000, 500),
        byWeek: { '2026-12-07': load(1000, 500) },
        byStaff: { a: load(600, 300), c: load(400, 0) },
        total: {
          capacityMinutes: 0,
          bookedMinutes: 0,
          sessionMinutes: 0,
          seats: 0,
          seatsTaken: 0,
        },
        byStaffWeek: { a: { '2026-12-07': load(600, 300) } },
      },
    },
    services: [],
    products: [],
    names: new Map([
      ['a', 'Анна'],
      ['b', 'Борис'],
      ['c', 'Вера'],
    ]),
    ratings: new Map([['a', { count: 4, average: 4.5 }]]),
  } as unknown as StaffReportData;

  it('adds the revenue of no master to the rows to get the salon revenue', () => {
    const report = factory.build(data);
    expect(report.rows.map((row) => row.revenue)).toEqual([300, 100, 0]);
    expect(report.totals.revenue).toBe(450);
    expect(report.totals.withoutStaffRevenue).toBe(50);
  });

  it('keeps a master with working time but no visits and shows the cancel share', () => {
    const report = factory.build(data);
    expect(report.rows.map((row) => row.name)).toEqual([
      'Анна',
      'Борис',
      'Вера',
    ]);
    expect(report.rows[0]).toMatchObject({
      cancelNoShowPct: 25,
      avgCheck: 100,
      occupancyPct: 50,
    });
    expect(report.rows[2].occupancyPct).toBe(0);
    expect(report.tiles.avgRating).toBe(4.5);
    expect(report.tiles.cancelNoShowPct.value).toBe(25);
  });
});
