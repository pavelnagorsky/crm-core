import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  AbonementCounterMode,
  AbonementStartMode,
  BrandCounterKind,
  CertificateAmountType,
  InventoryDocumentType,
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  OrderItemType,
  PriceRuleKind,
  PriceScheduleType,
  PriceValueType,
  PrismaClient,
  ProductUnit,
  PromotionChannel,
  ValidityUnit,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../src/database/database.service.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { AuditEntity } from '../src/modules/audit/enums/audit-entity.enum.js';
import { withSubjectLock } from '../src/modules/domain-events/with-subject-lock.js';
import { LoyaltyFacade } from '../src/modules/loyalty/loyalty.facade.js';
import { ErrorCode } from '../src/shared/validation/error-codes.enum.js';
import { BookingCommands } from '../src/modules/bookings/booking-commands.js';
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { BookingRepricingMode } from '../src/modules/bookings/enums/booking-repricing-mode.enum.js';
import { BookingSelectionService } from '../src/modules/bookings/services/booking-selection.service.js';
import { BookingAbonementReleaseService } from '../src/modules/bookings/services/write/booking-abonement-release.service.js';
import { InventoryDocumentTargetStatus } from '../src/modules/inventory/enums/inventory-document-target-status.enum.js';
import { InventoryFacade } from '../src/modules/inventory/inventory.facade.js';
import { OrderCreationService } from '../src/modules/orders/services/order-creation.service.js';
import { OrderPricingPreviewService } from '../src/modules/orders/services/order-pricing-preview.service.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';
import { authorizeTestToken } from '../src/modules/auth/testing/factories/token-payload.factory.js';
import { SaveBookingPageDto } from '../src/modules/booking-channels/dto/save-booking-page.dto.js';
import { BookingPagesService } from '../src/modules/booking-channels/services/booking-pages.service.js';
import { plainToInstance } from 'class-transformer';

