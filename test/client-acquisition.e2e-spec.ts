import { Logger } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { AuditEntity } from '../src/modules/audit/enums/audit-entity.enum.js';
import { ClientAcquisitionReadService } from '../src/modules/bookings/aggregates/services/client-acquisition-read.service.js';
import { BookingChange } from '../src/modules/bookings/enums/booking-change.enum.js';
import {
  BookingCreated,
  BookingDeleted,
  BookingUpdated,
} from '../src/modules/bookings/events/booking.events.js';
import { ClientsService } from '../src/modules/clients/services/clients.service.js';
import { ClientAcquisitionSubscriber } from '../src/modules/clients/subscribers/client-acquisition.subscriber.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import { DomainEventTestBus } from '../src/modules/domain-events/testing/domain-event-test-bus.js';
import { TrafficSource } from '../src/modules/booking-traffic/enums/traffic-source.enum.js';

/**
 * The client acquisition projection against a real PostgreSQL (docs/refactoring-plan.md, D9): the
 * booking events run through `ClientAcquisitionSubscriber` with `DomainEventTestBus`. A client is
 * acquired by its earliest booking that is not deleted; deleted and moved first bookings hand the
 * client over (B4). Needs a migrated database in TEST_DATABASE_URL; everything runs in one
 * transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const actor = { name: 'Ольга', role: AuditActorRole.OWNER };
const before = {
  status: BookingStatus.CONFIRMED,
  startAt: '2026-12-10T10:00:00.000Z',
  endAt: '2026-12-10T11:00:00.000Z',
  staffIds: [],
  serviceIds: [],
  groupSessionId: null,
  partySize: 1,
};

describe.skipIf(!url)('Client acquisition projection on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  beforeAll(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterAll(() => db.$disconnect());

  async function inRolledBackTransaction(
    run: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    await db
      .$transaction(
        async (tx) => {
          // Only the events of this test go through the bus.
          await tx.domainEvent.updateMany({
            where: { dispatchedAt: null },
            data: { dispatchedAt: new Date() },
          });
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
    const inTx = new Proxy(tx, {
      get: (target, key) =>
        key === '$transaction'
          ? (run: (client: Prisma.TransactionClient) => unknown) => run(tx)
          : (target as unknown as Record<PropertyKey, unknown>)[key],
    }) as never;
    const publisher = new DomainEventPublisher({} as never, testDb(db));
    const subscriber = new ClientAcquisitionSubscriber(
      testDb(inTx),
      new ClientsService(
        testDb(inTx),
        publisher,
        new ClientAcquisitionReadService(testDb(inTx)),
      ),
      new ClientAcquisitionReadService(testDb(inTx)),
    );
    const bus = new DomainEventTestBus(tx, [subscriber]);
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
    const client = (data: Partial<Prisma.ClientUncheckedCreateInput> = {}) => {
      counter += 1;
      return tx.client.create({
        data: {
          brandId: brand.id,
          firstName: 'Maria',
          lastName: `Test ${counter}`,
          phone: `+37529100${String(counter).padStart(4, '0')}`,
          ...data,
        },
      });
    };
    const publish = (
      type: typeof BookingCreated,
      bookingId: string,
      data: Record<string, unknown> = {},
    ) =>
      inTransaction(tx, () =>
        publisher.publish(type, {
          brandId: brand.id,
          locationId: location.id,
          actor,
          subject: { type: AuditEntity.BOOKING, id: bookingId },
          data: {
            bookingId,
            status: BookingStatus.CONFIRMED,
            after: { ...before, servicesTotal: '0.00' },
            ...data,
          },
        }),
      );
    /** A booking created as the create path does it: the row and `booking.created`. */
    const booking = async (
      clientId: string,
      createdAt: string,
      trafficSource: TrafficSource | null,
      referredById: string | null = null,
    ) => {
      const created = await tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId,
          startAt: new Date(before.startAt),
          endAt: new Date(before.endAt),
          status: BookingStatus.CONFIRMED,
          channel: BookingChannel.MANUAL,
          trafficSource,
          referredById,
          clientFirstName: 'Maria',
          clientLastName: 'Test',
          createdAt: new Date(createdAt),
        },
      });
      await publish(BookingCreated, created.id);
      return created;
    };
    const remove = async (bookingId: string) => {
      await tx.booking.update({
        where: { id: bookingId },
        data: { deletedAt: new Date() },
      });
      await publish(BookingDeleted as never, bookingId, { before });
    };
    const edit = async (
      bookingId: string,
      data: Prisma.BookingUncheckedUpdateInput,
      changed: BookingChange[],
    ) => {
      await tx.booking.update({ where: { id: bookingId }, data });
      await publish(BookingUpdated as never, bookingId, { before, changed });
    };
    return { bus, client, booking, remove, edit };
  }

  const acquisition = (tx: Prisma.TransactionClient, id: string) =>
    tx.client.findUniqueOrThrow({
      where: { id },
      select: {
        acquisitionBookingId: true,
        acquiredAt: true,
        acquisitionSource: true,
        acquisitionSourceDetail: true,
        acquisitionSourceFromBooking: true,
      },
    });

  it('the earliest created booking acquires the client with its source', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, client, booking } = await world(tx);
      const maria = await client();
      // Inserted first but created later: order is by creation.
      await booking(maria.id, '2026-11-03T09:00:00Z', TrafficSource.VK);
      const first = await booking(
        maria.id,
        '2026-11-01T09:00:00Z',
        TrafficSource.INSTAGRAM,
      );

      await bus.drain();

      expect(await acquisition(tx, maria.id)).toEqual({
        acquisitionBookingId: first.id,
        acquiredAt: first.createdAt,
        acquisitionSource: TrafficSource.INSTAGRAM,
        acquisitionSourceDetail: null,
        acquisitionSourceFromBooking: true,
      });
    });
  });

  it('a deleted first booking hands the client to the earliest booking left, a repeat changes nothing', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, client, booking, remove } = await world(tx);
      const maria = await client();
      const first = await booking(
        maria.id,
        '2026-11-01T09:00:00Z',
        TrafficSource.INSTAGRAM,
      );
      await booking(maria.id, '2026-11-03T09:00:00Z', null);
      const second = await booking(
        maria.id,
        '2026-11-02T09:00:00Z',
        TrafficSource.VK,
      );
      await bus.drain();

      await remove(first.id);
      const [deleted] = await bus.drain();

      const expected = {
        acquisitionBookingId: second.id,
        acquiredAt: second.createdAt,
        acquisitionSource: TrafficSource.VK,
        acquisitionSourceDetail: null,
        acquisitionSourceFromBooking: true,
      };
      expect(await acquisition(tx, maria.id)).toEqual(expected);
      const { updatedAt } = await tx.client.findUniqueOrThrow({
        where: { id: maria.id },
      });

      // The same event delivered again.
      await tx.domainEvent.update({
        where: { id: deleted.id },
        data: { dispatchedAt: null },
      });
      await bus.drain();

      expect(await acquisition(tx, maria.id)).toEqual(expected);
      expect(
        (await tx.client.findUniqueOrThrow({ where: { id: maria.id } }))
          .updatedAt,
      ).toEqual(updatedAt);
    });
  });

  it('a first booking moved to another client: the old client gets its earliest left, then none', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, client, booking, remove, edit } = await world(tx);
      const maria = await client();
      const olga = await client();
      const first = await booking(
        maria.id,
        '2026-11-01T09:00:00Z',
        TrafficSource.INSTAGRAM,
      );
      const second = await booking(maria.id, '2026-11-02T09:00:00Z', null);
      await bus.drain();

      await edit(first.id, { clientId: olga.id }, [BookingChange.CLIENT]);
      await bus.drain();

      expect(await acquisition(tx, maria.id)).toMatchObject({
        acquisitionBookingId: second.id,
        acquiredAt: second.createdAt,
        acquisitionSource: null,
      });
      expect(await acquisition(tx, olga.id)).toMatchObject({
        acquisitionBookingId: first.id,
        acquisitionSource: TrafficSource.INSTAGRAM,
      });

      await remove(second.id);
      await bus.drain();
      expect(await acquisition(tx, maria.id)).toEqual({
        acquisitionBookingId: null,
        acquiredAt: null,
        acquisitionSource: null,
        acquisitionSourceDetail: null,
        acquisitionSourceFromBooking: false,
      });
    });
  });

  it('a corrected source of the first booking becomes the client source', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, client, booking, edit } = await world(tx);
      const maria = await client();
      const first = await booking(
        maria.id,
        '2026-11-01T09:00:00Z',
        TrafficSource.INSTAGRAM,
      );
      await bus.drain();

      await edit(
        first.id,
        { trafficSource: TrafficSource.REFERRAL, trafficSourceDetail: 'анна' },
        [BookingChange.SOURCE],
      );
      await bus.drain();

      expect(await acquisition(tx, maria.id)).toMatchObject({
        acquisitionSource: TrafficSource.REFERRAL,
        acquisitionSourceDetail: 'анна',
      });
    });
  });

  it('an imported client is never acquired', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, client, booking } = await world(tx);
      const imported = await client({ importedAt: new Date('2026-10-01') });
      await booking(imported.id, '2026-11-01T09:00:00Z', TrafficSource.VK);

      await bus.drain();

      expect(await acquisition(tx, imported.id)).toEqual({
        acquisitionBookingId: null,
        acquiredAt: null,
        acquisitionSource: null,
        acquisitionSourceDetail: null,
        acquisitionSourceFromBooking: false,
      });
    });
  });

  it('a source staff set on the profile stays through the bookings', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, client, booking, remove } = await world(tx);
      const maria = await client({
        acquisitionSource: TrafficSource.WALK_IN,
        acquisitionSourceDetail: 'вывеска',
      });
      const first = await booking(
        maria.id,
        '2026-11-01T09:00:00Z',
        TrafficSource.INSTAGRAM,
      );
      await bus.drain();

      expect(await acquisition(tx, maria.id)).toEqual({
        acquisitionBookingId: first.id,
        acquiredAt: first.createdAt,
        acquisitionSource: TrafficSource.WALK_IN,
        acquisitionSourceDetail: 'вывеска',
        acquisitionSourceFromBooking: false,
      });

      await remove(first.id);
      await bus.drain();
      expect(await acquisition(tx, maria.id)).toEqual({
        acquisitionBookingId: null,
        acquiredAt: null,
        acquisitionSource: TrafficSource.WALK_IN,
        acquisitionSourceDetail: 'вывеска',
        acquisitionSourceFromBooking: false,
      });
    });
  });

  it('the referrer of the first booking goes to a client without one, never replacing it', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, client, booking } = await world(tx);
      const anna = await client();
      const olga = await client();
      const maria = await client();
      await booking(
        maria.id,
        '2026-11-01T09:00:00Z',
        TrafficSource.REFERRAL,
        anna.id,
      );
      await bus.drain();
      expect(
        await tx.client.findUniqueOrThrow({
          where: { id: maria.id },
          select: { referredById: true, referralRewardState: true },
        }),
      ).toEqual({ referredById: anna.id, referralRewardState: 'PENDING' });

      // A later booking with another referrer does not move it.
      await booking(
        maria.id,
        '2026-11-05T09:00:00Z',
        TrafficSource.REFERRAL,
        olga.id,
      );
      await bus.drain();
      expect(
        (await tx.client.findUniqueOrThrow({ where: { id: maria.id } }))
          .referredById,
      ).toBe(anna.id);
    });
  });
});
