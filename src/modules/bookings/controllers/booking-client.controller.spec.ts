import { SessionGuard } from '../../auth/guards/session.guard.js';
import { AccessService } from '../../access/services/access.service.js';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { PublicBookingCreateController } from '../../booking-channels/controllers/public-booking-create.controller.js';
import { BookingChannelAttributionService } from '../../booking-channels/services/booking-channel-attribution.service.js';
import { BookingTrafficService } from '../../booking-traffic/services/booking-traffic.service.js';
import { BookingCommands } from '../booking-commands.js';
import { BookingsFacade } from '../bookings.facade.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { BookingsExportService } from '../export/services/bookings-export.service.js';
import { BookingAccessService } from '../services/booking-access.service.js';
import { BookingReviewRequestReadService } from '../services/read/booking-review-request-read.service.js';
import { BookingClientTokenService } from '../services/booking-client-token.service.js';
import { BookingClientService } from '../services/booking-client.service.js';
import { JwtBookingClientStrategy } from '../strategies/jwt-booking-client.strategy.js';
import { booking } from '../testing/factories/booking.factory.js';
import { BookingsController } from './bookings.controller.js';
import { ClientBotPageCodes } from '../../client-bot/services/client-bot-page-codes.service.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { BookingHistoryReadService } from '../services/read/booking-history-read.service.js';
import { BookingPaymentReadService } from '../services/read/booking-payment-read.service.js';
import { BookingSummaryReadService } from '../services/read/booking-summary-read.service.js';
import { BookingReadService } from '../services/read/booking-read.service.js';
import { BookingLifecycleService } from '../services/write/booking-lifecycle.service.js';
import { BookingBulkActionsService } from '../services/write/booking-bulk-actions.service.js';
import { PublicClientBookingController } from '../../booking-channels/controllers/public-client-booking.controller.js';
import { BookingPageLinksService } from '../../booking-channels/services/booking-page-links.service.js';
import { ClientBookingChannelService } from '../../booking-channels/services/client-booking-channel.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { GroupWaitlistFacade } from '../../group-sessions/group-waitlist.facade.js';
import { MailingAvailabilityFacade } from '../../mailings/availability/mailing-availability.facade.js';
import { ClientBookingViewService } from '../../booking-channels/services/client-booking-view.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { BookingLinkController } from './booking-link.controller.js';
import { BookingLinkTokenService } from '../services/booking-link-token.service.js';
import { ResponseInterceptor } from '../../../shared/interceptors/response.interceptor.js';

const KEY = '7f1d6a1e-3c1b-4d6c-9a52-1f3c0a7b2e10';

