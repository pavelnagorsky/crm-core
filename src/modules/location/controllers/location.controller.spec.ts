import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { BusinessType, Prisma, UserRole } from '@prisma/client';
import request from 'supertest';
import { AccessService } from '../../access/services/access.service.js';
import { SessionGuard } from '../../auth/guards/session.guard.js';
import { JwtAccessStrategy } from '../../auth/strategies/jwt-access.strategy.js';
import { LocationGeocodingService } from '../services/location-geocoding.service.js';
import { LocationService } from '../services/location.service.js';
import { LocationController } from './location.controller.js';
import { BUSINESS_TYPES } from '../constants/business-types.constants.js';

describe('Location reference endpoints (HTTP)', () => {
  let app: INestApplication;
  const secret = 'location-reference-test-secret';
  const access = { userAccess: vi.fn() };
  const freshAccess = {
    role: UserRole.USER,
    sessionsRevokedAt: null,
    signedOutAt: null,
    brandMemberships: [],
    locationMemberships: [],
    permissions: {},
  };
  const locations = { findById: vi.fn(), findPublicProfile: vi.fn() };
  const token = new JwtService().sign(
    {
      sub: 'user-without-a-brand',
      role: UserRole.USER,
      brandMemberships: [],
      locationMemberships: [],
    },
    { secret, expiresIn: '1h' },
  );

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PassportModule.register({})],
      controllers: [LocationController],
      providers: [
        { provide: LocationService, useValue: locations },
        { provide: LocationGeocodingService, useValue: { enabled: true } },
        {
          provide: JwtAccessStrategy,
          useValue: new JwtAccessStrategy({
            get: () => ({ accessTokenSecret: secret }),
          } as never),
        },
      ],
    })
      .overrideGuard(SessionGuard)
      .useValue(new SessionGuard(access as unknown as AccessService))
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    await app.init();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    access.userAccess.mockResolvedValue(freshAccess);
  });

  afterAll(async () => {
    await app?.close();
  });

  it.each([null, 'populated'])(
    'exposes contacts in the public profile without authentication: %s',
    async (state) => {
      const contacts =
        state === null
          ? {
              phone: null,
              instagram: null,
              telegram: null,
              whatsapp: null,
              website: null,
              latitude: null,
              longitude: null,
            }
          : {
              phone: '+375292332000',
              instagram: '@studio',
              telegram: 'studio',
              whatsapp: '+375292332000',
              website: 'https://example.com',
              latitude: new Prisma.Decimal('53.9'),
              longitude: new Prisma.Decimal('27.56'),
            };
      locations.findPublicProfile.mockResolvedValueOnce({
        id: '11111111-1111-4111-8111-111111111111',
        brandId: 'brand-1',
        name: 'Location',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
        businessType: null,
        city: null,
        addressLine: null,
        bookingVisibility: 'PUBLIC',
        brand: { name: 'Brand', logoFile: null },
        hours: { week: [], overrides: [] },
        ...contacts,
      });
      const { body } = await request(app.getHttpServer())
        .get('/locations/11111111-1111-4111-8111-111111111111/public')
        .expect(200);
      expect(body.responseValue).toMatchObject({
        brandName: 'Brand',
        logo: null,
        ...contacts,
        ...(state === null ? {} : { latitude: 53.9, longitude: 27.56 }),
      });
      expect(locations.findPublicProfile).toHaveBeenCalledWith(
        '11111111-1111-4111-8111-111111111111',
      );
    },
  );

  it.each(['/locations/options', '/locations/business-types'])(
    'requires authentication for %s',
    async (path) => {
      await request(app.getHttpServer()).get(path).expect(401);
    },
  );

  it('returns geography without requiring a brand or routing options as a location ID', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/locations/options')
      .auth(token, { type: 'bearer' })
      .expect(200);

    expect(body.isSuccess).toBe(true);
    expect(body.responseValue).not.toHaveProperty('businessTypes');
    expect(
      body.responseValue.countries.map(
        (country: { countryCode: string }) => country.countryCode,
      ),
    ).toEqual(['BY', 'RU', 'KZ']);
    expect(body.responseValue.countries).toContainEqual({
      countryCode: 'BY',
      currency: 'BYN',
      timezones: ['Europe/Minsk'],
      defaultTimezone: 'Europe/Minsk',
    });
    expect(locations.findById).not.toHaveBeenCalled();
  });

  it('returns business types separately for a user without a brand', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/locations/business-types')
      .auth(token, { type: 'bearer' })
      .expect(200);

    expect(body.isSuccess).toBe(true);
    expect(body.responseValue.businessTypes).toEqual(
      BUSINESS_TYPES.map(({ code, label, features, terms }) => ({
        code,
        typicalHours: expect.any(Array),
        label,
        features,
        personTerm: terms.person,
        resourceTerm: terms.resource,
      })),
    );
    expect(
      body.responseValue.businessTypes.find(
        (type: { code: string }) => type.code === 'BILLIARDS',
      ).typicalHours,
    ).toContainEqual({ weekday: 1, open: '12:00', close: '24:00' });
    expect(body.responseValue.personTerms).toHaveLength(8);
    expect(body.responseValue.resourceTerms).toContainEqual({
      code: 'TABLE',
      forms: expect.objectContaining({ nom: 'стол', any: 'Любой стол' }),
    });
    expect(locations.findById).not.toHaveBeenCalled();
  });

  it.each(['/locations/options', '/locations/business-types'])(
    'rejects a token issued before the sessions were revoked for %s',
    async (path) => {
      access.userAccess.mockResolvedValue({
        ...freshAccess,
        sessionsRevokedAt: Date.now() + 60_000,
      });
      await request(app.getHttpServer())
        .get(path)
        .auth(token, { type: 'bearer' })
        .expect(401);
    },
  );
});
