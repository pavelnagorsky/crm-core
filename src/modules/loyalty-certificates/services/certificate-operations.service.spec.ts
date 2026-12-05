import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import {
  AuditEvent,
  LoyaltyAccountStatus,
  PaymentTrackingMode,
  Prisma,
} from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { CertificateRefundMethod } from '../enums/certificate-refund-method.enum.js';
import {
  certificateAccount,
  certificateRow,
  d,
} from '../testing/certificate.factory.js';
import { thrownAsync } from '../testing/thrown.js';
import { AccountOperationsService } from '../../loyalty-cabinet/services/account-operations.service.js';
import { AccountPublication } from '../../loyalty-cabinet/interfaces/account-publication.interface.js';
import { LoyaltyAccountType } from '../../loyalty/enums/loyalty-account-type.enum.js';
import { CertificateOperationsService } from './certificate-operations.service.js';

const actor = { id: 'u1', name: 'Анна', role: AuditActorRole.OWNER };
const NOW = new Date('2026-11-20T09:00:00Z');
const CERTIFICATE = LoyaltyAccountType.CERTIFICATE;

/** The audit entry of the n-th published event. */
function audit(events: { publish: { mock: { calls: unknown[][] } } }, n = 0) {
  const publication = events.publish.mock.calls[n][3] as AccountPublication;
  if (!publication.audit) throw new Error('no audit entry');
  return publication.audit;
}

/** The publication of an account event with its audit entry. */
function published(eventType: AuditEvent, payload: unknown) {
  return [
    expect.anything(),
    expect.objectContaining({ id: 'a1' }),
    actor,
    expect.objectContaining({
      audit: expect.objectContaining({ eventType, payload }),
    }),
  ];
}

