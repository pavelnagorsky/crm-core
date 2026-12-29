import { requireTransaction } from '../../shared/database/transactions/transaction-context.js';
import { customTimeTimingsStub } from './testing/custom-time-timings.stub.js';
import { locationTerms } from '../location/terms/rules/location-terms.rules.js';
import { BookingCompositionService } from './services/booking-composition.service.js';
import { BookingSelectionService } from './services/booking-selection.service.js';
import { TrafficSource } from '../booking-traffic/enums/traffic-source.enum.js';
import { BookingSchedulingService } from './services/booking-scheduling.service.js';
import { Test } from '@nestjs/testing';
import {
  BookingChannel,
  CancelledBy,
  DurationMode,
  Prisma,
  UserRole,
} from '@prisma/client';
import { testDb } from '../../shared/database/transactions/testing/test-database.js';
import { DatabaseService } from '../../database/database.service.js';
import { OrderDirection } from '../../shared/enums/order-direction.enum.js';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { auditActorFromToken } from '../audit/utils/audit-actor-from-token.js';
import { TokenPayloadDto } from '../auth/dto/token-payload.dto.js';
import { authorizeTestToken } from '../auth/testing/factories/token-payload.factory.js';
import { CalendarFacade } from '../calendar/calendar.facade.js';
import { LocationService } from '../location/services/location.service.js';
import { OrdersFacade } from '../orders/orders.facade.js';
import { ProductsService } from '../products/services/products.service.js';
import { ServiceCatalogFacade } from '../services/catalog/service-catalog.facade.js';
import { ServiceCatalogKind } from '../services/enums/service-catalog-kind.enum.js';
import { StaffService } from '../staff/services/staff.service.js';
import { BookingsFacade } from './bookings.facade.js';
import { BookingResolveRequestDto } from './dto/booking-resolve-request.dto.js';
import { BookingSearchRequestDto } from './dto/booking-search-request.dto.js';
import { BookingSetupResponseDto } from './dto/booking-setup-response.dto.js';
import { BookingExecutionMode } from './enums/booking-execution-mode.enum.js';
import { BookingSearchOrderBy } from './enums/booking-search-order-by.enum.js';
import { BookingStatus } from './enums/booking-status.enum.js';
import { BookingWithItems } from './interfaces/booking-with-items.interface.js';
import { BookingClientTokenService } from './services/booking-client-token.service.js';
import { BookingEventsService } from './services/booking-events.service.js';
import { BookingStatusStepWriter } from './services/write/booking-status-step.writer.js';
import { DomainEventPublisher } from '../domain-events/services/domain-event-publisher.service.js';
import { SYSTEM_ACTOR } from '../domain-events/constants/system-actor.js';
import { BookingCancelled, BookingCompleted } from './events/booking.events.js';
import { BookingSlotLockService } from './services/booking-slot-lock.service.js';
import { StaffDayLock } from '../calendar/services/availability/staff-day-lock.service.js';
import { BookingWriteLockService } from './services/booking-write-lock.service.js';
import { BookingCalendarReadService } from './services/read/booking-calendar-read.service.js';
import { BookingAbonementReleaseService } from './services/write/booking-abonement-release.service.js';
import { BookingAbonementReadService } from './services/read/booking-abonement-read.service.js';
import { BookingSummaryReadService } from './services/read/booking-summary-read.service.js';
import { BookingChangeDraftService } from './services/write/booking-change-draft.service.js';
import { BookingChange } from './enums/booking-change.enum.js';
import { BookingUpdated } from './events/booking.events.js';
import { ClientNotificationsFacade } from '../client-notifications/client-notifications.facade.js';
import { BookingReadService } from './services/read/booking-read.service.js';
import { BillingFacade } from '../billing/billing.facade.js';
import { BookingSetupService } from './services/setup/booking-setup.service.js';
import { PricingFacade } from '../pricing/pricing.facade.js';
import { pricingSnapshot } from '../pricing/engine/testing/pricing-snapshot.factory.js';
import { PromotionChannel } from '../pricing/engine/enums/promotion-channel.enum.js';
import { createPricingFacadeStub } from '../pricing/testing/pricing-facade.stub.js';
import { PricingMode } from '../pricing/enums/pricing-mode.enum.js';
import { QuoteSubjectKind } from '../pricing/enums/quote-subject-kind.enum.js';
import { PaymentStatus } from '../payments/enums/payment-status.enum.js';
import { PaymentsFacade } from '../payments/payments.facade.js';
import { BookingHistoryReadService } from './services/read/booking-history-read.service.js';
import { BookingPaymentReadService } from './services/read/booking-payment-read.service.js';
import { BookingPriceRuleStatsService } from './services/read/booking-price-rule-stats.service.js';
import { BookingStaffingPreviewService } from './services/booking-staffing-preview.service.js';
import { BookingPromotionReportService } from './services/read/booking-promotion-report.service.js';
import { BookingPriceAnalyticsService } from './services/read/booking-price-analytics.service.js';
import { PromotionPublicService } from '../pricing/services/promotion-public.service.js';
import { BookingRepricingService } from './services/write/booking-repricing.service.js';
import { bookingRepricingStub } from './testing/factories/booking-repricing.stub.js';
import { BookingPaymentService } from './services/write/booking-payment.service.js';
import { BookingLifecycleService } from './services/write/booking-lifecycle.service.js';
import { BookingMutationService } from './services/write/booking-mutation.service.js';
import { BookingClientLinkService } from './services/write/booking-client-link.service.js';
import { GroupSeatsService } from './services/write/group-seats.service.js';
import { SessionSeatsReader } from './services/read/session-seats.service.js';
import { VisitGuards } from './services/write/visit-guards.service.js';
import { ClientsService } from '../clients/services/clients.service.js';
import { BookingRescheduleService } from './services/write/booking-reschedule.service.js';
import { booking } from './testing/factories/booking.factory.js';
import { bookingItemPrices } from './testing/factories/booking-item-prices.factory.js';
import { NotificationsService } from '../notifications/services/notifications.service.js';
import { LoyaltyFacade } from '../loyalty/loyalty.facade.js';
import { loyaltyStub } from './testing/loyalty.stub.js';
import { clientNotificationsStub } from './testing/client-notifications.stub.js';

const serviceCatalog = { loadForBooking: vi.fn() };
const products = { listForPublicCatalog: vi.fn().mockResolvedValue([]) };
const bookingClients = {
  findForBooking: vi.fn(),
  resolveForBooking: vi.fn(),
  findByPhoneForBooking: vi.fn(),
};

describe('Booking mutations during business deletion', () => {
  const now = new Date('2026-09-24T09:00:00.000Z');
  const token = authorizeTestToken({
    sub: 'owner',
    role: UserRole.ADMIN,
  } as TokenPayloadDto);
  const tx = { booking: { update: vi.fn() }, $executeRaw: vi.fn() };
  const db = { $transaction: vi.fn((callback) => callback(tx)) };
  const lifecycle = {
    findById: vi.fn().mockResolvedValue({ timezone: 'UTC' }),
    acquireActiveOperationLock: vi.fn(),
    lockActive: LocationService.prototype.lockActive,
  };
  const read = { findByIdInLocation: vi.fn() };
  const calendar = { findUnavailableSlot: vi.fn() };
  const { mutation, lifecycle: visitLifecycle } = createMutationService(
    db as never,
    calendar as never,
    {} as never,
    lifecycle as never,
    {} as never,
    {} as never,
    read as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    read.findByIdInLocation.mockResolvedValue(booking());
    lifecycle.acquireActiveOperationLock.mockResolvedValue(false);
  });
  afterEach(() => vi.useRealTimers());

  it.each([BookingStatus.PENDING, BookingStatus.CONFIRMED] as const)(
    'does not reopen a future booking as %s in a deleted business',
    async (status) => {
      read.findByIdInLocation.mockResolvedValue(
        booking({ status: BookingStatus.CANCELLED }),
      );
      await expect(
        visitLifecycle.updateStatus(
          await read.findByIdInLocation('biz', 'booking-1'),
          auditActorFromToken(token, 'biz'),
          { status },
        ),
      ).rejects.toMatchObject({ errorCode: 'BOOKING_BUSINESS_NOT_FOUND' });
      expect(tx.booking.update).not.toHaveBeenCalled();
      expect(lifecycle.acquireActiveOperationLock).toHaveBeenCalledWith('biz');
    },
  );

  it.each([
    { startAt: '2026-09-25T10:00:00' },
    { startAt: '2026-09-25T10:00:00', endAt: '2026-09-25T11:00:00' },
  ])(
    'does not move an open booking into the future after deletion: %j',
    async (dto) => {
      await expect(
        mutation.update(
          await read.findByIdInLocation('biz', 'booking-1'),
          auditActorFromToken(token, 'biz'),
          dto,
        ),
      ).rejects.toMatchObject({ errorCode: 'BOOKING_BUSINESS_NOT_FOUND' });
      expect(tx.booking.update).not.toHaveBeenCalled();
      expect(calendar.findUnavailableSlot).not.toHaveBeenCalled();
      expect(tx.$executeRaw).not.toHaveBeenCalled();
    },
  );
});

