import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  AbonementCounterMode,
  AbonementStartMode,
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  OrderItemType,
  PriceRuleKind,
  PriceRuleTargetType,
  PriceScheduleType,
  PriceValueType,
  PrismaClient,
  ProductUnit,
  PromotionChannel,
  PromotionClientFilter,
  PromotionLimitPeriod,
  ValidityUnit,
} from '@prisma/client';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { BookingCommands } from '../src/modules/bookings/booking-commands.js';
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { BookingRepricingMode } from '../src/modules/bookings/enums/booking-repricing-mode.enum.js';
import { BookingSelectionService } from '../src/modules/bookings/services/booking-selection.service.js';
import { PublicSlotPricingService } from '../src/modules/bookings/services/public-slot-pricing.service.js';
import { BookingSetupService } from '../src/modules/bookings/services/setup/booking-setup.service.js';
import { OrderCreationService } from '../src/modules/orders/services/order-creation.service.js';
import { OrderPricingPreviewService } from '../src/modules/orders/services/order-pricing-preview.service.js';
import { OrderProductTransitionService } from '../src/modules/orders/services/order-product-transition.service.js';
import { PriceExplainService } from '../src/modules/pricing/services/price-explain.service.js';
import { AppCacheService } from '../src/shared/cache/app-cache.service.js';
import { CacheDependency } from '../src/shared/cache/cache-dependency.js';
import { TimeUtils } from '../src/shared/time/time.utils.js';

