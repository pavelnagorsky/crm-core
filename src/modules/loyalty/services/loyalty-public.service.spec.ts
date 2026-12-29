import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { activeTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { PublicCertificateStatus } from '../enums/public-certificate-status.enum.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyAccountsService } from './loyalty-accounts.service.js';
import { LoyaltyPublicService } from './loyalty-public.service.js';

const now = new Date('2026-12-03T10:00:00.000Z');
const here = 'location-here';

function account(
  overrides: Partial<LoyaltyAccountWithLocations> = {},
): LoyaltyAccountWithLocations {
  return {
    id: 'account-1',
    brandId: 'brand-1',
    type: LoyaltyAccountType.CERTIFICATE,
    status: LoyaltyAccountStatus.ACTIVE,
    clientId: 'client-1',
    code: 'K7M4QX2',
    name: 'Подарок',
    initialAmount: new Prisma.Decimal('100.00'),
    balance: new Prisma.Decimal('40.00'),
    currency: 'BYN',
    validUntil: new Date('2027-05-24T00:00:00.000Z'),
    timezone: 'Europe/Minsk',
    allLocations: true,
    locations: [],
    issuedAt: new Date('2026-11-25T10:00:00.000Z'),
    ...overrides,
  } as LoyaltyAccountWithLocations;
}

function setup(found: LoyaltyAccountWithLocations | null = account()) {
  const accounts = {
    findByCode: vi.fn().mockResolvedValue(found),
  };
  const db = { loyaltyAccount: { findMany: vi.fn().mockResolvedValue([]) } };
  const locations = {
    getBookingSettings: vi.fn().mockResolvedValue({ brandId: 'brand-1' }),
  };
  const service = new LoyaltyPublicService(
    testDb(db),
    accounts as unknown as LoyaltyAccountsService,
    locations as never,
  );
  return { service, accounts, db, locations };
}

async function rejection(promise: Promise<unknown>): Promise<AppException> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppException);
  return error as AppException;
}

describe('LoyaltyPublicService.check', () => {
  it('looks the code up in the brand of the location', async () => {
    const { service, accounts, locations } = setup();

    await service.check(here, 'k7m-4qx2', now);

    expect(locations.getBookingSettings).toHaveBeenCalledWith(here);
    expect(accounts.findByCode).toHaveBeenCalledWith('brand-1', 'k7m-4qx2');
  });

  it('is ACTIVE for a certificate that can be spent here', async () => {
    const { service } = setup();

    const check = await service.check(here, 'K7M4QX2', now);

    expect(check.status).toBe(PublicCertificateStatus.ACTIVE);
    expect(check.account.balance.toFixed(2)).toBe('40.00');
  });

  it.each([
    [{ status: LoyaltyAccountStatus.VOIDED }, PublicCertificateStatus.VOIDED],
    [{ status: LoyaltyAccountStatus.EXPIRED }, PublicCertificateStatus.EXPIRED],
    [
      { validUntil: new Date('2026-12-02T00:00:00.000Z') },
      PublicCertificateStatus.EXPIRED,
    ],
    [
      {
        status: LoyaltyAccountStatus.USED,
        balance: new Prisma.Decimal(0),
      },
      PublicCertificateStatus.USED,
    ],
    [
      { allLocations: false, locations: [{ locationId: 'another' }] },
      PublicCertificateStatus.WRONG_LOCATION,
    ],
  ])('names the status of %j', async (overrides, status) => {
    const { service } = setup(account(overrides));

    expect((await service.check(here, 'K7M4QX2', now)).status).toBe(status);
  });

  it('judges the last day by the zone of the certificate, not of the server', async () => {
    // 2026-12-03T22:30Z is already 4 December 01:30 in Minsk: the last day 3 December is over.
    const { service } = setup(
      account({ validUntil: new Date('2026-12-03T00:00:00.000Z') }),
    );

    expect(
      (
        await service.check(
          here,
          'K7M4QX2',
          new Date('2026-12-03T20:59:00.000Z'),
        )
      ).status,
    ).toBe(PublicCertificateStatus.ACTIVE);
    expect(
      (
        await service.check(
          here,
          'K7M4QX2',
          new Date('2026-12-03T21:00:00.000Z'),
        )
      ).status,
    ).toBe(PublicCertificateStatus.EXPIRED);
  });

  it('answers 404 CERTIFICATE_NOT_FOUND for an unknown code or a code of another brand', async () => {
    const { service } = setup(null);

    const error = await rejection(service.check(here, 'ZZZ-ZZZZ', now));

    expect(error.errorCode).toBe('CERTIFICATE_NOT_FOUND');
    expect(error.getStatus()).toBe(HttpStatus.NOT_FOUND);
  });
});