describe('BookingLifecycleService.completeElapsed', () => {
  const db = {
    booking: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
      findUniqueOrThrow: vi.fn(),
    },
    $queryRaw: async () => [{ version: 1 }],
  } as any;
  db.$transaction = vi.fn((callback) => callback(db));
  const orders = {
    syncForBooking: vi.fn().mockResolvedValue([]),
    repriceBookingDrafts: vi.fn(),
  };
  const publisher = { publish: vi.fn() };

  let service: BookingLifecycleService;
  const businessLifecycle = {
    getAutomaticProcessingCutoffs: vi.fn(),
    acquireActiveOperationLock: vi.fn(),
    lockActive: LocationService.prototype.lockActive,
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    businessLifecycle.getAutomaticProcessingCutoffs.mockResolvedValue(
      new Map([['biz', null]]),
    );
    businessLifecycle.acquireActiveOperationLock.mockResolvedValue(true);
    const module = await Test.createTestingModule({
      providers: [
        {
          provide: ClientNotificationsFacade,
          useValue: clientNotificationsStub(),
        },
        BookingsFacade,
        BookingMutationService,
        { provide: LoyaltyFacade, useValue: loyaltyStub() },
        BookingClientLinkService,
        { provide: ClientsService, useValue: bookingClients },
        {
          provide: VisitGuards,
          useValue: new VisitGuards(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            bookingClients as never,
            {} as never,
            {} as never,
          ),
        },
        { provide: BookingClientTokenService, useValue: {} },
        BookingRescheduleService,
        {
          provide: BookingCompositionService,
          useValue: customTimeTimingsStub(),
        },
        BookingLifecycleService,
        { provide: GroupSeatsService, useValue: {} },
        { provide: SessionSeatsReader, useValue: {} },
        { provide: PaymentsFacade, useValue: { paidAmount: vi.fn() } },
        BookingWriteLockService,
        BookingEventsService,
        { provide: BookingStatusStepWriter, useValue: { write: vi.fn() } },
        { provide: DomainEventPublisher, useValue: publisher },
        StaffDayLock,
        BookingSlotLockService,
        {
          provide: NotificationsService,
          useValue: { cancelPendingForBooking: vi.fn() },
        },
        BookingReadService,
        BookingSetupService,
        { provide: PricingFacade, useValue: createPricingFacadeStub() },
        { provide: BookingHistoryReadService, useValue: {} },
        {
          provide: BookingPaymentService,
          useValue: { plan: vi.fn().mockResolvedValue(null), publish: vi.fn() },
        },
        { provide: BookingPriceRuleStatsService, useValue: {} },
        { provide: BookingStaffingPreviewService, useValue: {} },
        { provide: BookingAbonementReleaseService, useValue: {} },
        { provide: BookingChangeDraftService, useValue: {} },
        { provide: BookingAbonementReadService, useValue: {} },
        { provide: BookingSummaryReadService, useValue: {} },
        { provide: BookingPromotionReportService, useValue: {} },
        { provide: BookingPriceAnalyticsService, useValue: {} },
        {
          provide: PromotionPublicService,
          useValue: {
            listForBookingSetup: async () => ({
              promotions: [],
              hasPromoCodes: false,
            }),
          },
        },
        {
          provide: BookingRepricingService,
          useValue: bookingRepricingStub(),
        },
        {
          provide: BookingPaymentReadService,
          useValue: { summaries: vi.fn(async () => new Map()) },
        },
        {
          provide: BillingFacade,
          useValue: { isOnlineBookingOpen: vi.fn().mockResolvedValue(true) },
        },
        { provide: BookingSelectionService, useValue: {} },
        { provide: BookingSchedulingService, useValue: {} },
        { provide: ProductsService, useValue: products },
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: CalendarFacade, useValue: {} },
        { provide: StaffService, useValue: {} },
        {
          provide: LocationService,
          useValue: businessLifecycle,
        },
        { provide: ServiceCatalogFacade, useValue: serviceCatalog },
        { provide: OrdersFacade, useValue: orders },
      ],
    }).compile();
    service = module.get(BookingLifecycleService);
  });

  it('marks elapsed open bookings completed and syncs their order', async () => {
    const row = booking();
    db.booking.findMany.mockResolvedValue([row]);
    db.booking.updateMany.mockResolvedValue({ count: 1 });
    // Read back with its items after the status write.
    db.booking.findUniqueOrThrow.mockResolvedValue({
      ...row,
      status: BookingStatus.COMPLETED,
    });

    await expect(
      service.completeElapsed(new Date('2026-09-24T12:00:00.000Z')),
    ).resolves.toBe(1);
    expect(orders.syncForBooking).toHaveBeenCalledWith(
      { ...row, status: BookingStatus.COMPLETED },
      SYSTEM_ACTOR,
    );
    expect(publisher.publish).toHaveBeenCalledWith(
      BookingCompleted,
      expect.objectContaining({ actor: SYSTEM_ACTOR }),
    );
  });

  it('does not overwrite a status the staff already changed', async () => {
    db.booking.findMany.mockResolvedValue([
      booking({ status: BookingStatus.CONFIRMED }),
    ]);
    db.booking.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.completeElapsed(new Date('2026-09-24T12:00:00.000Z')),
    ).resolves.toBe(0);
    expect(orders.syncForBooking).not.toHaveBeenCalled();
  });

  it('leaves pre-restoration bookings for manual decisions without orders or payroll', async () => {
    db.booking.findMany.mockResolvedValue([booking()]);
    businessLifecycle.getAutomaticProcessingCutoffs.mockResolvedValue(
      new Map([['biz', new Date('2026-09-25T00:00:00Z')]]),
    );
    await expect(
      service.completeElapsed(new Date('2026-09-26T00:00:00Z')),
    ).resolves.toBe(0);
    expect(db.booking.updateMany).not.toHaveBeenCalled();
    expect(orders.syncForBooking).not.toHaveBeenCalled();
  });

  it('skips a location deleted after selecting due bookings', async () => {
    db.booking.findMany.mockResolvedValue([booking()]);
    businessLifecycle.acquireActiveOperationLock.mockResolvedValue(false);
    await expect(service.completeElapsed()).resolves.toBe(0);
    expect(db.booking.updateMany).not.toHaveBeenCalled();
    expect(orders.syncForBooking).not.toHaveBeenCalled();
  });
});

describe('BookingsFacade.updateStatus transactionality', () => {
  const token = authorizeTestToken({
    sub: 'user-1',
    role: UserRole.ADMIN,
    brandMemberships: [],
    locationMemberships: [],
  } as TokenPayloadDto);
  const committed = { eventWritten: false };
  const db = {
    booking: {
      findFirst: vi.fn(),
    },
    $transaction: vi.fn(),
  };
  const orders = {
    syncForBooking: vi.fn(),
    repriceBookingDrafts: vi.fn(),
  };
  const publish = vi.fn();
  let service: BookingsFacade;
  let lifecycle: BookingLifecycleService;

  beforeEach(async () => {
    vi.clearAllMocks();
    committed.eventWritten = false;
    db.booking.findFirst.mockResolvedValue(
      booking({ status: BookingStatus.CONFIRMED }),
    );
    db.$transaction.mockImplementation(async (callback) => {
      const tx = {
        booking: {
          update: vi
            .fn()
            .mockResolvedValue(booking({ status: BookingStatus.COMPLETED })),
          findUniqueOrThrow: vi
            .fn()
            .mockResolvedValue(booking({ status: BookingStatus.COMPLETED })),
        },
        $queryRaw: async () => [{ version: 1 }],
        eventWritten: committed.eventWritten,
      };
      const result = await callback(tx);
      committed.eventWritten = tx.eventWritten;
      return result;
    });
    publish.mockImplementation(async () => {
      Object.assign(requireTransaction(), { eventWritten: true });
      return 'event-1';
    });
    orders.syncForBooking.mockRejectedValue(new Error('order write failed'));

    const module = await Test.createTestingModule({
      providers: [
        {
          provide: ClientNotificationsFacade,
          useValue: clientNotificationsStub(),
        },
        BookingsFacade,
        BookingMutationService,
        { provide: LoyaltyFacade, useValue: loyaltyStub() },
        BookingClientLinkService,
        { provide: ClientsService, useValue: bookingClients },
        {
          provide: VisitGuards,
          useValue: new VisitGuards(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            bookingClients as never,
            {} as never,
            {} as never,
          ),
        },
        { provide: BookingClientTokenService, useValue: {} },
        BookingRescheduleService,
        {
          provide: BookingCompositionService,
          useValue: customTimeTimingsStub(),
        },
        BookingLifecycleService,
        { provide: GroupSeatsService, useValue: {} },
        { provide: SessionSeatsReader, useValue: {} },
        { provide: PaymentsFacade, useValue: { paidAmount: vi.fn() } },
        BookingWriteLockService,
        BookingEventsService,
        { provide: BookingStatusStepWriter, useValue: { write: vi.fn() } },
        { provide: DomainEventPublisher, useValue: { publish } },
        StaffDayLock,
        BookingSlotLockService,
        {
          provide: NotificationsService,
          useValue: { cancelPendingForBooking: vi.fn() },
        },
        BookingReadService,
        BookingSetupService,
        { provide: PricingFacade, useValue: createPricingFacadeStub() },
        { provide: BookingHistoryReadService, useValue: {} },
        {
          provide: BookingPaymentService,
          useValue: { plan: vi.fn().mockResolvedValue(null), publish: vi.fn() },
        },
        { provide: BookingPriceRuleStatsService, useValue: {} },
        { provide: BookingStaffingPreviewService, useValue: {} },
        { provide: BookingAbonementReleaseService, useValue: {} },
        { provide: BookingChangeDraftService, useValue: {} },
        { provide: BookingAbonementReadService, useValue: {} },
        { provide: BookingSummaryReadService, useValue: {} },
        { provide: BookingPromotionReportService, useValue: {} },
        { provide: BookingPriceAnalyticsService, useValue: {} },
        {
          provide: PromotionPublicService,
          useValue: {
            listForBookingSetup: async () => ({
              promotions: [],
              hasPromoCodes: false,
            }),
          },
        },
        {
          provide: BookingRepricingService,
          useValue: bookingRepricingStub(),
        },
        {
          provide: BookingPaymentReadService,
          useValue: { summaries: vi.fn(async () => new Map()) },
        },
        {
          provide: BillingFacade,
          useValue: { isOnlineBookingOpen: vi.fn().mockResolvedValue(true) },
        },
        { provide: BookingSelectionService, useValue: {} },
        { provide: BookingSchedulingService, useValue: {} },
        { provide: ProductsService, useValue: products },
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: CalendarFacade, useValue: {} },
        { provide: StaffService, useValue: {} },
        {
          provide: LocationService,
          useValue: {
            getLocale: vi.fn().mockResolvedValue({ timezone: 'UTC' }),
          },
        },
        { provide: ServiceCatalogFacade, useValue: serviceCatalog },
        { provide: OrdersFacade, useValue: orders },
      ],
    }).compile();
    service = module.get(BookingsFacade);
    lifecycle = module.get(BookingLifecycleService);
  });

  it('rolls back the event when the order sync fails', async () => {
    await expect(
      lifecycle.updateStatus(
        await service.findByIdInLocation('biz', 'booking-1'),
        auditActorFromToken(token, 'biz'),
        {
          status: BookingStatus.COMPLETED,
        },
      ),
    ).rejects.toThrow('order write failed');

    expect(publish).toHaveBeenCalled();
    expect(committed.eventWritten).toBe(false);
  });
});

