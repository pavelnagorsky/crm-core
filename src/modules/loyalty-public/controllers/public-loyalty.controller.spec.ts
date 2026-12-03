import { HttpStatus, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cors from 'cors';
import request from 'supertest';
import { corsOptionsDelegate } from '../../../config/public-cors.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { PublicLoyaltyService } from '../services/public-loyalty.service.js';
import { PublicLoyaltyController } from './public-loyalty.controller.js';

describe('Public loyalty (HTTP)', () => {
  let app: INestApplication;
  const locationId = '11111111-1111-4111-8111-111111111111';
  const loyalty = { checkPublicCode: vi.fn() };
  const publicLoyalty = { me: vi.fn(), page: vi.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PublicLoyaltyController],
      providers: [
        { provide: LoyaltyFacade, useValue: loyalty },
        { provide: PublicLoyaltyService, useValue: publicLoyalty },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use(cors(corsOptionsDelegate));
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();
  });
  afterAll(async () => app?.close());
  beforeEach(() => vi.resetAllMocks());

  it('allows the phone token header in cross-origin requests', async () => {
    const response = await request(app.getHttpServer())
      .options(`/public/locations/${locationId}/loyalty/me`)
      .set('Origin', 'https://site.example')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'x-phone-token')
      .expect(200);

    expect(
      response.headers['access-control-allow-headers'].toLowerCase(),
    ).toContain('x-phone-token');
  });

  it('gives the X-Phone-Token header to loyalty/me and never caches the answer', async () => {
    publicLoyalty.me.mockResolvedValue({ certificates: [] });

    const response = await request(app.getHttpServer())
      .get(`/public/locations/${locationId}/loyalty/me`)
      .set('X-Phone-Token', 'body.signature')
      .expect(200);

    expect(publicLoyalty.me).toHaveBeenCalledExactlyOnceWith(
      locationId,
      'body.signature',
    );
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.responseValue).toEqual({ certificates: [] });
  });

  it('answers 401 PHONE_TOKEN_INVALID without the header', async () => {
    publicLoyalty.me.mockRejectedValue(
      new AppException(
        { code: 'PHONE_TOKEN_INVALID', message: 'invalid' },
        HttpStatus.UNAUTHORIZED,
      ),
    );

    await request(app.getHttpServer())
      .get(`/public/locations/${locationId}/loyalty/me`)
      .expect(401);

    expect(publicLoyalty.me).toHaveBeenCalledWith(locationId, undefined);
  });

  it('rejects a location id that is not a UUID before anything is read', async () => {
    await request(app.getHttpServer())
      .get('/public/locations/nope/loyalty/me')
      .expect(400);

    expect(publicLoyalty.me).not.toHaveBeenCalled();
  });

  it('checks a typed code at the location and shows nothing about the client', async () => {
    loyalty.checkPublicCode.mockResolvedValue({
      status: 'ACTIVE',
      account: {
        balance: { toFixed: () => '40.00' },
      },
    });
    loyalty.checkPublicCode.mockResolvedValue({
      status: 'WRONG_LOCATION',
      account: {
        clientId: 'client-1',
        serialNumber: 124,
        balance: '40',
        initialAmount: '100',
        currency: 'BYN',
        validUntil: new Date('2027-05-24T00:00:00.000Z'),
      },
    });

    const response = await request(app.getHttpServer())
      .get(`/public/locations/${locationId}/certificates/K7M-4QX2`)
      .expect(200);

    expect(loyalty.checkPublicCode).toHaveBeenCalledExactlyOnceWith(
      locationId,
      'K7M-4QX2',
    );
    expect(response.body.responseValue).toEqual({
      status: 'WRONG_LOCATION',
      balance: '40.00',
      initialAmount: '100.00',
      currency: 'BYN',
      validUntil: '2027-05-24',
    });
    expect(JSON.stringify(response.body)).not.toContain('client-1');
    expect(JSON.stringify(response.body)).not.toContain('124');
  });

  it('serves the certificate page by the token of the link', async () => {
    publicLoyalty.page.mockResolvedValue({ code: 'K7M-4QX2' });

    const response = await request(app.getHttpServer())
      .get('/public/certificates/Ab3dE7kQ9z')
      .expect(200);

    expect(publicLoyalty.page).toHaveBeenCalledExactlyOnceWith('Ab3dE7kQ9z');
    expect(response.headers['cache-control']).toBe('no-store');
  });
});
