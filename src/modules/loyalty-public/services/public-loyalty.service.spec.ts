import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { LoyaltyAccountStatus } from '../../loyalty/enums/loyalty-account-status.enum.js';
import { LoyaltyAccountType } from '../../loyalty/enums/loyalty-account-type.enum.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { ClientBonusView } from '../../loyalty/services/client-bonus-view.service.js';
import { PublicLoyaltyService } from './public-loyalty.service.js';

const now = new Date('2026-12-03T10:00:00.000Z');

function account(
  overrides: Partial<LoyaltyAccountWithLocations> = {},
): LoyaltyAccountWithLocations {
  return {
    id: 'account-1',
    brandId: 'brand-1',
    type: LoyaltyAccountType.CERTIFICATE,
    status: LoyaltyAccountStatus.ACTIVE,
    code: 'K7M4QX2',
    name: 'Подарок',
    initialAmount: new Prisma.Decimal('100.00'),
    balance: new Prisma.Decimal('40.00'),
    currency: 'BYN',
    validUntil: new Date('2027-05-12T00:00:00.000Z'),
    timezone: 'Europe/Minsk',
    forServices: true,
    forProducts: false,
    terms: 'Порядок погашения',
    allLocations: true,
    locations: [],
    ...overrides,
  } as LoyaltyAccountWithLocations;
}

function location(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `Филиал ${id}`,
    city: 'Минск',
    addressLine: 'пр. Независимости, 1',
    phone: '+375291112233',
    bookingVisibility: 'PUBLIC',
    timezone: 'Europe/Minsk',
    currency: 'BYN',
    ...overrides,
  };
}

function setup() {
  const loyalty = {
    findByPublicToken: vi.fn(),
    findUsableForClient: vi.fn().mockResolvedValue([]),
    formatCode: vi.fn((code: string) => `${code.slice(0, 3)}-${code.slice(3)}`),
    isExpiringSoon: vi.fn().mockReturnValue(false),
    isValidAtLocation: vi.fn().mockReturnValue(true),
    accountDay: vi.fn().mockReturnValue('2026-12-03'),
  };
  const locations = {
    getBookingSettings: vi.fn().mockResolvedValue({ brandId: 'brand-1' }),
    listByBrand: vi.fn().mockResolvedValue([location('l1'), location('l2')]),
  };
  const brands = {
    findPublicProfile: vi.fn().mockResolvedValue({
      id: 'brand-1',
      name: 'Салон',
      logoFile: {
        id: 'file-1',
        fileName: 'logo.png',
        url: 'https://cdn/logo.png',
      },
    }),
  };
  const bookingPages = {
    pathsByLocation: vi
      .fn()
      .mockResolvedValue(new Map([['l1', { pageId: 'p1', path: 'salon' }]])),
  };
  const clients = { findByPhoneForBooking: vi.fn() };
  const phoneTokens = { resolve: vi.fn().mockResolvedValue('+375291112233') };
  const abonements = { usableForClient: vi.fn().mockResolvedValue([]) };
  const bonusProgram = { find: vi.fn().mockResolvedValue(null) };
  const bonusLedger = { bonusTimelineOf: vi.fn().mockResolvedValue(null) };
  const service = new PublicLoyaltyService(
    loyalty as unknown as LoyaltyFacade,
    abonements as never,
    locations as never,
    brands as never,
    bookingPages as never,
    clients as never,
    phoneTokens as never,
    new ClientBonusView(
      bonusProgram as never,
      bonusLedger as never,
      locations as never,
    ),
  );
  return {
    service,
    loyalty,
    abonements,
    locations,
    brands,
    bookingPages,
    clients,
    phoneTokens,
    bonusProgram,
    bonusLedger,
  };
}

async function rejection(promise: Promise<unknown>): Promise<AppException> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppException);
  return error as AppException;
}

