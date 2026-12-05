import {
  AbonementCounterMode,
  AuditEvent,
  LoyaltyAccountStatus,
  LoyaltyEntryKind,
  PaymentTrackingMode,
} from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { thrownAsync } from '../../loyalty-certificates/testing/thrown.js';
import { AbonementRefundMethod } from '../enums/abonement-refund-method.enum.js';
import { AbonementReleaseOperation } from '../enums/abonement-release-operation.enum.js';
import {
  AbonementClientChanged,
  AbonementFrozen,
  AbonementRefunded,
  AbonementVisitWrittenOff,
} from '../events/abonement.events.js';
import { abonementAccount, abonementRow, d } from '../testing/abonement.factory.js';
import { AbonementOperationsService } from './abonement-operations.service.js';

const actor = { id: 'u1', name: 'Анна', role: AuditActorRole.OWNER };
const released = [
  { bookingId: 'b9', startAt: new Date('2026-12-12T10:00:00Z'), serviceTitle: 'Массаж' },
];

function setup(
  options: {
    tracking?: PaymentTrackingMode;
    row?: Parameters<typeof abonementRow>[0];
    account?: Parameters<typeof abonementAccount>[0];
    reserved?: number;
    writeOffDone?: boolean;
  } = {},
) {
  const log: string[] = [];
  const row = abonementRow(options.row);
  const account = abonementAccount(options.account);
  const tx = {
    client: { findUnique: vi.fn(async (..._args: unknown[]) => ({ firstName: 'Иван', lastName: 'Петров' })) },
    abonementCounter: { findUniqueOrThrow: vi.fn(async (..._args: unknown[]) => ({ balance: 7 })) },
    domainEvent: {
      findFirst: vi.fn(async (..._args: unknown[]) => (options.writeOffDone ? { id: 'e1' } : null)),
    },
  };
  const db = {
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
    loyaltyEntry: { findMany: vi.fn(async (..._args: unknown[]) => [] as unknown[]) },
    bookingItem: { findMany: vi.fn(async (..._args: unknown[]) => [] as unknown[]) },
  };
  const loyalty = {
    accountDay: vi.fn(() => '2026-12-04'),
    lockAccounts: vi.fn(async (..._args: unknown[]) => {
      log.push('lockAccount');
      return new Map([[account.id, account]]);
    }),
    freezeAbonement: vi.fn(async (..._args: unknown[]) => ({
      account: { ...account, validUntil: new Date('2027-02-09T00:00:00Z') },
      freeze: {
        id: 'f1',
        startDate: new Date('2026-12-10T00:00:00Z'),
        endDate: new Date('2026-12-19T00:00:00Z'),
        days: 10,
      },
      changed: true,
    })),
    endAbonementFreeze: vi.fn(),
    changeClient: vi.fn(async (..._args: unknown[]) => ({ account, changed: true })),
    extend: vi.fn(async (..._args: unknown[]) => account),
    writeOffAbonementVisits: vi.fn(async (..._args: unknown[]) => ({ ...account, balance: d('7') })),
    voidAccount: vi.fn(async (..._args: unknown[]) => {
      log.push('void');
      return { account: { ...account, status: LoyaltyAccountStatus.VOIDED }, changed: true };
    }),
  };
  const bookings = {
    releaseAbonementBookings: vi.fn(async (..._args: unknown[]) => {
      log.push('release');
      return released;
    }),
    previewAbonementRelease: vi.fn(async (..._args: unknown[]) => [{ ...released[0], staffName: 'Олег' }]),
  };
  const clients = {
    findInBrand: vi.fn(async (..._args: unknown[]) => ({ id: 'c2', firstName: 'Олег', lastName: 'Орлов' })),
  };
  const orders = {
    lockSaleOrder: vi.fn(async (..._args: unknown[]) => {
      log.push('lockSaleOrder');
      return { currency: 'BYN' };
    }),
  };
  const payments = {
    lockKeyForReplay: vi.fn(async (..._args: unknown[]) => {
      log.push('lockKey');
      return null as unknown;
    }),
    refund: vi.fn(async (..._args: unknown[]) => {
      log.push('paymentRefund');
      return {};
    }),
  };
  const locations = {
    getPaymentTracking: vi.fn(async (..._args: unknown[]) => ({
      mode: options.tracking ?? PaymentTrackingMode.MANUAL,
      since: new Date('2026-01-01T00:00:00Z'),
    })),
    getLocale: vi.fn(async (..._args: unknown[]) => ({ timezone: 'Europe/Minsk', currency: 'BYN' })),
  };
  const earnings = {
    reverseForLoyaltyRefund: vi.fn(async (..._args: unknown[]) => {
      log.push('commission');
      return null;
    }),
  };
  const reads = {
    findRow: vi.fn(async (..._args: unknown[]) => row),
    detail: vi.fn(async (..._args: unknown[]) => ({ marker: 'detail' })),
  };
  const reserve = {
    reserved: vi.fn(async (..._args: unknown[]) => new Map([['k1', options.reserved ?? 0]])),
  };
  const events = {
    publish: vi.fn(async (..._args: unknown[]) => {
      log.push('event');
    }),
  };
  const service = new AbonementOperationsService(
    db as never,
    loyalty as never,
    bookings as never,
    clients as never,
    orders as never,
    payments as never,
    locations as never,
    earnings as never,
    reads as never,
    reserve as never,
    events as never,
  );
  return { service, log, db, tx, loyalty, bookings, payments, orders, earnings, events, reserve, row };
}

