import { Prisma } from '@prisma/client';
import { TrafficSource } from '../../../booking-traffic/enums/traffic-source.enum.js';
import { exportRange } from '../../../dashboard/testing/analytics-export.fixtures.js';
import { SourcesFunnelStep } from '../enums/sources-funnel-step.enum.js';
import { SourcesReportFactory } from './sources-report.factory.js';

describe('SourcesReportFactory', () => {
  it('counts bookings of the bot in the tiles, but not on the way from a view', () => {
    const factory = new SourcesReportFactory(
      { periodDto: vi.fn(), previousPeriodDto: vi.fn() } as never,
      {
        fromPoints: ({ value }: { value: number }) => ({ value }),
      } as never,
    );
    const { tiles, funnel } = factory.build({
      range: exportRange() as never,
      current: {
        traffic: {
          sources: [],
          details: [],
          total: {
            bookings: 15,
            channelBookings: 10,
            completedVisits: 12,
            completedRevenue: new Prisma.Decimal(500),
            newClients: 3,
          },
        } as never,
        views: [
          {
            source: TrafficSource.DIRECT,
            views: 100,
            formOpens: 0,
            serviceSelects: 0,
            slotSelects: 0,
          },
        ],
        online: {
          bookings: 15,
          came: 12,
          newClients: 3,
          revenue: new Prisma.Decimal(500),
          viaPages: { bookings: 10, came: 8 },
        },
        revenue: new Prisma.Decimal(1000),
      },
      funnelStepsSince: null,
    });

    expect(tiles.onlineBookings).toEqual({ kpi: { value: 15 }, pct: 10 });
    expect(tiles.came).toEqual({ kpi: { value: 12 }, pct: 80 });
    const count = (step: SourcesFunnelStep) =>
      funnel.find((item) => item.step === step)?.count;
    expect(count(SourcesFunnelStep.BOOKED)).toBe(10);
    expect(count(SourcesFunnelStep.CAME)).toBe(8);
  });
});
