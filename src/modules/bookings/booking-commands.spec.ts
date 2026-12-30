import { wholeLineEnds } from './testing/whole-line-ends.js';
import { bookingAbonementStub } from './testing/booking-abonement.stub.js';
import { HttpStatus } from '@nestjs/common';
import {
  AnyStaffRule,
  BookingVisibility,
  OrderItemType,
  PriceRuleKind,
  Prisma,
} from '@prisma/client';
import { activeTransaction } from '../../shared/database/transactions/transaction-context.js';
import { testDb } from '../../shared/database/transactions/testing/test-database.js';
import { PromotionChannel } from '../pricing/engine/enums/promotion-channel.enum.js';
import { PromoCodeStatus } from '../pricing/engine/enums/promo-code-status.enum.js';
import { ReadConsistency } from '../../shared/cache/enums/read-consistency.enum.js';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { AuditActorRole } from '../audit/enums/audit-actor-role.enum.js';
import { OrderPricingCalculator } from '../orders/calculators/order-pricing.calculator.js';
import { PricingFacade } from '../pricing/pricing.facade.js';
import { PricingMode } from '../pricing/enums/pricing-mode.enum.js';
import { PricingSession } from '../pricing/session/pricing-session.js';
import { PricingSnapshotService } from '../pricing/services/pricing-snapshot.service.js';
import { PriceRuleRecord } from '../pricing/interfaces/price-rule-record.interface.js';
import { priceRuleRecord } from '../pricing/testing/price-rule-record.factory.js';
import { BookingPricingResponseDto } from './dto/booking-pricing-response.dto.js';
import { DiscountChoiceMode } from '../pricing/engine/enums/discount-choice-mode.enum.js';
import { CreateBookingDto } from './dto/create-booking.dto.js';
import { PublicCreateBookingDto } from './dto/public-create-booking.dto.js';
import { ManualCreateBookingDto } from './dto/manual-create-booking.dto.js';
import { BookingChannel } from './enums/booking-channel.enum.js';
import { BookingStatus } from './enums/booking-status.enum.js';
import { TrafficSource } from '../booking-traffic/enums/traffic-source.enum.js';
import { BookingCreated } from './events/booking.events.js';
import { BookingEventsService } from './services/booking-events.service.js';
import { bookingCommandsOf } from './testing/factories/booking-commands.factory.js';
import { booking } from './testing/factories/booking.factory.js';
import { BookingSchedulingService } from './services/booking-scheduling.service.js';
import { BookingStaffLoadService } from './services/booking-staff-load.service.js';
import {
  pricingContextStub,
  pricingSubjects,
} from '../pricing/testing/pricing-context.stub.js';
import { PricingContextService } from '../pricing/services/pricing-context.service.js';
import { BookingSelectionService } from './services/booking-selection.service.js';
import { AbonementChoiceMode } from '../pricing/engine/enums/abonement-choice-mode.enum.js';
import { phoneGuardStub } from './testing/phone-guard.stub.js';
import { BookingSlotLockService } from './services/booking-slot-lock.service.js';
import { loyaltyStub } from './testing/loyalty.stub.js';

const dto: CreateBookingDto = {
  serviceId: 'service-1',
  staffId: 'staff-1',
  startAt: '2026-09-20T10:00:00',
  firstName: 'Анна',
  lastName: 'Иванова',
  phone: '+375291112233',
};

/** An online request at the total the guest saw: one 50.00 service. */
const publicDto: PublicCreateBookingDto = {
  ...dto,
  expectedTotal: '50.00',
  idempotencyKey: '00000000-0000-4000-8000-000000000001',
};

const publicAttribution = {
  channel: BookingChannel.PUBLIC_PAGE,
  bookingPageId: null,
  bookingWidgetId: null,
};

const directTraffic = {
  source: TrafficSource.DIRECT,
  detail: null,
  touch: null,
};

function channelDeps(): [never] {
  return [{ assertAllowed: vi.fn().mockResolvedValue(undefined) } as never];
}

function commercialDeps(): [never, OrderPricingCalculator] {
  return [{ syncForBooking: vi.fn() } as never, new OrderPricingCalculator()];
}

type CatalogServiceRow = {
  id: string;
  title: string;
  durationMinutes: number;
  bufferMinutes: number;
  price: Prisma.Decimal | number;
};

type CatalogDb = {
  service: { findMany: () => Promise<CatalogServiceRow[]> };
  location: { findUnique: () => Promise<unknown> };
};

/** CalendarFacade.freeStaffByLine: the same staff free for every line. */
function freeForEveryLine(staff: { id: string }[]) {
  return vi.fn(
    async (
      _locationId: string,
      lines: readonly { candidates: readonly { id: string }[] }[],
    ): Promise<{ id: string }[][]> => lines.map(() => staff),
  );
}

function catalogMock(db: CatalogDb) {
  return {
    resolveServicesForBooking: vi.fn(
      async (_locationId: string, serviceIds: string[]) => {
        const rows = await db.service.findMany();
        const byId = new Map(rows.map((row) => [row.id, row]));
        return serviceIds.map((serviceId) => byId.get(serviceId)!);
      },
    ),
    // The real PricingFacade prices from this snapshot, so the specs run the price engine.
    loadCatalogSnapshot: vi.fn(
      async (_locationId: string, _consistency: ReadConsistency) => ({
        categories: [],
        services: (await db.service.findMany()).map((row) => ({
          peopleMax: null,
          peopleIncluded: null,
          extraPersonPrice: null,
          ...row,
          price: new Prisma.Decimal(row.price),
        })),
        bundles: [],
      }),
    ),
  };
}

function catalogDeps(
  db: CatalogDb,
  catalog: ReturnType<typeof catalogMock> = catalogMock(db),
): [never, never] {
  return [
    catalog as never,
    {
      // The database default of Location.anyStaffRule.
      findById: vi.fn(async () => ({
        anyStaffRule: AnyStaffRule.CHEAPER_AND_FREER,
        ...((await db.location.findUnique()) as object),
      })),
      acquireActiveOperationLock: vi.fn().mockResolvedValue(true),
      lockActive: vi.fn(),
    } as never,
  ];
}

function setup(
  billing?: { isOnlineBookingOpen: ReturnType<typeof vi.fn> },
  loyalty = loyaltyStub(),
) {
  const clients = {
    resolveForBooking: vi.fn(),
    findByPhoneForBooking: vi.fn().mockResolvedValue(null),
  };
  const staff = {
    resolveStaffForService: vi.fn().mockResolvedValue([]),
    findById: vi.fn(),
  };
  const calendar = {
    freeStaffByLine: freeForEveryLine([]),
    lineEnds: vi.fn(wholeLineEnds),
  };
  const db = {
    location: {
      findUnique: vi.fn().mockResolvedValue({
        brandId: 'brand-1',
        isBookingConfirmationRequired: false,
        timezone: 'Europe/Minsk',
        bookingVisibility: BookingVisibility.PUBLIC,
        currency: 'BYN',
      }),
    },
    service: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'service-1',
          title: 'Стрижка',
          durationMinutes: 60,
          bufferMinutes: 0,
          price: 50,
        },
      ]),
    },
    // An online booking without a key still runs in one transaction (limited promotions).
    $transaction: vi.fn((run: (tx: unknown) => Promise<unknown>) => run(db)),
  };
  const service = createBookingService(
    db as never,
    calendar as never,
    clients as never,
    staff as never,
    { publish: vi.fn() } as never,
    ...channelDeps(),
    ...commercialDeps(),
    ...catalogDeps(db),
    billing,
    [],
    loyalty,
  );
  return { service, clients, staff, db, loyalty };
}

describe('BookingCommands certificate code', () => {
  const unusable = () =>
    new AppException(
      { code: 'CERTIFICATE_NOT_USABLE', message: 'not usable' },
      HttpStatus.CONFLICT,
      { status: 'EXPIRED' },
    );

  it('rejects an online booking with an unusable certificate before looking up staff', async () => {
    const { service, clients, staff, loyalty } = setup(
      undefined,
      loyaltyStub({
        assertCodeForBooking: vi.fn().mockRejectedValue(unusable()),
      }),
    );
    clients.resolveForBooking.mockResolvedValue({ bannedAt: null });

    const error = await service
      .createPublic(
        'business-1',
        { ...publicDto, certificateCode: 'K7M-4QX2' },
        publicAttribution,
        directTraffic,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect((error as AppException).errorCode).toBe('CERTIFICATE_NOT_USABLE');
    expect((error as AppException).getStatus()).toBe(HttpStatus.CONFLICT);
    expect((error as AppException).payload).toEqual({ status: 'EXPIRED' });
    expect(loyalty.assertCodeForBooking).toHaveBeenCalledWith(
      'business-1',
      'K7M-4QX2',
    );
    expect(staff.resolveStaffForService).not.toHaveBeenCalled();
  });

  it('does not check a blank code: it is the same as none', async () => {
    const { service, clients, loyalty } = setup();
    clients.resolveForBooking.mockResolvedValue({ bannedAt: null });

    await service
      .createPublic(
        'business-1',
        { ...publicDto, certificateCode: '   ' },
        publicAttribution,
        directTraffic,
      )
      .catch((caught: unknown) => caught);

    expect(loyalty.assertCodeForBooking).not.toHaveBeenCalled();
  });

  it('checks the code of a booking made from the journal as well', async () => {
    const { service, clients, loyalty } = setup(
      undefined,
      loyaltyStub({
        assertCodeForBooking: vi.fn().mockRejectedValue(unusable()),
      }),
    );
    clients.resolveForBooking.mockResolvedValue({ bannedAt: null });

    const error = await service
      .createManual(
        'business-1',
        { ...dto, certificateCode: 'k7m4qx2' },
        { id: 'user-1', name: 'Ольга', role: AuditActorRole.OWNER },
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect((error as AppException).errorCode).toBe('CERTIFICATE_NOT_USABLE');
    expect(loyalty.assertCodeForBooking).toHaveBeenCalledTimes(1);
  });
});

/** The booking edited in the booking dialog: its service-1 item has the promotion "ten" picked. */
const editedBookings = {
  findDiscountChoices: vi.fn(async () => [
    {
      serviceId: 'service-1',
      discountChoice: DiscountChoiceMode.RULE,
      discountChoiceRuleId: 'ten',
    },
  ]),
};

function pricingSetup(priceRules: PriceRuleRecord[] = []) {
  const db = {
    location: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ currency: 'BYN', timezone: 'Europe/Minsk' }),
    },
    service: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'service-1',
          title: 'Haircut',
          durationMinutes: 60,
          bufferMinutes: 0,
          price: new Prisma.Decimal(50),
        },
      ]),
    },
    $transaction: vi.fn(),
  };
  const catalog = catalogMock(db);
  const orders = {
    syncForBooking: vi.fn(),
    priceVisitProducts: vi.fn().mockResolvedValue({
      lines: [
        {
          orderItemId: null,
          productId: 'product-1',
          productLocationId: 'pl-1',
          title: 'Shampoo',
          sku: 'SKU-1',
          unit: 'MILLILITER',
          quantity: new Prisma.Decimal(2),
          sellerStaffId: null,
          price: {
            productLocationId: 'pl-1',
            productId: 'product-1',
            baseUnitPrice: new Prisma.Decimal(20),
            listUnitPrice: new Prisma.Decimal(20),
            listLineTotal: new Prisma.Decimal(40),
            customUnitPrice: new Prisma.Decimal(15),
            unitPrice: new Prisma.Decimal(15),
            lineSubtotal: new Prisma.Decimal(30),
            discountTotal: new Prisma.Decimal(0),
            lineTotal: new Prisma.Decimal(30),
            adjustments: [],
            discount: null,
            eligible: [],
            ineligible: [],
          },
          promotion: null,
          lastPurchaseUnitCost: null,
          belowCost: false,
        },
      ],
      quote: { promoCode: null },
    }),
  };
  const service = createBookingService(
    db as never,
    {
      freeStaffByLine: freeForEveryLine([]),
      lineEnds: vi.fn(wholeLineEnds),
    } as never,
    {} as never,
    // Nobody performs the service: a line without a staff member keeps the base price.
    {
      resolveStaffForService: vi.fn().mockResolvedValue([]),
      namesByIds: vi.fn().mockResolvedValue(new Map()),
    } as never,
    { publish: vi.fn() } as never,
    ...channelDeps(),
    orders as never,
    new OrderPricingCalculator(),
    ...catalogDeps(db, catalog),
    undefined,
    priceRules,
  );
  return { service, db, orders, catalog };
}

