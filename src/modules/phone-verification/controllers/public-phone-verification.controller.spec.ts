import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { BillingFacade } from '../../billing/billing.facade.js';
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

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PublicPhoneVerificationController],
      providers: [
        { provide: PhoneVerificationService, useValue: verifications },
        { provide: PhoneTokenService, useValue: tokens },
        { provide: LocationService, useValue: locations },
        { provide: BillingFacade, useValue: {} },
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

  it('issues nothing when the code is refused', async () => {
    verifications.confirm.mockRejectedValueOnce(new Error('refused'));

    await confirm().expect(500);

    expect(tokens.issue).not.toHaveBeenCalled();
  });
});
