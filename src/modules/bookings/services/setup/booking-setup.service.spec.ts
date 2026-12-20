import {
  BookingExecutionMode,
  LocationFeature,
  Prisma,
  ServiceKind,
} from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import {
  fixedBundle,
  priceLevel,
  pricingSnapshot,
  pricingStaff,
  sumBundle,
  promotionRule,
  surchargeRule,
  weekdays,
} from '../../../pricing/engine/testing/pricing-snapshot.factory.js';
import { createPricingFacadeStub } from '../../../pricing/testing/pricing-facade.stub.js';
import { PricingRuleEntry } from '../../../pricing/engine/interfaces/pricing-rule-entry.interface.js';
import { BookingSetupService } from './booking-setup.service.js';
import { PromotionChannel } from '../../../pricing/engine/enums/promotion-channel.enum.js';
import { PromotionClientFilter } from '../../../pricing/engine/enums/promotion-client-filter.enum.js';

const money = (value: string) => new Prisma.Decimal(value);

function catalogService(id: string, price: string) {
  return {
    id,
    categoryId: null,
    title: id,
    description: null,
    price: money(price),
    durationMinutes: 30,
    bufferMinutes: 0,
    sortOrder: 0,
    status: 'ACTIVE',
    imageFile: null,
  };
}

function bundleOf(
  id: string,
  serviceIds: string[],
  fixedPrice: string | null = null,
) {
  return {
    id,
    categoryId: null,
    title: id,
    description: null,
    pricingMode: fixedPrice === null ? 'SUM' : 'FIXED',
    fixedPrice: fixedPrice === null ? null : money(fixedPrice),
    executionMode: BookingExecutionMode.SEQUENTIAL,
    sortOrder: 0,
    imageFile: null,
    items: serviceIds.map((serviceId, sortOrder) => ({
      serviceId,
      sortOrder,
      service: catalogService(serviceId, '0'),
    })),
  };
}

function directoryStaff(id: string, serviceIds: string[]) {
  return {
    id,
    name: id,
    roleTitle: null,
    description: null,
    avatarFile: null,
    staffServices: serviceIds.map((serviceId) => ({ serviceId })),
  };
}

type Selection = {
  bundleId: string | null;
  services: unknown[];
  executionMode: BookingExecutionMode;
};

function setup(
  options: {
    isOnlineBookingOpen?: boolean;
    anyStaffEnabled?: boolean;
    catalog?: {
      categories?: unknown[];
      services: unknown[];
      bundles: unknown[];
    };
    features?: LocationFeature[];
    directory?: unknown[];
    pricing?: ReturnType<typeof createPricingFacadeStub>;
    scheduling?: unknown;
    selection?: Selection;
    advanceBookingWindowDays?: number;
    promotions?: unknown[];
  } = {},
) {
  const catalog = {
    categories: [],
    ...(options.catalog ?? { services: [], bundles: [] }),
  };
  const location = {
    getBookingSettings: vi.fn().mockResolvedValue({
      brandId: 'brand-1',
      features: options.features ?? [LocationFeature.PEOPLE],
      anyStaffEnabled: options.anyStaffEnabled ?? true,
      anyStaffRule: 'CHEAPER_AND_FREER',
      timezone: 'UTC',
      advanceBookingWindowDays: options.advanceBookingWindowDays ?? 7,
    }),
  };
  const billing = {
    isOnlineBookingOpen: vi
      .fn()
      .mockResolvedValue(options.isOnlineBookingOpen ?? true),
  };
  const service = new BookingSetupService(
    { loadForBooking: vi.fn().mockResolvedValue(catalog) } as never,
    {
      listActiveWithServices: vi
        .fn()
        .mockResolvedValue(options.directory ?? []),
      listOnlineWithServices: vi
        .fn()
        .mockResolvedValue(options.directory ?? []),
    } as never,
    { listForPublicCatalog: vi.fn().mockResolvedValue([]) } as never,
    location as never,
    {
      resolveForBooking: vi.fn().mockResolvedValue(options.selection),
    } as never,
    (options.scheduling ?? { schedule: vi.fn() }) as never,
    billing as never,
    options.pricing ?? createPricingFacadeStub(),
    {
      listForBookingSetup: vi.fn().mockResolvedValue({
        promotions: options.promotions ?? [],
        hasPromoCodes: false,
      }),
    } as never,
  );
  return { service, location, billing, catalog };
}

