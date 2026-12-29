import { ForbiddenException } from '@nestjs/common';
import { PaymentMethod, PaymentType, Prisma } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyLedgerFacade } from '../../loyalty/loyalty-ledger.facade.js';
import { PaymentInputMethod } from '../enums/payment-input-method.enum.js';
import { PaymentCommand } from '../interfaces/payment-command.interface.js';
import { RefundCommand } from '../interfaces/refund-command.interface.js';
import { PaymentLedgerService } from './payment-ledger.service.js';

const d = (value: string) => new Prisma.Decimal(value);
const actor = { id: 'user-1', name: 'Anna', role: AuditActorRole.OWNER };
const context = { brandId: 'brand-1' };

function record(
  type: PaymentType,
  amount: string,
  operationId: string,
  method: PaymentMethod = PaymentMethod.CARD,
  accountId: string | null = null,
) {
  return {
    id: `${operationId}-${accountId ?? method}`,
    operationId,
    type,
    method,
    amount: d(amount),
    accountId,
    occurredAt: new Date('2026-11-20T10:00:00.000Z'),
    voidedAt: null,
  };
}

function account(
  id: string,
  overrides: Partial<LoyaltyAccountWithLocations> = {},
): LoyaltyAccountWithLocations {
  return {
    id,
    code: id.toUpperCase(),
    balance: d('1000'),
    forServices: true,
    forProducts: true,
    timezone: 'Europe/Minsk',
    ...overrides,
  } as LoyaltyAccountWithLocations;
}

function fakeLoyalty(accounts: LoyaltyAccountWithLocations[]) {
  const byId = new Map(accounts.map((item) => [item.id, item]));
  return {
    lockAccounts: vi.fn(async (ids: readonly string[]) => {
      return new Map(
        [...new Set(ids)].flatMap((id) => {
          const found = byId.get(id);
          return found ? [[id, found] as const] : [];
        }),
      );
    }),
    assertCanRedeem: vi.fn(),
    redeem: vi.fn(),
    reverseRedeem: vi.fn(async (_type: unknown, input: { accountId: string }) =>
      byId.get(input.accountId),
    ),
    refund: vi.fn(),
  };
}

function setup(
  active: ReturnType<typeof record>[],
  accounts: LoyaltyAccountWithLocations[] = [],
) {
  const tx = {
    payment: {
      findMany: vi.fn().mockResolvedValue(active),
      updateMany: vi.fn(),
      count: vi.fn(),
      findFirst: vi.fn(),
    },
    paymentOperation: {
      findUniqueOrThrow: vi.fn(async () => ({
        id: 'op-paid',
        payments: active.filter((item) => item.operationId === 'op-paid'),
      })),
      create: vi.fn(
        async ({
          data,
        }: {
          data: { payments: { create: Record<string, unknown>[] } };
        }) => ({
          id: 'op-new',
          ...data,
          payments: data.payments.create.map((part, index) => ({
            id: `new-${index}`,
            ...part,
            voidedAt: null,
          })),
        }),
      ),
      findFirst: vi.fn(),
    },
  };
  const loyalty = fakeLoyalty(accounts);
  return {
    tx,
    loyalty,
    ledger: new PaymentLedgerService(
      loyalty as unknown as LoyaltyLedgerFacade,
      testDb(),
    ),
  };
}

function command(overrides: Partial<PaymentCommand> = {}): PaymentCommand {
  return {
    locationId: 'location-1',
    orderId: 'order-1',
    bookingId: null,
    clientId: 'client-1',
    currency: 'BYN',
    amountDue: d('1500'),
    eligibleBase: { services: d('1000'), products: d('500') },
    request: {
      method: PaymentInputMethod.CARD,
      cashAmount: null,
      cardAmount: null,
      occurredAt: null,
      expectedAmount: null,
      expectNoPayment: false,
      certificates: [],
      bonus: null,
    },
    defaultOccurredAt: new Date(),
    idempotencyKey: 'key-1',
    requestHash: 'hash',
    actor,
    canReplace: false,
    ...overrides,
  };
}

const expecting = (
  expectations: Partial<PaymentCommand['request']>,
  overrides: Partial<PaymentCommand> = {},
) =>
  command({
    ...overrides,
    request: { ...command().request, ...expectations },
  });

