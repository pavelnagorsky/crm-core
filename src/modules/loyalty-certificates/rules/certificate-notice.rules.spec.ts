import { Prisma } from '@prisma/client';
import {
  certificateAmountLabel,
  certificateDayLabel,
  certificateEmailDayLabel,
  expiringSummary,
  isExpiringNoticeTime,
} from './certificate-notice.rules.js';

describe('certificate notice labels', () => {
  it('writes a whole amount without kopecks and a fractional one with two digits', () => {
    const nb = ' ';
    expect(certificateAmountLabel(new Prisma.Decimal('40'), 'BYN')).toBe(
      `40${nb}BYN`,
    );
    expect(certificateAmountLabel(new Prisma.Decimal('40.5'), 'BYN')).toBe(
      `40,50${nb}BYN`,
    );
    expect(certificateAmountLabel('99999.99', 'BYN')).toBe(
      `99${nb}999,99${nb}BYN`,
    );
    expect(certificateAmountLabel('100000', 'BYN')).toBe(`100${nb}000${nb}BYN`);
  });

  it('writes a day as DD.MM.YYYY', () => {
    expect(certificateDayLabel('2027-05-24')).toBe('24.05.2027');
    expect(certificateDayLabel(new Date('2027-05-24T00:00:00Z'))).toBe(
      '24.05.2027',
    );
  });

  it('writes a day in an email in words', () => {
    expect(certificateEmailDayLabel('2027-05-24')).toBe('24 мая 2027');
    expect(certificateEmailDayLabel('2027-01-05')).toBe('5 января 2027');
    expect(certificateEmailDayLabel(new Date('2027-12-31T00:00:00Z'))).toBe(
      '31 декабря 2027',
    );
  });

  it('the expiring notice goes from 12:00 of the zone of the certificate', () => {
    // 2026-11-20 08:59 UTC is 11:59 in Minsk, 09:00 UTC is 12:00.
    expect(
      isExpiringNoticeTime(new Date('2026-11-20T08:59:00Z'), 'Europe/Minsk'),
    ).toBe(false);
    expect(
      isExpiringNoticeTime(new Date('2026-11-20T09:00:00Z'), 'Europe/Minsk'),
    ).toBe(true);
    expect(
      isExpiringNoticeTime(
        new Date('2026-11-20T09:00:00Z'),
        'America/New_York',
      ),
    ).toBe(false);
  });
});

describe('expiringSummary', () => {
  it('counts the certificates, sums the balance and takes the latest last day', () => {
    expect(
      expiringSummary([
        {
          balance: new Prisma.Decimal('35'),
          currency: 'BYN',
          validUntil: new Date('2026-12-18T00:00:00Z'),
        },
        {
          balance: new Prisma.Decimal('15.5'),
          currency: 'BYN',
          validUntil: new Date('2026-12-05T00:00:00Z'),
        },
      ]),
    ).toEqual({
      count: 2,
      balance: '50.50',
      currency: 'BYN',
      until: '2026-12-18',
    });
  });
});
