import { activeTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { LoyaltyAccountStatus, SmsMessageKind } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../../shared/database/transactions/testing/test-database.js';
import { certificateRow, d } from '../../../loyalty-certificates/testing/certificate.factory.js';
import { EmailTemplate } from '../../../notifications/enums/email-template.enum.js';
import { CERTIFICATE_NOTICES_QUEUE } from '../constants/loyalty-notices.constants.js';
import { CertificateNoticesService } from './certificate-notices.service.js';

function setup(row: ReturnType<typeof certificateRow> | null = certificateRow()) {
  const tx = { marker: 'tx' };
  const db = {
    $transaction: vi.fn((run: (client: typeof tx) => unknown) => run(tx)),
  };
  const loyalty = {
    publicUrl: vi.fn((token: string) => `https://klendo.by/c/${token}`),
    certificateForNotice: vi.fn().mockResolvedValue(row),
  };
  const clientNotifications = {
    queueCertificateSms: vi.fn().mockResolvedValue({ id: 'sms1' }),
    certificateEmailEnabled: vi.fn().mockResolvedValue(true),
    smsReady: vi.fn(),
  };
  const notifications = { enqueue: vi.fn().mockResolvedValue({ id: 'mail1' }) };
  const locations = { findNames: vi.fn().mockResolvedValue(new Map()) };
  const handled = new Set<string>();
  const inbox = {
    claim: vi.fn(async (message: { id: string }, consumer: string) => {
      const key = `${message.id}:${consumer}`;
      if (handled.has(key)) return false;
      handled.add(key);
      return true;
    }),
  };
  const service = new CertificateNoticesService(
    testDb(db),
    loyalty as never,
    clientNotifications as never,
    notifications as never,
    locations as never,
    inbox as never,
  );
  return { service, tx, db, loyalty, clientNotifications, notifications, inbox };
}

const redeemed = {
  accountId: 'a1',
  amount: '15.00',
  locationId: 'l2',
};
const redeemedMessage = (id = 'ev1') =>
  ({
    id,
    locationId: 'l2',
    data: { accountId: 'a1', amount: '15.00', paymentOperationId: 'op1' },
  }) as never;
const expiringMessage = (id = 'ev2', validUntil = '2026-12-10') =>
  ({
    id,
    locationId: 'l1',
    data: { accountId: 'a1', balance: '35.00', validUntil },
  }) as never;

describe('sendLink', () => {
  it('refuses a phone without a connection before the transaction, so the mark of a broken one stays', async () => {
    const { service, db, clientNotifications, notifications } = setup();
    clientNotifications.smsReady.mockResolvedValue(false);
    await expect(
      service.sendLink(certificateRow() as never, 'l1', {
        phone: '+375291112233',
        email: 'anna@example.com',
      }),
    ).rejects.toMatchObject({ errorCode: 'SMS_NOT_CONNECTED' });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });

  it('sends an email alone without asking for a connection', async () => {
    const { service, clientNotifications } = setup();
    await expect(
      service.sendLink(certificateRow() as never, 'l1', {
        email: 'anna@example.com',
      }),
    ).resolves.toEqual({ sms: null, emailId: 'mail1' });
    expect(clientNotifications.smsReady).not.toHaveBeenCalled();
  });
});

describe('redeemed', () => {
  it('goes to the client of the certificate by SMS and email, from the location of the payment', async () => {
    const { service, clientNotifications, notifications } = setup();
    expect(await service.redeemed(redeemed)).toEqual({ sms: true, email: true });
    expect(clientNotifications.queueCertificateSms).toHaveBeenCalledWith({
      kind: SmsMessageKind.CERTIFICATE_REDEEMED,
      accountId: 'a1',
      locationId: 'l2',
      phone: '+375291112233',
      clientName: 'Анна Смирнова',
      values: {
        amount: '15 BYN',
        balance: '35 BYN',
        validUntil: '10.12.2026',
        code: 'K7M-4QX2',
        link: 'https://klendo.by/c/Ab3dE7kQ9z',
      },
    });
    expect(clientNotifications.certificateEmailEnabled).toHaveBeenCalledWith(
      'l2',
      SmsMessageKind.CERTIFICATE_REDEEMED,
    );
    const notification = notifications.enqueue.mock.calls[0][0];
    expect(notification.emailTemplate).toBe(EmailTemplate.CERTIFICATE_REDEEMED);
    expect(notification.toEmail()).toMatchObject({
      to: 'anna@example.test',
      data: {
        locationId: 'l2',
        validUntil: '10 декабря 2026',
        amount: '15 BYN',
        balance: '35 BYN',
        recipientFirstName: 'Анна',
      },
    });
  });

  it('a certificate without a client, or an unknown one, gets no automatic notice', async () => {
    const withoutClient = setup(certificateRow({ client: null, clientId: null }));
    expect(await withoutClient.service.redeemed(redeemed)).toEqual({
      sms: false,
      email: false,
    });
    expect(withoutClient.clientNotifications.queueCertificateSms).not.toHaveBeenCalled();
    const unknown = setup(null);
    expect(await unknown.service.redeemed(redeemed)).toEqual({
      sms: false,
      email: false,
    });
    expect(unknown.notifications.enqueue).not.toHaveBeenCalled();
  });

  it('SMS off (the facade queues nothing) and email on: only the email goes', async () => {
    const { service, clientNotifications } = setup();
    clientNotifications.queueCertificateSms.mockResolvedValue(null);
    expect(await service.redeemed(redeemed)).toEqual({ sms: false, email: true });
  });

  it('email off: no email, the SMS still goes', async () => {
    const { service, clientNotifications, notifications } = setup();
    clientNotifications.certificateEmailEnabled.mockResolvedValue(false);
    expect(await service.redeemed(redeemed)).toEqual({ sms: true, email: false });
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });

  it('a client without an email gets no email, one without a phone no SMS', async () => {
    const client = { id: 'c1', firstName: 'Анна', lastName: 'С' };
    const withoutEmail = setup(
      certificateRow({ client: { ...client, phone: '+375291112233', email: null } }),
    );
    expect(await withoutEmail.service.redeemed(redeemed)).toEqual({
      sms: true,
      email: false,
    });
    const withoutPhone = setup(
      certificateRow({ client: { ...client, phone: '', email: 'a@b.by' } }),
    );
    expect(await withoutPhone.service.redeemed(redeemed)).toEqual({
      sms: false,
      email: true,
    });
    expect(withoutPhone.clientNotifications.queueCertificateSms).not.toHaveBeenCalled();
  });

  it('the subscriber reads and queues in one transaction at the payment location', async () => {
    const { service, tx, loyalty, clientNotifications } = setup();
    const clients: unknown[] = [];
    loyalty.certificateForNotice.mockImplementation(async () => {
      clients.push(activeTransaction()?.client);
      return certificateRow();
    });
    clientNotifications.queueCertificateSms.mockImplementation(async () => {
      clients.push(activeTransaction()?.client);
      return { id: 'sms1' };
    });
    await service.onRedeemed(redeemedMessage());
    expect(loyalty.certificateForNotice).toHaveBeenCalledWith('a1');
    expect(clientNotifications.queueCertificateSms).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: 'l2' }),
    );
    expect(clients).toEqual([tx, tx]);
  });

  it('a redelivered event sends nothing twice', async () => {
    const { service, clientNotifications, notifications, inbox } = setup();
    const message = redeemedMessage();
    await service.onRedeemed(message);
    await service.onRedeemed(message);
    expect(inbox.claim).toHaveBeenCalledWith(
      message,
      CERTIFICATE_NOTICES_QUEUE,
    );
    expect(clientNotifications.queueCertificateSms).toHaveBeenCalledTimes(1);
    expect(notifications.enqueue).toHaveBeenCalledTimes(1);
  });

  it('a failure rejects, so the queue delivers the event again', async () => {
    const { service, loyalty } = setup();
    loyalty.certificateForNotice.mockRejectedValue(new Error('db down'));
    await expect(service.onRedeemed(redeemedMessage())).rejects.toThrow('db down');
  });
});

