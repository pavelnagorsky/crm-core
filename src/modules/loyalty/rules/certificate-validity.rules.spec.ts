import { CertificateValidityUnit } from '../enums/certificate-validity-unit.enum.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import {
  certificateEntryDate,
  certificateExpiryDate,
  certificateValidUntil,
  isCertificateExpiringSoon,
  isPastValidity,
  isPastValidityAt,
} from './certificate-validity.rules.js';

const MINSK = 'Europe/Minsk';
const { DAY, MONTH } = CertificateValidityUnit;

describe('certificateValidUntil', () => {
  it.each([
    // contract example: sale 25.11.2026 for 6 months is valid until 24.05.2027
    ['2026-11-25T09:00:00Z', MINSK, 6, MONTH, '2027-05-24'],
    ['2026-01-01T09:00:00Z', MINSK, 1, MONTH, '2026-01-31'],
    ['2026-01-01T09:00:00Z', MINSK, 12, MONTH, '2026-12-31'],
    ['2026-01-31T09:00:00Z', MINSK, 1, MONTH, '2026-02-27'],
    ['2026-08-31T09:00:00Z', MINSK, 6, MONTH, '2027-02-27'],
    ['2026-09-01T09:00:00Z', MINSK, 6, MONTH, '2027-02-28'],
    ['2027-08-31T09:00:00Z', MINSK, 6, MONTH, '2028-02-28'],
    ['2028-02-29T09:00:00Z', MINSK, 12, MONTH, '2029-02-27'],
    ['2026-03-31T09:00:00Z', MINSK, 36, MONTH, '2029-03-30'],
    ['2026-11-25T09:00:00Z', MINSK, 1, DAY, '2026-11-25'],
    ['2026-11-25T09:00:00Z', MINSK, 30, DAY, '2026-12-24'],
    ['2026-12-31T09:00:00Z', MINSK, 1095, DAY, '2029-12-29'],
  ] as const)(
    'sale at %s (%s) for %i %s is valid until %s',
    (issuedAt, timezone, value, unit, expected) => {
      expect(
        certificateValidUntil(new Date(issuedAt), timezone, value, unit),
      ).toBe(expected);
    },
  );

  it('counts from the sale day in the location zone, not in UTC', () => {
    // 23:30 UTC on 30.11 is already 01.12 in Minsk (+3) ...
    expect(
      certificateValidUntil(new Date('2026-11-30T23:30:00Z'), MINSK, 1, MONTH),
    ).toBe('2026-12-31');
    // ... and still 30.11 in New York (-5).
    expect(
      certificateValidUntil(
        new Date('2026-11-30T23:30:00Z'),
        'America/New_York',
        1,
        MONTH,
      ),
    ).toBe('2026-12-29');
    // 01.12 08:00 in Auckland (+13) is 30.11 19:00 UTC.
    expect(
      certificateValidUntil(
        new Date('2026-11-30T19:00:00Z'),
        'Pacific/Auckland',
        10,
        DAY,
      ),
    ).toBe('2026-12-10');
  });

  it('does not move across a DST change', () => {
    expect(
      certificateValidUntil(
        new Date('2026-03-01T12:00:00Z'),
        'Europe/Berlin',
        1,
        MONTH,
      ),
    ).toBe('2026-03-31');
    expect(
      certificateValidUntil(
        new Date('2026-10-20T12:00:00Z'),
        'Europe/Berlin',
        10,
        DAY,
      ),
    ).toBe('2026-10-29');
  });
});

describe('validity checks', () => {
  const validUntil = new Date('2026-12-10T00:00:00Z');

  it('treats the last day as valid', () => {
    expect(isPastValidity(validUntil, '2026-12-10')).toBe(false);
    expect(isPastValidity(validUntil, '2026-12-11')).toBe(true);
  });

  it('marks ACTIVE certificates ending within 14 days in their zone', () => {
    const account = {
      status: LoyaltyAccountStatus.ACTIVE,
      validUntil,
      timezone: MINSK,
    };
    // 26.11 in Minsk: 26.11 + 14 = 10.12
    expect(
      isCertificateExpiringSoon(account, new Date('2026-11-26T10:00:00Z')),
    ).toBe(true);
    // 25.11 22:00 UTC is 26.11 01:00 in Minsk
    expect(
      isCertificateExpiringSoon(account, new Date('2026-11-25T22:00:00Z')),
    ).toBe(true);
    expect(
      isCertificateExpiringSoon(account, new Date('2026-11-25T10:00:00Z')),
    ).toBe(false);
    expect(
      isCertificateExpiringSoon(
        { ...account, status: LoyaltyAccountStatus.USED },
        new Date('2026-12-01T10:00:00Z'),
      ),
    ).toBe(false);
  });
});

describe('journal dates', () => {
  const issuedAt = new Date('2026-11-25T09:00:00Z');

  it('dates a line before the sale at the sale', () => {
    expect(
      certificateEntryDate({ issuedAt }, new Date('2026-11-01T10:00:00Z')),
    ).toEqual(issuedAt);
    const later = new Date('2026-11-26T10:00:00Z');
    expect(certificateEntryDate({ issuedAt }, later)).toEqual(later);
  });

  it('dates the expiry at the day after, or at the latest line when that is later', () => {
    const dayAfter = new Date('2027-05-24T21:00:00Z');
    expect(certificateExpiryDate(dayAfter, null)).toEqual(dayAfter);
    expect(
      certificateExpiryDate(dayAfter, new Date('2027-05-01T10:00:00Z')),
    ).toEqual(dayAfter);
    const refund = new Date('2027-06-10T10:00:00Z');
    expect(certificateExpiryDate(dayAfter, refund)).toEqual(refund);
  });

  it('tells a moment after the last valid day in the account zone', () => {
    const account = {
      validUntil: new Date('2027-05-24T00:00:00Z'),
      timezone: MINSK,
    };
    // 23:30 of the last day in Minsk is still valid; 00:30 of the next one is not.
    expect(isPastValidityAt(account, new Date('2027-05-24T20:30:00Z'))).toBe(false);
    expect(isPastValidityAt(account, new Date('2027-05-24T21:30:00Z'))).toBe(true);
  });
});
