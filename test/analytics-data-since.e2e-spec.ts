import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { AnalyticsDataSinceService } from '../src/modules/dashboard/services/analytics-data-since.service.js';

/**
 * Where the history of a location starts (docs/new-salon-analytics-plan.md in crm-frontend): the
 * earliest of a booking visit, a booking creation and a sale; deleted bookings and other locations
 * do not count. Runs in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const at = (moment: string) => new Date(`2030-${moment}:00.000Z`);

describe.skipIf(!url)('analytics data since on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  afterAll(() => db.$disconnect());

  async function inRolledBackTransaction(
    run: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    await db
      .$transaction(
        async (tx) => {
          await run(tx);
          throw ROLLBACK;
        },
        { timeout: 30_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  }

  async function world(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'data-since e2e' } });
    const location = (name: string) =>
      tx.location.create({
        data: {
          brandId: brand.id,
          name,
          countryCode: 'BY',
          currency: 'BYN',
          timezone: 'Europe/Minsk',
        },
      });
    const salon = await location('Центр');
    const other = await location('Восток');
    const locations = {
      getLocale: () => Promise.resolve({ timezone: 'Europe/Minsk' }),
    };
    const service = new AnalyticsDataSinceService(
      testDb(tx),
      locations as never,
    );

    const booking = (
      locationId: string,
      data: { startAt: Date; createdAt?: Date; deletedAt?: Date },
    ) =>
      tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId,
          startAt: data.startAt,
          endAt: new Date(data.startAt.getTime() + 3_600_000),
          createdAt: data.createdAt,
          deletedAt: data.deletedAt ?? null,
          status: BookingStatus.CONFIRMED,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Maria',
          clientLastName: 'Test',
        },
      });
    const sale = (locationId: string, occurredAt: Date) =>
      tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId,
          currency: 'BYN',
          occurredAt,
          createdByName: 'e2e',
        },
      });

    return { salon, other, service, booking, sale };
  }

  it('has no start without bookings and sales', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { salon, service } = await world(tx);

      expect(await service.firstActivity([salon.id])).toBeNull();
      expect(await service.firstDay(salon.id)).toBeNull();
    });
  });

  it('starts at the earliest visit, booking creation or sale of the location', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { salon, other, service, booking, sale } = await world(tx);
      // Booked on March 5 for March 20: the history starts on the 5th.
      await booking(salon.id, {
        startAt: at('03-20T10:00'),
        createdAt: at('03-05T10:00'),
      });
      // Deleted bookings and the other location do not move the start.
      await booking(salon.id, {
        startAt: at('03-01T10:00'),
        createdAt: at('03-01T09:00'),
        deletedAt: at('03-01T11:00'),
      });
      await booking(other.id, {
        startAt: at('02-01T10:00'),
        createdAt: at('02-01T09:00'),
      });

      expect(await service.firstActivity([salon.id])).toEqual(
        at('03-05T10:00'),
      );

      // A sale before any booking, late in the evening by Minsk time (UTC+3).
      await sale(salon.id, at('03-02T22:30'));

      expect(await service.firstActivity([salon.id])).toEqual(
        at('03-02T22:30'),
      );
      expect(await service.firstDay(salon.id)).toBe('2030-03-03');
      expect(await service.firstActivity([salon.id, other.id])).toEqual(
        at('02-01T09:00'),
      );
    });
  });
});