describe('Client booking API (HTTP)', () => {
  let app: INestApplication;
  const id = '11111111-1111-4111-8111-111111111111';
  const locationId = '22222222-2222-4222-8222-222222222222';
  const jwt = new JwtService();
  const config = new ConfigService({
    jwt: { bookingClientTokenSecret: 'booking-secret' },
    frontend: { domain: 'https://example.test' },
  });
  const tokens = new BookingClientTokenService(jwt, config);
  const bookings = {
    findById: vi.fn(),
    findByIdInLocation: vi.fn(),
  };
  const notifications = {
    shortLink: vi.fn().mockResolvedValue('https://klendo.by/v/Ab3dE7k'),
    bookingSmsOutlook: vi.fn(),
  };
  const settings = { getBookingSettings: vi.fn() };
  const reviews = { getBookingReviewState: vi.fn() };
  const channel = {
    bookingPagePath: 'lokon',
    theme: { background: '#FFFFFF' },
    showStaff: true,
    showResources: false,
  };
  const channels = { resolve: vi.fn() };
  const client = {
    availableSlots: vi.fn(),
    rescheduleByClient: vi.fn(),
    cancelByClient: vi.fn(),
    submitReview: vi.fn(),
  };
  const create = { createPublic: vi.fn() };
  const pageCodes = { redeem: vi.fn() };
  const shortLinks = { resolveToken: vi.fn(), calendarFile: vi.fn() };
  const attribution = { resolve: vi.fn() };
  const current = () =>
    booking({
      id,
      locationId,
      startAt: new Date('2026-10-28T10:00:00Z'),
      endAt: new Date('2026-10-28T11:00:00Z'),
      internalNotes: 'private',
    });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [PassportModule.register({})],
      controllers: [
        BookingsController,
        PublicClientBookingController,
        BookingLinkController,
        PublicBookingCreateController,
      ],
      providers: [
        // Public pricing takes an optional cabinet token.
        { provide: SessionGuard, useValue: { canActivate: () => true } },
        // Guards are built from their class: SessionGuard needs AccessService.
        { provide: AccessService, useValue: {} },
        { provide: BookingsFacade, useValue: bookings },
        { provide: BookingCommands, useValue: create },
        { provide: ClientBotPageCodes, useValue: pageCodes },
        { provide: BookingClientTokenService, useValue: tokens },
        { provide: BookingClientService, useValue: client },
        { provide: BookingLinkTokenService, useValue: shortLinks },
        { provide: BookingsExportService, useValue: {} },
        { provide: LocationService, useValue: settings },
        { provide: ReviewsFacade, useValue: reviews },
        { provide: LoyaltyFacade, useValue: {} },
        { provide: ClientBookingChannelService, useValue: channels },
        {
          provide: BookingPageLinksService,
          useValue: { brandPageSlug: vi.fn().mockResolvedValue(null) },
        },
        ClientBookingViewService,
        {
          provide: ClientsService,
          useValue: { mailingsState: vi.fn().mockResolvedValue(null) },
        },
        { provide: MailingAvailabilityFacade, useValue: {} },
        { provide: GroupWaitlistFacade, useValue: {} },
        { provide: BookingAccessService, useValue: {} },
        { provide: BookingReviewRequestReadService, useValue: {} },
        { provide: ClientNotificationsFacade, useValue: notifications },
        ...[
          BookingReadService,
          BookingHistoryReadService,
          BookingPaymentReadService,
          BookingLifecycleService,
          BookingBulkActionsService,
          BookingSummaryReadService,
        ].map((provide) => ({ provide, useValue: {} })),
        {
          provide: BookingChannelAttributionService,
          useValue: attribution,
        },
        {
          provide: BookingTrafficService,
          useValue: new BookingTrafficService(testDb(), config),
        },
        {
          provide: JwtBookingClientStrategy,
          useValue: new JwtBookingClientStrategy(config, bookings as never),
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    app.useGlobalInterceptors(new ResponseInterceptor());
    await app.init();
  });
  afterAll(async () => app?.close());
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-26T09:00:00Z'));
    bookings.findById.mockResolvedValue(current());
    bookings.findByIdInLocation.mockResolvedValue(current());
    client.cancelByClient.mockResolvedValue(current());
    client.rescheduleByClient.mockResolvedValue(current());
    client.availableSlots.mockResolvedValue([]);
    settings.getBookingSettings.mockResolvedValue({
      clientChangesEnabled: true,
      clientChangeNoticeMinutes: 120,
      bookingVisibility: 'PUBLIC',
      reviewsEnabled: true,
      googleReviewUrl: 'https://g.page/r/x',
      yandexReviewUrl: null,
    });
    reviews.getBookingReviewState.mockResolvedValue({
      canReview: false,
      review: null,
    });
    channels.resolve.mockResolvedValue(channel);
    notifications.bookingSmsOutlook.mockResolvedValue({
      nextReminderAt: new Date('2026-10-27T15:00:00Z'),
      confirmationSms: false,
      bookedSmsWithLink: false,
    });
    create.createPublic.mockResolvedValue(current());
    attribution.resolve.mockResolvedValue({
      channel: 'WIDGET',
      bookingPageId: null,
      bookingWidgetId: id,
    });
  });
  afterEach(() => vi.useRealTimers());

  it('gives the booking to the chat the page was opened from, inside the creation', async () => {
    const send = (extra: object) =>
      request(app.getHttpServer())
        .post(`/public/locations/${locationId}/bookings`)
        .send({
          serviceId: id,
          startAt: '2026-10-28T13:00:00',
          expectedTotal: '50.00',
          firstName: 'Anna',
          phone: '+375291112233',
          idempotencyKey: KEY,
          ...extra,
        })
        .expect(201);
    await send({ botChatCode: 'aB3dE5fG7hJ9' });
    const { onInserted } = create.createPublic.mock.lastCall![4];
    const made = { id, brandId: 'brand' };
    await onInserted(made);
    expect(pageCodes.redeem).toHaveBeenCalledWith('aB3dE5fG7hJ9', made);

    await send({});
    expect(create.createPublic.mock.lastCall![4].onInserted).toBeUndefined();
  });

  it('returns a usable management link on creation even without email', async () => {
    const { body, headers } = await request(app.getHttpServer())
      .post(`/public/locations/${locationId}/bookings`)
      .send({
        serviceId: id,
        startAt: '2026-10-28T13:00:00',
        expectedTotal: '50.00',
        firstName: 'Anna',
        phone: '+375291112233',
        idempotencyKey: KEY,
      })
      .expect(201);
    expect(body.responseValue.id).toBe(id);
    expect(body.responseValue.booking).toEqual(
      expect.objectContaining({
        id,
        locationId,
        status: BookingStatus.CONFIRMED,
        totalChargedPrice: '50.00',
        items: expect.arrayContaining([
          expect.objectContaining({ staffName: 'Anna' }),
        ]),
      }),
    );
    expect(body.responseValue.booking.internalNotes).toBeUndefined();
    expect(body.responseValue.booking.items[0].calendarEventId).toBeUndefined();
    expect(body.responseValue.booking.idempotencyKey).toBeUndefined();
    expect(body.responseValue.booking.creationRequestHash).toBeUndefined();
    expect(body.responseValue.manageUrl).toBe(
      tokens.managementUrl(body.responseValue.token),
    );
    expect(headers['cache-control']).toBe('no-store');
    await request(app.getHttpServer())
      .get('/public/bookings/me')
      .auth(body.responseValue.token, { type: 'bearer' })
      .expect(200);
  });

  it('returns PENDING on creation and preserves the optional idempotency key through validation', async () => {
    create.createPublic.mockResolvedValue({
      ...current(),
      status: BookingStatus.PENDING,
    });
    const key = '33333333-3333-4333-8333-333333333333';
    const { body } = await request(app.getHttpServer())
      .post(`/public/locations/${locationId}/bookings`)
      .send({
        serviceId: id,
        startAt: '2026-10-28T13:00:00',
        expectedTotal: '50.00',
        firstName: 'Anna',
        phone: '+375291112233',
        idempotencyKey: key,
      })
      .expect(201);
    expect(body.responseValue.booking.status).toBe(BookingStatus.PENDING);
    expect(body.responseValue.booking.canCancel).toBe(true);
    expect(create.createPublic).toHaveBeenCalledWith(
      locationId,
      expect.objectContaining({ idempotencyKey: key }),
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
  });

  it('classifies the raw touch of an online booking and passes the channel ids on', async () => {
    const { body } = await request(app.getHttpServer())
      .post(`/public/locations/${locationId}/bookings`)
      .send({
        serviceId: id,
        startAt: '2026-10-28T13:00:00',
        expectedTotal: '50.00',
        firstName: 'Anna',
        phone: '+375291112233',
        idempotencyKey: KEY,
        bookingWidgetId: id,
        traffic: {
          utmSource: 'vk_ads',
          utmMedium: 'cpc',
          utmCampaign: 'Осень',
          referrerHost: 'https://away.vk.com/away.php',
          touchedAt: '2026-10-25T09:00:00.000Z',
        },
      })
      .expect(201);

    expect(attribution.resolve).toHaveBeenCalledWith(locationId, undefined, id);
    expect(create.createPublic).toHaveBeenCalledWith(
      locationId,
      expect.objectContaining({ bookingWidgetId: id }),
      { channel: 'WIDGET', bookingPageId: null, bookingWidgetId: id },
      {
        source: 'PAID_ADS',
        detail: 'vk_ads',
        touch: {
          utmSource: 'vk_ads',
          utmMedium: 'cpc',
          utmCampaign: 'Осень',
          utmContent: null,
          utmTerm: null,
          referrerHost: 'away.vk.com',
          clickIdType: null,
          clickId: null,
          touchedAt: new Date('2026-10-25T09:00:00.000Z'),
        },
      },
      expect.anything(),
    );
    expect(body.responseValue.booking).not.toHaveProperty('trafficSource');
    expect(body.responseValue.booking).not.toHaveProperty('channel');
  });

  it.each([
    ['missing', undefined],
    ['a string', 'utm_source=ig'],
    ['junk', { utmSource: ['ig'], touchedAt: 'yesterday', gclid: 5 }],
    ['our own site', { referrerHost: 'https://example.test/b/salon' }],
  ])('books a direct visit when the touch is %s', async (_name, traffic) => {
    await request(app.getHttpServer())
      .post(`/public/locations/${locationId}/bookings`)
      .send({
        serviceId: id,
        startAt: '2026-10-28T13:00:00',
        expectedTotal: '50.00',
        firstName: 'Anna',
        phone: '+375291112233',
        idempotencyKey: KEY,
        traffic,
      })
      .expect(201);

    expect(create.createPublic.mock.calls[0][3]).toEqual({
      source: 'DIRECT',
      detail: null,
      touch: null,
    });
  });

  it('rejects an invalid idempotency key before creation', async () => {
    await request(app.getHttpServer())
      .post(`/public/locations/${locationId}/bookings`)
      .send({
        serviceId: id,
        startAt: '2026-10-28T13:00:00',
        expectedTotal: '50.00',
        firstName: 'Anna',
        phone: '+375291112233',
        idempotencyKey: 'not-a-uuid',
      })
      .expect(400);
    expect(create.createPublic).not.toHaveBeenCalled();
  });

  it('returns only client-facing fields and available actions', async () => {
    const { body, headers } = await request(app.getHttpServer())
      .get('/public/bookings/me')
      .auth(tokens.generateClientToken(id), { type: 'bearer' })
      .expect(200);
    expect(body.responseValue).toMatchObject({
      id,
      canCancel: true,
      canReschedule: true,
      accessExpiresAt: '2026-10-31T11:00:00.000Z',
    });
    expect(body.responseValue).not.toHaveProperty('internalNotes');
    expect(body.responseValue).not.toHaveProperty('clientId');
    expect(body.responseValue.items[0]).not.toHaveProperty('calendarEventId');
    expect(headers['cache-control']).toBe('no-store');
    expect(bookings.findById).toHaveBeenCalledExactlyOnceWith(id);
  });

  it('gives the guest screen its deadline, channel and SMS promises', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/public/bookings/me')
      .auth(tokens.generateClientToken(id), { type: 'bearer' })
      .expect(200);
    expect(body.responseValue).toMatchObject({
      changesUntil: '2026-10-28T08:00:00.000Z',
      cancelledBy: null,
      ...channel,
      nextSmsReminderAt: '2026-10-27T15:00:00.000Z',
      confirmationSms: false,
    });
    expect(channels.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ id }),
      'PUBLIC',
    );
  });

  it('closes guest changes at the location deadline, keeping the deadline to show', async () => {
    vi.setSystemTime(new Date('2026-10-28T08:00:00Z'));
    const { body } = await request(app.getHttpServer())
      .get('/public/bookings/me')
      .auth(tokens.generateClientToken(id), { type: 'bearer' })
      .expect(200);
    expect(body.responseValue).toMatchObject({
      canCancel: false,
      canReschedule: false,
      changesUntil: '2026-10-28T08:00:00.000Z',
    });
  });

  it('answers a cancellation with the cancelled booking for the screen', async () => {
    client.cancelByClient.mockResolvedValue({
      ...current(),
      status: BookingStatus.CANCELLED,
      cancelledBy: 'CLIENT',
    });
    const { body } = await request(app.getHttpServer())
      .post('/public/bookings/me/cancel')
      .auth(tokens.generateClientToken(id), { type: 'bearer' })
      .send({ reason: 'Changed plans' })
      .expect(200);
    expect(body.responseValue).toMatchObject({
      id,
      status: BookingStatus.CANCELLED,
      cancelledBy: 'CLIENT',
      canCancel: false,
      changesUntil: null,
    });
  });

  it.each([
    ['without email or SMS link', null, false, false],
    ['with an email', 'anna@example.com', false, true],
    ['with the booking SMS carrying the link', null, true, true],
  ])(
    'tells on creation whether the guest gets the link %s',
    async (_case, clientEmail, bookedSmsWithLink, sent) => {
      create.createPublic.mockResolvedValue({ ...current(), clientEmail });
      notifications.bookingSmsOutlook.mockResolvedValue({
        nextReminderAt: null,
        confirmationSms: false,
        bookedSmsWithLink,
      });
      const { body } = await request(app.getHttpServer())
        .post(`/public/locations/${locationId}/bookings`)
        .send({
          serviceId: id,
          startAt: '2026-10-28T13:00:00',
          expectedTotal: '50.00',
          firstName: 'Anna',
          phone: '+375291112233',
          idempotencyKey: KEY,
        })
        .expect(201);
      expect(body.responseValue).toMatchObject({
        shortUrl: 'https://klendo.by/v/Ab3dE7k',
        manageLinkSent: sent,
      });
    },
  );

  it('exposes review state, the 14-day window of completed visits and map links', async () => {
    const completed = {
      ...current(),
      status: BookingStatus.COMPLETED,
      endAt: new Date('2026-10-20T11:00:00Z'),
    };
    bookings.findById.mockResolvedValue(completed);
    reviews.getBookingReviewState.mockResolvedValue({
      canReview: true,
      review: {
        rating: 5,
        text: 'Супер',
        reviewedAt: new Date('2026-10-25T10:00:00Z'),
        status: 'PUBLISHED',
        replyText: null,
        repliedAt: null,
        staff: [],
      },
    });
    const { body } = await request(app.getHttpServer())
      .get('/public/bookings/me')
      .auth(tokens.generateClientToken(id), { type: 'bearer' })
      .expect(200);
    expect(body.responseValue).toMatchObject({
      canReview: true,
      canReviewUntil: '2026-11-03T11:00:00.000Z',
      accessExpiresAt: '2026-11-03T11:00:00.000Z',
      review: { rating: 5, text: 'Супер', reply: null },
      reviewLinks: { google: 'https://g.page/r/x', yandex: null },
    });
    expect(body.responseValue.review).not.toHaveProperty('staff');
  });

  it('reports no review state before the visit is completed', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/public/bookings/me')
      .auth(tokens.generateClientToken(id), { type: 'bearer' })
      .expect(200);
    expect(body.responseValue).toMatchObject({
      canReview: false,
      canReviewUntil: null,
      review: null,
      reviewLinks: null,
    });
  });

  it('saves a review for the token booking only and sanitizes the text', async () => {
    client.submitReview.mockResolvedValue({
      rating: 4,
      text: 'Отлично',
      reviewedAt: new Date('2026-10-25T10:00:00Z'),
      status: 'PUBLISHED',
      replyText: 'Спасибо!',
      repliedAt: new Date('2026-10-26T08:00:00Z'),
      staff: [],
    });
    const { body, headers } = await request(app.getHttpServer())
      .put('/public/bookings/me/review')
      .auth(tokens.generateClientToken(id), { type: 'bearer' })
      .send({
        rating: 4,
        text: ' <b>Отлично</b><script>x</script> ',
        bookingId: 'other',
        status: 'HIDDEN',
      })
      .expect(200);
    expect(client.submitReview).toHaveBeenCalledWith(
      expect.objectContaining({ id }),
      { rating: 4, text: 'Отлично' },
    );
    expect(body.responseValue).toEqual({
      rating: 4,
      text: 'Отлично',
      reviewedAt: '2026-10-25T10:00:00.000Z',
      reply: { text: 'Спасибо!', repliedAt: '2026-10-26T08:00:00.000Z' },
    });
    expect(headers['cache-control']).toBe('no-store');
  });

  it.each([
    {},
    { rating: 5 },
    { text: 'ok' },
    { rating: 0, text: 'ok' },
    { rating: 6, text: 'ok' },
    { rating: 4.5, text: 'ok' },
    { rating: 'five', text: 'ok' },
    { rating: 5, text: '   ' },
    { rating: 5, text: '<img src=x>' },
    { rating: 5, text: 'a'.repeat(2001) },
  ])('rejects invalid review input %j', async (payload) => {
    await request(app.getHttpServer())
      .put('/public/bookings/me/review')
      .auth(tokens.generateClientToken(id), { type: 'bearer' })
      .send(payload)
      .expect(400);
    expect(client.submitReview).not.toHaveBeenCalled();
  });

  it('cancels only the authorized booking with a client-supplied reason', async () => {
    await request(app.getHttpServer())
      .post('/public/bookings/me/cancel')
      .auth(tokens.generateClientToken(id), { type: 'bearer' })
      .send({
        reason: 'Changed plans',
        bookingId: 'other',
        cancelledBy: 'STAFF',
      })
      .expect(200);
    expect(client.cancelByClient).toHaveBeenCalledWith(
      expect.objectContaining({ id }),
      { reason: 'Changed plans' },
    );
    expect(bookings.findById).toHaveBeenCalledExactlyOnceWith(id);
  });

  it.each(['missing', 'invalid', 'other-secret', 'expired'])(
    'rejects %s tokens on every client endpoint',
    async (kind) => {
      let token = tokens.generateClientToken(id);
      if (kind === 'invalid') token = 'invalid';
      if (kind === 'other-secret')
        token = jwt.sign({ bookingId: id }, { secret: 'access-secret' });
      if (kind === 'expired')
        bookings.findById.mockResolvedValue(
          booking({ id, endAt: new Date('2026-10-20') }),
        );
      for (const path of [
        '/public/bookings/me',
        '/public/bookings/me/available-slots?from=2026-10-28&to=2026-10-29',
        '/public/bookings/me/cancel',
        '/public/bookings/me/reschedule',
        '/public/bookings/me/review',
      ]) {
        const mutation =
          path.endsWith('/cancel') || path.endsWith('/reschedule');
        let req = path.endsWith('/review')
          ? request(app.getHttpServer()).put(path)
          : mutation
            ? request(app.getHttpServer()).post(path)
            : request(app.getHttpServer()).get(path);
        if (kind !== 'missing') req = req.auth(token, { type: 'bearer' });
        await req.expect(401);
      }
      expect(client.rescheduleByClient).not.toHaveBeenCalled();
      expect(client.cancelByClient).not.toHaveBeenCalled();
    },
  );

  it('takes the booking only from the token and strips staff, price, duration and other-booking inputs', async () => {
    const token = tokens.generateClientToken(id);
    await request(app.getHttpServer())
      .post('/public/bookings/me/reschedule')
      .auth(token, { type: 'bearer' })
      .send({
        bookingId: 'other',
        startAt: '2026-10-29T14:00:00',
        expectedTotal: '42.00',
        endAt: '2026-10-29T14:01:00',
        staffId: locationId,
        internalNotes: 'overwrite',
        items: [],
      })
      .expect(200);
    expect(client.rescheduleByClient).toHaveBeenCalledWith(
      expect.objectContaining({ id }),
      {
        startAt: '2026-10-29T14:00:00',
        expectedTotal: '42.00',
      },
    );
    await request(app.getHttpServer())
      .get(
        '/public/bookings/me/available-slots?from=2026-10-28&to=2026-10-29&bookingId=other',
      )
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(client.availableSlots).toHaveBeenCalledWith(
      expect.objectContaining({ id }),
      {
        from: '2026-10-28',
        to: '2026-10-29',
      },
    );
  });

  it('rejects invalid dates and incomplete reschedule requests', async () => {
    const token = tokens.generateClientToken(id);
    for (const payload of [
      {},
      { startAt: null },
      { startAt: '2026-02-31T10:00:00' },
      { startAt: '2026-10-29T14:00:00Z' },
    ]) {
      await request(app.getHttpServer())
        .post('/public/bookings/me/reschedule')
        .auth(token, { type: 'bearer' })
        .send(payload)
        .expect(400);
    }
    expect(client.rescheduleByClient).not.toHaveBeenCalled();
  });

  it('accepts only calendar dates for the slot range', async () => {
    const token = tokens.generateClientToken(id);
    await request(app.getHttpServer())
      .get(
        '/public/bookings/me/available-slots?from=2026-10-28T00:00:00Z&to=2026-10-29',
      )
      .auth(token, { type: 'bearer' })
      .expect(400);
    expect(client.availableSlots).not.toHaveBeenCalled();
  });

  it('has no client confirmation: only staff confirm a booking', async () => {
    const pending = { ...current(), status: BookingStatus.PENDING };
    bookings.findById.mockResolvedValue(pending);
    const { body } = await request(app.getHttpServer())
      .get('/public/bookings/me')
      .auth(tokens.generateClientToken(id), { type: 'bearer' })
      .expect(200);
    expect(body.responseValue).not.toHaveProperty('canConfirm');
    await request(app.getHttpServer())
      .post('/public/bookings/me/confirm')
      .auth(tokens.generateClientToken(id), { type: 'bearer' })
      .expect(404);
  });

  it('opens a short link as a fresh management token', async () => {
    shortLinks.resolveToken.mockResolvedValue('token-1');
    const { body, headers } = await request(app.getHttpServer())
      .get('/public/booking-links/Ab3dE7k')
      .expect(200);
    expect(body.responseValue).toEqual({ token: 'token-1' });
    expect(shortLinks.resolveToken).toHaveBeenCalledExactlyOnceWith('Ab3dE7k');
    expect(headers['cache-control']).toBe('no-store');
  });

  it('serves the calendar file of a short link as is', async () => {
    shortLinks.calendarFile.mockResolvedValue(
      'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n',
    );
    const response = await request(app.getHttpServer())
      .get('/public/booking-links/Ab3dE7k/calendar.ics')
      .buffer(true)
      .parse((res, done) => {
        let data = '';
        res.on('data', (chunk: Buffer) => (data += chunk.toString()));
        res.on('end', () => done(null, data));
      })
      .expect(200);
    expect(response.body).toBe('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n');
    expect(response.headers['content-type']).toBe(
      'text/calendar; charset=utf-8',
    );
    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="booking.ics"',
    );
    expect(shortLinks.calendarFile).toHaveBeenCalledExactlyOnceWith('Ab3dE7k');
  });

  it('keeps cancelled bookings readable with both actions disabled', async () => {
    bookings.findById.mockResolvedValue({
      ...current(),
      status: BookingStatus.CANCELLED,
    });
    const { body } = await request(app.getHttpServer())
      .get('/public/bookings/me')
      .auth(tokens.generateClientToken(id), { type: 'bearer' })
      .expect(200);
    expect(body.responseValue).toMatchObject({
      canCancel: false,
      canReschedule: false,
    });
  });

  it('issues a complete manager link only after checking its location', async () => {
    const controller = app.get(BookingsController);
    const response = await controller.generateClientToken(locationId, id);
    expect(bookings.findByIdInLocation).toHaveBeenCalledWith(locationId, id);
    expect(response.responseValue?.manageUrl).toBe(
      tokens.managementUrl(response.responseValue!.token),
    );
    expect(response.responseValue?.shortUrl).toBe(
      'https://klendo.by/v/Ab3dE7k',
    );
    expect(notifications.shortLink).toHaveBeenCalledWith(id);
  });
});