describe('LoyaltyPublicService.assertUsableForBooking', () => {
  it('returns the stored form of the code of an ACTIVE certificate', async () => {
    const { service } = setup(account({ code: 'K7M4QX2' }));

    await expect(
      service.assertUsableForBooking(here, ' k7m-4qx2 ', now),
    ).resolves.toBe('K7M4QX2');
  });

  it('reads inside the transaction it is given', async () => {
    const { service, accounts } = setup();
    const tx = {};
    let readIn: unknown;
    accounts.findByCode.mockImplementation(async () => {
      readIn = activeTransaction()?.client;
      return account();
    });

    await inTransaction(tx, () =>
      service.assertUsableForBooking(here, 'K7M4QX2', now),
    );

    expect(accounts.findByCode).toHaveBeenCalledWith('brand-1', 'K7M4QX2');
    expect(readIn).toBe(tx);
  });

  it.each([
    [{ status: LoyaltyAccountStatus.VOIDED }, 'VOIDED'],
    [{ status: LoyaltyAccountStatus.EXPIRED }, 'EXPIRED'],
    [{ validUntil: new Date('2026-12-02T00:00:00.000Z') }, 'EXPIRED'],
    [
      { status: LoyaltyAccountStatus.USED, balance: new Prisma.Decimal(0) },
      'USED',
    ],
    [
      { allLocations: false, locations: [{ locationId: 'another' }] },
      'WRONG_LOCATION',
    ],
  ])(
    'answers 409 CERTIFICATE_NOT_USABLE with the status for %j',
    async (overrides, status) => {
      const { service } = setup(account(overrides));

      const error = await rejection(
        service.assertUsableForBooking(here, 'K7M4QX2', now),
      );

      expect(error.errorCode).toBe('CERTIFICATE_NOT_USABLE');
      expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
      expect(error.payload).toEqual({ status });
    },
  );

  it('answers 409 with NOT_FOUND for a code that is no certificate of the brand', async () => {
    const { service } = setup(null);

    const error = await rejection(
      service.assertUsableForBooking(here, 'nonsense', now),
    );

    expect(error.errorCode).toBe('CERTIFICATE_NOT_USABLE');
    expect(error.payload).toEqual({ status: 'NOT_FOUND' });
  });

  it('refuses a certificate that became VOIDED between the check and the booking', async () => {
    const { service, accounts } = setup(account());
    await service.assertUsableForBooking(here, 'K7M4QX2', now);
    accounts.findByCode.mockResolvedValue(
      account({ status: LoyaltyAccountStatus.VOIDED }),
    );

    const error = await rejection(
      service.assertUsableForBooking(here, 'K7M4QX2', now),
    );

    expect(error.payload).toEqual({ status: 'VOIDED' });
  });
});

describe('LoyaltyPublicService.usableForClient', () => {
  it('asks for the active certificates of the client, soonest expiry first', async () => {
    const { service, db } = setup();

    await service.usableForClient('brand-1', 'client-1', [here], now);

    expect(db.loyaltyAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          brandId: 'brand-1',
          clientId: 'client-1',
          type: LoyaltyAccountType.CERTIFICATE,
          status: LoyaltyAccountStatus.ACTIVE,
        },
        orderBy: [{ validUntil: 'asc' }, { issuedAt: 'asc' }],
      }),
    );
  });

  it('keeps only certificates valid at the location and not past their last day', async () => {
    const { service, db } = setup();
    const fits = account({ id: 'fits' });
    const elsewhere = account({
      id: 'elsewhere',
      allLocations: false,
      locations: [{ locationId: 'another' }],
    });
    const pastDay = account({
      id: 'past-day',
      validUntil: new Date('2026-12-02T00:00:00.000Z'),
    });
    const listed = account({
      id: 'listed',
      allLocations: false,
      locations: [{ locationId: here }],
    });
    db.loyaltyAccount.findMany.mockResolvedValue([
      fits,
      elsewhere,
      pastDay,
      listed,
    ]);

    const usable = await service.usableForClient(
      'brand-1',
      'client-1',
      [here],
      now,
    );

    expect(usable.map((item) => item.id)).toEqual(['fits', 'listed']);
  });
});