/**
 * Quotes before and after the pricing session refactoring (docs/refactoring-plan.md, Ф5): one
 * brand with surcharges, limited promotions, a promo code on products, a promotion for new
 * clients, price levels, a personal price, "any staff", an abonement and products. The window,
 * slots, setup, explain and the order preview (PREVIEW) and booking creation, edit, product
 * confirmation and a sale (STORE) are recorded in order and compared with the stored file
 * byte for byte. The second case counts the queries of one booking window request. The spec
 * makes its own brand and removes it in afterAll; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const TIMEZONE = 'Europe/Minsk';
const MARK = `e2e-quotes-${randomUUID().slice(0, 8)}`;
const actor = { name: MARK, role: AuditActorRole.OWNER };
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

interface World {
  brandId: string;
  locationId: string;
  date: string;
  ids: Map<string, string>;
  staff: { top: string; standard: string; personal: string };
  services: { haircut: string; coloring: string; massage: string };
  products: { shampoo: string; wax: string };
  clients: {
    regular: { id: string; phone: string };
    newcomer: { id: string; phone: string };
    holder: { id: string; phone: string };
  };
}

describe.skipIf(!url)('Price quotes on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let world: World;
  const appRole = process.env.APP_ROLE;

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    world = await seed();
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  }, 300_000);

  afterAll(async () => {
    if (world) await cleanup(world);
    await app?.close();
    await db.$disconnect();
    if (appRole === undefined) delete process.env.APP_ROLE;
    else process.env.APP_ROLE = appRole;
  });

  async function seed(): Promise<World> {
    const ids = new Map<string, string>();
    const name = (label: string, id: string) => {
      ids.set(id, label);
      return id;
    };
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
    name('location', location.id);
    name('brand', brand.id);
    const standard = await db.priceLevel.create({
      data: { locationId: location.id, name: 'Standard', isDefault: true },
    });
    const top = await db.priceLevel.create({
      data: { locationId: location.id, name: 'Top', sortOrder: 1 },
    });
    name('level:standard', standard.id);
    name('level:top', top.id);
    const service = async (title: string, price: number) =>
      name(
        `service:${title}`,
        (
          await db.service.create({
            data: {
              performerKind: 'PERSON',
              durationMode: 'FIXED',
              locationId: location.id,
              title,
              price,
              durationMinutes: 60,
            },
          })
        ).id,
      );
    const haircut = await service('haircut', 40);
    const coloring = await service('coloring', 100);
    const massage = await service('massage', 60);
    await db.serviceLevelPrice.createMany({
      data: [
        { serviceId: haircut, priceLevelId: standard.id, price: 40 },
        { serviceId: haircut, priceLevelId: top.id, price: 50 },
        { serviceId: coloring, priceLevelId: standard.id, price: 100 },
        { serviceId: coloring, priceLevelId: top.id, price: 120 },
      ],
    });
    const staff = async (
      label: string,
      priceLevelId: string | null,
      personal: Record<string, number> = {},
    ) => {
      const created = await db.staff.create({
        data: {
          kind: 'PERSON',
          locationId: location.id,
          name: label,
          priceLevelId,
        },
      });
      await db.staffService.createMany({
        data: [haircut, coloring, massage].map((serviceId) => ({
          kind: 'PERSON',
          staffId: created.id,
          serviceId,
          price: personal[serviceId] ?? null,
        })),
      });
      await db.staffShift.create({
        data: {
          staffId: created.id,
          date: new Date(`${date}T00:00:00.000Z`),
          startMinute: 600,
          endMinute: 1260,
        },
      });
      return name(`staff:${label}`, created.id);
    };
    const topStaff = await staff('Анна', top.id);
    const standardStaff = await staff('Борис', standard.id, { [massage]: 65 });
    const personalStaff = await staff('Вера', null, {
      [haircut]: 35,
      [coloring]: 105,
      [massage]: 70,
    });
    const product = async (label: string, retailPrice: string) => {
      const created = await db.product.create({
        data: {
          brandId: brand.id,
          name: `${MARK} ${label}`,
          unit: ProductUnit.PIECE,
          locations: {
            create: {
              locationId: location.id,
              retailPrice,
              trackInventory: false,
            },
          },
        },
        include: { locations: true },
      });
      name(`product:${label}`, created.id);
      name(`productLocation:${label}`, created.locations[0].id);
      return created.id;
    };
    const shampoo = await product('shampoo', '12.50');
    const wax = await product('wax', '8.00');
    const rule = async (
      label: string,
      data: Partial<Parameters<typeof db.priceRule.create>[0]['data']>,
    ) =>
      name(
        `rule:${label}`,
        (
          await db.priceRule.create({
            data: {
              locationId: location.id,
              scheduleType: PriceScheduleType.WEEKLY,
              name: label,
              appliesToAllServices: true,
              kind: PriceRuleKind.PROMOTION,
              valueType: PriceValueType.PERCENT,
              value: 10,
              channels: [PromotionChannel.ONLINE, PromotionChannel.ADMIN],
              ...data,
            } as Parameters<typeof db.priceRule.create>[0]['data'],
          })
        ).id,
      );
    await rule('evening', {
      kind: PriceRuleKind.SURCHARGE,
      channels: [],
      intervals: { create: [{ startMinute: 18 * 60, endMinute: 21 * 60 }] },
    });
    await rule('limited', {
      publicName: 'Минус 10',
      usageLimitTotal: 2,
      usageLimitPerClient: 1,
      usageLimitPeriod: PromotionLimitPeriod.MONTH,
    });
    await rule('code-products', {
      appliesToAllServices: false,
      appliesToAllProducts: true,
      valueType: PriceValueType.AMOUNT,
      value: 5,
      publicName: 'Код на товары',
      promoCode: 'E2EGOODS',
    });
    await rule('newcomers', {
      appliesToAllServices: false,
      value: 15,
      showAsPromotion: false,
      clientFilter: PromotionClientFilter.NEW,
      targets: {
        create: [
          { targetType: PriceRuleTargetType.SERVICE, targetId: massage },
        ],
      },
    });
    await rule('code-services', {
      value: 20,
      channels: [PromotionChannel.ADMIN],
      publicName: 'Код на услуги',
      promoCode: 'E2ESERV',
      minVisitTotal: 50,
    });
    const client = async (
      label: string,
      phone: string,
      data: Record<string, unknown> = {},
    ) => {
      const created = await db.client.create({
        data: {
          brandId: brand.id,
          firstName: label,
          lastName: 'e2e',
          phone,
          ...data,
        },
      });
      name(`client:${label}`, created.id);
      return { id: created.id, phone };
    };
    const regular = await client('regular', '+375290001101', {
      importedAt: new Date('2026-01-01T00:00:00.000Z'),
      servicesDiscountPercent: 5,
      productsDiscountPercent: 3,
    });
    const newcomer = await client('newcomer', '+375290001102');
    const holder = await client('holder', '+375290001103', {
      importedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    // An abonement of the holder: haircut, 7 of 10 visits left at 10.50.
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
        visits: 10,
        sortOrder: 0,
        services: {
          create: [{ serviceId: haircut, locationId: location.id }],
        },
      },
    });
    const soldOrder = await db.order.create({
      data: {
        number: Math.floor(Math.random() * 1000000000) + 1,
        locationId: location.id,
        clientId: holder.id,
        currency: 'BYN',
        occurredAt: new Date('2026-12-01T10:00:00.000Z'),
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
        initialAmount: 10,
        balance: 10,
        currency: 'BYN',
        validUntil: new Date('2031-01-01T00:00:00.000Z'),
        timezone: TIMEZONE,
        soldLocationId: location.id,
        orderId: soldOrder.id,
        orderItemId: soldOrder.items[0].id,
        issuedAt: new Date('2026-12-01T10:00:00.000Z'),
        abonement: {
          create: {
            templateId: template.id,
            counterMode: AbonementCounterMode.PER_SERVICE,
            price: 100,
            startMode: AbonementStartMode.ON_SALE,
            validFrom: new Date('2026-12-01T00:00:00.000Z'),
            validityValue: 1,
            validityUnit: ValidityUnit.MONTH,
            freezeMaxTimes: 2,
            freezeMaxDays: 30,
            valueLeft: 0,
          },
        },
        locations: { create: [{ locationId: location.id }] },
      },
    });
    name('abonement', account.id);
    const counter = await db.abonementCounter.create({
      data: {
        accountId: account.id,
        templateLineId: line.id,
        title: line.title,
        initialVisits: 10,
        balance: 7,
        visitPrice: 10.5,
        sortOrder: 0,
      },
    });
    name('abonement:counter', counter.id);
    name('abonement:template', template.id);
    name('abonement:line', line.id);
    return {
      brandId: brand.id,
      locationId: location.id,
      date,
      ids,
      staff: {
        top: topStaff,
        standard: standardStaff,
        personal: personalStaff,
      },
      services: { haircut, coloring, massage },
      products: { shampoo, wax },
      clients: { regular, newcomer, holder },
    };
  }

  /** Everything of the brand, children first. */
  async function cleanup(current: World): Promise<void> {
    const location = current.locationId;
    await db.$transaction(async (tx) => {
      const orders = (
        await tx.order.findMany({
          where: { locationId: location },
          select: { id: true },
        })
      ).map((row) => row.id);
      const bookings = (
        await tx.booking.findMany({
          where: { locationId: location },
          select: { id: true },
        })
      ).map((row) => row.id);
      const subjects = [...orders, ...bookings];
      await tx.staffEarning.deleteMany({ where: { locationId: location } });
      await tx.loyaltyEntry.deleteMany({ where: { locationId: location } });
      await tx.payment.deleteMany({ where: { locationId: location } });
      await tx.paymentOperation.deleteMany({ where: { locationId: location } });
      await tx.orderOperation.deleteMany({ where: { locationId: location } });
      await tx.booking.deleteMany({ where: { locationId: location } });
      await tx.abonementCounter.deleteMany({
        where: { account: { brandId: current.brandId } },
      });
      await tx.loyaltyAccount.deleteMany({
        where: { brandId: current.brandId },
      });
      await tx.order.deleteMany({ where: { locationId: location } });
      await tx.domainEvent.deleteMany({
        where: { subjectId: { in: subjects } },
      });
      await tx.auditLog.deleteMany({ where: { entityId: { in: subjects } } });
      await tx.abonementTemplate.deleteMany({
        where: { brandId: current.brandId },
      });
      await tx.client.deleteMany({ where: { brandId: current.brandId } });
      await tx.location.delete({ where: { id: location } });
      await tx.brand.delete({ where: { id: current.brandId } });
    });
  }

  /** Ids as labels, dates of the visit day as <D>: the record does not depend on the run. */
  function sanitize(value: unknown): unknown {
    const json = JSON.stringify(value, (_key, item: unknown) =>
      item instanceof Map ? Object.fromEntries(item) : item,
    );
    return JSON.parse(
      json
        .replaceAll(world.date, '<D>')
        .replaceAll(MARK, '<mark>')
        .replace(UUID, (id) => world.ids.get(id) ?? '<id>'),
    );
  }

  /** Limited promotions are counted from the database again after a write. */
  async function afterWrite(): Promise<void> {
    await app
      .get(AppCacheService)
      .invalidate(CacheDependency.pricing(world.locationId));
  }

  function windowDto(extra: Record<string, unknown>) {
    return {
      serviceIds: [world.services.haircut, world.services.coloring],
      startAt: `${world.date}T18:30:00`,
      ...extra,
    } as never;
  }

  it('quotes the same lines, totals and promo codes', async () => {
    const selection = app.get(BookingSelectionService);
    const slots = app.get(PublicSlotPricingService);
    const setup = app.get(BookingSetupService);
    const explain = app.get(PriceExplainService);
    const orderPreview = app.get(OrderPricingPreviewService);
    const create = app.get(BookingCommands);
    const bookings = app.get(BookingsFacade);
    const confirmations = app.get(OrderProductTransitionService);
    const sales = app.get(OrderCreationService);
    const { locationId, services, staff, clients, products } = world;
    const record: Record<string, unknown> = {};
    const step = async (label: string, run: () => Promise<unknown>) => {
      try {
        record[label] = sanitize(await run());
      } catch (error) {
        record[label] = {
          error: (error as { errorCode?: string }).errorCode ?? String(error),
          payload: sanitize((error as { payload?: unknown }).payload ?? null),
        };
      }
    };
    const window = (dto: Record<string, unknown>, cabinet: boolean) =>
      selection.price(locationId, windowDto(dto), {
        cabinet,
        canReadPurchaseCost: cabinet,
      });
    const quoteOf = (result: {
      items: unknown[];
      totalAmount?: unknown;
      promoCode?: unknown;
    }) => result;

    // PREVIEW: the booking window, cabinet and online.
    await step('window.cabinet.regular.code', async () =>
      quoteOf(
        await window(
          {
            clientId: clients.regular.id,
            promoCode: 'E2EGOODS',
            products: [
              { productId: products.shampoo, quantity: '2' },
              { productId: products.wax, quantity: '1' },
            ],
          },
          true,
        ),
      ),
    );
    await step('window.cabinet.services-code', () =>
      window({ clientId: clients.regular.id, promoCode: 'E2ESERV' }, true),
    );
    await step('window.online.newcomer', () =>
      window(
        {
          serviceIds: [services.massage, services.haircut],
          clientPhone: clients.newcomer.phone,
          products: [{ productId: products.wax, quantity: '3' }],
        },
        false,
      ),
    );
    await step('window.online.unknown.no-start', () =>
      window({ startAt: undefined, promoCode: 'E2EGOODS' }, false),
    );
    await step('window.cabinet.holder.abonement', () =>
      window(
        {
          serviceIds: [services.haircut],
          staffId: staff.standard,
          clientId: clients.holder.id,
        },
        true,
      ),
    );
    await step('window.cabinet.picks', () =>
      window(
        {
          serviceIds: undefined,
          items: [
            {
              serviceId: services.haircut,
              staffId: staff.top,
              promotion: { mode: 'NONE' },
            },
            {
              serviceId: services.coloring,
              promotion: {
                mode: 'RULE',
                ruleId: [...world.ids].find(
                  ([, l]) => l === 'rule:limited',
                )![0],
              },
            },
          ],
          clientId: clients.regular.id,
          products: [
            {
              productId: products.shampoo,
              quantity: '1',
              promotion: { mode: 'CLIENT_DISCOUNT' },
            },
          ],
        },
        true,
      ),
    );
    await step('window.cabinet.not-applicable', () =>
      window(
        {
          serviceIds: undefined,
          items: [
            {
              serviceId: services.haircut,
              promotion: {
                mode: 'RULE',
                ruleId: [...world.ids].find(
                  ([, l]) => l === 'rule:newcomers',
                )![0],
              },
            },
          ],
          clientId: clients.regular.id,
        },
        true,
      ),
    );

    // PREVIEW: slots, setup, explain, the order form.
    await step('slots.public', () =>
      slots.getSlots(locationId, {
        serviceIds: [services.haircut],
        promoCode: 'E2EGOODS',
      } as never),
    );
    await step('setup', async () => {
      const result = await setup.getBookingSetup(locationId, {
        listPrices: true,
      });
      return { prices: result.prices, promotions: result.promotions };
    });
    await step('setup.resolve', () =>
      setup.resolveBookingSelection(locationId, {
        serviceIds: [services.haircut, services.coloring],
        startAt: `${world.date}T18:30:00`,
        clientPhone: clients.newcomer.phone,
      } as never),
    );
    await step('explain.service.any', () =>
      explain.explain(locationId, {
        serviceId: services.coloring,
        staffId: null,
        date: world.date,
        time: '19:00',
        channel: PromotionChannel.ADMIN,
        clientId: clients.regular.id,
        promoCode: 'E2ESERV',
      } as never),
    );
    await step('explain.service.imagined-new', () =>
      explain.explain(locationId, {
        serviceId: services.massage,
        staffId: staff.standard,
        date: world.date,
        time: '12:00',
        clientType: 'NEW',
      } as never),
    );
    await step('explain.product.sale', () =>
      explain.explain(locationId, {
        productId: products.shampoo,
        quantity: '2',
        staffId: null,
        date: world.date,
        time: '12:00',
        clientId: clients.regular.id,
        promoCode: 'E2EGOODS',
      } as never),
    );
    await step('order.preview.sale', () =>
      orderPreview.preview(
        locationId,
        {
          items: [{ productId: products.shampoo, quantity: '2' }],
          clientId: clients.regular.id,
          promoCode: 'E2EGOODS',
        } as never,
        true,
        { canReadPurchaseCost: true },
      ),
    );

    // STORE: a booking with products, an edit, a confirmation of its products, a sale.
    const created = await create.createManual(
      locationId,
      {
        serviceIds: [services.haircut, services.coloring],
        startAt: `${world.date}T18:30:00`,
        firstName: 'regular',
        phone: clients.regular.phone,
        clientId: clients.regular.id,
        isCustomTime: true,
        promoCode: 'E2EGOODS',
        products: [
          { productId: products.shampoo, quantity: '2' },
          { productId: products.wax, quantity: '1' },
        ],
      } as never,
      actor,
      { canOverridePrice: true, canAdjustStock: false },
    );
    world.ids.set(created.id, 'booking:regular');
    await afterWrite();
    const stored = async (bookingId: string) => {
      const booking = await db.booking.findUniqueOrThrow({
        where: { id: bookingId },
        include: {
          items: {
            orderBy: { sortOrder: 'asc' },
            include: { priceAdjustments: { orderBy: { sortOrder: 'asc' } } },
          },
        },
      });
      const order = await db.order.findFirst({
        where: { bookingId },
        include: {
          items: {
            orderBy: [{ type: 'asc' }, { title: 'asc' }],
            include: { priceAdjustments: { orderBy: { sortOrder: 'asc' } } },
          },
        },
      });
      return {
        promoCode: booking.promoCode,
        items: booking.items.map((item) => ({
          serviceId: item.serviceId,
          staffId: item.staffId,
          basePrice: item.basePrice,
          staffPrice: item.staffPrice,
          listPrice: item.listPrice,
          discountTotal: item.discountTotal,
          chargedPrice: item.chargedPrice,
          customPrice: item.customPrice,
          discountChoice: item.discountChoice,
          abonementCounterId: item.abonementCounterId,
          adjustments: item.priceAdjustments.map((layer) => ({
            kind: layer.kind,
            ruleId: layer.ruleId,
            amount: layer.amount,
          })),
        })),
        products: (order?.items ?? []).map((item) => ({
          type: item.type,
          status: item.status,
          catalogItemId: item.catalogItemId,
          quantity: item.quantity,
          listUnitPrice: item.listUnitPrice,
          unitPrice: item.unitPrice,
          discountTotal: item.discountTotal,
          lineTotal: item.lineTotal,
          adjustments: item.priceAdjustments.map((layer) => ({
            kind: layer.kind,
            ruleId: layer.ruleId,
            amount: layer.amount,
          })),
        })),
        total: order?.totalAmount ?? null,
      };
    };
    await step('store.create.regular', () => stored(created.id));

    const second = await create.createManual(
      locationId,
      {
        serviceIds: [services.massage],
        startAt: `${world.date}T12:00:00`,
        firstName: 'newcomer',
        phone: clients.newcomer.phone,
        isCustomTime: true,
      } as never,
      actor,
    );
    world.ids.set(second.id, 'booking:newcomer');
    await afterWrite();
    await step('store.create.newcomer', () => stored(second.id));

    const third = await create.createManual(
      locationId,
      {
        serviceIds: [services.haircut],
        startAt: `${world.date}T13:00:00`,
        firstName: 'holder',
        staffId: staff.standard,
        phone: clients.holder.phone,
        clientId: clients.holder.id,
        isCustomTime: true,
      } as never,
      actor,
    );
    world.ids.set(third.id, 'booking:holder');
    await afterWrite();
    await step('store.create.holder', () => stored(third.id));

    // PREVIEW after the writes: the limit is used up for the regular client.
    await step('window.cabinet.edit', () =>
      window(
        {
          clientId: clients.regular.id,
          bookingId: created.id,
          promoCode: 'E2EGOODS',
          products: [{ productId: products.wax, quantity: '2' }],
        },
        true,
      ),
    );
    await step('window.cabinet.limit-used', () =>
      window({ clientId: clients.newcomer.id }, true),
    );
    await step('slots.reschedule', async () =>
      slots.getRescheduleSlots(
        await bookings.findById(created.id),
        world.date,
        world.date,
      ),
    );
    await step('order.preview.booking', () =>
      orderPreview.preview(
        locationId,
        {
          bookingId: created.id,
          items: [
            { productId: products.shampoo, quantity: '2' },
            { productId: products.wax, quantity: '1' },
          ],
        } as never,
        true,
        { canReadPurchaseCost: false },
      ),
    );

    // STORE: the edit recalculates every item with the services code.
    await step('store.edit', async () => {
      const booking = await bookings.findById(created.id);
      const preview = await selection.price(
        locationId,
        windowDto({
          clientId: clients.regular.id,
          bookingId: created.id,
          promoCode: 'E2ESERV',
        }),
        { cabinet: true },
      );
      await bookings.update(booking, actor, {
        promoCode: 'E2ESERV',
        pricing: BookingRepricingMode.RECALCULATE,
        expectedTotal: preview.serviceTotal.toFixed(2),
      } as never);
      await afterWrite();
      return stored(created.id);
    });
    await step('store.confirm-products', async () => {
      const order = await db.order.findFirstOrThrow({
        where: { bookingId: created.id },
        include: { items: true },
      });
      const preview = await orderPreview.preview(
        locationId,
        {
          bookingId: created.id,
          items: order.items
            .filter((item) => item.type === OrderItemType.PRODUCT)
            .map((item) => ({
              productId: item.catalogItemId!,
              quantity: item.quantity.toString(),
            })),
        } as never,
        true,
        { canReadPurchaseCost: false },
      );
      await confirmations.confirmItems(
        locationId,
        order.id,
        {
          itemIds: order.items
            .filter((item) => item.type === OrderItemType.PRODUCT)
            .map((item) => item.id),
          expectedTotal: preview.totalAmount.toFixed(2),
          idempotencyKey: randomUUID(),
        },
        actor,
      );
      await afterWrite();
      return stored(created.id);
    });
    await step('store.sale', async () => {
      const dto = {
        items: [
          { productId: products.shampoo, quantity: '1' },
          { productId: products.wax, quantity: '2' },
        ],
        clientId: clients.regular.id,
        promoCode: 'E2EGOODS',
      };
      const preview = await orderPreview.preview(
        locationId,
        dto as never,
        true,
        { canReadPurchaseCost: false },
      );
      const order = await sales.create(
        locationId,
        {
          ...dto,
          confirmImmediately: true,
          idempotencyKey: randomUUID(),
          expectedTotal: preview.totalAmount.toFixed(2),
        } as never,
        actor,
      );
      await afterWrite();
      return {
        promoCode: order.promoCode,
        total: order.totalAmount,
        // The response lists the stored items in no fixed order.
        lines: [...order.items]
          .sort((a, b) => Number(a.listUnitPrice) - Number(b.listUnitPrice))
          .map((item) => ({
            catalogItemId: item.catalogItemId,
            listUnitPrice: item.listUnitPrice,
            discountTotal: item.discountTotal,
            lineTotal: item.lineTotal,
          })),
      };
    });
    await step('order.preview.sale.after', () =>
      orderPreview.preview(
        locationId,
        {
          items: [{ productId: products.shampoo, quantity: '1' }],
          clientId: clients.regular.id,
        } as never,
        true,
        { canReadPurchaseCost: false },
      ),
    );

    await expect(JSON.stringify(record, null, 2)).toMatchFileSnapshot(
      './__snapshots__/pricing-quotes.json',
    );
  }, 300_000);

  it('counts the queries of one booking window request', async () => {
    const selection = app.get(BookingSelectionService);
    const request = () =>
      selection.price(
        world.locationId,
        windowDto({
          clientId: world.clients.regular.id,
          promoCode: 'E2EGOODS',
          products: [{ productId: world.products.shampoo, quantity: '1' }],
        }),
        { cabinet: true, canReadPurchaseCost: true },
      );
    // Warm caches first: the count is of a repeated request.
    await request();
    const spy = vi.spyOn(pg.Client.prototype, 'query');
    try {
      await request();
      const count = spy.mock.calls.length;
      process.stdout.write(`\nbooking window queries: ${count}\n`);
      // 78 before the pricing session (two contexts, two books), 49 with one session, 51 since
      // visits hold time through booking items (Ф8: one read per staff check, no copies), 52 with
      // the bonus program read for the level discount, 60 with the work rule (docs/resources-rental-tech.md, 4.2):
      // performer kinds and the location hours, read twice with the cache off as here;
      // 66 with group sessions in every read of the day, 56 since the day is read once for all services
      // (CalendarFacade.freeStaffByLine).
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual(56);
    } finally {
      spy.mockRestore();
    }
  });
});
