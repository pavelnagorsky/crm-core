import { LoyaltyEntryKind } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { CertificateOrderBy } from '../enums/certificate-order-by.enum.js';
import { CertificateStatusFilter } from '../enums/certificate-status-filter.enum.js';
import { certificateRow, d } from '../testing/certificate.factory.js';
import { thrownAsync } from '../testing/thrown.js';
import { CertificateReadService } from './certificate-read.service.js';

const FROM = new Date('2026-10-31T21:00:00Z');
const TO = new Date('2026-11-30T21:00:00Z');
const NOW = new Date('2026-11-15T09:00:00Z');
const PAGE = { page: 1, pageSize: 25 };

function setup() {
  const db = {
    loyaltyAccount: {
      findMany: vi.fn().mockResolvedValue([certificateRow()]),
      findFirst: vi.fn(),
      count: vi.fn().mockResolvedValue(1),
      aggregate: vi.fn().mockResolvedValue({ _sum: { balance: d('120.50') }, _count: { _all: 4 } }),
      groupBy: vi.fn().mockResolvedValue([{ timezone: 'Europe/Minsk' }]),
    },
    loyaltyEntry: {
      aggregate: vi.fn().mockResolvedValue({ _sum: { amount: d('300.00') }, _count: { _all: 6 } }),
      groupBy: vi.fn().mockResolvedValue([]),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    },
  };
  const ranges = {
    resolveForBrand: vi.fn().mockResolvedValue({ from: FROM, to: TO, currency: 'BYN', timezone: 'Europe/Minsk' }),
  };
  const payments = { totalsByOrders: vi.fn().mockResolvedValue(new Map()) };
  const clients = { findInBrand: vi.fn().mockResolvedValue({ id: 'c1' }) };
  const service = new CertificateReadService(
    testDb(db),
    {
      publicUrl: vi.fn((token: string) => `https://klendo.by/c/${token}`),
    } as never,
    { listByBrand: vi.fn().mockResolvedValue([]) } as never,
    { findById: vi.fn() } as never,
    clients as never,
    payments as never,
    ranges as never,
  );
  return { service, db, ranges, payments, clients };
}

const movement = (kind: LoyaltyEntryKind, amount: string, count: number) => ({
  kind,
  _sum: { amount: d(amount) },
  _count: { _all: count },
});