describe('BookingsFacade.search', () => {
  const findMany = vi.fn();
  const count = vi.fn();
  const queryRaw = vi.fn();
  const db = {
    booking: { findMany, count },
    $queryRaw: queryRaw,
    $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
  };

  let service: BookingsFacade;

  beforeEach(async () => {
    vi.clearAllMocks();
    findMany.mockResolvedValue([]);
    count.mockResolvedValue(0);
    const module = await Test.createTestingModule({
      providers: [
        {
          provide: ClientNotificationsFacade,
          useValue: clientNotificationsStub(),
        },
        BookingsFacade,
        BookingMutationService,
        { provide: LoyaltyFacade, useValue: loyaltyStub() },
        BookingClientLinkService,
        { provide: ClientsService, useValue: bookingClients },
        {
          provide: VisitGuards,
          useValue: new VisitGuards(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            bookingClients as never,
            {} as never,
            {} as never,
          ),
        },
        { provide: BookingClientTokenService, useValue: {} },
        BookingRescheduleService,
        {
          provide: BookingCompositionService,
          useValue: customTimeTimingsStub(),
        },
        BookingLifecycleService,
        { provide: GroupSeatsService, useValue: {} },
        { provide: SessionSeatsReader, useValue: {} },
        { provide: PaymentsFacade, useValue: { paidAmount: vi.fn() } },
        BookingWriteLockService,
        BookingEventsService,
        { provide: BookingStatusStepWriter, useValue: { write: vi.fn() } },
        { provide: DomainEventPublisher, useValue: { publish: vi.fn() } },
        StaffDayLock,
        BookingSlotLockService,
        {
          provide: NotificationsService,
          useValue: { cancelPendingForBooking: vi.fn() },
        },
        BookingReadService,
        BookingSetupService,
        { provide: PricingFacade, useValue: createPricingFacadeStub() },
        { provide: BookingHistoryReadService, useValue: {} },
        {
          provide: BookingPaymentService,
          useValue: { plan: vi.fn().mockResolvedValue(null), publish: vi.fn() },
        },
        { provide: BookingPriceRuleStatsService, useValue: {} },
        { provide: BookingStaffingPreviewService, useValue: {} },
        { provide: BookingAbonementReleaseService, useValue: {} },
        { provide: BookingChangeDraftService, useValue: {} },
        { provide: BookingAbonementReadService, useValue: {} },
        { provide: BookingSummaryReadService, useValue: {} },
        { provide: BookingPromotionReportService, useValue: {} },
        { provide: BookingPriceAnalyticsService, useValue: {} },
        {
          provide: PromotionPublicService,
          useValue: {
            listForBookingSetup: async () => ({
              promotions: [],
              hasPromoCodes: false,
            }),
          },
        },
        {
          provide: BookingRepricingService,
          useValue: bookingRepricingStub(),
        },
        {
          provide: BookingPaymentReadService,
          useValue: { summaries: vi.fn(async () => new Map()) },
        },
        {
          provide: BillingFacade,
          useValue: { isOnlineBookingOpen: vi.fn().mockResolvedValue(true) },
        },
        { provide: BookingSelectionService, useValue: {} },
        { provide: BookingSchedulingService, useValue: {} },
        { provide: ProductsService, useValue: products },
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: CalendarFacade, useValue: {} },
        { provide: StaffService, useValue: {} },
        {
          provide: LocationService,
          useValue: {
            getLocale: vi.fn().mockResolvedValue({ timezone: 'UTC' }),
          },
        },
        { provide: ServiceCatalogFacade, useValue: serviceCatalog },
        { provide: OrdersFacade, useValue: {} },
      ],
    }).compile();
    service = module.get(BookingsFacade);
  });

  it('filters by channel, source, detail, campaign and first bookings', async () => {
    await service.search('biz', {
      locationId: 'biz',
      page: 1,
      pageSize: 25,
      channels: [BookingChannel.PUBLIC_PAGE, BookingChannel.WIDGET],
      trafficSources: [TrafficSource.INSTAGRAM],
      trafficSourceNotSet: true,
      trafficSourceDetail: ' VK_Ads ',
      utmCampaign: 'Spring',
      newClientsOnly: true,
    } as BookingSearchRequestDto);

    expect(findMany.mock.calls[0][0].where.AND).toEqual([
      { channel: { in: [BookingChannel.PUBLIC_PAGE, BookingChannel.WIDGET] } },
      {
        OR: [
          { trafficSource: { in: [TrafficSource.INSTAGRAM] } },
          { trafficSource: null },
        ],
      },
      { trafficSourceDetail: { equals: 'VK_Ads', mode: 'insensitive' } },
      {
        trafficTouch: {
          is: { utmCampaign: { equals: 'Spring', mode: 'insensitive' } },
        },
      },
      { acquiredClient: { isNot: null } },
    ]);
    expect(count.mock.calls[0][0].where).toEqual(
      findMany.mock.calls[0][0].where,
    );
  });

  it('filters only bookings without a source', async () => {
    await service.search('biz', {
      locationId: 'biz',
      page: 1,
      pageSize: 25,
      trafficSourceNotSet: true,
    } as BookingSearchRequestDto);

    expect(findMany.mock.calls[0][0].where.AND).toEqual([
      { OR: [{ trafficSource: null }] },
    ]);
  });

  it('filters by creation date and every text field', async () => {
    await service.search('biz', {
      locationId: 'biz',
      page: 1,
      pageSize: 25,
      search: '  стрижка  ',
      staffIds: ['anna', 'boris'],
      catalogItemIds: ['haircut'],
      createdFrom: '2026-09-01T00:00:00.000Z',
      createdTo: '2026-09-30T23:59:59.000Z',
    } as BookingSearchRequestDto);

    expect(findMany.mock.calls[0][0].where).toEqual({
      location: { deletedAt: null, brand: { deletedAt: null } },
      locationId: 'biz',
      deletedAt: null,
      AND: [
        {
          OR: [
            {
              bundleId: null,
              items: {
                some: {
                  staffId: { in: ['anna', 'boris'] },
                  serviceId: { in: ['haircut'] },
                },
              },
            },
            {
              bundleId: { in: ['haircut'] },
              items: { some: { staffId: { in: ['anna', 'boris'] } } },
            },
          ],
        },
      ],
      createdAt: {
        gte: new Date('2026-09-01T00:00:00.000Z'),
        lte: new Date('2026-09-30T23:59:59.000Z'),
      },
      OR: [
        { clientFirstName: { contains: 'стрижка', mode: 'insensitive' } },
        { clientLastName: { contains: 'стрижка', mode: 'insensitive' } },
        { clientPhone: { contains: 'стрижка' } },
        { clientEmail: { contains: 'стрижка', mode: 'insensitive' } },
        { notes: { contains: 'стрижка', mode: 'insensitive' } },
        { internalNotes: { contains: 'стрижка', mode: 'insensitive' } },
        { cancellationReason: { contains: 'стрижка', mode: 'insensitive' } },
        {
          items: {
            some: {
              serviceTitle: { contains: 'стрижка', mode: 'insensitive' },
            },
          },
        },
        {
          items: {
            some: { staffName: { contains: 'стрижка', mode: 'insensitive' } },
          },
        },
      ],
    });
  });

  it('matches a client or staff full name in any word order', async () => {
    await service.search('biz', {
      locationId: 'biz',
      page: 1,
      pageSize: 25,
      search: '  Андреева   Яна  ',
    } as BookingSearchRequestDto);

    const or = findMany.mock.calls[0][0].where.OR;
    expect(or.at(-2)).toEqual({
      AND: [
        {
          OR: [
            { clientFirstName: { contains: 'Андреева', mode: 'insensitive' } },
            { clientLastName: { contains: 'Андреева', mode: 'insensitive' } },
          ],
        },
        {
          OR: [
            { clientFirstName: { contains: 'Яна', mode: 'insensitive' } },
            { clientLastName: { contains: 'Яна', mode: 'insensitive' } },
          ],
        },
      ],
    });
    expect(or.at(-1)).toEqual({
      items: {
        some: {
          AND: [
            { staffName: { contains: 'Андреева', mode: 'insensitive' } },
            { staffName: { contains: 'Яна', mode: 'insensitive' } },
          ],
        },
      },
    });
  });

  it('does not filter by staff or service when the id lists are empty', async () => {
    await service.search('biz', {
      locationId: 'biz',
      page: 1,
      pageSize: 25,
      staffIds: [],
      catalogItemIds: [],
    } as BookingSearchRequestDto);

    expect(findMany.mock.calls[0][0].where).toEqual({
      location: { deletedAt: null, brand: { deletedAt: null } },
      locationId: 'biz',
      deletedAt: null,
    });
  });

  it.each([
    [
      BookingSearchOrderBy.START_AT,
      [{ startAt: OrderDirection.ASC }, { id: OrderDirection.ASC }],
    ],
    [
      BookingSearchOrderBy.CREATED_AT,
      [{ createdAt: OrderDirection.ASC }, { id: OrderDirection.ASC }],
    ],
    [
      BookingSearchOrderBy.STATUS,
      [{ status: OrderDirection.ASC }, { id: OrderDirection.ASC }],
    ],
    [
      BookingSearchOrderBy.CHANNEL,
      [{ channel: OrderDirection.ASC }, { id: OrderDirection.ASC }],
    ],
    [
      BookingSearchOrderBy.TRAFFIC_SOURCE,
      [
        { trafficSource: { sort: OrderDirection.ASC, nulls: 'last' } },
        { id: OrderDirection.ASC },
      ],
    ],
  ])('orders by %s', async (orderBy, expected) => {
    await service.search('biz', {
      locationId: 'biz',
      page: 1,
      pageSize: 25,
      orderBy,
      orderDirection: OrderDirection.ASC,
    } as BookingSearchRequestDto);

    expect(findMany.mock.calls[0][0].orderBy).toEqual(expected);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('orders client name by last name, then first name', async () => {
    await service.search('biz', {
      locationId: 'biz',
      page: 1,
      pageSize: 25,
      orderBy: BookingSearchOrderBy.CLIENT_NAME,
      orderDirection: OrderDirection.DESC,
    } as BookingSearchRequestDto);

    expect(findMany.mock.calls[0][0].orderBy).toEqual([
      { clientLastName: OrderDirection.DESC },
      { clientFirstName: OrderDirection.DESC },
      { id: OrderDirection.DESC },
    ]);
  });

  it('orders price by numeric coalesce of custom and service price', async () => {
    findMany.mockResolvedValue([
      booking({ id: 'low', item: bookingItemPrices('10') }),
      booking({
        id: 'high',
        item: bookingItemPrices('100'),
      }),
    ]);
    count.mockResolvedValue(2);

    const result = await service.search('biz', {
      locationId: 'biz',
      page: 1,
      pageSize: 10,
      search: '10%',
      orderBy: BookingSearchOrderBy.PRICE,
      orderDirection: OrderDirection.ASC,
    } as BookingSearchRequestDto);

    expect(queryRaw).not.toHaveBeenCalled();
    expect(result.items.map((item) => item.id)).toEqual(['low', 'high']);
    expect(result.totalItems).toBe(2);
    expect(findMany.mock.calls[0][0].where.OR).toBeDefined();
  });
});

describe('BookingCalendarReadService.listForCalendar', () => {
  const findMany = vi.fn();
  const db = {
    bookingItem: { findMany },
    booking: { findMany: vi.fn(async () => []) },
  };

  let service: BookingCalendarReadService;
  const clientNotifications = clientNotificationsStub();

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        { provide: ClientNotificationsFacade, useValue: clientNotifications },
        {
          provide: LocationService,
          useValue: {
            getTerms: async () =>
              locationTerms({
                businessType: null,
                personTerm: null,
                resourceTerm: null,
              }),
          },
        },
        BookingCalendarReadService,
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: BookingPriceRuleStatsService, useValue: {} },
        { provide: BookingStaffingPreviewService, useValue: {} },
        { provide: BookingAbonementReleaseService, useValue: {} },
        { provide: BookingChangeDraftService, useValue: {} },
        { provide: BookingAbonementReadService, useValue: {} },
        { provide: BookingSummaryReadService, useValue: {} },
        { provide: BookingPromotionReportService, useValue: {} },
        { provide: BookingPriceAnalyticsService, useValue: {} },
        {
          provide: PromotionPublicService,
          useValue: {
            listForBookingSetup: async () => ({
              promotions: [],
              hasPromoCodes: false,
            }),
          },
        },
        {
          provide: BookingRepricingService,
          useValue: bookingRepricingStub(),
        },
        {
          provide: BookingPaymentReadService,
          useValue: { summaries: vi.fn(async () => new Map()) },
        },
      ],
    }).compile();
    service = module.get(BookingCalendarReadService);
  });

  it('gives each visit its phone and SMS problem, from one SMS summary call', async () => {
    const row = (id: string) => {
      const visit = booking({ id });
      return {
        ...visit.items[0],
        id: `${id}-item`,
        service: { durationMode: 'FIXED' },
        booking: {
          id,
          status: visit.status,
          clientFirstName: 'Anna',
          clientLastName: 'B',
          clientPhone: '+375291112233',
        },
      };
    };
    findMany.mockResolvedValue([row('b1'), row('b2')]);
    clientNotifications.smsSummary.mockResolvedValueOnce(
      new Map([
        ['b1', { problem: false, recent: [] }],
        ['b2', { problem: true, recent: [] }],
      ]),
    );

    const feed = await service.listForCalendar(
      'biz',
      new Date('2026-09-21T00:00:00.000Z'),
      new Date('2026-09-28T00:00:00.000Z'),
    );

    expect(clientNotifications.smsSummary).toHaveBeenCalledExactlyOnceWith([
      'b1',
      'b2',
    ]);
    expect(
      feed.map(({ entityId, clientPhone, smsProblem }) => ({
        entityId,
        clientPhone,
        smsProblem,
      })),
    ).toEqual([
      {
        entityId: 'b1',
        clientPhone: '+375291112233',
        smsProblem: false,
      },
      {
        entityId: 'b2',
        clientPhone: '+375291112233',
        smsProblem: true,
      },
    ]);
  });

  it('returns the visible visits', async () => {
    const rangeStart = new Date('2026-09-21T00:00:00.000Z');
    const rangeEnd = new Date('2026-09-28T00:00:00.000Z');
    findMany.mockResolvedValue(
      [
        booking({
          id: 'visible',
          item: { customPrice: new Prisma.Decimal('10.00') },
        }),
        booking({
          id: 'cancelled',
          status: BookingStatus.CANCELLED,
        }),
        booking({
          id: 'noshow',
          status: BookingStatus.NO_SHOW,
        }),
      ].map((row) => ({
        ...row.items[0],
        service: { durationMode: 'FIXED' },
        booking: {
          id: row.id,
          clientFirstName: row.clientFirstName,
          clientLastName: row.clientLastName,
          status: row.status,
        },
      })),
    );

    const feed = await service.listForCalendar('biz', rangeStart, rangeEnd, [
      'anna',
    ]);

    expect(findMany).toHaveBeenCalledWith({
      where: {
        location: { deletedAt: null, brand: { deletedAt: null } },
        locationId: 'biz',
        startAt: { lt: rangeEnd },
        endAt: { gt: rangeStart },
        staffId: { in: ['anna'] },
        booking: { deletedAt: null, groupSessionId: null },
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        staffId: true,
        staffName: true,
        staffKind: true,
        serviceTitle: true,
        stage: true,
        people: true,
        serviceDuration: true,
        service: { select: { durationMode: true } },
        sortOrder: true,
        chargedPrice: true,
        customPrice: true,
        abonementCounterId: true,
        startAt: true,
        endAt: true,
        booking: {
          select: {
            id: true,
            number: true,
            status: true,
            channel: true,
            version: true,
            notes: true,
            partySize: true,
            clientFirstName: true,
            clientLastName: true,
            clientPhone: true,
            acquiredClient: { select: { id: true } },
          },
        },
      },
    });
    expect(feed.map((item) => item.id)).toEqual(['visible', 'noshow']);
    expect(feed.map((item) => item.status)).toEqual([
      BookingStatus.CONFIRMED,
      BookingStatus.NO_SHOW,
    ]);
    expect(feed[0].price).toBe('10.00');
    expect(feed[0].entityId).toBe('visible');
  });

  it('draws one card per staff stretch and sums its services', async () => {
    const rangeStart = new Date('2026-09-21T00:00:00.000Z');
    const rangeEnd = new Date('2026-09-28T00:00:00.000Z');
    const item = (
      id: string,
      staffId: string,
      serviceTitle: string,
      sortOrder: number,
      startAt: string,
      endAt: string,
      price: string,
    ) => ({
      id,
      staffId,
      staffName: staffId,
      serviceTitle,
      sortOrder,
      chargedPrice: new Prisma.Decimal(price),
      customPrice: null,
      startAt: new Date(startAt),
      endAt: new Date(endAt),
      service: { durationMode: 'FIXED' },
      booking: {
        id: 'booking-1',
        number: 1042,
        status: BookingStatus.CONFIRMED,
        channel: 'WIDGET',
        notes: ' Без запаха ',
        clientFirstName: ' Мария ',
        clientLastName: ' Иванова ',
        clientPhone: null,
        acquiredClient: { id: 'client-1' },
      },
    });
    findMany.mockResolvedValue([
      item(
        'cut',
        'anna',
        'Стрижка',
        0,
        '2026-09-22T07:00:00.000Z',
        '2026-09-22T08:00:00.000Z',
        '50.00',
      ),
      item(
        'color',
        'anna',
        'Окрашивание',
        1,
        '2026-09-22T08:00:00.000Z',
        '2026-09-22T09:00:00.000Z',
        '70.00',
      ),
      item(
        'style',
        'anna',
        'Укладка',
        2,
        '2026-09-22T09:00:00.000Z',
        '2026-09-22T09:30:00.000Z',
        '30.00',
      ),
      item(
        'brows',
        'ira',
        'Брови',
        3,
        '2026-09-22T07:00:00.000Z',
        '2026-09-22T07:30:00.000Z',
        '20.00',
      ),
    ]);

    const feed = await service.listForCalendar('biz', rangeStart, rangeEnd);

    expect(feed).toEqual([
      {
        id: 'booking-1:anna',
        entityId: 'booking-1',
        status: BookingStatus.CONFIRMED,
        paymentStatus: PaymentStatus.NOT_REQUIRED,
        staffId: 'anna',
        staffName: 'anna',
        number: 1042,
        clientName: 'Мария Иванова',
        clientPhone: null,
        isNewClient: true,
        hasClientComment: true,
        isOnline: true,
        smsProblem: false,
        serviceLines: ['Стрижка', 'Окрашивание', 'Укладка'],
        hourlyItemId: null,
        hasAbonement: false,
        price: '150.00',
        startAt: new Date('2026-09-22T07:00:00.000Z'),
        endAt: new Date('2026-09-22T09:30:00.000Z'),
      },
      {
        id: 'booking-1:ira',
        entityId: 'booking-1',
        status: BookingStatus.CONFIRMED,
        paymentStatus: PaymentStatus.NOT_REQUIRED,
        staffId: 'ira',
        staffName: 'ira',
        number: 1042,
        clientName: 'Мария Иванова',
        clientPhone: null,
        isNewClient: true,
        hasClientComment: true,
        isOnline: true,
        smsProblem: false,
        serviceLines: ['Брови'],
        hourlyItemId: null,
        hasAbonement: false,
        price: '20.00',
        startAt: new Date('2026-09-22T07:00:00.000Z'),
        endAt: new Date('2026-09-22T07:30:00.000Z'),
      },
    ]);
  });
});

