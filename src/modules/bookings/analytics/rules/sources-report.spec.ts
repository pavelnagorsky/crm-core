import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { TrafficSource } from '../../../booking-traffic/enums/traffic-source.enum.js';
import { TrafficSourceTotalsRow } from '../../interfaces/traffic-source-totals-row.interface.js';
import {
  conversionPct,
  funnelSteps,
  periodSelects,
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
    { source: TrafficSource.INSTAGRAM, views: 100, formOpens: 0, serviceSelects: 0, slotSelects: 0 },
    { source: TrafficSource.DIRECT, views: 2, formOpens: 0, serviceSelects: 0, slotSelects: 0 },
    { source: TrafficSource.VK, views: 30, formOpens: 0, serviceSelects: 0, slotSelects: 0 },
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

  it('counts the select steps of a period that ends after they started', () => {
    const since = new Date('2026-12-11T09:00:00.000Z');
    const picks = [
      { source: TrafficSource.VK, views: 9, formOpens: 0, serviceSelects: 4, slotSelects: 2 },
      { source: TrafficSource.DIRECT, views: 3, formOpens: 0, serviceSelects: 1, slotSelects: 1 },
    ];
    expect(periodSelects(picks, new Date('2026-12-31T21:00:00.000Z'), since)).toEqual({
      service: 5,
      slot: 3,
    });
    expect(periodSelects(picks, since, since)).toBeNull();
    expect(periodSelects(picks, new Date('2026-12-31T21:00:00.000Z'), null)).toBeNull();
  });

  it('puts the steps in order, the select steps once counted', () => {
    expect(
      funnelSteps(50, { service: 30, slot: 20 }, { bookings: 10, came: 8 }).map(
        (item) => item.count,
      ),
    ).toEqual([50, 30, 20, 10, 8]);
    expect(funnelSteps(50, null, { bookings: 10, came: 8 }).map((item) => item.count)).toEqual([
      50,
      null,
      null,
      10,
      8,
    ]);
  });
});
