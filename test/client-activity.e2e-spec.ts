import { Logger } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  OrderItemStatus,
  OrderItemType,
  OrderStatus,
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
import { ClientBookingStatsService } from '../src/modules/bookings/aggregates/services/client-booking-stats.service.js';
import { BookingChange } from '../src/modules/bookings/enums/booking-change.enum.js';
import {
  BookingCompleted,
  BookingUpdated,
} from '../src/modules/bookings/events/booking.events.js';
import { ClientActivitySegment } from '../src/modules/clients/enums/client-activity-segment.enum.js';
import { ClientSearchOrderBy } from '../src/modules/clients/enums/client-search-order-by.enum.js';
import { ClientSegment } from '../src/modules/clients/enums/client-segment.enum.js';
import { ClientPhoneReach } from '../src/modules/clients/finder/interfaces/client-phone-reach.interface.js';
import { ClientFinderService } from '../src/modules/clients/finder/services/client-finder.service.js';
import { ClientActivityService } from '../src/modules/clients/services/client-activity.service.js';
import { ClientListService } from '../src/modules/clients/services/client-list.service.js';
import { ClientActivitySubscriber } from '../src/modules/clients/subscribers/client-activity.subscriber.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import { DomainEventTestBus } from '../src/modules/domain-events/testing/domain-event-test-bus.js';
import { LocationService } from '../src/modules/location/services/location.service.js';
import { ClientOrderStatsService } from '../src/modules/orders/aggregates/services/client-order-stats.service.js';
import {
  OrderCreated,
  OrderDeleted,
} from '../src/modules/orders/events/order.events.js';
import { OrderDirection } from '../src/shared/enums/order-direction.enum.js';

/**
 * The client activity read model (docs/ux-redesign-plan.md, R2/K1) and the client list on top of
 * it (K2) against a real PostgreSQL. Visit and sale events run through `ClientActivitySubscriber`
 * with `DomainEventTestBus`; the segments are the SQL CASE of the list. Needs a migrated database
 * in TEST_DATABASE_URL; everything runs in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const actor = { name: 'Ольга', role: AuditActorRole.OWNER };
/** The day segments are counted on; visits are seeded around it. */
const TODAY = '2026-11-20';