describe('BookingsFacade catalog selection', () => {
  const serviceCategoryFindMany = vi.fn();
  const serviceFindMany = vi.fn();
  const bundleFindMany = vi.fn();
  const staff = {
    listActiveWithServices: vi.fn(),
    listOnlineWithServices: vi.fn(),
    servicesPerformableBy: vi.fn(),
    findById: vi.fn(),
    resolveStaffingForServices: vi.fn(),
  };
  const db = {
    serviceCategory: { findMany: serviceCategoryFindMany },
    service: { findMany: serviceFindMany },
    serviceBundle: { findMany: bundleFindMany },
    $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
  };

  let service: BookingsFacade;
  let setup: BookingSetupService;

  beforeEach(async () => {
    vi.clearAllMocks();
    serviceCatalog.loadForBooking.mockImplementation(async () => ({
      categories: await serviceCategoryFindMany(),
      services: await serviceFindMany(),
      bundles: await bundleFindMany(),
    }));
    const module = await Test.createTestingModule({
      providers: [
        {
          provide: ClientNotificationsFacade,
          useValue: clientNotificationsStub(),
        },
        BookingsFacade,
        BookingMutationService,
        { provide: LoyaltyFacade, useValue: loyaltyStub() },
        BookingClientLinkService,
        { provide: ClientsService, useValue: bookingClients },
        {
          provide: VisitGuards,
          useValue: new VisitGuards(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            bookingClients as never,
            {} as never,
            {} as never,
          ),
        },
        { provide: BookingClientTokenService, useValue: {} },
        BookingRescheduleService,
        {
          provide: BookingCompositionService,
          useValue: customTimeTimingsStub(),
        },
        BookingLifecycleService,
        { provide: GroupSeatsService, useValue: {} },
        { provide: SessionSeatsReader, useValue: {} },
        { provide: PaymentsFacade, useValue: { paidAmount: vi.fn() } },
        BookingWriteLockService,
        BookingEventsService,
        { provide: BookingStatusStepWriter, useValue: { write: vi.fn() } },
        { provide: DomainEventPublisher, useValue: { publish: vi.fn() } },
        StaffDayLock,
        BookingSlotLockService,
        {
          provide: NotificationsService,
          useValue: { cancelPendingForBooking: vi.fn() },
        },
        BookingReadService,
        BookingSetupService,
        {
          provide: PricingFacade,
          useValue: createPricingFacadeStub(
            pricingSnapshot({
              services: { cut: 1000, color: 2050 },
              bundles: [],
            }),
          ),
        },
        { provide: BookingHistoryReadService, useValue: {} },
        {
          provide: BookingPaymentService,
          useValue: { plan: vi.fn().mockResolvedValue(null), publish: vi.fn() },
        },
        { provide: BookingPriceRuleStatsService, useValue: {} },
        { provide: BookingStaffingPreviewService, useValue: {} },
        { provide: BookingAbonementReleaseService, useValue: {} },
        { provide: BookingChangeDraftService, useValue: {} },
        { provide: BookingAbonementReadService, useValue: {} },
        { provide: BookingSummaryReadService, useValue: {} },
        { provide: BookingPromotionReportService, useValue: {} },
        { provide: BookingPriceAnalyticsService, useValue: {} },
        {
          provide: PromotionPublicService,
          useValue: {
            listForBookingSetup: async () => ({
              promotions: [],
              hasPromoCodes: false,
            }),
          },
        },
        {
          provide: BookingRepricingService,
          useValue: bookingRepricingStub(),
        },
        {
          provide: BookingPaymentReadService,
          useValue: { summaries: vi.fn(async () => new Map()) },
        },
        {
          provide: BillingFacade,
          useValue: { isOnlineBookingOpen: vi.fn().mockResolvedValue(true) },
        },
        { provide: BookingSelectionService, useValue: {} },
        { provide: BookingSchedulingService, useValue: {} },
        { provide: ProductsService, useValue: products },
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: CalendarFacade, useValue: {} },
        { provide: StaffService, useValue: staff },
        {
          provide: LocationService,
          useValue: {
            getBookingSettings: vi
              .fn()
              .mockResolvedValue({ brandId: 'brand-1', features: [] }),
          },
        },
        { provide: ServiceCatalogFacade, useValue: serviceCatalog },
        { provide: OrdersFacade, useValue: {} },
      ],
    }).compile();
    service = module.get(BookingsFacade);
    setup = module.get(BookingSetupService);
  });

  it('places services and bundles in one category list ordered by sort order', async () => {
    serviceCategoryFindMany.mockResolvedValue([
      {
        id: 'cat',
        name: 'Волосы',
        description: null,
        services: [
          {
            id: 'cut',
            categoryId: 'cat',
            title: 'Стрижка',
            description: null,
            price: new Prisma.Decimal('20.00'),
            durationMinutes: 30,
            sortOrder: 2,
            imageFile: null,
          },
        ],
        bundles: [
          {
            id: 'pack',
            categoryId: 'cat',
            title: 'Комплекс',
            description: null,
            sortOrder: 1,
            executionMode: BookingExecutionMode.SEQUENTIAL,
            fixedPrice: new Prisma.Decimal('30.00'),
            imageFile: null,
            items: [
              {
                serviceId: 'cut',
                service: {
                  price: new Prisma.Decimal('20.00'),
                  durationMinutes: 30,
                  bufferMinutes: 0,
                },
              },
            ],
          },
        ],
      },
    ]);
    serviceFindMany.mockResolvedValue([
      {
        id: 'lone',
        categoryId: null,
        title: 'Без',
        description: null,
        price: new Prisma.Decimal('10.00'),
        durationMinutes: 15,
        sortOrder: 0,
        imageFile: null,
      },
    ]);
    bundleFindMany.mockResolvedValue([
      {
        id: 'loose',
        categoryId: null,
        title: 'Пакет',
        description: null,
        sortOrder: 0,
        executionMode: BookingExecutionMode.SEQUENTIAL,
        fixedPrice: null,
        imageFile: null,
        items: [
          {
            serviceId: 'lone',
            service: {
              price: new Prisma.Decimal('10.00'),
              durationMinutes: 15,
              bufferMinutes: 0,
            },
          },
        ],
      },
    ]);
    staff.listOnlineWithServices.mockResolvedValue([]);

    const setup = BookingSetupResponseDto.fromEntity(
      await service.getBookingSetup('biz'),
      locationTerms({
        businessType: null,
        personTerm: null,
        resourceTerm: null,
      }),
    );

    expect(products.listForPublicCatalog).toHaveBeenCalledWith('biz');
    expect(setup.products).toEqual({ categories: [], items: [] });
    expect(setup).not.toHaveProperty('bundles');
    expect(
      setup.categories[0].services.map((item) => [item.id, item.kind]),
    ).toEqual([
      ['pack', ServiceCatalogKind.BUNDLE],
      ['cut', ServiceCatalogKind.SERVICE],
    ]);
    expect(setup.categories[1].id).toBeNull();
    expect(setup.categories[1].services.map((item) => item.id)).toEqual([
      'lone',
      'loose',
    ]);
  });

  it('offers every active service and bundle before a staff member is chosen', async () => {
    serviceFindMany.mockResolvedValue([
      {
        id: 'cut',
        price: new Prisma.Decimal('10'),
        durationMinutes: 30,
        bufferMinutes: 0,
      },
      {
        id: 'color',
        price: new Prisma.Decimal('20'),
        durationMinutes: 60,
        bufferMinutes: 0,
      },
    ]);
    bundleFindMany.mockResolvedValue([{ id: 'pack', items: [] }]);
    staff.listOnlineWithServices.mockResolvedValue([]);

    const resolved = await setup.resolveBookingSelection(
      'biz',
      {} as BookingResolveRequestDto,
    );

    expect(resolved.availableServiceIds).toEqual(['cut', 'color', 'pack']);
  });

  it('offers a bundle to a staff member only when they can perform every service in it', async () => {
    serviceFindMany.mockResolvedValue([
      {
        id: 'cut',
        price: new Prisma.Decimal('10'),
        durationMinutes: 30,
        bufferMinutes: 0,
      },
      {
        id: 'color',
        price: new Prisma.Decimal('20'),
        durationMinutes: 60,
        bufferMinutes: 0,
      },
    ]);
    bundleFindMany.mockResolvedValue([
      { id: 'pack', items: [{ serviceId: 'cut' }] },
      { id: 'wedding', items: [{ serviceId: 'cut' }, { serviceId: 'color' }] },
    ]);
    staff.listOnlineWithServices.mockResolvedValue([
      { id: 'anna', name: 'Anna', staffServices: [{ serviceId: 'cut' }] },
    ]);

    const resolved = await setup.resolveBookingSelection('biz', {
      staffId: 'anna',
    } as BookingResolveRequestDto);

    expect(resolved.availableServiceIds).toEqual(['cut', 'pack']);
    expect(resolved.totalListPrice.toFixed(2)).toBe('0.00');
    expect(resolved.totalDuration).toBe(0);
  });

  it('keeps the visit price when a master is already chosen', async () => {
    serviceFindMany.mockResolvedValue([
      {
        id: 'cut',
        price: new Prisma.Decimal('10'),
        durationMinutes: 30,
        bufferMinutes: 5,
      },
      {
        id: 'color',
        price: new Prisma.Decimal('20.50'),
        durationMinutes: 60,
        bufferMinutes: 0,
      },
    ]);
    bundleFindMany.mockResolvedValue([]);
    staff.listOnlineWithServices.mockResolvedValue([
      {
        id: 'anna',
        name: 'Anna',
        staffServices: [{ serviceId: 'cut' }, { serviceId: 'color' }],
      },
    ]);

    const resolved = await setup.resolveBookingSelection('biz', {
      staffId: 'anna',
      serviceIds: ['cut', 'color'],
    } as BookingResolveRequestDto);

    expect(resolved.totalListPrice.toFixed(2)).toBe('30.50');
    expect(resolved.totalDuration).toBe(95);
    expect(resolved.availableServiceIds).toEqual(['cut', 'color']);
  });
});

