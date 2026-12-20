import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient, ServiceKind, StaffKind } from '@prisma/client';
import { mapPerformerKindMismatch } from '../src/modules/staff/utils/performer-kind-mismatch.js';
import { AppException } from '../src/shared/exceptions/app.exception.js';
import { ErrorCode } from '../src/shared/validation/error-codes.enum.js';

/**
 * Database invariants of the performer kind (docs/resources-rental-tech.md, section 2): the kind of a card and of a
 * service never changes, a service is assigned only to performers of its kind, a resource has no person fields.
 * Every case runs in its own transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');

describe.skipIf(!url)('performer kind invariants on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  afterAll(() => db.$disconnect());

  /** Runs the case, returns the error it threw (null when none) and rolls everything back. */
  async function failureOf(
    run: (tx: Prisma.TransactionClient, world: World) => Promise<unknown>,
  ): Promise<unknown> {
    let failure: unknown = null;
    await db
      .$transaction(
        async (tx) => {
          const seeded = await world(tx);
          try {
            await run(tx, seeded);
          } catch (error) {
            failure = error;
          }
          throw ROLLBACK;
        },
        { timeout: 60_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK && failure === null) throw error;
      });
    return failure;
  }

  type World = Awaited<ReturnType<typeof world>>;

  async function world(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({
      data: { name: 'staff-kind e2e' },
    });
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
          price: 40,
          durationMinutes: 60,
        },
      });
    const haircut = await service(StaffKind.PERSON, 'Стрижка');
    const pool = await service(StaffKind.RESOURCE, 'Пул');
    const anna = await tx.staff.create({
      data: { kind: StaffKind.PERSON, locationId: location.id, name: 'Anna' },
    });
    const table = await tx.staff.create({
      data: {
        kind: StaffKind.RESOURCE,
        locationId: location.id,
        name: 'Пул 1',
      },
    });
    return { haircut, pool, anna, table };
  }

  it('keeps the kind of a card', async () => {
    const failure = await failureOf((tx, { anna }) =>
      tx.staff.update({
        where: { id: anna.id },
        data: { kind: StaffKind.RESOURCE },
      }),
    );
    expect(String(failure)).toContain('Staff.kind never changes');
  });

  it('keeps the performer kind of a service', async () => {
    const failure = await failureOf((tx, { haircut }) =>
      tx.service.update({
        where: { id: haircut.id },
        data: { performerKind: StaffKind.RESOURCE },
      }),
    );
    expect(String(failure)).toContain('Service.performerKind never changes');
  });

  it('keeps a service individual or group', async () => {
    const failure = await failureOf((tx, { haircut }) =>
      tx.service.update({
        where: { id: haircut.id },
        data: { kind: ServiceKind.GROUP, groupSeats: 12, seatsPerBooking: 1 },
      }),
    );
    expect(String(failure)).toContain('Service.kind never changes');
  });

  it('gives seats to a group service of people only', async () => {
    const group = (
      tx: Prisma.TransactionClient,
      locationId: string,
      over: Partial<Prisma.ServiceUncheckedCreateInput>,
    ) =>
      tx.service.create({
        data: {
          locationId,
          performerKind: StaffKind.PERSON,
          durationMode: 'FIXED',
          kind: ServiceKind.GROUP,
          groupSeats: 12,
          seatsPerBooking: 1,
          title: 'Йога',
          price: 25,
          durationMinutes: 60,
          ...over,
        },
      });
    expect(
      await failureOf((tx, { haircut }) => group(tx, haircut.locationId, {})),
    ).toBeNull();
    for (const over of [
      { groupSeats: null },
      { seatsPerBooking: null },
      { maxPartySize: 2 },
      { performerKind: StaffKind.RESOURCE },
      { kind: ServiceKind.INDIVIDUAL },
    ])
      expect(
        String(
          await failureOf((tx, { haircut }) =>
            group(tx, haircut.locationId, over),
          ),
        ),
      ).toContain('Service_group_check');
  });

  it('assigns a service only to performers of its kind, as 409', async () => {
    const failures = await Promise.all([
      failureOf((tx, { pool, anna }) =>
        mapPerformerKindMismatch(() =>
          tx.staffService.create({
            data: {
              staffId: anna.id,
              serviceId: pool.id,
              kind: StaffKind.PERSON,
            },
          }),
        ),
      ),
      failureOf((tx, { haircut, table }) =>
        mapPerformerKindMismatch(() =>
          tx.staffService.create({
            data: {
              staffId: table.id,
              serviceId: haircut.id,
              kind: StaffKind.RESOURCE,
            },
          }),
        ),
      ),
    ]);
    for (const failure of failures) {
      expect(failure).toBeInstanceOf(AppException);
      expect((failure as AppException).errorCode).toBe(
        ErrorCode.SERVICE_PERFORMER_KIND_MISMATCH.code,
      );
    }
  });

  it('assigns a service of the same kind', async () => {
    const failure = await failureOf(async (tx, { pool, table }) =>
      tx.staffService.create({
        data: {
          staffId: table.id,
          serviceId: pool.id,
          kind: StaffKind.RESOURCE,
        },
      }),
    );
    expect(failure).toBeNull();
  });

  it('gives a resource no person fields', async () => {
    const failure = await failureOf((tx, { table }) =>
      tx.staff.update({
        where: { id: table.id },
        data: { phone: '+375290000000' },
      }),
    );
    expect(String(failure)).toContain('Staff_resource_fields_check');
  });
});
