import {
  AbonementCounterMode,
  AbonementStartMode,
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  Prisma,
  ValidityUnit,
} from '@prisma/client';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { Sold } from '../../loyalty/interfaces/sold.interface.js';
import { AbonementRow } from '../interfaces/abonement-row.interface.js';

export const d = (value: string) => new Prisma.Decimal(value);

/** An abonement account as the ledger holds it: 10 visits for 450, started 1 Dec. */
export function abonementAccount(
  overrides: Partial<Sold<LoyaltyAccountWithLocations>> = {},
): Sold<LoyaltyAccountWithLocations> {
  return {
    id: 'a1',
    brandId: 'brand',
    type: LoyaltyAccountType.ABONEMENT,
    status: LoyaltyAccountStatus.ACTIVE,
    clientId: 'c1',
    clientLinkedAt: new Date('2026-12-01T10:00:00Z'),
    templateId: null,
    code: null,
    serialNumber: 31,
    publicToken: null,
    name: 'Массаж спины ×10',
    initialAmount: d('10'),
    balance: d('10'),
    currency: 'BYN',
    validUntil: new Date('2027-01-30T00:00:00Z'),
    timezone: 'Europe/Minsk',
    forServices: null,
    forProducts: null,
    allLocations: null,
    terms: null,
    soldLocationId: 'l1',
    orderId: 'o1',
    orderItemId: 'oi1',
    sellerStaffId: 's1',
    issuedAt: new Date('2026-12-01T10:00:00Z'),
    voidedAt: null,
    voidReason: null,
    expiringNoticeFor: null,
    expiryReminderSentAt: null,
    levelId: null,
    levelReachedOn: null,
    levelReviewOn: null,
    lastActivityOn: null,
    levelNoticeFor: null,
    createdAt: new Date('2026-12-01T10:00:00Z'),
    updatedAt: new Date('2026-12-01T10:00:00Z'),
    locations: [],
    ...overrides,
  };
}

/** A list row of the abonement: one shared counter. */
export function abonementRow(
  overrides: Partial<AbonementRow> = {},
): AbonementRow {
  const account = abonementAccount();
  return {
    ...account,
    client: { id: 'c1', firstName: 'Анна', lastName: 'Смирнова', phone: '+375291112233' },
    soldLocation: { id: 'l1', name: 'Центр' },
    abonement: {
      accountId: account.id,
      templateId: 't1',
      counterMode: AbonementCounterMode.SHARED,
      price: d('450.00'),
      startMode: AbonementStartMode.ON_SALE,
      startDeadline: null,
      validFrom: new Date('2026-12-01T00:00:00Z'),
      validityValue: 2,
      validityUnit: ValidityUnit.MONTH,
      freezeMaxTimes: 2,
      freezeMaxDays: 30,
      valueLeft: d('450.00'),
      template: { id: 't1', name: 'Массаж спины ×10' },
    },
    counters: [
      {
        id: 'k1',
        accountId: account.id,
        templateLineId: 'line1',
        title: 'Массаж спины ×10',
        initialVisits: 10,
        balance: 10,
        visitPrice: d('45.00'),
        sortOrder: 0,
      },
    ],
    freezes: [],
    ...overrides,
  };
}