describe('BookingsFacade.update details and item prices', () => {
  const findFirst = vi.fn();
  const update = vi.fn();
  const findUniqueOrThrow = vi.fn(async () => booking());
  const db = {
    booking: { findFirst, update },
    $transaction: vi.fn((callback) =>
      callback({
        booking: { findFirst, update, findUniqueOrThrow },
        $queryRaw: async () => [{ version: 1 }],
      }),
    ),
  };
  const token = authorizeTestToken({
    sub: 'user-1',
    role: UserRole.ADMIN,
    brandMemberships: [],
    locationMemberships: [],
  } as TokenPayloadDto);
  const orders = {
    syncForBooking: vi.fn().mockResolvedValue([]),
    repriceBookingDrafts: vi.fn(),
    syncBookingClient: vi.fn(),
  };
  const pricingContext = { assertLimitsHeld: vi.fn(async () => undefined) };
  const repricing = bookingRepricingStub();
  const publisher = { publish: vi.fn() };
  let service: BookingsFacade;

  beforeEach(async () => {
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        {
          provide: ClientNotificationsFacade,
          useValue: clientNotificationsStub(),
        },
        BookingsFacade,
        BookingMutationService,
        { provide: LoyaltyFacade, useValue: loyaltyStub() },
        BookingClientLinkService,
        { provide: ClientsService, useValue: bookingClients },
        {
          provide: VisitGuards,
          useValue: new VisitGuards(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            bookingClients as never,
            {} as never,
            {} as never,
          ),
        },
        { provide: BookingClientTokenService, useValue: {} },
        BookingRescheduleService,
        {
          provide: BookingCompositionService,
          useValue: customTimeTimingsStub(),
        },
        BookingLifecycleService,
        { provide: GroupSeatsService, useValue: {} },
        { provide: SessionSeatsReader, useValue: {} },
        { provide: PaymentsFacade, useValue: { paidAmount: vi.fn() } },
        BookingWriteLockService,
        BookingEventsService,
        { provide: BookingStatusStepWriter, useValue: { write: vi.fn() } },
        { provide: DomainEventPublisher, useValue: publisher },
        StaffDayLock,
        BookingSlotLockService,
        {
          provide: NotificationsService,
          useValue: { cancelPendingForBooking: vi.fn() },
        },
        BookingReadService,
        BookingSetupService,
        { provide: PricingFacade, useValue: createPricingFacadeStub() },
        { provide: BookingHistoryReadService, useValue: {} },
        {
          provide: BookingPaymentService,
          useValue: { plan: vi.fn().mockResolvedValue(null), publish: vi.fn() },
        },
        { provide: BookingPriceRuleStatsService, useValue: {} },
        { provide: BookingStaffingPreviewService, useValue: {} },
        { provide: BookingAbonementReleaseService, useValue: {} },
        { provide: BookingChangeDraftService, useValue: {} },
        { provide: BookingAbonementReadService, useValue: {} },
        { provide: BookingSummaryReadService, useValue: {} },
        { provide: BookingPromotionReportService, useValue: {} },
        { provide: BookingPriceAnalyticsService, useValue: {} },
        {
          provide: PromotionPublicService,
          useValue: {
            listForBookingSetup: async () => ({
              promotions: [],
              hasPromoCodes: false,
            }),
          },
        },
        { provide: BookingRepricingService, useValue: repricing },
        {
          provide: BookingPaymentReadService,
          useValue: { summaries: vi.fn(async () => new Map()) },
        },
        {
          provide: BillingFacade,
          useValue: { isOnlineBookingOpen: vi.fn().mockResolvedValue(true) },
        },
        { provide: BookingSelectionService, useValue: {} },
        { provide: BookingSchedulingService, useValue: {} },
        { provide: ProductsService, useValue: products },
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: CalendarFacade, useValue: {} },
        { provide: StaffService, useValue: {} },
        {
          provide: LocationService,
          useValue: {
            getLocale: vi.fn().mockResolvedValue({ currency: 'BYN' }),
            getBookingSettings: vi
              .fn()
              .mockResolvedValue({ brandId: 'brand', features: [] }),
          },
        },
        { provide: ServiceCatalogFacade, useValue: serviceCatalog },
        {
          provide: OrdersFacade,
          useValue: orders,
        },
      ],
    }).compile();
    service = module.get(BookingsFacade);
  });

  function visit(): BookingWithItems {
    return booking({
      items: [
        {
          staffKind: 'PERSON',
          service: { durationMode: DurationMode.FIXED },
          id: 'item-1',
          bookingId: 'booking-1',
          locationId: 'biz',
          serviceId: 'cut',
          staffId: 'anna',
          sortOrder: 0,
          stage: 0,
          clientShare: true,
          people: 1,
          startAt: new Date('2026-09-24T10:00:00.000Z'),
          endAt: new Date('2026-09-24T11:00:00.000Z'),
          serviceTitle: 'Стрижка',
          serviceDuration: 60,
          ...bookingItemPrices('50.00'),
          customPrice: null,
          staffName: 'Anna',
          discountChoice: null,
          discountChoiceRuleId: null,
          abonementChoice: null,
          abonementAccountId: null,
          abonementCounterId: null,
          abonementVisitPrice: null,
          outsideBundle: false,
        },
        {
          staffKind: 'PERSON',
          service: { durationMode: DurationMode.FIXED },
          id: 'item-2',
          bookingId: 'booking-1',
          locationId: 'biz',
          serviceId: 'color',
          staffId: 'anna',
          sortOrder: 1,
          stage: 1,
          clientShare: true,
          people: 1,
          startAt: new Date('2026-09-24T11:00:00.000Z'),
          endAt: new Date('2026-09-24T12:00:00.000Z'),
          serviceTitle: 'Окрашивание',
          serviceDuration: 60,
          ...bookingItemPrices('80.00'),
          customPrice: new Prisma.Decimal('70.00'),
          staffName: 'Anna',
          discountChoice: null,
          discountChoiceRuleId: null,
          abonementChoice: null,
          abonementAccountId: null,
          abonementCounterId: null,
          abonementVisitPrice: null,
          outsideBundle: false,
        },
      ],
    });
  }

  it.each([true, false])(
    'saves isCustomTime=%s without changing source or status',
    async (isCustomTime) => {
      const current = booking({ isCustomTime: !isCustomTime });
      update.mockResolvedValueOnce({ ...current, isCustomTime });

      const result = await service.update(
        current,
        auditActorFromToken(token, 'biz'),
        { isCustomTime },
      );

      expect(update.mock.calls[0][0].data.isCustomTime).toBe(isCustomTime);
      expect(update.mock.calls[0][0].data.channel).toBeUndefined();
      expect(update.mock.calls[0][0].data.status).toBeUndefined();
      expect(result.isCustomTime).toBe(isCustomTime);
      expect(result.channel).toBe(BookingChannel.MANUAL);
      expect(result.status).toBe(current.status);
    },
  );

  it('preserves the custom time flag when updating other details', async () => {
    const current = booking({ isCustomTime: true });
    update.mockResolvedValueOnce({ ...current, notes: 'Updated' });

    const result = await service.update(
      current,
      auditActorFromToken(token, 'biz'),
      { notes: 'Updated' },
    );

    expect(update.mock.calls[0][0].data.isCustomTime).toBeUndefined();
    expect(result.isCustomTime).toBe(true);
  });

  it.each([BookingChannel.PUBLIC_PAGE, BookingChannel.WIDGET])(
    'rejects custom time for %s without writing',
    async (channel) => {
      await expect(
        service.update(
          booking({ channel }),
          auditActorFromToken(token, 'biz'),
          {
            isCustomTime: true,
          },
        ),
      ).rejects.toMatchObject({ errorCode: 'BOOKING_CUSTOM_TIME_MANUAL_ONLY' });
      expect(db.$transaction).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    },
  );

  it('writes a custom price onto each listed item and leaves the rest', async () => {
    const current = visit();
    findFirst.mockResolvedValue(current);
    update.mockResolvedValue(current);

    await service.update(
      await service.findByIdInLocation('biz', 'booking-1'),
      auditActorFromToken(token, 'biz'),
      {
        items: [{ id: 'item-2', customPrice: '60.00' }],
      },
    );

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          items: {
            update: [
              { where: { id: 'item-2' }, data: { customPrice: '60.00' } },
            ],
          },
        }),
      }),
    );
  });

  it('an unchanged price of an item without a custom price is not a custom price', async () => {
    const current = visit();
    findFirst.mockResolvedValue(current);
    update.mockResolvedValue(current);

    await service.update(
      await service.findByIdInLocation('biz', 'booking-1'),
      auditActorFromToken(token, 'biz'),
      {
        items: [
          { id: 'item-1', customPrice: '50.00' },
          { id: 'item-2', customPrice: '70.00' },
        ],
      },
    );

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          items: {
            update: [
              { where: { id: 'item-1' }, data: { customPrice: null } },
              { where: { id: 'item-2' }, data: { customPrice: '70.00' } },
            ],
          },
        }),
      }),
    );
  });

  it('checks the limits of a re-picked promotion without counting the booking itself', async () => {
    const current = visit();
    const visitStartAt = new Date('2026-09-24T10:00:00.000Z');
    findFirst.mockResolvedValue(current);
    update.mockResolvedValue(current);
    vi.mocked(repricing.plan).mockResolvedValueOnce({
      itemIds: ['item-1'],
      itemUpdates: [],
      promoCode: 'AUTUMN',
      ruleIds: ['autumn'],
      clientId: current.clientId,
      visitStartAt,
      pricing: createPricingFacadeStub(undefined, pricingContext as never).open(
        current.locationId,
        PricingMode.STORE,
        {
          kind: QuoteSubjectKind.VISIT,
          channel: PromotionChannel.ADMIN,
          visitStartAt,
          clientId: current.clientId,
          bookingId: 'booking-1',
        },
      ),
      abonementHold: null,
    });

    await service.update(
      await service.findByIdInLocation('biz', 'booking-1'),
      auditActorFromToken(token, 'biz'),
      { promoCode: 'AUTUMN' },
    );

    expect(pricingContext.assertLimitsHeld).toHaveBeenCalledWith(
      current.locationId,
      ['autumn'],
      current.clientId,
      visitStartAt,
      'booking-1',
    );
  });

  it('does not touch item prices when the request omits them', async () => {
    findFirst.mockResolvedValue(visit());
    update.mockResolvedValue(visit());

    await service.update(
      await service.findByIdInLocation('biz', 'booking-1'),
      auditActorFromToken(token, 'biz'),
      { notes: 'окно' },
    );

    expect(update.mock.calls[0][0].data.items).toBeUndefined();
  });

  it('rejects a price for an item that is not on this booking', async () => {
    findFirst.mockResolvedValue(visit());

    const error = await service
      .update(
        await service.findByIdInLocation('biz', 'booking-1'),
        auditActorFromToken(token, 'biz'),
        {
          items: [{ id: 'missing', customPrice: '10.00' }],
        },
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('BOOKING_ITEM_NOT_FOUND');
    expect(update).not.toHaveBeenCalled();
  });

  describe('client', () => {
    const profile = {
      id: 'client-2',
      firstName: 'Мария',
      lastName: 'Иванова',
      phone: '+375291112233',
      email: 'maria@example.com',
    };

    it('links a picked brand client and takes the contacts from the profile', async () => {
      const current = booking({ clientId: null, clientFirstName: 'Гость' });
      bookingClients.findForBooking.mockResolvedValueOnce(profile);
      update.mockResolvedValueOnce({ ...current, clientId: 'client-2' });

      await service.update(current, auditActorFromToken(token, 'biz'), {
        clientId: 'client-2',
        firstName: 'Игнор',
        phone: '+375290000000',
      });

      expect(bookingClients.findForBooking).toHaveBeenCalledWith(
        'brand',
        'client-2',
      );
      expect(update.mock.calls[0][0].data).toMatchObject({
        client: { connect: { id: 'client-2' } },
        clientFirstName: 'Мария',
        clientLastName: 'Иванова',
        clientPhone: '+375291112233',
        clientEmail: 'maria@example.com',
      });
      expect(orders.syncBookingClient).toHaveBeenCalledWith(
        expect.objectContaining({ clientId: 'client-2' }),
      );
    });

    it('rejects an unknown or foreign client without writing', async () => {
      bookingClients.findForBooking.mockResolvedValueOnce(null);

      await expect(
        service.update(booking(), auditActorFromToken(token, 'biz'), {
          clientId: 'client-2',
        }),
      ).rejects.toMatchObject({ errorCode: 'BOOKING_CLIENT_NOT_FOUND' });
      expect(update).not.toHaveBeenCalled();
    });

    it.each([
      { clientId: 'client-2', anonymous: true },
      { clientId: 'client-2', linkClientByPhone: true },
      { anonymous: true, linkClientByPhone: true },
    ])('rejects conflicting client modes %j', async (dto) => {
      await expect(
        service.update(booking(), auditActorFromToken(token, 'biz'), dto),
      ).rejects.toMatchObject({ errorCode: 'BOOKING_CLIENT_CONFLICT' });
      expect(update).not.toHaveBeenCalled();
    });

    it('unlinks the client and clears the contact snapshot when anonymous', async () => {
      const current = booking({ clientEmail: 'a@example.com' });
      update.mockResolvedValueOnce({ ...current, clientId: null });

      await service.update(current, auditActorFromToken(token, 'biz'), {
        anonymous: true,
      });

      expect(update.mock.calls[0][0].data).toMatchObject({
        client: { disconnect: true },
        clientFirstName: '',
        clientLastName: '',
        clientPhone: null,
        clientEmail: null,
      });
      expect(bookingClients.findForBooking).not.toHaveBeenCalled();
      expect(orders.syncBookingClient).toHaveBeenCalled();
    });

    it('finds or creates a client by phone and links it', async () => {
      bookingClients.resolveForBooking.mockResolvedValueOnce(profile);
      update.mockResolvedValueOnce(booking({ clientId: 'client-2' }));

      await service.update(booking(), auditActorFromToken(token, 'biz'), {
        linkClientByPhone: true,
        firstName: ' Мария ',
        lastName: 'Петрова',
        phone: '+375291112233',
      });

      expect(bookingClients.resolveForBooking).toHaveBeenCalledWith(
        'brand',
        '+375291112233',
        'Мария',
        'Петрова',
        undefined,
      );
      expect(update.mock.calls[0][0].data).toMatchObject({
        client: { connect: { id: 'client-2' } },
        clientLastName: 'Иванова',
      });
    });

    it('requires a first name and phone to link by phone', async () => {
      await expect(
        service.update(booking(), auditActorFromToken(token, 'biz'), {
          linkClientByPhone: true,
          firstName: 'Мария',
        }),
      ).rejects.toMatchObject({
        errorCode: 'BOOKING_CLIENT_CONTACTS_REQUIRED',
      });
      expect(bookingClients.resolveForBooking).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    });

    it('keeps the linked client when only contact fields change', async () => {
      const current = booking();
      update.mockResolvedValueOnce({ ...current, clientFirstName: 'Новое' });

      await service.update(current, auditActorFromToken(token, 'biz'), {
        firstName: 'Новое',
      });

      expect(update.mock.calls[0][0].data.client).toBeUndefined();
      expect(update.mock.calls[0][0].data.clientFirstName).toBe('Новое');
      expect(orders.syncBookingClient).not.toHaveBeenCalled();
    });

    it('moves the booking to another client: booking.updated names the client, bookings write no acquisition', async () => {
      const current = booking({ clientId: 'client-1' });
      bookingClients.findForBooking.mockResolvedValueOnce(profile);
      update.mockResolvedValueOnce({ ...current, clientId: 'client-2' });

      await service.update(current, auditActorFromToken(token, 'biz'), {
        clientId: 'client-2',
      });

      // The clients.acquisition subscriber syncs both clients from the event.
      expect(publisher.publish).toHaveBeenCalledWith(
        BookingUpdated,
        expect.objectContaining({
          data: expect.objectContaining({
            bookingId: 'booking-1',
            changed: expect.arrayContaining([BookingChange.CLIENT]),
          }),
        }),
      );
      expect(bookingClients).not.toHaveProperty('syncAcquisition');
    });
  });

  describe('traffic source', () => {
    it('sets the source of a manual booking; booking.updated names the source', async () => {
      const current = booking({
        channel: BookingChannel.MANUAL,
        trafficSource: TrafficSource.PHONE_CALL,
        trafficSourceDetail: 'старый номер',
      });
      update.mockResolvedValueOnce({
        ...current,
        trafficSource: TrafficSource.REFERRAL,
        trafficSourceDetail: null,
      });

      await service.update(current, auditActorFromToken(token, 'biz'), {
        trafficSource: TrafficSource.REFERRAL,
      });

      expect(update.mock.calls[0][0].data).toMatchObject({
        trafficSource: TrafficSource.REFERRAL,
        trafficSourceDetail: null,
      });
      expect(publisher.publish).toHaveBeenCalledWith(
        BookingUpdated,
        expect.objectContaining({
          data: expect.objectContaining({
            changed: expect.arrayContaining([BookingChange.SOURCE]),
          }),
        }),
      );
    });

    it('clears the source of a manual booking', async () => {
      const current = booking({
        channel: BookingChannel.MANUAL,
        trafficSource: TrafficSource.OTHER,
        trafficSourceDetail: 'x',
      });
      update.mockResolvedValueOnce({
        ...current,
        trafficSource: null,
        trafficSourceDetail: null,
      });

      await service.update(current, auditActorFromToken(token, 'biz'), {
        trafficSource: null,
      });

      expect(update.mock.calls[0][0].data).toMatchObject({
        trafficSource: null,
        trafficSourceDetail: null,
      });
    });

    it('leaves the source alone when the request does not touch it', async () => {
      const current = booking({ trafficSource: TrafficSource.VK });
      update.mockResolvedValueOnce(current);

      await service.update(current, auditActorFromToken(token, 'biz'), {
        notes: 'x',
      });

      expect(update.mock.calls[0][0].data).not.toHaveProperty('trafficSource');
    });

    it.each([BookingChannel.PUBLIC_PAGE, BookingChannel.WIDGET])(
      'keeps the recorded source of a %s booking read-only',
      async (channel) => {
        await expect(
          service.update(
            booking({ channel, trafficSource: TrafficSource.DIRECT }),
            auditActorFromToken(token, 'biz'),
            { trafficSourceDetail: 'x' },
          ),
        ).rejects.toMatchObject({
          errorCode: 'BOOKING_TRAFFIC_SOURCE_READ_ONLY',
          status: 400,
        });
        expect(update).not.toHaveBeenCalled();
      },
    );

    it('rejects a detail without a source', async () => {
      await expect(
        service.update(
          booking({ channel: BookingChannel.MANUAL }),
          auditActorFromToken(token, 'biz'),
          { trafficSourceDetail: 'x' },
        ),
      ).rejects.toMatchObject({
        errorCode: 'TRAFFIC_SOURCE_DETAIL_WITHOUT_SOURCE',
      });
      expect(update).not.toHaveBeenCalled();
    });
  });
});

