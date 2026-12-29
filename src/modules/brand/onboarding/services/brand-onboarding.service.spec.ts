import {
  BusinessType,
  DurationMode,
  Prisma,
  ServiceStatus,
  StaffKind,
} from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { BUSINESS_TYPES } from '../../../location/constants/business-types.constants.js';
import { COUNTRY_DEFAULTS } from '../../../../shared/geo/country-defaults.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { ServiceCategoriesService } from '../../../services/categories/services/service-categories.service.js';
import { ServiceWriteService } from '../../../services/service-write/services/service-write.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { isServiceDurationValid } from '../../../services/rules/service-duration.rules.js';
import { BrandOnboardingService } from './brand-onboarding.service.js';
import { StarterEveningRuleWriter } from './starter-evening-rule.writer.js';
import { createBillingFacadeStub } from '../../../billing/testing/billing-facade.stub.js';
import { StaffSeatsService } from '../../../staff/services/staff-seats.service.js';

describe('BrandOnboardingService', () => {
  const tx = {
    serviceCategory: { createManyAndReturn: vi.fn() },
    service: { createManyAndReturn: vi.fn() },
    staff: { create: vi.fn() },
  };
  const db = { $transaction: vi.fn() };
  const brands = { create: vi.fn(), publishCreated: vi.fn() };
  const users = { findById: vi.fn() };
  const cache = { invalidate: vi.fn() };
  const publisher = { publish: vi.fn() };
  const access = { invalidateUsers: vi.fn() };
  const pricing = { createStarterSurcharge: vi.fn() };
  const categories = new ServiceCategoriesService(
    testDb(),
    cache as never,
    publisher as never,
  );
  const services = new ServiceWriteService(
    testDb(),
    {} as never,
    cache as never,
    publisher as never,
    {} as never,
  );
  const staff = new StaffService(
    testDb(),
    publisher as never,
    {} as never,
    {} as never,
    users as never,
    cache as never,
    new StaffSeatsService(testDb(), createBillingFacadeStub()),
  );
  const onboarding = new BrandOnboardingService(
    testDb(db),
    brands as never,
    categories,
    services,
    staff,
    publisher as never,
    access as never,
    { firstBookingSlug: () => 'salon' } as never,
    new StarterEveningRuleWriter(pricing as never),
  );
  const actor = { id: 'user-1', name: 'Anna', role: AuditActorRole.OWNER };
  const location = {
    id: 'location-1',
    brandId: 'brand-1',
    businessType: BusinessType.BARBERSHOP,
    currency: 'BYN',
  };
  const dto = { name: 'Brand', location: {} } as never;
  const withLocation = (overrides: object) =>
    brands.create.mockResolvedValue({
      id: 'brand-1',
      locations: [{ ...location, ...overrides }],
    });
  const createBrand = () => onboarding.createBrand(actor.id, dto, actor);

  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation(async (callback) => {
      const result = await callback(tx);
      expect(access.invalidateUsers).not.toHaveBeenCalled();
      return result;
    });
    withLocation({});
    users.findById.mockResolvedValue({
      firstName: 'Anna',
      lastName: 'Ivanova',
      email: 'anna@example.com',
      phone: '+375291234567',
    });
    tx.serviceCategory.createManyAndReturn.mockImplementation(
      ({ data }: { data: Prisma.ServiceCategoryCreateManyInput[] }) =>
        Promise.resolve(
          data
            .map((category, i) => ({ ...category, id: `category-${i}` }))
            .reverse(),
        ),
    );
    tx.service.createManyAndReturn.mockImplementation(
      ({ data }: { data: Prisma.ServiceCreateManyInput[] }) =>
        Promise.resolve(
          data.map((service, i) => ({ ...service, id: `service-${i}` })),
        ),
    );
    tx.staff.create.mockImplementation(({ data }) =>
      Promise.resolve({ ...data, id: 'staff-1' }),
    );
  });

  it('creates the brand, inactive priced services, categories and a linked owner in one transaction', async () => {
    const brand = await createBrand();

    expect(brand.id).toBe('brand-1');
    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(brands.create).toHaveBeenCalledWith(actor.id, dto, 'salon');
    expect(brands.publishCreated).toHaveBeenCalledWith(brand, actor);
    const data = tx.service.createManyAndReturn.mock.calls[0][0].data;
    expect(data).toEqual([
      expect.objectContaining({
        title: 'Мужская стрижка',
        categoryId: 'category-0',
        price: '40',
        durationMinutes: 45,
        status: ServiceStatus.INACTIVE,
      }),
      expect.objectContaining({
        title: 'Стрижка машинкой',
        categoryId: 'category-0',
        price: '25',
        status: ServiceStatus.INACTIVE,
      }),
      expect.objectContaining({
        title: 'Оформление бороды',
        categoryId: 'category-1',
        price: '30',
        status: ServiceStatus.INACTIVE,
      }),
    ]);
    expect(users.findById).toHaveBeenCalledWith(actor.id);
    expect(tx.staff.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        locationId: location.id,
        userId: actor.id,
        name: 'Anna Ivanova',
        email: 'anna@example.com',
        phone: '+375291234567',
        staffServices: {
          create: [
            { serviceId: 'service-0' },
            { serviceId: 'service-1' },
            { serviceId: 'service-2' },
          ],
        },
      }),
    });
    expect(publisher.publish).toHaveBeenCalledTimes(6);
    // The new owner access is cached only after the brand is committed.
    expect(access.invalidateUsers).toHaveBeenCalledExactlyOnceWith([actor.id]);
  });

  it.each(
    BUSINESS_TYPES.filter((entry) => entry.starterCatalog.length > 0).flatMap(
      ({ code: businessType }) =>
        Object.values(COUNTRY_DEFAULTS).map(({ currency }) => ({
          businessType,
          currency,
        })),
    ),
  )(
    'has valid starter services for $businessType in $currency',
    async ({ businessType, currency }) => {
      withLocation({ businessType, currency });
      await createBrand();
      const data = tx.service.createManyAndReturn.mock.calls[0][0].data;
      expect(data.length).toBeGreaterThanOrEqual(2);
      for (const service of data) {
        expect(service.status).toBe(ServiceStatus.INACTIVE);
        expect(Number(service.price)).toBeGreaterThan(0);
        expect(service.durationMinutes).toBeGreaterThan(0);
        expect(service.categoryId).toBeTruthy();
        expect(
          isServiceDurationValid({
            durationMode: service.durationMode,
            durationMinutes: service.durationMinutes,
            durationMinMinutes: service.durationMinMinutes ?? null,
            durationMaxMinutes: service.durationMaxMinutes ?? null,
            durationStepMinutes: service.durationStepMinutes ?? null,
          }),
        ).toBe(true);
      }
    },
  );

  it.each([
    BusinessType.BILLIARDS,
    BusinessType.KARAOKE,
    BusinessType.SAUNA,
    BusinessType.GAMING_CLUB,
    BusinessType.SPORTS_COURTS,
    BusinessType.PHOTO_STUDIO,
  ])(
    'gives %s hourly resource services and a disabled evening surcharge',
    async (businessType) => {
      withLocation({ businessType });
      await createBrand();
      const data = tx.service.createManyAndReturn.mock.calls[0][0].data;
      const hourly = data.filter(
        (service: Prisma.ServiceCreateManyInput) =>
          service.durationMode === DurationMode.RANGE,
      );
      expect(hourly.length).toBeGreaterThanOrEqual(1);
      for (const service of hourly)
        expect(service.performerKind).toBe(StaffKind.RESOURCE);
      const ids = data.flatMap(
        (service: Prisma.ServiceCreateManyInput, i: number) =>
          service.performerKind === StaffKind.PERSON ? [`service-${i}`] : [],
      );
      expect(tx.staff.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          staffServices: {
            create: ids.map((serviceId: string) => ({ serviceId })),
          },
        }),
      });
      const [locationId, rule, ruleActor] =
        pricing.createStarterSurcharge.mock.calls[0];
      expect(locationId).toBe(location.id);
      expect(ruleActor).toBe(actor);
      expect(rule).toMatchObject({
        name: 'Вечер',
        percent: '30.00',
        weekdays: [1, 2, 3, 4, 5],
        start: '18:00',
        end: '24:00',
        enabled: false,
      });
      expect(rule.serviceIds).toHaveLength(hourly.length);
    },
  );

  it('creates the hourly services of billiards with the example grid', async () => {
    withLocation({ businessType: BusinessType.BILLIARDS });
    await createBrand();
    const data = tx.service.createManyAndReturn.mock.calls[0][0].data;
    expect(data[0]).toMatchObject({
      title: 'Русский бильярд',
      durationMode: DurationMode.RANGE,
      durationMinutes: 120,
      durationMinMinutes: 60,
      durationMaxMinutes: 240,
      durationStepMinutes: 30,
    });
  });

  it('creates the sauna with its guests, billiards without', async () => {
    withLocation({ businessType: BusinessType.SAUNA });
    await createBrand();
    expect(tx.service.createManyAndReturn.mock.calls[0][0].data[0]).toMatchObject({
      title: 'Сауна',
      peopleMax: 8,
      peopleIncluded: 4,
      extraPersonPrice: '5',
    });
  });

  it('writes no surcharge when no service is hourly', async () => {
    await createBrand();
    expect(pricing.createStarterSurcharge).not.toHaveBeenCalled();
  });

  it.each([null, undefined])(
    'creates only the owner when the business type is %s',
    async (businessType) => {
      withLocation({ businessType });
      await createBrand();
      expect(tx.serviceCategory.createManyAndReturn).not.toHaveBeenCalled();
      expect(tx.service.createManyAndReturn).not.toHaveBeenCalled();
      expect(tx.staff.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          locationId: location.id,
          userId: actor.id,
          staffServices: { create: [] },
        }),
      });
      expect(publisher.publish).toHaveBeenCalledTimes(1);
    },
  );

  it('rolls back the brand on a starter data failure without writing audit events', async () => {
    tx.staff.create.mockRejectedValue(new Error('Staff insert failed'));
    await expect(createBrand()).rejects.toThrow('Staff insert failed');
    expect(brands.publishCreated).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
    expect(access.invalidateUsers).not.toHaveBeenCalled();
  });
});