const createdParts = (tx: ReturnType<typeof setup>['tx']) =>
  tx.paymentOperation.create.mock.calls[0][0].data.payments.create.map(
    (part) => ({
      method: part.method,
      amount: (part.amount as Prisma.Decimal).toFixed(2),
      accountId: part.accountId,
    }),
  );

describe('PaymentLedgerService.record check order', () => {
  const paid = record(PaymentType.PAYMENT, '1500', 'op-paid');

  it('answers 409 PAYMENT_ALREADY_RECORDED before the 403 of a replacement', async () => {
    const { tx, ledger } = setup([paid]);
    await expect(
      inTransaction(tx, () =>
        ledger.record(expecting({ expectNoPayment: true }), context),
      ),
    ).rejects.toMatchObject({
      errorCode: 'PAYMENT_ALREADY_RECORDED',
      status: 409,
      payload: { operationId: 'op-paid' },
    });
    expect(tx.paymentOperation.create).not.toHaveBeenCalled();
  });

  it('still refuses a replacement without order:write: 403', async () => {
    const { tx, ledger } = setup([paid]);
    await expect(
      inTransaction(tx, () => ledger.record(command(), context)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('compares the shown amount with the amount due plus active refunds', async () => {
    const refund = record(PaymentType.REFUND, '500', 'op-refund');
    const { tx, ledger } = setup([paid, refund]);
    await expect(
      inTransaction(tx, () =>
        ledger.record(
          expecting({ expectedAmount: d('1500') }, { canReplace: true }),
          context,
        ),
      ),
    ).rejects.toMatchObject({
      errorCode: 'PAYMENT_AMOUNT_MISMATCH',
      payload: { amountDue: '1500.00', requiredAmount: '2000.00' },
    });
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    await expect(
      inTransaction(tx, () =>
        ledger.record(
          expecting({ expectedAmount: d('2000') }, { canReplace: true }),
          context,
        ),
      ),
    ).resolves.toMatchObject({ operation: { id: 'op-new' } });
  });

  it('answers PAYMENT_NOTHING_DUE before checking the shown amount', async () => {
    const { tx, ledger } = setup([]);
    await expect(
      inTransaction(tx, () =>
        ledger.record(
          expecting({ expectedAmount: d('100') }, { amountDue: d('0') }),
          context,
        ),
      ),
    ).rejects.toMatchObject({ errorCode: 'PAYMENT_NOTHING_DUE' });
  });

  it('records a first one-click payment with the shown amount', async () => {
    const { tx, ledger } = setup([]);
    const change = await inTransaction(tx, () =>
      ledger.record(
        expecting({ expectedAmount: d('1500'), expectNoPayment: true }),
        context,
      ),
    );
    expect(change.operation.id).toBe('op-new');
    expect(tx.paymentOperation.create).toHaveBeenCalledOnce();
  });
});

describe('PaymentLedgerService.record with certificates', () => {
  const withCertificates = (
    certificates: { accountId: string; amount: string }[],
    method: PaymentInputMethod | null,
    overrides: Partial<PaymentCommand> = {},
  ) =>
    expecting(
      {
        method,
        certificates: certificates.map((part) => ({
          accountId: part.accountId,
          amount: d(part.amount),
        })),
      },
      overrides,
    );

  it('writes certificates first, the remainder by the method, and redeems each certificate', async () => {
    const { tx, ledger, loyalty } = setup([], [account('acc-a')]);
    const change = await inTransaction(tx, () =>
      ledger.record(
        withCertificates(
          [{ accountId: 'acc-a', amount: '400' }],
          PaymentInputMethod.CARD,
          {
            bookingId: 'booking-1',
          },
        ),
        context,
      ),
    );
    expect(createdParts(tx)).toEqual([
      { method: PaymentMethod.CERTIFICATE, amount: '400.00', accountId: 'acc-a' },
      { method: PaymentMethod.CARD, amount: '1100.00', accountId: null },
    ]);
    expect(loyalty.redeem).toHaveBeenCalledOnce();
    expect(loyalty.redeem.mock.calls[0][0]).toBe('CERTIFICATE');
    expect(loyalty.redeem.mock.calls[0][1]).toMatchObject({
      brandId: 'brand-1',
      accountId: 'acc-a',
      paymentId: 'new-0',
      paymentOperationId: change.operation.id,
      replacedAmount: null,
      orderId: 'order-1',
      bookingId: 'booking-1',
      clientId: 'client-1',
    });
    expect(change.certificateCodes.get('acc-a')).toBe('ACC--A');
  });

  it('pays the whole amount by certificates without a method', async () => {
    const { tx, ledger } = setup([], [account('acc-a'), account('acc-b')]);
    await inTransaction(tx, () =>
      ledger.record(
        withCertificates(
          [
            { accountId: 'acc-a', amount: '1000' },
            { accountId: 'acc-b', amount: '500' },
          ],
          null,
        ),
        context,
      ),
    );
    expect(createdParts(tx).map((part) => part.method)).toEqual([
      PaymentMethod.CERTIFICATE,
      PaymentMethod.CERTIFICATE,
    ]);
  });

  it('refuses certificates over the amount due: 409 CERTIFICATE_AMOUNT_EXCEEDS_DUE', async () => {
    const { tx, ledger, loyalty } = setup([], [account('acc-a')]);
    await expect(
      inTransaction(tx, () =>
        ledger.record(
          withCertificates([{ accountId: 'acc-a', amount: '1600' }], null),
          context,
        ),
      ),
    ).rejects.toMatchObject({
      errorCode: 'CERTIFICATE_AMOUNT_EXCEEDS_DUE',
      payload: { requiredAmount: '1500.00' },
    });
    expect(loyalty.lockAccounts).not.toHaveBeenCalled();
  });

  it('writes only the certificates and leaves the remainder unmarked without a method', async () => {
    const { tx, ledger } = setup([], [account('acc-a')]);
    await inTransaction(tx, () =>
      ledger.record(
        withCertificates([{ accountId: 'acc-a', amount: '400' }], null),
        context,
      ),
    );
    expect(createdParts(tx)).toEqual([
      { method: PaymentMethod.CERTIFICATE, amount: '400.00', accountId: 'acc-a' },
    ]);
  });

  it('answers 404 CERTIFICATE_NOT_FOUND for an unknown account', async () => {
    const { tx, ledger } = setup([]);
    await expect(
      inTransaction(tx, () =>
        ledger.record(
          withCertificates(
            [{ accountId: 'acc-x', amount: '400' }],
            PaymentInputMethod.CASH,
          ),
          context,
        ),
      ),
    ).rejects.toMatchObject({
      errorCode: 'CERTIFICATE_NOT_FOUND',
      payload: { accountId: 'acc-x' },
    });
    expect(tx.paymentOperation.create).not.toHaveBeenCalled();
  });

  it('passes the brand, location and payment day to the certificate checks', async () => {
    const { tx, ledger, loyalty } = setup([], [account('acc-a')]);
    await inTransaction(tx, () =>
      ledger.record(
        withCertificates(
          [{ accountId: 'acc-a', amount: '400' }],
          PaymentInputMethod.CASH,
        ),
        context,
      ),
    );
    expect(loyalty.assertCanRedeem.mock.calls[0][0]).toBe('CERTIFICATE');
    expect(loyalty.assertCanRedeem.mock.calls[0][2]).toMatchObject({
      brandId: 'brand-1',
      locationId: 'location-1',
      occurredAt: expect.any(Date),
    });
  });

  it('refuses a products-only certificate over the products: 409 CERTIFICATE_SCOPE_EXCEEDED', async () => {
    const { tx, ledger } = setup([], [account('acc-a', { forServices: false })]);
    await expect(
      inTransaction(tx, () =>
        ledger.record(
          withCertificates(
            [{ accountId: 'acc-a', amount: '600' }],
            PaymentInputMethod.CASH,
          ),
          context,
        ),
      ),
    ).rejects.toMatchObject({
      errorCode: 'CERTIFICATE_SCOPE_EXCEEDED',
      payload: { accountId: 'acc-a', eligibleAmount: '500.00' },
    });
    expect(tx.paymentOperation.create).not.toHaveBeenCalled();
  });

  it('replacing with the same certificate gives its amount back and keeps the client link', async () => {
    const paidByCertificate = record(
      PaymentType.PAYMENT,
      '1500',
      'op-paid',
      PaymentMethod.CERTIFICATE,
      'acc-a',
    );
    const { tx, ledger, loyalty } = setup([paidByCertificate], [account('acc-a')]);
    const change = await inTransaction(tx, () =>
      ledger.record(
        withCertificates(
          [{ accountId: 'acc-a', amount: '1000' }],
          PaymentInputMethod.CASH,
          {
            canReplace: true,
          },
        ),
        context,
      ),
    );
    expect(change.kind).toBe('REPLACED');
    expect(loyalty.lockAccounts.mock.calls[0][0]).toEqual(['acc-a', 'acc-a']);
    expect(loyalty.reverseRedeem.mock.calls[0][1]).toMatchObject({
      accountId: 'acc-a',
      amount: d('1500'),
      paymentId: paidByCertificate.id,
      keepClientLink: true,
    });
    // The reversal comes before the new redemption.
    expect(loyalty.reverseRedeem.mock.invocationCallOrder[0]).toBeLessThan(
      loyalty.redeem.mock.invocationCallOrder[0],
    );
    // The ledger compares it with the new amount to tell the client only of a change.
    expect(loyalty.redeem.mock.calls[0][1].replacedAmount).toEqual(d('1500'));
  });

  it('replacing with another certificate unlinks the client of the first one', async () => {
    const paidByCertificate = record(
      PaymentType.PAYMENT,
      '1500',
      'op-paid',
      PaymentMethod.CERTIFICATE,
      'acc-a',
    );
    const { tx, ledger, loyalty } = setup(
      [paidByCertificate],
      [account('acc-a'), account('acc-b')],
    );
    await inTransaction(tx, () =>
      ledger.record(
        withCertificates([{ accountId: 'acc-b', amount: '1500' }], null, {
          canReplace: true,
        }),
        context,
      ),
    );
    expect(loyalty.reverseRedeem.mock.calls[0][1]).toMatchObject({
      accountId: 'acc-a',
      keepClientLink: false,
    });
    expect(loyalty.redeem.mock.calls[0][1]).toMatchObject({
      accountId: 'acc-b',
      replacedAmount: null,
    });
  });
});

describe('PaymentLedgerService.refund', () => {
  const refund = (overrides: Partial<RefundCommand> = {}): RefundCommand => ({
    locationId: 'location-1',
    orderId: 'order-1',
    bookingId: null,
    currency: 'BYN',
    amount: d('300'),
    occurredAt: new Date(),
    reason: null,
    idempotencyKey: 'key-2',
    requestHash: 'hash-2',
    orderReturnId: null,
    actor,
    ...overrides,
  });
  const paid = [
    record(PaymentType.PAYMENT, '500', 'op-paid', PaymentMethod.CERTIFICATE, 'acc-a'),
    record(PaymentType.PAYMENT, '1000', 'op-paid', PaymentMethod.CARD),
  ];

  it('gives the certificate part back to the certificate first', async () => {
    const { tx, ledger, loyalty } = setup(paid, [account('acc-a')]);
    await inTransaction(tx, () => ledger.refund(refund()));
    expect(createdParts(tx)).toEqual([
      { method: PaymentMethod.CERTIFICATE, amount: '300.00', accountId: 'acc-a' },
    ]);
    expect(loyalty.refund.mock.calls[0][1]).toMatchObject({
      accountId: 'acc-a',
      amount: d('300'),
      paymentId: 'new-0',
    });
  });

  it('splits the rest to card after the certificate', async () => {
    const { tx, ledger, loyalty } = setup(paid, [account('acc-a')]);
    await inTransaction(tx, () => ledger.refund(refund({ amount: d('700') })));
    expect(createdParts(tx)).toEqual([
      { method: PaymentMethod.CERTIFICATE, amount: '500.00', accountId: 'acc-a' },
      { method: PaymentMethod.CARD, amount: '200.00', accountId: null },
    ]);
    expect(loyalty.refund).toHaveBeenCalledOnce();
  });

  it('refuses more than was paid: 409 with the paid amount', async () => {
    const { tx, ledger, loyalty } = setup(paid, [account('acc-a')]);
    await expect(
      inTransaction(tx, () => ledger.refund(refund({ amount: d('1500.01') }))),
    ).rejects.toMatchObject({
      errorCode: 'PAYMENT_REFUND_EXCEEDS_PAID',
      payload: { paidAmount: '1500.00' },
    });
    expect(loyalty.refund).not.toHaveBeenCalled();
  });
});

describe('PaymentLedgerService.refundMarked', () => {
  const refund = (amount: string): RefundCommand => ({
    locationId: 'location-1',
    orderId: 'order-1',
    bookingId: null,
    currency: 'BYN',
    amount: d(amount),
    occurredAt: new Date(),
    reason: null,
    idempotencyKey: 'key-3',
    requestHash: 'hash-3',
    orderReturnId: 'return-1',
    actor,
  });

  it('records only the marked part: 30 card of 60, refund 50 - 30 to the card, 20 unmarked', async () => {
    const { tx, ledger } = setup([record(PaymentType.PAYMENT, '30', 'op-paid', PaymentMethod.CARD)]);
    const change = await inTransaction(tx, () =>
      ledger.refundMarked(refund('50')),
    );
    expect(change).not.toBeNull();
    expect(createdParts(tx)).toEqual([
      { method: PaymentMethod.CARD, amount: '30.00', accountId: null },
    ]);
  });

  it('writes nothing when no mark covers any of it, never 409', async () => {
    const { tx, ledger } = setup([]);
    await expect(
      inTransaction(tx, () => ledger.refundMarked(refund('50'))),
    ).resolves.toBeNull();
    expect(tx.paymentOperation.create).not.toHaveBeenCalled();
  });
});

describe('PaymentLedgerService.void with certificates', () => {
  const voidCommand = {
    locationId: 'location-1',
    orderId: 'order-1',
    bookingId: 'booking-1',
    operationId: 'op-1',
    reason: 'Ошибка',
    actor,
  };

  it('gives the certificate its amount back and drops the client link of the payment', async () => {
    const { tx, ledger, loyalty } = setup([], [account('acc-a')]);
    tx.paymentOperation.findFirst.mockResolvedValue({
      id: 'op-1',
      type: PaymentType.PAYMENT,
      orderReturnId: null,
      payments: [
        record(PaymentType.PAYMENT, '400', 'op-1', PaymentMethod.CERTIFICATE, 'acc-a'),
        record(PaymentType.PAYMENT, '600', 'op-1', PaymentMethod.CASH),
      ],
    });
    tx.payment.count.mockResolvedValue(0);
    const change = await inTransaction(tx, () =>
      ledger.void(voidCommand, 'BYN'),
    );
    expect(loyalty.reverseRedeem).toHaveBeenCalledOnce();
    expect(loyalty.reverseRedeem.mock.calls[0][1]).toMatchObject({
      accountId: 'acc-a',
      amount: d('400'),
      bookingId: 'booking-1',
      reason: 'Ошибка',
      keepClientLink: false,
    });
    expect(change?.certificateCodes.get('acc-a')).toBe('ACC--A');
  });

  it('never voids a refund to a certificate: 409 CERTIFICATE_REFUND_NOT_VOIDABLE', async () => {
    const { tx, ledger, loyalty } = setup([], [account('acc-a')]);
    tx.paymentOperation.findFirst.mockResolvedValue({
      id: 'op-1',
      type: PaymentType.REFUND,
      orderReturnId: null,
      payments: [
        record(PaymentType.REFUND, '100', 'op-1', PaymentMethod.CERTIFICATE, 'acc-a'),
      ],
    });
    await expect(
      inTransaction(tx, () => ledger.void(voidCommand, 'BYN')),
    ).rejects.toMatchObject({ errorCode: 'CERTIFICATE_REFUND_NOT_VOIDABLE' });
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    expect(loyalty.reverseRedeem).not.toHaveBeenCalled();
  });
});

describe('PaymentLedgerService.void after a replacement', () => {
  it('names the records of the same certificate the voided one replaced', async () => {
    const { tx, ledger, loyalty } = setup([], [account('acc-a')]);
    const voided = {
      id: 'op-3',
      type: PaymentType.PAYMENT,
      orderReturnId: null,
      payments: [
        record(PaymentType.PAYMENT, '400', 'op-3', PaymentMethod.CERTIFICATE, 'acc-a'),
      ],
    };
    const chain: Record<string, string | null> = {
      'op-3': 'op-2',
      'op-2': 'op-1',
      'op-1': null,
    };
    tx.paymentOperation.findFirst.mockImplementation(
      async (args: { where: { id: string }; include?: unknown }) =>
        args.include
          ? { ...voided, replacesOperationId: chain[args.where.id] }
          : { replacesOperationId: chain[args.where.id] ?? null },
    );
    // op-2 and op-1 both spent acc-a: the link of op-1 moved along the chain.
    tx.payment.findFirst.mockImplementation(
      async ({ where }: { where: { operationId: string } }) => ({
        id: `${where.operationId}-acc-a`,
      }),
    );
    tx.payment.count.mockResolvedValue(0);
    await inTransaction(tx, () =>
      ledger.void(
        {
          locationId: 'location-1',
          orderId: 'order-1',
          bookingId: null,
          operationId: 'op-3',
          reason: 'Ошибка',
          actor,
        },
        'BYN',
      ),
    );
    expect(loyalty.reverseRedeem.mock.calls[0][1]).toMatchObject({
      paymentId: 'op-3-acc-a',
      keepClientLink: false,
      replacedPaymentIds: ['op-2-acc-a', 'op-1-acc-a'],
    });
  });

  it('stops at a replaced payment without the certificate', async () => {
    const { tx, ledger, loyalty } = setup([], [account('acc-a')]);
    tx.paymentOperation.findFirst.mockResolvedValue({
      id: 'op-2',
      type: PaymentType.PAYMENT,
      orderReturnId: null,
      replacesOperationId: 'op-1',
      payments: [
        record(PaymentType.PAYMENT, '400', 'op-2', PaymentMethod.CERTIFICATE, 'acc-a'),
      ],
    });
    tx.payment.findFirst.mockResolvedValue(null);
    tx.payment.count.mockResolvedValue(0);
    await inTransaction(tx, () =>
      ledger.void(
        {
          locationId: 'location-1',
          orderId: 'order-1',
          bookingId: null,
          operationId: 'op-2',
          reason: 'Ошибка',
          actor,
        },
        'BYN',
      ),
    );
    expect(loyalty.reverseRedeem.mock.calls[0][1]).toMatchObject({
      replacedPaymentIds: [],
    });
  });
});

describe('PaymentLedgerService.undo', () => {
  const now = new Date('2026-11-21T10:05:00.000Z');
  const operation = (
    voidedAt: Date | null,
    payments: Record<string, unknown>[] = [{ id: 'r-1', voidedAt }],
  ) => ({
    id: 'op-1',
    type: PaymentType.PAYMENT,
    replacesOperationId: null,
    createdById: 'user-1',
    createdAt: new Date('2026-11-21T10:00:00.000Z'),
    orderReturnId: null,
    payments,
  });
  const undo = {
    locationId: 'location-1',
    orderId: 'order-1',
    bookingId: 'booking-1',
    operationId: 'op-1',
    actor,
    now,
  };

  it('answers 404 PAYMENT_OPERATION_NOT_FOUND for an operation of another order', async () => {
    const { tx, ledger } = setup([]);
    tx.paymentOperation.findFirst.mockResolvedValue(null);
    await expect(
      inTransaction(tx, () => ledger.undo(undo, 'BYN')),
    ).rejects.toMatchObject({ errorCode: 'PAYMENT_OPERATION_NOT_FOUND' });
  });

  it('changes nothing for an operation voided already', async () => {
    const { tx, ledger } = setup([]);
    tx.paymentOperation.findFirst.mockResolvedValue(operation(new Date()));
    await expect(
      inTransaction(tx, () => ledger.undo(undo, 'BYN')),
    ).resolves.toBeNull();
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });

  it('voids the records with the undo reason', async () => {
    const { tx, ledger } = setup([]);
    tx.paymentOperation.findFirst.mockResolvedValue(operation(null));
    tx.payment.count.mockResolvedValue(0);
    const change = await inTransaction(tx, () => ledger.undo(undo, 'BYN'));
    expect(change).toMatchObject({
      kind: 'VOIDED',
      reason: 'Отменено сразу после записи',
    });
    expect(tx.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { operationId: 'op-1', voidedAt: null },
      }),
    );
  });

  it('reverses a certificate of the undone payment and unlinks its client', async () => {
    const { tx, ledger, loyalty } = setup([], [account('acc-a')]);
    tx.paymentOperation.findFirst.mockResolvedValue(
      operation(null, [
        record(PaymentType.PAYMENT, '400', 'op-1', PaymentMethod.CERTIFICATE, 'acc-a'),
      ]),
    );
    tx.payment.count.mockResolvedValue(0);
    await inTransaction(tx, () => ledger.undo(undo, 'BYN'));
    expect(loyalty.reverseRedeem.mock.calls[0][1]).toMatchObject({
      accountId: 'acc-a',
      reason: 'Отменено сразу после записи',
      keepClientLink: false,
    });
  });
});