describe('BookingsFacade.update manual interval', () => {
  const findFirst = vi.fn();
  const bookingUpdate = vi.fn();
  const bookingItemUpdate = vi.fn();
  const db = {
    booking: {
      findFirst,
      update: bookingUpdate,
      findUniqueOrThrow: vi.fn(async () => booking()),
    },
    bookingItem: { update: bookingItemUpdate },
    $executeRaw: vi.fn(),
    $queryRaw: async () => [{ version: 1 }],
    $transaction: vi.fn((callback) => callback(db)),
  };
  const calendar = { findUnavailableSlot: vi.fn() };
  const token = authorizeTestToken({
    sub: 'user-1',
    role: UserRole.ADMIN,
    brandMemberships: [],
    locationMemberships: [],
  } as TokenPayloadDto);
  const orders = {
    syncForBooking: vi.fn().mockResolvedValue([]),
    repriceBookingDrafts: vi.fn(),
    syncBookingClient: vi.fn(),
  };
  let service: BookingsFacade;

  beforeEach(async () => {
    vi.clearAllMocks();
    calendar.findUnavailableSlot.mockResolvedValue(null);
    const module = await Test.createTestingModule({
      providers: [
        {
          provide: ClientNotificationsFacade,
          useValue: clientNotificationsStub(),
        },
        BookingsFacade,
        BookingMutationService,
        { provide: LoyaltyFacade, useValue: loyaltyStub() },
        BookingClientLinkService,
        { provide: ClientsService, useValue: bookingClients },
        {
          provide: VisitGuards,
          useValue: new VisitGuards(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            bookingClients as never,
            {} as never,
            {} as never,
          ),
        },
        { provide: BookingClientTokenService, useValue: {} },
        BookingRescheduleService,
        {
          provide: BookingCompositionService,
          useValue: customTimeTimingsStub(),
        },
        BookingLifecycleService,
        { provide: GroupSeatsService, useValue: {} },
        { provide: SessionSeatsReader, useValue: {} },
        { provide: PaymentsFacade, useValue: { paidAmount: vi.fn() } },
        BookingWriteLockService,
        BookingEventsService,
        { provide: BookingStatusStepWriter, useValue: { write: vi.fn() } },
        { provide: DomainEventPublisher, useValue: { publish: vi.fn() } },
        StaffDayLock,
        BookingSlotLockService,
        {
          provide: NotificationsService,
          useValue: { cancelPendingForBooking: vi.fn() },
        },
        BookingReadService,
        BookingSetupService,
        { provide: PricingFacade, useValue: createPricingFacadeStub() },
        { provide: BookingHistoryReadService, useValue: {} },
        {
          provide: BookingPaymentService,
          useValue: { plan: vi.fn().mockResolvedValue(null), publish: vi.fn() },
        },
        { provide: BookingPriceRuleStatsService, useValue: {} },
        { provide: BookingStaffingPreviewService, useValue: {} },
        { provide: BookingAbonementReleaseService, useValue: {} },
        { provide: BookingChangeDraftService, useValue: {} },
        { provide: BookingAbonementReadService, useValue: {} },
        { provide: BookingSummaryReadService, useValue: {} },
        { provide: BookingPromotionReportService, useValue: {} },
        { provide: BookingPriceAnalyticsService, useValue: {} },
        {
          provide: PromotionPublicService,
          useValue: {
            listForBookingSetup: async () => ({
              promotions: [],
              hasPromoCodes: false,
            }),
          },
        },
        {
          provide: BookingRepricingService,
          useValue: bookingRepricingStub(),
        },
        {
          provide: BookingPaymentReadService,
          useValue: { summaries: vi.fn(async () => new Map()) },
        },
        {
          provide: BillingFacade,
          useValue: { isOnlineBookingOpen: vi.fn().mockResolvedValue(true) },
        },
        { provide: BookingSelectionService, useValue: {} },
        { provide: BookingSchedulingService, useValue: {} },
        { provide: ProductsService, useValue: products },
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: CalendarFacade, useValue: calendar },
        { provide: StaffService, useValue: {} },
        {
          provide: LocationService,
          useValue: {
            findById: vi.fn().mockResolvedValue({ timezone: 'UTC' }),
            getBookingSettings: vi
              .fn()
              .mockResolvedValue({ brandId: 'brand', features: [] }),
          },
        },
        { provide: ServiceCatalogFacade, useValue: serviceCatalog },
        {
          provide: OrdersFacade,
          useValue: orders,
        },
      ],
    }).compile();
    service = module.get(BookingsFacade);
  });

  function twoItemVisit(overrides: Partial<BookingWithItems> = {}) {
    return booking({
      channel: BookingChannel.MANUAL,
      startAt: new Date('2026-09-24T10:00:00.000Z'),
      endAt: new Date('2026-09-24T12:00:00.000Z'),
      items: [
        {
          staffKind: 'PERSON',
          service: { durationMode: DurationMode.FIXED },
          id: 'item-1',
          bookingId: 'booking-1',
          locationId: 'biz',
          serviceId: 'cut',
          staffId: 'anna',
          sortOrder: 0,
          stage: 0,
          clientShare: true,
          people: 1,
          startAt: new Date('2026-09-24T10:00:00.000Z'),
          endAt: new Date('2026-09-24T11:00:00.000Z'),
          serviceTitle: 'Cut',
          serviceDuration: 60,
          ...bookingItemPrices('50.00'),
          customPrice: null,
          staffName: 'Anna',
          discountChoice: null,
          discountChoiceRuleId: null,
          abonementChoice: null,
          abonementAccountId: null,
          abonementCounterId: null,
          abonementVisitPrice: null,
          outsideBundle: false,
        },
        {
          staffKind: 'PERSON',
          service: { durationMode: DurationMode.FIXED },
          id: 'item-2',
          bookingId: 'booking-1',
          locationId: 'biz',
          serviceId: 'color',
          staffId: 'anna',
          sortOrder: 1,
          stage: 1,
          clientShare: true,
          people: 1,
          startAt: new Date('2026-09-24T11:00:00.000Z'),
          endAt: new Date('2026-09-24T12:00:00.000Z'),
          serviceTitle: 'Color',
          serviceDuration: 60,
          ...bookingItemPrices('80.00'),
          customPrice: null,
          staffName: 'Anna',
          discountChoice: null,
          discountChoiceRuleId: null,
          abonementChoice: null,
          abonementAccountId: null,
          abonementCounterId: null,
          abonementVisitPrice: null,
          outsideBundle: false,
        },
      ],
      ...overrides,
    });
  }

  it('updates start and end as a manual interval without checking slot availability', async () => {
    const current = twoItemVisit();
    const updated = twoItemVisit({
      startAt: new Date('2026-09-24T10:15:00.000Z'),
      endAt: new Date('2026-09-24T12:45:00.000Z'),
      items: [
        {
          ...current.items[0],
          startAt: new Date('2026-09-24T10:15:00.000Z'),
          endAt: new Date('2026-09-24T11:30:00.000Z'),
        },
        {
          ...current.items[1],
          startAt: new Date('2026-09-24T11:30:00.000Z'),
          endAt: new Date('2026-09-24T12:45:00.000Z'),
        },
      ],
    });
    findFirst.mockResolvedValue(current);
    bookingUpdate.mockResolvedValue(updated);

    await service.update(
      await service.findByIdInLocation('biz', 'booking-1'),
      auditActorFromToken(token, 'biz'),
      {
        startAt: '2026-09-24T10:15:00',
        endAt: '2026-09-24T12:45:00',
      },
    );

    expect(calendar.findUnavailableSlot).not.toHaveBeenCalled();
    expect(bookingItemUpdate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { id: 'item-1' },
        data: expect.objectContaining({
          startAt: new Date('2026-09-24T10:15:00.000Z'),
          endAt: new Date('2026-09-24T11:30:00.000Z'),
        }),
      }),
    );
    expect(bookingItemUpdate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { id: 'item-2' },
        data: expect.objectContaining({
          startAt: new Date('2026-09-24T11:30:00.000Z'),
          endAt: new Date('2026-09-24T12:45:00.000Z'),
        }),
      }),
    );
    expect(bookingUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          startAt: new Date('2026-09-24T10:15:00.000Z'),
          endAt: new Date('2026-09-24T12:45:00.000Z'),
        }),
      }),
    );
  });

  it('moves the order to the new client in the reschedule transaction', async () => {
    const current = twoItemVisit();
    const updated = twoItemVisit({ clientId: null });
    findFirst.mockResolvedValue(current);
    bookingUpdate.mockResolvedValue(updated);

    await service.update(current, auditActorFromToken(token, 'biz'), {
      startAt: '2026-09-24T10:15:00',
      endAt: '2026-09-24T12:45:00',
      anonymous: true,
    });

    expect(bookingUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ client: { disconnect: true } }),
      }),
    );
    expect(orders.syncBookingClient).toHaveBeenCalledWith(updated);
  });

  it('rejects manual intervals whose end is not after start', async () => {
    findFirst.mockResolvedValue(twoItemVisit());

    const error = await service
      .update(
        await service.findByIdInLocation('biz', 'booking-1'),
        auditActorFromToken(token, 'biz'),
        {
          startAt: '2026-09-24T10:00:00',
          endAt: '2026-09-24T10:00:00',
        },
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('BOOKING_INVALID_INTERVAL');
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('allows saving the same past off-grid custom interval again', async () => {
    const current = twoItemVisit({
      isCustomTime: true,
      startAt: new Date('2026-09-20T10:07:00.000Z'),
      endAt: new Date('2026-09-20T10:53:00.000Z'),
      items: [
        {
          ...twoItemVisit().items[0],
          startAt: new Date('2026-09-20T10:07:00.000Z'),
          endAt: new Date('2026-09-20T10:30:00.000Z'),
        },
        {
          ...twoItemVisit().items[1],
          startAt: new Date('2026-09-20T10:30:00.000Z'),
          endAt: new Date('2026-09-20T10:53:00.000Z'),
        },
      ],
    });
    findFirst.mockResolvedValue(current);
    bookingUpdate.mockResolvedValue(current);

    await expect(
      service.update(
        await service.findByIdInLocation('biz', 'booking-1'),
        auditActorFromToken(token, 'biz'),
        {
          startAt: '2026-09-20T10:07:00',
          endAt: '2026-09-20T10:53:00',
        },
      ),
    ).resolves.toBe(current);

    expect(calendar.findUnavailableSlot).not.toHaveBeenCalled();
    expect(bookingUpdate).toHaveBeenCalled();
    expect(bookingUpdate.mock.calls[0][0].data.isCustomTime).toBeUndefined();
  });

  it.each([true, false])(
    'saves isCustomTime=%s together with a changed interval',
    async (isCustomTime) => {
      const current = twoItemVisit({ isCustomTime: !isCustomTime });
      bookingUpdate.mockResolvedValueOnce({ ...current, isCustomTime });

      const result = await service.update(
        current,
        auditActorFromToken(token, 'biz'),
        {
          isCustomTime,
          startAt: '2026-09-24T10:15:00',
          endAt: '2026-09-24T12:45:00',
        },
      );

      expect(bookingUpdate.mock.calls[0][0].data.isCustomTime).toBe(
        isCustomTime,
      );
      expect(result.isCustomTime).toBe(isCustomTime);
    },
  );
});

describe('BookingsFacade.addProduct', () => {
  const bookingRow = booking();
  const db = {
    booking: {
      findFirst: vi.fn(),
    },
    $transaction: vi.fn((callback) => callback(db)),
  };
  const token = authorizeTestToken({
    sub: 'user-1',
    role: UserRole.ADMIN,
    brandMemberships: [],
    locationMemberships: [],
  } as TokenPayloadDto);
  const orders = {
    addDraftProductToBookingOrder: vi.fn().mockResolvedValue({
      id: 'order-1',
      items: [],
    }),
    addDraftProductsToBookingOrder: vi.fn().mockResolvedValue({
      order: { id: 'order-1', items: [] },
      brandId: 'brand-1',
      auditPayload: {},
    }),
    publishDraftProductsAdded: vi.fn(),
  };
  let mutation: BookingMutationService;

  beforeEach(async () => {
    vi.clearAllMocks();
    db.booking.findFirst.mockResolvedValue(bookingRow);
    const module = await Test.createTestingModule({
      providers: [
        {
          provide: ClientNotificationsFacade,
          useValue: clientNotificationsStub(),
        },
        BookingsFacade,
        BookingMutationService,
        { provide: LoyaltyFacade, useValue: loyaltyStub() },
        BookingClientLinkService,
        { provide: ClientsService, useValue: bookingClients },
        {
          provide: VisitGuards,
          useValue: new VisitGuards(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            bookingClients as never,
            {} as never,
            {} as never,
          ),
        },
        { provide: BookingClientTokenService, useValue: {} },
        BookingRescheduleService,
        {
          provide: BookingCompositionService,
          useValue: customTimeTimingsStub(),
        },
        BookingLifecycleService,
        { provide: GroupSeatsService, useValue: {} },
        { provide: SessionSeatsReader, useValue: {} },
        { provide: PaymentsFacade, useValue: { paidAmount: vi.fn() } },
        BookingWriteLockService,
        BookingEventsService,
        { provide: BookingStatusStepWriter, useValue: { write: vi.fn() } },
        { provide: DomainEventPublisher, useValue: { publish: vi.fn() } },
        StaffDayLock,
        BookingSlotLockService,
        {
          provide: NotificationsService,
          useValue: { cancelPendingForBooking: vi.fn() },
        },
        BookingReadService,
        BookingSetupService,
        { provide: PricingFacade, useValue: createPricingFacadeStub() },
        { provide: BookingHistoryReadService, useValue: {} },
        {
          provide: BookingPaymentService,
          useValue: { plan: vi.fn().mockResolvedValue(null), publish: vi.fn() },
        },
        { provide: BookingPriceRuleStatsService, useValue: {} },
        { provide: BookingStaffingPreviewService, useValue: {} },
        { provide: BookingAbonementReleaseService, useValue: {} },
        { provide: BookingChangeDraftService, useValue: {} },
        { provide: BookingAbonementReadService, useValue: {} },
        { provide: BookingSummaryReadService, useValue: {} },
        { provide: BookingPromotionReportService, useValue: {} },
        { provide: BookingPriceAnalyticsService, useValue: {} },
        {
          provide: PromotionPublicService,
          useValue: {
            listForBookingSetup: async () => ({
              promotions: [],
              hasPromoCodes: false,
            }),
          },
        },
        {
          provide: BookingRepricingService,
          useValue: bookingRepricingStub(),
        },
        {
          provide: BookingPaymentReadService,
          useValue: { summaries: vi.fn(async () => new Map()) },
        },
        {
          provide: BillingFacade,
          useValue: { isOnlineBookingOpen: vi.fn().mockResolvedValue(true) },
        },
        { provide: BookingSelectionService, useValue: {} },
        { provide: BookingSchedulingService, useValue: {} },
        { provide: ProductsService, useValue: products },
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: CalendarFacade, useValue: {} },
        { provide: StaffService, useValue: {} },
        {
          provide: LocationService,
          useValue: {
            getLocale: vi.fn().mockResolvedValue({ timezone: 'UTC' }),
          },
        },
        { provide: ServiceCatalogFacade, useValue: serviceCatalog },
        { provide: OrdersFacade, useValue: orders },
      ],
    }).compile();
    mutation = module.get(BookingMutationService);
  });

  it('adds a draft product to the booking order without changing booking status', async () => {
    const dto = { productId: 'product-1', quantity: '1.000' };

    await mutation.addProducts(
      'biz',
      'booking-1',
      auditActorFromToken(token, 'biz'),
      { items: [dto], expectedVersion: 0 },
      true,
    );

    expect(orders.addDraftProductsToBookingOrder).toHaveBeenCalledWith(
      bookingRow,
      [dto],
      expect.objectContaining({ name: expect.any(String) }),
      true,
    );
  });
});