describe('summary', () => {
  it('outstanding and sold come as they are, with the currency of the brand', async () => {
    const { service, db } = setup();
    const view = await service.summary('brand', { period: 'LAST_30D' } as never);
    expect(view.currency).toBe('BYN');
    expect(view.outstanding.amount.toFixed(2)).toBe('120.50');
    expect(view.outstanding.count).toBe(4);
    expect(view.sold.amount.toFixed(2)).toBe('300.00');
    expect(view.sold.count).toBe(6);
    // Outstanding: ACTIVE with a balance above 0, across the brand, at this moment.
    expect(db.loyaltyAccount.aggregate.mock.calls[0][0].where).toMatchObject({
      brandId: 'brand',
      type: 'CERTIFICATE',
      status: 'ACTIVE',
      balance: { gt: 0 },
    });
  });

  it('sold leaves out the sales that were voided, in the period of the range', async () => {
    const { service, db } = setup();
    await service.summary('brand', { period: 'LAST_30D' } as never);
    const where = db.loyaltyEntry.aggregate.mock.calls[0][0].where;
    expect(where.kind).toBe(LoyaltyEntryKind.ISSUE);
    expect(where.occurredAt).toEqual({ gte: FROM, lt: TO });
    expect(where.account.order).toEqual({ status: { not: 'VOIDED' } });
  });

  it('refunded is the money paid back at the voids of the period, voided sales left out', async () => {
    const { service, db } = setup();
    db.loyaltyEntry.aggregate
      .mockResolvedValueOnce({ _sum: { amount: d('300.00') }, _count: { _all: 6 } })
      .mockResolvedValueOnce({ _sum: { refundAmount: d('100.00') }, _count: { _all: 1 } });
    const view = await service.summary('b1', {} as never);
    expect(view.refunded.amount.toFixed(2)).toBe('100.00');
    expect(view.refunded.count).toBe(1);
    const where = db.loyaltyEntry.aggregate.mock.calls[1][0].where;
    expect(where.kind).toBe(LoyaltyEntryKind.VOID);
    expect(where.refundAmount).toEqual({ not: null });
    expect(where.occurredAt).toEqual({ gte: FROM, lt: TO });
    expect(where.account.order).toEqual({ status: { not: 'VOIDED' } });
  });

  it('redeemed is REDEEM - REDEEM_REVERSAL - REFUND, counted in payments', async () => {
    const { service, db } = setup();
    db.loyaltyEntry.groupBy.mockResolvedValue([
      movement(LoyaltyEntryKind.REDEEM, '-100.00', 5),
      movement(LoyaltyEntryKind.REDEEM_REVERSAL, '20.00', 1),
      movement(LoyaltyEntryKind.REFUND, '15.50', 2),
    ]);
    const view = await service.summary('brand', { period: 'LAST_30D' } as never);
    // 100 spent, 20 and 15.50 given back.
    expect(view.redeemed.amount.toFixed(2)).toBe('64.50');
    // 5 payments, one of them replaced: 4.
    expect(view.redeemed.count).toBe(4);
  });

  it('expired is what EXPIRE wrote off, positive', async () => {
    const { service, db } = setup();
    db.loyaltyEntry.groupBy.mockResolvedValue([movement(LoyaltyEntryKind.EXPIRE, '-42.00', 3)]);
    const view = await service.summary('brand', { period: 'LAST_30D' } as never);
    expect(view.expired.amount.toFixed(2)).toBe('42.00');
    expect(view.expired.count).toBe(3);
    expect(view.redeemed.amount.toFixed(2)).toBe('0.00');
  });

  it('nothing in the period is zeros, never negative counts', async () => {
    const { service, db } = setup();
    db.loyaltyAccount.aggregate.mockResolvedValue({ _sum: { balance: null }, _count: { _all: 0 } });
    db.loyaltyEntry.aggregate.mockResolvedValue({ _sum: { amount: null }, _count: { _all: 0 } });
    db.loyaltyEntry.groupBy.mockResolvedValue([movement(LoyaltyEntryKind.REDEEM_REVERSAL, '10.00', 2)]);
    const view = await service.summary('brand', { period: 'LAST_30D' } as never);
    expect(view.outstanding.amount.toFixed(2)).toBe('0.00');
    expect(view.sold.amount.toFixed(2)).toBe('0.00');
    // A reversal of a payment from an earlier period: the amount is back, the count does not go below 0.
    expect(view.redeemed.amount.toFixed(2)).toBe('-10.00');
    expect(view.redeemed.count).toBe(0);
    expect(view.expired.count).toBe(0);
  });

  it('counts only the certificates of the brand', async () => {
    const { service, db } = setup();
    await service.summary('brand', { period: 'LAST_30D' } as never);
    expect(db.loyaltyEntry.groupBy.mock.calls[0][0].where.account).toEqual({
      brandId: 'brand',
      type: 'CERTIFICATE',
    });
  });
});

describe('search', () => {
  it('a page is skip and take', async () => {
    const { service, db } = setup();
    await service.search('brand', {}, { page: 3, pageSize: 10 });
    expect(db.loyaltyAccount.findMany.mock.calls[0][0]).toMatchObject({ skip: 20, take: 10 });
  });

  it('an export page continues after the cursor values in the list order', async () => {
    const { service, db } = setup();
    const after = certificateRow();
    await service.exportPage('brand', { orderBy: CertificateOrderBy.BALANCE }, NOW, after, 500);
    const args = db.loyaltyAccount.findMany.mock.calls[0][0];
    expect(args.take).toBe(500);
    expect(args.skip).toBeUndefined();
    expect(args.where.AND[1]).toEqual({
      OR: [
        { balance: { lt: after.balance } },
        { AND: [{ balance: after.balance }, { id: { lt: after.id } }] },
      ],
    });
  });

  it('EXPIRING looks at the zones of the active certificates of the brand', async () => {
    const { service, db } = setup();
    await service.search('brand', { status: CertificateStatusFilter.EXPIRING }, PAGE);
    expect(db.loyaltyAccount.groupBy.mock.calls[0][0].where).toMatchObject({
      brandId: 'brand',
      status: 'ACTIVE',
    });
    const where = db.loyaltyAccount.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(where)).toContain('Europe/Minsk');
    expect(where).toBe(db.loyaltyAccount.count.mock.calls[0][0].where);
  });

  it('other statuses do not read the zones', async () => {
    const { service, db } = setup();
    await service.search('brand', { status: CertificateStatusFilter.ACTIVE }, PAGE);
    expect(db.loyaltyAccount.groupBy).not.toHaveBeenCalled();
  });

  it('returns the total next to the page', async () => {
    const { service, db } = setup();
    db.loyaltyAccount.count.mockResolvedValue(57);
    const result = await service.search('brand', {}, { page: 1, pageSize: 25 });
    expect(result.totalItems).toBe(57);
    expect(result.items).toHaveLength(1);
  });
});

