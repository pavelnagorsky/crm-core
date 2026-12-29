import { BookingStatus, Prisma } from '@prisma/client';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { noLoad } from '../../occupancy/calculators/load-accumulators.js';
import { ReportPeriod } from '../enums/report-period.enum.js';
import { TeamBotTotals } from './team-bot-totals.service.js';

const NOW = new Date('2026-12-29T10:30:00Z');
const token = (permissions: object) =>
  ({
    sub: 'u',
    brandMemberships: [],
    locationMemberships: [
      { locationId: 'center', brandId: 'brand' },
      { locationId: 'west', brandId: 'brand' },
    ],
    permissions,
  }) as unknown as TokenPayloadDto;
const reads = { [Claim.ANALYTICS_LOCATION]: PermissionAccess.READ };
const owner = token({
  'L:center': { ...reads, [Claim.REVIEW]: PermissionAccess.READ_WRITE },
  'L:west': { ...reads, [Claim.REVIEW]: PermissionAccess.READ },
});

function setup(firstDay: string | null = '2026-01-01') {
  const forRange = vi.fn().mockResolvedValue({
    total: new Prisma.Decimal(100),
    visits: 2,
    bookingSnapshot: {
      byStatus: new Map([[BookingStatus.CANCELLED, { count: 3 }]]),
    },
  });
  const location = (id: string) => ({
    id,
    brandId: 'brand',
    name: id,
    timezone: 'Europe/Minsk',
    currency: 'BYN',
  });
  const unanswered = vi.fn().mockResolvedValue({ count: 1 });
  const service = new TeamBotTotals(
    {
      listByBrand: async () => [location('center'), location('west')],
    } as never,
    { forRange } as never,
    { firstDay: async () => firstDay } as never,
    { clientCohort: async () => ({ summary: { newVisits: 1 } }) } as never,
    {
      calculateRange: async () => ({
        result: {
          total: { ...noLoad(), bookedMinutes: 60, capacityMinutes: 120 },
        },
      }),
    } as never,
    { unanswered } as never,
    { unansweredReviews: (id: string) => `/${id}` } as never,
    { assertOpen: async () => undefined } as never,
  );
  const read = (who = owner) =>
    service.read('brand', ReportPeriod.TODAY, who, NOW);
  return { read, forRange, unanswered };
}

describe('TeamBotTotals', () => {
  it('sums the locations and reads the same stretch a week before', async () => {
    const { read, forRange } = setup();
    const report = await read();
    expect(report.total).toMatchObject({
      visits: 4,
      newClients: 2,
      cancelled: 6,
      noShow: 0,
    });
    expect(report.total?.revenue.toString()).toBe('200');
    expect(report.total?.before?.revenue.toString()).toBe('200');
    expect(forRange).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'center',
        from: new Date('2026-12-21T21:00:00Z'),
        to: new Date('2026-12-22T10:30:00Z'),
      }),
    );
  });

  it('does not compare with the time before the work in Klendo', async () => {
    const { total } = await setup('2026-12-23').read();
    expect(total?.before).toBeNull();
    const sameDay = await setup('2026-12-22').read();
    expect(sameDay.total?.before).not.toBeNull();
    expect((await setup(null).read()).total?.before).toBeNull();
  });

  it('reviews are told where the person may answer', async () => {
    const { read, unanswered } = setup();
    expect((await read()).reviews).toEqual([
      { locationId: 'center', count: 1, url: '/center' },
    ]);
    expect(unanswered).toHaveBeenCalledTimes(1);
  });

  it('only locations whose revenue the person sees', async () => {
    const { read } = setup();
    const { locations } = await read(token({ 'L:west': reads }));
    expect(locations.map(({ id }) => id)).toEqual(['west']);
    await expect(read(token({}))).rejects.toMatchObject({ status: 403 });
  });
});