describe('BookingsFacade.cancel draft product cleanup', () => {
  const token = authorizeTestToken({
    sub: 'user-1',
    role: UserRole.ADMIN,
    brandMemberships: [],
    locationMemberships: [],
  } as TokenPayloadDto);
  const sourceBooking = booking({ status: BookingStatus.CONFIRMED });
  const cancelledBooking = booking({ status: BookingStatus.CANCELLED });
  const removedDraftProductItems = [
    { orderItemId: 'draft-product-1', productId: 'product-1' },
  ];
  const db = {
    booking: {
      findFirst: vi.fn(),
      update: vi.fn(),
      findUniqueOrThrow: vi.fn(async () => booking()),
    },
    location: {
      findUnique: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    $queryRaw: async () => [{ version: 1 }],
    $transaction: vi.fn((callback) => callback(db)),
  };
  const orders = {
    syncForBooking: vi.fn().mockResolvedValue(removedDraftProductItems),
  };
  const publisher = { publish: vi.fn() };
  let service: BookingsFacade;

  beforeEach(async () => {
    vi.clearAllMocks();
    db.booking.findFirst.mockResolvedValue(sourceBooking);
    db.booking.update.mockResolvedValue(cancelledBooking);
    db.location.findUnique.mockResolvedValue({
      brandId: 'brand-1',
      features: [],
    });
    orders.syncForBooking.mockResolvedValue(removedDraftProductItems);
    const module = await Test.createTestingModule({
      providers: [
        {
          provide: ClientNotificationsFacade,
          useValue: clientNotificationsStub(),
        },
        BookingsFacade,
        BookingMutationService,
        { provide: LoyaltyFacade, useValue: loyaltyStub() },
        BookingClientLinkService,
        { provide: ClientsService, useValue: bookingClients },
        {
          provide: VisitGuards,
          useValue: new VisitGuards(
            {} as never,
            {} as never,
            {} as never,
            {} as never,
            bookingClients as never,
            {} as never,
            {} as never,
          ),
        },
        { provide: BookingClientTokenService, useValue: {} },
        BookingRescheduleService,
        {
          provide: BookingCompositionService,
          useValue: customTimeTimingsStub(),
        },
        BookingLifecycleService,
        { provide: GroupSeatsService, useValue: {} },
        { provide: SessionSeatsReader, useValue: {} },
        { provide: PaymentsFacade, useValue: { paidAmount: vi.fn() } },
        BookingWriteLockService,
        BookingEventsService,
        { provide: BookingStatusStepWriter, useValue: { write: vi.fn() } },
        { provide: DomainEventPublisher, useValue: publisher },
        StaffDayLock,
        BookingSlotLockService,
        {
          provide: NotificationsService,
          useValue: { cancelPendingForBooking: vi.fn() },
        },
        BookingReadService,
        BookingSetupService,
        { provide: PricingFacade, useValue: createPricingFacadeStub() },
        { provide: BookingHistoryReadService, useValue: {} },
        {
          provide: BookingPaymentService,
          useValue: { plan: vi.fn().mockResolvedValue(null), publish: vi.fn() },
        },
        { provide: BookingPriceRuleStatsService, useValue: {} },
        { provide: BookingStaffingPreviewService, useValue: {} },
        { provide: BookingAbonementReleaseService, useValue: {} },
        { provide: BookingChangeDraftService, useValue: {} },
        { provide: BookingAbonementReadService, useValue: {} },
        { provide: BookingSummaryReadService, useValue: {} },
        { provide: BookingPromotionReportService, useValue: {} },
        { provide: BookingPriceAnalyticsService, useValue: {} },
        {
          provide: PromotionPublicService,
          useValue: {
            listForBookingSetup: async () => ({
              promotions: [],
              hasPromoCodes: false,
            }),
          },
        },
        {
          provide: BookingRepricingService,
          useValue: bookingRepricingStub(),
        },
        {
          provide: BookingPaymentReadService,
          useValue: { summaries: vi.fn(async () => new Map()) },
        },
        {
          provide: BillingFacade,
          useValue: { isOnlineBookingOpen: vi.fn().mockResolvedValue(true) },
        },
        { provide: BookingSelectionService, useValue: {} },
        { provide: BookingSchedulingService, useValue: {} },
        { provide: ProductsService, useValue: products },
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: CalendarFacade, useValue: {} },
        { provide: StaffService, useValue: {} },
        {
          provide: LocationService,
          useValue: {
            getLocale: vi.fn().mockResolvedValue({ timezone: 'UTC' }),
          },
        },
        { provide: ServiceCatalogFacade, useValue: serviceCatalog },
        { provide: OrdersFacade, useValue: orders },
      ],
    }).compile();
    service = module.get(BookingsFacade);
  });

  it('removes draft product items when cancelling a non-completed booking', async () => {
    await service.cancel(
      await service.findByIdInLocation('biz', 'booking-1'),
      auditActorFromToken(token, 'biz'),
      CancelledBy.STAFF,
      {
        reason: 'client cancelled',
      },
    );

    expect(orders.syncForBooking).toHaveBeenCalledWith(
      cancelledBooking,
      expect.anything(),
    );
    expect(publisher.publish).toHaveBeenCalledWith(
      BookingCancelled,
      expect.objectContaining({
        audit: expect.objectContaining({
          eventType: 'BOOKING_CANCELLED',
          payload: expect.objectContaining({ removedDraftProductItems }),
        }),
      }),
    );
  });
});