describe('expiring', () => {
  it('goes from the sale location with the balance, inside the transaction of the mark', async () => {
    const row = certificateRow({ balance: d('35.00'), soldLocationId: 'l1' });
    const { service, tx, clientNotifications, notifications } = setup(row);
    let queuedIn: unknown;
    notifications.enqueue.mockImplementation(async () => {
      queuedIn = activeTransaction()?.client;
      return { id: 'mail1' };
    });
    await service.onExpiring(expiringMessage());
    expect(clientNotifications.queueCertificateSms).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: SmsMessageKind.CERTIFICATE_EXPIRING,
        locationId: 'l1',
        values: expect.objectContaining({
          amount: '35 BYN',
          balance: '35 BYN',
        }),
      }),
    );
    expect(notifications.enqueue.mock.calls[0][0].emailTemplate).toBe(
      EmailTemplate.CERTIFICATE_EXPIRING,
    );
    expect(queuedIn).toBe(tx);
  });

  it('a redelivered event sends nothing twice', async () => {
    const { service, clientNotifications, notifications } = setup();
    await service.onExpiring(expiringMessage('ev2'));
    await service.onExpiring(expiringMessage('ev2'));
    expect(clientNotifications.queueCertificateSms).toHaveBeenCalledTimes(1);
    expect(notifications.enqueue).toHaveBeenCalledTimes(1);
  });

  it('nothing goes without a client, money left, ACTIVE status, or when the last day moved', async () => {
    const cases = [
      certificateRow({ client: null, clientId: null }),
      certificateRow({ status: LoyaltyAccountStatus.USED }),
      certificateRow({ balance: d('0.00') }),
      certificateRow({ validUntil: new Date('2027-01-10T00:00:00Z') }),
    ];
    for (const row of cases) {
      const { service, tx, clientNotifications, notifications } = setup(row);
      expect(
        await inTransaction(tx, () =>
          service.expiring({
            accountId: 'a1',
            balance: '35.00',
            validUntil: '2026-12-10',
          }),
        ),
      ).toEqual({ sms: false, email: false });
      expect(clientNotifications.queueCertificateSms).not.toHaveBeenCalled();
      expect(notifications.enqueue).not.toHaveBeenCalled();
    }
  });
});