describe('findRow', () => {
  it('a certificate of another brand or an unknown one is 404 CERTIFICATE_NOT_FOUND', async () => {
    const { service, db } = setup();
    db.loyaltyAccount.findFirst.mockResolvedValue(null);
    const error = await thrownAsync(() => service.findRow('brand', 'x'));
    expect(error.errorCode).toBe('CERTIFICATE_NOT_FOUND');
    expect(error.getStatus()).toBe(404);
    expect(db.loyaltyAccount.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'x',
      brandId: 'brand',
    });
  });
});

describe('entries', () => {
  it('writes the sale payment methods only on ISSUE lines', async () => {
    const { service, db, payments } = setup();
    db.loyaltyAccount.findFirst.mockResolvedValue(certificateRow());
    const line = (id: string, kind: LoyaltyEntryKind, orderId: string | null) => ({
      id,
      kind,
      orderId,
      amount: d('0.00'),
    });
    db.loyaltyEntry.findMany.mockResolvedValue([
      line('e2', LoyaltyEntryKind.REDEEM, 'o2'),
      line('e1', LoyaltyEntryKind.ISSUE, 'o1'),
    ]);
    db.loyaltyEntry.count.mockResolvedValue(2);
    payments.totalsByOrders.mockResolvedValue(
      new Map([['o1', { payment: { payments: [{ method: 'CARD' }, { method: 'CARD' }, { method: 'CASH' }] } }]]),
    );
    const { items, totalItems } = await service.entries('brand', 'a1', { page: 1, pageSize: 25 });
    expect(totalItems).toBe(2);
    expect(payments.totalsByOrders).toHaveBeenCalledWith(['o1']);
    expect(items.map((item) => item.paymentMethods)).toEqual([null, ['CARD', 'CASH']]);
    expect(db.loyaltyEntry.findMany.mock.calls[0][0].orderBy).toEqual([
      { createdAt: 'desc' },
      { id: 'desc' },
    ]);
  });
});

describe('forClient', () => {
  it('ACTIVE first by the last day, then the rest by sale, newest first', async () => {
    const { service, db, clients } = setup();
    const active = certificateRow({ id: 'active' });
    const used = certificateRow({ id: 'used' });
    db.loyaltyAccount.findMany.mockResolvedValueOnce([active]).mockResolvedValueOnce([used]);
    const { items } = await service.forClient('brand', 'c1');
    expect(clients.findInBrand).toHaveBeenCalledWith('brand', 'c1');
    expect(items.map((row) => row.id)).toEqual(['active', 'used']);
    expect(db.loyaltyAccount.findMany.mock.calls[0][0]).toMatchObject({
      where: { clientId: 'c1', status: 'ACTIVE' },
      orderBy: [{ validUntil: 'asc' }, { id: 'asc' }],
    });
    expect(db.loyaltyAccount.findMany.mock.calls[1][0]).toMatchObject({
      where: { clientId: 'c1', status: { not: 'ACTIVE' } },
      orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
    });
  });

  it('a client of another brand is 404 before anything is read', async () => {
    const { service, db, clients } = setup();
    clients.findInBrand.mockRejectedValue(new Error('Client not found'));
    await expect(service.forClient('brand', 'foreign')).rejects.toThrow('Client not found');
    expect(db.loyaltyAccount.findMany).not.toHaveBeenCalled();
  });
});