const refundDto = (amount: string, method: AbonementRefundMethod | null = null) => ({
  reason: 'Переезд',
  amount,
  method,
  idempotencyKey: 'key-1',
});

describe('AbonementOperationsService.refund', () => {
  it('with payment tracking: VOID with the amount, REFUND to the sale order, commission back, bookings released', async () => {
    const t = setup();
    const result = await t.service.refund(
      'brand',
      'a1',
      refundDto('135.00', AbonementRefundMethod.CASH),
      actor,
    );
    expect(t.log).toEqual([
      'lockKey',
      'lockSaleOrder',
      'lockAccount',
      'void',
      'release',
      'commission',
      'paymentRefund',
      'event',
    ]);
    expect(t.loyalty.voidAccount.mock.calls[0][1]).toMatchObject({
      accountId: 'a1',
      refundAmount: d('135.00'),
    });
    expect(t.bookings.releaseAbonementBookings.mock.calls[0][1]).toEqual({
      accountId: 'a1',
      reason: 'REFUND',
    });
    expect(t.payments.refund.mock.calls[0][1]).toMatchObject({
      orderId: 'o1',
      locationId: 'l1',
      method: 'CASH',
      amount: d('135.00'),
    });
    expect(t.earnings.reverseForLoyaltyRefund.mock.calls[0][0]).toMatchObject({
      orderItemId: 'oi1',
      refundAmount: d('135.00'),
    });
    const [, type, data, , , audit] = t.events.publish.mock.calls[0] as unknown as [
      unknown, { type: string }, unknown, unknown, unknown, { eventType: AuditEvent },
    ];
    expect(type.type).toBe(AbonementRefunded.type);
    expect(data).toEqual({ accountId: 'a1', refundAmount: '135.00' });
    expect(audit.eventType).toBe(AuditEvent.ABONEMENT_REFUNDED);
    expect(result.releasedBookings).toEqual(released);
  });

  it('without payment tracking: the amount on the VOID line and the commission back, the payment journal untouched', async () => {
    const t = setup({ tracking: PaymentTrackingMode.DISABLED });
    await t.service.refund('brand', 'a1', refundDto('100.00'), actor);
    expect(t.payments.lockKeyForReplay).not.toHaveBeenCalled();
    expect(t.payments.refund).not.toHaveBeenCalled();
    expect(t.loyalty.voidAccount.mock.calls[0][1]).toMatchObject({ refundAmount: d('100.00') });
    expect(t.earnings.reverseForLoyaltyRefund).toHaveBeenCalledTimes(1);
  });

  it('«Без возврата»: no refund amount, the commission stays, no method needed with tracking', async () => {
    const t = setup();
    await t.service.refund('brand', 'a1', refundDto('0.00'), actor);
    expect(t.loyalty.voidAccount.mock.calls[0][1]).toMatchObject({ refundAmount: null });
    expect(t.earnings.reverseForLoyaltyRefund).not.toHaveBeenCalled();
    expect(t.payments.refund).not.toHaveBeenCalled();
    expect(t.events.publish.mock.calls[0][2]).toEqual({ accountId: 'a1', refundAmount: '0.00' });
  });

  it('works on a USED abonement (a zero VOID with the refund)', async () => {
    const t = setup({ row: { status: LoyaltyAccountStatus.USED, balance: d('0') } });
    await t.service.refund('brand', 'a1', refundDto('20.00', AbonementRefundMethod.CARD), actor);
    expect(t.loyalty.voidAccount).toHaveBeenCalledTimes(1);
  });

  it('an abonement voided already returns the card without changes', async () => {
    const t = setup({ row: { status: LoyaltyAccountStatus.VOIDED } });
    await t.service.refund('brand', 'a1', refundDto('10.00', AbonementRefundMethod.CASH), actor);
    expect(t.db.$transaction).not.toHaveBeenCalled();
  });

  it('a replayed payment key changes nothing', async () => {
    const t = setup();
    t.payments.lockKeyForReplay.mockResolvedValueOnce({ id: 'op' });
    await t.service.refund('brand', 'a1', refundDto('10.00', AbonementRefundMethod.CASH), actor);
    expect(t.loyalty.voidAccount).not.toHaveBeenCalled();
  });

  it('409 above the price, 400 for a method that does not match tracking', async () => {
    const t = setup();
    expect(
      (await thrownAsync(() => t.service.refund('brand', 'a1', refundDto('450.01', AbonementRefundMethod.CASH), actor))).errorCode,
    ).toBe('ABONEMENT_REFUND_EXCEEDS_PRICE');
    expect(
      (await thrownAsync(() => t.service.refund('brand', 'a1', refundDto('10.00'), actor))).errorCode,
    ).toBe('VALIDATION_ERROR');
  });
});

