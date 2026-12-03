import { Prisma } from '@prisma/client';
import {
  certificateAmountLabel,
  certificateDayLabel,
  isExpiringNoticeTime,
} from './certificate-notice.rules.js';

describe('certificate notice labels', () => {
  it('writes an amount with two digits and the currency', () => {
    expect(certificateAmountLabel(new Prisma.Decimal('40'), 'BYN')).toBe('40.00 BYN');
    expect(certificateAmountLabel('100000', 'BYN')).toBe('100000.00 BYN');
  });

  it('writes a day as DD.MM.YYYY', () => {
    expect(certificateDayLabel('2027-05-24')).toBe('24.05.2027');
    expect(certificateDayLabel(new Date('2027-05-24T00:00:00Z'))).toBe('24.05.2027');
  });

  it('the expiring notice goes from 12:00 of the zone of the certificate', () => {
    // 2026-11-20 08:59 UTC is 11:59 in Minsk, 09:00 UTC is 12:00.
    expect(isExpiringNoticeTime(new Date('2026-11-20T08:59:00Z'), 'Europe/Minsk')).toBe(false);
    expect(isExpiringNoticeTime(new Date('2026-11-20T09:00:00Z'), 'Europe/Minsk')).toBe(true);
    expect(isExpiringNoticeTime(new Date('2026-11-20T09:00:00Z'), 'America/New_York')).toBe(false);
  });
});
