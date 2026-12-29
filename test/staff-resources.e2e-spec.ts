import { HttpStatus } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  Prisma,
  PrismaClient,
  ServiceStatus,
  StaffKind,
  StaffStatus,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { locationTerms } from '../src/modules/location/terms/rules/location-terms.rules.js';
import { StaffCreationService } from '../src/modules/staff/services/staff-creation.service.js';
import { StaffSeatsService } from '../src/modules/staff/services/staff-seats.service.js';
import { StaffService } from '../src/modules/staff/services/staff.service.js';
import { AppException } from '../src/shared/exceptions/app.exception.js';
import { ErrorCode } from '../src/shared/validation/error-codes.enum.js';

/**
 * Resources on PostgreSQL (docs/resources-rental-tech.md, 3.1): several at once with numbers after the taken ones,
 * default services, plan seats taken only by cards with services. StaffService runs inside one transaction that is
 * rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const ACTOR = { name: 'e2e', role: AuditActorRole.SYSTEM };

describe.skipIf(!url)('resources on PostgreSQL', () => {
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

  /** Staff services on the open transaction, with a plan of `seats` cards with services. */
  function staffService(
    tx: Prisma.TransactionClient,
    brandId: string,
    seats: number,
  ) {
    const database = new Proxy(tx, {
      get: (target, key) =>
        key === '$transaction'
          ? (run: (inner: Prisma.TransactionClient) => unknown) => run(tx)
          : Reflect.get(target, key),
    });
    const billing = {
      assertUsageIncreaseAllowed: async (
        _brandId: string,
        _resource: unknown,
        count: () => Promise<number>,
      ) => {
        if ((await count()) + 1 > seats)
          throw new AppException(
            ErrorCode.PLAN_STAFF_LIMIT_REACHED,
            HttpStatus.FORBIDDEN,
          );
      },
    };
    const locations = {
      findById: async () => ({ brandId }),
      getTerms: async () =>
        locationTerms({
          businessType: 'BILLIARDS',
          personTerm: null,
          resourceTerm: null,
        }),
    };
    const publisher = { publish: vi.fn() };
    const cache = { invalidate: vi.fn() };
    const seatsService = new StaffSeatsService(
      testDb(database),
      billing as never,
    );
    const staff = new StaffService(
      testDb(database),
      publisher as never,
      locations as never,
      { lockBrand: vi.fn() } as never,
      {} as never,
      cache as never,
      seatsService,
    );
    const creation = new StaffCreationService(
      testDb(database),
      publisher as never,
      locations as never,
      cache as never,
      {
        findServiceIdsByFilter: async (
          locationId: string,
          filter: { status: ServiceStatus; performerKind: StaffKind },
        ) =>
          (
            await tx.service.findMany({
              where: { locationId, ...filter },
              select: { id: true },
            })
          ).map((row) => row.id),
      } as never,
      seatsService,
    );
    // Cards are created by StaffCreationService and edited by StaffService.
    return Object.assign(staff, {
      create: creation.create.bind(creation),
      assignAllResources: creation.assignAllResources.bind(creation),
    });
  }

  async function world(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'resources e2e' } });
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
          price: 20,
          durationMinutes: 60,
          status: ServiceStatus.ACTIVE,
        },
      });
    return {
      brandId: brand.id,
      locationId: location.id,
      pool: await service(StaffKind.RESOURCE, 'Пул'),
      russian: await service(StaffKind.RESOURCE, 'Русский бильярд'),
      haircut: await service(StaffKind.PERSON, 'Стрижка'),
    };
  }

  async function servicesOf(tx: Prisma.TransactionClient, staffId: string) {
    const rows = await tx.staffService.findMany({
      where: { staffId },
      select: { serviceId: true },
    });
    return rows.map((row) => row.serviceId).sort();
  }

  it('gives the first resource every active service of resources', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const [first] = await staffService(tx, w.brandId, 10).create(
        w.locationId,
        { kind: StaffKind.RESOURCE, name: 'Стол' },
        ACTOR,
      );
      expect(first.name).toBe('Стол');
      expect(await servicesOf(tx, first.id)).toEqual(
        [w.pool.id, w.russian.id].sort(),
      );
    });
  });

  it('numbers several resources after the taken ones with the services of the same name', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const staff = staffService(tx, w.brandId, 10);
      const [pool1] = await staff.create(
        w.locationId,
        { kind: StaffKind.RESOURCE, name: 'Пул 1', serviceIds: [w.pool.id] },
        ACTOR,
      );
      await staff.create(
        w.locationId,
        {
          kind: StaffKind.RESOURCE,
          name: 'Русский',
          serviceIds: [w.russian.id],
        },
        ACTOR,
      );
      const added = await staff.create(
        w.locationId,
        { kind: StaffKind.RESOURCE, name: 'Пул', count: 3 },
        ACTOR,
      );
      expect(pool1.name).toBe('Пул 1');
      expect(added.map((member) => member.name)).toEqual([
        'Пул 2',
        'Пул 3',
        'Пул 4',
      ]);
      for (const member of added)
        expect(await servicesOf(tx, member.id)).toEqual([w.pool.id]);
    });
  });

  it('refuses a service of people for a resource as 409', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      await expect(
        staffService(tx, w.brandId, 10).create(
          w.locationId,
          {
            kind: StaffKind.RESOURCE,
            name: 'Пул',
            serviceIds: [w.haircut.id],
          },
          ACTOR,
        ),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.SERVICE_PERFORMER_KIND_MISMATCH.code,
      });
    });
  });

  it('takes plan seats only for cards with services', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const staff = staffService(tx, w.brandId, 2);
      await staff.create(
        w.locationId,
        { kind: StaffKind.RESOURCE, name: 'Пул', count: 2 },
        ACTOR,
      );
      await expect(
        staff.create(
          w.locationId,
          { kind: StaffKind.RESOURCE, name: 'Пул' },
          ACTOR,
        ),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.PLAN_STAFF_LIMIT_REACHED.code,
      });
      const [admin] = await staff.create(
        w.locationId,
        { kind: StaffKind.PERSON, name: 'Администратор' },
        ACTOR,
      );
      expect(admin.status).toBe(StaffStatus.ACTIVE);
    });
  });

  it('takes a seat when one update activates a card and gives it services', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const staff = staffService(tx, w.brandId, 2);
      await staff.create(
        w.locationId,
        { kind: StaffKind.RESOURCE, name: 'Пул', count: 2 },
        ACTOR,
      );
      const [admin] = await staff.create(
        w.locationId,
        { kind: StaffKind.PERSON, name: 'Администратор' },
        ACTOR,
      );
      await tx.staff.update({
        where: { id: admin.id },
        data: { status: StaffStatus.INACTIVE },
      });
      await expect(
        staff.update(
          w.locationId,
          admin.id,
          { status: StaffStatus.ACTIVE, serviceIds: [w.haircut.id] },
          ACTOR,
        ),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.PLAN_STAFF_LIMIT_REACHED.code,
      });
    });
  });

  it('refuses several people at once', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      await expect(
        staffService(tx, w.brandId, 10).create(
          w.locationId,
          { kind: StaffKind.PERSON, name: 'Анна', count: 2 },
          ACTOR,
        ),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.STAFF_PERSON_COUNT.code,
      });
    });
  });

  it('gives a new service of resources to every active resource', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const staff = staffService(tx, w.brandId, 10);
      const tables = await staff.create(
        w.locationId,
        { kind: StaffKind.RESOURCE, name: 'Стол', count: 2 },
        ACTOR,
      );
      const snooker = await tx.service.create({
        data: {
          locationId: w.locationId,
          durationMode: 'FIXED',
          performerKind: StaffKind.RESOURCE,
          title: 'Снукер',
          price: 30,
          durationMinutes: 60,
        },
      });
      expect(
        await inTransaction(tx, () =>
          staff.assignAllResources(w.locationId, snooker.id),
        ),
      ).toBe(2);
      for (const table of tables)
        expect(await servicesOf(tx, table.id)).toContain(snooker.id);
    });
  });
});