describe('AbonementOperationsService.refundPreview', () => {
  it('counts net visits at their list price and write-offs at the visit price', async () => {
    const t = setup({ tracking: PaymentTrackingMode.DISABLED });
    t.db.loyaltyEntry.findMany.mockResolvedValue([
      { kind: LoyaltyEntryKind.VISIT, amount: d('-1'), value: d('-45.00'), counterId: 'k1', bookingItemId: 'i1' },
      { kind: LoyaltyEntryKind.VISIT, amount: d('-1'), value: d('-45.00'), counterId: 'k1', bookingItemId: 'i2' },
      { kind: LoyaltyEntryKind.VISIT_REVERSAL, amount: d('1'), value: d('45.00'), counterId: 'k1', bookingItemId: 'i2' },
      { kind: LoyaltyEntryKind.WRITE_OFF, amount: d('-2'), value: d('-90.00'), counterId: 'k1', bookingItemId: null },
    ]);
    t.db.bookingItem.findMany.mockResolvedValue([{ id: 'i1', listPrice: d('50.00') }]);
    const preview = await t.service.refundPreview('brand', 'a1');
    expect(preview.usedVisits).toBe(3);
    expect(preview.byAbonementPrice.toFixed(2)).toBe('315.00');
    expect(preview.byRegularPrice.toFixed(2)).toBe('310.00');
    expect(preview.regularVisitPrice?.toFixed(2)).toBe('46.67');
    expect(preview.trackingEnabled).toBe(false);
    expect(preview.maxAmount.toFixed(2)).toBe('450.00');
    expect(preview.releasedBookings).toEqual(released);
  });
});

