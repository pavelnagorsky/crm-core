import { SessionGuard } from '../../auth/guards/session.guard.js';
import { AccessService } from '../../access/services/access.service.js';
import { BookingPromotionReportService } from '../services/read/booking-promotion-report.service.js';
import { BookingPriceAnalyticsService } from '../services/read/booking-price-analytics.service.js';
import { PricingContextService } from '../../pricing/services/pricing-context.service.js';
import { PromotionPublicService } from '../../pricing/services/promotion-public.service.js';
import { BookingSelectionService } from '../services/booking-selection.service.js';
import { BookingRescheduleService } from '../services/write/booking-reschedule.service.js';
import { BookingSchedulingService } from '../services/booking-scheduling.service.js';
import { INestApplication, NotFoundException } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { LocationFeature, Prisma } from '@prisma/client';
import request from 'supertest';
import { BonusProgramFacade } from '../../loyalty-bonuses/program/bonus-program.facade.js';
import { PublicBookingChannelsController } from '../../booking-channels/controllers/public-booking-channels.controller.js';
import { BookingPagesService } from '../../booking-channels/services/booking-pages.service.js';
import { BookingWidgetsService } from '../../booking-channels/services/booking-widgets.service.js';
import { BookingPageLinksService } from '../../booking-channels/services/booking-page-links.service.js';
import { LocationOpennessService } from '../../booking-channels/services/location-openness.service.js';
import { PublicChannelResponseService } from '../../booking-channels/services/public-channel-response.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { ProductsService } from '../../products/services/products.service.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { BookingCommands } from '../booking-commands.js';
import { BookingSetupController } from './booking-setup.controller.js';
import { LocationTermsDto } from '../../location/terms/dto/location-terms.dto.js';
import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import { BookingsFacade } from '../bookings.facade.js';
import { BookingsExportService } from '../export/services/bookings-export.service.js';
import { BookingAccessService } from '../services/booking-access.service.js';
import { BookingReviewRequestReadService } from '../services/read/booking-review-request-read.service.js';
import { BookingClientTokenService } from '../services/booking-client-token.service.js';
import { BookingSummaryReadService } from '../services/read/booking-summary-read.service.js';
import { BookingReadService } from '../services/read/booking-read.service.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { createBillingFacadeStub } from '../../billing/testing/billing-facade.stub.js';
import { BookingSetupService } from '../services/setup/booking-setup.service.js';
import { PricingFacade } from '../../pricing/pricing.facade.js';
import { createPricingFacadeStub } from '../../pricing/testing/pricing-facade.stub.js';
import { BookingHistoryReadService } from '../services/read/booking-history-read.service.js';
import { BookingPaymentReadService } from '../services/read/booking-payment-read.service.js';
import { BookingPriceRuleStatsService } from '../services/read/booking-price-rule-stats.service.js';
import { SessionSeatsReader } from '../services/read/session-seats.service.js';
import { BookingStaffingPreviewService } from '../services/booking-staffing-preview.service.js';
import { BookingPaymentService } from '../services/write/booking-payment.service.js';
import { BookingLifecycleService } from '../services/write/booking-lifecycle.service.js';
import { BookingBulkActionsService } from '../services/write/booking-bulk-actions.service.js';
import { BookingMutationService } from '../services/write/booking-mutation.service.js';
import { BookingsController } from './bookings.controller.js';
import { BookingAbonementReleaseService } from '../services/write/booking-abonement-release.service.js';
import { BookingAbonementReadService } from '../services/read/booking-abonement-read.service.js';
import { BookingChangeDraftService } from '../services/write/booking-change-draft.service.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';

