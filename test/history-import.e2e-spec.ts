import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  AbonementCounterMode,
  AbonementStartMode,
  BusinessRole,
  LoyaltyEntryKind,
  LoyaltyRewardType,
  PrismaClient,
  ProductUnit,
  UserRole,
  ValidityUnit,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { IJwtConfig } from '../src/config/interfaces/jwt-config.interface.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { BookingCommands } from '../src/modules/bookings/booking-commands.js';
import { ManualCreateBookingDto } from '../src/modules/bookings/dto/manual-create-booking.dto.js';
import { BookingStatus } from '../src/modules/bookings/enums/booking-status.enum.js';
import { CancelledBy } from '../src/modules/bookings/enums/cancelled-by.enum.js';
import { BookingCronService } from '../src/modules/bookings/services/booking-cron.service.js';
import { BookingReadService } from '../src/modules/bookings/services/read/booking-read.service.js';
import { BookingLifecycleService } from '../src/modules/bookings/services/write/booking-lifecycle.service.js';
import { BookingAbonementReleaseSubscriber } from '../src/modules/bookings/subscribers/booking-abonement-release.subscriber.js';
import { ClientAcquisitionSubscriber } from '../src/modules/clients/subscribers/client-acquisition.subscriber.js';
import { BookingNoticeScheduler } from '../src/modules/client-notifications/subscribers/booking-notice-scheduler.subscriber.js';
import { ClientActivitySubscriber } from '../src/modules/clients/subscribers/client-activity.subscriber.js';
import { DomainEventTestBus } from '../src/modules/domain-events/testing/domain-event-test-bus.js';
import { HistoryStepDto } from '../src/modules/history-import/dto/history-step.dto.js';
import { HistoryFinishStatus } from '../src/modules/history-import/enums/history-finish-status.enum.js';
import { HistoryStepType } from '../src/modules/history-import/enums/history-step-type.enum.js';
import { HistoryImportsService } from '../src/modules/history-import/services/history-imports.service.js';
import { HistoryIntegrityService } from '../src/modules/history-import/services/history-integrity.service.js';
import { HistoryStepsService } from '../src/modules/history-import/services/history-steps.service.js';
import { InventoryDocumentType } from '../src/modules/inventory/enums/inventory-document-type.enum.js';
import { InventoryFacade } from '../src/modules/inventory/inventory.facade.js';
import { AbonementBookingEventsSubscriber } from '../src/modules/loyalty-abonements/subscribers/abonement-booking-events.subscriber.js';
import { BonusEventsSubscriber } from '../src/modules/loyalty-bonuses/subscribers/bonus-events.subscriber.js';
import { OrderCreationService } from '../src/modules/orders/services/order-creation.service.js';
import { PaymentInputMethod } from '../src/modules/payments/enums/payment-input-method.enum.js';
import { PayrollEarningsSubscriber } from '../src/modules/payroll-sync/subscribers/payroll-earnings.subscriber.js';
import { StaffNotificationsSubscriber } from '../src/modules/staff-notifications/subscribers/staff-notifications.subscriber.js';
import { runAt } from '../src/shared/time/action-clock.js';
import { GlobalExceptionFilter } from '../src/shared/filters/exception.filter.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';
import { exceptionFactory } from '../src/shared/validation/exception-factory.js';

