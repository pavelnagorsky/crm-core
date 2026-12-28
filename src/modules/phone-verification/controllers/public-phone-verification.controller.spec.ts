import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { BillingFacade } from '../../billing/billing.facade.js';
import { BookingPageLinksService } from '../../booking-channels/services/booking-page-links.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { PhoneTokenService } from '../services/phone-token.service.js';
import { PhoneVerificationService } from '../services/phone-verification.service.js';
import { PublicPhoneVerificationController } from './public-phone-verification.controller.js';

describe('Public phone verification (HTTP)', () => {
  let app: INestApplication;
  const locationId = '11111111-1111-4111-8111-111111111111';
  const verificationId = '22222222-2222-4222-8222-222222222222';
  const phone = '+375291112233';
  const verifications = { confirm: vi.fn(), start: vi.fn() };
  const tokens = { issue: vi.fn(() => 'body.signature') };
  const locations = {
    getBookingSettings: vi.fn(async () => ({ brandId: 'b1' })),
    findById: vi.fn(),
  };

  const billing = { isOnlineBookingOpen: vi.fn(async () => true) };
  const pages = { pathsByLocation: vi.fn(async () => new Map()) };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PublicPhoneVerificationController],
      providers: [
        { provide: PhoneVerificationService, useValue: verifications },
        { provide: PhoneTokenService, useValue: tokens },
        { provide: LocationService, useValue: locations },
        { provide: BillingFacade, useValue: billing },
        { provide: BookingPageLinksService, useValue: pages },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();
  });
  afterAll(async () => app?.close());
  beforeEach(() => vi.clearAllMocks());

  const confirm = () =>
    request(app.getHttpServer())
      .post(
        `/public/locations/${locationId}/phone-verifications/${verificationId}/confirm`,
      )
      .send({ phone, code: '1234' });

  it('issues the token for the brand of the location and the site of the request', async () => {
    const response = await confirm()
      .set('Origin', 'https://salon-one.by')
      .expect(200);

    expect(response.body.responseValue).toEqual({
      verified: true,
      phoneToken: 'body.signature',
    });
    expect(locations.getBookingSettings).toHaveBeenCalledWith(locationId);
    expect(tokens.issue).toHaveBeenCalledExactlyOnceWith({
      phone,
      brandId: 'b1',
      origin: 'https://salon-one.by',
    });
  });

  it('takes the site only from Origin, never from Referer', async () => {
    await confirm().set('Referer', 'https://klendo.by/b/lokon').expect(200);

    expect(tokens.issue).toHaveBeenCalledExactlyOnceWith({
      phone,
      brandId: 'b1',
      origin: undefined,
    });
  });

  describe('who may ask for a code', () => {
    const start = (body: object = {}) =>
      request(app.getHttpServer())
        .post(`/public/locations/${locationId}/phone-verifications`)
        .send({ phone, ...body });
    const page = new Map([[locationId, { pageId: 'p1', path: 'lokon' }]]);

    beforeEach(() => {
      verifications.start.mockResolvedValue({ state: 'CODE_SENT' });
      locations.findById.mockResolvedValue({
        brandId: 'b1',
        bookingVisibility: 'PRIVATE',
      });
    });

    it('sends none for a booking in a closed location', async () => {
      pages.pathsByLocation.mockResolvedValue(page);
      await start().expect(403);
      expect(verifications.start).not.toHaveBeenCalled();
    });

    it('sends one for «Мои записи» of a closed location with a page', async () => {
      pages.pathsByLocation.mockResolvedValue(page);
      await start({ purpose: 'GUEST_PAGE' }).expect(200);
      expect(verifications.start).toHaveBeenCalledWith(
        expect.objectContaining({ purpose: 'GUEST_PAGE' }),
      );
    });

    it('sends none for «Мои записи» without a published page', async () => {
      pages.pathsByLocation.mockResolvedValue(new Map());
      await start({ purpose: 'GUEST_PAGE' }).expect(403);
      expect(verifications.start).not.toHaveBeenCalled();
    });

    it('sends none while the business has not paid', async () => {
      pages.pathsByLocation.mockResolvedValue(page);
      billing.isOnlineBookingOpen.mockResolvedValueOnce(false);
      await start({ purpose: 'GUEST_PAGE' }).expect(403);
      expect(verifications.start).not.toHaveBeenCalled();
    });

    it('takes no other purpose', async () => {
      await start({ purpose: 'LOGIN' }).expect(400);
    });
  });

  it('issues nothing when the code is refused', async () => {
    verifications.confirm.mockRejectedValueOnce(new Error('refused'));

    await confirm().expect(500);

    expect(tokens.issue).not.toHaveBeenCalled();
  });
});
