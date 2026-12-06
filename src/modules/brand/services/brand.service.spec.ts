import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BrandCounterKind, BusinessType } from '@prisma/client';
import { BrandService } from './brand.service.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';

describe('BrandService first location', () => {
  const db = {
    $transaction: vi.fn(),
    brand: {
      create: vi.fn().mockResolvedValue({
        id: 'brand-1',
        name: 'Brand',
        locations: [
          {
            id: 'location-1',
            name: 'First location',
            countryCode: 'BY',
            timezone: 'Europe/Minsk',
          },
        ],
      }),
      updateMany: vi.fn(),
      delete: vi.fn(),
      findUniqueOrThrow: vi
        .fn()
        .mockResolvedValue({ id: 'brand-1', name: 'Brand' }),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };
  const bookingDeletionPolicy = { assertBrandDeletionAllowed: vi.fn() };
  const access = { assignInitialOwner: vi.fn() };
  const events = { publish: vi.fn() };
  const billing = {
    startSubscription: vi.fn(),
    cancelOpenPayments: vi.fn(),
  };
  const actor = { id: 'user-1', name: 'Anna', role: AuditActorRole.OWNER };
  const service = new BrandService(
    db as never,
    events as never,
    bookingDeletionPolicy as never,
    access as never,
    { invalidate: vi.fn() } as never,
    billing as never,
  );
  const dto = {
    name: 'Brand',
    location: {
      name: 'First location',
      countryCode: 'by',
      currency: 'byn',
      timezone: 'Europe/Minsk',
      businessType: BusinessType.BEAUTY_SALON,
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    db.$transaction.mockImplementation((callback) => callback(db));
  });

  it('soft-deletes a brand without deleting its locations or memberships', async () => {
    db.brand.updateMany.mockResolvedValue({ count: 1 });
    await service.delete('brand-1', actor);
    expect(db.brand.updateMany).toHaveBeenCalledWith({
      where: { id: 'brand-1', deletedAt: null },
      data: { deletedAt: expect.any(Date) },
    });
    expect(db.brand.delete).not.toHaveBeenCalled();
    expect(billing.cancelOpenPayments).toHaveBeenCalledWith('brand-1', db);
    expect(
      bookingDeletionPolicy.assertBrandDeletionAllowed,
    ).toHaveBeenCalledWith('brand-1', db);
    expect(events.publish).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ type: 'brand.deleted' }),
      expect.objectContaining({
        brandId: 'brand-1',
        actor,
        audit: {
          entityType: 'BRAND',
          entityId: 'brand-1',
          eventType: AuditEvent.BRAND_DELETED,
          actionType: 'DELETE',
          payload: { name: 'Brand' },
        },
      }),
    );
  });

  it('returns not found when the brand is already deleted', async () => {
    db.brand.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.delete('brand-1', actor)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(
      bookingDeletionPolicy.assertBrandDeletionAllowed,
    ).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('creates the first location with normalized locale, business type and owner access', async () => {
    const brand = await service.create('user-1', dto, db as never);
    expect(events.publish).not.toHaveBeenCalled();
    await service.publishCreated(db as never, brand, actor);

    expect(db.brand.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          locations: {
            create: expect.objectContaining({
              countryCode: 'BY',
              currency: 'BYN',
              timezone: 'Europe/Minsk',
              businessType: BusinessType.BEAUTY_SALON,
            }),
          },
        }),
      }),
    );
    expect(access.assignInitialOwner).toHaveBeenCalledWith(
      'brand-1',
      'user-1',
      db,
    );
    expect(billing.startSubscription).toHaveBeenCalledWith(
      'brand-1',
      'user-1',
      { countryCode: 'BY', timezone: 'Europe/Minsk' },
      db,
    );
    expect(
      db.brand.create.mock.calls[0][0].data.locations.create,
    ).not.toHaveProperty('staff');
    expect(events.publish).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ type: 'brand.created' }),
      expect.objectContaining({
        brandId: 'brand-1',
        actor,
        audit: expect.objectContaining({
          entityType: 'BRAND',
          entityId: 'brand-1',
          eventType: AuditEvent.BRAND_CREATED,
          payload: { name: 'Brand' },
        }),
      }),
    );
    expect(events.publish).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ type: 'location.created' }),
      expect.objectContaining({
        brandId: 'brand-1',
        locationId: 'location-1',
        actor,
        audit: expect.objectContaining({
          entityType: 'LOCATION',
          entityId: 'location-1',
          eventType: AuditEvent.LOCATION_CREATED,
          payload: { name: 'First location' },
        }),
      }),
    );
  });

  it.each([
    { countryCode: 'ZZ' },
    { currency: 'USD' },
    { timezone: 'America/New_York' },
  ])(
    'rejects an invalid first location before creating the brand: %j',
    async (overrides) => {
      await expect(
        service.create(
          'user-1',
          {
            ...dto,
            location: { ...dto.location, ...overrides },
          },
          db as never,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(db.brand.create).not.toHaveBeenCalled();
      expect(events.publish).not.toHaveBeenCalled();
    },
  );

  it('does not log deletion when open bookings block it', async () => {
    db.brand.updateMany.mockResolvedValue({ count: 1 });
    bookingDeletionPolicy.assertBrandDeletionAllowed.mockRejectedValueOnce(
      new Error('Open bookings'),
    );
    await expect(service.delete('brand-1', actor)).rejects.toThrow(
      'Open bookings',
    );
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('logs a logo change even when the brand name is unchanged', async () => {
    db.brand.findUnique.mockResolvedValue({
      id: 'brand-1',
      name: 'Brand',
      logoFileId: null,
    });
    db.brand.update.mockResolvedValue({
      id: 'brand-1',
      name: 'Brand',
      logoFileId: 'logo-1',
    });
    await service.update('brand-1', { logoFileId: 'logo-1' }, actor);
    expect(events.publish).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ type: 'brand.updated' }),
      expect.objectContaining({
        actor,
        audit: expect.objectContaining({
          eventType: AuditEvent.BRAND_UPDATED,
          payload: {
            changes: [
              expect.objectContaining({ field: 'logoFileId', to: 'logo-1' }),
            ],
          },
        }),
      }),
    );
  });
});

