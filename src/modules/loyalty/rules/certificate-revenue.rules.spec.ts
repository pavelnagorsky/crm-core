import { Prisma } from '@prisma/client';
import { CertificateRevenuePart } from '../enums/certificate-revenue-part.enum.js';
import { certificateRevenue } from './certificate-revenue.rules.js';

const d = (value: string) => new Prisma.Decimal(value);
const part = (kind: CertificateRevenuePart, amount: string) => ({
  part: kind,
  amount: d(amount),
});

describe('certificateRevenue', () => {
  it('is zero without certificates', () => {
    expect(certificateRevenue([]).toFixed(2)).toBe('0.00');
  });

  it('counts a sale as revenue on its day', () => {
    expect(
      certificateRevenue([part(CertificateRevenuePart.SALE, '500.00')]).toFixed(
        2,
      ),
    ).toBe('500.00');
  });

  it('takes what was paid by certificates off, as the money was counted at the sale', () => {
    // 500 sold; a 100 visit paid by it is revenue of the visit, so 100 comes off here.
    expect(
      certificateRevenue([
        part(CertificateRevenuePart.SALE, '500.00'),
        part(CertificateRevenuePart.REDEEMED, '100.00'),
      ]).toFixed(2),
    ).toBe('400.00');
  });

  it('takes money paid back at a void off', () => {
    expect(
      certificateRevenue([
        part(CertificateRevenuePart.SALE, '500.00'),
        part(CertificateRevenuePart.VOID_REFUND, '350.00'),
      ]).toFixed(2),
    ).toBe('150.00');
  });

  it('may be negative when more is redeemed than sold in the period', () => {
    expect(
      certificateRevenue([
        part(CertificateRevenuePart.SALE, '50.00'),
        part(CertificateRevenuePart.REDEEMED, '120.00'),
      ]).toFixed(2),
    ).toBe('-70.00');
  });

  it('lets a refund to a certificate (negative net redemption) add revenue back', () => {
    expect(
      certificateRevenue([
        part(CertificateRevenuePart.REDEEMED, '-30.00'),
      ]).toFixed(2),
    ).toBe('30.00');
  });

  it('adds up the whole story: a certificate sold, spent in part, voided with a refund', () => {
    // sold 300; paid 100 at a visit; the rest 200 voided, 150 paid back in cash:
    // revenue of the certificate over its life is 300 - 100 - 150 = 50 (the 50 not paid back is kept).
    expect(
      certificateRevenue([
        part(CertificateRevenuePart.SALE, '300.00'),
        part(CertificateRevenuePart.REDEEMED, '100.00'),
        part(CertificateRevenuePart.VOID_REFUND, '150.00'),
      ]).toFixed(2),
    ).toBe('50.00');
  });
});
