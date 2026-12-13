import { Prisma } from '@prisma/client';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { CertificateMovementRow } from '../interfaces/certificate-movement-row.interface.js';
import { certificateMovement } from './certificate-movement.rules.js';

const d = (value: string) => new Prisma.Decimal(value);
const row = (
  kind: LoyaltyEntryKind,
  before: string,
  within: string,
): CertificateMovementRow => ({ kind, before: d(before), within: d(within) });

function figures(rows: CertificateMovementRow[]) {
  const movement = certificateMovement(rows);
  return Object.fromEntries(
    Object.entries(movement).map(([key, value]) => [key, value.toFixed(2)]),
  );
}

describe('certificateMovement', () => {
  it('is all zeros without journal lines', () => {
    expect(figures([])).toEqual({
      opening: '0.00',
      sold: '0.00',
      redeemed: '0.00',
      expired: '0.00',
      voided: '0.00',
      refunded: '0.00',
      refundedMoney: '0.00',
      closing: '0.00',
    });
  });

  it('takes the opening from every line before the period and the columns from the period', () => {
    expect(
      figures([
        row(LoyaltyEntryKind.ISSUE, '300.00', '100.00'),
        row(LoyaltyEntryKind.REDEEM, '-120.00', '-40.00'),
        row(LoyaltyEntryKind.EXPIRE, '-50.00', '-30.00'),
        row(LoyaltyEntryKind.VOID, '0.00', '-20.00'),
      ]),
    ).toEqual({
      opening: '130.00', // 300 - 120 - 50
      sold: '100.00',
      redeemed: '40.00',
      expired: '30.00',
      voided: '20.00',
      refunded: '0.00',
      refundedMoney: '0.00',
      closing: '140.00', // 130 + 100 - 40 - 30 - 20
    });
  });

  it('reconciles: closing is the sum of all lines before the end of the period', () => {
    const rows = [
      row(LoyaltyEntryKind.ISSUE, '500.00', '200.00'),
      row(LoyaltyEntryKind.REDEEM, '-100.00', '-60.00'),
      row(LoyaltyEntryKind.REDEEM_REVERSAL, '10.00', '5.00'),
      row(LoyaltyEntryKind.REFUND, '0.00', '15.00'),
      row(LoyaltyEntryKind.EXPIRE, '-80.00', '-25.00'),
      row(LoyaltyEntryKind.EXTEND, '0.00', '25.00'),
      row(LoyaltyEntryKind.VOID, '-40.00', '-10.00'),
      row(LoyaltyEntryKind.CLIENT_LINKED, '0.00', '0.00'),
    ];
    const movement = certificateMovement(rows);
    const everything = rows.reduce(
      (sum, line) => sum.plus(line.before).plus(line.within),
      d('0'),
    );

    expect(movement.closing.equals(everything)).toBe(true);
  });

  it('nets a payment cancelled in the period against the redemption', () => {
    expect(
      figures([
        row(LoyaltyEntryKind.ISSUE, '0.00', '100.00'),
        row(LoyaltyEntryKind.REDEEM, '0.00', '-40.00'),
        row(LoyaltyEntryKind.REDEEM_REVERSAL, '0.00', '40.00'),
      ]),
    ).toMatchObject({ redeemed: '0.00', closing: '100.00' });
  });

  it('counts a refund to a certificate as a smaller redemption', () => {
    expect(
      figures([
        row(LoyaltyEntryKind.ISSUE, '100.00', '0.00'),
        row(LoyaltyEntryKind.REDEEM, '-60.00', '-30.00'),
        row(LoyaltyEntryKind.REFUND, '0.00', '10.00'),
      ]),
    ).toMatchObject({ opening: '40.00', redeemed: '20.00', closing: '20.00' });
  });

  it('shows a balance returned by an extension as a negative expired amount', () => {
    // 50 burnt in an earlier month, extended in this one: the 50 comes back.
    expect(
      figures([
        row(LoyaltyEntryKind.ISSUE, '50.00', '0.00'),
        row(LoyaltyEntryKind.EXPIRE, '-50.00', '0.00'),
        row(LoyaltyEntryKind.EXTEND, '0.00', '50.00'),
      ]),
    ).toMatchObject({
      opening: '0.00',
      expired: '-50.00',
      closing: '50.00',
    });
  });

  it('splits a void into the money paid back and what the salon kept', () => {
    // Sold 100, 30 spent, the rest 70 voided with 50 back: 20 stays with the salon.
    const movement = certificateMovement(
      [
        row(LoyaltyEntryKind.ISSUE, '0.00', '100.00'),
        row(LoyaltyEntryKind.REDEEM, '0.00', '-30.00'),
        row(LoyaltyEntryKind.VOID, '0.00', '-70.00'),
      ],
      { closed: d('50.00'), money: d('50.00') },
    );

    expect(movement.refunded.toFixed(2)).toBe('50.00');
    expect(movement.voided.toFixed(2)).toBe('20.00');
    expect(movement.closing.toFixed(2)).toBe('0.00');
  });
});
