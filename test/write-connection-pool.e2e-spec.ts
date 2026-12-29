import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PaymentMethod, PrismaClient, ProductUnit } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { BookingCommands } from '../src/modules/bookings/booking-commands.js';
import { PayBookingDto } from '../src/modules/bookings/dto/pay-booking.dto.js';
import { UpdateBookingDto } from '../src/modules/bookings/dto/update-booking.dto.js';
import { ManualCreateBookingDto } from '../src/modules/bookings/dto/manual-create-booking.dto.js';
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { BookingStatus } from '../src/modules/bookings/enums/booking-status.enum.js';
import { OrderCreationService } from '../src/modules/orders/services/order-creation.service.js';
import { DatabaseService } from '../src/database/database.service.js';
import { AppException } from '../src/shared/exceptions/app.exception.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * A write never waits for a second connection of the pool (docs/companies-groups-tech.md, 10): with
 * more writes than connections, one read outside the open transaction leaves every open transaction waiting for a
 * connection the others hold, until all of them time out. Runs more writes at once than the pool
 * has connections; on a pool of one, a write that leaves its transaction waits for itself. The
 * spec makes its own brand and removes it; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-pool-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };

describe.skipIf(!url).each([
  { poolSize: 4, writes: 8 },
  { poolSize: 1, writes: 3 },
])('Writes on a pool of $poolSize on PostgreSQL', ({ poolSize, writes }) => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let brandId: string;
  let locationId: string;
  let serviceId: string;
  let productId: string;
  const staffIds: string[] = [];
  const env = {
    APP_ROLE: process.env.APP_ROLE,
    DATABASE_POOL_SIZE: process.env.DATABASE_POOL_SIZE,
  };
  const today = TimeUtils.zonedDateStr(new Date(), TIMEZONE);

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    process.env.DATABASE_POOL_SIZE = String(poolSize);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await seed();
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  }, 300_000);

  afterAll(async () => {
    if (brandId) await cleanup();
    await app?.close();
    await db.$disconnect();
    vi.restoreAllMocks();
    for (const [name, value] of Object.entries(env))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  });

  async function seed(): Promise<void> {
    const brand = await db.brand.create({ data: { name: MARK } });
    brandId = brand.id;
    const location = await db.location.create({
      data: {
        brandId,
        name: MARK,
        countryCode: 'BY',
        currency: 'BYN',
        timezone: TIMEZONE,
        features: ['PEOPLE'],
        isBookingConfirmationRequired: false,
        advanceBookingWindowDays: 30,
        hoursDays: {
          create: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
            weekday,
            openMinute: 0,
            closeMinute: 1440,
          })),
        },
      },
    });
    locationId = location.id;
    const service = await db.service.create({
      data: {
        performerKind: 'PERSON',
        durationMode: 'FIXED',
        locationId,
        price: 25,
        durationMinutes: 60,
        title: 'Стрижка',
      },
    });
    serviceId = service.id;
    const product = await db.product.create({
      data: {
        brandId,
        name: `${MARK} шампунь`,
        unit: ProductUnit.PIECE,
        locations: {
          create: { locationId, retailPrice: '10.00', trackInventory: false },
        },
      },
    });
    productId = product.id;
    for (let index = 0; index < writes; index++) {
      const staff = await db.staff.create({
        data: { kind: 'PERSON', locationId, name: `Мастер ${index}` },
      });
      await db.staffService.create({
        data: { kind: 'PERSON', staffId: staff.id, serviceId },
      });
      await db.staffShift.create({
        data: {
          staffId: staff.id,
          date: new Date(`${TimeUtils.addDaysStr(today, 4)}T00:00:00.000Z`),
          startMinute: 540,
          endMinute: 1200,
        },
      });
      staffIds.push(staff.id);
    }
  }

  async function cleanup(): Promise<void> {
    await db.$transaction(
      async (tx) => {
        const order = { locationId };
        await tx.domainEvent.deleteMany({ where: { brandId } });
        await tx.auditLog.deleteMany({ where: { brandId } });
        await tx.payment.deleteMany({ where: { order } });
        await tx.paymentOperation.deleteMany({ where: { order } });
        await tx.orderOperation.deleteMany({ where: { order } });
        await tx.booking.deleteMany({ where: { locationId } });
        await tx.order.deleteMany({ where: { locationId } });
        await tx.client.deleteMany({ where: { brandId } });
        await tx.product.deleteMany({ where: { brandId } });
        await tx.location.deleteMany({ where: { brandId } });
        await tx.brand.delete({ where: { id: brandId } });
      },
      { timeout: 60_000 },
    );
  }

  /** Runs the writes at once: business refusals by code, every other error as it is. */
  async function atOnce(
    write: (index: number) => Promise<unknown>,
  ): Promise<{ written: number; refusals: string[]; failures: unknown[] }> {
    const results = await Promise.allSettled(
      Array.from({ length: writes }, (_, index) => write(index)),
    );
    const errors = results.flatMap((result) =>
      result.status === 'rejected' ? [result.reason as unknown] : [],
    );
    return {
      written: writes - errors.length,
      refusals: errors.flatMap((error) =>
        error instanceof AppException ? [error.errorCode] : [],
      ),
      failures: errors.filter((error) => !(error instanceof AppException)),
    };
  }

  const book = (index: number, dto: Partial<ManualCreateBookingDto>) =>
    app.get(BookingCommands).createManual(
      locationId,
      {
        firstName: `Клиент ${index}`,
        phone: `+37529005${4000 + index}`,
        ...dto,
      } as ManualCreateBookingDto,
      actor,
      { canOverridePrice: true, canAdjustStock: false },
    );

  const ALL_WRITTEN = { written: writes, refusals: [], failures: [] };

  it('writes completed visits with their sales', async () => {
    const result = await atOnce((index) =>
      book(index, {
        startAt: `${TimeUtils.addDaysStr(today, -2)}T12:00:00`,
        isCustomTime: true,
        status: BookingStatus.COMPLETED,
        items: [{ serviceId, staffId: staffIds[index], stage: 0 }],
      }),
    );
    expect(result).toEqual(ALL_WRITTEN);
    await expect(db.order.count({ where: { locationId } })).resolves.toBe(
      writes,
    );
  });

  it('picks another free staff member when the first choice is taken', async () => {
    const result = await atOnce((index) =>
      book(index, {
        startAt: `${TimeUtils.addDaysStr(today, 4)}T12:00:00`,
        items: [{ serviceId, stage: 0 }],
      }),
    );
    expect(result).toEqual(ALL_WRITTEN);
  });

  it('sells products priced in the sale', async () => {
    const result = await atOnce(() =>
      app.get(OrderCreationService).create(
        locationId,
        {
          confirmImmediately: true,
          idempotencyKey: randomUUID(),
          expectedTotal: '20.00',
          items: [{ productId, quantity: '2' }],
        },
        actor,
      ),
    );
    expect(result).toEqual(ALL_WRITTEN);
  });

  it('edits, moves and pays for visits', async () => {
    const bookings = app.get(BookingsFacade);
    const ids: string[] = [];
    for (let index = 0; index < writes; index++) {
      const { id } = await book(index, {
        startAt: `${TimeUtils.addDaysStr(today, 4)}T16:00:00`,
        items: [{ serviceId, staffId: staffIds[index], stage: 0 }],
      });
      ids.push(id);
    }
    const edit = (dto: object) =>
      atOnce(async (index) =>
        bookings.update(
          await bookings.findById(ids[index]),
          actor,
          dto as UpdateBookingDto,
        ),
      );
    await expect(edit({ notes: 'у окна' })).resolves.toEqual(ALL_WRITTEN);
    await expect(
      edit({ startAt: `${TimeUtils.addDaysStr(today, 4)}T18:00:00` }),
    ).resolves.toEqual(ALL_WRITTEN);
    await expect(
      atOnce(async (index) => {
        const booking = await bookings.findById(ids[index]);
        return bookings.pay(
          booking,
          {
            expectedVersion: booking.version,
            idempotencyKey: randomUUID(),
            method: PaymentMethod.CASH,
          } as unknown as PayBookingDto,
          actor,
          false,
        );
      }),
    ).resolves.toEqual(ALL_WRITTEN);
  });

  it('never took more connections than the pool has', () => {
    expect(app.get(DatabaseService).poolStats.total).toBeLessThanOrEqual(
      poolSize,
    );
  });
});