describe('Public booking setup products (HTTP)', () => {
  let app: INestApplication;
  const locationId = '11111111-1111-4111-8111-111111111111';
  const widgetId = '22222222-2222-4222-8222-222222222222';
  const paths = [
    '/public/locations/' + locationId + '/booking-setup',
    '/public/booking-pages/studio',
    '/public/booking-widgets/' + widgetId,
  ];
  const products = { listForPublicCatalog: vi.fn() };
  const catalog = {
    loadForBooking: vi
      .fn()
      .mockResolvedValue({ categories: [], services: [], bundles: [] }),
  };
  const reviews = { getStaffSummaries: vi.fn() };
  const settings = vi.fn();
  const staff = { listOnlineWithServices: vi.fn().mockResolvedValue([]) };
  const channel = {
    id: widgetId,
    locationId,
    palette: 'SAGE',
    headline: 'Book',
    caption: '',
    showStaff: true,
    showResources: false,
    showBranding: false,
    html: '',
    coverFile: null,
    scope: 'LOCATION',
    location: { id: locationId, bookingSlug: 'centr' },
    locations: [],
  };
  const product = {
    productId: 'product-1',
    retailPrice: new Prisma.Decimal('12.30'),
    trackInventory: true,
    product: {
      name: 'Shampoo',
      description: 'Daily care',
      categoryId: 'category-1',
      category: {
        id: 'category-1',
        name: 'Care',
        description: null,
        sortOrder: 0,
      },
      imageFile: null,
      unit: 'PIECE',
      sku: 'internal-sku',
    },
  };
  const expectedProducts = {
    categories: [{ id: 'category-1', name: 'Care', description: null }],
    items: [
      {
        productId: 'product-1',
        name: 'Shampoo',
        description: 'Daily care',
        categoryId: 'category-1',
        image: null,
        unit: 'PIECE',
        retailPrice: '12.30',
      },
    ],
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [PassportModule.register({})],
      controllers: [
        BookingsController,
        BookingSetupController,
        PublicBookingChannelsController,
      ],
      providers: [
        BookingsFacade,
        { provide: ClientNotificationsFacade, useValue: {} },
        BookingSetupService,
        { provide: PricingFacade, useValue: createPricingFacadeStub() },
        { provide: BookingHistoryReadService, useValue: {} },
        {
          provide: BookingPaymentService,
          useValue: { plan: vi.fn().mockResolvedValue(null), publish: vi.fn() },
        },
        { provide: BookingPriceRuleStatsService, useValue: {} },
        { provide: SessionSeatsReader, useValue: {} },
        { provide: BookingStaffingPreviewService, useValue: {} },
        { provide: BookingAbonementReleaseService, useValue: {} },
        { provide: BookingChangeDraftService, useValue: {} },
        { provide: BookingAbonementReadService, useValue: {} },
        { provide: BookingPromotionReportService, useValue: {} },
        { provide: BookingPriceAnalyticsService, useValue: {} },
        { provide: PricingContextService, useValue: {} },
        {
          provide: PromotionPublicService,
          useValue: {
            listForBookingSetup: vi.fn(async () => ({
              promotions: [],
              hasPromoCodes: false,
            })),
          },
        },
        // Public pricing takes an optional cabinet token.
        { provide: SessionGuard, useValue: { canActivate: () => true } },
        // Guards are built from their class: SessionGuard needs AccessService.
        { provide: AccessService, useValue: {} },
        {
          provide: BookingPaymentReadService,
          useValue: { summaries: vi.fn(async () => new Map()) },
        },
        { provide: BillingFacade, useValue: createBillingFacadeStub() },
        { provide: BookingSelectionService, useValue: {} },
        { provide: BookingRescheduleService, useValue: {} },
        { provide: BookingSchedulingService, useValue: {} },
        { provide: ProductsService, useValue: products },
        { provide: ServiceCatalogFacade, useValue: catalog },
        { provide: StaffService, useValue: staff },
        { provide: BookingReadService, useValue: {} },
        { provide: BookingMutationService, useValue: {} },
        { provide: BookingLifecycleService, useValue: {} },
        { provide: BookingBulkActionsService, useValue: {} },
        { provide: BookingSummaryReadService, useValue: {} },
        { provide: BookingCommands, useValue: {} },
        { provide: BookingClientTokenService, useValue: {} },
        { provide: BookingsExportService, useValue: {} },
        { provide: BookingAccessService, useValue: {} },
        { provide: BookingReviewRequestReadService, useValue: {} },
        {
          provide: BookingPagesService,
          useValue: {
            getPublishedBySlug: vi.fn().mockResolvedValue(channel),
            findPublishedNetworkOf: vi.fn().mockResolvedValue(null),
          },
        },
        {
          provide: BookingWidgetsService,
          useValue: {
            getPublished: vi.fn().mockResolvedValue(channel),
            recordInitialization: vi.fn(),
          },
        },
        PublicChannelResponseService,
        {
          provide: LocationOpennessService,
          useValue: { openLocationIds: vi.fn().mockResolvedValue(new Set()) },
        },
        {
          provide: BookingPageLinksService,
          useValue: { ownPagePaths: vi.fn().mockResolvedValue(new Map()) },
        },
        { provide: ReviewsFacade, useValue: reviews },
        {
          provide: BonusProgramFacade,
          useValue: { isEnabled: vi.fn().mockResolvedValue(false) },
        },
        {
          provide: LocationService,
          useValue: {
            findPublicProfile: vi.fn().mockResolvedValue({
              id: locationId,
              reviewsEnabled: false,
              brand: { name: 'Brand', logoFile: null },
              hours: { week: [], overrides: [] },
            }),
            getBookingSettings: settings,
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    products.listForPublicCatalog.mockResolvedValue([product]);
    settings.mockResolvedValue({
      id: locationId,
      reviewsEnabled: false,
      anyStaffEnabled: true,
      features: [LocationFeature.PEOPLE],
    });
  });

  afterAll(async () => app?.close());

  it.each(paths)(
    'includes only public product fields without authentication: %s',
    async (path) => {
      const { body } = await request(app.getHttpServer()).get(path).expect(200);
      expect(body.isSuccess).toBe(true);
      const setup = body.responseValue.setup ?? body.responseValue;
      expect(setup).toEqual({
        categories: [],
        staff: [],
        products: expectedProducts,
        isOnlineBookingAvailable: true,
        anyStaffEnabled: true,
        hasGroupSessions: false,
        onlyGroupServices: false,
        promotions: [],
        hasPromoCodes: false,
        terms: LocationTermsDto.from(
          locationTerms({
            businessType: null,
            personTerm: null,
            resourceTerm: null,
          }),
        ),
      });
      expect(products.listForPublicCatalog).toHaveBeenCalledWith(locationId);
      expect(catalog.loadForBooking).toHaveBeenCalledWith(locationId);
      expect(staff.listOnlineWithServices).toHaveBeenCalledWith(locationId);
    },
  );

  it.each(paths)('keeps an empty catalog in the response: %s', async (path) => {
    products.listForPublicCatalog.mockResolvedValueOnce([]);
    const { body } = await request(app.getHttpServer()).get(path).expect(200);
    const setup = body.responseValue.setup ?? body.responseValue;
    expect(setup.products).toEqual({ categories: [], items: [] });
  });

  it.each(paths)(
    'propagates an unavailable location as 404: %s',
    async (path) => {
      products.listForPublicCatalog.mockRejectedValueOnce(
        new NotFoundException(),
      );
      await request(app.getHttpServer()).get(path).expect(404);
    },
  );

  it('adds staff review summaries to the public setup when reviews are enabled', async () => {
    settings.mockResolvedValue({
      id: locationId,
      reviewsEnabled: true,
      anyStaffEnabled: true,
      features: [LocationFeature.PEOPLE],
    });
    staff.listOnlineWithServices.mockResolvedValueOnce([
      {
        id: 'staff-1',
        name: 'Мария',
        roleTitle: null,
        description: null,
        avatarFile: null,
        staffServices: [],
      },
    ]);
    reviews.getStaffSummaries.mockResolvedValueOnce(
      new Map([['staff-1', { count: 4, average: 4.5 }]]),
    );
    const { body } = await request(app.getHttpServer())
      .get(paths[0])
      .expect(200);
    expect(body.responseValue.staff[0].reviewSummary).toEqual({
      count: 4,
      average: 4.5,
    });
    expect(reviews.getStaffSummaries).toHaveBeenCalledWith(locationId, [
      'staff-1',
    ]);
  });
});