describe('BookingCommands client ban', () => {
  it('rejects public booking for a banned phone before looking up staff', async () => {
    const { service, clients, staff } = setup();
    clients.findByPhoneForBooking.mockResolvedValue({
      bannedAt: new Date('2026-09-01T00:00:00.000Z'),
    });

    const error = await service
      .createPublic('business-1', publicDto, publicAttribution, directTraffic)
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('CLIENT_BANNED');
    expect((error as AppException).getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(staff.resolveStaffForService).not.toHaveBeenCalled();
  });

  it('lets a banned client be booked from the journal', async () => {
    const { service, clients } = setup();
    clients.resolveForBooking.mockResolvedValue({
      bannedAt: new Date('2026-09-01T00:00:00.000Z'),
    });

    const error = await service
      .createManual('business-1', dto, {
        id: 'user-1',
        name: 'Ольга',
        role: AuditActorRole.OWNER,
      })
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('BOOKING_STAFF_NOT_FOUND');
  });

  it('lets a client who is not banned book online', async () => {
    const { service, clients } = setup();
    clients.resolveForBooking.mockResolvedValue({ bannedAt: null });

    const error = await service
      .createPublic('business-1', publicDto, publicAttribution, directTraffic)
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('BOOKING_STAFF_NOT_FOUND');
  });

  it('looks the guest up by phone before the transaction and creates nobody there', async () => {
    const { service, clients } = setup();

    await service
      .createPublic(
        'business-1',
        { ...publicDto, lastName: undefined },
        publicAttribution,
        directTraffic,
      )
      .then(
        () => null,
        () => null,
      );

    expect(clients.findByPhoneForBooking).toHaveBeenCalledWith(
      'brand-1',
      dto.phone,
    );
    // The staff lookup failed before the transaction: no client card is left behind.
    expect(clients.resolveForBooking).not.toHaveBeenCalled();
  });

  it('rejects online booking without client identity even if anonymous is sent', async () => {
    const { service, clients } = setup();

    const error = await service
      .createPublic(
        'business-1',
        {
          ...dto,
          firstName: undefined,
          phone: undefined,
          anonymous: true,
        } as never,
        publicAttribution,
        directTraffic,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(Error);
    expect((error as { getStatus: () => number }).getStatus()).toBe(
      HttpStatus.BAD_REQUEST,
    );
    expect(clients.resolveForBooking).not.toHaveBeenCalled();
  });
});

describe('BookingCommands online booking availability', () => {
  it('rejects a public booking while the brand subscription blocks online booking', async () => {
    const billing = { isOnlineBookingOpen: vi.fn().mockResolvedValue(false) };
    const { service, clients, staff, db } = setup(billing);
    const transaction = vi.fn();
    Object.assign(db, { $transaction: transaction });

    const error = await service
      .createPublic('business-1', publicDto, publicAttribution, directTraffic)
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe(
      'ONLINE_BOOKING_UNAVAILABLE',
    );
    expect((error as AppException).getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(billing.isOnlineBookingOpen).toHaveBeenCalledWith('brand-1');
    expect(clients.resolveForBooking).not.toHaveBeenCalled();
    expect(staff.resolveStaffForService).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe('BookingCommands pricing', () => {
  it('calculates service and product prices without writing to the database', async () => {
    const { service, db, orders } = pricingSetup();

    const result = await service.price('business-1', {
      items: [{ serviceId: 'service-1', customPrice: '40.00' }],
      products: [
        {
          productId: 'product-1',
          quantity: '2.000',
          customUnitPrice: '15.00',
        },
      ],
    });

    expect(result.currency).toBe('BYN');
    expect(result.serviceTotal.toFixed(2)).toBe('40.00');
    expect(result.productTotal.toFixed(2)).toBe('30.00');
    expect(result.totalAmount.toFixed(2)).toBe('70.00');
    expect(result.items).toHaveLength(2);
    expect(result.items[1]).toMatchObject({
      type: OrderItemType.PRODUCT,
      catalogItemId: 'product-1',
      // Online: no discount layer, pick or purchase price.
      adjustments: [],
      promotion: null,
      lastPurchaseUnitCost: null,
      belowCost: false,
    });
    // Products are priced in the context of the booking being made, as its order will be.
    const [pricing, visit, products, access] = orders.priceVisitProducts.mock
      .calls[0] as unknown as [
      PricingSession,
      { bookingId: string | null; servicesListTotal: Prisma.Decimal },
      unknown[],
      unknown,
    ];
    // The session of the window: services and products from one price book.
    expect(pricing.locationId).toBe('business-1');
    expect(pricing.mode).toBe(PricingMode.PREVIEW);
    expect(pricing.subject).toMatchObject({
      visitStartAt: null,
      channel: PromotionChannel.ONLINE,
      clientId: null,
      promoCode: null,
    });
    expect(visit.bookingId).toBeNull();
    // The service list price, not its custom price.
    expect(visit.servicesListTotal.toFixed(2)).toBe('50.00');
    expect(products).toEqual([
      expect.objectContaining({
        productId: 'product-1',
        quantity: '2.000',
        customUnitPrice: '15.00',
      }),
    ]);
    expect(access).toEqual({ canReadPurchaseCost: false });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    { customPrice: undefined, unitPrice: '50.00', lineTotal: '50.00' },
    { customPrice: '40.00', unitPrice: '40.00', lineTotal: '40.00' },
  ])(
    'prices the service line from the engine through the cache: %j',
    async ({ customPrice, unitPrice, lineTotal }) => {
      const { service, catalog } = pricingSetup();

      const result = await service.price('business-1', {
        items: [{ serviceId: 'service-1', customPrice }],
      });

      const [line] = result.items;
      expect({
        listUnitPrice: line.listUnitPrice.toFixed(2),
        customUnitPrice: line.customUnitPrice?.toFixed(2) ?? null,
        unitPrice: line.unitPrice.toFixed(2),
        discountTotal: line.discountTotal.toFixed(2),
        lineTotal: line.lineTotal.toFixed(2),
      }).toEqual({
        listUnitPrice: '50.00',
        customUnitPrice: customPrice ?? null,
        unitPrice,
        discountTotal: '0.00',
        lineTotal,
      });
      // A preview is only shown: it reads the cached snapshot, which fills itself from fresh sources.
      expect(catalog.loadCatalogSnapshot.mock.calls).toEqual([
        ['business-1', ReadConsistency.FRESH],
      ]);
    },
  );

  describe('promotions (docs/pricing-stage4-api.md)', () => {
    const startAt = '2099-09-18T12:00:00';
    const promotion = (
      id: string,
      value: string,
      fields: Record<string, unknown> = {},
    ) =>
      priceRuleRecord({
        id,
        name: 'Внутр. ' + id,
        kind: PriceRuleKind.PROMOTION,
        value,
        promotion: { publicName: 'Акция ' + id, ...fields } as never,
      });

    it('online: the discount with its public title only, and the code result', async () => {
      const { service } = pricingSetup([promotion('ten', '10.00')]);
      const result = await service.price('business-1', {
        serviceIds: ['service-1'],
        startAt,
        promoCode: 'NOPE',
      });
      const dto = BookingPricingResponseDto.fromResult(result);
      expect(dto.serviceTotal).toBe('45.00');
      expect(dto.items[0]).toMatchObject({
        listUnitPrice: '50.00',
        discountTotal: '5.00',
        lineTotal: '45.00',
        discount: {
          kind: 'PROMOTION',
          ruleId: 'ten',
          title: null,
          publicTitle: 'Акция ten',
          amount: '-5.00',
        },
      });
      expect(dto.items[0].eligible).toBeUndefined();
      expect(dto.promoCode).toEqual({
        code: 'NOPE',
        status: 'NOT_FOUND',
        reason: null,
        minVisitTotal: null,
      });
    });

    it('a code below its minimum visit total tells the minimum', async () => {
      const { service } = pricingSetup([
        promotion('big', '10.00', {
          promoCode: 'BIG',
          minVisitTotal: new Prisma.Decimal('100.00'),
        }),
      ]);
      const result = await service.price('business-1', {
        serviceIds: ['service-1'],
        startAt,
        promoCode: 'big',
      });
      expect(BookingPricingResponseDto.fromResult(result).promoCode).toEqual({
        code: 'BIG',
        status: 'NOT_APPLICABLE',
        reason: 'BELOW_MIN_TOTAL',
        minVisitTotal: '100.00',
      });
    });

    it('online: a promotion not shown as one is just the price', async () => {
      const { service } = pricingSetup([
        promotion('hidden', '10.00', { showAsPromotion: false }),
      ]);
      const result = await service.price('business-1', {
        serviceIds: ['service-1'],
        startAt,
      });
      const dto = BookingPricingResponseDto.fromResult(result);
      expect(dto).toMatchObject({
        serviceTotal: '45.00',
        listTotalAmount: '45.00',
        discountTotal: '0.00',
        totalAmount: '45.00',
      });
      expect(dto.items[0]).toMatchObject({
        listUnitPrice: '45.00',
        discountTotal: '0.00',
        discount: null,
      });
    });

    it('cabinet: internal titles, every applicable discount and the ones that do not apply', async () => {
      const { service } = pricingSetup([
        promotion('ten', '10.00'),
        promotion('hidden', '20.00', { showAsPromotion: false }),
        promotion('online', '30.00', { channels: ['ONLINE'] }),
      ]);
      const result = await service.price(
        'business-1',
        { serviceIds: ['service-1'], startAt },
        { cabinet: true },
      );
      const dto = BookingPricingResponseDto.fromResult(result);
      expect(dto.items[0]).toMatchObject({
        lineTotal: '40.00',
        discount: {
          ruleId: 'hidden',
          title: 'Внутр. hidden',
          publicTitle: null,
        },
        eligible: [
          { ruleId: 'hidden', amount: '10.00', chargedPrice: '40.00' },
          { ruleId: 'ten', amount: '5.00', chargedPrice: '45.00' },
        ],
        ineligible: [{ ruleId: 'online', reason: 'WRONG_CHANNEL' }],
      });
    });

    it('cabinet: the discount picked for a line', async () => {
      const { service } = pricingSetup([
        promotion('ten', '10.00'),
        promotion('twenty', '20.00'),
      ]);
      const result = await service.price(
        'business-1',
        {
          items: [
            {
              serviceId: 'service-1',
              promotion: { mode: DiscountChoiceMode.RULE, ruleId: 'ten' },
            },
          ],
          startAt,
        },
        { cabinet: true },
      );
      expect(result.items[0].lineTotal.toFixed(2)).toBe('45.00');
    });

    it('cabinet, editing a booking: a line without a pick takes the stored pick of the same item', async () => {
      const { service } = pricingSetup([
        promotion('ten', '10.00'),
        promotion('twenty', '20.00'),
      ]);
      const preview = (serviceId: string, bookingId: string | null) =>
        service.price(
          'business-1',
          { items: [{ serviceId }], startAt, bookingId },
          { cabinet: true },
        );
      // Stored "ten" instead of the best "twenty".
      const stored = await preview('service-1', 'booking-1');
      expect(stored.items[0].lineTotal.toFixed(2)).toBe('45.00');
      expect(editedBookings.findDiscountChoices).toHaveBeenCalledWith(
        'business-1',
        'booking-1',
      );
      // Without the booking the best one applies.
      const fresh = await preview('service-1', null);
      expect(fresh.items[0].lineTotal.toFixed(2)).toBe('40.00');
    });

    it('cabinet, editing a booking: a stored pick that no longer applies gives the best discount, no 409', async () => {
      const { service } = pricingSetup([promotion('twenty', '20.00')]);
      const result = await service.price(
        'business-1',
        {
          items: [{ serviceId: 'service-1' }],
          startAt,
          bookingId: 'booking-1',
        },
        { cabinet: true },
      );
      expect(result.items[0].lineTotal.toFixed(2)).toBe('40.00');
    });

    it('online ignores a choice: the best discount applies', async () => {
      const { service } = pricingSetup([
        promotion('ten', '10.00'),
        promotion('twenty', '20.00'),
      ]);
      const result = await service.price('business-1', {
        items: [
          {
            serviceId: 'service-1',
            promotion: { mode: DiscountChoiceMode.NONE },
          },
        ],
        startAt,
      });
      expect(result.items[0].lineTotal.toFixed(2)).toBe('40.00');
    });
  });
});

describe('BookingCommands online booking write', () => {
  it('re-checks the time in the transaction and writes no calendar copy', async () => {
    const bookingCreatedAt = new Date('2026-09-19T10:05:00.000Z');
    const clients = {
      resolveForBooking: vi.fn().mockResolvedValue({
        id: 'client-1',
        firstName: 'Анна',
        lastName: 'Иванова',
        phone: '+375291112233',
        email: null,
        bannedAt: null,
      }),
    };
    const calendar = {
      freeStaffByLine: freeForEveryLine([{ id: 'staff-1' }]),
      lineEnds: vi.fn(wholeLineEnds),
      findUnavailableSlot: vi.fn().mockResolvedValue(null),
    };
    const staff = {
      resolveStaffForService: vi.fn().mockResolvedValue([{ id: 'staff-1' }]),
      findById: vi.fn().mockResolvedValue({ id: 'staff-1', name: 'Мария' }),
    };
    const tx = {
      $executeRaw: vi.fn(),
      calendarEvent: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue({ id: 'event-1' }),
      },
      booking: {
        create: vi.fn().mockResolvedValue({
          id: 'booking-1',
          locationId: 'business-1',
          serviceId: 'service-1',
          staffId: 'staff-1',
          clientId: 'client-1',
          startAt: new Date('2026-09-20T07:00:00.000Z'),
          endAt: new Date('2026-09-20T08:00:00.000Z'),
          status: BookingStatus.CONFIRMED,
          clientFirstName: 'Анна',
          clientLastName: 'Иванова',
          clientPhone: '+375291112233',
          clientEmail: null,
          serviceTitle: 'Стрижка',
          serviceDuration: 60,
          servicePrice: 50,
          customPrice: null,
          staffName: 'Мария',
          createdAt: bookingCreatedAt,
          items: [
            {
              id: 'booking-item-1',
              bookingId: 'booking-1',
              locationId: 'business-1',
              serviceId: 'service-1',
              staffId: 'staff-1',
              sortOrder: 0,
              startAt: new Date('2026-09-20T07:00:00.000Z'),
              endAt: new Date('2026-09-20T08:00:00.000Z'),
              serviceTitle: 'РЎС‚СЂРёР¶РєР°',
              serviceDuration: 60,
              listPrice: 50,
              chargedPrice: 50,
              customPrice: null,
              staffName: 'РњР°СЂРёСЏ',
            },
          ],
        }),
      },
    };
    const db = {
      location: {
        findUnique: vi.fn().mockResolvedValue({
          brandId: 'brand-1',
          isBookingConfirmationRequired: false,
          timezone: 'Europe/Minsk',
          bookingVisibility: BookingVisibility.PUBLIC,
          currency: 'BYN',
        }),
      },
      service: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'service-1',
            title: 'Стрижка',
            durationMinutes: 60,
            bufferMinutes: 0,
            price: 50,
          },
        ]),
      },
      bookingItem: { groupBy: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn((fn: (client: typeof tx) => Promise<unknown>) =>
        fn(stubBookingWrites(tx)),
      ),
    };

    const service = createBookingService(
      db as never,
      calendar as never,
      clients as never,
      staff as never,
      { publish: vi.fn() } as never,
      ...channelDeps(),
      ...commercialDeps(),
      ...catalogDeps(db),
    );

    const touch = {
      utmSource: 'ig',
      utmMedium: null,
      utmCampaign: 'spring',
      utmContent: null,
      utmTerm: null,
      referrerHost: 'l.instagram.com',
      clickIdType: null,
      clickId: null,
      touchedAt: new Date('2026-09-19T10:00:00.000Z'),
    };
    await service.createPublic('business-1', publicDto, publicAttribution, {
      source: TrafficSource.INSTAGRAM,
      detail: null,
      touch,
    });

    expect(tx.booking.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          trafficSource: TrafficSource.INSTAGRAM,
          trafficSourceDetail: null,
          trafficTouch: { create: touch },
          // An online visit has no creator in the cabinet (A6).
          createdByUserId: null,
          createdByStaffId: null,
        }),
      }),
    );
    // The time is re-checked in the booking transaction; no calendar copy is written.
    expect(calendar.findUnavailableSlot).toHaveBeenCalledWith(
      'business-1',
      [expect.objectContaining({ staffId: 'staff-1' })],
      'Europe/Minsk',
    );
    expect(tx.calendarEvent.create).not.toHaveBeenCalled();
    expect(tx.booking.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          channel: BookingChannel.PUBLIC_PAGE,
          isCustomTime: false,
          bookingPageId: null,
          bookingWidgetId: null,
          clientLastName: 'Иванова',
        }),
        include: expect.objectContaining({ items: expect.any(Object) }),
      }),
    );
  });
});

