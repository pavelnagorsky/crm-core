import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  Prisma,
  PrismaClient,
  StaffKind,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { BookingsAggregatesService } from '../src/modules/bookings/aggregates/services/bookings-aggregates.service.js';
import { ClientBookingStatsService } from '../src/modules/bookings/aggregates/services/client-booking-stats.service.js';
import { ClientVisitReadService } from '../src/modules/bookings/aggregates/services/client-visit-read.service.js';

/**
 * A resource is invisible in the reports about people (docs/resources-rental-tech.md, 3.3 and 9.11): one data set
 * with a person and a resource with completed visits, one case per place. A failing case names the place; a new
 * report about people adds a row. Runs in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');

describe.skipIf(!url)('resource invisible in reports about people', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  afterAll(() => db.$disconnect());

  async function world(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'resource e2e' } });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'Клуб',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'UTC',
      },
    });
    const service = (performerKind: StaffKind, title: string) =>
      tx.service.create({
        data: {
          locationId: location.id,
          performerKind,
          durationMode: 'FIXED',
          title,
          price: 30,
          durationMinutes: 60,
        },
      });
    const massage = await service(StaffKind.PERSON, 'Массаж');
    const pool = await service(StaffKind.RESOURCE, 'Пул');
    const anna = await tx.staff.create({
      data: { kind: StaffKind.PERSON, locationId: location.id, name: 'Анна' },
    });
    const table = await tx.staff.create({
      data: {
        kind: StaffKind.RESOURCE,
        locationId: location.id,
        name: 'Пул 1',
      },
    });
    const client = await tx.client.create({
      data: {
        brandId: brand.id,
        firstName: 'Мария',
        lastName: 'Test',
        phone: '+375290009901',
      },
    });
    let number = 990_000_000;
    const visit = async (
      startAt: Date,
      lines: Array<{
        staff: { id: string; name: string; kind: StaffKind };
        service: { id: string; title: string };
      }>,
    ) => {
      const endAt = new Date(startAt.getTime() + 3_600_000);
      await tx.booking.create({
        data: {
          number: (number += 1),
          locationId: location.id,
          clientId: client.id,
          startAt,
          endAt,
          status: BookingStatus.COMPLETED,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Мария',
          clientLastName: 'Test',
          items: {
            create: lines.map((line, index) => ({
              locationId: location.id,
              serviceId: line.service.id,
              staffId: line.staff.id,
              staffKind: line.staff.kind,
              staffName: line.staff.name,
              sortOrder: index,
              stage: 0,
              startAt,
              endAt,
              serviceTitle: line.service.title,
              serviceDuration: 60,
              basePrice: 30,
              staffPrice: 30,
              listPrice: 30,
              discountTotal: 0,
              chargedPrice: 30,
            })),
          },
        },
      });
    };
    const day = (n: number) => new Date(Date.UTC(2026, 10, n, 10));
    // The person first, then a mixed visit with the table on line 0, then a visit only on the table.
    await visit(day(2), [{ staff: anna, service: massage }]);
    await visit(day(9), [
      { staff: table, service: pool },
      { staff: anna, service: massage },
    ]);
    await visit(day(16), [{ staff: table, service: pool }]);
    await visit(day(17), [{ staff: table, service: pool }]);
    return {
      locationId: location.id,
      clientId: client.id,
      anna,
      table,
      range: {
        locationIds: [location.id],
        from: day(1),
        to: day(30),
      },
    };
  }

  type World = Awaited<ReturnType<typeof world>>;

  /** Each place returns the staff ids it shows: the table must never be among them, Anna always. */
  const places: Array<{
    place: string;
    shown: (
      tx: Prisma.TransactionClient,
      w: World,
    ) => Promise<Array<string | null>>;
  }> = [
    {
      place: 'last master of the client (list, export, ClientActivity)',
      shown: async (tx, w) => [
        (
          await inTransaction(tx, () =>
            stats(tx).activitySnapshot(w.clientId, new Date()),
          )
        ).lastStaffId,
      ],
    },
    {
      place: 'favourite master in the client card',
      shown: async (tx, w) => [
        (
          await inTransaction(tx, () =>
            stats(tx).activitySnapshot(w.clientId, new Date()),
          )
        ).favouriteStaffId,
      ],
    },
    {
      place: 'masters in the client card (topStaff)',
      shown: async (tx, w) =>
        (await stats(tx).topStaff(w.clientId)).map((row) => row.id),
    },
    {
      place: 'client filter «Обслуживал»',
      shown: async (tx, w) => {
        const served = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT ${w.anna.id} AS id WHERE ${w.clientId} IN (${stats(tx).clientIdsServedBySql([w.anna.id])})
          UNION ALL
          SELECT ${w.table.id} AS id WHERE ${w.clientId} IN (${stats(tx).clientIdsServedBySql([w.table.id])})`;
        return served.map((row) => row.id);
      },
    },
    {
      place: 'mailing audience by staff',
      shown: async (tx, w) => {
        const visits = new ClientVisitReadService(testDb(tx));
        const shown: string[] = [];
        for (const staff of [w.anna, w.table])
          if (
            (await visits.clientsServedBy([w.locationId], [staff.id])).has(
              w.clientId,
            )
          )
            shown.push(staff.id);
        return shown;
      },
    },
    {
      place: 'staff analytics: visits by staff',
      shown: async (tx, w) =>
        (await aggregates(tx).countByStaff(w.range)).map((row) => row.staffId),
    },
    {
      place: 'staff analytics: service revenue by staff',
      shown: async (tx, w) =>
        (await aggregates(tx).serviceRevenueByStaff(w.range)).map(
          (row) => row.staffId,
        ),
    },
    {
      place: 'staff analytics: performance',
      shown: async (tx, w) =>
        (await aggregates(tx).staffPerformance(w.range)).map(
          (row) => row.staffId,
        ),
    },
  ];

  const stats = (tx: Prisma.TransactionClient) =>
    new ClientBookingStatsService(testDb(tx), {
      getLocale: async () => ({ timezone: 'UTC', currency: 'BYN' }),
    } as never);
  const aggregates = (tx: Prisma.TransactionClient) =>
    new BookingsAggregatesService(testDb(tx));

  it.each(places)('$place', async ({ shown }) => {
    await db
      .$transaction(
        async (tx) => {
          const w = await world(tx);
          const ids = await shown(tx, w);
          expect(ids).toContain(w.anna.id);
          expect(ids).not.toContain(w.table.id);
          throw ROLLBACK;
        },
        { timeout: 60_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  });
});
