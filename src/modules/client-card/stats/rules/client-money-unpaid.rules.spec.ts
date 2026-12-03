import { Prisma } from '@prisma/client';
import { PaymentTrackingMode } from '../../../location/enums/payment-tracking-mode.enum.js';
import { PaymentTracking } from '../../../location/interfaces/payment-tracking.interface.js';
import { ClientMoneyDocument } from '../interfaces/client-money-document.interface.js';
import { unpaidAmount } from './client-money-unpaid.rules.js';

const dec = (value: string) => new Prisma.Decimal(value);
const tracked: PaymentTracking = {
  mode: PaymentTrackingMode.MANUAL,
  since: new Date('2026-01-01T00:00:00Z'),
};

const visit = (
  overrides: Partial<ClientMoneyDocument> = {},
): ClientMoneyDocument => ({
  isVisit: true,
  orderId: 'order-1',
  locationId: 'here',
  currency: 'BYN',
  at: new Date('2026-11-10T10:00:00Z'),
  services: dec('100'),
  products: dec('20'),
  discount: dec('0'),
  returns: dec('0'),
  returnedLines: 0,
  unpaid: dec('0'),
  ...overrides,
});

const paid = (amount: string) => ({
  paidAmount: dec(amount),
  cashAmount: dec(amount),
  cardAmount: dec('0'),
  hasRecords: true,
});

const certificatesOnly = (amount: string) => ({
  paidAmount: dec(amount),
  cashAmount: dec('0'),
  cardAmount: dec('0'),
  hasRecords: true,
});

describe('unpaidAmount', () => {
  it('is the whole amount due when payments are tracked and nothing is recorded', () => {
    expect(unpaidAmount(visit(), undefined, tracked).toString()).toBe('120');
  });

  it('is due minus paid when underpaid', () => {
    expect(unpaidAmount(visit(), paid('50'), tracked).toString()).toBe('70');
  });

  it('is zero when paid in full or overpaid', () => {
    expect(unpaidAmount(visit(), paid('120'), tracked).toString()).toBe('0');
    expect(unpaidAmount(visit(), paid('150'), tracked).toString()).toBe('0');
  });

  it('is zero when payments are not tracked for the visit', () => {
    const later: PaymentTracking = {
      mode: PaymentTrackingMode.MANUAL,
      since: new Date('2026-12-01T00:00:00Z'),
    };
    expect(unpaidAmount(visit(), undefined, later).toString()).toBe('0');
    expect(
      unpaidAmount(visit(), undefined, {
        mode: PaymentTrackingMode.DISABLED,
        since: tracked.since,
      }).toString(),
    ).toBe('0');
  });

  it('is zero when nothing is due', () => {
    expect(
      unpaidAmount(
        visit({ services: dec('0'), products: dec('0') }),
        undefined,
        tracked,
      ).toString(),
    ).toBe('0');
  });

  it('is zero for a document that has a record and owes nothing', () => {
    expect(
      unpaidAmount(
        visit({ services: dec('0'), products: dec('0') }),
        paid('0'),
        tracked,
      ).toString(),
    ).toBe('0');
  });

  it('is zero for a certificate-only payment where payments are not tracked', () => {
    const disabled: PaymentTracking = {
      mode: PaymentTrackingMode.DISABLED,
      since: tracked.since,
    };
    expect(
      unpaidAmount(visit(), certificatesOnly('50'), disabled).toString(),
    ).toBe('0');
  });

  it('is due minus paid for a certificate-only payment where payments are tracked', () => {
    expect(
      unpaidAmount(visit(), certificatesOnly('50'), tracked).toString(),
    ).toBe('70');
  });
});