/** Cut 60 (anna 60, boris on level 80, carl personal 70), color 90 nobody performs. */
function pricedSalon(rules: PricingRuleEntry[] = []) {
  const pricing = createPricingFacadeStub(
    pricingSnapshot({
      services: { cut: 6000, color: 9000 },
      bundles: [sumBundle('sum'), fixedBundle('fixed', 12000)],
      levels: [priceLevel('base', 'Base', true), priceLevel('top', 'Top')],
      levelPrices: { cut: { top: 8000 } },
      staff: [
        pricingStaff('anna'),
        pricingStaff('boris', 'top'),
        pricingStaff('carl', null, { cut: 7000 }),
      ],
      rules,
    }),
  );
  const catalog = {
    services: [catalogService('cut', '60'), catalogService('color', '90')],
    bundles: [
      bundleOf('sum', ['cut', 'color']),
      bundleOf('fixed', ['cut', 'color'], '120'),
    ],
  };
  const directory = [
    directoryStaff('anna', ['cut']),
    directoryStaff('boris', ['cut']),
    directoryStaff('carl', ['cut']),
  ];
  return { pricing, catalog, directory };
}

const format = (value: Prisma.Decimal) => MoneyUtils.format(value);

/** +20% on Friday from 17:00. */
const FRIDAY_EVENING = surchargeRule('friday', {
  value: 2000,
  weekdaysMask: weekdays(5),
  intervals: [{ start: 17 * 60, end: 24 * 60 }],
});

