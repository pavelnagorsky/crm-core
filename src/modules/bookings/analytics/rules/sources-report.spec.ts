import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { TrafficSource } from '../../../booking-traffic/enums/traffic-source.enum.js';
import { TrafficSourceTotalsRow } from '../../interfaces/traffic-source-totals-row.interface.js';
import {
  conversionPct,
  funnelSteps,
  sourceReportRows,
  untaggedBookings,
} from './sources-report.js';

const row = (
  source: TrafficSource | null,
  bookings: number,
  channelBookings: number,
  revenue: number,
): TrafficSourceTotalsRow => ({
  source,
  detail: null,
  bookings,
  channelBookings,
  newClients: 0,
  completedVisits: bookings,
  completedRevenue: new Prisma.Decimal(revenue),
});

describe('sources report rules', () => {
  const totals = {
    sources: [
      row(TrafficSource.INSTAGRAM, 10, 10, 500),
      row(TrafficSource.DIRECT, 4, 4, 100),
      row(null, 2, 0, 50),
    ],
    details: [],
    total: row(null, 16, 14, 650),
  };
  const views = [
    { source: TrafficSource.INSTAGRAM, views: 100, formOpens: 0 },
    { source: TrafficSource.DIRECT, views: 2, formOpens: 0 },
    { source: TrafficSource.VK, views: 30, formOpens: 0 },
  ];

  it('leaves conversion out when views are fewer than bookings', () => {
    expect(conversionPct(2, 4)).toBeNull();
    expect(conversionPct(0, 0)).toBeNull();
    expect(conversionPct(100, 10)).toBe(10);
  });

  it('lists sources with bookings or views, by revenue', () => {
    const rows = sourceReportRows(totals, views);
    expect(rows.map((item) => item.source)).toEqual([
      TrafficSource.INSTAGRAM,
      TrafficSource.DIRECT,
      null,
      TrafficSource.VK,
    ]);
    expect(rows[0].conversionPct).toBe(10);
    expect(rows[1].conversionPct).toBeNull();
    expect(rows[2].views).toBeNull();
  });

  it('counts the bookings without a mark', () => {
    expect(untaggedBookings(totals)).toBe(6);
  });

  it('puts the steps in order with the select steps not counted', () => {
    expect(funnelSteps(50, { bookings: 10, came: 8 }).map((item) => item.count)).toEqual([
      50,
      null,
      null,
      10,
      8,
    ]);
  });
});
