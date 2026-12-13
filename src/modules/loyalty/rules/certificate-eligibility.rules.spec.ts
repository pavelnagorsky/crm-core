import { Prisma } from '@prisma/client';
import { CertificateUnusableReason } from '../enums/certificate-unusable-reason.enum.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import {
  certificateRedeemIneligibility,
  certificateUnusableReason,
} from './certificate-eligibility.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

function account(
  overrides: Partial<LoyaltyAccountWithLocations> = {},
): LoyaltyAccountWithLocations {
  return {
    id: 'a1',
    brandId: 'brand',
    type: LoyaltyAccountType.CERTIFICATE,
    status: LoyaltyAccountStatus.ACTIVE,
    clientId: null,
    clientLinkedAt: null,
    templateId: 't1',
    code: 'K7M4QX2',
    serialNumber: 1,
    publicToken: 'Ab3dE7kQ9z',
    name: 'Подарок',
    initialAmount: d('100.00'),
    balance: d('40.00'),
    currency: 'BYN',
    validUntil: new Date('2026-12-10T00:00:00Z'),
    timezone: 'Europe/Minsk',
    forServices: true,
    forProducts: true,
    allLocations: false,
    terms: 'terms',
    soldLocationId: 'l1',
    orderId: 'o1',
    orderItemId: 'oi1',
    sellerStaffId: null,
    issuedAt: new Date('2026-06-10T10:00:00Z'),
    voidedAt: null,
    voidReason: null,
    expiringNoticeFor: null,
    expiryReminderSentAt: null,
    levelId: null,
    levelReachedOn: null,
    levelReviewOn: null,
    lastActivityOn: null,
    levelNoticeFor: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    locations: [{ locationId: 'l1' }, { locationId: 'l2' }],
    ...overrides,
  };
}

const check = {
  brandId: 'brand',
  locationId: 'l2',
  payDay: '2026-12-10',
  amount: d('40.00'),
};

const code = (a: LoyaltyAccountWithLocations | null, overrides = {}) =>
  certificateRedeemIneligibility(a, { ...check, ...overrides });

describe('certificateRedeemIneligibility', () => {
  it('lets a valid certificate pay up to its balance on its last day', () => {
    expect(code(account())).toBeNull();
  });

  it('answers in the contract order with the responseValue', () => {
    expect(code(null)?.error.code).toBe('CERTIFICATE_NOT_FOUND');
    expect(code(account({ brandId: 'other' }))?.error.code).toBe(
      'CERTIFICATE_NOT_FOUND',
    );
    expect(
      code(account({ status: LoyaltyAccountStatus.VOIDED }), { locationId: 'x' })
        ?.error.code,
    ).toBe('CERTIFICATE_VOIDED');
    expect(code(account(), { payDay: '2026-12-11' })).toMatchObject({
      error: { code: 'CERTIFICATE_EXPIRED' },
      responseValue: { accountId: 'a1', validUntil: '2026-12-10' },
    });
    expect(
      code(account({ status: LoyaltyAccountStatus.EXPIRED }), {
        payDay: '2026-12-01',
      })?.error.code,
    ).toBe('CERTIFICATE_EXPIRED');
    expect(code(account(), { locationId: 'l3' })?.error.code).toBe(
      'CERTIFICATE_WRONG_LOCATION',
    );
    expect(code(account({ allLocations: true, locations: [] }), { locationId: 'l3' })).toBeNull();
    expect(code(account(), { amount: d('40.01') })).toMatchObject({
      error: { code: 'CERTIFICATE_BALANCE_EXCEEDED' },
      responseValue: { accountId: 'a1', balance: '40.00' },
    });
  });
});

describe('certificateUnusableReason', () => {
  it('names why a found certificate cannot pay', () => {
    expect(certificateUnusableReason(account(), 'l1', '2026-12-10')).toBeNull();
    expect(
      certificateUnusableReason(
        account({ status: LoyaltyAccountStatus.VOIDED }),
        'l1',
        '2026-12-10',
      ),
    ).toBe(CertificateUnusableReason.VOIDED);
    expect(certificateUnusableReason(account(), 'l1', '2026-12-11')).toBe(
      CertificateUnusableReason.EXPIRED,
    );
    expect(
      certificateUnusableReason(
        account({ status: LoyaltyAccountStatus.USED, balance: d('0') }),
        'l1',
        '2026-12-10',
      ),
    ).toBe(CertificateUnusableReason.USED);
    expect(certificateUnusableReason(account(), 'l3', '2026-12-10')).toBe(
      CertificateUnusableReason.WRONG_LOCATION,
    );
  });
});