describe('AbonementOperationsService.writeOff', () => {
  const dto = { visits: 3, reason: 'Пропуск', idempotencyKey: 'w-1' };

  it('passes the reserve of the counter and publishes the write-off with its key', async () => {
    const t = setup({ reserved: 2 });
    await t.service.writeOff('brand', 'a1', dto, actor);
    expect(t.loyalty.writeOffAbonementVisits.mock.calls[0][1]).toMatchObject({
      counterId: 'k1',
      visits: 3,
      reserved: 2,
    });
    const [, type, data, , , audit] = t.events.publish.mock.calls[0] as unknown as [
      unknown, { type: string }, unknown, unknown, unknown, { eventType: AuditEvent },
    ];
    expect(type.type).toBe(AbonementVisitWrittenOff.type);
    expect(data).toEqual({
      accountId: 'a1',
      counterId: 'k1',
      visits: -3,
      balance: 7,
      bookingId: null,
      idempotencyKey: 'w-1',
    });
    expect(audit.eventType).toBe(AuditEvent.ABONEMENT_WRITTEN_OFF);
  });

  it('a retry with the same key writes nothing', async () => {
    const t = setup({ writeOffDone: true });
    await t.service.writeOff('brand', 'a1', dto, actor);
    expect(t.loyalty.writeOffAbonementVisits).not.toHaveBeenCalled();
  });

  it('400 without a counter on a per-service abonement', async () => {
    const t = setup({
      row: {
        abonement: { ...abonementRow().abonement!, counterMode: AbonementCounterMode.PER_SERVICE },
      },
    });
    expect((await thrownAsync(() => t.service.writeOff('brand', 'a1', dto, actor))).errorCode).toBe(
      'VALIDATION_ERROR',
    );
  });
});

describe('AbonementOperationsService freeze and transfer', () => {
  it('a freeze releases the bookings on its days and publishes the frozen event', async () => {
    const t = setup();
    const result = await t.service.freeze(
      'brand',
      'a1',
      { startDate: '2026-12-10', endDate: '2026-12-19', reason: 'Отпуск' },
      actor,
    );
    expect(t.bookings.releaseAbonementBookings.mock.calls[0][1]).toEqual({
      accountId: 'a1',
      from: '2026-12-10',
      to: '2026-12-19',
      reason: 'FREEZE',
    });
    expect(t.events.publish.mock.calls[0][1]).toBe(AbonementFrozen);
    expect(t.events.publish.mock.calls[0][2]).toEqual({
      accountId: 'a1',
      freezeId: 'f1',
      startDate: '2026-12-10',
      endDate: '2026-12-19',
      validUntil: '2027-02-09',
    });
    expect(result.releasedBookings).toEqual(released);
  });

  it('a transfer releases all future bookings', async () => {
    const t = setup();
    await t.service.changeClient('brand', 'a1', { clientId: 'c2' }, actor);
    expect(t.bookings.releaseAbonementBookings.mock.calls[0][1]).toEqual({
      accountId: 'a1',
      reason: 'TRANSFER',
    });
    expect(t.events.publish.mock.calls[0][1]).toBe(AbonementClientChanged);
    expect(t.events.publish.mock.calls[0][2]).toEqual({
      accountId: 'a1',
      fromClientId: 'c1',
      toClientId: 'c2',
    });
  });

  it('the same client changes nothing and releases nothing', async () => {
    const t = setup();
    t.loyalty.changeClient.mockResolvedValueOnce({ account: abonementAccount(), changed: false });
    const result = await t.service.changeClient('brand', 'a1', { clientId: 'c1' }, actor);
    expect(t.bookings.releaseAbonementBookings).not.toHaveBeenCalled();
    expect(result.releasedBookings).toEqual([]);
  });

  it('release preview of a freeze needs its days', async () => {
    const t = setup();
    expect(
      (await thrownAsync(() =>
        t.service.releasePreview('brand', 'a1', { operation: AbonementReleaseOperation.FREEZE, from: '2026-12-10' }),
      )).errorCode,
    ).toBe('VALIDATION_ERROR');
    await t.service.releasePreview('brand', 'a1', { operation: AbonementReleaseOperation.REFUND });
    expect(t.bookings.previewAbonementRelease).toHaveBeenCalledWith('a1', {});
  });

  it('404 ABONEMENT_NOT_FOUND for an abonement of another brand under the lock', async () => {
    const t = setup({ account: { brandId: 'other' } });
    expect(
      (await thrownAsync(() =>
        t.service.freeze('brand', 'a1', { startDate: '2026-12-10', endDate: '2026-12-11' }, actor),
      )).errorCode,
    ).toBe('ABONEMENT_NOT_FOUND');
  });
});