// These domain tests isolate row locking; BookingWriteLockService tests cover stale booking detection.
beforeEach(() => {
  vi.spyOn(
    BookingWriteLockService.prototype,
    'lockUnchangedBooking',
  ).mockResolvedValue(undefined);
});

function createMutationService(
  db: ConstructorParameters<typeof BookingMutationService>[0],
  calendar: ConstructorParameters<typeof BookingSlotLockService>[0],
  staff: ConstructorParameters<typeof BookingRescheduleService>[1],
  location: ConstructorParameters<typeof BookingRescheduleService>[2],
  orders: ConstructorParameters<typeof BookingMutationService>[1],
  publisher: ConstructorParameters<typeof BookingEventsService>[0],
  read: ConstructorParameters<typeof BookingMutationService>[2],
): { mutation: BookingMutationService; lifecycle: BookingLifecycleService } {
  const write = new BookingWriteLockService(testDb(db));
  const events = new BookingEventsService(publisher, location, testDb(db));
  const slots = new BookingSlotLockService(calendar);
  const repricing = bookingRepricingStub();
  const clientLink = new BookingClientLinkService(
    bookingClients as never,
    location,
  );
  const reschedule = new BookingRescheduleService(
    testDb(db),
    staff,
    location,
    orders,
    write,
    new StaffDayLock(),
    slots,
    repricing,
    events,
    { write: vi.fn() } as never,
    customTimeTimingsStub(),
    calendar as never,
  );
  const lifecycle = new BookingLifecycleService(
    testDb(db),
    location,
    orders,
    write,
    events,
    reschedule,
    { paidAmount: vi.fn() } as never,
    { write: vi.fn() } as never,
    {} as never,
  );
  const mutation = new BookingMutationService(
    testDb(db),
    orders,
    read,
    write,
    events,
    reschedule,
    clientLink,
    { plan: vi.fn().mockResolvedValue(null), publish: vi.fn() } as never,
    repricing,
    loyaltyStub(),
    new VisitGuards(
      {} as never,
      new StaffDayLock(),
      {} as never,
      {} as never,
      bookingClients as never,
      {} as never,
      {} as never,
    ),
    {} as never,
    {} as never,
  );
  return { mutation, lifecycle };
}