describe.skipIf(!url)('Client activity read model on PostgreSQL', () => {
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
        { timeout: 60_000 },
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
    // Only locales and currencies of locations are read.
    const locations = new LocationService(
      testDb(inTx),
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const bookingStats = new ClientBookingStatsService(testDb(inTx), locations);
    const orderStats = new ClientOrderStatsService(
      testDb(inTx),
      bookingStats,
      locations,
    );
    const activity = new ClientActivityService(
      testDb(inTx),
      bookingStats,
      orderStats,
    );
    const list = new ClientListService(testDb(inTx), bookingStats);
    const publisher = new DomainEventPublisher({} as never, testDb(db));
    const bus = new DomainEventTestBus(tx, [
      new ClientActivitySubscriber(
        testDb(inTx),
        new ClientAcquisitionReadService(testDb(inTx)),
        orderStats,
        activity,
      ),
    ]);

    const brand = await tx.brand.create({
      data: { name: 'client-activity e2e' },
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
    const anna = await tx.staff.create({
      data: { kind: 'PERSON', locationId: location.id, name: 'Anna' },
    });
    const service = await tx.service.create({
      data: {
        performerKind: 'PERSON',
        durationMode: 'FIXED',
        locationId: location.id,
        title: 'Стрижка',
        price: 40,
        durationMinutes: 60,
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
          phone: `+37529200${String(counter).padStart(4, '0')}`,
          ...data,
        },
      });
    };

    /** A visit of one 40 BYN service with Anna, at noon of the Minsk day. */
    const visit = async (
      clientId: string,
      day: string,
      status: BookingStatus = BookingStatus.COMPLETED,
    ) => {
      const startAt = new Date(`${day}T09:00:00.000Z`);
      const endAt = new Date(startAt.getTime() + 3_600_000);
      const created = await tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId,
          startAt,
          endAt,
          status,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Maria',
          clientLastName: 'Test',
        },
      });
      await tx.bookingItem.create({
        data: {
          staffKind: 'PERSON',
          bookingId: created.id,
          locationId: location.id,
          serviceId: service.id,
          staffId: anna.id,
          sortOrder: 0,
          startAt,
          endAt,
          stage: 0,
          serviceTitle: service.title,
          serviceDuration: 60,
          basePrice: 40,
          staffPrice: 40,
          listPrice: 40,
          discountTotal: 0,
          chargedPrice: 40,
          staffName: anna.name,
        },
      });
      return created;
    };

    /** A standalone sale of one 30 BYN product. */
    const sale = async (clientId: string, day: string) => {
      const occurredAt = new Date(`${day}T09:00:00.000Z`);
      const order = await tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId,
          currency: 'BYN',
          status: OrderStatus.ACTIVE,
          occurredAt,
          createdByName: 'e2e',
        },
      });
      await tx.orderItem.create({
        data: {
          orderId: order.id,
          locationId: location.id,
          type: OrderItemType.PRODUCT,
          status: OrderItemStatus.CONFIRMED,
          title: 'Шампунь',
          unit: 'PIECE',
          quantity: 1,
          baseUnitPrice: 30,
          listUnitPrice: 30,
          unitPrice: 30,
          lineSubtotal: 30,
          lineTotal: 30,
          occurredAt,
        },
      });
      return order;
    };

    const publishBooking = (
      type: typeof BookingCompleted,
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
            after: {
              status: BookingStatus.COMPLETED,
              startAt: '2026-12-10T10:00:00.000Z',
              endAt: '2026-12-10T11:00:00.000Z',
              staffIds: [],
              serviceIds: [],
              groupSessionId: null,
              partySize: 1,
              servicesTotal: '0.00',
            },
            ...data,
          },
        }),
      );
    const publishOrder = (
      type: typeof OrderCreated,
      orderId: string,
      clientId: string | null,
    ) =>
      inTransaction(tx, () =>
        publisher.publish(type, {
          brandId: brand.id,
          locationId: location.id,
          actor,
          subject: { type: AuditEntity.ORDER, id: orderId },
          data: { orderId, clientId },
        }),
      );

    const state = async (clientId: string) => ({
      activity: await tx.clientActivity.findUnique({ where: { clientId } }),
      spend: (
        await tx.clientSpend.findMany({
          where: { clientId },
          orderBy: { currency: 'asc' },
        })
      ).map((row) => [row.currency, row.total.toFixed(2)]),
    });

    return {
      finder: new ClientFinderService(inTx, bookingStats),
      location,
      anna,
      brand,
      bus,
      activity,
      list,
      client,
      visit,
      sale,
      publishBooking,
      publishOrder,
      state,
    };
  }

  it('a completed visit and a sale fill the activity and the spend of the client', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, client, visit, sale, publishBooking, publishOrder, state } =
        await world(tx);
      const maria = await client();
      const booking = await visit(maria.id, '2026-11-01');
      await publishBooking(BookingCompleted, booking.id);
      const order = await sale(maria.id, '2026-11-02');
      await publishOrder(OrderCreated, order.id, maria.id);

      await bus.drain();

      const { activity, spend } = await state(maria.id);
      expect(activity).toMatchObject({
        visitsCount: 1,
        lastVisitAt: booking.startAt,
        lastVisitDay: new Date('2026-11-01T00:00:00.000Z'),
        firstVisitDay: new Date('2026-11-01T00:00:00.000Z'),
        lastStaffName: 'Anna',
        avgIntervalDays: null,
        sleepingFrom: new Date('2026-12-31T00:00:00.000Z'),
        goneFrom: new Date('2027-04-30T00:00:00.000Z'),
        nextBookingAt: null,
      });
      expect(spend).toEqual([['BYN', '70.00']]);
    });
  });

  it('moving a visit to another client recounts both clients', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, client, visit, publishBooking, state } = await world(tx);
      const maria = await client();
      const olga = await client();
      const booking = await visit(maria.id, '2026-11-01');
      await publishBooking(BookingCompleted, booking.id);
      await bus.drain();

      await tx.booking.update({
        where: { id: booking.id },
        data: { clientId: olga.id },
      });
      await publishBooking(BookingUpdated as never, booking.id, {
        before: {
          status: BookingStatus.COMPLETED,
          startAt: booking.startAt.toISOString(),
          endAt: booking.endAt.toISOString(),
          staffIds: [],
          serviceIds: [],
          groupSessionId: null,
          partySize: 1,
          clientId: maria.id,
        },
        changed: [BookingChange.CLIENT],
      });
      await bus.drain();

      expect(await state(maria.id)).toMatchObject({
        activity: { visitsCount: 0, lastVisitAt: null, sleepingFrom: null },
        spend: [],
      });
      expect(await state(olga.id)).toMatchObject({
        activity: { visitsCount: 1, lastVisitAt: booking.startAt },
        spend: [['BYN', '40.00']],
      });
    });
  });

  it('a deleted draft sale takes its money away from the client it belonged to', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { bus, client, sale, publishOrder, state } = await world(tx);
      const maria = await client();
      const order = await sale(maria.id, '2026-11-02');
      await publishOrder(OrderCreated, order.id, maria.id);
      await bus.drain();
      expect((await state(maria.id)).spend).toEqual([['BYN', '30.00']]);

      await tx.orderItem.deleteMany({ where: { orderId: order.id } });
      await tx.order.delete({ where: { id: order.id } });
      // The order row is gone: only the event data names the client.
      await publishOrder(OrderDeleted, order.id, maria.id);
      await bus.drain();

      expect((await state(maria.id)).spend).toEqual([]);
    });
  });

  it('the list counts every tab on one day and filters by segment', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { brand, activity, list, client, visit } = await world(tx);
      const regular = await client({ firstName: 'Regular' });
      for (const day of [
        '2026-09-17',
        '2026-10-01',
        '2026-10-15',
        '2026-10-29',
      ])
        await visit(regular.id, day);
      const fresh = await client({ firstName: 'Fresh' });
      await visit(fresh.id, '2026-11-10');
      // Three days in a row and a pause: sleeping by the dates, but still new.
      const quick = await client({ firstName: 'Quick' });
      for (const day of ['2026-11-01', '2026-11-02', '2026-11-03'])
        await visit(quick.id, day);
      const once = await client({ firstName: 'Once' });
      await visit(once.id, '2026-10-10');
      const sleeping = await client({ firstName: 'Sleeping' });
      await visit(sleeping.id, '2026-09-01');
      // Sleeping by the dates, but the booking ahead keeps the client out of the tab.
      const booked = await client({ firstName: 'Booked' });
      await visit(booked.id, '2026-09-01');
      await visit(booked.id, '2027-06-01', BookingStatus.CONFIRMED);
      const gone = await client({ firstName: 'Gone' });
      await visit(gone.id, '2026-04-01');
      const birthday = await client({
        firstName: 'Birthday',
        birthDate: new Date('1990-11-24T00:00:00.000Z'),
        birthMonthDay: 1124,
      });
      // Imported clients are never new.
      const imported = await client({
        firstName: 'Imported',
        importedAt: new Date('2026-11-01T00:00:00.000Z'),
      });
      await visit(imported.id, '2026-11-12');
      // Imported and not seen yet: in «Без визитов» and counted apart.
      await client({
        firstName: 'Moved',
        importedAt: new Date('2026-11-01T00:00:00.000Z'),
      });

      await activity.syncBrand(brand.id);

      expect(await list.segmentCounts(brand.id, { today: TODAY })).toEqual({
        all: 10,
        new: 2,
        regular: 1,
        oneTime: 3,
        sleeping: 1,
        gone: 1,
        birthdaysWeek: 1,
        birthdaysMonth: 1,
        noVisits: 2,
        importedNoVisits: 1,
      });

      const segmentOf = async (segment: ClientSegment) =>
        (await list.page(brand.id, { segment, today: TODAY }, 1, 20)).items.map(
          (entry) => entry.client.firstName,
        );
      expect(await segmentOf(ClientSegment.SLEEPING)).toEqual(['Sleeping']);
      expect(await segmentOf(ClientSegment.GONE)).toEqual(['Gone']);
      expect((await segmentOf(ClientSegment.NEW)).sort()).toEqual([
        'Fresh',
        'Quick',
      ]);
      expect(await segmentOf(ClientSegment.REGULAR)).toEqual(['Regular']);
      expect(await segmentOf(ClientSegment.BIRTHDAYS)).toEqual(['Birthday']);
      expect((await segmentOf(ClientSegment.NO_VISITS)).sort()).toEqual([
        'Birthday',
        'Moved',
      ]);

      const byVisits = await list.page(
        brand.id,
        {
          today: TODAY,
          currency: 'BYN',
          orderBy: ClientSearchOrderBy.VISITS,
          orderDirection: OrderDirection.DESC,
        },
        1,
        3,
      );
      expect(byVisits.totalItems).toBe(10);
      expect(byVisits.items[0]).toMatchObject({
        client: { firstName: 'Regular' },
        segment: ClientActivitySegment.REGULAR,
        activity: { visitsCount: 4 },
      });
      expect(byVisits.items[0].spend?.total.toFixed(2)).toBe('160.00');

      const [bookedEntry] = (
        await list.page(brand.id, { search: 'Booked', today: TODAY }, 1, 20)
      ).items;
      expect(bookedEntry.segment).toBe(ClientActivitySegment.ONE_TIME);
      expect(bookedEntry.activity?.nextBookingAt).not.toBeNull();
    });
  });

  it('finds a client in the bot and gives no number the person may not see', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { finder, brand, location, anna, client, visit } = await world(tx);
      const named = (firstName: string, lastName: string, phone: string) =>
        client({ firstName, lastName, phone });
      const mine = await named('Алёна', 'Петрова-Рудая', '+375291234567');
      const other = await named('Анна', 'Алексеева', '+375297654321');
      const cancelled = await named('Анна', 'Рудакова', '+375291114321');
      await named('Инна', 'Кананова', '+375290000000');
      await client({ notes: 'Анна, 7654321', email: 'anna@example.com' });
      await visit(mine.id, '2026-11-10');
      await visit(cancelled.id, '2026-11-11', BookingStatus.CANCELLED);
      await visit(other.id, TODAY, BookingStatus.CONFIRMED);
      await tx.bookingItem.updateMany({
        where: { booking: { clientId: other.id } },
        data: {
          staffId: (
            await tx.staff.create({
              data: { kind: 'PERSON', locationId: location.id, name: 'Olga' },
            })
          ).id,
        },
      });
      const master = { all: false, locationIds: [], staffIds: [anna.id] };
      const find = async (query: string, reach: ClientPhoneReach = master) =>
        (
          await finder.find({
            brandId: brand.id,
            query,
            reach,
            locationIds: [location.id],
            timezone: 'Europe/Minsk',
            now: new Date(`${TODAY}T08:00:00Z`),
            page: 1,
            pageSize: 5,
          })
        ).items.map(({ id, phone }) => [id, phone.text]);

      // The client of today first; the start of a word only, no notes and emails.
      expect(await find('анна')).toEqual([
        [other.id, '···-43-21'],
        [cancelled.id, '···-43-21'],
      ]);
      expect(await find('рудая ален')).toEqual([
        [mine.id, '+375 29 123-45-67'],
      ]);
      // The last four digits and a whole number find anyone, a part only the person's own clients.
      expect((await find('43-21')).map(([id]) => id).sort()).toEqual(
        [other.id, cancelled.id].sort(),
      );
      expect(await find('8 (029) 765-43-21')).toEqual([
        [other.id, '···-43-21'],
      ]);
      expect(await find('654')).toEqual([]);
      expect(await find('76543')).toEqual([]);
      expect(await find('23456')).toEqual([[mine.id, '+375 29 123-45-67']]);
      expect(await find('%')).toEqual([]);
      expect(await find('()')).toEqual([]);
      const administrator = {
        all: false,
        locationIds: [location.id],
        staffIds: [],
      };
      expect(await find('111 43 21', administrator)).toEqual([
        [cancelled.id, '+375 29 111-43-21'],
      ]);
      expect(
        await find('291', { ...administrator, staffIds: [anna.id] }),
      ).toEqual([
        [cancelled.id, '+375 29 111-43-21'],
        [mine.id, '+375 29 123-45-67'],
      ]);
      expect(await find('Алена - Петрова')).toEqual([
        [mine.id, '+375 29 123-45-67'],
      ]);
      const nobody = { all: false, locationIds: [], staffIds: [] };
      expect(await find('4567', nobody)).toEqual([[mine.id, '···-45-67']]);
    });
  });
});
