import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { TrafficSource } from '../src/shared/traffic/enums/traffic-source.enum.js';
import { BookingClientLinkService } from '../src/modules/bookings/services/write/booking-client-link.service.js';
import { ClientsService } from '../src/modules/clients/services/clients.service.js';

/**
 * The client's first booking after it is deleted or moved to another client (B4), against a real
 * PostgreSQL. Needs a migrated database in TEST_DATABASE_URL; everything runs in one transaction
 * that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;

/** Thrown to roll the seeded transaction back. */
const ROLLBACK = new Error('rollback');

describe.skipIf(!url)('Client acquisition after a booking leaves the client', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  const clients = new ClientsService(db as never, { publish: vi.fn() } as never);
  const link = new BookingClientLinkService(clients, {} as never);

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
    const brand = await tx.brand.create({
      data: { name: 'client-acquisition e2e' },
    });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'here',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    let counter = 0;
    const client = () => {
      counter += 1;
      return tx.client.create({
        data: {
          brandId: brand.id,
          firstName: 'Maria',
          lastName: `Test ${counter}`,
          phone: `+37529100${String(counter).padStart(4, '0')}`,
        },
      });
    };
    const booking = (
      clientId: string,
      createdAt: string,
      trafficSource: TrafficSource | null,
    ) =>
      tx.booking.create({
        data: {
          locationId: location.id,
          clientId,
          startAt: new Date('2026-12-10T10:00:00.000Z'),
          endAt: new Date('2026-12-10T11:00:00.000Z'),
          status: BookingStatus.CONFIRMED,
          channel: BookingChannel.MANUAL,
          trafficSource,
          clientFirstName: 'Maria',
          clientLastName: 'Test',
          createdAt: new Date(createdAt),
        },
      });
    const acquire = (clientId: string, bookingId: string, at: Date) =>
      clients.recordAcquisition(
        clientId,
        {
          bookingId,
          source: TrafficSource.INSTAGRAM,
          detail: null,
          acquiredAt: at,
        },
        tx,
      );
    return { client, booking, acquire };
  }

  const acquisition = (tx: Prisma.TransactionClient, id: string) =>
    tx.client.findUniqueOrThrow({
      where: { id },
      select: {
        acquisitionBookingId: true,
        acquiredAt: true,
        acquisitionSource: true,
      },
    });

  it('a deleted first booking hands the client to the earliest booking left', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { client, booking, acquire } = await world(tx);
      const maria = await client();
      const first = await booking(maria.id, '2026-11-01T09:00:00Z', TrafficSource.INSTAGRAM);
      // Inserted before the second one but created later: order is by creation.
      await booking(maria.id, '2026-11-03T09:00:00Z', null);
      const second = await booking(maria.id, '2026-11-02T09:00:00Z', TrafficSource.VK);
      await acquire(maria.id, first.id, first.createdAt);

      await tx.booking.update({
        where: { id: first.id },
        data: { deletedAt: new Date() },
      });
      await link.releaseAcquisition(maria.id, first.id, tx);

      expect(await acquisition(tx, maria.id)).toEqual({
        acquisitionBookingId: second.id,
        acquiredAt: second.createdAt,
        acquisitionSource: TrafficSource.VK,
      });
    });
  });

  it('deleting a later booking leaves the first one in place', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { client, booking, acquire } = await world(tx);
      const maria = await client();
      const first = await booking(maria.id, '2026-11-01T09:00:00Z', TrafficSource.INSTAGRAM);
      const later = await booking(maria.id, '2026-11-02T09:00:00Z', TrafficSource.VK);
      await acquire(maria.id, first.id, first.createdAt);

      await tx.booking.update({
        where: { id: later.id },
        data: { deletedAt: new Date() },
      });
      await link.releaseAcquisition(maria.id, later.id, tx);

      expect(await acquisition(tx, maria.id)).toMatchObject({
        acquisitionBookingId: first.id,
        acquisitionSource: TrafficSource.INSTAGRAM,
      });
    });
  });

  it('a first booking moved to another client: the old client gets its earliest left, or none', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { client, booking, acquire } = await world(tx);
      const maria = await client();
      const olga = await client();
      const first = await booking(maria.id, '2026-11-01T09:00:00Z', TrafficSource.INSTAGRAM);
      const second = await booking(maria.id, '2026-11-02T09:00:00Z', null);
      await acquire(maria.id, first.id, first.createdAt);

      await tx.booking.update({
        where: { id: first.id },
        data: { clientId: olga.id },
      });
      await link.syncAcquisition(first, { ...first, clientId: olga.id }, tx);

      expect(await acquisition(tx, maria.id)).toEqual({
        acquisitionBookingId: second.id,
        acquiredAt: second.createdAt,
        acquisitionSource: null,
      });
      expect(await acquisition(tx, olga.id)).toMatchObject({
        acquisitionBookingId: first.id,
      });

      await tx.booking.update({
        where: { id: second.id },
        data: { deletedAt: new Date() },
      });
      await link.releaseAcquisition(maria.id, second.id, tx);
      expect(await acquisition(tx, maria.id)).toEqual({
        acquisitionBookingId: null,
        acquiredAt: null,
        acquisitionSource: null,
      });
    });
  });
});
