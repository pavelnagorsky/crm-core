import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ClientStatsService } from './client-stats.service.js';

const brandId = 'brand-1';
const clientId = 'client-1';
const now = new Date('2026-11-18T12:00:00.000Z');

const location = {
  id: 'location-1',
  name: 'Center',
  currency: 'BYN',
  timezone: 'Europe/Minsk',
  paymentTrackingMode: 'MANUAL',
  paymentTrackingSince: new Date('2026-01-01T00:00:00.000Z'),
};

const upcoming = {
  id: 'booking-1',
  locationId: location.id,
  startAt: new Date('2026-11-20T10:00:00.000Z'),
  items: [
    {
      staffId: 'staff-1',
      staffName: 'Anna',
      serviceTitle: 'Haircut',
      customPrice: null,
      chargedPrice: new Prisma.Decimal('30'),
    },
    {
      staffId: 'staff-2',
      staffName: 'Boris',
      serviceTitle: 'Styling',
      customPrice: new Prisma.Decimal('12'),
      chargedPrice: new Prisma.Decimal('20'),
    },
  ],
};

function build(resolveStaffId: ReturnType<typeof vi.fn>) {
  const bookings = {
    visitCounts: vi.fn().mockResolvedValue({
      completed: 0,
      noShows: 0,
      cancelled: 0,
      cancelledByClient: 0,
      cancelledByStaff: 0,
      firstAt: null,
      lastAt: null,
    }),
    bookedLocationIds: vi.fn().mockResolvedValue([]),
    nextBooking: vi.fn().mockResolvedValue(upcoming),
    completedVisits: vi.fn().mockResolvedValue([]),
    topServices: vi.fn().mockResolvedValue([]),
    topStaff: vi.fn().mockResolvedValue([]),
  };
  const orders = {
    soldLocationIds: vi.fn().mockResolvedValue([]),
    visitOrders: vi.fn().mockResolvedValue([]),
    sales: vi.fn().mockResolvedValue([]),
    topProducts: vi.fn().mockResolvedValue([]),
  };
  const service = new ClientStatsService(
    { findInBrand: vi.fn().mockResolvedValue({ id: clientId }) } as never,
    { listByBrand: vi.fn().mockResolvedValue([location]) } as never,
    bookings as never,
    orders as never,
    { totals: vi.fn().mockResolvedValue({ count: 0, ratingSum: 0 }) } as never,
    { totalsByOrders: vi.fn().mockResolvedValue(new Map()) } as never,
    { resolveStaffId } as never,
  );
  return { service, bookings, orders };
}

const withClientRead = {
  permissions: { [`G:${brandId}`]: { client: 'read' } },
} as never;
const withoutClientRead = {
  permissions: { [`L:${location.id}`]: { booking: 'write' } },
} as never;

describe('ClientStatsService', () => {
  describe('access to money', () => {
    it('does not read money, months or tops without client:read', async () => {
      const { service, bookings, orders } = build(vi.fn());
      const stats = await service.getStats(
        brandId,
        clientId,
        withoutClientRead,
        undefined,
        now,
      );
      expect(stats.money).toBeNull();
      expect(stats.monthly).toBeNull();
      expect(stats.top).toBeNull();
      expect(stats.nextBooking?.total).toBeNull();
      expect(bookings.completedVisits).not.toHaveBeenCalled();
      expect(bookings.topServices).not.toHaveBeenCalled();
      expect(orders.visitOrders).not.toHaveBeenCalled();
      expect(orders.sales).not.toHaveBeenCalled();
      expect(orders.topProducts).not.toHaveBeenCalled();
    });

    it('gives empty money and the booking total with client:read', async () => {
      const { service } = build(vi.fn());
      const stats = await service.getStats(
        brandId,
        clientId,
        withClientRead,
        undefined,
        now,
      );
      expect(stats.money).toEqual([]);
      expect(stats.monthly).toHaveLength(12);
      expect(stats.top).toEqual({ services: [], staff: [], products: [] });
      // customPrice ?? chargedPrice: 30 + 12.
      expect(stats.nextBooking?.total?.toFixed(2)).toBe('42.00');
    });
  });

  describe('canOpen of the next booking', () => {
    it('is true with booking:read in the location', async () => {
      const { service } = build(vi.fn().mockResolvedValue(undefined));
      const stats = await service.getStats(
        brandId,
        clientId,
        withClientRead,
        undefined,
        now,
      );
      expect(stats.nextBooking?.canOpen).toBe(true);
    });

    it('is true with booking.own:read when the caller is one of the staff', async () => {
      const { service } = build(vi.fn().mockResolvedValue('staff-2'));
      const stats = await service.getStats(
        brandId,
        clientId,
        withClientRead,
        undefined,
        now,
      );
      expect(stats.nextBooking?.canOpen).toBe(true);
    });

    it('is false with booking.own:read when the caller is not among the staff', async () => {
      const { service } = build(vi.fn().mockResolvedValue('staff-9'));
      const stats = await service.getStats(
        brandId,
        clientId,
        withClientRead,
        undefined,
        now,
      );
      expect(stats.nextBooking?.canOpen).toBe(false);
    });

    it('is false without booking access in the location', async () => {
      const { service } = build(
        vi.fn().mockRejectedValue(new ForbiddenException('Access denied')),
      );
      const stats = await service.getStats(
        brandId,
        clientId,
        withClientRead,
        undefined,
        now,
      );
      expect(stats.nextBooking?.canOpen).toBe(false);
    });

    it('does not hide an unexpected failure', async () => {
      const { service } = build(vi.fn().mockRejectedValue(new Error('boom')));
      await expect(
        service.getStats(brandId, clientId, withClientRead, undefined, now),
      ).rejects.toThrow('boom');
    });
  });

  it('takes the zone of the first active location unless one is asked for', async () => {
    const { service } = build(vi.fn());
    const first = await service.getStats(
      brandId,
      clientId,
      withClientRead,
      undefined,
      new Date('2026-11-30T22:30:00.000Z'),
    );
    const utc = await service.getStats(
      brandId,
      clientId,
      withClientRead,
      'UTC',
      new Date('2026-11-30T22:30:00.000Z'),
    );
    expect(first.monthly!.at(-1)!.month).toBe('2026-12');
    expect(utc.monthly!.at(-1)!.month).toBe('2026-11');
  });

  it('counts locations from bookings and sales once each', async () => {
    const { service, bookings, orders } = build(vi.fn());
    bookings.bookedLocationIds.mockResolvedValue(['a', 'b']);
    orders.soldLocationIds.mockResolvedValue(['b', 'c']);
    const stats = await service.getStats(
      brandId,
      clientId,
      withClientRead,
      undefined,
      now,
    );
    expect(stats.locationsCount).toBe(3);
  });
});