describe('BrandService serial numbers', () => {
  const service = new BrandService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );

  function tx(value: number) {
    return { $queryRaw: vi.fn().mockResolvedValue([{ value }]) };
  }

  function sql(client: ReturnType<typeof tx>): {
    text: string;
    params: unknown[];
  } {
    const [strings, ...params] = client.$queryRaw.mock.calls[0] as [
      string[],
      ...unknown[],
    ];
    return { text: strings.join('?').replace(/\s+/g, ' ').trim(), params };
  }

  it('takes the next certificate number from its own counter row, never the Brand row', async () => {
    const client = tx(9);
    await expect(
      service.nextCertificateNumber(client as never, 'brand-1'),
    ).resolves.toBe(9);
    const { text, params } = sql(client);
    expect(text).toBe(
      'INSERT INTO "BrandCounter" ("brandId", "kind", "value") VALUES (?, ?::"BrandCounterKind", 1) ON CONFLICT ("brandId", "kind") DO UPDATE SET "value" = "BrandCounter"."value" + 1 RETURNING "value"',
    );
    expect(params).toEqual(['brand-1', BrandCounterKind.CERTIFICATE]);
    expect(text).not.toContain('"Brand" ');
  });

  it('numbers abonements apart from certificates', async () => {
    const client = tx(1);
    await expect(
      service.nextAbonementNumber(client as never, 'brand-1'),
    ).resolves.toBe(1);
    expect(sql(client).params).toEqual(['brand-1', BrandCounterKind.ABONEMENT]);
  });
});