// Location today: Monday 2026-11-23 (UTC); a 7-day window reaches Friday 2026-11-27.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-23T08:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('BookingSetupService.getBookingSetup', () => {
  describe('group services', () => {
    const groupService = () => ({
      ...catalogService('yoga', '25'),
      kind: ServiceKind.GROUP,
    });
    const visit = () => ({
      ...catalogService('cut', '60'),
      kind: ServiceKind.INDIVIDUAL,
    });
    const groups = [LocationFeature.PEOPLE, LocationFeature.GROUPS];
    const withCategory = (services: object[]) => ({
      categories: [{ id: 'classes', name: 'Занятия', services, bundles: [] }],
      services,
      bundles: [],
    });

    it('opens the schedule at once when there is nothing else to book', async () => {
      const { service } = setup({
        features: groups,
        catalog: withCategory([groupService()]),
      });
      expect(await service.getBookingSetup('l')).toMatchObject({
        hasGroupSessions: true,
        onlyGroupServices: true,
      });
    });

    it('keeps the usual page next to visits', async () => {
      const { service } = setup({
        features: groups,
        catalog: withCategory([groupService(), visit()]),
      });
      expect(await service.getBookingSetup('l')).toMatchObject({
        hasGroupSessions: true,
        onlyGroupServices: false,
      });
    });

    it('sells no group service without the feature, nor shows its empty category', async () => {
      const { service } = setup({ catalog: withCategory([groupService()]) });
      const result = await service.getBookingSetup('l');
      expect(result).toMatchObject({
        hasGroupSessions: false,
        onlyGroupServices: false,
      });
      expect(result.catalog.services).toEqual([]);
      expect(result.catalog.categories).toEqual([]);
    });
  });

  it('reports online booking as unavailable when billing closes it', async () => {
    const { service, location, billing, catalog } = setup({
      isOnlineBookingOpen: false,
    });

    const result = await service.getBookingSetup('location-1');

    expect(location.getBookingSettings).toHaveBeenCalledWith('location-1');
    expect(billing.isOnlineBookingOpen).toHaveBeenCalledWith('brand-1');
    expect(result).toMatchObject({
      catalog,
      staff: [],
      products: [],
      isOnlineBookingAvailable: false,
    });
  });

  it('reports online booking as available when billing keeps it open', async () => {
    const { service } = setup();

    await expect(service.getBookingSetup('location-1')).resolves.toMatchObject({
      isOnlineBookingAvailable: true,
    });
  });

  it.each([true, false])(
    'passes the location "any staff" switch through: %s',
    async (anyStaffEnabled) => {
      const { service } = setup({ anyStaffEnabled });

      await expect(
        service.getBookingSetup('location-1'),
      ).resolves.toMatchObject({ anyStaffEnabled });
    },
  );

  it('prices services from the lowest to the highest staff price', async () => {
    const { pricing, catalog, directory } = pricedSalon();
    const { service } = setup({ pricing, catalog, directory });

    const { prices } = await service.getBookingSetup('location-1');

    const range = (id: string) => {
      const entry = prices.services.get(id)!;
      return [format(entry.priceFrom), format(entry.priceTo)];
    };
    expect(range('cut')).toEqual(['60.00', '80.00']);
    // Nobody performs color: the base price.
    expect(range('color')).toEqual(['90.00', '90.00']);
  });

  it('adds price-list ranges by staff for the cabinet, without surcharges', async () => {
    const { pricing, catalog, directory } = pricedSalon([FRIDAY_EVENING]);
    const { service } = setup({ pricing, catalog, directory });

    const { prices } = await service.getBookingSetup('location-1', {
      listPrices: true,
    });

    const list = (entry: {
      listPriceFrom?: Prisma.Decimal;
      listPriceTo?: Prisma.Decimal;
    }) => [format(entry.listPriceFrom!), format(entry.listPriceTo!)];
    // anna base 60, carl personal 70, boris level 80; the Friday surcharge is left out.
    expect(list(prices.services.get('cut')!)).toEqual(['60.00', '80.00']);
    expect(format(prices.services.get('cut')!.priceTo)).toBe('96.00');
    expect(list(prices.services.get('color')!)).toEqual(['90.00', '90.00']);
    expect(list(prices.bundles.get('sum')!)).toEqual(['150.00', '170.00']);
    expect(list(prices.bundles.get('fixed')!)).toEqual(['120.00', '120.00']);
  });

  it('leaves price-list ranges out of the public setup', async () => {
    const { pricing, catalog, directory } = pricedSalon();
    const { service } = setup({ pricing, catalog, directory });

    const { prices } = await service.getBookingSetup('location-1');

    expect(prices.services.get('cut')?.listPriceFrom).toBeUndefined();
    expect(prices.bundles.get('sum')?.listPriceTo).toBeUndefined();
  });

  describe('promotions (docs/pricing-stage4-api.md)', () => {
    const range = (
      prices: {
        services: ReadonlyMap<
          string,
          { priceFrom: Prisma.Decimal; priceTo: Prisma.Decimal }
        >;
      },
      id: string,
    ) => {
      const entry = prices.services.get(id)!;
      return [format(entry.priceFrom), format(entry.priceTo)];
    };
    const view = {
      id: 'ten',
      publicName: 'Минус 10%',
      publicDescription: null,
      valueType: 'PERCENT',
      value: money('10.00'),
      clientFilter: 'ANY',
      requiresCode: false,
      conditions: ['−10% на все услуги'],
      appliesToAllServices: true,
      targets: [],
    };

    it('"from" includes promotions every online client gets, and the label and list come along', async () => {
      const { pricing, catalog, directory } = pricedSalon([
        promotionRule('ten'),
      ]);
      const { service } = setup({
        pricing,
        catalog,
        directory,
        promotions: [view],
      });
      const setupResult = await service.getBookingSetup('location-1');
      // Anna 60 - 10% = 54, Boris 80 - 10% = 72.
      expect(range(setupResult.prices, 'cut')).toEqual(['54.00', '72.00']);
      expect(setupResult.promotions).toEqual([view]);
      expect(setupResult.prices.services.get('cut')?.promotion).toEqual({
        label: 'Минус 10%',
        promotionIds: ['ten'],
      });
    });

    it.each([
      ['a promo code', { promoCode: 'AUTUMN' }],
      ['new clients', { clientFilter: PromotionClientFilter.NEW }],
      ['a minimum total', { minVisitTotal: 100 }],
      ['a lead time', { maxLeadMinutes: 180 }],
      ['the admin channel only', { channels: [PromotionChannel.ADMIN] }],
    ] as const)(
      '"from" leaves out a promotion with %s',
      async (_name, conditions) => {
        const { pricing, catalog, directory } = pricedSalon([
          promotionRule('ten', {}, { ...conditions } as never),
        ]);
        const { service } = setup({ pricing, catalog, directory });
        const { prices } = await service.getBookingSetup('location-1');
        expect(range(prices, 'cut')).toEqual(['60.00', '80.00']);
      },
    );

    it('a staff-limited promotion lowers only that staff member', async () => {
      const { pricing, catalog, directory } = pricedSalon([
        promotionRule('boris-half', { value: 5000 }, { staffIds: ['boris'] }),
      ]);
      const { service } = setup({ pricing, catalog, directory });
      const { prices } = await service.getBookingSetup('location-1');
      // Boris 80 - 50% = 40 is now the cheapest; Carl 70 the dearest.
      expect(range(prices, 'cut')).toEqual(['40.00', '70.00']);
      expect(
        prices.staffServicePrices
          .get('boris')
          ?.map((item) => [format(item.priceFrom), format(item.priceTo)]),
      ).toEqual([['40.00', '40.00']]);
    });
  });

  it('prices a SUM bundle by its services and a FIXED bundle as one package', async () => {
    const { pricing, catalog, directory } = pricedSalon();
    const { service } = setup({ pricing, catalog, directory });

    const { prices } = await service.getBookingSetup('location-1');

    const range = (id: string) => {
      const entry = prices.bundles.get(id)!;
      return [format(entry.priceFrom), format(entry.priceTo)];
    };
    expect(range('sum')).toEqual(['150.00', '170.00']);
    expect(range('fixed')).toEqual(['120.00', '120.00']);
  });

  it('lists the price of each service a staff member performs', async () => {
    const { pricing, catalog, directory } = pricedSalon();
    const { service } = setup({ pricing, catalog, directory });

    const { prices } = await service.getBookingSetup('location-1');

    const byStaff = (id: string) =>
      prices.staffServicePrices
        .get(id)!
        .map((item) => [
          item.serviceId,
          format(item.priceFrom),
          format(item.priceTo),
        ]);
    expect(byStaff('anna')).toEqual([['cut', '60.00', '60.00']]);
    expect(byStaff('boris')).toEqual([['cut', '80.00', '80.00']]);
    expect(byStaff('carl')).toEqual([['cut', '70.00', '70.00']]);
  });

  describe('with a surcharge inside the online booking window', () => {
    const setupPrices = async (advanceBookingWindowDays?: number) => {
      const { pricing, catalog, directory } = pricedSalon([FRIDAY_EVENING]);
      const { service } = setup({
        pricing,
        catalog,
        directory,
        advanceBookingWindowDays,
      });
      return (await service.getBookingSetup('location-1')).prices;
    };
    const range = (entry: {
      priceFrom: Prisma.Decimal;
      priceTo: Prisma.Decimal;
    }) => [format(entry.priceFrom), format(entry.priceTo)];

    it('widens service ranges by the surcharge', async () => {
      const prices = await setupPrices();
      // anna 60..72, boris 80..96, carl 70..84.
      expect(range(prices.services.get('cut')!)).toEqual(['60.00', '96.00']);
      // Nobody performs color: the base price over the window.
      expect(range(prices.services.get('color')!)).toEqual(['90.00', '108.00']);
    });

    it('gives each staff member a range per service', async () => {
      const prices = await setupPrices();
      expect(
        prices.staffServicePrices.get('boris')!.map((item) => range(item)),
      ).toEqual([['80.00', '96.00']]);
    });

    it('prices bundles over the window', async () => {
      const prices = await setupPrices();
      expect(range(prices.bundles.get('sum')!)).toEqual(['150.00', '204.00']);
      expect(range(prices.bundles.get('fixed')!)).toEqual(['120.00', '144.00']);
    });

    it('ignores a surcharge on a day outside the window', async () => {
      // Monday to Wednesday: Friday is not bookable yet.
      const prices = await setupPrices(3);
      expect(range(prices.services.get('cut')!)).toEqual(['60.00', '80.00']);
      expect(range(prices.bundles.get('fixed')!)).toEqual(['120.00', '120.00']);
    });
  });

  it('falls back to the catalog price for a service the price book lacks', async () => {
    const { catalog, directory } = pricedSalon();
    const { service } = setup({ catalog, directory });

    const { prices } = await service.getBookingSetup('location-1');

    expect(format(prices.services.get('cut')!.priceFrom)).toBe('60.00');
    // A staff price of a service outside the book is not offered.
    expect(prices.staffServicePrices.get('anna')).toEqual([]);
  });
});

