import { PlatformBusinessStage } from '@prisma/client';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { PlatformBusinessOrderBy } from '../enums/platform-business-order-by.enum.js';
import { PlatformContactKind } from '../enums/platform-contact-kind.enum.js';
import { PlatformSubscriptionMark } from '../enums/platform-subscription-mark.enum.js';
import { PlatformBusinessRow } from '../interfaces/platform-business-row.interface.js';
import {
  countBusinesses,
  matchesFilter,
  matchesSearch,
  sortBusinesses,
} from './business-list.js';

const row = (over: object = {}): PlatformBusinessRow =>
  ({
    id: 'a',
    name: 'Салон «Зелёный чай»',
    legalName: 'ООО Лист',
    taxId: '192837465',
    createdAt: new Date('2026-12-01T10:00:00Z'),
    deletedAt: null,
    activity: null,
    stage: PlatformBusinessStage.WORKING,
    profile: null,
    businessType: 'SPA',
    city: 'Минск',
    locations: [{ phone: '+375173334455' }],
    owner: {
      name: 'Анна Ким',
      email: 'anna@example.com',
      phone: '+375291234567',
    },
    contact: { kind: PlatformContactKind.OWNER, value: '+375291234567' },
    subscription: null,
    subscriptionMark: PlatformSubscriptionMark.TRIAL,
    ...over,
  }) as PlatformBusinessRow;

describe('business list', () => {
  it.each([
    'зеленый',
    'ЛИСТ',
    'анна',
    'anna@',
    '+375 29 123',
    '80 29 1234567',
    '8 017 333-44-55',
    '192 837 465',
  ])('finds by %s', (text) => {
    expect(matchesSearch(row(), text)).toBe(true);
  });

  it.each(['кофе', '+375 33 123', '111111111'])('does not by %s', (text) => {
    expect(matchesSearch(row(), text)).toBe(false);
  });

  it('hides test and deleted businesses until asked', () => {
    const test = row({ profile: { isTest: true } });
    const deleted = row({ deletedAt: new Date() });
    expect(matchesFilter(test, {})).toBe(false);
    expect(matchesFilter(test, { includeTest: true })).toBe(true);
    expect(matchesFilter(deleted, {})).toBe(false);
    expect(matchesFilter(deleted, { includeDeleted: true })).toBe(true);
  });

  it('takes an email for no phone', () => {
    expect(matchesFilter(row(), { noPhone: true })).toBe(false);
    expect(matchesFilter(row({ contact: null }), { noPhone: true })).toBe(true);
    expect(
      matchesFilter(
        row({ contact: { kind: PlatformContactKind.OWNER_EMAIL } }),
        { noPhone: true },
      ),
    ).toBe(true);
  });

  it('counts every business in exactly one stage', () => {
    const rows = [
      row(),
      row({ stage: PlatformBusinessStage.QUIET, city: 'Брест' }),
      row({ stage: PlatformBusinessStage.QUIET, businessType: null }),
    ];
    const counts = countBusinesses(rows, {});
    expect(counts.all).toBe(3);
    expect(Object.values(counts.byStage).reduce((a, b) => a + b)).toBe(3);
    expect(counts.cities).toEqual(['Брест', 'Минск']);
    expect(countBusinesses(rows, { businessType: ['SPA'] }).all).toBe(2);
  });

  it.each([OrderDirection.ASC, OrderDirection.DESC])(
    'keeps businesses without a date last, %s',
    (direction) => {
      const active = row({
        id: 'b',
        activity: { lastActivityAt: new Date('2026-12-20T12:00:00Z') },
      });
      expect(
        sortBusinesses(
          [row(), active],
          PlatformBusinessOrderBy.LAST_ACTIVITY_AT,
          direction,
        ).map(({ id }) => id),
      ).toEqual(['b', 'a']);
    },
  );
});