describe('PublicLoyaltyService.me', () => {
  it('lists the usable certificates of the brand client with the confirmed phone, with hyphened codes', async () => {
    vi.useFakeTimers({ now: new Date('2027-05-01T10:00:00Z'), toFake: ['Date'] });
    onTestFinished(() => void vi.useRealTimers());
    const { service, loyalty, clients, locations } = setup();
    clients.findByPhoneForBooking.mockResolvedValue({ id: 'client-1' });
    loyalty.findUsableForClient.mockResolvedValue([
      account({ code: 'K7M4QX2' }),
    ]);

    const me = await service.me('l1', 'token');

    expect(locations.getBookingSettings).toHaveBeenCalledWith('l1');
    expect(clients.findByPhoneForBooking).toHaveBeenCalledWith(
      'brand-1',
      '+375291112233',
    );
    expect(loyalty.findUsableForClient).toHaveBeenCalledWith(
      'brand-1',
      'client-1',
      ['l1'],
    );
    expect(me).toEqual({
      certificates: [
        {
          code: 'K7M-4QX2',
          name: 'Подарок',
          balance: '40.00',
          initialAmount: '100.00',
          currency: 'BYN',
          validUntil: '2027-05-12',
          expiringSoon: true,
        },
      ],
      abonements: [],
      bonus: null,
      level: null,
    });
  });

  it('lists the abonements that work at the location next to the certificates', async () => {
    const { service, abonements, clients } = setup();
    clients.findByPhoneForBooking.mockResolvedValue({ id: 'client-1' });
    const massage = {
      name: 'Массаж спины x10',
      remaining: 5,
      total: 10,
      validUntil: '2027-05-24',
      frozenUntil: null,
      services: ['Массаж спины'],
    };
    abonements.usableForClient.mockResolvedValue([
      { ...massage, reserved: 2, locationIds: ['l1'] },
    ]);

    const me = await service.me('l1', 'token');

    expect(abonements.usableForClient).toHaveBeenCalledWith(
      'brand-1',
      'client-1',
      ['l1'],
    );
    expect(me.abonements).toEqual([massage]);
  });

  it('reads no abonements for a phone nobody in the brand has', async () => {
    const { service, abonements, clients } = setup();
    clients.findByPhoneForBooking.mockResolvedValue(null);

    await service.me('l1', 'token');

    expect(abonements.usableForClient).not.toHaveBeenCalled();
  });

  it('answers an empty list when nobody in the brand has this phone', async () => {
    const { service, loyalty, clients } = setup();
    clients.findByPhoneForBooking.mockResolvedValue(null);

    await expect(service.me('l1', 'token')).resolves.toEqual({
      certificates: [],
      abonements: [],
      bonus: null,
      level: null,
    });
    expect(loyalty.findUsableForClient).not.toHaveBeenCalled();
  });

  it('shows nothing of a client without usable certificates', async () => {
    const { service, clients } = setup();
    clients.findByPhoneForBooking.mockResolvedValue({ id: 'client-1' });

    await expect(service.me('l1', 'token')).resolves.toEqual({
      certificates: [],
      abonements: [],
      bonus: null,
      level: null,
    });
  });

  it('shows the bonuses and the level of an enabled program', async () => {
    const { service, clients, bonusProgram, bonusLedger } = setup();
    clients.findByPhoneForBooking.mockResolvedValue({ id: 'client-1' });
    const level = (id: string, sortOrder: number) => ({
      id,
      sortOrder,
      name: id === 'gold' ? 'Золото' : 'Базовый',
      rewardType: 'DISCOUNT',
      servicesPercent: new Prisma.Decimal(id === 'gold' ? 10 : 0),
      productsPercent: new Prisma.Decimal(0),
    });
    bonusProgram.find.mockResolvedValue({
      enabled: true,
      enabledAt: new Date('2026-01-01T00:00:00.000Z'),
      expiryDays: 180,
      levels: [level('base', 0), level('gold', 1)],
    });
    bonusLedger.bonusTimelineOf.mockResolvedValue({
      balance: 120,
      levelId: 'gold',
      levelReviewOn: new Date('2027-03-14T00:00:00.000Z'),
      lastActivityOn: new Date('2026-12-01T00:00:00.000Z'),
      createdAt: new Date('2026-02-01T09:00:00.000Z'),
    });

    const me = await service.me('l1', 'token');

    expect(me.bonus).toEqual({ balance: 120, burnOn: '2027-05-30' });
    expect(me.level).toEqual({
      name: 'Золото',
      rewardType: 'DISCOUNT',
      servicesPercent: '10.00',
      productsPercent: '0.00',
      reviewOn: '2027-03-14',
    });
  });

  it('opens nothing without a valid phone token', async () => {
    const { service, phoneTokens, clients } = setup();
    phoneTokens.resolve.mockRejectedValue(
      new AppException(
        { code: 'PHONE_TOKEN_INVALID', message: 'invalid' },
        HttpStatus.UNAUTHORIZED,
      ),
    );

    const error = await rejection(service.me('l1', undefined));

    expect(error.errorCode).toBe('PHONE_TOKEN_INVALID');
    expect(error.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
    expect(phoneTokens.resolve).toHaveBeenCalledWith(undefined, 'brand-1');
    expect(clients.findByPhoneForBooking).not.toHaveBeenCalled();
  });

  it('looks the client up in the brand of the location, never in another', async () => {
    const { service, locations, clients } = setup();
    locations.getBookingSettings.mockResolvedValue({ brandId: 'brand-2' });
    clients.findByPhoneForBooking.mockResolvedValue(null);

    await service.me('l9', 'token');

    expect(clients.findByPhoneForBooking).toHaveBeenCalledWith(
      'brand-2',
      '+375291112233',
    );
  });
});

describe('PublicLoyaltyService.page', () => {
  it('shows the certificate with its brand and where it is valid', async () => {
    const { service, loyalty } = setup();
    loyalty.findByPublicToken.mockResolvedValue(account());

    const page = await service.page('Ab3dE7kQ9z', now);

    expect(page).toMatchObject({
      code: 'K7M-4QX2',
      name: 'Подарок',
      status: 'ACTIVE',
      expiringSoon: false,
      initialAmount: '100.00',
      balance: '40.00',
      currency: 'BYN',
      validUntil: '2027-05-12',
      forServices: true,
      forProducts: false,
      terms: 'Порядок погашения',
      brand: {
        name: 'Салон',
        logo: { id: 'file-1', name: 'logo.png', url: 'https://cdn/logo.png' },
      },
    });
    expect(page.locations).toEqual([
      expect.objectContaining({ id: 'l1', bookingPagePath: 'salon' }),
      expect.objectContaining({ id: 'l2', bookingPagePath: null }),
    ]);
  });

  it('lists only the locations where the certificate is valid', async () => {
    const { service, loyalty, bookingPages } = setup();
    loyalty.findByPublicToken.mockResolvedValue(account());
    loyalty.isValidAtLocation.mockImplementation(
      (_account: unknown, locationId: string) => locationId === 'l2',
    );

    const page = await service.page('Ab3dE7kQ9z', now);

    expect(page.locations.map((item) => item.id)).toEqual(['l2']);
    expect(bookingPages.pathsByLocation).toHaveBeenCalledWith(['l2']);
  });

  it('gives no booking page to a location that takes no public bookings', async () => {
    const { service, loyalty, locations, bookingPages } = setup();
    loyalty.findByPublicToken.mockResolvedValue(account());
    locations.listByBrand.mockResolvedValue([
      location('l1', { bookingVisibility: 'PRIVATE' }),
    ]);
    bookingPages.pathsByLocation.mockResolvedValue(new Map());

    const page = await service.page('Ab3dE7kQ9z', now);

    expect(bookingPages.pathsByLocation).toHaveBeenCalledWith([]);
    expect(page.locations[0].bookingPagePath).toBeNull();
  });

  it('shows EXPIRED once the last day has passed, before the hourly job runs', async () => {
    const { service, loyalty } = setup();
    loyalty.findByPublicToken.mockResolvedValue(
      account({ validUntil: new Date('2026-12-02T00:00:00.000Z') }),
    );

    expect((await service.page('Ab3dE7kQ9z', now)).status).toBe(
      LoyaltyAccountStatus.EXPIRED,
    );
  });

  it('keeps the stored status of a voided certificate', async () => {
    const { service, loyalty } = setup();
    loyalty.findByPublicToken.mockResolvedValue(
      account({ status: LoyaltyAccountStatus.VOIDED }),
    );

    expect((await service.page('Ab3dE7kQ9z', now)).status).toBe(
      LoyaltyAccountStatus.VOIDED,
    );
  });

  it('answers 404 CERTIFICATE_NOT_FOUND for an unknown token', async () => {
    const { service, loyalty } = setup();
    loyalty.findByPublicToken.mockResolvedValue(null);

    const error = await rejection(service.page('nope', now));

    expect(error.errorCode).toBe('CERTIFICATE_NOT_FOUND');
    expect(error.getStatus()).toBe(HttpStatus.NOT_FOUND);
  });
});
