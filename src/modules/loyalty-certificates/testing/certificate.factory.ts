import { LoyaltyAccountStatus, LoyaltyAccountType, Prisma } from '@prisma/client';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { Sold } from '../../loyalty/interfaces/sold.interface.js';
import { CertificateRow } from '../interfaces/certificate-row.interface.js';

export const d = (value: string) => new Prisma.Decimal(value);

/** A certificate account as the ledger holds it. */
export function certificateAccount(
  overrides: Partial<Sold<LoyaltyAccountWithLocations>> = {},
): Sold<LoyaltyAccountWithLocations> {
  return {
    id: 'a1',
    brandId: 'brand',
    type: LoyaltyAccountType.CERTIFICATE,
    status: LoyaltyAccountStatus.ACTIVE,
    clientId: null,
    clientLinkedAt: null,
    templateId: 't1',
    code: 'K7M4QX2',
    serialNumber: 124,
    publicToken: 'Ab3dE7kQ9z',
    name: 'Подарок 50',
    initialAmount: d('50.00'),
    balance: d('35.00'),
    currency: 'BYN',
    validUntil: new Date('2026-12-10T00:00:00Z'),
    timezone: 'Europe/Minsk',
    forServices: true,
    forProducts: true,
    allLocations: true,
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
    createdAt: new Date('2026-06-10T10:00:00Z'),
    updatedAt: new Date('2026-06-10T10:00:00Z'),
    locations: [],
    ...overrides,
  };
}

/** A list row: the account with its client and sale location. */
export function certificateRow(
  overrides: Partial<CertificateRow> = {},
): CertificateRow {
  return {
    ...certificateAccount(),
    client: {
      id: 'c1',
      firstName: 'Анна',
      lastName: 'Смирнова',
      phone: '+375291112233',
      email: 'anna@example.test',
    },
    soldLocation: { id: 'l1', name: 'Центр' },
    ...overrides,
  };
}