describe('BookingCommands manual item prices', () => {
  it('stores each item custom price and leaves the others on the catalog price', async () => {
    const clients = {
      resolveForBooking: vi.fn().mockResolvedValue({
        id: 'client-1',
        firstName: 'Анна',
        lastName: 'Иванова',
        phone: '+375291112233',
        email: null,
        bannedAt: null,
      }),
    };
    const calendar = {
      freeStaffByLine: freeForEveryLine([{ id: 'staff-1' }]),
      lineEnds: vi.fn(wholeLineEnds),
      findUnavailableSlot: vi.fn().mockResolvedValue(null),
    };
    const staff = {
      resolveStaffForService: vi.fn().mockResolvedValue([{ id: 'staff-1' }]),
      findById: vi.fn().mockResolvedValue({ id: 'staff-1', name: 'Мария' }),
    };
    const tx = {
      $executeRaw: vi.fn(),
      calendarEvent: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue({ id: 'event-1' }),
      },
      booking: {
        create: vi.fn().mockResolvedValue({
          id: 'booking-1',
          locationId: 'business-1',
          clientFirstName: 'Анна',
          clientLastName: 'Иванова',
          clientEmail: null,
          startAt: new Date('2026-09-20T07:00:00.000Z'),
          endAt: new Date('2026-09-20T09:00:00.000Z'),
          items: [],
        }),
      },
    };
    const db = {
      location: {
        findUnique: vi.fn().mockResolvedValue({
          brandId: 'brand-1',
          isBookingConfirmationRequired: false,
          timezone: 'Europe/Minsk',
          bookingVisibility: BookingVisibility.PUBLIC,
          currency: 'BYN',
        }),
      },
      service: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'service-1',
            title: 'Стрижка',
            durationMinutes: 60,
            bufferMinutes: 0,
            price: 50,
          },
          {
            id: 'service-2',
            title: 'Окрашивание',
            durationMinutes: 60,
            bufferMinutes: 0,
            price: 80,
          },
        ]),
      },
      bookingItem: { groupBy: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn((fn: (client: typeof tx) => Promise<unknown>) =>
        fn(stubBookingWrites(tx)),
      ),
    };
    const catalog = catalogMock(db);
    const service = createBookingService(
      db as never,
      calendar as never,
      clients as never,
      staff as never,
      { publish: vi.fn() } as never,
      ...channelDeps(),
      ...commercialDeps(),
      ...catalogDeps(db, catalog),
    );

    await service.createManual(
      'business-1',
      {
        ...dto,
        serviceId: undefined,
        items: [
          { serviceId: 'service-1', stage: 0 },
          { serviceId: 'service-2', stage: 1, customPrice: '70.00' },
        ],
      },
      { id: 'user-1', name: 'Ольга', role: AuditActorRole.OWNER },
    );

    const created = tx.booking.create.mock.calls[0][0] as {
      data: {
        items: {
          create: {
            basePrice: Prisma.Decimal;
            staffPrice: Prisma.Decimal;
            listPrice: Prisma.Decimal;
            discountTotal: Prisma.Decimal;
            chargedPrice: Prisma.Decimal;
            customPrice: Prisma.Decimal | null;
            priceAdjustments: { create: unknown[] };
          }[];
        };
      };
    };
    const money = (value: Prisma.Decimal | null) => value?.toFixed(2) ?? null;
    expect(
      created.data.items.create.map((item) => ({
        basePrice: money(item.basePrice),
        staffPrice: money(item.staffPrice),
        listPrice: money(item.listPrice),
        discountTotal: money(item.discountTotal),
        chargedPrice: money(item.chargedPrice),
        customPrice: money(item.customPrice),
        priceAdjustments: item.priceAdjustments,
      })),
    ).toEqual([
      {
        basePrice: '50.00',
        staffPrice: '50.00',
        listPrice: '50.00',
        discountTotal: '0.00',
        chargedPrice: '50.00',
        customPrice: null,
        priceAdjustments: { create: [] },
      },
      {
        basePrice: '80.00',
        staffPrice: '80.00',
        listPrice: '80.00',
        discountTotal: '0.00',
        chargedPrice: '80.00',
        customPrice: '70.00',
        priceAdjustments: { create: [] },
      },
    ]);
    // The booking stores its prices, so they are read past the cache.
    expect(catalog.loadCatalogSnapshot.mock.calls).toEqual([
      ['business-1', ReadConsistency.FRESH],
    ]);
  });
});

