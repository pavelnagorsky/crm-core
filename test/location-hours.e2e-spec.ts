import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient, StaffKind, StaffStatus } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { LocationHoursService } from '../src/modules/location/hours/services/location-hours.service.js';
import { StaffScheduleService } from '../src/modules/staff/services/staff-schedule.service.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Location hours on PostgreSQL (docs/resources-rental-tech.md, 4 and 9): the work rule over real rows, the writes
 * with their audit event, the table CHECKs and two edits of one week at once. All but the last run inside one
 * transaction that is rolled back; the last commits and deletes its brand.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const ACTOR = { name: 'e2e', role: AuditActorRole.SYSTEM };
const MONDAY = '2030-01-07';
const TUESDAY = '2030-01-08';

const cache = {
  enabled: false,
  getOrLoad: (_namespace: unknown, _key: unknown, load: () => unknown) => load(),
  invalidate: async () => undefined,
};

describe.skipIf(!url)('location hours on PostgreSQL', () => {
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
        { timeout: 60_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  }

  /** `tx` that runs nested `$transaction` calls on itself. */
  function onTransaction(tx: Prisma.TransactionClient) {
    return new Proxy(tx, {
      get: (target, key) =>
        key === '$transaction'
          ? (run: (inner: Prisma.TransactionClient) => unknown) => run(tx)
          : Reflect.get(target, key),
    });
  }

  function services(client: Prisma.TransactionClient | PrismaClient) {
    const published: unknown[] = [];
    const hours = new LocationHoursService(
      testDb(client),
      cache as never,
      {
        publish: async (_event: unknown, payload: unknown) => {
          published.push(payload);
        },
      } as never,
    );
    const schedule = new StaffScheduleService(
      testDb(client),
      cache as never,
      {} as never,
      hours,
      {} as never,
    );
    return { hours, schedule, published };
  }

  async function world(client: Prisma.TransactionClient | PrismaClient) {
    const brand = await client.brand.create({ data: { name: 'hours e2e' } });
    const location = await client.location.create({
      data: {
        brandId: brand.id,
        name: 'Клуб',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'UTC',
      },
    });
    const staff = (kind: StaffKind, name: string) =>
      client.staff.create({ data: { kind, locationId: location.id, name } });
    return {
      brandId: brand.id,
      locationId: location.id,
      anna: await staff(StaffKind.PERSON, 'Анна'),
      table: await staff(StaffKind.RESOURCE, 'Стол 1'),
    };
  }

  const shift = (staffId: string, date: string, startMinute: number, endMinute: number) => ({
    staffId,
    date: TimeUtils.dateOnly(date),
    startMinute,
    endMinute,
  });

  it('gives resources the location hours, own shifts first, and people only their shifts', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { locationId, anna, table } = await world(tx);
      const { hours, schedule } = services(onTransaction(tx));
      await hours.replaceWeek(
        locationId,
        [
          { weekday: 1, open: '12:00', close: '24:00' },
          { weekday: 2, open: '12:00', close: '24:00' },
        ],
        ACTOR,
      );
      await tx.staffShift.createMany({
        data: [shift(anna.id, MONDAY, 600, 1080), shift(table.id, TUESDAY, 600, 1380)],
      });

      const work = await schedule.effectiveShifts(
        locationId,
        MONDAY,
        TUESDAY,
        {},
      );

      expect(sortWork(work)).toEqual(
        sortWork([
          { staffId: anna.id, date: MONDAY, startMinute: 600, endMinute: 1080 },
          { staffId: table.id, date: MONDAY, startMinute: 720, endMinute: 1440 },
          { staffId: table.id, date: TUESDAY, startMinute: 600, endMinute: 1380 },
        ]),
      );
    });
  });

  it('closes the location for everyone on a special day, own shifts included', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { locationId, anna, table } = await world(tx);
      const { hours, schedule } = services(onTransaction(tx));
      await hours.replaceWeek(locationId, [{ weekday: 1, open: '12:00', close: '24:00' }], ACTOR);
      await tx.staffShift.createMany({
        data: [shift(anna.id, MONDAY, 600, 1080), shift(table.id, MONDAY, 600, 1080)],
      });
      await hours.createOverride(
        locationId,
        { dateFrom: MONDAY, dateTo: MONDAY, label: 'Санитарный день', days: [] },
        ACTOR,
      );

      expect(
        await schedule.effectiveShifts(locationId, MONDAY, MONDAY, {}),
      ).toEqual([]);
    });
  });

  it('opens resources by the newest special hours and skips archived ones', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { locationId, table } = await world(tx);
      const { hours, schedule } = services(onTransaction(tx));
      const allWeek = (open: string, close: string) =>
        [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, open, close }));
      await hours.createOverride(
        locationId,
        { dateFrom: '2030-01-01', dateTo: null, days: allWeek('10:00', '20:00') },
        ACTOR,
      );
      await hours.createOverride(
        locationId,
        { dateFrom: MONDAY, dateTo: MONDAY, days: allWeek('14:00', '18:00') },
        ACTOR,
      );

      expect(
        sortWork(
          await schedule.effectiveShifts(locationId, MONDAY, TUESDAY, {}),
        ),
      ).toEqual(
        sortWork([
          {
            staffId: table.id,
            date: MONDAY,
            startMinute: 840,
            endMinute: 1080,
          },
          {
            staffId: table.id,
            date: TUESDAY,
            startMinute: 600,
            endMinute: 1200,
          },
        ]),
      );

      await tx.staff.update({
        where: { id: table.id },
        data: { status: StaffStatus.INACTIVE },
      });
      expect(
        await schedule.effectiveShifts(locationId, MONDAY, TUESDAY, {}),
      ).toEqual([]);
    });
  });

  it('writes, edits and removes special hours with the audit payload and public window', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { locationId } = await world(tx);
      const { hours, published } = services(onTransaction(tx));
      const created = await hours.createOverride(
        locationId,
        {
          dateFrom: MONDAY,
          dateTo: TUESDAY,
          label: 'Праздники',
          days: [{ weekday: 1, open: '10:00', close: '16:00' }],
        },
        ACTOR,
      );
      const updated = await hours.updateOverride(
        locationId,
        created.id,
        { dateFrom: MONDAY, dateTo: TUESDAY, label: 'Праздники', days: [] },
        ACTOR,
      );
      expect(updated.days).toEqual([]);

      expect(await hours.publicHours(locationId, '2030-01-01', '2030-01-06')).toEqual({
        week: [],
        overrides: [],
      });
      expect(await hours.publicHours(locationId, '2030-01-08', '2030-01-20')).toEqual({
        week: [],
        overrides: [{ dateFrom: MONDAY, dateTo: TUESDAY, days: [] }],
      });

      await hours.deleteOverride(locationId, created.id, ACTOR);
      expect(
        (await inTransaction(tx, () => hours.read(locationId))).overrides,
      ).toEqual([]);
      expect(published).toHaveLength(3);
      expect(published[2]).toMatchObject({
        audit: {
          eventType: 'LOCATION_HOURS_UPDATED',
          payload: {
            override: {
              before: { dateFrom: MONDAY, dateTo: TUESDAY, label: 'Праздники', closed: true },
              after: null,
            },
          },
        },
      });

      await expect(
        hours.deleteOverride(locationId, created.id, ACTOR),
      ).rejects.toMatchObject({ errorCode: 'LOCATION_HOURS_OVERRIDE_NOT_FOUND' });
    });
  });

  it.each([
    ['a day that ends before it opens', `INSERT INTO "LocationHoursDay" ("locationId", "weekday", "openMinute", "closeMinute") VALUES ($1, 1, 600, 600)`],
    ['a day past midnight', `INSERT INTO "LocationHoursDay" ("locationId", "weekday", "openMinute", "closeMinute") VALUES ($1, 1, 600, 1441)`],
    ['an eighth weekday', `INSERT INTO "LocationHoursDay" ("locationId", "weekday", "openMinute", "closeMinute") VALUES ($1, 8, 600, 700)`],
    ['special hours that end before they start', `INSERT INTO "LocationHoursOverride" ("id", "locationId", "dateFrom", "dateTo") VALUES (gen_random_uuid()::text, $1, '2030-01-08', '2030-01-07')`],
    ['a shift past midnight', `INSERT INTO "StaffShift" ("id", "staffId", "date", "startMinute", "endMinute", "updatedAt") SELECT gen_random_uuid()::text, "id", '2030-01-07', 600, 1441, now() FROM "Staff" WHERE "locationId" = $1 LIMIT 1`],
  ])('the database refuses %s', async (_name, sql) => {
    await inRolledBackTransaction(async (tx) => {
      const { locationId } = await world(tx);
      await expect(tx.$executeRawUnsafe(sql, locationId)).rejects.toThrow(/check constraint/i);
    });
  });

  it('keeps one whole week when two edits of it run at once', async () => {
    const { brandId, locationId } = await world(db);
    try {
      const { hours } = services(db);
      const week = (open: string) =>
        [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, open, close: '22:00' }));
      await Promise.all([
        hours.replaceWeek(locationId, week('09:00'), ACTOR),
        hours.replaceWeek(locationId, week('11:00'), ACTOR),
      ]);

      const saved = await inTransaction(db, () => hours.read(locationId));
      expect(saved.week).toHaveLength(7);
      expect(new Set(saved.week.map((day) => day.openMinute)).size).toBe(1);
    } finally {
      await db.brand.delete({ where: { id: brandId } });
    }
  });
});

function sortWork<T extends { staffId: string; date: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) =>
    a.date === b.date ? a.staffId.localeCompare(b.staffId) : a.date.localeCompare(b.date),
  );
}