/**
 * The lock order (CLAUDE.md, «Lock order») against a real PostgreSQL: writes that used to
 * deadlock run side by side many times and all pass without a single retry.
 * - A sale of a product and a certificate locked the limited promotions and then wrote the
 *   certificate number to the Brand row, while a booking held the Brand row FOR SHARE and waited
 *   for the limits. The number now lives in its own BrandCounter row.
 * - A stock receipt held the Brand row FOR SHARE and waited for the balances a sale held while
 *   it wrote the number to the Brand row.
 * - A booking edit locked the abonements and then the limits, a create the other way round.
 * - Adding and removing a service (P2) takes the same order as any edit.
 * - An abonement release held the abonement and wrote a price layer with a limited promotion,
 *   whose foreign key waited for the promotion a booking edit held FOR UPDATE.
 * - A booking page write takes the brand page limits and then the page row; the draft page of a
 *   location takes the location subject lock and then the same limits (docs/booking-network-tech.md).
 * The spec makes its own brand and removes it in afterAll; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-locks-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };
const ROUNDS = 12;

interface World {
  brandId: string;
  locationId: string;
  date: string;
  staffId: string;
  haircut: string;
  coloring: string;
  productId: string;
  productLocationId: string;
  certificateTemplateId: string;
  regular: { id: string; phone: string };
  holder: { id: string; phone: string };
}

describe.skipIf(!url)('Lock order on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let world: World;
  let retries: string[] = [];
  const appRole = process.env.APP_ROLE;

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((message) => {
      if (String(message).startsWith('transaction retry'))
        retries.push(String(message));
    });
    world = await seed();
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  }, 300_000);

  beforeEach(() => {
    retries = [];
  });

  afterAll(async () => {
    // By the mark: a seed that failed halfway is removed too.
    for (const brand of await db.brand.findMany({ where: { name: MARK } }))
      await cleanup(brand.id);
    await app?.close();
    await db.$disconnect();
    vi.restoreAllMocks();
    if (appRole === undefined) delete process.env.APP_ROLE;
    else process.env.APP_ROLE = appRole;
  });

  async function seed(): Promise<World> {
    const today = TimeUtils.zonedDateStr(new Date(), TIMEZONE);
    const date = TimeUtils.addDaysStr(today, 10);
    const brand = await db.brand.create({ data: { name: MARK } });
    const location = await db.location.create({
      data: {
        brandId: brand.id,
        name: MARK,
        countryCode: 'BY',
        currency: 'BYN',
        timezone: TIMEZONE,
        isBookingConfirmationRequired: false,
      },
    });
    const service = async (title: string, price: number) =>
      (
        await db.service.create({
          data: {
            performerKind: 'PERSON',
            durationMode: 'FIXED',
            locationId: location.id,
            title,
            price,
            durationMinutes: 30,
          },
        })
      ).id;
    const haircut = await service('haircut', 40);
    const coloring = await service('coloring', 100);
    const staff = await db.staff.create({
      data: { kind: 'PERSON', locationId: location.id, name: 'Анна' },
    });
    await db.staffService.createMany({
      data: [haircut, coloring].map((serviceId) => ({
        kind: 'PERSON',
        staffId: staff.id,
        serviceId,
      })),
    });
    await db.staffShift.create({
      data: {
        staffId: staff.id,
        date: new Date(`${date}T00:00:00.000Z`),
        startMinute: 480,
        endMinute: 1320,
      },
    });
    // A limited promotion on services and products: every write below locks it.
    await db.priceRule.create({
      data: {
        locationId: location.id,
        scheduleType: PriceScheduleType.WEEKLY,
        name: 'limited',
        publicName: 'Минус 10',
        appliesToAllServices: true,
        appliesToAllProducts: true,
        kind: PriceRuleKind.PROMOTION,
        valueType: PriceValueType.PERCENT,
        value: 10,
        channels: [PromotionChannel.ADMIN],
        usageLimitTotal: 100_000,
      },
    });
    const product = await db.product.create({
      data: {
        brandId: brand.id,
        name: `${MARK} шампунь`,
        unit: ProductUnit.PIECE,
        locations: {
          create: {
            locationId: location.id,
            retailPrice: '10.00',
            trackInventory: true,
          },
        },
      },
      include: { locations: true },
    });
    const certificate = await db.certificateTemplate.create({
      data: {
        brandId: brand.id,
        name: `${MARK} сертификат`,
        amountType: CertificateAmountType.FIXED,
        amount: '50.00',
        validityValue: 3,
        validityUnit: ValidityUnit.MONTH,
        forServices: true,
        forProducts: true,
        terms: 'e2e',
      },
    });
    const client = async (firstName: string, phone: string) => ({
      id: (
        await db.client.create({
          data: { brandId: brand.id, firstName, lastName: 'e2e', phone },
        })
      ).id,
      phone,
    });
    const regular = await client('regular', '+375290002201');
    const holder = await client('holder', '+375290002202');
    // An abonement of the holder for haircuts with plenty of visits.
    const template = await db.abonementTemplate.create({
      data: {
        brandId: brand.id,
        name: `${MARK} абонемент`,
        price: 100,
        counterMode: AbonementCounterMode.PER_SERVICE,
        validityValue: 1,
        validityUnit: ValidityUnit.MONTH,
        startMode: AbonementStartMode.ON_SALE,
      },
    });
    const line = await db.abonementTemplateLine.create({
      data: {
        templateId: template.id,
        title: 'Стрижка',
        visits: 100,
        sortOrder: 0,
        services: { create: [{ serviceId: haircut, locationId: location.id }] },
      },
    });
    const soldAt = new Date(`${today}T08:00:00.000Z`);
    const soldOrder = await db.order.create({
      data: {
        number: Math.floor(Math.random() * 1000000000) + 1,
        locationId: location.id,
        clientId: holder.id,
        currency: 'BYN',
        occurredAt: soldAt,
        createdByName: MARK,
        items: {
          create: {
            locationId: location.id,
            type: OrderItemType.ABONEMENT,
            catalogItemId: template.id,
            title: template.name,
            quantity: 1,
            baseUnitPrice: 100,
            listUnitPrice: 100,
            unitPrice: 100,
            lineSubtotal: 100,
            lineTotal: 100,
          },
        },
      },
      include: { items: true },
    });
    const account = await db.loyaltyAccount.create({
      data: {
        brandId: brand.id,
        type: LoyaltyAccountType.ABONEMENT,
        status: LoyaltyAccountStatus.ACTIVE,
        clientId: holder.id,
        serialNumber: 1,
        name: template.name,
        initialAmount: 100,
        balance: 100,
        currency: 'BYN',
        validUntil: new Date(
          `${TimeUtils.addDaysStr(today, 60)}T00:00:00.000Z`,
        ),
        timezone: TIMEZONE,
        soldLocationId: location.id,
        orderId: soldOrder.id,
        orderItemId: soldOrder.items[0].id,
        issuedAt: soldAt,
        abonement: {
          create: {
            templateId: template.id,
            counterMode: AbonementCounterMode.PER_SERVICE,
            price: 100,
            startMode: AbonementStartMode.ON_SALE,
            validFrom: new Date(`${today}T00:00:00.000Z`),
            validityValue: 2,
            validityUnit: ValidityUnit.MONTH,
            freezeMaxTimes: 2,
            freezeMaxDays: 30,
            valueLeft: 0,
          },
        },
        locations: { create: [{ locationId: location.id }] },
      },
    });
    await db.abonementCounter.create({
      data: {
        accountId: account.id,
        templateLineId: line.id,
        title: line.title,
        initialVisits: 100,
        balance: 100,
        visitPrice: 1,
        sortOrder: 0,
      },
    });
    return {
      brandId: brand.id,
      locationId: location.id,
      date,
      staffId: staff.id,
      haircut,
      coloring,
      productId: product.id,
      productLocationId: product.locations[0].id,
      certificateTemplateId: certificate.id,
      regular,
      holder,
    };
  }

  /** Everything of the brand, children first. */
  async function cleanup(brandId: string): Promise<void> {
    await db.$transaction(
      async (tx) => {
        const location = await tx.location.findFirst({ where: { brandId } });
        const locationId = location?.id ?? '';
        await tx.domainEvent.deleteMany({ where: { brandId } });
        await tx.auditLog.deleteMany({ where: { brandId } });
        await tx.staffEarning.deleteMany({ where: { locationId } });
        await tx.loyaltyEntry.deleteMany({ where: { account: { brandId } } });
        await tx.payment.deleteMany({ where: { locationId } });
        await tx.paymentOperation.deleteMany({ where: { locationId } });
        await tx.orderOperation.deleteMany({ where: { locationId } });
        await tx.inventoryMovement.updateMany({
          where: { locationId },
          data: { reversedMovementId: null },
        });
        await tx.inventoryMovement.deleteMany({ where: { locationId } });
        await tx.inventoryDocument.deleteMany({ where: { locationId } });
        await tx.inventoryBalance.deleteMany({
          where: { productLocation: { locationId } },
        });
        await tx.booking.deleteMany({ where: { locationId } });
        await tx.abonementCounter.deleteMany({
          where: { account: { brandId } },
        });
        await tx.loyaltyAccount.deleteMany({ where: { brandId } });
        await tx.order.deleteMany({ where: { locationId } });
        await tx.abonementTemplate.deleteMany({ where: { brandId } });
        await tx.certificateTemplate.deleteMany({ where: { brandId } });
        await tx.product.deleteMany({ where: { brandId } });
        await tx.client.deleteMany({ where: { brandId } });
        await tx.location.deleteMany({ where: { brandId } });
        await tx.brand.delete({ where: { id: brandId } });
      },
      { timeout: 60_000 },
    );
  }

  /** Posts a receipt of `quantity` pieces at 4.00. */
  async function receive(quantity: string): Promise<void> {
    const inventory = app.get(InventoryFacade);
    const draft = await inventory.createDocument(
      world.locationId,
      {
        type: InventoryDocumentType.RECEIPT,
        occurredAt: new Date(Date.now() - 60_000).toISOString(),
        items: [{ productId: world.productId, quantity, unitCost: '4.00' }],
      } as never,
      actor,
    );
    await inventory.changeDocumentStatus(
      draft,
      InventoryDocumentTargetStatus.POSTED,
      actor,
    );
  }

  /** The total the sale form would expect for one product and one certificate. */
  async function saleTotal(): Promise<string> {
    const preview = await app.get(OrderPricingPreviewService).preview(
      world.locationId,
      {
        items: [{ productId: world.productId, quantity: '1' }],
        certificates: [{ templateId: world.certificateTemplateId }],
      } as never,
      false,
      { canReadPurchaseCost: false },
    );
    return preview.totalAmount.toFixed(2);
  }

  /** A confirmed sale of one product (limited promotion, stock) and one certificate (number). */
  function sell(expectedTotal: string) {
    return app.get(OrderCreationService).create(
      world.locationId,
      {
        confirmImmediately: true,
        idempotencyKey: `${MARK}-${randomUUID()}`,
        expectedTotal,
        items: [{ productId: world.productId, quantity: '1' }],
        certificates: [{ templateId: world.certificateTemplateId }],
      } as never,
      actor,
    );
  }

  /** A manual booking of both services at custom time: the limited promotion applies. */
  function book(client: World['regular'], round: number) {
    const hour = String(8 + (round % 12)).padStart(2, '0');
    return app.get(BookingCommands).createManual(
      world.locationId,
      {
        serviceIds: [world.haircut, world.coloring],
        startAt: `${world.date}T${hour}:00:00`,
        staffId: world.staffId,
        firstName: 'e2e',
        phone: client.phone,
        clientId: client.id,
        isCustomTime: true,
      } as never,
      actor,
    );
  }

  /** Every promise of the rounds settled; the rejected ones, for a readable failure. */
  async function settle(
    rounds: Array<() => Promise<unknown>[]>,
  ): Promise<unknown[]> {
    const failures: unknown[] = [];
    for (const round of rounds) {
      const results = await Promise.allSettled(round());
      for (const result of results)
        if (result.status === 'rejected') failures.push(result.reason);
    }
    return failures;
  }

  async function certificateNumbers(): Promise<number[]> {
    const rows = await db.loyaltyAccount.findMany({
      where: { brandId: world.brandId, type: LoyaltyAccountType.CERTIFICATE },
      select: { serialNumber: true },
      orderBy: { serialNumber: 'asc' },
    });
    return rows.map((row) => row.serialNumber ?? 0);
  }

  it('sells certificates while bookings are created, without a deadlock or a gap in numbers', async () => {
    await receive(String(ROUNDS * 3));
    const total = await saleTotal();
    const before = (await certificateNumbers()).length;
    const failures = await settle(
      Array.from({ length: ROUNDS }, (_, round) => () => [
        sell(total),
        book(world.regular, round),
      ]),
    );
    expect(failures).toEqual([]);
    expect(retries).toEqual([]);
    const numbers = await certificateNumbers();
    expect(numbers).toEqual(
      Array.from({ length: before + ROUNDS }, (_, index) => index + 1),
    );
    const counter = await db.brandCounter.findUnique({
      where: {
        brandId_kind: {
          brandId: world.brandId,
          kind: BrandCounterKind.CERTIFICATE,
        },
      },
    });
    expect(counter?.value).toBe(numbers.length);
  }, 120_000);

  it('posts stock receipts while products and certificates are sold, without a deadlock', async () => {
    await receive(String(ROUNDS));
    const total = await saleTotal();
    const stockBefore = await db.inventoryBalance.findUniqueOrThrow({
      where: { productLocationId: world.productLocationId },
    });
    const failures = await settle(
      Array.from({ length: ROUNDS }, () => () => [receive('1'), sell(total)]),
    );
    expect(failures).toEqual([]);
    expect(retries).toEqual([]);
    const stockAfter = await db.inventoryBalance.findUniqueOrThrow({
      where: { productLocationId: world.productLocationId },
    });
    // Each round received one piece and sold one.
    expect(stockAfter.quantityOnHand.toString()).toBe(
      stockBefore.quantityOnHand.toString(),
    );
  }, 120_000);

  it('edits a booking on an abonement while another one is created on it, both with a limited promotion', async () => {
    const bookings = app.get(BookingsFacade);
    const selection = app.get(BookingSelectionService);
    const first = await book(world.holder, 0);
    // The haircut goes by the abonement, the coloring takes the limited promotion.
    expect(first.items.map((item) => item.abonementAccountId !== null)).toEqual(
      [true, false],
    );
    const edits = async () => {
      const old = await bookings.findById(first.id);
      const preview = await selection.price(
        world.locationId,
        {
          serviceIds: [world.haircut, world.coloring],
          startAt: `${world.date}T08:00:00`,
          staffId: world.staffId,
          clientId: world.holder.id,
          bookingId: first.id,
        } as never,
        { cabinet: true },
      );
      return bookings.update(old, actor, {
        pricing: BookingRepricingMode.RECALCULATE,
        expectedTotal: preview.serviceTotal.toFixed(2),
      } as never);
    };
    const failures = await settle(
      Array.from({ length: ROUNDS }, (_, round) => () => [
        edits(),
        book(world.holder, round + 1),
      ]),
    );
    expect(failures).toEqual([]);
    expect(retries).toEqual([]);
    const created = await db.bookingItem.count({
      where: {
        booking: { locationId: world.locationId, clientId: world.holder.id },
        abonementAccountId: { not: null },
      },
    });
    expect(created).toBe(ROUNDS + 1);
  }, 120_000);

  it('adds and removes a service while bookings are created on the same abonement', async () => {
    const bookings = app.get(BookingsFacade);
    const first = await book(world.holder, 0);
    // The coloring with the limited promotion goes and comes back, round after round.
    const recompose = async () => {
      const old = await bookings.findById(first.id);
      const coloring = old.items.find(
        (item) => item.serviceId === world.coloring,
      );
      return bookings.update(old, actor, {
        ...(coloring
          ? { removeItemIds: [coloring.id] }
          : { addItems: [{ serviceId: world.coloring }] }),
        expectedTotal: '100000.00',
      } as never);
    };
    const failures = await settle(
      Array.from({ length: ROUNDS }, (_, round) => () => [
        recompose(),
        book(world.holder, round + 1),
      ]),
    );
    expect(failures).toEqual([]);
    expect(retries).toEqual([]);
  }, 120_000);

  it('takes bookings off an abonement while one of them is edited with a limited promotion', async () => {
    const bookings = app.get(BookingsFacade);
    const release = app.get(BookingAbonementReleaseService);
    const loyalty = app.get(LoyaltyFacade);
    const service = app.get(DatabaseService);
    const byAbonement = { abonementAccountId: { not: null } };
    const failures: unknown[] = [];
    for (let round = 0; round < ROUNDS; round++) {
      const { id } = await book(world.holder, round);
      const { abonementAccountId } = await db.bookingItem.findFirstOrThrow({
        where: { bookingId: id, ...byAbonement },
      });
      const old = await bookings.findById(id);
      failures.push(
        ...(await settle([
          () => [
            // As BookingAbonementReleaseSubscriber does.
            service.$transaction(async () => {
              await withSubjectLock({
                type: AuditEntity.LOYALTY_ACCOUNT,
                id: abonementAccountId!,
              });
              await loyalty.lockAbonementAccounts([abonementAccountId!]);
              await release.release({
                accountId: abonementAccountId!,
                reason: 'REFUND',
              });
            }),
            bookings.update(old, actor, {
              pricing: BookingRepricingMode.RECALCULATE,
              expectedTotal: '100000.00',
            } as never),
          ],
        ])),
      );
      expect(
        await db.bookingItem.count({
          where: { bookingId: id, ...byAbonement },
        }),
      ).toBe(0);
    }
    // The edit that comes second finds the booking changed since it was opened.
    expect(
      failures.filter(
        (error) =>
          (error as { errorCode?: string }).errorCode !==
          ErrorCode.BOOKING_CONCURRENT_UPDATE.code,
      ),
    ).toEqual([]);
    expect(retries).toEqual([]);
  }, 120_000);

  it('gives the last use of a limited promotion to one of two bookings made at once', async () => {
    const rule = await db.priceRule.findFirstOrThrow({
      where: { locationId: world.locationId, usageLimitTotal: { not: null } },
    });
    const uses = async () =>
      (await db.booking.count({
        where: {
          locationId: world.locationId,
          items: { some: { priceAdjustments: { some: { ruleId: rule.id } } } },
        },
      })) +
      (await db.order.count({
        where: {
          locationId: world.locationId,
          bookingId: null,
          items: { some: { priceAdjustments: { some: { ruleId: rule.id } } } },
        },
      }));
    const setLimit = (usageLimitTotal: number | null) =>
      db.priceRule.update({
        where: { id: rule.id },
        data: { usageLimitTotal },
      });
    try {
      for (let round = 0; round < ROUNDS; round++) {
        const limit = (await uses()) + 1;
        await setLimit(limit);
        const failures = await settle([
          () => [book(world.regular, round), book(world.holder, round + 6)],
        ]);
        expect(
          failures.filter(
            (error) =>
              (error as { errorCode?: string }).errorCode !==
              ErrorCode.PROMOTION_NOT_APPLICABLE.code,
          ),
        ).toEqual([]);
        expect(await uses()).toBe(limit);
      }
    } finally {
      await setLimit(rule.usageLimitTotal);
    }
    expect(retries).toEqual([]);
  }, 120_000);

  it('edits a booking page while the draft page of its location is checked, without a deadlock', async () => {
    const pages = app.get(BookingPagesService);
    const token = authorizeTestToken({
      sub: 'user-1',
      role: 'USER',
      brandMemberships: [],
      locationMemberships: [
        { locationId: world.locationId, brandId: world.brandId, role: 'OWNER' },
      ],
    } as never);
    const dto = (title: string) =>
      plainToInstance(SaveBookingPageDto, {
        title,
        heading: null,
        slug: `${MARK}-page`,
        tagline: '',
        html: '',
        metaTitle: '',
        metaDescription: '',
        coverFileId: null,
        form: {
          paletteId: 'INK',
          customPalette: null,
          headline: 'Запись',
          caption: '',
          showStaff: true,
          showResources: false,
          showBranding: true,
        },
      });
    const page = await pages.create(
      world.locationId,
      dto('page'),
      token,
      actor,
    );
    const failures = await settle(
      Array.from({ length: ROUNDS }, (_, round) => () => [
        pages.update(
          world.locationId,
          page.id,
          dto(`page ${round}`),
          token,
          actor,
        ),
        pages.createDraft(world.locationId, actor),
        pages.update(
          world.locationId,
          page.id,
          dto(`page ${round} b`),
          token,
          actor,
        ),
      ]),
    );
    expect(failures).toEqual([]);
    expect(retries).toEqual([]);
    expect(
      await db.bookingPage.count({ where: { locationId: world.locationId } }),
    ).toBe(1);
  }, 120_000);
});