/**
 * Filling a business with a past on PostgreSQL (crm-frontend docs/demo-seeding-plan.md, section 10): the dates of every
 * trace of a visit, a broken run and its continuation, a refresh after people have worked in the salon, a changed plan,
 * two runs at once, an abonement that ended long ago. The spec makes its own brands with fake people and removes them.
 * The app runs as API only; `DomainEventTestBus` hands the events to the real subscribers.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK_PREFIX = 'e2e-history-';
const MARK = `${MARK_PREFIX}${randomUUID().slice(0, 8)}`;
const owner = { name: MARK, role: AuditActorRole.OWNER };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface World {
  brandId: string;
  locationId: string;
  serviceId: string;
  otherServiceId: string;
  staffId: string;
  productId: string;
}

describe.skipIf(!url)('History import on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let bus: DomainEventTestBus;
  let imports: HistoryImportsService;
  let stepsService: HistoryStepsService;
  let phones = 0;
  const appRole = process.env.APP_ROLE;
  const today = TimeUtils.zonedDateStr(new Date(), TIMEZONE);

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new GlobalExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        exceptionFactory,
      }),
    );
    await app.init();
    imports = app.get(HistoryImportsService);
    stepsService = app.get(HistoryStepsService);
    // Events of other work in this database are not ours to deliver.
    const own = {
      domainEvent: {
        findMany: async (args: { where: object }) => {
          const brands = await db.brand.findMany({
            where: { name: MARK },
            select: { id: true },
          });
          return db.domainEvent.findMany({
            ...args,
            where: { ...args.where, brandId: { in: brands.map((b) => b.id) } },
          });
        },
        updateMany: (args: never) => db.domainEvent.updateMany(args),
      },
    };
    bus = new DomainEventTestBus(
      own as never,
      [
        PayrollEarningsSubscriber,
        BonusEventsSubscriber,
        AbonementBookingEventsSubscriber,
        BookingAbonementReleaseSubscriber,
        ClientAcquisitionSubscriber,
        ClientActivitySubscriber,
        BookingNoticeScheduler,
        StaffNotificationsSubscriber,
      ].map((type) => app.get<object>(type, { strict: false })),
    );
  }, 300_000);

  afterAll(async () => {
    for (const brand of await db.brand.findMany({
      where: { name: { startsWith: MARK_PREFIX } },
    }))
      await cleanup(brand.id);
    await db.user.deleteMany({ where: { email: { startsWith: MARK_PREFIX } } });
    await app?.close();
    await db.$disconnect();
    vi.restoreAllMocks();
    if (appRole === undefined) delete process.env.APP_ROLE;
    else process.env.APP_ROLE = appRole;
  }, 120_000);

  /** A salon with one master who works every day from 90 days ago to 20 days ahead. */
  async function seed(): Promise<World> {
    const user = await db.user.create({
      data: {
        email: `${MARK}-${randomUUID().slice(0, 8)}@demo.invalid`,
        firstName: 'Анна',
        lastName: 'Владелец',
      },
    });
    const brand = await db.brand.create({ data: { name: MARK } });
    await db.brandMembership.create({
      data: { brandId: brand.id, userId: user.id, role: BusinessRole.OWNER },
    });
    const location = await db.location.create({
      data: {
        brandId: brand.id,
        name: MARK,
        countryCode: 'BY',
        currency: 'BYN',
        timezone: TIMEZONE,
        isBookingConfirmationRequired: false,
        slotIntervalMinutes: 30,
      },
    });
    const serviceOf = (title: string, price: number) =>
      db.service.create({
        data: {
          performerKind: 'PERSON',
          durationMode: 'FIXED',
          locationId: location.id,
          title,
          price,
          durationMinutes: 60,
        },
      });
    const service = await serviceOf('Стрижка', 40);
    const other = await serviceOf('Борода', 25);
    const staff = await db.staff.create({
      data: { kind: 'PERSON', locationId: location.id, name: 'Глеб' },
    });
    await db.staffService.createMany({
      data: [service.id, other.id].map((serviceId) => ({
        kind: 'PERSON' as const,
        staffId: staff.id,
        serviceId,
      })),
    });
    await db.staffShift.createMany({
      data: Array.from({ length: 111 }, (_, index) => ({
        staffId: staff.id,
        date: TimeUtils.dateOnly(dayOf(index - 90)),
        startMinute: 540,
        endMinute: 1260,
      })),
    });
    await db.staffCompensationPlan.create({
      data: {
        locationId: location.id,
        staffId: staff.id,
        effectiveFrom: TimeUtils.dateOnly(dayOf(-90)),
        serviceCommissionPercent: 40,
        productCommissionPercent: 10,
      },
    });
    const product = await db.product.create({
      data: {
        brandId: brand.id,
        name: `${MARK} паста`,
        unit: ProductUnit.PIECE,
        locations: {
          create: {
            locationId: location.id,
            retailPrice: '30.00',
            trackInventory: true,
          },
        },
      },
    });
    await db.loyaltyBonusProgram.create({
      data: {
        brandId: brand.id,
        enabled: true,
        enabledAt: at(-90, 9),
        countPurchasesFrom: TimeUtils.dateOnly(dayOf(-90)),
        maxPaymentPercent: 30,
        expiryDays: 30,
        welcomeBonus: 0,
        referralBonus: 0,
        levels: {
          create: {
            sortOrder: 0,
            name: 'Гость',
            threshold: 0,
            rewardType: LoyaltyRewardType.BONUS,
            servicesPercent: 10,
            productsPercent: 10,
          },
        },
      },
    });
    return {
      brandId: brand.id,
      locationId: location.id,
      serviceId: service.id,
      otherServiceId: other.id,
      staffId: staff.id,
      productId: product.id,
    };
  }

  async function cleanup(brandId: string): Promise<void> {
    await db.$transaction(
      async (tx) => {
        const location = { brandId };
        await tx.domainEvent.deleteMany({ where: { brandId } });
        await tx.auditLog.deleteMany({ where: { brandId } });
        await tx.staffEarning.deleteMany({ where: { location } });
        await tx.loyaltyEntry.deleteMany({ where: { account: { brandId } } });
        await tx.loyaltyPurchase.deleteMany({ where: { brandId } });
        await tx.inventoryMovement.deleteMany({ where: { location } });
        await tx.inventoryDocument.deleteMany({ where: { location } });
        await tx.inventoryBalance.deleteMany({
          where: { productLocation: { location } },
        });
        await tx.payment.deleteMany({ where: { order: { location } } });
        await tx.paymentOperation.deleteMany({
          where: { order: { location } },
        });
        await tx.orderOperation.deleteMany({ where: { order: { location } } });
        await tx.booking.deleteMany({ where: { location } });
        await tx.loyaltyAccount.deleteMany({ where: { brandId } });
        await tx.order.deleteMany({ where: { location } });
        await tx.client.deleteMany({ where: { brandId } });
        await tx.product.deleteMany({ where: { brandId } });
        await tx.abonementTemplate.deleteMany({ where: { brandId } });
        await tx.location.deleteMany({ where: { brandId } });
        await tx.brand.delete({ where: { id: brandId } });
      },
      { timeout: 60_000 },
    );
  }

  const dayOf = (offset: number) => TimeUtils.addDaysStr(today, offset);
  const local = (offset: number, hour: number) =>
    `${dayOf(offset)}T${String(hour).padStart(2, '0')}:00:00`;
  const at = (offset: number, hour: number) =>
    TimeUtils.localToUtc(local(offset, hour), TIMEZONE);
  const newPhone = () => `+3753300${String(20_000 + phones++)}`;

  const open = (world: World, runId?: string, planVersion = 'test') =>
    imports.open(world.brandId, {
      from: at(-90, 0).toISOString(),
      planVersion,
      runId,
    });

  function book(
    world: World,
    key: string,
    day: number,
    hour: number,
    extra: Partial<NonNullable<HistoryStepDto['book']>> = {},
    daysBefore = 2,
  ): HistoryStepDto {
    return {
      type: HistoryStepType.BOOK,
      at: at(day - daysBefore, 9).toISOString(),
      locationId: world.locationId,
      key,
      book: {
        serviceIds: [world.serviceId],
        staffId: world.staffId,
        startAt: local(day, hour),
        firstName: 'Иван',
        lastName: 'Проба',
        phone: newPhone(),
        ...extra,
      },
    };
  }

  function finish(
    world: World,
    key: string,
    day: number,
    hour: number,
    extra: Partial<NonNullable<HistoryStepDto['finish']>> = {},
  ): HistoryStepDto {
    return {
      type: HistoryStepType.FINISH,
      at: at(day, hour + 1).toISOString(),
      locationId: world.locationId,
      key,
      finish: {
        status: HistoryFinishStatus.COMPLETED,
        payment: { method: PaymentInputMethod.CARD },
        ...extra,
      },
    };
  }

  const run = async (world: World, runId: string, steps: HistoryStepDto[]) =>
    (
      await stepsService.run(world.brandId, {
        runId,
        steps: [...steps].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
      })
    ).map(({ status, code }) => code ?? status);

  const receive = (world: World, day: number, idempotencyKey?: string) =>
    runAt(at(day, 9), () =>
      app.get(InventoryFacade, { strict: false }).createDocument(
        world.locationId,
        {
          type: InventoryDocumentType.RECEIPT,
          occurredAt: at(day, 9).toISOString(),
          post: true,
          idempotencyKey,
          items: [
            { productId: world.productId, quantity: '10', unitCost: '12.00' },
          ],
        },
        owner,
      ),
    );

  const visit = (world: World, key: string) =>
    db.booking.findUniqueOrThrow({
      where: {
        locationId_idempotencyKey: {
          locationId: world.locationId,
          idempotencyKey: key,
        },
      },
      include: { statusSteps: { orderBy: { at: 'asc' } }, orders: true },
    });

  const near = (actual: Date | null | undefined, expected: Date) => {
    const lag = (actual?.getTime() ?? 0) - expected.getTime();
    expect(lag).toBeGreaterThanOrEqual(0);
    expect(lag).toBeLessThan(5 * 60_000);
  };

  it('dates every trace of a visit by the moment it happened', async () => {
    const world = await seed();
    const { runId } = await open(world);
    const receiptKey = randomUUID();
    const receipt = await receive(world, -50, receiptKey);
    // A repeat after a break does not receive the goods twice.
    expect((await receive(world, -50, receiptKey)).id).toBe(receipt.id);
    near(receipt.createdAt, at(-50, 9));

    const key = randomUUID();
    const steps = [
      book(world, key, -40, 12, { online: { utmSource: 'instagram' } }),
      finish(world, key, -40, 12, {
        products: [
          {
            productId: world.productId,
            quantity: '2',
            sellerStaffId: world.staffId,
          },
        ],
      }),
    ];
    expect(await run(world, runId, steps)).toEqual(['DONE', 'DONE']);
    await bus.drain();

    const booking = await visit(world, key);
    near(booking.createdAt, at(-42, 9));
    expect(booking.status).toBe(BookingStatus.COMPLETED);
    expect(booking.trafficSource).toBe('INSTAGRAM');
    expect(booking.reviewRequestSentAt).not.toBeNull();
    near(booking.statusSteps.at(-1)?.at, at(-40, 13));

    const [order] = booking.orders;
    near(order.createdAt, at(-40, 13));
    expect(order.totalAmount.toFixed(2)).toBe('100.00');
    const payment = await db.payment.findFirstOrThrow({
      where: { orderId: order.id },
    });
    expect(TimeUtils.zonedDateStr(payment.occurredAt, TIMEZONE)).toBe(
      dayOf(-40),
    );
    expect(payment.amount.toFixed(2)).toBe('100.00');
    const movement = await db.inventoryMovement.findFirstOrThrow({
      where: { orderId: order.id },
    });
    near(movement.occurredAt, at(-40, 13));

    const client = await db.client.findUniqueOrThrow({
      where: { id: booking.clientId! },
    });
    near(client.createdAt, at(-42, 9));
    near(client.acquiredAt, at(-42, 9));

    const earnings = await db.staffEarning.findMany({
      where: { locationId: world.locationId },
    });
    expect(earnings.map((row) => TimeUtils.dateOnlyStr(row.earnedOn))).toEqual(
      earnings.map(() => dayOf(-40)),
    );
    expect(earnings.reduce((sum, row) => sum + row.amount.toNumber(), 0)).toBe(
      22,
    );

    const bonus = await db.loyaltyEntry.findFirstOrThrow({
      where: { account: { clientId: client.id }, kind: LoyaltyEntryKind.EARN },
    });
    // A purchase by a visit is dated by the start of the visit.
    expect(bonus.occurredAt).toEqual(at(-40, 12));
    expect(bonus.amount.toNumber()).toBe(10);

    const events = await db.domainEvent.findMany({
      where: { brandId: world.brandId },
    });
    expect(events.every((event) => event.history)).toBe(true);
    expect(
      Math.max(...events.map((event) => event.occurredAt.getTime())),
    ).toBeLessThan(at(-39, 0).getTime());
    const audit = await db.auditLog.findMany({
      where: { brandId: world.brandId },
    });
    expect(audit.length).toBeGreaterThan(3);
    expect(
      Math.max(...audit.map((row) => row.occurredAt.getTime())),
    ).toBeLessThan(at(-39, 0).getTime());
    // Nobody hears about visits of the past.
    expect(
      await db.staffNotification.count({
        where: { locationId: world.locationId },
      }),
    ).toBe(0);

    // The bonuses burn 30 days after the visit, not on the day of the import.
    await imports.advance(world.brandId, runId, at(0, 0));
    await bus.drain();
    const burnt = await db.loyaltyEntry.findFirstOrThrow({
      where: {
        account: { clientId: client.id },
        kind: LoyaltyEntryKind.EXPIRE,
      },
    });
    const burntOn = (burnt.occurredAt.getTime() - at(-40, 12).getTime()) / DAY;
    expect(burntOn).toBeGreaterThan(29);
    expect(burntOn).toBeLessThan(33);

    expect(await app.get(HistoryIntegrityService).check(world.brandId)).toEqual(
      { backlog: { pending: 0, failed: 0 }, ledger: [], payroll: [] },
    );
  });

  it('writes an abonement that ended two months ago with all its visits', async () => {
    const world = await seed();
    const { runId } = await open(world);
    const template = await db.abonementTemplate.create({
      data: {
        brandId: world.brandId,
        name: '5 стрижек',
        price: 150,
        counterMode: AbonementCounterMode.SHARED,
        visits: 5,
        validityValue: 20,
        validityUnit: ValidityUnit.DAY,
        startMode: AbonementStartMode.ON_SALE,
        lines: {
          create: {
            title: 'Стрижка',
            sortOrder: 0,
            services: {
              create: {
                serviceId: world.serviceId,
                locationId: world.locationId,
              },
            },
          },
        },
      },
    });
    const phone = newPhone();
    const first = randomUUID();
    expect(
      await run(world, runId, [
        book(world, first, -82, 12, { phone }),
        finish(world, first, -82, 12),
      ]),
    ).toEqual(['DONE', 'DONE']);
    const { clientId } = await visit(world, first);
    const sale = await runAt(at(-82, 14), () =>
      app.get(OrderCreationService, { strict: false }).create(
        world.locationId,
        {
          clientId,
          items: [],
          abonements: [{ templateId: template.id }],
          confirmImmediately: true,
          expectedTotal: '150.00',
          idempotencyKey: randomUUID(),
        } as never,
        owner,
      ),
    );
    near(sale.createdAt, at(-82, 14));
    await bus.drain();

    const keys = Array.from({ length: 5 }, () => randomUUID());
    for (const [index, key] of keys.entries()) {
      const day = -80 + index * 4;
      // The payment is passed over: the abonement covers the visit.
      expect(
        await run(world, runId, [
          book(world, key, day, 12, { phone }, 1),
          finish(world, key, day, 12),
        ]),
      ).toEqual(['DONE', 'DONE']);
      await bus.drain();
    }
    await imports.advance(world.brandId, runId, at(-1, 0));
    await bus.drain();

    const account = await db.loyaltyAccount.findFirstOrThrow({
      where: { brandId: world.brandId, type: 'ABONEMENT' },
      include: { entries: true },
    });
    expect(account.balance.toNumber()).toBe(0);
    expect(TimeUtils.dateOnlyStr(account.validUntil!)).toBe(dayOf(-63));
    const redeemed = account.entries.filter(
      (entry) => entry.kind === LoyaltyEntryKind.VISIT,
    );
    expect(
      redeemed
        .map((entry) => TimeUtils.zonedDateStr(entry.occurredAt, TIMEZONE))
        .sort(),
    ).toEqual(keys.map((_, index) => dayOf(-80 + index * 4)));
    for (const key of keys)
      expect(
        await db.payment.count({
          where: { order: { booking: { idempotencyKey: key } } },
        }),
      ).toBe(0);
    const integrity = await app
      .get(HistoryIntegrityService)
      .check(world.brandId);
    expect(integrity.ledger).toEqual([]);
    expect(integrity.payroll).toEqual([]);
  });

  it('goes on after a break in the middle of a week without duplicates', async () => {
    const world = await seed();
    const { runId } = await open(world);
    const keys = [randomUUID(), randomUUID(), randomUUID()];
    const steps = keys.flatMap((key, index) => [
      book(world, key, -10 + index, 12),
      finish(world, key, -10 + index, 12),
    ]);
    const half = [...steps]
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      .slice(0, 3);
    expect(await run(world, runId, half)).toEqual(['DONE', 'DONE', 'DONE']);

    // The next day: the run is over, the jobs still wait for the import to be closed.
    await db.historyImport.update({
      where: { brandId: world.brandId },
      data: { openUntil: new Date(Date.now() - HOUR) },
    });
    await expect(run(world, runId, half)).rejects.toMatchObject({
      errorCode: 'HISTORY_IMPORT_NOT_OPEN',
    });
    await app.get(BookingCronService, { strict: false }).completeElapsed();
    for (const key of keys.slice(0, 3))
      expect((await visit(world, key)).status).toBe(BookingStatus.CONFIRMED);

    const next = await open(world);
    expect(next.runId).not.toBe(runId);
    expect(next.filledTo).toEqual(at(-90, 0));
    expect(await run(world, next.runId, steps)).toEqual([
      'EXISTS',
      'EXISTS',
      'EXISTS',
      'DONE',
      'DONE',
      'DONE',
    ]);
    // The whole run once more changes nothing.
    await bus.drain();
    const before = await db.domainEvent.count({
      where: { brandId: world.brandId },
    });
    expect(await run(world, next.runId, steps)).toEqual(
      steps.map(() => 'EXISTS'),
    );
    expect(
      await db.domainEvent.count({ where: { brandId: world.brandId } }),
    ).toBe(before);
    expect(
      await db.booking.count({ where: { locationId: world.locationId } }),
    ).toBe(3);
    expect(
      await db.payment.count({
        where: { order: { locationId: world.locationId } },
      }),
    ).toBe(3);
  });

  it('lets one run in and refuses what is not its own', async () => {
    const world = await seed();
    const attempts = await Promise.allSettled([open(world), open(world)]);
    const opened = attempts.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    );
    expect(opened).toHaveLength(1);
    await expect(open(world)).rejects.toMatchObject({
      errorCode: 'HISTORY_IMPORT_RUNNING',
    });
    const [{ runId }] = opened;
    // The same run goes on after a break of the script.
    expect(await open(world, runId)).toMatchObject({
      runId,
      isPlanChanged: false,
    });

    const key = randomUUID();
    const stranger = await seed();
    expect(
      await run(world, runId, [
        { ...book(world, key, -5, 12), locationId: stranger.locationId },
      ]),
    ).toEqual(['BOOKING_BUSINESS_NOT_FOUND']);
    await expect(
      run(stranger, runId, [book(stranger, key, -5, 12)]),
    ).rejects.toMatchObject({
      errorCode: 'HISTORY_IMPORT_NOT_OPEN',
    });

    // The filled part is closed, and so is the future.
    await imports.advance(world.brandId, runId, at(-7, 0));
    expect(
      await run(world, runId, [
        book(world, randomUUID(), -9, 12),
        book(world, randomUUID(), -4, 12),
        finish(world, key, 2, 12),
      ]),
    ).toEqual(['HISTORY_DATE_INVALID', 'DONE', 'HISTORY_DATE_INVALID']);
    // Not before the accruals of the week are done.
    await expect(
      imports.advance(world.brandId, runId, at(-1, 0)),
    ).rejects.toMatchObject({ errorCode: 'HISTORY_EVENTS_PENDING' });

    // Another plan is remembered for good: the past was written by the older one.
    await open(world, runId, 'other');
    expect(await open(world, runId, 'other')).toMatchObject({
      isPlanChanged: true,
    });
  });

  it('leaves alone what people have changed and finishes what the CRM completed', async () => {
    const world = await seed();
    const { runId } = await open(world);
    await receive(world, -20);
    const [sold, moved, cancelled, deleted, automatic, noShow, untouched] =
      Array.from({ length: 7 }, () => randomUUID());
    const plan = [
      sold,
      moved,
      cancelled,
      deleted,
      automatic,
      noShow,
      untouched,
    ];
    expect(
      await run(
        world,
        runId,
        plan.map((key, index) => book(world, key, -1, 10 + index)),
      ),
    ).toEqual(plan.map(() => 'DONE'));
    await bus.drain();
    // The client knows an imported visit: what changes later is compared with it, and nothing was sent.
    const notices = await db.bookingClientNotice.findMany({
      where: { booking: { locationId: world.locationId } },
    });
    expect(notices).toHaveLength(plan.length);
    expect(
      notices.every(({ knownVersion, dueAt }) => knownVersion === 1 && !dueAt),
    ).toBe(true);

    const lifecycle = app.get(BookingLifecycleService, { strict: false });
    const reads = app.get(BookingReadService, { strict: false });
    const load = async (key: string) =>
      reads.findById((await visit(world, key)).id);
    // A person works in the salon: one visit is done, one is cancelled, one is deleted, one is moved.
    await lifecycle.updateStatus(await load(sold), owner, {
      status: BookingStatus.COMPLETED,
    });
    await lifecycle.cancel(await load(cancelled), owner, CancelledBy.STAFF, {});
    await lifecycle.delete(await load(deleted), owner);
    await db.booking.update({
      where: { id: (await visit(world, moved)).id },
      data: { version: { increment: 1 } },
    });
    // After the first filling is closed the CRM completes past visits itself.
    await db.historyImport.update({
      where: { brandId: world.brandId },
      data: { closedAt: new Date() },
    });
    await lifecycle.completeElapsed();
    expect((await visit(world, automatic)).status).toBe(
      BookingStatus.COMPLETED,
    );
    expect((await visit(world, automatic)).version).toBe(2);
    await bus.drain();

    const refresh = await open(world);
    const steps = plan.map((key, index) =>
      finish(world, key, -1, 10 + index, {
        ...(key === noShow && {
          status: HistoryFinishStatus.NO_SHOW,
          payment: undefined,
        }),
        ...(key === automatic && {
          products: [{ productId: world.productId, quantity: '1' }],
        }),
      }),
    );
    const expected = [
      'EXISTS',
      'EXISTS',
      'CHANGED',
      'DELETED',
      'DONE',
      'DONE',
      'DONE',
    ];
    expect(await run(world, refresh.runId, steps)).toEqual(expected);
    expect((await visit(world, noShow)).status).toBe(BookingStatus.NO_SHOW);
    expect(
      await db.inventoryMovement.count({
        where: { locationId: world.locationId, orderId: { not: null } },
      }),
    ).toBe(1);
    // Again: the goods are not sold twice.
    expect(await run(world, refresh.runId, steps)).toEqual(
      expected.map((status) => (status === 'DONE' ? 'EXISTS' : status)),
    );
    await bus.drain();
    const integrity = await app
      .get(HistoryIntegrityService)
      .check(world.brandId);
    expect(integrity.ledger).toEqual([]);
    expect(integrity.payroll).toEqual([]);
  });

  it('keeps a visit when the plan has changed, and only knows its key', async () => {
    const world = await seed();
    const { runId } = await open(world);
    const key = randomUUID();
    await run(world, runId, [book(world, key, -3, 12)]);
    const changed = book(world, key, -3, 15, {
      serviceIds: [world.otherServiceId],
    });
    expect(await run(world, runId, [changed])).toEqual(['EXISTS']);
    expect((await visit(world, key)).startAt).toEqual(at(-3, 12));

    const [cancelledKey, unknown] = [randomUUID(), randomUUID()];
    const cancel = {
      type: HistoryStepType.CANCEL,
      at: at(-2, 10).toISOString(),
      locationId: world.locationId,
      key: cancelledKey,
      cancel: { online: true, reason: 'Не получается прийти' },
    };
    expect(
      await run(world, runId, [
        book(world, cancelledKey, 1, 12, { online: {} }, 4),
        cancel,
        { ...cancel, key: unknown },
      ]),
    ).toEqual(['DONE', 'DONE', 'NOT_FOUND']);
    near((await visit(world, cancelledKey)).cancelledAt, at(-2, 10));
    // The slot of a kept visit is taken: the schedule is checked as always.
    expect(
      await run(world, runId, [book(world, randomUUID(), -3, 12)]),
    ).not.toEqual(['DONE']);
  });

  it('takes the date of a usual request only from an open run, for its own salon and where it is allowed', async () => {
    const world = await seed();
    const stranger = await seed();
    const { runId } = await open(world);
    const { userId } = await db.brandMembership.findFirstOrThrow({
      where: { brandId: world.brandId },
    });
    const admin = await db.user.create({
      data: {
        email: `${MARK}-admin@demo.invalid`,
        role: UserRole.ADMIN,
      },
    });
    const token = (role: UserRole) =>
      app.get(JwtService, { strict: false }).sign(
        { sub: role === UserRole.ADMIN ? admin.id : userId, role },
        {
          secret: app
            .get(ConfigService, { strict: false })
            .get<IJwtConfig>('jwt')!.accessTokenSecret,
          expiresIn: '10m',
        },
      );
    const receiveBy = (
      headers: Record<string, string>,
      locationId = world.locationId,
    ) =>
      request(app.getHttpServer())
        .post(`/locations/${locationId}/inventory/documents`)
        .auth(token(UserRole.USER), { type: 'bearer' })
        .set(headers)
        .send({
          type: InventoryDocumentType.RECEIPT,
          occurredAt: headers['x-history-at'] ?? new Date().toISOString(),
          post: true,
          items: [
            { productId: world.productId, quantity: '3', unitCost: '12.00' },
          ],
        });
    const history = {
      'x-history-at': at(-30, 9).toISOString(),
      'x-history-run': runId,
    };

    const past = await receiveBy(history);
    expect(past.status).toBe(201);
    const live = await receiveBy({});
    expect(live.status).toBe(201);
    const documents = await db.inventoryDocument.findMany({
      where: { locationId: world.locationId },
      orderBy: { createdAt: 'asc' },
    });
    near(documents[0].createdAt, at(-30, 9));
    expect(Date.now() - documents[1].createdAt.getTime()).toBeLessThan(60_000);
    const audit = await db.auditLog.findMany({
      where: { brandId: world.brandId },
      orderBy: { occurredAt: 'asc' },
    });
    near(audit[0].occurredAt, at(-30, 9));

    const codeOf = async (
      headers: Record<string, string>,
      locationId?: string,
    ) => (await receiveBy(headers, locationId)).body.responseCode;
    // A half of the headers is a mistake of the script, not a request of today.
    expect(await codeOf({ 'x-history-at': history['x-history-at'] })).toBe(
      'HISTORY_DATE_NOT_ACCEPTED',
    );
    expect(await codeOf({ ...history, 'x-history-run': randomUUID() })).toBe(
      'HISTORY_IMPORT_NOT_OPEN',
    );
    expect(
      await codeOf({ ...history, 'x-history-at': at(-91, 9).toISOString() }),
    ).toBe('HISTORY_DATE_INVALID');
    expect(
      (
        await request(app.getHttpServer())
          .post(`/locations/${world.locationId}/inventory/documents`)
          .auth(token(UserRole.USER), { type: 'bearer' })
          .set({ ...history, 'x-history-at': 'June' })
          .send({})
      ).body.responseCode,
    ).toBe('HISTORY_DATE_INVALID');
    const foreign = await open(stranger);
    expect(await codeOf({ ...history, 'x-history-run': foreign.runId })).toBe(
      'HISTORY_IMPORT_NOT_OPEN',
    );
    // Reading, as most of the cabinet, does not take a date.
    const read = await request(app.getHttpServer())
      .get(`/locations/${world.locationId}/inventory/documents`)
      .auth(token(UserRole.USER), { type: 'bearer' })
      .set(history);
    expect(read.body.responseCode).toBe('HISTORY_DATE_NOT_ACCEPTED');

    // Only the platform admin fills a salon, its owner does not.
    const state = (role: UserRole) =>
      request(app.getHttpServer())
        .get(`/admin/brands/${world.brandId}/history`)
        .auth(token(role), { type: 'bearer' });
    expect((await state(UserRole.USER)).status).toBe(403);
    const seen = await state(UserRole.ADMIN);
    expect(seen.body.responseValue).toMatchObject({
      isOpen: true,
      closedAt: null,
    });
    // The key of the run is known only to the one who opened it.
    expect(seen.body.responseValue.runId).toBeUndefined();
  });

  it('works as before without a history, and never opens a business that has visits', async () => {
    const world = await seed();
    const before = new Date();
    const booking = await app
      .get(BookingCommands, { strict: false })
      .createManual(
        world.locationId,
        {
          serviceIds: [world.serviceId],
          staffId: world.staffId,
          startAt: local(2, 12),
          firstName: 'Живой',
          phone: newPhone(),
        } as ManualCreateBookingDto,
        owner,
      );
    const lag = booking.createdAt.getTime() - before.getTime();
    expect(lag).toBeGreaterThanOrEqual(0);
    expect(lag).toBeLessThan(30_000);
    const events = await db.domainEvent.findMany({
      where: { brandId: world.brandId },
    });
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(event.history).toBe(false);
      expect(event.occurredAt.getTime()).toBeGreaterThanOrEqual(
        before.getTime(),
      );
    }
    await expect(open(world)).rejects.toMatchObject({
      errorCode: 'HISTORY_IMPORT_NOT_EMPTY',
    });
  });
});