describe('BookingSetupService.resolveBookingSelection prices', () => {
  const prices = (staff: { id: string; price: Prisma.Decimal }[]) =>
    Object.fromEntries(
      staff.map((member) => [member.id, format(member.price)]),
    );
  const ranges = (
    staff: { id: string; price: Prisma.Decimal; priceTo: Prisma.Decimal }[],
  ) =>
    Object.fromEntries(
      staff.map((member) => [
        member.id,
        [format(member.price), format(member.priceTo)],
      ]),
    );

  it('gives staff the range over the window without a start, the exact price with one', async () => {
    const { pricing, catalog, directory } = pricedSalon([FRIDAY_EVENING]);
    const scheduling = {
      schedule: vi.fn(async () => ({ items: [], prices: [], promoCode: null })),
    };
    const { service } = setup({
      pricing,
      catalog,
      directory,
      scheduling,
      selection: {
        bundleId: null,
        services: [catalogService('cut', '60')],
        executionMode: BookingExecutionMode.SEQUENTIAL,
      },
    });

    const browsing = await service.resolveBookingSelection('location-1', {
      serviceIds: ['cut'],
    });
    const window = {
      anna: ['60.00', '72.00'],
      boris: ['80.00', '96.00'],
      carl: ['70.00', '84.00'],
    };
    expect(ranges(browsing.availableStaff)).toEqual(window);
    expect(ranges(browsing.staffByService[0].availableStaff)).toEqual(window);

    const friday = await service.resolveBookingSelection('location-1', {
      serviceIds: ['cut'],
      startAt: '2026-11-27T17:00:00',
    });
    expect(ranges(friday.availableStaff)).toEqual({
      anna: ['72.00', '72.00'],
      boris: ['96.00', '96.00'],
      carl: ['84.00', '84.00'],
    });
    const afternoon = await service.resolveBookingSelection('location-1', {
      serviceIds: ['cut'],
      startAt: '2026-11-27T16:00:00',
    });
    expect(ranges(afternoon.staffByService[0].availableStaff).anna).toEqual([
      '60.00',
      '60.00',
    ]);
  });

  it('ranges a FIXED bundle line as its share of the package', async () => {
    const { pricing, catalog } = pricedSalon([FRIDAY_EVENING]);
    const directory = [directoryStaff('anna', ['cut', 'color'])];
    const { service } = setup({ pricing, catalog, directory });

    const result = await service.resolveBookingSelection('location-1', {
      bundleId: 'fixed',
    });

    expect(ranges(result.availableStaff)).toEqual({
      anna: ['120.00', '144.00'],
    });
    // 120 split 60:90 is 48 and 72; +20% gives 57.60 and 86.40.
    expect(
      result.staffByService.map((entry) => ranges(entry.availableStaff).anna),
    ).toEqual([
      ['48.00', '57.60'],
      ['72.00', '86.40'],
    ]);
  });

  it('gives each staff member their price for the selection and for each service', async () => {
    const { pricing, catalog, directory } = pricedSalon();
    const { service } = setup({ pricing, catalog, directory });

    const result = await service.resolveBookingSelection('location-1', {
      serviceIds: ['cut'],
    });

    const expected = { anna: '60.00', boris: '80.00', carl: '70.00' };
    expect(prices(result.availableStaff)).toEqual(expected);
    expect(prices(result.staffByService[0].availableStaff)).toEqual(expected);
    expect(result.totalPrice).toBeNull();
  });

  it('prices an hourly service for the length the guest picked', async () => {
    const pricing = createPricingFacadeStub(
      pricingSnapshot({
        services: { court: 4000 },
        hourly: { court: 60 },
        staff: [pricingStaff('anna')],
      }),
    );
    const court = {
      ...catalogService('court', '40'),
      durationMode: 'RANGE',
      durationMinutes: 60,
      durationMinMinutes: 60,
      durationMaxMinutes: 180,
      durationStepMinutes: 30,
    };
    const { service } = setup({
      pricing,
      catalog: { services: [court], bundles: [] },
      directory: [directoryStaff('anna', ['court'])],
    });

    const result = await service.resolveBookingSelection('location-1', {
      serviceIds: ['court'],
      durations: [{ serviceId: 'court', minutes: 90 }],
    });

    expect(format(result.totalListPrice)).toBe('60.00');
    expect(prices(result.availableStaff)).toEqual({ anna: '60.00' });
    expect(result.totalDuration).toBe(90);
  });

  it('gives every staff member the package price of a FIXED bundle', async () => {
    const { pricing, catalog } = pricedSalon();
    const directory = [
      directoryStaff('anna', ['cut', 'color']),
      directoryStaff('boris', ['cut', 'color']),
    ];
    const { service } = setup({ pricing, catalog, directory });

    const result = await service.resolveBookingSelection('location-1', {
      bundleId: 'fixed',
    });

    expect(prices(result.availableStaff)).toEqual({
      anna: '120.00',
      boris: '120.00',
    });
  });

  it('returns the exact total of the preview when a start time is given', async () => {
    const { pricing, catalog, directory } = pricedSalon();
    const charged = (value: string) => ({
      serviceId: 'cut',
      staffId: 'boris',
      sortOrder: 0,
      startAt: new Date('2026-11-10T10:00:00Z'),
      endAt: new Date('2026-11-10T10:30:00Z'),
      serviceTitle: 'cut',
      serviceDuration: 30,
      basePrice: money('60'),
      staffPrice: money('80'),
      listPrice: money('80'),
      discountTotal: money('0'),
      chargedPrice: money(value),
      customPrice: null,
      priceAdjustments: [],
      staffName: 'boris',
    });
    const scheduling = {
      schedule: vi.fn(async () => ({
        items: [charged('80'), charged('15.50')],
        prices: [],
        promoCode: null,
      })),
    };
    const { service } = setup({
      pricing,
      catalog,
      directory,
      scheduling,
      selection: {
        bundleId: null,
        services: [catalogService('cut', '60')],
        executionMode: BookingExecutionMode.SEQUENTIAL,
      },
    });

    const result = await service.resolveBookingSelection('location-1', {
      serviceIds: ['cut'],
      startAt: '2026-11-10T10:00:00',
    });

    expect(format(result.totalPrice!)).toBe('95.50');
    expect(scheduling.schedule).toHaveBeenCalledWith(
      expect.objectContaining({ staffRule: 'CHEAPER_AND_FREER' }),
    );
  });

  it('prices an empty selection at zero', async () => {
    const { pricing, catalog, directory } = pricedSalon();
    const { service } = setup({ pricing, catalog, directory });

    const result = await service.resolveBookingSelection('location-1', {});

    expect(prices(result.availableStaff)).toEqual({
      anna: '0.00',
      boris: '0.00',
      carl: '0.00',
    });
    expect(result.totalPrice).toBeNull();
  });
});
