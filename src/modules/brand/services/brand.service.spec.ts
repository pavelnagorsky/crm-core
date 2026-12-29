import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BusinessType } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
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
    testDb(db),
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
    expect(billing.cancelOpenPayments).toHaveBeenCalledWith('brand-1');
    expect(
      bookingDeletionPolicy.assertBrandDeletionAllowed,
    ).toHaveBeenCalledWith('brand-1');
    expect(events.publish).toHaveBeenCalledWith(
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
    const brand = await inTransaction(db, () =>
      service.create('user-1', dto, 'salon'),
    );
    expect(events.publish).not.toHaveBeenCalled();
    await inTransaction(db, () => service.publishCreated(brand, actor));

    expect(db.brand.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          locations: {
            create: expect.objectContaining({
              countryCode: 'BY',
              currency: 'BYN',
              timezone: 'Europe/Minsk',
              businessType: BusinessType.BEAUTY_SALON,
              bookingSlug: 'salon',
            }),
          },
        }),
      }),
    );
    expect(access.assignInitialOwner).toHaveBeenCalledWith('brand-1', 'user-1');
    expect(billing.startSubscription).toHaveBeenCalledWith(
      'brand-1',
      'user-1',
      { countryCode: 'BY', timezone: 'Europe/Minsk' },
    );
    expect(
      db.brand.create.mock.calls[0][0].data.locations.create,
    ).not.toHaveProperty('staff');
    expect(events.publish).toHaveBeenCalledWith(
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
        inTransaction(db, () =>
          service.create(
            'user-1',
            {
              ...dto,
              location: { ...dto.location, ...overrides },
            },
            'salon',
          ),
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