function customTimeSetup(
  options: {
    isSlotFree?: boolean;
    serviceDurationMinutes?: number;
    serviceBufferMinutes?: number;
    priceRules?: PriceRuleRecord[];
  } = {},
) {
  const clients = {
    resolveForBooking: vi.fn().mockResolvedValue({
      id: 'client-1',
      firstName: 'Anna',
      lastName: 'Ivanova',
      phone: '+375291112233',
      email: null,
      bannedAt: null,
    }),
    findForBooking: vi.fn().mockResolvedValue(null),
    fillMissingEmail: vi.fn(async (_clientId: string, email: string) => email),
    publishEmailFilled: vi.fn(),
  };
  const calendar = {
    freeStaffByLine: freeForEveryLine([{ id: 'staff-1' }]),
    lineEnds: vi.fn(wholeLineEnds),
    findUnavailableSlot: vi.fn(async (_locationId: string, items: unknown[]) =>
      (options.isSlotFree ?? true) ? null : items[0],
    ),
  };
  const staff = {
    resolveStaffForService: vi.fn().mockResolvedValue([{ id: 'staff-1' }]),
    findById: vi.fn().mockResolvedValue({ id: 'staff-1', name: 'Maria' }),
    listPricingProfiles: vi.fn().mockResolvedValue([]),
  };
  const tx = {
    $executeRaw: vi.fn(),
    calendarEvent: {
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: 'event-1' }),
    },
    booking: {
      create: vi.fn(
        (args: {
          data: {
            startAt: Date;
            endAt: Date;
            status: BookingStatus;
            channel: BookingChannel;
            isCustomTime: boolean;
            executionMode: string;
            clientId: string | null;
            clientFirstName: string;
            clientLastName: string;
            clientPhone: string | null;
            clientEmail: string | null;
            internalNotes?: string | null;
            notifyClient?: boolean;
            items: {
              create: {
                startAt: Date;
                endAt: Date;
              }[];
            };
          };
        }) =>
          Promise.resolve({
            id: 'booking-1',
            locationId: 'business-1',
            clientId: args.data.clientId,
            startAt: args.data.startAt,
            endAt: args.data.endAt,
            status: args.data.status,
            channel: args.data.channel,
            isCustomTime: args.data.isCustomTime,
            executionMode: args.data.executionMode,
            bundleId: null,
            clientFirstName: args.data.clientFirstName,
            clientLastName: args.data.clientLastName,
            clientPhone: args.data.clientPhone,
            clientEmail: args.data.clientEmail,
            notes: null,
            internalNotes: args.data.internalNotes ?? null,
            items: args.data.items.create.map((item, index) => ({
              id: `booking-item-${index + 1}`,
              bookingId: 'booking-1',
              ...item,
            })),
          }),
      ),
    },
  };
  const db = {
    location: {
      findUnique: vi.fn().mockResolvedValue({
        brandId: 'brand-1',
        isBookingConfirmationRequired: true,
        timezone: 'Europe/Minsk',
        bookingVisibility: BookingVisibility.PUBLIC,
        currency: 'BYN',
      }),
    },
    service: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'service-1',
          title: 'Haircut',
          durationMinutes: options.serviceDurationMinutes ?? 60,
          bufferMinutes: options.serviceBufferMinutes ?? 0,
          price: 50,
        },
      ]),
    },
    bookingItem: { groupBy: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn((fn: (client: typeof tx) => Promise<unknown>) =>
      fn(stubBookingWrites(tx)),
    ),
  };
  const orders = {
    syncForBooking: vi.fn().mockResolvedValue([]),
    addDraftProductsToBookingOrder: vi.fn().mockResolvedValue({
      order: { id: 'order-1', items: [] },
      brandId: 'brand-1',
      auditPayload: {},
    }),
    publishDraftProductsAdded: vi.fn(),
    priceVisitProducts: vi.fn().mockResolvedValue({
      lines: [],
      quote: { lines: [], promoCode: null },
    }),
  };
  const publisher = { publish: vi.fn() };
  const service = createBookingService(
    db as never,
    calendar as never,
    clients as never,
    staff as never,
    publisher as never,
    ...channelDeps(),
    orders as never,
    new OrderPricingCalculator(),
    ...catalogDeps(db),
    undefined,
    options.priceRules,
  );
  return {
    service,
    tx,
    db,
    calendar,
    clients,
    staff,
    orders,
    publisher,
  };
}

