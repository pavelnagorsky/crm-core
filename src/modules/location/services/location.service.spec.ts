import {
  BadRequestException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { BusinessType, LocationFeature, StaffKind } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { CreateLocationDto } from '../dto/create-location.dto.js';
import { UpdateLocationDto } from '../dto/update-location.dto.js';
import { PaymentTrackingMode } from '../enums/payment-tracking-mode.enum.js';
import { LocationService } from './location.service.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { createBillingFacadeStub } from '../../billing/testing/billing-facade.stub.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';

describe('LocationService locale and business type', () => {
  const location = {
    id: 'location-1',
    brandId: 'brand-1',
    name: 'Location',
    countryCode: 'BY',
    currency: 'BYN',
    timezone: 'Europe/Minsk',
    businessType: BusinessType.BEAUTY_SALON,
    bookingSlug: 'centr',
  };
  const db = {
    $transaction: vi.fn(),
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn(),
    location: {
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue(location),
      findUnique: vi.fn().mockResolvedValue(location),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
      findUniqueOrThrow: vi.fn().mockResolvedValue(location),
    },
    locationBookingSlugRedirect: {
      deleteMany: vi.fn(),
      upsert: vi.fn(),
      findUnique: vi.fn(),
    },
  };
  const brands = {
    findById: vi.fn().mockResolvedValue({ id: 'brand-1' }),
    findMemberUserIds: vi.fn().mockResolvedValue(['user-1']),
  };
  const cache = { invalidate: vi.fn() };
  const bookingDeletionPolicy = {
    assertLocationDeletionAllowed: vi.fn(),
    countUpcomingBookings: vi.fn().mockResolvedValue(0),
  };
  const groupSessions = { countUpcoming: vi.fn().mockResolvedValue(0) };
  const events = { publish: vi.fn() };
  const actor = { id: 'user-1', name: 'Anna', role: AuditActorRole.OWNER };
  const service = new LocationService(
    testDb(db),
    brands as never,
    bookingDeletionPolicy as never,
    cache as never,
    events as never,
    createBillingFacadeStub(),
    {} as never,
    groupSessions as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    db.$transaction.mockImplementation((callback) => callback(db));
    db.location.update.mockImplementation(async ({ data }) => ({
      ...location,
      ...data,
    }));
  });

  it('preserves stored contacts when an older client omits them', async () => {
    const stored = {
      ...location,
      phone: '+375292332000',
      instagram: '@studio',
      telegram: 'studio',
      whatsapp: '+375292332000',
      website: 'https://example.com',
      googleReviewUrl: 'https://g.page/r/CexampleId/review',
      yandexReviewUrl: 'https://yandex.ru/maps/org/studio/1234567890/',
    };
    db.location.update.mockImplementationOnce(async ({ data }) => ({
      ...stored,
      ...Object.fromEntries(
        Object.entries(data).filter(([, value]) => value !== undefined),
      ),
    }));
    const dto = await new ValidationPipe({
      transform: true,
      whitelist: true,
    }).transform(
      { name: 'Renamed' },
      { type: 'body', metatype: UpdateLocationDto },
    );
    const result = await service.update(
      'location-1',
      dto,
      { name: 'Renamed' },
      actor,
    );
    expect(result).toEqual({ ...stored, name: 'Renamed' });
    const data = db.location.update.mock.calls[0][0].data;
    for (const field of [
      'phone',
      'instagram',
      'telegram',
      'whatsapp',
      'website',
      'googleReviewUrl',
      'yandexReviewUrl',
      'reviewsEnabled',
    ]) {
      expect(data[field]).toBeUndefined();
    }
  });

  it.each([null, ''])(
    'persists explicit clearing with %j as null',
    async (value) => {
      const fields = [
        'phone',
        'instagram',
        'telegram',
        'whatsapp',
        'website',
        'googleReviewUrl',
        'yandexReviewUrl',
      ];
      const raw = Object.fromEntries(fields.map((field) => [field, value]));
      const dto = await new ValidationPipe({
        transform: true,
        whitelist: true,
      }).transform(raw, { type: 'body', metatype: UpdateLocationDto });
      await service.update('location-1', dto, raw, actor);
      expect(db.location.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining(
            Object.fromEntries(fields.map((field) => [field, null])),
          ),
        }),
      );
    },
  );

  describe('features', () => {
    const stored = (features: LocationFeature[]) =>
      db.$queryRaw.mockResolvedValueOnce([{ features }]);

    it('gives a new location the preset of its business type', async () => {
      await service.create(
        'brand-1',
        { ...location, businessType: BusinessType.YOGA_STUDIO } as never,
        actor,
      );
      expect(db.location.create.mock.calls[0][0].data.features).toEqual([
        LocationFeature.PEOPLE,
        LocationFeature.GROUPS,
      ]);
    });

    it('answers 400 for a set without people and places or groups without people', async () => {
      for (const features of [
        [LocationFeature.GROUPS],
        [LocationFeature.RESOURCES, LocationFeature.GROUPS],
        [],
      ])
        await expect(
          service.update('location-1', { features }, {}, actor),
        ).rejects.toMatchObject({
          errorCode: ErrorCode.LOCATION_FEATURES_INVALID.code,
        });
      expect(db.location.update).not.toHaveBeenCalled();
    });

    it.each([
      {
        off: LocationFeature.PEOPLE,
        left: LocationFeature.RESOURCES,
        kind: StaffKind.PERSON,
      },
      {
        off: LocationFeature.RESOURCES,
        left: LocationFeature.PEOPLE,
        kind: StaffKind.RESOURCE,
      },
    ])(
      'refuses to turn $off off while upcoming bookings of a $kind remain',
      async ({ off, left, kind }) => {
        stored([LocationFeature.PEOPLE, LocationFeature.RESOURCES]);
        bookingDeletionPolicy.countUpcomingBookings.mockResolvedValueOnce(5);
        await expect(
          service.update('location-1', { features: [left] }, {}, actor),
        ).rejects.toMatchObject({
          errorCode: ErrorCode.LOCATION_FEATURE_IN_USE.code,
          payload: { feature: off, count: 5 },
        });
        expect(
          bookingDeletionPolicy.countUpcomingBookings.mock.lastCall?.slice(0, 2),
        ).toEqual(['location-1', kind]);
        expect(db.location.update).not.toHaveBeenCalled();
      },
    );

    it('refuses to turn groups off while group sessions are scheduled', async () => {
      stored([LocationFeature.PEOPLE, LocationFeature.GROUPS]);
      groupSessions.countUpcoming.mockResolvedValueOnce(3);
      await expect(
        service.update(
          'location-1',
          { features: [LocationFeature.PEOPLE] },
          {},
          actor,
        ),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.LOCATION_FEATURE_IN_USE.code,
        payload: { feature: LocationFeature.GROUPS, count: 3 },
      });
      expect(db.location.update).not.toHaveBeenCalled();
    });

    it('locks the row, saves the set in enum order and audits each switch', async () => {
      stored([LocationFeature.PEOPLE]);
      await service.update(
        'location-1',
        {
          features: [
            LocationFeature.GROUPS,
            LocationFeature.RESOURCES,
            LocationFeature.PEOPLE,
          ],
        },
        {},
        actor,
      );
      expect(String(db.$queryRaw.mock.calls[0][0].join(''))).toContain(
        'FOR UPDATE',
      );
      expect(db.location.update.mock.calls[0][0].data.features).toEqual([
        LocationFeature.PEOPLE,
        LocationFeature.RESOURCES,
        LocationFeature.GROUPS,
      ]);
      const events_ = events.publish.mock.calls.map(([, e]) => e.audit);
      expect(events_).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            eventType: AuditEvent.LOCATION_FEATURE_ENABLED,
            payload: { feature: LocationFeature.RESOURCES },
          }),
          expect.objectContaining({
            eventType: AuditEvent.LOCATION_FEATURE_ENABLED,
            payload: { feature: LocationFeature.GROUPS },
          }),
        ]),
      );
      expect(bookingDeletionPolicy.countUpcomingBookings).not.toHaveBeenCalled();
    });
  });

  describe('payment tracking', () => {
    const since = new Date('2026-11-01T00:00:00.000Z');
    const tracked = (mode: PaymentTrackingMode) => ({
      ...location,
      paymentTrackingMode: mode,
      paymentTrackingSince: since,
    });

    it('starts tracking now when it is turned on, merged with other fields', async () => {
      db.location.findUnique.mockResolvedValueOnce(
        tracked(PaymentTrackingMode.DISABLED),
      );
      await service.update(
        'location-1',
        { name: 'Renamed', paymentTrackingMode: PaymentTrackingMode.MANUAL },
        {},
        actor,
      );
      const data = db.location.update.mock.calls[0][0].data;
      expect(data.name).toBe('Renamed');
      expect(data.paymentTrackingMode).toBe(PaymentTrackingMode.MANUAL);
      expect(data.paymentTrackingSince).toBeInstanceOf(Date);
      expect(events.publish).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'location.updated' }),
        expect.objectContaining({
          audit: expect.objectContaining({
            payload: {
              changes: expect.arrayContaining([
                expect.objectContaining({ field: 'paymentTrackingMode' }),
              ]),
            },
          }),
        }),
      );
    });

    it('keeps the start when tracking is turned off', async () => {
      db.location.findUnique.mockResolvedValueOnce(
        tracked(PaymentTrackingMode.MANUAL),
      );
      await service.update(
        'location-1',
        { paymentTrackingMode: PaymentTrackingMode.DISABLED },
        {},
        actor,
      );
      const data = db.location.update.mock.calls[0][0].data;
      expect(data).toEqual({
        paymentTrackingMode: PaymentTrackingMode.DISABLED,
      });
    });

    it('writes no tracking fields when the mode is the same', async () => {
      db.location.findUnique.mockResolvedValueOnce(
        tracked(PaymentTrackingMode.MANUAL),
      );
      await service.update(
        'location-1',
        { paymentTrackingMode: PaymentTrackingMode.MANUAL },
        {},
        actor,
      );
      expect(db.location.update.mock.calls[0][0].data).toEqual({});
    });

    it('reads tracking from the database, not the settings cache', async () => {
      db.location.findUnique.mockResolvedValueOnce({
        paymentTrackingMode: PaymentTrackingMode.MANUAL,
        paymentTrackingSince: since,
      });
      await expect(service.getPaymentTracking('location-1')).resolves.toEqual({
        mode: PaymentTrackingMode.MANUAL,
        since,
      });
      expect(db.location.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          select: { paymentTrackingMode: true, paymentTrackingSince: true },
        }),
      );
    });

    it('answers 404 for an unknown location', async () => {
      db.location.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.getPaymentTracking('location-1'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('booking address', () => {
    const create = (name: string) =>
      service.create(
        'brand-1',
        {
          name,
          countryCode: 'BY',
          currency: 'BYN',
          timezone: 'Europe/Minsk',
        } as never,
        actor,
      );

    it('takes the brand lock and writes the first free candidate', async () => {
      db.location.findMany.mockResolvedValueOnce([
        { bookingSlug: 'filial' },
        { bookingSlug: 'filial-2' },
      ]);
      await create('Филиал');
      expect(db.$executeRaw).toHaveBeenCalledTimes(1);
      expect(db.location.findMany).toHaveBeenCalledWith({
        where: {
          brandId: 'brand-1',
          bookingSlug: { in: expect.arrayContaining(['filial', 'filial-30']) },
        },
        select: { bookingSlug: true },
      });
      expect(db.location.create.mock.calls[0][0].data.bookingSlug).toBe(
        'filial-3',
      );
    });

    it('writes the base when nothing is taken', async () => {
      await create('Центральный');
      expect(db.location.create.mock.calls[0][0].data.bookingSlug).toBe(
        'tsentralnyy',
      );
    });

    it('writes base and random part when all 30 are taken', async () => {
      db.location.findMany.mockImplementationOnce(async ({ where }) =>
        where.bookingSlug.in.map((bookingSlug: string) => ({ bookingSlug })),
      );
      await create('Филиал');
      expect(db.location.create.mock.calls[0][0].data.bookingSlug).toMatch(
        /^filial-[0-9a-f]{6}$/,
      );
    });

    const violation = (target: unknown) =>
      Object.assign(new Error('Unique constraint failed'), {
        code: 'P2002',
        meta: { target },
      });

    it('answers 400 for a reserved address without touching the database', async () => {
      await expect(
        service.update('location-1', { bookingSlug: 'sitemap' }, {}, actor),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.LOCATION_BOOKING_SLUG_RESERVED.code,
      });
      expect(db.location.update).not.toHaveBeenCalled();
    });

    it.each([
      [['brandId', 'bookingSlug']],
      ['Location_brandId_bookingSlug_key'],
    ])('answers 409 for a taken address: %j', async (target) => {
      db.location.update.mockRejectedValueOnce(violation(target));
      await expect(
        service.update('location-1', { bookingSlug: 'north' }, {}, actor),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.LOCATION_BOOKING_SLUG_TAKEN.code,
      });
      expect(cache.invalidate).not.toHaveBeenCalled();
    });

    it('reads the violated index from the driver adapter error', async () => {
      db.location.update.mockRejectedValueOnce({
        code: 'P2002',
        meta: {
          driverAdapterError: {
            cause: { constraint: { fields: ['brandId', 'bookingSlug'] } },
          },
        },
      });
      await expect(
        service.update('location-1', { bookingSlug: 'north' }, {}, actor),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.LOCATION_BOOKING_SLUG_TAKEN.code,
      });
    });

    it('rethrows another unique violation', async () => {
      const other = violation(['somethingElse']);
      db.location.update.mockRejectedValueOnce(other);
      await expect(
        service.update('location-1', { bookingSlug: 'north' }, {}, actor),
      ).rejects.toBe(other);
    });

    it('saves a free address and audits it', async () => {
      await service.update('location-1', { bookingSlug: 'north' }, {}, actor);
      expect(db.location.update.mock.calls[0][0].data.bookingSlug).toBe(
        'north',
      );
    });

    it('takes the address over from a former owner and leads the old one to the location', async () => {
      await service.update('location-1', { bookingSlug: 'north' }, {}, actor);
      expect(db.locationBookingSlugRedirect.deleteMany).toHaveBeenCalledWith({
        where: { brandId: 'brand-1', oldSlug: 'north' },
      });
      expect(db.locationBookingSlugRedirect.upsert).toHaveBeenCalledWith({
        where: { brandId_oldSlug: { brandId: 'brand-1', oldSlug: 'centr' } },
        create: { brandId: 'brand-1', oldSlug: 'centr', locationId: 'location-1' },
        update: { locationId: 'location-1', createdAt: expect.any(Date) },
      });
    });

    it('writes no former address when the address stays', async () => {
      await service.update('location-1', { bookingSlug: 'centr' }, {}, actor);
      await service.update('location-1', { name: 'Центр' }, {}, actor);
      expect(db.locationBookingSlugRedirect.upsert).not.toHaveBeenCalled();
    });

    it('a new location takes a former address of the brand', async () => {
      db.location.create.mockImplementationOnce(async ({ data }) => ({ ...location, ...data }));
      await create('Центральный');
      expect(db.locationBookingSlugRedirect.deleteMany).toHaveBeenCalledWith({
        where: { brandId: 'brand-1', oldSlug: 'tsentralnyy' },
      });
      expect(db.locationBookingSlugRedirect.upsert).not.toHaveBeenCalled();
    });

    it('finds the location a former address leads to', async () => {
      db.locationBookingSlugRedirect.findUnique.mockResolvedValueOnce({ locationId: 'location-1' });
      expect(await service.findIdByFormerBookingSlug('brand-1', 'old')).toBe('location-1');
      expect(await service.findIdByFormerBookingSlug('brand-1', 'never')).toBeNull();
    });
  });

  it('persists normalized contacts during creation', async () => {
    const dto = await new ValidationPipe({
      transform: true,
      whitelist: true,
    }).transform(
      {
        ...location,
        phone: '+375292332000',
        instagram: ' @studio ',
        telegram: 'studio',
        whatsapp: '',
        website: ' https://example.com ',
      },
      { type: 'body', metatype: CreateLocationDto },
    );
    await service.create('brand-1', dto, actor);
    expect(db.location.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        phone: '+375292332000',
        instagram: '@studio',
        telegram: 'studio',
        whatsapp: null,
        website: 'https://example.com',
      }),
    });
  });

  it('soft-deletes only the location while preserving related data', async () => {
    db.location.updateMany.mockResolvedValue({ count: 1 });
    await service.delete('location-1', actor);
    expect(db.location.updateMany).toHaveBeenCalledWith({
      where: { id: 'location-1', deletedAt: null, brand: { deletedAt: null } },
      data: { deletedAt: expect.any(Date) },
    });
    expect(db.location.delete).not.toHaveBeenCalled();
    expect(
      bookingDeletionPolicy.assertLocationDeletionAllowed,
    ).toHaveBeenCalledWith('location-1');
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'location.deleted' }),
      expect.objectContaining({
        brandId: 'brand-1',
        locationId: 'location-1',
        actor,
        audit: expect.objectContaining({
          entityType: 'LOCATION',
          entityId: 'location-1',
          eventType: AuditEvent.LOCATION_DELETED,
          payload: { name: 'Location' },
        }),
      }),
    );
  });

  it('does not allow deleting a location under a deleted brand', async () => {
    db.location.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.delete('location-1', actor)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(
      bookingDeletionPolicy.assertLocationDeletionAllowed,
    ).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('normalizes the locale when creating another location', async () => {
    await service.create(
      'brand-1',
      {
        name: 'Second location',
        countryCode: 'by',
        currency: 'byn',
        timezone: 'Europe/Minsk',
      },
      actor,
    );

    expect(db.location.create).toHaveBeenCalledWith({
      data: {
        bookingSlug: 'second-location',
        brandId: 'brand-1',
        name: 'Second location',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
        features: [LocationFeature.PEOPLE],
      },
    });
    expect(cache.invalidate).toHaveBeenCalledWith(
      CacheDependency.brandAccess('brand-1'),
    );
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'location.created' }),
      expect.objectContaining({
        brandId: 'brand-1',
        locationId: 'location-1',
        actor,
        audit: expect.objectContaining({
          eventType: AuditEvent.LOCATION_CREATED,
          payload: { name: 'Location' },
        }),
      }),
    );
  });

  it.each([
    { countryCode: 'ZZ' },
    { currency: 'USD' },
    { timezone: 'America/New_York' },
  ])('rejects an invalid location before writing: %j', async (overrides) => {
    await expect(
      service.create('brand-1', { ...location, ...overrides }, actor),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(db.location.create).not.toHaveBeenCalled();
    expect(cache.invalidate).not.toHaveBeenCalled();
  });

  it.each([BusinessType.BARBERSHOP, null])(
    'allows changing or clearing the business type: %s',
    async (businessType) => {
      db.location.update.mockResolvedValueOnce({ ...location, businessType });

      const result = await service.update(
        'location-1',
        { businessType },
        { businessType },
        actor,
      );

      expect(db.location.update).toHaveBeenCalledWith({
        where: {
          id: 'location-1',
          deletedAt: null,
          brand: { deletedAt: null },
        },
        data: { businessType },
      });
      expect(result).toMatchObject({
        businessType,
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      });
    },
  );

  it('does not log deletion when its transaction fails', async () => {
    db.location.updateMany.mockResolvedValue({ count: 1 });
    bookingDeletionPolicy.assertLocationDeletionAllowed.mockRejectedValueOnce(
      new Error('Open bookings'),
    );
    await expect(service.delete('location-1', actor)).rejects.toThrow(
      'Open bookings',
    );
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('logs contact, business type and booking settings changes', async () => {
    const dto = {
      phone: null,
      businessType: null,
      slotIntervalMinutes: 15,
      isBookingConfirmationRequired: true,
    };
    db.location.findUnique.mockResolvedValueOnce({
      ...location,
      phone: '+375291234567',
      slotIntervalMinutes: 30,
      isBookingConfirmationRequired: false,
    });
    await service.update('location-1', dto, dto, actor);
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'location.updated' }),
      expect.objectContaining({
        brandId: 'brand-1',
        locationId: 'location-1',
        actor,
        audit: expect.objectContaining({
          eventType: AuditEvent.LOCATION_UPDATED,
          actionType: 'MODIFY',
          payload: {
            changes: expect.arrayContaining([
              expect.objectContaining({
                field: 'phone',
                from: '+375291234567',
              }),
              expect.objectContaining({
                field: 'businessType',
                from: 'Салон красоты',
              }),
              { field: 'slotIntervalMinutes', from: '30', to: '15' },
              {
                field: 'isBookingConfirmationRequired',
                from: 'false',
                to: 'true',
              },
            ]),
          },
        }),
      }),
    );
  });

  it('does not emit an update event when no values change', async () => {
    await service.update(
      'location-1',
      { name: location.name },
      { name: location.name },
      actor,
    );
    expect(events.publish).not.toHaveBeenCalled();
  });
});