function setup(
  accountOverrides: Parameters<typeof certificateAccount>[0] = {},
) {
  const account = certificateAccount(accountOverrides);
  const tx = {
    client: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ firstName: 'Иван', lastName: 'Петров' }),
    },
  };
  const db = {
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
  };
  const log: string[] = [];
  const loyalty = {
    lockAccounts: vi.fn(async () => {
      log.push('lockAccounts');
      return new Map([[account.id, account]]);
    }),
    changeClient: vi.fn(async () => ({ account, changed: true })),
    extend: vi.fn(
      async (
        _tx: unknown,
        _type: unknown,
        input: { validUntil: string },
      ): Promise<LoyaltyAccountWithLocations> => ({
        ...account,
        validUntil: new Date(`${input.validUntil}T00:00:00Z`),
      }),
    ),
    voidAccount: vi.fn(async (_tx: unknown, _type: unknown, _input: unknown) => {
      log.push('voidAccount');
      return { account, changed: true };
    }),
  };
  const clients = {
    findInBrand: vi
      .fn()
      .mockResolvedValue({ id: 'c2', firstName: 'Олег', lastName: 'Орлов' }),
  };
  const orders = {
    lockSaleOrder: vi.fn(async () => {
      log.push('lockSaleOrder');
      return { currency: 'BYN' };
    }),
  };
  const change = { operation: { id: 'op1' } };
  const payments = {
    lockKeyForReplay: vi.fn(async () => {
      log.push('lockKey');
      return null as unknown;
    }),
    refund: vi.fn(
      async (
        _tx: unknown,
        _command: { amount: Prisma.Decimal; occurredAt: Date },
      ) => {
        log.push('refund');
        return change;
      },
    ),
  };
  const locations = {
    getPaymentTracking: vi.fn().mockResolvedValue({
      mode: PaymentTrackingMode.MANUAL,
      since: new Date('2026-01-01T00:00:00Z'),
    }),
    getLocale: vi
      .fn()
      .mockResolvedValue({ timezone: 'Europe/Minsk', currency: 'BYN' }),
  };
  const reads = {
    findRow: vi.fn().mockResolvedValue(certificateRow(account)),
    detail: vi.fn().mockResolvedValue({ marker: 'detail' }),
  };
  const events = { publish: vi.fn() };
  const operations = new AccountOperationsService(
    db as never,
    loyalty as never,
    orders as never,
    payments as never,
    events as never,
  );
  const service = new CertificateOperationsService(
    operations,
    clients as never,
    locations as never,
    reads as never,
  );
  return {
    service,
    account,
    tx,
    loyalty,
    clients,
    orders,
    payments,
    locations,
    reads,
    events,
    log,
    change,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('changeClient (relink)', () => {
  it('links to another client of the brand: the line with the reason, an audit entry with both names', async () => {
    const { service, loyalty, clients, events } = setup({ clientId: 'c1' });
    await service.changeClient(
      'brand',
      'a1',
      { clientId: 'c2', reason: ' Передарили ' },
      actor,
    );
    expect(clients.findInBrand).toHaveBeenCalledWith('brand', 'c2');
    expect(loyalty.changeClient).toHaveBeenCalledWith(
      expect.anything(),
      CERTIFICATE,
      expect.objectContaining({
        accountId: 'a1',
        clientId: 'c2',
        reason: 'Передарили',
        actor,
      }),
    );
    expect(events.publish).toHaveBeenCalledWith(
      ...published(AuditEvent.CERTIFICATE_CLIENT_CHANGED, expect.objectContaining({
        changes: expect.arrayContaining([
          { field: 'client', from: 'Иван Петров', to: 'Олег Орлов' },
          { field: 'reason', from: '-', to: 'Передарили' },
        ]),
      })),
    );
  });

  it('null removes the link without looking for a client', async () => {
    const { service, loyalty, clients, events } = setup({ clientId: 'c1' });
    await service.changeClient('brand', 'a1', { clientId: null }, actor);
    expect(clients.findInBrand).not.toHaveBeenCalled();
    expect(loyalty.changeClient).toHaveBeenCalledWith(
      expect.anything(),
      CERTIFICATE,
      expect.objectContaining({ clientId: null, reason: null }),
    );
    const { payload } = audit(events);
    expect(payload.changes?.[0]).toEqual({
      field: 'client',
      from: 'Иван Петров',
      to: '-',
    });
  });

  it('the same client again changes nothing: no audit entry', async () => {
    const { service, loyalty, events } = setup({ clientId: 'c1' });
    loyalty.changeClient.mockResolvedValue({
      account: certificateAccount(),
      changed: false,
    });
    await service.changeClient('brand', 'a1', { clientId: 'c1' }, actor);
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('a client of another brand is not found, nothing is written', async () => {
    const { service, loyalty, clients } = setup();
    clients.findInBrand.mockRejectedValue(new Error('Client not found'));
    await expect(
      service.changeClient('brand', 'a1', { clientId: 'foreign' }, actor),
    ).rejects.toThrow('Client not found');
    expect(loyalty.changeClient).not.toHaveBeenCalled();
  });

  it('a voided certificate is refused by the ledger and nothing is audited', async () => {
    const { service, loyalty, events } = setup({
      status: LoyaltyAccountStatus.VOIDED,
    });
    loyalty.changeClient.mockRejectedValue(new Error('CERTIFICATE_VOIDED'));
    await expect(
      service.changeClient('brand', 'a1', { clientId: null }, actor),
    ).rejects.toThrow('CERTIFICATE_VOIDED');
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('a certificate of another brand is 404 and nothing is written', async () => {
    const { service, loyalty, reads } = setup();
    reads.findRow.mockRejectedValue(new Error('CERTIFICATE_NOT_FOUND'));
    await expect(
      service.changeClient('other', 'a1', { clientId: null }, actor),
    ).rejects.toThrow('CERTIFICATE_NOT_FOUND');
    expect(loyalty.changeClient).not.toHaveBeenCalled();
  });
});

describe('extend', () => {
  it('extends an expired certificate: the ledger gets the day, the audit entry shows the balance that came back', async () => {
    const { service, loyalty, events } = setup({
      status: LoyaltyAccountStatus.EXPIRED,
      balance: d('0.00'),
      validUntil: new Date('2026-11-10T00:00:00Z'),
    });
    loyalty.extend.mockResolvedValue(
      certificateAccount({
        status: LoyaltyAccountStatus.ACTIVE,
        balance: d('35.00'),
        validUntil: new Date('2027-02-01T00:00:00Z'),
      }),
    );
    await service.extend(
      'brand',
      'a1',
      { validUntil: '2027-02-01', reason: ' По просьбе ' },
      actor,
    );
    expect(loyalty.extend).toHaveBeenCalledWith(
      expect.anything(),
      CERTIFICATE,
      expect.objectContaining({
        accountId: 'a1',
        validUntil: '2027-02-01',
        reason: 'По просьбе',
      }),
    );
    const { eventType: event, payload } = audit(events);
    expect(event).toBe(AuditEvent.CERTIFICATE_EXTENDED);
    expect(payload.changes).toEqual([
      { field: 'validUntil', from: '10.11.2026', to: '01.02.2027' },
      { field: 'balance', from: '0.00', to: '35.00' },
      { field: 'reason', from: '-', to: 'По просьбе' },
    ]);
  });

  it('refuses a day more than 3 years ahead before the lock is taken', async () => {
    const { service, loyalty } = setup();
    const error = await thrownAsync(() =>
      service.extend(
        'brand',
        'a1',
        { validUntil: '2029-11-21', reason: 'x' },
        actor,
      ),
    );
    expect(error.errorCode).toBe('VALIDATION_ERROR');
    expect(loyalty.extend).not.toHaveBeenCalled();
  });

  it('refuses a day before today', async () => {
    const { service, loyalty } = setup();
    const error = await thrownAsync(() =>
      service.extend(
        'brand',
        'a1',
        { validUntil: '2026-11-19', reason: 'x' },
        actor,
      ),
    );
    expect(error.errorCode).toBe('CERTIFICATE_EXTEND_NOT_LATER');
    expect(loyalty.extend).not.toHaveBeenCalled();
  });

  it('a voided certificate is refused by the ledger, nothing is audited', async () => {
    const { service, loyalty, events } = setup();
    loyalty.extend.mockRejectedValue(new Error('CERTIFICATE_VOIDED'));
    await expect(
      service.extend(
        'brand',
        'a1',
        { validUntil: '2027-01-01', reason: 'x' },
        actor,
      ),
    ).rejects.toThrow('CERTIFICATE_VOIDED');
    expect(events.publish).not.toHaveBeenCalled();
  });
});

describe('void', () => {
  const dto = (overrides: Record<string, unknown> = {}) => ({
    reason: ' Ошибочная продажа ',
    idempotencyKey: 'key-1',
    ...overrides,
  });

  it('without a refund: the void line only, no payment is touched, audit shows the written-off balance', async () => {
    const { service, loyalty, payments, orders, locations, events } =
      setup();
    await service.void('brand', 'a1', dto() as never, actor);
    // Without money back the seller keeps the commission.
    expect(loyalty.voidAccount).toHaveBeenCalledWith(
      expect.anything(),
      CERTIFICATE,
      expect.objectContaining({
        accountId: 'a1',
        reason: 'Ошибочная продажа',
        locationId: null,
        refundAmount: null,
        occurredAt: NOW,
      }),
    );
    expect(payments.lockKeyForReplay).not.toHaveBeenCalled();
    expect(payments.refund).not.toHaveBeenCalled();
    expect(orders.lockSaleOrder).not.toHaveBeenCalled();
    expect(locations.getPaymentTracking).not.toHaveBeenCalled();
    expect(events.publish).toHaveBeenCalledWith(
      ...published(
        AuditEvent.CERTIFICATE_VOIDED,
        expect.objectContaining({
          changes: [
            { field: 'balance', from: '35.00', to: '0.00' },
            { field: 'reason', from: '-', to: 'Ошибочная продажа' },
          ],
        }),
      ),
    );
  });

  it('with a refund: key, sale order, certificate, void, then the REFUND of the sale order at the sale location', async () => {
    const { service, payments, loyalty, log, events, account } =
      setup();
    await service.void(
      'brand',
      'a1',
      dto({
        refund: { amount: '20.00', method: CertificateRefundMethod.CARD },
      }) as never,
      actor,
    );
    expect(log).toEqual([
      'lockKey',
      'lockSaleOrder',
      'lockAccounts',
      'voidAccount',
      'refund',
    ]);
    expect(payments.refund).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        locationId: 'l1',
        orderId: 'o1',
        bookingId: null,
        currency: 'BYN',
        method: 'CARD',
        accountId: null,
        amount: expect.any(Prisma.Decimal),
        reason: 'Ошибочная продажа',
        idempotencyKey: 'key-1',
        orderReturnId: null,
      }),
    );
    expect(payments.refund.mock.calls[0][1].amount.toFixed(2)).toBe('20.00');
    const voidInput = loyalty.voidAccount.mock.calls[0][2] as {
      refundAmount: Prisma.Decimal;
    };
    expect(voidInput.refundAmount.toFixed(2)).toBe('20.00');
    const refundChange = audit(events).payload.changes?.find(
      (item: { field: string }) => item.field === 'refund',
    );
    expect(refundChange).toEqual({
      field: 'refund',
      from: '-',
      to: '20.00 BYN',
    });
  });

  it('a refund above the balance is 409 and nothing is voided', async () => {
    const { service, loyalty, payments } = setup();
    const error = await thrownAsync(() =>
      service.void(
        'brand',
        'a1',
        dto({
          refund: { amount: '35.01', method: CertificateRefundMethod.CASH },
        }) as never,
        actor,
      ),
    );
    expect(error.errorCode).toBe('CERTIFICATE_REFUND_EXCEEDS_BALANCE');
    expect(error.payload).toEqual({ balance: '35.00' });
    expect(loyalty.voidAccount).not.toHaveBeenCalled();
    expect(payments.refund).not.toHaveBeenCalled();
  });

  it('what the payments journal refuses (more than the method brought) fails the whole void', async () => {
    const { service, payments, events } = setup();
    payments.refund.mockRejectedValue(new Error('PAYMENT_REFUND_EXCEEDS_PAID'));
    await expect(
      service.void(
        'brand',
        'a1',
        dto({
          refund: { amount: '20.00', method: CertificateRefundMethod.CASH },
        }) as never,
        actor,
      ),
    ).rejects.toThrow('PAYMENT_REFUND_EXCEEDS_PAID');
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('a location that does not track payments: the refund amount goes on the VOID line, the journal is not touched', async () => {
    const { service, locations, loyalty, payments, orders, log } = setup();
    locations.getPaymentTracking.mockResolvedValue({
      mode: PaymentTrackingMode.DISABLED,
      since: new Date('2026-01-01T00:00:00Z'),
    });
    await service.void(
      'brand',
      'a1',
      dto({
        refund: { amount: '5.00', occurredAt: '2026-11-19T10:00:00' },
      }) as never,
      actor,
    );
    expect(log).toEqual(['lockAccounts', 'voidAccount']);
    expect(payments.lockKeyForReplay).not.toHaveBeenCalled();
    expect(orders.lockSaleOrder).not.toHaveBeenCalled();
    expect(payments.refund).not.toHaveBeenCalled();
    const input = loyalty.voidAccount.mock.calls[0][2] as {
      refundAmount: Prisma.Decimal;
      occurredAt: Date;
    };
    expect(input.refundAmount.toFixed(2)).toBe('5.00');
    expect(input.occurredAt).toEqual(new Date('2026-11-19T07:00:00Z'));
  });

  it('a refund above the balance is 409 without payment tracking too', async () => {
    const { service, locations, loyalty } = setup();
    locations.getPaymentTracking.mockResolvedValue({
      mode: PaymentTrackingMode.DISABLED,
      since: new Date('2026-01-01T00:00:00Z'),
    });
    const error = await thrownAsync(() =>
      service.void(
        'brand',
        'a1',
        dto({ refund: { amount: '35.01' } }) as never,
        actor,
      ),
    );
    expect(error.errorCode).toBe('CERTIFICATE_REFUND_EXCEEDS_BALANCE');
    expect(loyalty.voidAccount).not.toHaveBeenCalled();
  });

  it('the method follows payment tracking of the sale location: 400 VALIDATION_ERROR otherwise', async () => {
    const { service, locations, loyalty } = setup();
    const missing = await thrownAsync(() =>
      service.void(
        'brand',
        'a1',
        dto({ refund: { amount: '5.00' } }) as never,
        actor,
      ),
    );
    expect(missing.errorCode).toBe('VALIDATION_ERROR');
    expect(missing.getStatus()).toBe(400);
    expect(missing.payload).toEqual({ field: 'refund.method' });
    locations.getPaymentTracking.mockResolvedValue({
      mode: PaymentTrackingMode.DISABLED,
      since: new Date('2026-01-01T00:00:00Z'),
    });
    const extra = await thrownAsync(() =>
      service.void(
        'brand',
        'a1',
        dto({
          refund: { amount: '5.00', method: CertificateRefundMethod.CASH },
        }) as never,
        actor,
      ),
    );
    expect(extra.errorCode).toBe('VALIDATION_ERROR');
    expect(loyalty.voidAccount).not.toHaveBeenCalled();
  });

  it('a retry with the same key returns the first result: nothing is voided or refunded again', async () => {
    const { service, loyalty, payments, events, reads } = setup();
    payments.lockKeyForReplay.mockResolvedValue({ id: 'op1' });
    const view = await service.void(
      'brand',
      'a1',
      dto({
        refund: { amount: '20.00', method: CertificateRefundMethod.CASH },
      }) as never,
      actor,
    );
    expect(view).toEqual({ marker: 'detail' });
    expect(reads.detail).toHaveBeenCalledWith('brand', 'a1');
    expect(loyalty.voidAccount).not.toHaveBeenCalled();
    expect(payments.refund).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('a certificate that was voided already is 200 without changes and gets no refund', async () => {
    const { service, loyalty, payments, events } = setup({
      status: LoyaltyAccountStatus.VOIDED,
      balance: d('0.00'),
    });
    loyalty.voidAccount.mockResolvedValue({
      account: certificateAccount(),
      changed: false,
    });
    await service.void(
      'brand',
      'a1',
      dto({
        refund: { amount: '20.00', method: CertificateRefundMethod.CASH },
      }) as never,
      actor,
    );
    expect(payments.refund).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('the refund date is a local time of the sale location, checked like a payment date', async () => {
    const { service, payments, locations, loyalty } = setup();
    await service.void(
      'brand',
      'a1',
      dto({
        refund: {
          amount: '10.00',
          method: CertificateRefundMethod.CASH,
          occurredAt: '2026-11-19T10:00:00',
        },
      }) as never,
      actor,
    );
    expect(locations.getLocale).toHaveBeenCalledWith('l1');
    expect(payments.refund.mock.calls[0][1].occurredAt).toEqual(
      new Date('2026-11-19T07:00:00Z'),
    );
    expect(
      (loyalty.voidAccount.mock.calls[0][2] as { occurredAt: Date }).occurredAt,
    ).toEqual(new Date('2026-11-19T07:00:00Z'));
    const future = await thrownAsync(() =>
      service.void(
        'brand',
        'a1',
        dto({
          idempotencyKey: 'key-2',
          refund: {
            amount: '10.00',
            method: CertificateRefundMethod.CASH,
            occurredAt: '2026-12-25T10:00:00',
          },
        }) as never,
        actor,
      ),
    );
    expect(future.errorCode).toBe('PAYMENT_DATE_INVALID');
  });
});