describe('BookingCommands custom time', () => {
  it.each([undefined, false])(
    'keeps ordinary manual creation behavior when isCustomTime is %s',
    async (isCustomTime) => {
      const { service, tx, orders } = customTimeSetup();

      const booking = await service.createManual(
        'business-1',
        {
          ...dto,
          isCustomTime,
          startAt: '2020-09-20T10:04:00',
          endAt: '2020-09-20T10:30:00',
        },
        { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
      );

      expect(booking.channel).toBe(BookingChannel.MANUAL);
      expect(booking.isCustomTime).toBe(false);
      expect(booking.status).toBe(BookingStatus.CONFIRMED);
      expect(booking.endAt.toISOString()).toBe('2020-09-20T08:04:00.000Z');
      expect(tx.booking.create).toHaveBeenCalledOnce();
      expect(orders.syncForBooking).not.toHaveBeenCalled();
    },
  );

  it('drafts a manual visit as it would be created, and writes nothing', async () => {
    const { service, tx, db, publisher } = customTimeSetup();
    const args = [
      'business-1',
      { ...dto, startAt: '2099-09-20T10:00:00' },
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
      { canOverridePrice: false, canAdjustStock: false },
    ] as const;

    const draft = await service.draftManual(...args);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.booking.create).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();

    const created = await service.createManual(...args);
    expect(draft.startAt).toEqual(created.startAt);
    expect(draft.endAt).toEqual(created.endAt);
    expect(draft).toMatchObject({
      status: created.status,
      notifyClient: true,
      clientPhone: created.clientPhone,
      clientEmail: created.clientEmail,
      createdByUserId: 'user-1',
    });
    const priced = (items: typeof draft.items | typeof created.items) =>
      items.map(({ serviceId, staffId, chargedPrice }) => [
        serviceId,
        staffId,
        chargedPrice.toString(),
      ]);
    expect(priced(draft.items)).toEqual(priced(created.items));
  });

  it('records who created a manual visit: the user and their staff profile here (A6)', async () => {
    const { service, tx, staff } = customTimeSetup();
    Object.assign(staff, {
      accessProfilesForUser: vi.fn().mockResolvedValue([
        { id: 'staff-other', locationId: 'business-2' },
        { id: 'staff-olga', locationId: 'business-1' },
      ]),
    });

    await service.createManual(
      'business-1',
      { ...dto, startAt: '2099-09-20T10:00:00' },
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
    );

    expect(tx.booking.create.mock.calls[0][0].data).toMatchObject({
      createdByUserId: 'user-1',
      createdByStaffId: 'staff-olga',
    });
  });

  it('a manual visit by a user without a staff profile has no creator profile', async () => {
    const { service, tx } = customTimeSetup();

    await service.createManual(
      'business-1',
      { ...dto, startAt: '2099-09-20T10:00:00' },
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
    );

    expect(tx.booking.create.mock.calls[0][0].data).toMatchObject({
      createdByUserId: 'user-1',
      createdByStaffId: null,
    });
  });

  it('stores the source staff picked, without a touch', async () => {
    const { service, tx } = customTimeSetup();

    await service.createManual(
      'business-1',
      {
        ...dto,
        startAt: '2099-09-20T10:00:00',
        trafficSource: TrafficSource.PHONE_CALL,
        trafficSourceDetail: '  реклама на радио ',
      },
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
    );

    expect(tx.booking.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          channel: BookingChannel.MANUAL,
          trafficSource: TrafficSource.PHONE_CALL,
          trafficSourceDetail: 'реклама на радио',
          trafficTouch: undefined,
        }),
      }),
    );
  });

  it('leaves the source of a manual booking unset when staff picked none', async () => {
    const { service, tx } = customTimeSetup();

    await service.createManual(
      'business-1',
      { ...dto, startAt: '2099-09-20T10:00:00' },
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
    );

    expect(tx.booking.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          trafficSource: null,
          trafficSourceDetail: null,
        }),
      }),
    );
  });

  it('rejects a source detail without a source before writing', async () => {
    const { service, tx } = customTimeSetup();

    await expect(
      service.createManual(
        'business-1',
        { ...dto, startAt: '2099-09-20T10:00:00', trafficSourceDetail: 'x' },
        { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
      ),
    ).rejects.toMatchObject({
      errorCode: 'TRAFFIC_SOURCE_DETAIL_WITHOUT_SOURCE',
    });
    expect(tx.booking.create).not.toHaveBeenCalled();
  });

  it('confirms a manual booking even when the location requires confirmation', async () => {
    const { service } = customTimeSetup();

    const booking = await service.createManual(
      'business-1',
      { ...dto, startAt: '2099-09-20T10:00:00' },
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
    );

    expect(booking.status).toBe(BookingStatus.CONFIRMED);
  });

  it.each([
    [undefined, true],
    [true, true],
    [false, false],
  ])(
    'stores notifyClient %s of a manual booking',
    async (notifyClient, queued) => {
      const { service, tx, clients } = customTimeSetup();
      clients.resolveForBooking.mockResolvedValue({
        id: 'client-1',
        firstName: 'Anna',
        lastName: 'Ivanova',
        phone: '+375291112233',
        email: 'anna@example.test',
        bannedAt: null,
      });

      await service.createManual(
        'business-1',
        { ...dto, startAt: '2099-09-20T10:00:00', notifyClient },
        { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
      );

      const data = tx.booking.create.mock.calls[0][0].data;
      expect(data.notifyClient).toBe(queued);
    },
  );

  it('resolves a client automatically for manual booking without a client-management flag', async () => {
    const { service, tx, clients } = customTimeSetup();
    const resolve = clients.resolveForBooking.getMockImplementation();
    let createdIn: unknown;
    clients.resolveForBooking.mockImplementation((...args) => {
      createdIn = activeTransaction()?.client;
      return resolve?.(...args);
    });

    await service.createManual('business-1', dto, {
      id: 'user-1',
      name: 'Staff',
      role: AuditActorRole.STAFF,
    });

    expect(clients.resolveForBooking).toHaveBeenCalledWith(
      'brand-1',
      dto.phone,
      dto.firstName,
      dto.lastName,
      undefined,
    );
    // B18: the client is created in the booking transaction.
    expect(createdIn).toBe(tx);
    expect(tx.booking.create).toHaveBeenCalled();
  });

  it('creates anonymous manual booking without creating or linking a client', async () => {
    const { service, tx, clients } = customTimeSetup();

    await service.createManual(
      'business-1',
      {
        serviceId: 'service-1',
        staffId: 'staff-1',
        startAt: '2026-09-20T10:04:00',
        anonymous: true,
      } as never,
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
    );

    const created = tx.booking.create.mock.calls[0][0] as {
      data: {
        clientId: string | null;
        clientFirstName: string;
        clientLastName: string;
        clientPhone: string | null;
        clientEmail: string | null;
      };
    };
    expect(clients.resolveForBooking).not.toHaveBeenCalled();
    expect(created.data.clientId).toBeNull();
    expect(created.data.clientFirstName).toBe('');
    expect(created.data.clientLastName).toBe('');
    expect(created.data.clientPhone).toBeNull();
    expect(created.data.clientEmail).toBeNull();
  });

  it('stores optional anonymous contact snapshot without creating a client', async () => {
    const { service, tx, clients } = customTimeSetup();

    await service.createManual(
      'business-1',
      {
        ...dto,
        anonymous: true,
        firstName: 'Guest',
        lastName: 'One',
      },
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
    );

    const created = tx.booking.create.mock.calls[0][0] as {
      data: {
        clientId: string | null;
        clientFirstName: string;
        clientLastName: string;
        clientPhone: string | null;
      };
    };
    expect(clients.resolveForBooking).not.toHaveBeenCalled();
    expect(created.data.clientId).toBeNull();
    expect(created.data.clientFirstName).toBe('Guest');
    expect(created.data.clientLastName).toBe('One');
    expect(created.data.clientPhone).toBe(dto.phone);
  });

  it('stores internal notes and draft products atomically on manual create', async () => {
    const { service, tx, orders } = customTimeSetup();
    const actor = { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER };
    const products = [
      {
        productId: 'product-1',
        quantity: '2.000',
        sellerStaffId: 'staff-1',
        customUnitPrice: '15.00',
      },
      {
        productId: 'product-2',
        quantity: '1.000',
        sellerStaffId: null,
        customUnitPrice: null,
      },
    ];

    await service.createManual(
      'business-1',
      {
        ...dto,
        internalNotes: 'Prepare retail products',
        products,
      },
      actor,
    );

    const created = tx.booking.create.mock.calls[0][0] as {
      data: { internalNotes: string | null };
    };
    const booking = await tx.booking.create.mock.results[0].value;
    expect(created.data.internalNotes).toBe('Prepare retail products');
    // Without sale.price.override the products keep the permission checks of a draft write.
    expect(orders.addDraftProductsToBookingOrder).toHaveBeenCalledWith(
      booking,
      products,
      actor,
      false,
    );
  });

  it('passes sale.price.override to the draft products of a manual booking', async () => {
    const { service, orders } = customTimeSetup();
    const actor = { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER };
    const products = [{ productId: 'product-1', quantity: '1.000' }];
    await service.createManual('business-1', { ...dto, products }, actor, {
      canOverridePrice: true,
      canAdjustStock: false,
    });
    expect(orders.addDraftProductsToBookingOrder).toHaveBeenCalledWith(
      expect.anything(),
      products,
      actor,
      true,
    );
  });

  it('keeps a promo code that applies only to the products of a manual booking', async () => {
    const { service, tx, orders } = customTimeSetup();
    orders.priceVisitProducts.mockResolvedValueOnce({
      lines: [],
      quote: {
        lines: [],
        promoCode: {
          code: 'GOODS',
          status: PromoCodeStatus.APPLIED,
          ruleId: 'goods',
          reason: null,
        },
      },
    } as never);
    const actor = { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER };
    const products = [{ productId: 'product-1', quantity: '1.000' }];
    await service.createManual(
      'business-1',
      { ...dto, promoCode: 'GOODS', products },
      actor,
    );
    const [pricing, visit] = orders.priceVisitProducts.mock
      .calls[0] as unknown as [PricingSession, { bookingId: string | null }];
    expect(visit.bookingId).toBeNull();
    // Fixed prices of the booking: fresh, for the client the booking gets.
    expect(pricing.mode).toBe(PricingMode.STORE);
    expect(pricing.subject).toMatchObject({
      channel: PromotionChannel.ADMIN,
      promoCode: 'GOODS',
    });
    const created = tx.booking.create.mock.calls[0][0] as unknown as {
      data: { promoCode: string | null };
    };
    expect(created.data.promoCode).toBe('GOODS');
  });

  it('drops a promo code that applies to neither services nor products', async () => {
    const { service, tx } = customTimeSetup();
    const actor = { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER };
    await service.createManual(
      'business-1',
      {
        ...dto,
        promoCode: 'GOODS',
        products: [{ productId: 'product-1', quantity: '1.000' }],
      },
      actor,
    );
    const created = tx.booking.create.mock.calls[0][0] as unknown as {
      data: { promoCode: string | null };
    };
    expect(created.data.promoCode).toBeNull();
  });

  it('lets a master complete their elapsed custom-time visit like a status change', async () => {
    const { service, tx, orders } = customTimeSetup();
    await service.createManual(
      'business-1',
      {
        ...dto,
        isCustomTime: true,
        startAt: '2020-09-20T10:04:00',
        endAt: '2020-09-20T10:30:00',
      },
      { id: 'user-1', name: 'Staff', role: AuditActorRole.STAFF },
      { ownStaffId: 'staff-1', canOverridePrice: false, canAdjustStock: false },
    );
    expect(tx.booking.create.mock.calls[0][0].data.status).toBe(
      BookingStatus.COMPLETED,
    );
    expect(orders.syncForBooking).toHaveBeenCalledOnce();
  });

  it('keeps an ongoing booking with custom time confirmed under the manual channel', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-20T07:10:00.000Z'));
    try {
      const { service, tx, orders } = customTimeSetup();

      await service.createManual(
        'business-1',
        {
          ...dto,
          isCustomTime: true,
          startAt: '2026-09-20T10:04:00',
          endAt: '2026-09-20T10:30:00',
        },
        { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
      );

      const created = tx.booking.create.mock.calls[0][0] as {
        data: {
          startAt: Date;
          endAt: Date;
          status: BookingStatus;
          channel: BookingChannel;
          isCustomTime: boolean;
          items: { create: { startAt: Date; endAt: Date }[] };
        };
      };
      expect(created.data.channel).toBe(BookingChannel.MANUAL);
      expect(created.data.isCustomTime).toBe(true);
      expect(created.data.status).toBe(BookingStatus.CONFIRMED);
      expect(created.data.startAt.toISOString()).toBe(
        '2026-09-20T07:04:00.000Z',
      );
      expect(created.data.endAt.toISOString()).toBe('2026-09-20T07:30:00.000Z');
      expect(created.data.items.create[0].startAt.toISOString()).toBe(
        '2026-09-20T07:04:00.000Z',
      );
      expect(created.data.items.create[0].endAt.toISOString()).toBe(
        '2026-09-20T07:30:00.000Z',
      );
      expect(orders.syncForBooking).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('books custom time over a busy interval of the staff member', async () => {
    const { service, tx, calendar } = customTimeSetup({ isSlotFree: false });
    calendar.freeStaffByLine.mockResolvedValue([[]]);

    const booking = await service.createManual(
      'business-1',
      {
        ...dto,
        isCustomTime: true,
        startAt: '2099-09-20T10:04:00',
        endAt: '2099-09-20T10:30:00',
      },
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
    );

    expect(booking.status).toBe(BookingStatus.CONFIRMED);
    expect(tx.booking.create).toHaveBeenCalledOnce();
    expect(calendar.findUnavailableSlot).not.toHaveBeenCalled();
  });

  it('still rejects an ordinary manual booking over a busy interval', async () => {
    const { service, tx } = customTimeSetup({ isSlotFree: false });

    await expect(
      service.createManual(
        'business-1',
        { ...dto, startAt: '2099-09-20T10:04:00' },
        { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
      ),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_SLOT_UNAVAILABLE' });
    expect(tx.booking.create).not.toHaveBeenCalled();
  });

  it('completes an elapsed booking with custom time under the manual channel and syncs its order', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-20T07:30:00.000Z'));
    try {
      const { service, tx, orders } = customTimeSetup();

      await service.createManual(
        'business-1',
        {
          ...dto,
          isCustomTime: true,
          startAt: '2026-09-20T10:04:00',
          endAt: '2026-09-20T10:30:00',
        },
        { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
      );

      const booking = await tx.booking.create.mock.results[0].value;
      expect(booking.channel).toBe(BookingChannel.MANUAL);
      expect(booking.isCustomTime).toBe(true);
      expect(booking.status).toBe(BookingStatus.COMPLETED);
      expect(orders.syncForBooking).toHaveBeenCalledWith(
        booking,
        expect.objectContaining({ name: 'Olga' }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('BookingCommands manual status', () => {
  const owner = { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER };
  const elapsed = { startAt: '2026-09-20T10:00:00' };
  const now = new Date('2026-09-20T07:30:00.000Z');

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  });
  afterEach(() => vi.useRealTimers());

  it.each([BookingStatus.PENDING, BookingStatus.CONFIRMED] as const)(
    'stores an explicit %s status for an upcoming visit',
    async (status) => {
      const { service, tx } = customTimeSetup();
      await service.createManual(
        'business-1',
        { ...dto, startAt: '2026-09-21T10:00:00', status },
        owner,
      );
      expect(tx.booking.create.mock.calls[0][0].data.status).toBe(status);
    },
  );

  it('prefers the explicit status over custom time', async () => {
    const { service, tx, orders } = customTimeSetup();
    await service.createManual(
      'business-1',
      {
        ...dto,
        ...elapsed,
        isCustomTime: true,
        status: BookingStatus.CONFIRMED,
      },
      owner,
    );
    expect(tx.booking.create.mock.calls[0][0].data.status).toBe(
      BookingStatus.CONFIRMED,
    );
    expect(orders.syncForBooking).not.toHaveBeenCalled();
  });

  it.each([BookingStatus.COMPLETED, BookingStatus.NO_SHOW] as const)(
    'rejects %s for a visit that has not started',
    async (status) => {
      const { service, tx, clients } = customTimeSetup();
      const error = await service
        .createManual(
          'business-1',
          { ...dto, startAt: '2026-09-20T10:31:00', status },
          owner,
        )
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).errorCode).toBe(
        'BOOKING_STATUS_BEFORE_START',
      );
      expect((error as AppException).getStatus()).toBe(HttpStatus.BAD_REQUEST);
      expect(clients.resolveForBooking).not.toHaveBeenCalled();
      expect(tx.booking.create).not.toHaveBeenCalled();
    },
  );

  it('completes a started visit with the usual order and payroll sync, without an email', async () => {
    const { service, tx, orders, clients } = customTimeSetup();
    clients.resolveForBooking.mockResolvedValue({
      id: 'client-1',
      firstName: 'Anna',
      lastName: 'Ivanova',
      phone: '+375291112233',
      email: 'anna@example.test',
      bannedAt: null,
    });
    await service.createManual(
      'business-1',
      { ...dto, ...elapsed, status: BookingStatus.COMPLETED },
      owner,
    );
    const data = tx.booking.create.mock.calls[0][0].data;
    expect(data.status).toBe(BookingStatus.COMPLETED);
    expect(orders.syncForBooking).toHaveBeenCalledOnce();
  });

  it('lets a master create their own started visit as COMPLETED', async () => {
    const { service, tx, orders } = customTimeSetup();
    await service.createManual(
      'business-1',
      { ...dto, ...elapsed, status: BookingStatus.COMPLETED },
      { id: 'user-2', name: 'Anna', role: AuditActorRole.STAFF },
      { ownStaffId: 'staff-1', canOverridePrice: false, canAdjustStock: false },
    );
    expect(tx.booking.create.mock.calls[0][0].data.status).toBe(
      BookingStatus.COMPLETED,
    );
    expect(orders.syncForBooking).toHaveBeenCalledOnce();
  });

  it('records a no-show of a started visit without payroll or email', async () => {
    const { service, tx, orders, clients } = customTimeSetup();
    clients.resolveForBooking.mockResolvedValue({
      id: 'client-1',
      firstName: 'Anna',
      lastName: 'Ivanova',
      phone: '+375291112233',
      email: 'anna@example.test',
      bannedAt: null,
    });
    await service.createManual(
      'business-1',
      { ...dto, startAt: '2026-09-20T10:15:00', status: BookingStatus.NO_SHOW },
      owner,
    );
    const data = tx.booking.create.mock.calls[0][0].data;
    expect(data.status).toBe(BookingStatus.NO_SHOW);
    expect(orders.syncForBooking).not.toHaveBeenCalled();
  });

  it('records the creation status in the audit entry', async () => {
    const { service, publisher } = customTimeSetup();
    await service.createManual(
      'business-1',
      { ...dto, ...elapsed, status: BookingStatus.NO_SHOW },
      owner,
    );
    expect(publisher.publish).toHaveBeenCalledWith(
      BookingCreated,
      expect.objectContaining({
        audit: expect.objectContaining({
          payload: expect.objectContaining({ status: BookingStatus.NO_SHOW }),
        }),
      }),
    );
  });
});

describe('BookingCommands manual client', () => {
  const owner = { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER };
  const stored = {
    id: 'client-7',
    brandId: 'brand-1',
    firstName: 'Мария',
    lastName: 'Петрова',
    phone: '+375297776655',
    email: null,
    bannedAt: null,
  };
  const upcoming = { startAt: '2099-09-20T10:00:00' };

  it('books the selected client by id with the profile contacts', async () => {
    const { service, tx, clients } = customTimeSetup();
    clients.findForBooking.mockResolvedValue({
      ...stored,
      email: 'maria@example.test',
    });
    await service.createManual(
      'business-1',
      {
        ...upcoming,
        serviceId: 'service-1',
        staffId: 'staff-1',
        clientId: 'client-7',
      } as ManualCreateBookingDto,
      owner,
    );
    const data = tx.booking.create.mock.calls[0][0].data;
    expect(clients.findForBooking).toHaveBeenCalledWith('brand-1', 'client-7');
    expect(clients.resolveForBooking).not.toHaveBeenCalled();
    expect(data.clientId).toBe('client-7');
    expect(data.clientFirstName).toBe('Мария');
    expect(data.clientPhone).toBe('+375297776655');
    expect(data.clientEmail).toBe('maria@example.test');
    expect(clients.fillMissingEmail).not.toHaveBeenCalled();
  });

  it('ignores request name and phone when a client id is given', async () => {
    const { service, tx, clients } = customTimeSetup();
    clients.findForBooking.mockResolvedValue(stored);
    await service.createManual(
      'business-1',
      { ...dto, ...upcoming, clientId: 'client-7' },
      owner,
    );
    expect(tx.booking.create.mock.calls[0][0].data.clientPhone).toBe(
      stored.phone,
    );
    expect(clients.resolveForBooking).not.toHaveBeenCalled();
  });

  it('rejects an unknown or foreign client with a coded 404 before writing', async () => {
    const { service, tx } = customTimeSetup();
    const error = await service
      .createManual(
        'business-1',
        { ...dto, ...upcoming, clientId: 'client-other-brand' },
        owner,
      )
      .catch((caught: unknown) => caught);
    expect((error as AppException).errorCode).toBe('BOOKING_CLIENT_NOT_FOUND');
    expect((error as AppException).getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect(tx.booking.create).not.toHaveBeenCalled();
  });

  it('rejects a client id on an anonymous booking', async () => {
    const { service, clients } = customTimeSetup();
    await expect(
      service.createManual(
        'business-1',
        { ...dto, ...upcoming, clientId: 'client-7', anonymous: true },
        owner,
      ),
    ).rejects.toMatchObject({
      errorCode: 'BOOKING_CLIENT_CONFLICT',
      status: HttpStatus.BAD_REQUEST,
    });
    expect(clients.findForBooking).not.toHaveBeenCalled();
  });

  it('saves a typed email to a selected client without one in the booking transaction', async () => {
    const { service, tx, clients } = customTimeSetup();
    clients.findForBooking.mockResolvedValue(stored);
    await service.createManual(
      'business-1',
      {
        ...dto,
        ...upcoming,
        clientId: 'client-7',
        email: 'maria@example.test',
        notifyClient: true,
      },
      owner,
    );
    expect(clients.fillMissingEmail).toHaveBeenCalledWith(
      'client-7',
      'maria@example.test',
    );
    const data = tx.booking.create.mock.calls[0][0].data;
    expect(data.clientEmail).toBe('maria@example.test');
    expect(clients.publishEmailFilled).toHaveBeenCalledWith(
      'brand-1',
      stored,
      'maria@example.test',
      owner,
    );
  });

  it('keeps an email filled concurrently and does not audit a change it did not make', async () => {
    const { service, tx, clients } = customTimeSetup();
    clients.findForBooking.mockResolvedValue(stored);
    clients.fillMissingEmail.mockResolvedValue('other@example.test');
    await service.createManual(
      'business-1',
      {
        ...dto,
        ...upcoming,
        clientId: 'client-7',
        email: 'maria@example.test',
      },
      owner,
    );
    expect(tx.booking.create.mock.calls[0][0].data.clientEmail).toBe(
      'other@example.test',
    );
    expect(clients.publishEmailFilled).not.toHaveBeenCalled();
  });

  it('leaves the profile unchanged when the booking cannot be reserved', async () => {
    const { service, clients } = customTimeSetup({ isSlotFree: false });
    clients.findForBooking.mockResolvedValue(stored);
    await expect(
      service.createManual(
        'business-1',
        {
          ...dto,
          ...upcoming,
          clientId: 'client-7',
          email: 'maria@example.test',
        },
        owner,
      ),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_SLOT_UNAVAILABLE' });
    expect(clients.fillMissingEmail).not.toHaveBeenCalled();
    expect(clients.publishEmailFilled).not.toHaveBeenCalled();
  });

  it('does not change a client found by phone', async () => {
    const { service, tx, clients } = customTimeSetup();
    await service.createManual(
      'business-1',
      { ...dto, ...upcoming, email: 'anna@example.test' },
      owner,
    );
    expect(clients.fillMissingEmail).not.toHaveBeenCalled();
    expect(tx.booking.create.mock.calls[0][0].data.clientEmail).toBeNull();
  });
});

describe('BookingCommands own bookings', () => {
  const master = { id: 'user-2', name: 'Anna', role: AuditActorRole.STAFF };

  it('lets a master create a booking they perform', async () => {
    const { service, tx } = customTimeSetup();
    await service.createManual(
      'business-1',
      { ...dto, startAt: '2099-09-20T10:00:00' },
      master,
      { ownStaffId: 'staff-1', canOverridePrice: false, canAdjustStock: false },
    );
    expect(tx.booking.create).toHaveBeenCalledOnce();
  });

  it('gives "any staff" services to the master before a less busy colleague', async () => {
    const { service, tx, staff, calendar, db } = customTimeSetup();
    const both = [{ id: 'staff-1' }, { id: 'staff-2' }];
    staff.resolveStaffForService.mockResolvedValue(both);
    calendar.freeStaffByLine.mockResolvedValue([both]);
    db.bookingItem.groupBy.mockResolvedValue([
      {
        staffId: 'staff-1',
        startAt: new Date('2099-09-20T07:00:00Z'),
        _count: { id: 5 },
      },
    ]);
    const anyStaff = { ...dto, staffId: undefined };

    await service.createManual(
      'business-1',
      { ...anyStaff, startAt: '2099-09-20T10:00:00' },
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
    );
    await service.createManual(
      'business-1',
      { ...anyStaff, startAt: '2099-09-20T12:00:00' },
      master,
      { ownStaffId: 'staff-1', canOverridePrice: false, canAdjustStock: false },
    );

    const staffOf = (call: number) =>
      (
        tx.booking.create.mock.calls[call][0].data.items.create[0] as {
          staffId?: string;
        }
      ).staffId;
    expect(staffOf(0)).toBe('staff-2');
    expect(staffOf(1)).toBe('staff-1');
  });

  it('rejects a booking the master does not take part in', async () => {
    const { service, tx } = customTimeSetup();
    await expect(
      service.createManual(
        'business-1',
        { ...dto, startAt: '2099-09-20T10:00:00' },
        master,
        {
          ownStaffId: 'staff-2',
          canOverridePrice: false,
          canAdjustStock: false,
        },
      ),
    ).rejects.toMatchObject({
      errorCode: 'BOOKING_OWN_STAFF_REQUIRED',
      status: HttpStatus.FORBIDDEN,
    });
    expect(tx.booking.create).not.toHaveBeenCalled();
  });
});

describe('BookingCommands surcharges', () => {
  // 2099-09-18 is a Friday; the location is in Europe/Minsk.
  const FRIDAY = 1 << 4;
  const at = (time: string) => `2099-09-18T${time}:00`;
  const chargedOf = (tx: ReturnType<typeof customTimeSetup>['tx']) =>
    (
      tx.booking.create.mock.calls[0][0].data.items.create as unknown as {
        chargedPrice: Prisma.Decimal;
      }[]
    ).map((item) => item.chargedPrice.toFixed(2));

  it.each([
    ['17:00', '60.00'],
    ['16:00', '50.00'],
  ])(
    'books a Friday %s visit at %s with a +20%% evening surcharge',
    async (time, total) => {
      const { service, tx } = customTimeSetup({
        priceRules: [
          priceRuleRecord({
            weekdaysMask: FRIDAY,
            intervals: [[17 * 60, 24 * 60]],
          }),
        ],
      });
      await service.createPublic(
        'business-1',
        { ...publicDto, startAt: at(time), expectedTotal: total },
        publicAttribution,
        directTraffic,
      );
      expect(chargedOf(tx)).toEqual([total]);
    },
  );

  it('answers PRICE_CHANGED when the guest expected the price without the surcharge', async () => {
    const { service, tx } = customTimeSetup({
      priceRules: [
        priceRuleRecord({
          weekdaysMask: FRIDAY,
          intervals: [[17 * 60, 24 * 60]],
        }),
      ],
    });
    await expect(
      service.createPublic(
        'business-1',
        { ...publicDto, startAt: at('17:00'), expectedTotal: '50.00' },
        publicAttribution,
        directTraffic,
      ),
    ).rejects.toMatchObject({
      errorCode: 'PRICE_CHANGED',
      payload: expect.objectContaining({ total: '60.00' }),
    });
    expect(tx.booking.create).not.toHaveBeenCalled();
  });

  it('applies the surcharge of the visit start to every item', async () => {
    const context = customTimeSetup({
      priceRules: [
        priceRuleRecord({
          weekdaysMask: FRIDAY,
          intervals: [[16 * 60, 17 * 60]],
        }),
      ],
    });
    context.db.service.findMany.mockResolvedValue([
      {
        id: 'service-1',
        title: 'Haircut',
        durationMinutes: 60,
        bufferMinutes: 0,
        price: 50,
      },
      {
        id: 'service-2',
        title: 'Styling',
        durationMinutes: 30,
        bufferMinutes: 0,
        price: 30,
      },
    ]);
    await context.service.createManual(
      'business-1',
      {
        ...dto,
        serviceId: undefined,
        serviceIds: ['service-1', 'service-2'],
        startAt: at('16:00'),
      } as never,
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
    );
    // Styling starts at 17:00, outside the interval, but the visit started at 16:00.
    expect(chargedOf(context.tx)).toEqual(['60.00', '36.00']);
  });

  it.each([
    ['at the Friday evening start', { startAt: at('17:00') }, '60.00'],
    ['before the evening', { startAt: at('16:00') }, '50.00'],
    ['without a start time', {}, '50.00'],
  ])('previews the price %s', async (_name, time, total) => {
    const { service } = pricingSetup([
      priceRuleRecord({
        weekdaysMask: FRIDAY,
        intervals: [[17 * 60, 24 * 60]],
      }),
    ]);
    const result = await service.price('business-1', {
      items: [{ serviceId: 'service-1' }],
      ...time,
    });
    expect(result.serviceTotal.toFixed(2)).toBe(total);
  });
});

describe('BookingCommands promotions (docs/pricing-stage4-api.md)', () => {
  const at = '2099-09-18T12:00:00';
  const promotion = (promotionFields: Record<string, unknown> = {}) =>
    priceRuleRecord({
      id: 'promo',
      kind: PriceRuleKind.PROMOTION,
      value: '10.00',
      promotion: promotionFields as never,
    });
  const created = (tx: ReturnType<typeof customTimeSetup>['tx']) =>
    tx.booking.create.mock.calls[0][0].data as unknown as {
      promoCode: string | null;
      items: {
        create: {
          chargedPrice: Prisma.Decimal;
          discountTotal: Prisma.Decimal;
          priceAdjustments: {
            create: { kind: string; ruleId: string | null }[];
          };
        }[];
      };
    };

  it('books online at the discounted total and stores the promotion layer', async () => {
    const { service, tx } = customTimeSetup({ priceRules: [promotion()] });
    await service.createPublic(
      'business-1',
      { ...publicDto, startAt: at, expectedTotal: '45.00' },
      publicAttribution,
      directTraffic,
    );
    const data = created(tx);
    expect(data.items.create[0].chargedPrice.toFixed(2)).toBe('45.00');
    expect(data.items.create[0].discountTotal.toFixed(2)).toBe('5.00');
    expect(
      data.items.create[0].priceAdjustments.create.map((layer) => [
        layer.kind,
        layer.ruleId,
      ]),
    ).toEqual([['PROMOTION', 'promo']]);
    expect(data.promoCode).toBeNull();
  });

  it('stores the promo code its promotion was applied with', async () => {
    const { service, tx } = customTimeSetup({
      priceRules: [promotion({ promoCode: 'AUTUMN' })],
    });
    await service.createPublic(
      'business-1',
      {
        ...publicDto,
        startAt: at,
        expectedTotal: '45.00',
        promoCode: 'AUTUMN',
      },
      publicAttribution,
      directTraffic,
    );
    expect(created(tx).promoCode).toBe('AUTUMN');
  });

  it('answers PRICE_CHANGED with the code status when the guest expected a discount that does not apply', async () => {
    const { service, tx } = customTimeSetup({
      priceRules: [promotion({ promoCode: 'AUTUMN', channels: ['ADMIN'] })],
    });
    const error = await service
      .createPublic(
        'business-1',
        {
          ...publicDto,
          startAt: at,
          expectedTotal: '45.00',
          promoCode: 'AUTUMN',
        },
        publicAttribution,
        directTraffic,
      )
      .then(
        () => null,
        (caught: unknown) => caught as AppException,
      );
    expect(error!.errorCode).toBe('PRICE_CHANGED');
    expect(error!.payload).toMatchObject({
      total: '50.00',
      promoCode: {
        code: 'AUTUMN',
        status: 'NOT_APPLICABLE',
        reason: 'WRONG_CHANNEL',
      },
    });
    expect(tx.booking.create).not.toHaveBeenCalled();
  });

  it('a manual booking takes the discount the administrator picked', async () => {
    const { service, tx } = customTimeSetup({ priceRules: [promotion()] });
    await service.createManual(
      'business-1',
      {
        ...dto,
        startAt: at,
        serviceId: undefined,
        staffId: undefined,
        items: [
          {
            serviceId: 'service-1',
            stage: 0,
            staffId: 'staff-1',
            promotion: { mode: DiscountChoiceMode.NONE },
          },
        ],
      },
      { id: 'user-1', name: 'Ольга', role: AuditActorRole.OWNER },
    );
    expect(created(tx).items.create[0].chargedPrice.toFixed(2)).toBe('50.00');
    // The pick is stored, so repricing the booking later keeps it.
    expect(created(tx).items.create[0]).toMatchObject({
      discountChoice: 'NONE',
      discountChoiceRuleId: null,
    });
  });

  it('a manual booking gets the best discount by default', async () => {
    const { service, tx } = customTimeSetup({ priceRules: [promotion()] });
    await service.createManual(
      'business-1',
      { ...dto, startAt: at },
      { id: 'user-1', name: 'Ольга', role: AuditActorRole.OWNER },
    );
    expect(created(tx).items.create[0].chargedPrice.toFixed(2)).toBe('45.00');
    expect(created(tx).items.create[0]).toMatchObject({
      discountChoice: null,
      discountChoiceRuleId: null,
    });
  });

  it('a picked promotion that does not apply is 409 PROMOTION_NOT_APPLICABLE', async () => {
    const { service } = customTimeSetup({
      priceRules: [promotion({ channels: ['ONLINE'] })],
    });
    await expect(
      service.createManual(
        'business-1',
        {
          ...dto,
          startAt: at,
          serviceId: undefined,
          staffId: undefined,
          items: [
            {
              serviceId: 'service-1',
              stage: 0,
              staffId: 'staff-1',
              promotion: { mode: DiscountChoiceMode.RULE, ruleId: 'promo' },
            },
          ],
        },
        { id: 'user-1', name: 'Ольга', role: AuditActorRole.OWNER },
      ),
    ).rejects.toMatchObject({
      errorCode: 'PROMOTION_NOT_APPLICABLE',
      payload: { lineIndex: 0, ruleId: 'promo', reason: 'WRONG_CHANNEL' },
    });
  });
});

describe('BookingCommands online price', () => {
  const online = { ...publicDto, startAt: '2099-09-20T10:00:00' };

  /** Anna asks 70, Maria asks 50 for the 50.00 service; both are free. */
  function twoStaff(rule: AnyStaffRule = AnyStaffRule.CHEAPER_AND_FREER) {
    const context = customTimeSetup();
    const { staff, calendar, db } = context;
    const both = [{ id: 'staff-1' }, { id: 'staff-2' }];
    staff.resolveStaffForService.mockImplementation(
      async (_locationId: string, _serviceId: string, staffId?: string) =>
        both.filter((member) => !staffId || member.id === staffId),
    );
    calendar.freeStaffByLine.mockImplementation(async (_locationId, lines) =>
      lines.map((line) => [...line.candidates]),
    );
    staff.findById.mockImplementation(async (id: string) => ({
      id,
      name: id === 'staff-1' ? 'Anna' : 'Maria',
    }));
    staff.listPricingProfiles.mockResolvedValue([
      {
        id: 'staff-1',
        name: 'Anna',
        priceLevelId: null,
        servicePrices: [
          { serviceId: 'service-1', price: new Prisma.Decimal('70.00') },
        ],
      },
      {
        id: 'staff-2',
        name: 'Maria',
        priceLevelId: null,
        servicePrices: [
          { serviceId: 'service-1', price: new Prisma.Decimal('50.00') },
        ],
      },
    ]);
    db.location.findUnique.mockResolvedValue({
      brandId: 'brand-1',
      isBookingConfirmationRequired: false,
      timezone: 'Europe/Minsk',
      bookingVisibility: BookingVisibility.PUBLIC,
      currency: 'BYN',
      anyStaffRule: rule,
    });
    return context;
  }

  const anyStaff = { ...online, staffId: undefined };
  const itemOf = (tx: ReturnType<typeof customTimeSetup>['tx']) =>
    tx.booking.create.mock.calls[0][0].data.items.create[0] as unknown as {
      staffId: string;
      chargedPrice: Prisma.Decimal;
    };

  it('books when the total matches the recalculation', async () => {
    const { service, tx } = customTimeSetup();
    await service.createPublic(
      'business-1',
      online,
      publicAttribution,
      directTraffic,
    );
    expect(tx.booking.create).toHaveBeenCalledOnce();
  });

  it('applies the guest abonements only with a phone token of the booking phone', async () => {
    const { service } = customTimeSetup();
    const internals = (
      service as unknown as {
        preparation: {
          abonements: { phoneTokenMatches: ReturnType<typeof vi.fn> };
          pricing: { subjects: PricingContextService };
        };
      }
    ).preparation;
    const lastSubject = () =>
      pricingSubjects(internals.pricing.subjects).at(-1);
    await service.createPublic(
      'business-1',
      online,
      publicAttribution,
      directTraffic,
    );
    expect(lastSubject()).toEqual(
      expect.objectContaining({
        abonements: false,
        abonementChoice: undefined,
      }),
    );

    internals.abonements.phoneTokenMatches.mockResolvedValueOnce(true);
    await service.createPublic(
      'business-1',
      {
        ...online,
        serviceId: undefined,
        items: [
          {
            serviceId: 'service-1',
            abonement: { mode: AbonementChoiceMode.NONE },
          },
        ],
      },
      publicAttribution,
      directTraffic,
      { ip: '127.0.0.1', phoneToken: 'token' },
    );
    expect(internals.abonements.phoneTokenMatches).toHaveBeenLastCalledWith(
      'token',
      online.phone,
      'brand-1',
    );
    expect(lastSubject()).toEqual(
      expect.objectContaining({
        abonements: true,
        abonementChoice: {
          0: { mode: AbonementChoiceMode.NONE, accountId: null },
        },
      }),
    );
  });

  it('publishes the online request as created and PENDING', async () => {
    const { service, tx, publisher } = customTimeSetup();
    await service.createPublic(
      'business-1',
      online,
      publicAttribution,
      directTraffic,
    );
    expect(tx.booking.create.mock.calls[0][0].data.status).toBe(
      BookingStatus.PENDING,
    );
    expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
      BookingCreated,
      expect.objectContaining({
        data: expect.objectContaining({ status: BookingStatus.PENDING }),
      }),
    );
  });

  it('publishes a confirmed online booking once, in its transaction, by the client', async () => {
    const { service, db, publisher } = customTimeSetup();
    db.location.findUnique.mockResolvedValue({
      ...((await db.location.findUnique()) as object),
      isBookingConfirmationRequired: false,
    });
    await service.createPublic(
      'business-1',
      online,
      publicAttribution,
      directTraffic,
    );
    expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
      BookingCreated,
      expect.objectContaining({
        actor: expect.objectContaining({ role: AuditActorRole.CLIENT }),
        data: expect.objectContaining({ status: BookingStatus.CONFIRMED }),
      }),
    );
  });

  it('publishes a manual booking by the staff member', async () => {
    const { service, publisher } = customTimeSetup();
    await service.createManual(
      'business-1',
      { ...dto, startAt: '2099-09-20T10:00:00' },
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
    );
    expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
      BookingCreated,
      expect.objectContaining({
        actor: expect.objectContaining({ id: 'user-1' }),
      }),
    );
  });

  it('answers 409 PRICE_CHANGED with the new total and the lines', async () => {
    const { service, tx } = customTimeSetup();
    const error = await service
      .createPublic(
        'business-1',
        { ...online, expectedTotal: '40.00' },
        publicAttribution,
        directTraffic,
      )
      .then(
        () => null,
        (caught: unknown) => caught as AppException,
      );
    expect(error).toBeInstanceOf(AppException);
    expect(error!.errorCode).toBe('PRICE_CHANGED');
    expect(error!.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(error!.payload).toEqual({
      expectedTotal: '40.00',
      total: '50.00',
      items: [
        {
          serviceId: 'service-1',
          serviceTitle: 'Haircut',
          staffId: 'staff-1',
          staffName: 'Maria',
          price: '50.00',
        },
      ],
      promoCode: null,
    });
    expect(tx.booking.create).not.toHaveBeenCalled();
  });

  it('rejects a request without the total it expects', async () => {
    const { service, tx } = customTimeSetup();
    await expect(
      service.createPublic(
        'business-1',
        { ...online, expectedTotal: undefined } as never,
        publicAttribution,
        directTraffic,
      ),
    ).rejects.toMatchObject({ errorCode: 'PRICE_CHANGED' });
    expect(tx.booking.create).not.toHaveBeenCalled();
  });

  it('does not ask a manual booking for a total', async () => {
    const { service, tx } = customTimeSetup();
    await service.createManual(
      'business-1',
      { ...dto, startAt: '2099-09-20T10:00:00' },
      { id: 'user-1', name: 'Olga', role: AuditActorRole.OWNER },
    );
    expect(tx.booking.create).toHaveBeenCalledOnce();
  });

  it('takes the cheaper free staff member under CHEAPER_AND_FREER', async () => {
    const { service, tx } = twoStaff();
    await service.createPublic(
      'business-1',
      { ...anyStaff, expectedTotal: '50.00' },
      publicAttribution,
      directTraffic,
    );
    expect(itemOf(tx).staffId).toBe('staff-2');
  });

  it('takes the pricier free staff member under PRICIER', async () => {
    const { service, tx } = twoStaff(AnyStaffRule.PRICIER);
    await service.createPublic(
      'business-1',
      { ...anyStaff, expectedTotal: '70.00' },
      publicAttribution,
      directTraffic,
    );
    expect(itemOf(tx).staffId).toBe('staff-1');
  });

  it('reads the rule fresh: the total of the old rule is a price change', async () => {
    const { service, tx } = twoStaff(AnyStaffRule.PRICIER);
    await expect(
      service.createPublic(
        'business-1',
        { ...anyStaff, expectedTotal: '50.00' },
        publicAttribution,
        directTraffic,
      ),
    ).rejects.toMatchObject({
      errorCode: 'PRICE_CHANGED',
      payload: expect.objectContaining({ total: '70.00' }),
    });
    expect(tx.booking.create).not.toHaveBeenCalled();
  });

  it('takes the staff member the guest saw when free, even if another is cheaper', async () => {
    const { service, tx } = twoStaff();
    await service.createPublic(
      'business-1',
      { ...anyStaff, preferredStaffIds: ['staff-1'], expectedTotal: '70.00' },
      publicAttribution,
      directTraffic,
    );
    expect(itemOf(tx).staffId).toBe('staff-1');
  });

  it('falls back to the rule when the preferred staff member is busy: a lower total books', async () => {
    const { service, tx, calendar } = twoStaff();
    calendar.freeStaffByLine.mockImplementation(async (_locationId, lines) =>
      lines.map((line) =>
        line.candidates.filter((member) => member.id !== 'staff-1'),
      ),
    );
    await service.createPublic(
      'business-1',
      { ...anyStaff, preferredStaffIds: ['staff-1'], expectedTotal: '70.00' },
      publicAttribution,
      directTraffic,
    );
    expect(itemOf(tx).staffId).toBe('staff-2');
    expect(itemOf(tx).chargedPrice).toEqual(new Prisma.Decimal('50'));
  });

  it('falls back to the rule when the preferred staff member is busy: a higher total names the new one', async () => {
    const { service, tx, calendar } = twoStaff();
    calendar.freeStaffByLine.mockImplementation(async (_locationId, lines) =>
      lines.map((line) =>
        line.candidates.filter((member) => member.id !== 'staff-1'),
      ),
    );
    await expect(
      service.createPublic(
        'business-1',
        { ...anyStaff, preferredStaffIds: ['staff-1'], expectedTotal: '40.00' },
        publicAttribution,
        directTraffic,
      ),
    ).rejects.toMatchObject({
      errorCode: 'PRICE_CHANGED',
      payload: {
        expectedTotal: '40.00',
        total: '50.00',
        items: [
          expect.objectContaining({ staffId: 'staff-2', staffName: 'Maria' }),
        ],
      },
    });
    expect(tx.booking.create).not.toHaveBeenCalled();
  });

  it('ignores the preferred staff member of an item with a chosen staff member', async () => {
    const { service, tx } = twoStaff();
    await service.createPublic(
      'business-1',
      {
        ...online,
        staffId: 'staff-2',
        preferredStaffIds: ['staff-1'],
        expectedTotal: '50.00',
      },
      publicAttribution,
      directTraffic,
    );
    expect(itemOf(tx).staffId).toBe('staff-2');
  });

  it('prices a chosen staff member by their own price whatever the rule', async () => {
    const { service, tx } = twoStaff();
    await service.createPublic(
      'business-1',
      { ...online, staffId: 'staff-1', expectedTotal: '70.00' },
      publicAttribution,
      directTraffic,
    );
    expect(itemOf(tx).staffId).toBe('staff-1');
  });
});

/**
 * What the events service reads in the transaction of a change: the raised version and the
 * booking as the change left it (`after`). A test's own `findUniqueOrThrow` wins.
 */
function stubBookingWrites<T>(client: T): T {
  const target = client as {
    $queryRaw?: unknown;
    booking?: { findUniqueOrThrow?: unknown };
  };
  target.$queryRaw ??= vi.fn().mockResolvedValue([{ version: 2 }]);
  if (target.booking)
    target.booking.findUniqueOrThrow ??= vi.fn(
      async ({ where }: { where: { id: string } }) => booking({ id: where.id }),
    );
  return client;
}

function createBookingService(
  db: unknown,
  calendar: ConstructorParameters<typeof BookingSlotLockService>[0] &
    ConstructorParameters<typeof BookingSchedulingService>[1],
  clients: unknown,
  staff: ConstructorParameters<typeof BookingSchedulingService>[0],
  publisher: ConstructorParameters<typeof BookingEventsService>[0],
  limiter: unknown,
  orders: unknown,
  compute: OrderPricingCalculator,
  services: ConstructorParameters<typeof BookingSelectionService>[1],
  location: ConstructorParameters<typeof BookingEventsService>[1],
  billing: { isOnlineBookingOpen: ReturnType<typeof vi.fn> } = {
    isOnlineBookingOpen: vi.fn().mockResolvedValue(true),
  },
  priceRules: PriceRuleRecord[] = [],
  loyalty = loyaltyStub(),
) {
  stubBookingWrites(db);
  // Online booking is open unless a test says otherwise (plan section 6.2).
  const bookingLocation = Object.assign(Object.create(location), {
    getBookingSettings:
      (location as { getBookingSettings?: unknown }).getBookingSettings ??
      vi.fn().mockResolvedValue({ brandId: 'brand-1' }),
    findPriceRoundingStep:
      (location as { findPriceRoundingStep?: unknown }).findPriceRoundingStep ??
      vi.fn().mockResolvedValue('1.00'),
    getLocale:
      (location as { getLocale?: unknown }).getLocale ??
      vi.fn().mockResolvedValue({ timezone: 'UTC', currency: 'BYN' }),
  }) as typeof location;
  // Personal prices come from the staff mock when it has them; none otherwise.
  const pricingStaff = Object.assign(Object.create(staff), {
    listPricingProfiles:
      (staff as { listPricingProfiles?: unknown }).listPricingProfiles ??
      vi.fn().mockResolvedValue([]),
  }) as never;
  const pricing = new PricingFacade(
    new PricingSnapshotService(
      services,
      {
        listLevels: vi.fn().mockResolvedValue([]),
        listLevelPrices: vi.fn().mockResolvedValue([]),
      } as never,
      { listForSnapshot: vi.fn().mockResolvedValue(priceRules) } as never,
      { listForSnapshot: vi.fn().mockResolvedValue([]) } as never,
      pricingStaff,
      { listPriced: vi.fn().mockResolvedValue([]) } as never,
      bookingLocation,
      {
        getOrLoad: (_cache: unknown, _key: unknown, load: () => unknown) =>
          load(),
      } as never,
    ),
    pricingContextStub(),
  );
  const scheduling = new BookingSchedulingService(
    staff,
    calendar,
    pricing,
    new BookingStaffLoadService(testDb(db), {
      listHeld: vi.fn(async () => []),
    } as never),
  );
  const selection = new BookingSelectionService(
    location as never,
    services,
    orders as never,
    pricing,
    editedBookings as never,
    scheduling,
    staff as never,
    bookingAbonementStub(),
    {} as never,
    {} as never,
    {} as never,
  );
  const commands = bookingCommandsOf({
    db,
    clients,
    locations: bookingLocation,
    selection,
    scheduling,
    calendar,
    pricing,
    orders,
    events: new BookingEventsService(publisher, location, testDb(db)),
    phoneGuard: phoneGuardStub(),
    loyalty,
    abonements: bookingAbonementStub(),
    billing,
    limiter,
    // The creator's staff profiles, from the staff mock when it has them (A6).
    staff: {
      accessProfilesForUser: (userId: string) =>
        (
          staff as {
            accessProfilesForUser?: (id: string) => Promise<unknown[]>;
          }
        ).accessProfilesForUser?.(userId) ?? Promise.resolve([]),
    },
  });
  // The price preview of the booking dialog, from the same graph.
  return Object.assign(commands, {
    price: selection.price.bind(selection),
  });
}
